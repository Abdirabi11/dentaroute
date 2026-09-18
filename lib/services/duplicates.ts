import type { DupStatus, Patient, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { calculateCompleteness, type CompletenessInput } from "@/lib/services/patients";
import type { PatientFieldChoices } from "@/lib/validation/merge-schema";

/* -------------------------------------------------------------------------
 * Task 3.2b — the duplicate sweep. Scores every pair of active patients
 * against plan-phase3.md §3.2's signal table and files anything scoring
 * >= 60 into `DuplicateCandidate` for an ADMIN to review — nothing here
 * ever merges anything itself.
 * ---------------------------------------------------------------------- */

const CANDIDATE_THRESHOLD = 60;

const SCORE = {
  phone: 60,
  passport: 70,
  email: 50,
  birthDateAndName: 40,
  countryAndName: 25,
} as const;

interface SweepPatient {
  id: string;
  firstName: string;
  lastName: string;
  phoneE164: string | null;
  passportNo: string | null;
  email: string | null;
  birthDate: Date | null;
  countryCode: string | null;
}

/** Case-insensitive, whitespace-normalized Levenshtein distance — a small,
 * dependency-free copy of the same near-duplicate heuristic
 * `lib/services/leads.ts`'s `findPatientMatchesForAttributes` already uses
 * for its own fuzzy name pass. Not imported from there: that function is
 * `clinicId`-scoped Prisma-fetching logic bundled with the distance
 * function, not a reusable standalone helper, and this module needs the
 * distance calculation only. */
function levenshteinDistance(a: string, b: string): number {
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  let previousRow = Array.from({ length: b.length + 1 }, (_, j) => j);
  const currentRow = new Array<number>(b.length + 1);

  for (let i = 1; i <= a.length; i++) {
    currentRow[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const substitutionCost = a[i - 1] === b[j - 1] ? 0 : 1;
      currentRow[j] = Math.min(currentRow[j - 1] + 1, previousRow[j] + 1, previousRow[j - 1] + substitutionCost);
    }
    previousRow = [...currentRow];
  }

  return previousRow[b.length];
}

function normalizeName(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

// Same 20%-of-the-longer-string threshold `findPatientMatchesForAttributes`
// already uses — close enough to catch a typo'd/reordered name without
// flagging genuinely different short names against each other.
const FUZZY_NAME_MATCH_RATIO = 0.2;

function namesAreSimilar(fullNameA: string, fullNameB: string): boolean {
  const needle = normalizeName(fullNameA);
  const haystack = normalizeName(fullNameB);
  if (!needle || !haystack) return false;

  const distance = levenshteinDistance(needle, haystack);
  const threshold = Math.max(1, Math.floor(Math.max(needle.length, haystack.length) * FUZZY_NAME_MATCH_RATIO));
  return distance <= threshold;
}

interface PairSignals {
  exactPhone: boolean;
  passportMatch: boolean;
  exactEmail: boolean;
  birthDateNameMatch: boolean;
  countryNameMatch: boolean;
}

function scorePair(a: SweepPatient, b: SweepPatient): { score: number; signals: PairSignals } {
  const exactPhone = Boolean(a.phoneE164 && b.phoneE164 && a.phoneE164 === b.phoneE164);
  const passportMatch = Boolean(a.passportNo && b.passportNo && a.passportNo === b.passportNo);
  const exactEmail = Boolean(a.email && b.email && a.email.toLowerCase() === b.email.toLowerCase());
  const sameBirthDate = Boolean(a.birthDate && b.birthDate && a.birthDate.getTime() === b.birthDate.getTime());
  const sameCountry = Boolean(a.countryCode && b.countryCode && a.countryCode === b.countryCode);
  const nameSimilar = namesAreSimilar(`${a.firstName} ${a.lastName}`, `${b.firstName} ${b.lastName}`);

  const signals: PairSignals = {
    exactPhone,
    passportMatch,
    exactEmail,
    birthDateNameMatch: sameBirthDate && nameSimilar,
    countryNameMatch: sameCountry && nameSimilar,
  };

  let score = 0;
  if (signals.exactPhone) score += SCORE.phone;
  if (signals.passportMatch) score += SCORE.passport;
  if (signals.exactEmail) score += SCORE.email;
  if (signals.birthDateNameMatch) score += SCORE.birthDateAndName;
  if (signals.countryNameMatch) score += SCORE.countryAndName;

  return { score, signals };
}

function pairKey(aId: string, bId: string): string {
  return aId < bId ? `${aId}:${bId}` : `${bId}:${aId}`;
}

/**
 * Groups patients by a key derived from each row, dropping rows where the
 * key is null/empty (an absent phone/passport/email/birthDate is never a
 * "match" against another absent value — only a real shared value counts).
 */
function groupBy(patients: SweepPatient[], keyFn: (p: SweepPatient) => string | null): Map<string, SweepPatient[]> {
  const groups = new Map<string, SweepPatient[]>();
  for (const patient of patients) {
    const key = keyFn(patient);
    if (!key) continue;
    const group = groups.get(key);
    if (group) group.push(patient);
    else groups.set(key, [patient]);
  }
  return groups;
}

function addPairsWithinGroups(groups: Map<string, SweepPatient[]>, into: Map<string, [SweepPatient, SweepPatient]>): void {
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        into.set(pairKey(group[i].id, group[j].id), [group[i], group[j]]);
      }
    }
  }
}

