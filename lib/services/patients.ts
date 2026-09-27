import type { Patient, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { parsePhone } from "@/lib/phone";
import type { UpdatePatientInput } from "@/lib/validation/crm";

/* -------------------------------------------------------------------------
 * Phase 3 Task 3.1b — Patient module base service. `listPatientEnquiries`
 * and the media presign functions plan-phase3.md §3.1 also lists are out
 * of scope here — this task is schema + the completeness score + the two
 * reads/writes every later Patient task builds on (`getPatientById`,
 * `updatePatient`). Task 3.1c adds `listPatients` itself, below.
 * ---------------------------------------------------------------------- */

/** Just the fields the score actually reads — callers pass either a full
 * `Patient` row or, from `updatePatient`, a merged existing+incoming view
 * before the row is actually written, so the new completeness is computed
 * from the same data the write is about to persist rather than a stale
 * pre-update snapshot. */
export interface CompletenessInput {
  firstName: string;
  lastName: string;
  phoneE164: string | null;
  phoneInvalid: boolean;
  birthDate: Date | null;
  countryCode: string | null;
  email: string | null;
  passportNo: string | null;
}

/** Mirrors plan-phase3.md §3.1's weighting table exactly — total 100. */
const COMPLETENESS_WEIGHTS = {
  fullName: 20,
  phone: 20,
  birthDate: 15,
  countryCode: 10,
  email: 10,
  passportNo: 10,
  medicalAnswers: 15,
} as const;

/**
 * Scores a patient's record completeness 0-100. `hasMedicalAnswers` is
 * passed in rather than derived here (e.g. from `patient.answers.length`)
 * so this stays a pure function — the caller decides how fresh that count
 * needs to be, and a Levenshtein-style in-memory pass over every patient
 * for a list view never needs a per-row `MedicalAnswer` query just to
 * satisfy this signature.
 *
 * `fullName` isn't a real column (`Patient` has `firstName`/`lastName`,
 * not a combined field) — scored as "both names present" instead, the
 * same derivation `lib/services/import/importer.ts`'s `fullNameFrom`
 * already uses for display purposes elsewhere in this app.
 */
export function calculateCompleteness(patient: CompletenessInput, hasMedicalAnswers: boolean): number {
  let score = 0;

  if (`${patient.firstName} ${patient.lastName}`.trim()) score += COMPLETENESS_WEIGHTS.fullName;
  // "must be valid/present" — an unparsable phone number is still saved
  // (see `Lead.phoneInvalid`'s own precedent), just never credited here.
  if (patient.phoneE164?.trim() && !patient.phoneInvalid) score += COMPLETENESS_WEIGHTS.phone;
  if (patient.birthDate) score += COMPLETENESS_WEIGHTS.birthDate;
  if (patient.countryCode?.trim()) score += COMPLETENESS_WEIGHTS.countryCode;
  if (patient.email?.trim()) score += COMPLETENESS_WEIGHTS.email;
  if (patient.passportNo?.trim()) score += COMPLETENESS_WEIGHTS.passportNo;
  if (hasMedicalAnswers) score += COMPLETENESS_WEIGHTS.medicalAnswers;

  return score;
}

/**
 * Fetches a patient and writes a `VIEWED` `AuditLog` entry — plan-
 * phase3.md §3.1's acceptance criterion "opening a patient record writes
 * an audit entry naming the viewer." Returns `null` for a wrong-clinic or
 * soft-deleted id (same not-found convention `getOperationById` already
 * established) rather than throwing, and deliberately writes no audit
 * entry in that case — nothing was actually viewed.
 */
export async function getPatientById(clinicId: string, patientId: string, actorId: string): Promise<Patient | null> {
  const patient = await prisma.patient.findUnique({ where: { id: patientId } });
  if (!patient || patient.clinicId !== clinicId || patient.deletedAt) return null;

  await prisma.auditLog.create({
    data: { userId: actorId, clinicId, action: "VIEWED", entityType: "Patient", entityId: patientId },
  });

  return patient;
}

/**
 * Updates a patient's record and recomputes `completeness` in the same
 * write — every field here is independently optional, and a key `input`
 * doesn't carry is left untouched on the row, not cleared (see
 * `updatePatientSchema`'s own note on why this schema has no "clear a
 * field back to null" path yet). Completeness is scored against the
 * *merged* view (existing row + whatever this call is changing), so it
 * reflects the row this write is about to produce, not the one before it.
 */
export async function updatePatient(
  clinicId: string,
  actorId: string,
  patientId: string,
  input: UpdatePatientInput,
): Promise<Patient> {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.patient.findUnique({ where: { id: patientId } });
    if (!existing || existing.clinicId !== clinicId || existing.deletedAt) throw new Error("Patient not found");

    const parsedPhone = input.phone ? parsePhone(input.phone) : null;
    const nextEmail = input.email || undefined;

    const merged: CompletenessInput = {
      firstName: input.firstName ?? existing.firstName,
      lastName: input.lastName ?? existing.lastName,
      email: nextEmail ?? existing.email,
      phoneE164: input.phone ? parsedPhone?.e164 ?? null : existing.phoneE164,
      phoneInvalid: input.phone ? (parsedPhone ? !parsedPhone.valid : true) : existing.phoneInvalid,
      birthDate: input.birthDate ?? existing.birthDate,
      countryCode: input.countryCode ?? existing.countryCode,
      passportNo: input.passportNo ?? existing.passportNo,
    };

    const hasMedicalAnswers = (await tx.medicalAnswer.count({ where: { patientId } })) > 0;

    const updated = await tx.patient.update({
      where: { id: patientId },
      data: {
        firstName: input.firstName,
        lastName: input.lastName,
        email: nextEmail,
        passportNo: input.passportNo,
        birthDate: input.birthDate,
        nativeLang: input.nativeLang,
        contactLang: input.contactLang,
        addressLine: input.addressLine,
        zipCode: input.zipCode,
        city: input.city,
        countryCode: input.countryCode,
        weightKg: input.weightKg,
        heightCm: input.heightCm,
        ...(input.phone
          ? {
              phone: input.phone,
              phoneRaw: input.phone,
              phoneE164: parsedPhone?.e164 ?? undefined,
              phoneInvalid: parsedPhone ? !parsedPhone.valid : true,
            }
          : {}),
        completeness: calculateCompleteness(merged, hasMedicalAnswers),
      },
    });

    // Keep the linked lead(s) showing the same contact details the agent
    // just saved here — the lead page's header and Overview read the lead.
    await tx.lead.updateMany({
      where: { patientId },
      data: {
        fullName: `${updated.firstName} ${updated.lastName}`.trim() || null,
        email: updated.email,
        contactLang: updated.contactLang,
        ...(updated.countryCode ? { country: updated.countryCode } : {}),
        ...(input.phone ? { phoneRaw: updated.phoneRaw, phoneE164: updated.phoneE164, phoneInvalid: updated.phoneInvalid } : {}),
      },
    });

    await tx.auditLog.create({
      data: {
        userId: actorId,
        clinicId,
        action: "UPDATED",
        entityType: "Patient",
        entityId: patientId,
        details: { fields: Object.keys(input) },
      },
    });

    return updated;
  });
}

