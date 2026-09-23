import type { ImportEntityType, ImportRecordStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { parsePhone } from "@/lib/phone";
import { createLead, findPatientMatchesForAttributes } from "@/lib/services/leads";
import { calculateCompleteness, type CompletenessInput } from "@/lib/services/patients";
import { MedicalCrmClient, type MedicalCrmLead, type MedicalCrmPatient } from "@/lib/services/import/medicalcrm-client";

/** Records per page fetched from MedicalCRM in one `processImportBatch`
 * call — one call processes exactly one page of one phase (leads, then
 * patients), advancing `ImportBatch.cursor` either way. Keeping each call
 * to a single page is what makes this safely re-invokable by a cron tick
 * (Task 21) instead of needing to run an entire import start-to-finish
 * inside one request. */
const PAGE_SIZE = 50;

/** Opaque `ImportBatch.cursor` payload — JSON-encoded rather than a plain
 * string so it can carry both which phase we're in and which page of that
 * phase comes next. */
interface ImportCursor {
  phase: "leads" | "patients" | "done";
  page: number;
}

function parseCursor(raw: string | null): ImportCursor {
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<ImportCursor>;
      if (parsed.phase === "leads" || parsed.phase === "patients" || parsed.phase === "done") {
        return { phase: parsed.phase, page: typeof parsed.page === "number" ? parsed.page : 1 };
      }
    } catch {
      // Falls through to the default below — a corrupt cursor restarts the
      // batch from the beginning rather than crashing it.
    }
  }
  return { phase: "leads", page: 1 };
}

function encodeCursor(cursor: ImportCursor): string {
  return JSON.stringify(cursor);
}

export interface ImportBatchChunkResult {
  fetched: number;
  created: number;
  updated: number;
  skipped: number;
  errored: number;
  /** True once this batch has no more pages left in either phase — the
   * caller (eventually Task 21's cron) stops re-invoking once this is
   * true. */
  isComplete: boolean;
}

interface RecordOutcome {
  status: ImportRecordStatus;
  internalId: string | null;
  errorMessage: string | null;
}

function fullNameFrom(firstName: string | null, lastName: string | null): string | null {
  const name = [firstName, lastName]
    .filter((part) => part && part.trim())
    .join(" ")
    .trim();
  return name || null;
}

/**
 * The clinic-specific defaults an imported lead lands under: its own
 * MedicalCRM record carries no notion of *our* Source/Stage definitions, so
 * every imported lead needs somewhere sensible to start. Resolved once per
 * chunk, not per record — a clinic's default Source/Stage don't change
 * mid-batch. `null` means the clinic has no active MANUAL-kind Source or
 * NEW-kind Stage to fall back to, which the caller treats as every lead in
 * this chunk being un-importable rather than crashing the batch.
 */
async function resolveLeadDefaults(clinicId: string): Promise<{ sourceId: string; stageId: string } | null> {
  const [source, stage] = await Promise.all([
    prisma.source.findFirst({
      where: { clinicId, kind: "MANUAL", isActive: true },
      orderBy: { sortOrder: "asc" },
      select: { id: true },
    }),
    prisma.stage.findFirst({
      where: { clinicId, kind: "NEW", isActive: true },
      orderBy: { sortOrder: "asc" },
      select: { id: true },
    }),
  ]);
  if (!source || !stage) return null;
  return { sourceId: source.id, stageId: stage.id };
}

/**
 * Maps one MedicalCRM lead payload to a `createLead` call. Duplicate check
 * first, via the exact same matching engine (`findPatientMatchesForAttributes`,
 * factored out of Phase 1's `findPatientMatches`) the Convert flow already
 * uses — an exact or fuzzy hit is flagged `SKIPPED_DUPLICATE` with the
 * matched Patient's id for an Admin to review via the Merge Tool, never
 * auto-linked. A missing `phone` — the one field `createLeadSchema` itself
 * requires — is `ERRORED` rather than invented.
 */