/**
 * Candidate-pair generation is bucketed, not a brute-force N×N compare —
 * deliberately, given the plan's own "duplicate sweep floods the queue" /
 * scale risk on a 10k-patient clinic. This is provably still exhaustive
 * for this scoring table, not just a heuristic shortcut: reaching the
 * >= 60 threshold requires either an exact phone (60) or passport (70)
 * match alone, or one of {email+birthDate&name (90), email+country&name
 * (75), birthDate&name+country&name (65)} — every one of those combinations
 * includes either an exact phone/passport/email match (so the pair already
 * shares a bucket below) or a shared birthDate (ditto). A pair that shares
 * *only* country+name (25) or *only* birthDate+name (40) can never reach
 * 60 on its own, so there is no valid duplicate pair this bucketing can
 * miss. Country-code buckets are therefore never scanned directly (that
 * signal is only ever checked as a same-pair bonus once a pair is already
 * a candidate via one of the buckets below) — the one bucket that could
 * otherwise be very large (everyone in "GB", say) never needs a full
 * pairwise pass at all.
 */
function buildCandidatePairs(patients: SweepPatient[]): Map<string, [SweepPatient, SweepPatient]> {
  const candidates = new Map<string, [SweepPatient, SweepPatient]>();

  addPairsWithinGroups(groupBy(patients, (p) => p.phoneE164), candidates);
  addPairsWithinGroups(groupBy(patients, (p) => p.passportNo), candidates);
  addPairsWithinGroups(
    groupBy(patients, (p) => (p.email ? p.email.toLowerCase() : null)),
    candidates,
  );

  // birthDate buckets: only pairs that *also* pass the name-similarity
  // check are added — this is the one bucket that needs an in-bucket
  // pairwise pass, but exact-birthDate collisions are rare enough (unlike
  // a shared country) that these buckets stay small in practice.
  const birthDateGroups = groupBy(patients, (p) => (p.birthDate ? p.birthDate.toISOString() : null));
  for (const group of birthDateGroups.values()) {
    if (group.length < 2) continue;
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const a = group[i];
        const b = group[j];
        if (namesAreSimilar(`${a.firstName} ${a.lastName}`, `${b.firstName} ${b.lastName}`)) {
          candidates.set(pairKey(a.id, b.id), [a, b]);
        }
      }
    }
  }

  return candidates;
}

export interface DuplicateSweepResult {
  patientsScanned: number;
  candidatesFound: number;
}

/**
 * Runs the sweep for one clinic: scores every candidate pair (see
 * `buildCandidatePairs`) and upserts a `DuplicateCandidate` for anything
 * scoring >= 60. A pair already `DISMISSED` or `MERGED` is left alone
 * entirely — plan-phase3.md §3.2's own rule that a reviewed decision is
 * never silently reset back to `PENDING` — so this is safe to re-run
 * nightly without re-litigating what an admin already decided.
 */