/* -------------------------------------------------------------------------
 * Task 3.1c — the patient list: search, filters, pagination.
 * ---------------------------------------------------------------------- */

export interface PatientFilters {
  /** Matched against `firstName`/`lastName` (insensitive — there's no
   * single `fullName` column on `Patient`, unlike `Lead`), `email`
   * (insensitive), and `phoneE164`/`passportNo`/`externalId` (exact) — the
   * plan's own "Global OR" search fields. */
  search?: string;
  countryCode?: string;
  /** `completeness < 60` — mirrors plan-phase3.md §3.1's "needs completion"
   * threshold exactly. */
  needsCompletion?: boolean;
  /** `true` -> `importedFrom` is set (a Phase 2 MedicalCRM row); `false` ->
   * it's null (created natively). Omitted entirely means "don't filter". */
  imported?: boolean;
  hasUpcomingOperation?: boolean;
}

export interface ListPatientsScope {
  userId: string;
  /** Same `viewAllLeads`-or-ADMIN computation `listLeads`/`needsAttention`
   * already use (lib/services/leads.ts) — Patients has no scope flag of its
   * own, since patient visibility here is defined entirely in terms of
   * Lead assignment (see the `leads.some` clause below), not a separate
   * permission. */
  viewAll: boolean;
}

export interface ListPatientsParams {
  clinicId: string;
  scope: ListPatientsScope;
  filters: PatientFilters;
  page: number;
  perPage: number;
}

const PATIENT_LIST_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
  phoneE164: true,
  phoneInvalid: true,
  countryCode: true,
  completeness: true,
  importedFrom: true,
  createdAt: true,
} as const;

export type PatientListRow = Prisma.PatientGetPayload<{ select: typeof PATIENT_LIST_SELECT }>;

export interface ListPatientsResult {
  rows: PatientListRow[];
  total: number;
}

