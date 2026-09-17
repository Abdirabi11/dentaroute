import type { z } from "zod";
import type {
  CountrySetting,
  Doctor,
  Hospital,
  Hotel,
  MedicalQuestion,
  Prisma,
  Service,
  Source,
  Stage,
  Tag,
  Team,
} from "@prisma/client";
import { prisma } from "@/lib/db";
import type {
  createCountrySettingSchema,
  createDoctorSchema,
  createHospitalSchema,
  createHotelSchema,
  createMedicalQuestionSchema,
  createServiceSchema,
  createSourceSchema,
  createStageSchema,
  createTagSchema,
  createTeamSchema,
  updateCountrySettingSchema,
  updateDoctorSchema,
  updateHospitalSchema,
  updateHotelSchema,
  updateMedicalQuestionSchema,
  updateServiceSchema,
  updateSourceSchema,
  updateStageSchema,
  updateTagSchema,
  updateTeamSchema,
} from "@/lib/validation/crm";

type CreateTeamInput = z.infer<typeof createTeamSchema>;
type UpdateTeamInput = z.infer<typeof updateTeamSchema>;
type CreateStageInput = z.infer<typeof createStageSchema>;
type UpdateStageInput = z.infer<typeof updateStageSchema>;
type CreateSourceInput = z.infer<typeof createSourceSchema>;
type UpdateSourceInput = z.infer<typeof updateSourceSchema>;
type CreateServiceInput = z.infer<typeof createServiceSchema>;
type UpdateServiceInput = z.infer<typeof updateServiceSchema>;
type CreateTagInput = z.infer<typeof createTagSchema>;
type UpdateTagInput = z.infer<typeof updateTagSchema>;
type CreateDoctorInput = z.infer<typeof createDoctorSchema>;
type UpdateDoctorInput = z.infer<typeof updateDoctorSchema>;
type CreateHospitalInput = z.infer<typeof createHospitalSchema>;
type UpdateHospitalInput = z.infer<typeof updateHospitalSchema>;
type CreateHotelInput = z.infer<typeof createHotelSchema>;
type UpdateHotelInput = z.infer<typeof updateHotelSchema>;
type CreateCountrySettingInput = z.infer<typeof createCountrySettingSchema>;
type UpdateCountrySettingInput = z.infer<typeof updateCountrySettingSchema>;
type CreateMedicalQuestionInput = z.infer<typeof createMedicalQuestionSchema>;
type UpdateMedicalQuestionInput = z.infer<typeof updateMedicalQuestionSchema>;

type ReorderDirection = "up" | "down";

/**
 * Shared swap logic behind every `reorderX` export below: fetch this
 * clinic's active rows in their current order, find the target row's
 * neighbor in the requested direction, and swap their `sortOrder` values in
 * one transaction. A no-op (returns the row unchanged) at either end of the
 * list, rather than throwing — moving the first row "up" isn't an error,
 * it's just nothing to do.
 *
 * Factored out rather than hand-repeated across 9 near-identical entities:
 * unlike the create/update/archive functions (each short, and each with a
 * genuinely different archive-blocker relation to check), this one multi-
 * statement transactional algorithm is exactly the kind of logic where a
 * copy-paste slip in one of nine copies is a real risk.
 */
async function reorderDefinition<TRow extends { id: string; sortOrder: number }>(
  delegate: {
    findMany: (args: { where: { clinicId: string; isActive: true }; orderBy: { sortOrder: "asc" } }) => Promise<TRow[]>;
    // `Prisma.PrismaPromise`, not a plain `Promise` — `$transaction`'s
    // array overload only recognizes its own branded promise type as
    // something it can batch atomically; a plain `Promise<TRow>` here
    // makes TS fall through to the (incompatible) interactive-callback
    // overload instead and fail to typecheck.
    update: (args: { where: { id: string }; data: { sortOrder: number } }) => Prisma.PrismaPromise<TRow>;
  },
  clinicId: string,
  id: string,
  direction: ReorderDirection,
): Promise<TRow> {
  const rows = await delegate.findMany({ where: { clinicId, isActive: true }, orderBy: { sortOrder: "asc" } });
  const index = rows.findIndex((row) => row.id === id);
  if (index === -1) throw new Error("Not found");

  const neighborIndex = direction === "up" ? index - 1 : index + 1;
  if (neighborIndex < 0 || neighborIndex >= rows.length) return rows[index];

  const current = rows[index];
  const neighbor = rows[neighborIndex];

  const [updatedCurrent] = await prisma.$transaction([
    delegate.update({ where: { id: current.id }, data: { sortOrder: neighbor.sortOrder } }),
    delegate.update({ where: { id: neighbor.id }, data: { sortOrder: current.sortOrder } }),
  ]);

  return updatedCurrent;
}

