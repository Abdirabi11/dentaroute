"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireAdminUser, requireSessionUser } from "@/lib/session";
import { createSafeAction } from "@/lib/safe-action";
import {
  archiveDefinitionSchema,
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
  reorderDefinitionSchema,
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
import {
  archiveCountrySetting as archiveCountrySettingService,
  archiveDoctor as archiveDoctorService,
  archiveHospital as archiveHospitalService,
  archiveHotel as archiveHotelService,
  archiveMedicalQuestion as archiveMedicalQuestionService,
  archiveService as archiveServiceService,
  archiveSource as archiveSourceService,
  archiveStage as archiveStageService,
  archiveTag as archiveTagService,
  archiveTeam as archiveTeamService,
  createCountrySetting as createCountrySettingService,
  createDoctor as createDoctorService,
  createHospital as createHospitalService,
  createHotel as createHotelService,
  createMedicalQuestion as createMedicalQuestionService,
  createService as createServiceService,
  createSource as createSourceService,
  createStage as createStageService,
  createTag as createTagService,
  createTeam as createTeamService,
  getActiveCountrySettings,
  getActiveDoctors,
  getActiveHospitals,
  getActiveHotels,
  getActiveMedicalQuestions,
  getActiveServices,
  getActiveSources,
  getActiveStages,
  getActiveTags,
  getActiveTeams,
  reorderCountrySetting as reorderCountrySettingService,
  reorderDoctor as reorderDoctorService,
  reorderHospital as reorderHospitalService,
  reorderHotel as reorderHotelService,
  reorderMedicalQuestion as reorderMedicalQuestionService,
  reorderService as reorderServiceService,
  reorderSource as reorderSourceService,
  reorderStage as reorderStageService,
  reorderTag as reorderTagService,
  reorderTeam as reorderTeamService,
  updateCountrySetting as updateCountrySettingService,
  updateDoctor as updateDoctorService,
  updateHospital as updateHospitalService,
  updateHotel as updateHotelService,
  updateMedicalQuestion as updateMedicalQuestionService,
  updateService as updateServiceService,
  updateSource as updateSourceService,
  updateStage as updateStageService,
  updateTag as updateTagService,
  updateTeam as updateTeamService,
} from "@/lib/services/definitions";

/**
 * Merges a per-row usage count onto each definition row — the number
 * `DefinitionTable`'s `getUsageCount` reads to render the "Used by" column
 * and disable Archive. Shared merge step; each entity below builds its own
 * `countByRowId` map, since the source table/grouping column genuinely
 * differs per entity (Lead vs TreatmentPlan vs LeadService vs MedicalAnswer).
 */
function withUsageCounts<TRow extends { id: string }>(
  rows: TRow[],
  countByRowId: Map<string, number>,
): Array<TRow & { usageCount: number }> {
  return rows.map((row) => ({ ...row, usageCount: countByRowId.get(row.id) ?? 0 }));
}

/* -------------------------------------------------------------------------
 * Stage, Source, Team — AGENT + ADMIN.
 * ---------------------------------------------------------------------- */

export async function getStages() {
  const sessionUser = await requireSessionUser();
  const [stages, counts] = await Promise.all([
    getActiveStages(sessionUser.clinicId),
    prisma.lead.groupBy({ by: ["stageId"], where: { clinicId: sessionUser.clinicId }, _count: true }),
  ]);
  return withUsageCounts(stages, new Map(counts.map((c) => [c.stageId, c._count])));
}

export const createStage = createSafeAction(createStageSchema, requireSessionUser, async (input, user) => {
  const stage = await createStageService(user.clinicId, input);
  revalidatePath("/definitions/stages");
  return { id: stage.id };
});

export const updateStage = createSafeAction(updateStageSchema, requireSessionUser, async (input, user) => {
  const stage = await updateStageService(user.clinicId, input);
  revalidatePath("/definitions/stages");
  return { id: stage.id };
});

export const archiveStage = createSafeAction(archiveDefinitionSchema, requireSessionUser, async ({ id }, user) => {
  const stage = await archiveStageService(user.clinicId, id);
  revalidatePath("/definitions/stages");
  return { id: stage.id };
});

export const reorderStage = createSafeAction(reorderDefinitionSchema, requireSessionUser, async ({ id, direction }, user) => {
  const stage = await reorderStageService(user.clinicId, id, direction);
  revalidatePath("/definitions/stages");
  return { id: stage.id };
});

export async function getSources() {
  const sessionUser = await requireSessionUser();
  const [sources, counts] = await Promise.all([
    getActiveSources(sessionUser.clinicId),
    prisma.lead.groupBy({ by: ["sourceId"], where: { clinicId: sessionUser.clinicId }, _count: true }),
  ]);
  return withUsageCounts(sources, new Map(counts.map((c) => [c.sourceId, c._count])));
}

export const createSource = createSafeAction(createSourceSchema, requireSessionUser, async (input, user) => {
  const source = await createSourceService(user.clinicId, input);
  revalidatePath("/definitions/sources");
  return { id: source.id };
});

export const updateSource = createSafeAction(updateSourceSchema, requireSessionUser, async (input, user) => {
  const source = await updateSourceService(user.clinicId, input);
  revalidatePath("/definitions/sources");
  return { id: source.id };
});

export const archiveSource = createSafeAction(archiveDefinitionSchema, requireSessionUser, async ({ id }, user) => {
  const source = await archiveSourceService(user.clinicId, id);
  revalidatePath("/definitions/sources");
  return { id: source.id };
});

export const reorderSource = createSafeAction(
  reorderDefinitionSchema,
  requireSessionUser,
  async ({ id, direction }, user) => {
    const source = await reorderSourceService(user.clinicId, id, direction);
    revalidatePath("/definitions/sources");
    return { id: source.id };
  },
);

export async function getTeams() {
  const sessionUser = await requireSessionUser();
  const [teams, counts] = await Promise.all([
    getActiveTeams(sessionUser.clinicId),
    prisma.lead.groupBy({ by: ["teamId"], where: { clinicId: sessionUser.clinicId, teamId: { not: null } }, _count: true }),
  ]);
  return withUsageCounts(
    teams,
    new Map(counts.filter((c) => c.teamId != null).map((c) => [c.teamId as string, c._count])),
  );
}

export const createTeam = createSafeAction(createTeamSchema, requireSessionUser, async (input, user) => {
  const team = await createTeamService(user.clinicId, input);
  revalidatePath("/definitions/teams");
  return { id: team.id };
});

export const updateTeam = createSafeAction(updateTeamSchema, requireSessionUser, async (input, user) => {
  const team = await updateTeamService(user.clinicId, input);
  revalidatePath("/definitions/teams");
  return { id: team.id };
});

export const archiveTeam = createSafeAction(archiveDefinitionSchema, requireSessionUser, async ({ id }, user) => {
  const team = await archiveTeamService(user.clinicId, id);
  revalidatePath("/definitions/teams");
  return { id: team.id };
});

export const reorderTeam = createSafeAction(reorderDefinitionSchema, requireSessionUser, async ({ id, direction }, user) => {
  const team = await reorderTeamService(user.clinicId, id, direction);
  revalidatePath("/definitions/teams");
  return { id: team.id };
});

/* -------------------------------------------------------------------------
 * CountrySetting, Hotel, MedicalQuestion — AGENT + ADMIN.
 * ---------------------------------------------------------------------- */

export async function getCountrySettings() {
  const sessionUser = await requireSessionUser();
  return getActiveCountrySettings(sessionUser.clinicId);
}

export const createCountrySetting = createSafeAction(
  createCountrySettingSchema,
  requireSessionUser,
  async (input, user) => {
    const countrySetting = await createCountrySettingService(user.clinicId, input);
    revalidatePath("/definitions/countries");
    return { id: countrySetting.id };
  },
);

export const updateCountrySetting = createSafeAction(
  updateCountrySettingSchema,
  requireSessionUser,
  async (input, user) => {
    const countrySetting = await updateCountrySettingService(user.clinicId, input);
    revalidatePath("/definitions/countries");
    return { id: countrySetting.id };
  },
);

export const archiveCountrySetting = createSafeAction(
  archiveDefinitionSchema,
  requireSessionUser,
  async ({ id }, user) => {
    const countrySetting = await archiveCountrySettingService(user.clinicId, id);
    revalidatePath("/definitions/countries");
    return { id: countrySetting.id };
  },
);

export const reorderCountrySetting = createSafeAction(
  reorderDefinitionSchema,
  requireSessionUser,
  async ({ id, direction }, user) => {
    const countrySetting = await reorderCountrySettingService(user.clinicId, id, direction);
    revalidatePath("/definitions/countries");
    return { id: countrySetting.id };
  },
);

export async function getHotels() {
  const sessionUser = await requireSessionUser();
  return getActiveHotels(sessionUser.clinicId);
}

export const createHotel = createSafeAction(createHotelSchema, requireSessionUser, async (input, user) => {
  const hotel = await createHotelService(user.clinicId, input);
  revalidatePath("/definitions/hotels");
  return { id: hotel.id };
});

export const updateHotel = createSafeAction(updateHotelSchema, requireSessionUser, async (input, user) => {
  const hotel = await updateHotelService(user.clinicId, input);
  revalidatePath("/definitions/hotels");
  return { id: hotel.id };
});

export const archiveHotel = createSafeAction(archiveDefinitionSchema, requireSessionUser, async ({ id }, user) => {
  const hotel = await archiveHotelService(user.clinicId, id);
  revalidatePath("/definitions/hotels");
  return { id: hotel.id };
});

export const reorderHotel = createSafeAction(reorderDefinitionSchema, requireSessionUser, async ({ id, direction }, user) => {
  const hotel = await reorderHotelService(user.clinicId, id, direction);
  revalidatePath("/definitions/hotels");
  return { id: hotel.id };
});

export async function getMedicalQuestions() {
  const sessionUser = await requireSessionUser();
  const [questions, counts] = await Promise.all([
    getActiveMedicalQuestions(sessionUser.clinicId),
    prisma.medicalAnswer.groupBy({
      by: ["questionId"],
      where: { question: { clinicId: sessionUser.clinicId } },
      _count: true,
    }),
  ]);
  return withUsageCounts(questions, new Map(counts.map((c) => [c.questionId, c._count])));
}

export const createMedicalQuestion = createSafeAction(
  createMedicalQuestionSchema,
  requireSessionUser,
  async (input, user) => {
    const question = await createMedicalQuestionService(user.clinicId, input);
    revalidatePath("/definitions/medical-questions");
    return { id: question.id };
  },
);

export const updateMedicalQuestion = createSafeAction(
  updateMedicalQuestionSchema,
  requireSessionUser,
  async (input, user) => {
    const question = await updateMedicalQuestionService(user.clinicId, input);
    revalidatePath("/definitions/medical-questions");
    return { id: question.id };
  },
);

export const archiveMedicalQuestion = createSafeAction(
  archiveDefinitionSchema,
  requireSessionUser,
  async ({ id }, user) => {
    const question = await archiveMedicalQuestionService(user.clinicId, id);
    revalidatePath("/definitions/medical-questions");
    return { id: question.id };
  },
);

export const reorderMedicalQuestion = createSafeAction(
  reorderDefinitionSchema,
  requireSessionUser,
  async ({ id, direction }, user) => {
    const question = await reorderMedicalQuestionService(user.clinicId, id, direction);
    revalidatePath("/definitions/medical-questions");
    return { id: question.id };
  },
);

/* -------------------------------------------------------------------------
 * Service, Doctor, Hospital — ADMIN only, reads included. Hiding the nav
 * link (definitions/layout.tsx) is a UI convenience only, same as
 * AppHeader.tsx's own note on its admin-only "Team" link — the real
 * boundary is every one of these calling `requireAdminUser()`, including
 * the reads, so a non-admin hitting the URL directly gets a clean
 * "Forbidden" error instead of a read-only view of admin-managed data.
 * ---------------------------------------------------------------------- */

export async function getServices() {
  const sessionUser = await requireAdminUser();
  const [services, counts] = await Promise.all([
    getActiveServices(sessionUser.clinicId),
    prisma.leadService.groupBy({ by: ["serviceId"], where: { lead: { clinicId: sessionUser.clinicId } }, _count: true }),
  ]);
  return withUsageCounts(services, new Map(counts.map((c) => [c.serviceId, c._count])));
}

export const createService = createSafeAction(createServiceSchema, requireAdminUser, async (input, user) => {
  const service = await createServiceService(user.clinicId, input);
  revalidatePath("/definitions/services");
  return { id: service.id };
});

export const updateService = createSafeAction(updateServiceSchema, requireAdminUser, async (input, user) => {
  const service = await updateServiceService(user.clinicId, input);
  revalidatePath("/definitions/services");
  return { id: service.id };
});

export const archiveService = createSafeAction(archiveDefinitionSchema, requireAdminUser, async ({ id }, user) => {
  const service = await archiveServiceService(user.clinicId, id);
  revalidatePath("/definitions/services");
  return { id: service.id };
});

export const reorderService = createSafeAction(
  reorderDefinitionSchema,
  requireAdminUser,
  async ({ id, direction }, user) => {
    const service = await reorderServiceService(user.clinicId, id, direction);
    revalidatePath("/definitions/services");
    return { id: service.id };
  },
);

export async function getTags() {
  const sessionUser = await requireAdminUser();
  const [tags, counts] = await Promise.all([
    getActiveTags(sessionUser.clinicId),
    prisma.leadTag.groupBy({ by: ["tagId"], where: { lead: { clinicId: sessionUser.clinicId } }, _count: true }),
  ]);
  return withUsageCounts(tags, new Map(counts.map((c) => [c.tagId, c._count])));
}

export const createTag = createSafeAction(createTagSchema, requireAdminUser, async (input, user) => {
  const tag = await createTagService(user.clinicId, input);
  revalidatePath("/definitions/tags");
  return { id: tag.id };
});

export const updateTag = createSafeAction(updateTagSchema, requireAdminUser, async (input, user) => {
  const tag = await updateTagService(user.clinicId, input);
  revalidatePath("/definitions/tags");
  return { id: tag.id };
});

export const archiveTag = createSafeAction(archiveDefinitionSchema, requireAdminUser, async ({ id }, user) => {
  const tag = await archiveTagService(user.clinicId, id);
  revalidatePath("/definitions/tags");
  return { id: tag.id };
});

export const reorderTag = createSafeAction(reorderDefinitionSchema, requireAdminUser, async ({ id, direction }, user) => {
  const tag = await reorderTagService(user.clinicId, id, direction);
  revalidatePath("/definitions/tags");
  return { id: tag.id };
});

export async function getDoctors() {
  const sessionUser = await requireAdminUser();
  const [doctors, counts] = await Promise.all([
    getActiveDoctors(sessionUser.clinicId),
    prisma.treatmentPlan.groupBy({
      by: ["doctorId"],
      where: { clinicId: sessionUser.clinicId, deletedAt: null, doctorId: { not: null } },
      _count: true,
    }),
  ]);
  return withUsageCounts(
    doctors,
    new Map(counts.filter((c) => c.doctorId != null).map((c) => [c.doctorId as string, c._count])),
  );
}

export const createDoctor = createSafeAction(createDoctorSchema, requireAdminUser, async (input, user) => {
  const doctor = await createDoctorService(user.clinicId, input);
  revalidatePath("/definitions/doctors");
  return { id: doctor.id };
});

export const updateDoctor = createSafeAction(updateDoctorSchema, requireAdminUser, async (input, user) => {
  const doctor = await updateDoctorService(user.clinicId, input);
  revalidatePath("/definitions/doctors");
  return { id: doctor.id };
});

export const archiveDoctor = createSafeAction(archiveDefinitionSchema, requireAdminUser, async ({ id }, user) => {
  const doctor = await archiveDoctorService(user.clinicId, id);
  revalidatePath("/definitions/doctors");
  return { id: doctor.id };
});

export const reorderDoctor = createSafeAction(
  reorderDefinitionSchema,
  requireAdminUser,
  async ({ id, direction }, user) => {
    const doctor = await reorderDoctorService(user.clinicId, id, direction);
    revalidatePath("/definitions/doctors");
    return { id: doctor.id };
  },
);

export async function getHospitals() {
  const sessionUser = await requireAdminUser();
  const [hospitals, counts] = await Promise.all([
    getActiveHospitals(sessionUser.clinicId),
    prisma.treatmentPlan.groupBy({
      by: ["hospitalId"],
      where: { clinicId: sessionUser.clinicId, deletedAt: null, hospitalId: { not: null } },
      _count: true,
    }),
  ]);
  return withUsageCounts(
    hospitals,
    new Map(counts.filter((c) => c.hospitalId != null).map((c) => [c.hospitalId as string, c._count])),
  );
}

export const createHospital = createSafeAction(createHospitalSchema, requireAdminUser, async (input, user) => {
  const hospital = await createHospitalService(user.clinicId, input);
  revalidatePath("/definitions/hospitals");
  return { id: hospital.id };
});

export const updateHospital = createSafeAction(updateHospitalSchema, requireAdminUser, async (input, user) => {
  const hospital = await updateHospitalService(user.clinicId, input);
  revalidatePath("/definitions/hospitals");
  return { id: hospital.id };
});

export const archiveHospital = createSafeAction(archiveDefinitionSchema, requireAdminUser, async ({ id }, user) => {
  const hospital = await archiveHospitalService(user.clinicId, id);
  revalidatePath("/definitions/hospitals");
  return { id: hospital.id };
});

export const reorderHospital = createSafeAction(
  reorderDefinitionSchema,
  requireAdminUser,
  async ({ id, direction }, user) => {
    const hospital = await reorderHospitalService(user.clinicId, id, direction);
    revalidatePath("/definitions/hospitals");
    return { id: hospital.id };
  },
);