/**
 * Server-side filtered, paginated patient list — the same `findMany` +
 * `count` shape as `lib/services/leads.ts`'s `listLeads`, so a 10k-row
 * clinic never has more than one page (`perPage`, typically 25) of full
 * rows in memory: every filter below, including `search`, folds into the
 * Prisma `where` and is evaluated by Postgres, not fetched-then-filtered
 * in Node the way `findPatientMatchesForAttributes`'s fuzzy pass is.
 *
 * `scope` is authoritative, exactly like `listLeads`'s own: when `viewAll`
 * is false this doesn't take an `agentId`-style filter to narrow by (the
 * plan gives Patients no such filter), it simply restricts to patients
 * with at least one `Lead` assigned to the caller — a patient with zero
 * leads (e.g. created directly, never through conversion) is invisible to
 * a non-`viewAll` caller under this rule, matching "this userId is the
 * assigned agent on at least one associated Lead" literally.
 */
export interface PatientOptionRow {
  id: string;
  firstName: string;
  lastName: string;
}

/**
 * Every patient the caller may see, as `{ id, name }` only — for pickers
 * (e.g. the scheduling board's appointment form), which need the whole
 * visible set rather than one page of `listPatients`. Same visibility rule
 * as `listPatients`: non-`viewAll` callers only see patients with a lead
 * assigned to them.
 */