/* -------------------------------------------------------------------------
 * Every mutation here follows the same shape: an explicit
 * fetch-then-compare `clinicId` ownership check (mirrors
 * `app/actions/treatments.ts`'s `assertCanAccessPlan`, rather than relying
 * on Prisma's own "not found" error from a compound `where`), and — for
 * archive — a blocker query so a definition still referenced by live Leads
 * can never be archived out from under them. Every "create" auto-assigns
 * `sortOrder` as the current row count for that clinic, so a newly added
 * definition always appends to the end of its list rather than defaulting
 * to `0` (which would sort it first every time).
 * ---------------------------------------------------------------------- */

/* ---------------------------------- Team --------------------------------- */

export function getActiveTeams(clinicId: string): Promise<Team[]> {
  return prisma.team.findMany({ where: { clinicId, isActive: true }, orderBy: { sortOrder: "asc" } });
}

export async function createTeam(clinicId: string, input: CreateTeamInput): Promise<Team> {
  const sortOrder = await prisma.team.count({ where: { clinicId } });
  return prisma.team.create({ data: { clinicId, name: input.name, locale: input.locale, sortOrder } });
}

export async function updateTeam(clinicId: string, input: UpdateTeamInput): Promise<Team> {
  const { id, ...rest } = input;
  const existing = await prisma.team.findUnique({ where: { id }, select: { clinicId: true } });
  if (!existing || existing.clinicId !== clinicId) throw new Error("Team not found");
  return prisma.team.update({ where: { id }, data: rest });
}

/** Never a real delete — only `isActive: false`. Blocked outright while any
 * Lead still references this team, so a clinic can't silently orphan live
 * pipeline data by archiving the team underneath it. */
export async function archiveTeam(clinicId: string, id: string): Promise<Team> {
  const existing = await prisma.team.findUnique({ where: { id }, select: { clinicId: true } });
  if (!existing || existing.clinicId !== clinicId) throw new Error("Team not found");

  const leadCount = await prisma.lead.count({ where: { clinicId, teamId: id } });
  if (leadCount > 0) throw new Error("Cannot archive a team that still has leads assigned to it");

  return prisma.team.update({ where: { id }, data: { isActive: false } });
}

export function reorderTeam(clinicId: string, id: string, direction: ReorderDirection): Promise<Team> {
  return reorderDefinition(
    { findMany: (args) => prisma.team.findMany(args), update: (args) => prisma.team.update(args) },
    clinicId,
    id,
    direction,
  );
}

/* --------------------------------- Stage --------------------------------- */

export function getActiveStages(clinicId: string): Promise<Stage[]> {
  return prisma.stage.findMany({ where: { clinicId, isActive: true }, orderBy: { sortOrder: "asc" } });
}

export async function createStage(clinicId: string, input: CreateStageInput): Promise<Stage> {
  const sortOrder = await prisma.stage.count({ where: { clinicId } });
  return prisma.stage.create({
    data: {
      clinicId,
      name: input.name,
      kind: input.kind,
      color: input.color,
      staleAfterDays: input.staleAfterDays,
      sortOrder,
    },
  });
}

export async function updateStage(clinicId: string, input: UpdateStageInput): Promise<Stage> {
  const { id, ...rest } = input;
  const existing = await prisma.stage.findUnique({ where: { id }, select: { clinicId: true } });
  if (!existing || existing.clinicId !== clinicId) throw new Error("Stage not found");
  return prisma.stage.update({ where: { id }, data: rest });
}

/** Blocked while any Lead still sits in this stage — an archived stage must
 * never be a live lead's current stage with no way to see/move it. */