export async function runDuplicateSweep(clinicId: string): Promise<DuplicateSweepResult> {
  const patients: SweepPatient[] = await prisma.patient.findMany({
    where: { clinicId, deletedAt: null, mergedIntoId: null },
    select: { id: true, firstName: true, lastName: true, phoneE164: true, passportNo: true, email: true, birthDate: true, countryCode: true },
  });

  const candidatePairs = buildCandidatePairs(patients);

  let candidatesFound = 0;
  for (const [a, b] of candidatePairs.values()) {
    const { score, signals } = scorePair(a, b);
    if (score < CANDIDATE_THRESHOLD) continue;

    const [patientAId, patientBId] = a.id < b.id ? [a.id, b.id] : [b.id, a.id];

    const existing = await prisma.duplicateCandidate.findUnique({
      where: { clinicId_patientAId_patientBId: { clinicId, patientAId, patientBId } },
      select: { status: true },
    });
    if (existing && existing.status !== "PENDING") continue;

    // `PairSignals` is a plain, closed interface — Prisma's `Json` input
    // wants an indexable `InputJsonValue`, so it's cast at the boundary
    // rather than loosening `PairSignals` itself with an index signature.
    const signalsJson = signals as unknown as Prisma.InputJsonValue;

    await prisma.duplicateCandidate.upsert({
      where: { clinicId_patientAId_patientBId: { clinicId, patientAId, patientBId } },
      create: { clinicId, patientAId, patientBId, score, signals: signalsJson },
      // Never touches `status` — an existing PENDING row just gets a
      // refreshed score/signals if the underlying data changed since.
      update: { score, signals: signalsJson },
    });
    candidatesFound++;
  }

  return { patientsScanned: patients.length, candidatesFound };
}

/* -------------------------------------------------------------------------
 * Task 3.2b (Step 3's own list requirement) — the review queue read.
 * ---------------------------------------------------------------------- */

// Task 3.2d's own compare panel needs `birthDate`/`passportNo` too, beyond
// what the list row (Task 3.2b) originally selected.
const DUPLICATE_CANDIDATE_PATIENT_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  phoneE164: true,
  email: true,
  countryCode: true,
  completeness: true,
  birthDate: true,
  passportNo: true,
} as const;

const DUPLICATE_CANDIDATE_SELECT = {
  id: true,
  score: true,
  signals: true,
  status: true,
  reviewedById: true,
  reviewedAt: true,
  patientA: { select: DUPLICATE_CANDIDATE_PATIENT_SELECT },
  patientB: { select: DUPLICATE_CANDIDATE_PATIENT_SELECT },
} as const;

export type DuplicateCandidateRow = Prisma.DuplicateCandidateGetPayload<{ select: typeof DUPLICATE_CANDIDATE_SELECT }>;

/** Sorted by score desc — the plan's own "review queue... sorted by
 * score" for `/patients/duplicates` (Task 3.2d). `status` is optional;
 * omitted, this returns every status (mainly useful for `/patients/merges`-
 * style history views later), not just the still-open `PENDING` queue. */
export function listDuplicateCandidates(clinicId: string, status?: DupStatus): Promise<DuplicateCandidateRow[]> {
  return prisma.duplicateCandidate.findMany({
    where: { clinicId, ...(status ? { status } : {}) },
    select: DUPLICATE_CANDIDATE_SELECT,
    orderBy: { score: "desc" },
  });
}

/* -------------------------------------------------------------------------
 * Task 3.2c — the merge transaction, and its revert. "The most dangerous
 * transaction in the CRM": a wrong merge joins two people's clinical
 * records, so every step here favors an explicit, auditable, reversible
 * write over a clever one.
 * ---------------------------------------------------------------------- */

// Exactly `lib/validation/merge-schema.ts`'s own field list — `phone`
// stands in for `phone`/`phoneRaw`/`phoneE164`/`phoneInvalid` together,
// moved as one atomic unit (never just the raw string alone, which would
// leave `phoneE164` mismatched against it).
interface MergeableScalarValues {
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  phoneRaw: string;
  phoneE164: string | null;
  phoneInvalid: boolean;
  passportNo: string | null;
  birthDate: Date | null;
  nativeLang: string | null;
  contactLang: string | null;
  addressLine: string | null;
  zipCode: string | null;
  city: string | null;
  countryCode: string | null;
  weightKg: number | null;
  heightCm: number | null;
}

type MergeableScalarUpdates = Partial<MergeableScalarValues>;

/** Only ever reads from `loser` — the default for every field not named in
 * `fieldChoices` is "keep the survivor's own value", which for a Prisma
 * partial update just means "don't include this key at all", not "set it
 * to the survivor's current value" (redundant, and racier under
 * concurrent writes than simply not touching the column). */