async function importLeadRecord(
  clinicId: string,
  actorId: string,
  defaults: { sourceId: string; stageId: string } | null,
  payload: MedicalCrmLead,
): Promise<RecordOutcome> {
  if (!payload.phone || !payload.phone.trim()) {
    return { status: "ERRORED", internalId: null, errorMessage: "Missing required field: phone" };
  }
  if (!defaults) {
    return {
      status: "ERRORED",
      internalId: null,
      errorMessage: "No active MANUAL-kind Source or NEW-kind Stage configured for this clinic",
    };
  }

  const phoneRaw = payload.phone.trim();
  const parsedPhone = parsePhone(phoneRaw);
  const fullName = fullNameFrom(payload.first_name, payload.last_name);
  const email = payload.email?.trim() || null;

  const matches = await findPatientMatchesForAttributes(clinicId, { fullName, email, phoneE164: parsedPhone.e164 });
  const match = matches.exact[0] ?? matches.fuzzy[0];
  if (match) {
    return { status: "SKIPPED_DUPLICATE", internalId: match.id, errorMessage: null };
  }

  try {
    const lead = await createLead(clinicId, actorId, {
      fullName: fullName ?? undefined,
      phone: phoneRaw,
      email: email ?? undefined,
      country: undefined,
      gender: undefined,
      teamId: undefined,
      assignedToId: undefined,
      sourceId: defaults.sourceId,
      stageId: defaults.stageId,
      serviceIds: [],
    });
    return { status: "CREATED", internalId: lead.id, errorMessage: null };
  } catch (err) {
    return {
      status: "ERRORED",
      internalId: null,
      errorMessage: err instanceof Error ? err.message : "Unknown error creating lead",
    };
  }
}

/**
 * Maps one MedicalCRM patient payload directly to a `Patient` row — there's
 * no Lead in the picture for a standalone patient import, so `convertLead`
 * (which requires an existing Lead to convert) doesn't apply; this mirrors
 * that function's own CREATE-mode field mapping without its lead-linking
 * side effects. Requires *both* `first_name` and `last_name` — `Patient`'s
 * columns are non-nullable, and inventing a placeholder for a missing one
 * would be exactly the "fake data" this task forbids.
 */
async function importPatientRecord(clinicId: string, payload: MedicalCrmPatient): Promise<RecordOutcome> {
  const firstName = payload.first_name?.trim();
  const lastName = payload.last_name?.trim();
  if (!firstName || !lastName) {
    return { status: "ERRORED", internalId: null, errorMessage: "Missing required field: first_name and last_name" };
  }

  const fullName = fullNameFrom(payload.first_name, payload.last_name);
  const email = payload.email?.trim() || null;
  const phoneRaw = payload.phone?.trim() || null;
  const parsedPhone = phoneRaw ? parsePhone(phoneRaw) : null;

  const matches = await findPatientMatchesForAttributes(clinicId, {
    fullName,
    email,
    phoneE164: parsedPhone?.e164 ?? null,
  });
  const match = matches.exact[0] ?? matches.fuzzy[0];
  if (match) {
    return { status: "SKIPPED_DUPLICATE", internalId: match.id, errorMessage: null };
  }

  // Task 3.1's own completeness score — MedicalCRM's own export carries
  // no birthDate/countryCode/passportNo/questionnaire data this importer
  // maps onto those columns (see this function's own field list above),
  // so those simply score 0 here, same as any patient scores 0 for a
  // field nobody has ever filled in — not a bug specific to import, just
  // this batch's own starting point for an agent to complete later.
  const completenessInput: CompletenessInput = {
    firstName,
    lastName,
    email,
    phoneE164: parsedPhone?.e164 ?? null,
    phoneInvalid: parsedPhone ? !parsedPhone.valid : false,
    birthDate: null,
    countryCode: null,
    passportNo: null,
  };

  try {
    const patient = await prisma.patient.create({
      data: {
        clinicId,
        firstName,
        lastName,
        email: email ?? undefined,
        phone: phoneRaw ?? undefined,
        phoneRaw: phoneRaw ?? "",
        phoneE164: parsedPhone?.e164 ?? undefined,
        phoneInvalid: parsedPhone ? !parsedPhone.valid : false,
        completeness: calculateCompleteness(completenessInput, false),
      },
    });
    return { status: "CREATED", internalId: patient.id, errorMessage: null };
  } catch (err) {
    return {
      status: "ERRORED",
      internalId: null,
      errorMessage: err instanceof Error ? err.message : "Unknown error creating patient",
    };
  }
}

/**
 * Idempotency gate (Step 2.3): looks up the existing `ImportRecord` for this
 * `externalId`/`entityType` pair — deliberately not scoped to *this*
 * `importBatchId` (see the schema's own note on why), so a retried or
 * re-synced batch still recognizes work a previous batch already finished.
 * Only `CREATED`/`UPDATED` short-circuit as "already handled"; `ERRORED`
 * and `SKIPPED_DUPLICATE` are retried every run, since whatever blocked
 * them may no longer apply (a since-fixed payload, a since-reviewed
 * duplicate) — returns `null` for that no-op case so the caller knows not
 * to tally it.
 */