export async function archiveStage(clinicId: string, id: string): Promise<Stage> {
  const existing = await prisma.stage.findUnique({ where: { id }, select: { clinicId: true } });
  if (!existing || existing.clinicId !== clinicId) throw new Error("Stage not found");

  const leadCount = await prisma.lead.count({ where: { clinicId, stageId: id } });
  if (leadCount > 0) throw new Error("Cannot archive a stage that still has leads in it");

  return prisma.stage.update({ where: { id }, data: { isActive: false } });
}

export function reorderStage(clinicId: string, id: string, direction: ReorderDirection): Promise<Stage> {
  return reorderDefinition(
    { findMany: (args) => prisma.stage.findMany(args), update: (args) => prisma.stage.update(args) },
    clinicId,
    id,
    direction,
  );
}

/* --------------------------------- Source -------------------------------- */

export function getActiveSources(clinicId: string): Promise<Source[]> {
  return prisma.source.findMany({ where: { clinicId, isActive: true }, orderBy: { sortOrder: "asc" } });
}

export async function createSource(clinicId: string, input: CreateSourceInput): Promise<Source> {
  const sortOrder = await prisma.source.count({ where: { clinicId } });
  return prisma.source.create({ data: { clinicId, name: input.name, kind: input.kind, sortOrder } });
}

export async function updateSource(clinicId: string, input: UpdateSourceInput): Promise<Source> {
  const { id, ...rest } = input;
  const existing = await prisma.source.findUnique({ where: { id }, select: { clinicId: true } });
  if (!existing || existing.clinicId !== clinicId) throw new Error("Source not found");
  return prisma.source.update({ where: { id }, data: rest });
}

export async function archiveSource(clinicId: string, id: string): Promise<Source> {
  const existing = await prisma.source.findUnique({ where: { id }, select: { clinicId: true } });
  if (!existing || existing.clinicId !== clinicId) throw new Error("Source not found");

  const leadCount = await prisma.lead.count({ where: { clinicId, sourceId: id } });
  if (leadCount > 0) throw new Error("Cannot archive a source that still has leads attributed to it");

  return prisma.source.update({ where: { id }, data: { isActive: false } });
}

export function reorderSource(clinicId: string, id: string, direction: ReorderDirection): Promise<Source> {
  return reorderDefinition(
    { findMany: (args) => prisma.source.findMany(args), update: (args) => prisma.source.update(args) },
    clinicId,
    id,
    direction,
  );
}

/* --------------------------------- Service -------------------------------- */

export function getActiveServices(clinicId: string): Promise<Service[]> {
  return prisma.service.findMany({ where: { clinicId, isActive: true }, orderBy: { sortOrder: "asc" } });
}

export async function createService(clinicId: string, input: CreateServiceInput): Promise<Service> {
  const sortOrder = await prisma.service.count({ where: { clinicId } });
  return prisma.service.create({
    data: {
      clinicId,
      nameEn: input.nameEn,
      nameTr: input.nameTr,
      nameAr: input.nameAr,
      nameDe: input.nameDe,
      nameFr: input.nameFr,
      catalogItemId: input.catalogItemId,
      sortOrder,
    },
  });
}

export async function updateService(clinicId: string, input: UpdateServiceInput): Promise<Service> {
  const { id, ...rest } = input;
  const existing = await prisma.service.findUnique({ where: { id }, select: { clinicId: true } });
  if (!existing || existing.clinicId !== clinicId) throw new Error("Service not found");
  return prisma.service.update({ where: { id }, data: rest });
}

/** Blocked while any Lead still has this service attached (via the
 * `LeadService` join — `Service` carries no `clinicId` filter of its own on
 * that join, so this scopes through the `lead` relation instead). */
export async function archiveService(clinicId: string, id: string): Promise<Service> {
  const existing = await prisma.service.findUnique({ where: { id }, select: { clinicId: true } });
  if (!existing || existing.clinicId !== clinicId) throw new Error("Service not found");

  const leadCount = await prisma.leadService.count({ where: { serviceId: id, lead: { clinicId } } });
  if (leadCount > 0) throw new Error("Cannot archive a service that is still attached to leads");

  return prisma.service.update({ where: { id }, data: { isActive: false } });
}