function buildScalarUpdates(fieldChoices: PatientFieldChoices, loser: Patient): MergeableScalarUpdates {
  const updates: MergeableScalarUpdates = {};

  if (fieldChoices.firstName === "merged") updates.firstName = loser.firstName;
  if (fieldChoices.lastName === "merged") updates.lastName = loser.lastName;
  if (fieldChoices.email === "merged") updates.email = loser.email;
  if (fieldChoices.phone === "merged") {
    updates.phone = loser.phone;
    updates.phoneRaw = loser.phoneRaw;
    updates.phoneE164 = loser.phoneE164;
    updates.phoneInvalid = loser.phoneInvalid;
  }
  if (fieldChoices.passportNo === "merged") updates.passportNo = loser.passportNo;
  if (fieldChoices.birthDate === "merged") updates.birthDate = loser.birthDate;
  if (fieldChoices.nativeLang === "merged") updates.nativeLang = loser.nativeLang;
  if (fieldChoices.contactLang === "merged") updates.contactLang = loser.contactLang;
  if (fieldChoices.addressLine === "merged") updates.addressLine = loser.addressLine;
  if (fieldChoices.zipCode === "merged") updates.zipCode = loser.zipCode;
  if (fieldChoices.city === "merged") updates.city = loser.city;
  if (fieldChoices.countryCode === "merged") updates.countryCode = loser.countryCode;
  if (fieldChoices.weightKg === "merged") updates.weightKg = loser.weightKg;
  if (fieldChoices.heightCm === "merged") updates.heightCm = loser.heightCm;

  return updates;
}

/** `undefined` (key omitted from `updates`) means "unchanged from the
 * survivor's current value"; `null` is a real, deliberately-chosen value
 * (e.g. "the merged patient's email, which is empty") and must NOT fall
 * back to the survivor's own value the way `??` would treat it — hence the
 * explicit `!== undefined` checks instead of `??` throughout. */
function mergedCompletenessInput(survivor: Patient, updates: MergeableScalarUpdates): CompletenessInput {
  return {
    firstName: updates.firstName !== undefined ? updates.firstName : survivor.firstName,
    lastName: updates.lastName !== undefined ? updates.lastName : survivor.lastName,
    phoneE164: updates.phoneE164 !== undefined ? updates.phoneE164 : survivor.phoneE164,
    phoneInvalid: updates.phoneInvalid !== undefined ? updates.phoneInvalid : survivor.phoneInvalid,
    birthDate: updates.birthDate !== undefined ? updates.birthDate : survivor.birthDate,
    countryCode: updates.countryCode !== undefined ? updates.countryCode : survivor.countryCode,
    email: updates.email !== undefined ? updates.email : survivor.email,
    passportNo: updates.passportNo !== undefined ? updates.passportNo : survivor.passportNo,
  };
}

const PATIENT_MERGE_INCLUDE = {
  // Only ids: the merge never reads or changes anything about these rows
  // beyond their `patientId` pointer, so nothing else needs fetching —
  // each row's own full data stays exactly where it already lives, in its
  // own table, completely untouched by this transaction.
  leads: { select: { id: true } },
  treatmentPlans: { select: { id: true } },
  media: { select: { id: true } },
  documents: { select: { id: true } },
  operations: { select: { id: true } },
  // Answers need more than an id: conflict resolution (below) compares
  // `value`/`detail`/`updatedAt` directly.
  answers: { select: { id: true, questionId: true, value: true, detail: true, updatedAt: true } },
} as const;

type PatientForMerge = Prisma.PatientGetPayload<{ include: typeof PATIENT_MERGE_INCLUDE }>;

/** Captures this patient's full scalar row plus every related row's id
 * (never the related rows' own fields — see `PATIENT_MERGE_INCLUDE`'s own
 * note) into a JSON-safe plain object. Written for both sides into
 * `PatientMerge.snapshot` — "store the exact state of both patients and
 * their relations" — and read back by `revertMerge` for the survivor side
 * specifically (the merged/loser side is stored for audit completeness;
 * revert never needs to reconstruct the loser's own scalar fields, since
 * the loser's row is never rewritten by the merge beyond `mergedIntoId`/
 * `mergedAt`, which `revertMerge` clears directly rather than round-
 * tripping through the snapshot). */
function toSnapshotPatientState(patient: PatientForMerge) {
  const { leads, treatmentPlans, media, documents, operations, answers, ...scalars } = patient;
  return {
    ...scalars,
    relationIds: {
      leads: leads.map((l) => l.id),
      treatmentPlans: treatmentPlans.map((p) => p.id),
      media: media.map((m) => m.id),
      documents: documents.map((d) => d.id),
      operations: operations.map((o) => o.id),
      medicalAnswers: answers.map((a) => a.id),
    },
  };
}

/** The inverse of `toSnapshotPatientState`'s scalar half — reconstructs
 * exactly the columns `buildScalarUpdates` can ever touch, for
 * `revertMerge` to restore verbatim. `birthDate` is read back as an ISO
 * string (Postgres's `Json` column has no Date type — `mergePatients`
 * itself runs the object through `JSON.parse(JSON.stringify(...))` before
 * writing it, which is exactly where a real `Date` became this string in
 * the first place) and converted back to a real `Date` here; every other
 * field round-trips through JSON unchanged. */