async function processExternalRecord(
  importBatchId: string,
  entityType: ImportEntityType,
  externalId: string,
  compute: () => Promise<RecordOutcome>,
): Promise<RecordOutcome | null> {
  const existing = await prisma.importRecord.findUnique({
    where: { externalId_entityType: { externalId, entityType } },
    select: { status: true },
  });
  if (existing && (existing.status === "CREATED" || existing.status === "UPDATED")) {
    return null;
  }

  const outcome = await compute();
  await prisma.importRecord.upsert({
    where: { externalId_entityType: { externalId, entityType } },
    create: { importBatchId, entityType, externalId, ...outcome },
    update: { importBatchId, ...outcome },
  });
  return outcome;
}

interface Tally {
  created: number;
  updated: number;
  skipped: number;
  errored: number;
}

function tally(outcome: RecordOutcome, counts: Tally): void {
  if (outcome.status === "CREATED") counts.created++;
  else if (outcome.status === "UPDATED") counts.updated++;
  else if (outcome.status === "SKIPPED_DUPLICATE") counts.skipped++;
  else counts.errored++;
}

/**
 * Processes exactly one page of one phase (leads, then patients) of a
 * MedicalCRM import — advances `ImportBatch.cursor` and stats either way,
 * so repeated calls safely walk the whole import to completion regardless
 * of when or how often they're made. A batch already `COMPLETED`/`FAILED`
 * is a no-op.
 */
export async function processImportBatch(clinicId: string, batchId: string): Promise<ImportBatchChunkResult> {
  const batch = await prisma.importBatch.findUnique({ where: { id: batchId } });
  if (!batch || batch.clinicId !== clinicId) throw new Error("Import batch not found");

  if (batch.status === "COMPLETED" || batch.status === "FAILED") {
    return { fetched: 0, created: 0, updated: 0, skipped: 0, errored: 0, isComplete: true };
  }

  const cursor = parseCursor(batch.cursor);
  if (cursor.phase === "done") {
    await prisma.importBatch.update({
      where: { id: batchId },
      data: { status: "COMPLETED", cursor: null, completedAt: new Date() },
    });
    return { fetched: 0, created: 0, updated: 0, skipped: 0, errored: 0, isComplete: true };
  }

  const client = new MedicalCrmClient();
  const actorId = batch.startedById;
  const counts: Tally = { created: 0, updated: 0, skipped: 0, errored: 0 };
  let fetched = 0;
  let nextCursor: ImportCursor;

  if (cursor.phase === "leads") {
    const page = await client.fetchLeads(cursor.page, PAGE_SIZE);
    fetched = page.length;

    if (page.length === 0) {
      nextCursor = { phase: "patients", page: 1 };
    } else {
      const defaults = await resolveLeadDefaults(clinicId);
      for (const leadPayload of page) {
        const outcome = await processExternalRecord(batch.id, "LEAD", leadPayload.id, () =>
          importLeadRecord(clinicId, actorId, defaults, leadPayload),
        );
        if (outcome) tally(outcome, counts);
      }
      nextCursor = { phase: "leads", page: cursor.page + 1 };
    }
  } else {
    const page = await client.fetchPatients(cursor.page, PAGE_SIZE);
    fetched = page.length;

    if (page.length === 0) {
      nextCursor = { phase: "done", page: 1 };
    } else {
      for (const patientPayload of page) {
        const outcome = await processExternalRecord(batch.id, "PATIENT", patientPayload.id, () =>
          importPatientRecord(clinicId, patientPayload),
        );
        if (outcome) tally(outcome, counts);
      }
      nextCursor = { phase: "patients", page: cursor.page + 1 };
    }
  }

  const isComplete = nextCursor.phase === "done";
  await prisma.importBatch.update({
    where: { id: batchId },
    data: {
      status: isComplete ? "COMPLETED" : "RUNNING",
      cursor: isComplete ? null : encodeCursor(nextCursor),
      completedAt: isComplete ? new Date() : null,
      totalFetched: { increment: fetched },
      totalCreated: { increment: counts.created },
      totalUpdated: { increment: counts.updated },
      totalSkipped: { increment: counts.skipped },
      totalErrored: { increment: counts.errored },
    },
  });

  return { fetched, ...counts, isComplete };
}