export function reorderService(clinicId: string, id: string, direction: ReorderDirection): Promise<Service> {
  return reorderDefinition(
    { findMany: (args) => prisma.service.findMany(args), update: (args) => prisma.service.update(args) },
    clinicId,
    id,
    direction,
  );
}

/* ----------------------------------- Tag ---------------------------------- */
/* Phase 2: Lead Tags. Same shape as Service above — a many-to-many join
 * with Lead (LeadTag, mirroring LeadService), archive blocked while any
 * Lead still carries the tag. */

export function getActiveTags(clinicId: string): Promise<Tag[]> {
  return prisma.tag.findMany({ where: { clinicId, isActive: true }, orderBy: { sortOrder: "asc" } });
}

export async function createTag(clinicId: string, input: CreateTagInput): Promise<Tag> {
  const sortOrder = await prisma.tag.count({ where: { clinicId } });
  return prisma.tag.create({ data: { clinicId, label: input.label, color: input.color, sortOrder } });
}

export async function updateTag(clinicId: string, input: UpdateTagInput): Promise<Tag> {
  const { id, ...rest } = input;
  const existing = await prisma.tag.findUnique({ where: { id }, select: { clinicId: true } });
  if (!existing || existing.clinicId !== clinicId) throw new Error("Tag not found");
  return prisma.tag.update({ where: { id }, data: rest });
}

/** Blocked while any Lead still carries this tag — same guard
 * `archiveService` already applies to its own many-to-many `LeadService`
 * join, here against `LeadTag`. */
export async function archiveTag(clinicId: string, id: string): Promise<Tag> {
  const existing = await prisma.tag.findUnique({ where: { id }, select: { clinicId: true } });
  if (!existing || existing.clinicId !== clinicId) throw new Error("Tag not found");

  const leadCount = await prisma.leadTag.count({ where: { tagId: id, lead: { clinicId } } });
  if (leadCount > 0) throw new Error("Cannot archive a tag that is still attached to leads");

  return prisma.tag.update({ where: { id }, data: { isActive: false } });
}

export function reorderTag(clinicId: string, id: string, direction: ReorderDirection): Promise<Tag> {
  return reorderDefinition(
    { findMany: (args) => prisma.tag.findMany(args), update: (args) => prisma.tag.update(args) },
    clinicId,
    id,
    direction,
  );
}

/* --------------------------------- Doctor -------------------------------- */

export function getActiveDoctors(clinicId: string): Promise<Doctor[]> {
  return prisma.doctor.findMany({ where: { clinicId, isActive: true }, orderBy: { sortOrder: "asc" } });
}

export async function createDoctor(clinicId: string, input: CreateDoctorInput): Promise<Doctor> {
  const sortOrder = await prisma.doctor.count({ where: { clinicId } });
  return prisma.doctor.create({
    data: { clinicId, fullName: input.fullName, title: input.title, specialty: input.specialty, sortOrder },
  });
}

export async function updateDoctor(clinicId: string, input: UpdateDoctorInput): Promise<Doctor> {
  const { id, ...rest } = input;
  const existing = await prisma.doctor.findUnique({ where: { id }, select: { clinicId: true } });
  if (!existing || existing.clinicId !== clinicId) throw new Error("Doctor not found");
  return prisma.doctor.update({ where: { id }, data: rest });
}

/** Blocked while any (non-soft-deleted) TreatmentPlan still names this
 * doctor — same soft-delete convention `app/actions/treatments.ts`'s
 * `getTreatmentPlans` already uses. */
export async function archiveDoctor(clinicId: string, id: string): Promise<Doctor> {
  const existing = await prisma.doctor.findUnique({ where: { id }, select: { clinicId: true } });
  if (!existing || existing.clinicId !== clinicId) throw new Error("Doctor not found");

  const planCount = await prisma.treatmentPlan.count({ where: { clinicId, doctorId: id, deletedAt: null } });
  if (planCount > 0) throw new Error("Cannot archive a doctor who is still linked to treatment plans");

  return prisma.doctor.update({ where: { id }, data: { isActive: false } });
}

export function reorderDoctor(clinicId: string, id: string, direction: ReorderDirection): Promise<Doctor> {
  return reorderDefinition(
    { findMany: (args) => prisma.doctor.findMany(args), update: (args) => prisma.doctor.update(args) },
    clinicId,
    id,
    direction,
  );
}