function restoredScalarsFromSnapshot(survivorSnapshot: Record<string, unknown>): MergeableScalarValues {
  return {
    firstName: survivorSnapshot.firstName as string,
    lastName: survivorSnapshot.lastName as string,
    email: survivorSnapshot.email as string | null,
    phone: survivorSnapshot.phone as string | null,
    phoneRaw: survivorSnapshot.phoneRaw as string,
    phoneE164: survivorSnapshot.phoneE164 as string | null,
    phoneInvalid: survivorSnapshot.phoneInvalid as boolean,
    passportNo: survivorSnapshot.passportNo as string | null,
    birthDate: survivorSnapshot.birthDate ? new Date(survivorSnapshot.birthDate as string) : null,
    nativeLang: survivorSnapshot.nativeLang as string | null,
    contactLang: survivorSnapshot.contactLang as string | null,
    addressLine: survivorSnapshot.addressLine as string | null,
    zipCode: survivorSnapshot.zipCode as string | null,
    city: survivorSnapshot.city as string | null,
    countryCode: survivorSnapshot.countryCode as string | null,
    weightKg: survivorSnapshot.weightKg as number | null,
    heightCm: survivorSnapshot.heightCm as number | null,
  };
}

interface MovedRelationIds {
  leads: string[];
  treatmentPlans: string[];
  media: string[];
  documents: string[];
  operations: string[];
  medicalAnswers: string[];
}

interface OverriddenMedicalAnswer {
  questionId: string;
  previousValue: string | null;
  previousDetail: string | null;
}

interface StoredMergeSnapshot {
  survivor: Record<string, unknown> & { relationIds: MovedRelationIds };
  merged: Record<string, unknown> & { relationIds: MovedRelationIds };
  moved: MovedRelationIds;
  overriddenMedicalAnswers: OverriddenMedicalAnswer[];
  fieldChoices: PatientFieldChoices;
}

export interface MergePatientsResult {
  mergeId: string;
}

/**
 * The merge transaction. `messages` (plan-phase3.md §3.4's WhatsApp
 * `Message` model) isn't built yet — there's nothing to fetch or repoint
 * until that model exists; extending this function's relation list is
 * that task's own job once it lands, not a gap in this one. `operations`
 * (Phase 2) *is* repointed here even though the plan's own §3.2 FK list
 * omits it — leaving a patient's scheduled flights/transfers attached to
 * the now-hidden loser would be a real data-integrity gap, not a
 * deliberate scope boundary the way `messages` is.
 */
