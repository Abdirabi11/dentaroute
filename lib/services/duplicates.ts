import type { DupStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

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

const DUPLICATE_CANDIDATE_SELECT = {
  id: true,
  score: true,
  signals: true,
  status: true,
  reviewedById: true,
  reviewedAt: true,
  patientA: { select: { id: true, firstName: true, lastName: true, phoneE164: true, email: true, countryCode: true, completeness: true } },
  patientB: { select: { id: true, firstName: true, lastName: true, phoneE164: true, email: true, countryCode: true, completeness: true } },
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