/* -------------------------------- Hospital -------------------------------- */

export function getActiveHospitals(clinicId: string): Promise<Hospital[]> {
  return prisma.hospital.findMany({ where: { clinicId, isActive: true }, orderBy: { sortOrder: "asc" } });
}

export async function createHospital(clinicId: string, input: CreateHospitalInput): Promise<Hospital> {
  const sortOrder = await prisma.hospital.count({ where: { clinicId } });
  return prisma.hospital.create({
    data: { clinicId, name: input.name, city: input.city, address: input.address, sortOrder },
  });
}

export async function updateHospital(clinicId: string, input: UpdateHospitalInput): Promise<Hospital> {
  const { id, ...rest } = input;
  const existing = await prisma.hospital.findUnique({ where: { id }, select: { clinicId: true } });
  if (!existing || existing.clinicId !== clinicId) throw new Error("Hospital not found");
  return prisma.hospital.update({ where: { id }, data: rest });
}

/** Blocked while any (non-soft-deleted) TreatmentPlan still names this
 * hospital. */
export async function archiveHospital(clinicId: string, id: string): Promise<Hospital> {
  const existing = await prisma.hospital.findUnique({ where: { id }, select: { clinicId: true } });
  if (!existing || existing.clinicId !== clinicId) throw new Error("Hospital not found");

  const planCount = await prisma.treatmentPlan.count({ where: { clinicId, hospitalId: id, deletedAt: null } });
  if (planCount > 0) throw new Error("Cannot archive a hospital that is still linked to treatment plans");

  return prisma.hospital.update({ where: { id }, data: { isActive: false } });
}

export function reorderHospital(clinicId: string, id: string, direction: ReorderDirection): Promise<Hospital> {
  return reorderDefinition(
    { findMany: (args) => prisma.hospital.findMany(args), update: (args) => prisma.hospital.update(args) },
    clinicId,
    id,
    direction,
  );
}

/* ---------------------------------- Hotel ---------------------------------- */

export function getActiveHotels(clinicId: string): Promise<Hotel[]> {
  return prisma.hotel.findMany({ where: { clinicId, isActive: true }, orderBy: { sortOrder: "asc" } });
}

export async function createHotel(clinicId: string, input: CreateHotelInput): Promise<Hotel> {
  const sortOrder = await prisma.hotel.count({ where: { clinicId } });
  return prisma.hotel.create({
    data: {
      clinicId,
      name: input.name,
      stars: input.stars,
      city: input.city,
      nightlyRate: input.nightlyRate,
      currency: input.currency,
      sortOrder,
    },
  });
}

export async function updateHotel(clinicId: string, input: UpdateHotelInput): Promise<Hotel> {
  const { id, ...rest } = input;
  const existing = await prisma.hotel.findUnique({ where: { id }, select: { clinicId: true } });
  if (!existing || existing.clinicId !== clinicId) throw new Error("Hotel not found");
  return prisma.hotel.update({ where: { id }, data: rest });
}

/** Nothing in the current schema references `Hotel` by foreign key (unlike
 * Doctor/Hospital, which `TreatmentPlan` links to) — there is genuinely no
 * usage to block on yet, so this is ownership-check-then-archive only. */
export async function archiveHotel(clinicId: string, id: string): Promise<Hotel> {
  const existing = await prisma.hotel.findUnique({ where: { id }, select: { clinicId: true } });
  if (!existing || existing.clinicId !== clinicId) throw new Error("Hotel not found");
  return prisma.hotel.update({ where: { id }, data: { isActive: false } });
}

export function reorderHotel(clinicId: string, id: string, direction: ReorderDirection): Promise<Hotel> {
  return reorderDefinition(
    { findMany: (args) => prisma.hotel.findMany(args), update: (args) => prisma.hotel.update(args) },
    clinicId,
    id,
    direction,
  );
}

/* ----------------------------- CountrySetting ------------------------------ */

export function getActiveCountrySettings(clinicId: string): Promise<CountrySetting[]> {
  return prisma.countrySetting.findMany({ where: { clinicId, isActive: true }, orderBy: { sortOrder: "asc" } });
}