export async function mergePatients(
  clinicId: string,
  adminId: string,
  survivorId: string,
  mergedId: string,
  fieldChoices: PatientFieldChoices,
): Promise<MergePatientsResult> {
  if (survivorId === mergedId) throw new Error("Cannot merge a patient into itself");

  return prisma.$transaction(async (tx) => {
    const [survivor, loser] = await Promise.all([
      tx.patient.findUnique({ where: { id: survivorId }, include: PATIENT_MERGE_INCLUDE }),
      tx.patient.findUnique({ where: { id: mergedId }, include: PATIENT_MERGE_INCLUDE }),
    ]);
    if (!survivor || survivor.clinicId !== clinicId || survivor.deletedAt) throw new Error("Survivor patient not found");
    if (!loser || loser.clinicId !== clinicId || loser.deletedAt) throw new Error("Patient to merge not found");
    if (survivor.mergedIntoId) throw new Error("The survivor has itself already been merged into another patient");
    if (loser.mergedIntoId) throw new Error("This patient has already been merged");

    // Pinned once and reused for every write below (`PatientMerge.createdAt`
    // included) — `revertMerge`'s diff check compares this exact instant
    // against both patients' `updatedAt`, so every row this transaction
    // touches must agree on precisely the same timestamp, not whatever
    // `@updatedAt`/`@default(now())` would independently generate per
    // statement.
    const now = new Date();

    /* ---- Medical answers: resolve conflicts before repointing anything.
     * A shared question's `[patientId, questionId]` unique constraint
     * means the survivor's and loser's answers can never both end up
     * under `survivorId` — the newer one's *value* wins on the survivor's
     * existing row; the older one is left exactly where it is, still
     * attached to the loser (never deleted), so it stays independently
     * queryable, not just recoverable from this merge's own snapshot. */
    const survivorAnswersByQuestion = new Map(survivor.answers.map((a) => [a.questionId, a]));
    const overriddenAnswers: OverriddenMedicalAnswer[] = [];
    const loserAnswerIdsToMove: string[] = [];

    for (const loserAnswer of loser.answers) {
      const survivorAnswer = survivorAnswersByQuestion.get(loserAnswer.questionId);
      if (!survivorAnswer) {
        loserAnswerIdsToMove.push(loserAnswer.id);
        continue;
      }
      if (loserAnswer.updatedAt > survivorAnswer.updatedAt) {
        overriddenAnswers.push({ questionId: loserAnswer.questionId, previousValue: survivorAnswer.value, previousDetail: survivorAnswer.detail });
        await tx.medicalAnswer.update({
          where: { id: survivorAnswer.id },
          data: { value: loserAnswer.value, detail: loserAnswer.detail, updatedAt: now },
        });
      }
      // Else the survivor's answer is already newer (or equal) — no
      // action; the loser's answer for this question simply stays put.
    }

    if (loserAnswerIdsToMove.length > 0) {
      await tx.medicalAnswer.updateMany({ where: { id: { in: loserAnswerIdsToMove } }, data: { patientId: survivorId } });
    }

    /* ---- Repoint every other relation from the loser to the survivor ---- */
    const leadIds = loser.leads.map((l) => l.id);
    const planIds = loser.treatmentPlans.map((p) => p.id);
    const mediaIds = loser.media.map((m) => m.id);
    const documentIds = loser.documents.map((d) => d.id);
    const operationIds = loser.operations.map((o) => o.id);

    await Promise.all([
      leadIds.length ? tx.lead.updateMany({ where: { id: { in: leadIds }, clinicId }, data: { patientId: survivorId } }) : null,
      planIds.length ? tx.treatmentPlan.updateMany({ where: { id: { in: planIds }, clinicId }, data: { patientId: survivorId } }) : null,
      mediaIds.length ? tx.patientMedia.updateMany({ where: { id: { in: mediaIds }, clinicId }, data: { patientId: survivorId } }) : null,
      documentIds.length ? tx.patientDocument.updateMany({ where: { id: { in: documentIds }, clinicId }, data: { patientId: survivorId } }) : null,
      operationIds.length ? tx.operation.updateMany({ where: { id: { in: operationIds }, clinicId }, data: { patientId: survivorId } }) : null,
    ]);

    /* ---- Apply the admin's field choices and recompute completeness ---- */
    const scalarUpdates = buildScalarUpdates(fieldChoices, loser);
    const hasMedicalAnswers = survivor.answers.length > 0 || loserAnswerIdsToMove.length > 0;
    const completeness = calculateCompleteness(mergedCompletenessInput(survivor, scalarUpdates), hasMedicalAnswers);

    await tx.patient.update({
      where: { id: survivorId },
      data: { ...scalarUpdates, completeness, updatedAt: now },
    });

    /* ---- Mark the loser merged — the row itself is never deleted ---- */
    await tx.patient.update({
      where: { id: mergedId },
      data: { mergedIntoId: survivorId, mergedAt: now, updatedAt: now },
    });

    /* ---- Snapshot, written before this function returns (not before the
     * FKs above — Postgres only makes these writes visible to readers
     * outside this transaction once it commits as a whole, so there's no
     * window where a partial merge is observable either way; ordering
     * here is for readability, not correctness) ---- */
    const snapshot: StoredMergeSnapshot = {
      survivor: toSnapshotPatientState(survivor),
      merged: toSnapshotPatientState(loser),
      moved: { leads: leadIds, treatmentPlans: planIds, media: mediaIds, documents: documentIds, operations: operationIds, medicalAnswers: loserAnswerIdsToMove },
      overriddenMedicalAnswers: overriddenAnswers,
      fieldChoices,
    };

    const merge = await tx.patientMerge.create({
      data: {
        clinicId,
        survivorId,
        mergedId,
        performedById: adminId,
        // `JSON.parse(JSON.stringify(...))` normalizes every `Date` in the
        // snapshot to a plain ISO string first — Prisma's `Json` input has
        // no Date type of its own, and passing one through unconverted
        // throws rather than silently stringifying it.
        snapshot: JSON.parse(JSON.stringify(snapshot)) as Prisma.InputJsonValue,
        createdAt: now,
      },
    });

    await tx.auditLog.create({
      data: { userId: adminId, clinicId, action: "MERGED", entityType: "Patient", entityId: survivorId, details: { mergedId, mergeId: merge.id } },
    });

    return { mergeId: merge.id };
  });
}