export function listPatientOptions(clinicId: string, scope: { userId: string; viewAll: boolean }): Promise<PatientOptionRow[]> {
  return prisma.patient.findMany({
    where: { clinicId, deletedAt: null, ...(scope.viewAll ? {} : { leads: { some: { assignedToId: scope.userId } } }) },
    select: { id: true, firstName: true, lastName: true },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
}

export async function listPatients(params: ListPatientsParams): Promise<ListPatientsResult> {
  const { clinicId, scope, filters, page, perPage } = params;
  const now = new Date();

  const where: Prisma.PatientWhereInput = { clinicId, deletedAt: null };
  // Independent `OR` groups (search, and the upcoming-operation check below)
  // can't both be assigned to `where.OR` — the second would silently
  // overwrite the first — so each gets its own `where.AND` entry instead,
  // same reasoning `listLeads` already documents for its own `andConditions`.
  const andConditions: Prisma.PatientWhereInput[] = [];

  if (!scope.viewAll) {
    where.leads = { some: { assignedToId: scope.userId } };
  }

  if (filters.search) {
    const search = filters.search;
    // Phone search must tolerate however the agent typed it — fully
    // international with spaces ("+90 531 660 88 41"), local trunk-prefixed
    // ("05316608841"), or the country code without a leading "+"
    // ("905316608841") — none of which match the canonical `phoneE164`
    // string a row actually stores (e.g. "+905316608841") via the plain
    // equality check below on their own. `parsePhone`'s own `hintCountry`
    // param (lib/phone.ts) is what closes that gap: without a hint,
    // libphonenumber-js can't resolve a number with no leading "+" at all
    // (confirmed empirically — "05316608841"/"905316608841" both fail to
    // parse unhinted, every format parses correctly once hinted "TR"). "TR"
    // is this app's own single-clinic deployment region (`Clinic.timezone`'s
    // own "Europe/Istanbul" default) — the one hint worth trying.
    const normalizedSearchPhone = parsePhone(search, "TR");
    andConditions.push({
      OR: [
        { firstName: { contains: search, mode: "insensitive" } },
        { lastName: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
        { phoneE164: search },
        ...(normalizedSearchPhone.valid && normalizedSearchPhone.e164 ? [{ phoneE164: normalizedSearchPhone.e164 }] : []),
        { passportNo: search },
        { externalId: search },
      ],
    });
  }

  if (filters.countryCode) where.countryCode = filters.countryCode;
  if (filters.needsCompletion) where.completeness = { lt: 60 };
  if (filters.imported === true) where.importedFrom = { not: null };
  if (filters.imported === false) where.importedFrom = null;

  if (filters.hasUpcomingOperation) {
    // `Operation` itself has no `scheduledAt` column — the plan's own
    // wording assumes one, but the actual schedule lives on its
    // `OperationFlight`/`OperationTransfer` children (each with their own
    // `scheduledAt`). Mirrors `lib/services/operations.ts`'s own `listOperations`
    // date-window filter (`where.OR = [{ flights: { some: { scheduledAt: window } } },
    // { transfers: { some: { scheduledAt: window } } }]`) rather than
    // inventing a different rule here.
    andConditions.push({
      operations: {
        some: {
          status: { in: ["SCHEDULED", "CONFIRMED"] },
          deletedAt: null,
          OR: [{ flights: { some: { scheduledAt: { gte: now } } } }, { transfers: { some: { scheduledAt: { gte: now } } } }],
        },
      },
    });
  }

  if (andConditions.length > 0) where.AND = andConditions;

  const [rows, total] = await Promise.all([
    prisma.patient.findMany({
      where,
      select: PATIENT_LIST_SELECT,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * perPage,
      take: perPage,
    }),
    prisma.patient.count({ where }),
  ]);

  return { rows, total };
}

/* -------------------------------------------------------------------------
 * Task 3.1d — Patient detail tabs: enquiry history, treatment plans, and
 * medical answers. Each is its own narrow read (not folded into
 * `getPatientById`) so that function's contract — a plain `Patient` row
 * plus its `VIEWED` audit side effect, Task 3.1b's own scope — stays
 * unchanged for `updatePatient`'s existing callers, and each tab only
 * fetches the relations it actually renders.
 * ---------------------------------------------------------------------- */

const PATIENT_ENQUIRY_SELECT = {
  id: true,
  createdAt: true,
  source: { select: { name: true } },
  assignedTo: { select: { name: true, email: true } },
  stage: { select: { name: true, color: true, kind: true } },
} as const;

export type PatientEnquiryRow = Prisma.LeadGetPayload<{ select: typeof PATIENT_ENQUIRY_SELECT }>;

/**
 * Every `Lead` ever linked to this patient, newest first — plan-phase3.md
 * §3.1's "this is the tab that earns the module": a coordinator about to
 * quote wants to know this is the third time someone has asked. `Lead` is
 * `clinicId`-scoped directly (unlike `MedicalAnswer` below), so the
 * `clinicId` in this `where` is enough on its own to keep a wrong-clinic
 * `patientId` from ever returning another clinic's leads — no separate
 * ownership check needed first.
 */
export function listPatientEnquiries(clinicId: string, patientId: string): Promise<PatientEnquiryRow[]> {
  return prisma.lead.findMany({
    where: { clinicId, patientId },
    select: PATIENT_ENQUIRY_SELECT,
    orderBy: { createdAt: "desc" },
  });
}

const PATIENT_TREATMENT_PLAN_SELECT = {
  id: true,
  title: true,
  status: true,
  currency: true,
  totalMinor: true,
  createdAt: true,
  validUntil: true,
} as const;

export type PatientTreatmentPlanRow = Prisma.TreatmentPlanGetPayload<{ select: typeof PATIENT_TREATMENT_PLAN_SELECT }>;

/** Excludes soft-deleted plans (`deletedAt: null`) — same discipline every
 * other treatment-plan read in this app already applies (see
 * `TreatmentPlan.deletedAt`'s own SEC-07 note). */
export function listPatientTreatmentPlans(clinicId: string, patientId: string): Promise<PatientTreatmentPlanRow[]> {
  return prisma.treatmentPlan.findMany({
    where: { clinicId, patientId, deletedAt: null },
    select: PATIENT_TREATMENT_PLAN_SELECT,
    orderBy: { createdAt: "desc" },
  });
}

const PATIENT_MEDICAL_ANSWER_SELECT = {
  id: true,
  value: true,
  detail: true,
  question: { select: { textEn: true, isCritical: true, answerType: true } },
} as const;

export type PatientMedicalAnswerRow = Prisma.MedicalAnswerGetPayload<{ select: typeof PATIENT_MEDICAL_ANSWER_SELECT }>;

/**
 * `MedicalAnswer` carries no `clinicId` of its own (unlike `Lead`/
 * `TreatmentPlan` above) — ownership is enforced through the `patient`
 * relation instead (`patient: { clinicId }`), same as how
 * `getPatientById`/`updatePatient` verify a fetched row's `clinicId`
 * before trusting it, just expressed as a `where` clause instead of a
 * post-fetch check since this reads through a relation with no row of its
 * own to check first. Ordered by the question's own `sortOrder` (the
 * clinic's configured questionnaire order — Definitions > Medical
 * Questions), not creation time, so this reads the same top-to-bottom as
 * the questionnaire itself was presented.
 */
export function listPatientMedicalAnswers(clinicId: string, patientId: string): Promise<PatientMedicalAnswerRow[]> {
  return prisma.medicalAnswer.findMany({
    where: { patientId, patient: { clinicId } },
    select: PATIENT_MEDICAL_ANSWER_SELECT,
    orderBy: { question: { sortOrder: "asc" } },
  });
}

export interface PortalMedicalAnswerInput {
  questionId: string;
  value?: string;
  detail?: string;
}

/**
 * Task 4.3/4.4, Step 2 — the Patient Portal's own medical-history
 * submission. Takes a bare `patientId` (a verified `PortalToken` already
 * establishes that grant — see app/actions/portal.ts's own token-gated
 * action) rather than a `clinicId`/`actorId` pair, unlike every other
 * write in this file.
 *
 * Every `questionId` is checked against this patient's own clinic's
 * *active* `MedicalQuestion` set before being trusted — `MedicalAnswer`
 * carries no `clinicId` of its own (same note `listPatientMedicalAnswers`
 * already gives), so without this check a crafted request could attach an
 * answer to a question belonging to a different clinic entirely.
 *
 * Task 4.4 — a patient's submission never overwrites a `CLINICIAN`-sourced
 * answer that differs from it: the clinician's `value`/`detail`/`source`
 * stay exactly as recorded, the patient's version goes into
 * `patientConflictValue`/`patientConflictDetail`, `hasConflict` is set so
 * staff can find it, and an `AuditLog` entry records the collision. The
 * flag stays set across repeat submissions until the patient's answer
 * matches the clinician's again (nothing today
 * reads `hasConflict` in a UI of its own yet — this is the data + audit
 * trail a future review screen builds on, not that screen itself, which
 * this task's own scope doesn't ask for). A patient revising their own
 * earlier answer (`source: "PATIENT"` already) is never a conflict — that
 * is exactly what "revise your questionnaire" ought to mean, freely.
 *
 * Recomputes `completeness` in the same transaction, same "merged view,
 * not a stale pre-update snapshot" discipline `updatePatient` already
 * establishes.
 */
export async function submitPortalMedicalAnswers(patientId: string, answers: PortalMedicalAnswerInput[]): Promise<void> {
  if (answers.length === 0) return;

  await prisma.$transaction(async (tx) => {
    const patient = await tx.patient.findUnique({
      where: { id: patientId },
      select: {
        clinicId: true,
        deletedAt: true,
        firstName: true,
        lastName: true,
        email: true,
        phoneE164: true,
        phoneInvalid: true,
        birthDate: true,
        countryCode: true,
        passportNo: true,
      },
    });
    if (!patient || patient.deletedAt) throw new Error("Patient not found");

    const activeQuestions = await tx.medicalQuestion.findMany({
      where: { clinicId: patient.clinicId, isActive: true },
      select: { id: true },
    });
    const validQuestionIds = new Set(activeQuestions.map((question) => question.id));

    const existingAnswers = await tx.medicalAnswer.findMany({
      where: { patientId, questionId: { in: answers.map((answer) => answer.questionId) } },
      select: { id: true, questionId: true, value: true, source: true },
    });
    const existingByQuestionId = new Map(existingAnswers.map((answer) => [answer.questionId, answer]));

    for (const answer of answers) {
      if (!validQuestionIds.has(answer.questionId)) {
        throw new Error("One or more questions could not be found");
      }

      const existing = existingByQuestionId.get(answer.questionId);

      if (existing?.source === "CLINICIAN") {
        // Never written over: the clinician's answer stays the record of
        // truth, the patient's disagreement is held beside it for review.
        const isConflict = (existing.value ?? "") !== (answer.value ?? "");
        await tx.medicalAnswer.update({
          where: { id: existing.id },
          data: {
            hasConflict: isConflict,
            patientConflictValue: isConflict ? (answer.value ?? null) : null,
            patientConflictDetail: isConflict ? (answer.detail ?? null) : null,
          },
        });
        if (!isConflict) continue;

        await tx.auditLog.create({
          data: {
            // No CRM `User` acted here — the patient did, through the
            // portal. Same unconstrained sentinel `updatePortalOfferStatus`
            // (lib/services/portal.ts) already uses for `Activity.userId`
            // — neither column carries a foreign key.
            userId: "portal",
            clinicId: patient.clinicId,
            action: "PORTAL_ANSWER_CONFLICT",
            entityType: "MedicalAnswer",
            entityId: existing.id,
            details: { questionId: answer.questionId, clinicianValue: existing.value, patientValue: answer.value ?? null },
          },
        });
        continue;
      }

      await tx.medicalAnswer.upsert({
        where: { patientId_questionId: { patientId, questionId: answer.questionId } },
        create: { patientId, questionId: answer.questionId, value: answer.value, detail: answer.detail, source: "PATIENT" },
        update: { value: answer.value, detail: answer.detail, source: "PATIENT" },
      });
    }

    await tx.patient.update({
      where: { id: patientId },
      data: { completeness: calculateCompleteness(patient, true) },
    });
  });
}