export async function createCountrySetting(clinicId: string, input: CreateCountrySettingInput): Promise<CountrySetting> {
  const sortOrder = await prisma.countrySetting.count({ where: { clinicId } });
  return prisma.countrySetting.create({
    data: {
      clinicId,
      code: input.code,
      defaultCurrency: input.defaultCurrency,
      defaultPdfLocale: input.defaultPdfLocale,
      sortOrder,
    },
  });
}

export async function updateCountrySetting(clinicId: string, input: UpdateCountrySettingInput): Promise<CountrySetting> {
  const { id, ...rest } = input;
  const existing = await prisma.countrySetting.findUnique({ where: { id }, select: { clinicId: true } });
  if (!existing || existing.clinicId !== clinicId) throw new Error("Country setting not found");
  return prisma.countrySetting.update({ where: { id }, data: rest });
}

/** Nothing in the current schema references `CountrySetting` by foreign
 * key — `Lead.country`/`Patient.countryOfResidence` are free-text strings,
 * not a relation to this table — so there is no usage to block on. */
export async function archiveCountrySetting(clinicId: string, id: string): Promise<CountrySetting> {
  const existing = await prisma.countrySetting.findUnique({ where: { id }, select: { clinicId: true } });
  if (!existing || existing.clinicId !== clinicId) throw new Error("Country setting not found");
  return prisma.countrySetting.update({ where: { id }, data: { isActive: false } });
}

export function reorderCountrySetting(clinicId: string, id: string, direction: ReorderDirection): Promise<CountrySetting> {
  return reorderDefinition(
    { findMany: (args) => prisma.countrySetting.findMany(args), update: (args) => prisma.countrySetting.update(args) },
    clinicId,
    id,
    direction,
  );
}

/* --------------------------------- MedicalQuestion --------------------------------- */

export function getActiveMedicalQuestions(clinicId: string): Promise<MedicalQuestion[]> {
  return prisma.medicalQuestion.findMany({ where: { clinicId, isActive: true }, orderBy: { sortOrder: "asc" } });
}

export async function createMedicalQuestion(clinicId: string, input: CreateMedicalQuestionInput): Promise<MedicalQuestion> {
  const sortOrder = await prisma.medicalQuestion.count({ where: { clinicId } });
  return prisma.medicalQuestion.create({
    data: {
      clinicId,
      textEn: input.textEn,
      textTr: input.textTr,
      textAr: input.textAr,
      textDe: input.textDe,
      textFr: input.textFr,
      answerType: input.answerType,
      isCritical: input.isCritical,
      sortOrder,
    },
  });
}

export async function updateMedicalQuestion(
  clinicId: string,
  input: UpdateMedicalQuestionInput,
): Promise<MedicalQuestion> {
  const { id, ...rest } = input;
  const existing = await prisma.medicalQuestion.findUnique({ where: { id }, select: { clinicId: true } });
  if (!existing || existing.clinicId !== clinicId) throw new Error("Medical question not found");
  return prisma.medicalQuestion.update({ where: { id }, data: rest });
}

/** Blocked while any `MedicalAnswer` still references this question.
 * `MedicalAnswer` carries no `clinicId` of its own (see prisma/schema.prisma)
 * — safe to count across all clinics here regardless, since `id` is only
 * ever a real question after the ownership check above already confirmed
 * it belongs to this clinic. */
export async function archiveMedicalQuestion(clinicId: string, id: string): Promise<MedicalQuestion> {
  const existing = await prisma.medicalQuestion.findUnique({ where: { id }, select: { clinicId: true } });
  if (!existing || existing.clinicId !== clinicId) throw new Error("Medical question not found");

  const answerCount = await prisma.medicalAnswer.count({ where: { questionId: id } });
  if (answerCount > 0) throw new Error("Cannot archive a question that patients have already answered");

  return prisma.medicalQuestion.update({ where: { id }, data: { isActive: false } });
}

export function reorderMedicalQuestion(
  clinicId: string,
  id: string,
  direction: ReorderDirection,
): Promise<MedicalQuestion> {
  return reorderDefinition(
    { findMany: (args) => prisma.medicalQuestion.findMany(args), update: (args) => prisma.medicalQuestion.update(args) },
    clinicId,
    id,
    direction,
  );
}