/**
 * Reverts a merge — restores the survivor's pre-merge scalar fields,
 * un-merges the loser, and repoints every relation `mergePatients` moved
 * back to exactly where it came from, using the `moved` id lists recorded
 * in the snapshot rather than "everything currently pointing at the
 * survivor" (which could include rows created legitimately *after* the
 * merge, that must never be swept back onto the loser).
 *
 * Blocked entirely if either patient has been edited since the merge
 * (plan-phase3.md §3.2's own rule) — a partial, best-effort revert onto
 * data that has since moved on would be worse than refusing outright.
 */
export async function revertMerge(clinicId: string, adminId: string, mergeId: string): Promise<void> {
  return prisma.$transaction(async (tx) => {
    const merge = await tx.patientMerge.findUnique({ where: { id: mergeId } });
    if (!merge || merge.clinicId !== clinicId) throw new Error("Merge record not found");
    if (merge.revertedAt) throw new Error("This merge has already been reverted");

    const [survivor, loser] = await Promise.all([
      tx.patient.findUnique({ where: { id: merge.survivorId } }),
      tx.patient.findUnique({ where: { id: merge.mergedId } }),
    ]);
    if (!survivor || survivor.clinicId !== clinicId) throw new Error("Survivor patient not found");
    if (!loser || loser.clinicId !== clinicId) throw new Error("Merged patient not found");

    if (survivor.updatedAt.getTime() !== merge.createdAt.getTime() || loser.updatedAt.getTime() !== merge.createdAt.getTime()) {
      throw new Error("Cannot revert: one or both patients have been modified since this merge");
    }

    const snapshot = merge.snapshot as unknown as StoredMergeSnapshot;
    const now = new Date();

    /* ---- Restore the survivor's pre-merge fields, recomputed completeness ---- */
    const restoredScalars = restoredScalarsFromSnapshot(snapshot.survivor);
    const hasMedicalAnswers = snapshot.survivor.relationIds.medicalAnswers.length > 0;
    const completeness = calculateCompleteness(
      {
        firstName: restoredScalars.firstName,
        lastName: restoredScalars.lastName,
        phoneE164: restoredScalars.phoneE164,
        phoneInvalid: restoredScalars.phoneInvalid,
        birthDate: restoredScalars.birthDate,
        countryCode: restoredScalars.countryCode,
        email: restoredScalars.email,
        passportNo: restoredScalars.passportNo,
      },
      hasMedicalAnswers,
    );

    await tx.patient.update({
      where: { id: merge.survivorId },
      data: { ...restoredScalars, completeness, updatedAt: now },
    });

    /* ---- Un-merge the loser ---- */
    await tx.patient.update({
      where: { id: merge.mergedId },
      data: { mergedIntoId: null, mergedAt: null, updatedAt: now },
    });

    /* ---- Repoint every relation back to the loser ---- */
    const { moved } = snapshot;
    await Promise.all([
      moved.leads.length ? tx.lead.updateMany({ where: { id: { in: moved.leads }, clinicId }, data: { patientId: merge.mergedId } }) : null,
      moved.treatmentPlans.length
        ? tx.treatmentPlan.updateMany({ where: { id: { in: moved.treatmentPlans }, clinicId }, data: { patientId: merge.mergedId } })
        : null,
      moved.media.length ? tx.patientMedia.updateMany({ where: { id: { in: moved.media }, clinicId }, data: { patientId: merge.mergedId } }) : null,
      moved.documents.length
        ? tx.patientDocument.updateMany({ where: { id: { in: moved.documents }, clinicId }, data: { patientId: merge.mergedId } })
        : null,
      moved.operations.length
        ? tx.operation.updateMany({ where: { id: { in: moved.operations }, clinicId }, data: { patientId: merge.mergedId } })
        : null,
      moved.medicalAnswers.length
        ? tx.medicalAnswer.updateMany({ where: { id: { in: moved.medicalAnswers } }, data: { patientId: merge.mergedId } })
        : null,
    ]);

    /* ---- Undo medical-answer overrides on the survivor ---- */
    for (const override of snapshot.overriddenMedicalAnswers) {
      await tx.medicalAnswer.updateMany({
        where: { patientId: merge.survivorId, questionId: override.questionId },
        data: { value: override.previousValue, detail: override.previousDetail, updatedAt: now },
      });
    }

    await tx.patientMerge.update({ where: { id: mergeId }, data: { revertedAt: now, revertedById: adminId } });

    await tx.auditLog.create({
      data: {
        userId: adminId,
        clinicId,
        action: "MERGE_REVERTED",
        entityType: "Patient",
        entityId: merge.survivorId,
        details: { mergeId, mergedId: merge.mergedId },
      },
    });
  });
}

/* -------------------------------------------------------------------------
 * Task 3.2d — Review Queue + Merge History UI reads.
 * ---------------------------------------------------------------------- */

/** Not a `PENDING`-vs-not toggle — Task 3.2b's own decision to leave a
 * `DISMISSED`/`MERGED` row's `status` untouched on re-sweep only works if
 * something can still show a dismissed pair was reviewed, not silently
 * dropped. `reviewedAt`/`reviewedById` weren't written anywhere yet
 * (Task 3.2a's schema added the columns; nothing used them) — this is
 * that first write. */
export async function dismissDuplicateCandidate(clinicId: string, adminId: string, candidateId: string): Promise<void> {
  const candidate = await prisma.duplicateCandidate.findUnique({ where: { id: candidateId }, select: { clinicId: true } });
  if (!candidate || candidate.clinicId !== clinicId) throw new Error("Duplicate candidate not found");

  await prisma.duplicateCandidate.update({
    where: { id: candidateId },
    data: { status: "DISMISSED", reviewedById: adminId, reviewedAt: new Date() },
  });
}

export interface PatientMergeListRow {
  id: string;
  survivorId: string;
  survivorName: string;
  mergedId: string;
  mergedName: string;
  performedByName: string;
  reason: string | null;
  createdAt: Date;
  revertedAt: Date | null;
  revertedByName: string | null;
  /** True once `revertMerge`'s own diff check would refuse this merge —
   * computed here so the UI can disable/warn on the Revert button *before*
   * an admin clicks it and gets a thrown error back, not as a substitute
   * for that check (`revertMerge` re-verifies this itself, authoritatively,
   * inside its own transaction). Also true for an already-reverted merge
   * or a patient that's gone missing entirely — neither case has anything
   * left to revert. */
  revertBlocked: boolean;
}

/**
 * `PatientMerge` deliberately has no formal `@relation` to `Patient`/`User`
 * for `survivorId`/`mergedId`/`performedById`/`revertedById` (Task 3.2a's
 * own note on why — same convention as `Patient.mergedIntoId`), so their
 * display names are joined here in application code: one batched
 * `findMany` per side (never N+1 per merge row), keyed by id.
 */
export async function listPatientMerges(clinicId: string): Promise<PatientMergeListRow[]> {
  const merges = await prisma.patientMerge.findMany({ where: { clinicId }, orderBy: { createdAt: "desc" } });
  if (merges.length === 0) return [];

  const patientIds = Array.from(new Set(merges.flatMap((m) => [m.survivorId, m.mergedId])));
  const userIds = Array.from(new Set(merges.flatMap((m) => [m.performedById, m.revertedById]).filter((id): id is string => Boolean(id))));

  const [patients, users] = await Promise.all([
    prisma.patient.findMany({ where: { id: { in: patientIds } }, select: { id: true, firstName: true, lastName: true, updatedAt: true } }),
    prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, email: true } }),
  ]);

  const patientById = new Map(patients.map((p) => [p.id, p]));
  const userById = new Map(users.map((u) => [u.id, u]));

  return merges.map((merge) => {
    const survivor = patientById.get(merge.survivorId);
    const loser = patientById.get(merge.mergedId);
    const performedBy = userById.get(merge.performedById);
    const revertedBy = merge.revertedById ? userById.get(merge.revertedById) : undefined;

    const revertBlocked =
      Boolean(merge.revertedAt) ||
      !survivor ||
      !loser ||
      survivor.updatedAt.getTime() !== merge.createdAt.getTime() ||
      loser.updatedAt.getTime() !== merge.createdAt.getTime();

    return {
      id: merge.id,
      survivorId: merge.survivorId,
      survivorName: survivor ? `${survivor.firstName} ${survivor.lastName}`.trim() : "Unknown patient",
      mergedId: merge.mergedId,
      mergedName: loser ? `${loser.firstName} ${loser.lastName}`.trim() : "Unknown patient",
      performedByName: performedBy?.name || performedBy?.email || "Unknown user",
      reason: merge.reason,
      createdAt: merge.createdAt,
      revertedAt: merge.revertedAt,
      revertedByName: revertedBy ? revertedBy.name || revertedBy.email || null : null,
      revertBlocked,
    };
  });
}
