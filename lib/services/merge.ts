import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { MERGEABLE_ENTITY_TYPES, type MergeableEntityType } from "@/lib/validation/crm";
import {
  getActiveCountrySettings,
  getActiveDoctors,
  getActiveHospitals,
  getActiveHotels,
  getActiveMedicalQuestions,
  getActiveServices,
  getActiveSources,
  getActiveStages,
  getActiveTeams,
} from "@/lib/services/definitions";

export { MERGEABLE_ENTITY_TYPES, type MergeableEntityType };

export interface MergeCandidate {
  id: string;
  label: string;
}

/** Populates the UI's Survivor/Loser dropdowns once an entity type is
 * picked — reuses the same `getActiveX` fetchers every /definitions/*
 * page already relies on, so "active" means the same thing here it does
 * everywhere else (archived rows never show up as merge candidates). */
export async function getMergeCandidates(clinicId: string, entityType: MergeableEntityType): Promise<MergeCandidate[]> {
  switch (entityType) {
    case "Stage":
      return (await getActiveStages(clinicId)).map((row) => ({ id: row.id, label: row.name }));
    case "Source":
      return (await getActiveSources(clinicId)).map((row) => ({ id: row.id, label: row.name }));
    case "Team":
      return (await getActiveTeams(clinicId)).map((row) => ({ id: row.id, label: row.name }));
    case "CountrySetting":
      return (await getActiveCountrySettings(clinicId)).map((row) => ({ id: row.id, label: row.code }));
    case "Hotel":
      return (await getActiveHotels(clinicId)).map((row) => ({ id: row.id, label: row.name }));
    case "MedicalQuestion":
      return (await getActiveMedicalQuestions(clinicId)).map((row) => ({ id: row.id, label: row.textEn }));
    case "Service":
      return (await getActiveServices(clinicId)).map((row) => ({ id: row.id, label: row.nameEn }));
    case "Doctor":
      return (await getActiveDoctors(clinicId)).map((row) => ({ id: row.id, label: row.fullName }));
    case "Hospital":
      return (await getActiveHospitals(clinicId)).map((row) => ({ id: row.id, label: row.name }));
    default: {
      const exhaustiveCheck: never = entityType;
      throw new Error(`Unsupported entity type: ${String(exhaustiveCheck)}`);
    }
  }
}

async function assertRecordsBelongToClinic(
  findUnique: (args: { where: { id: string }; select: { clinicId: true } }) => Promise<{ clinicId: string } | null>,
  clinicId: string,
  survivorId: string,
  loserId: string,
  entityLabel: string,
): Promise<void> {
  const [survivor, loser] = await Promise.all([
    findUnique({ where: { id: survivorId }, select: { clinicId: true } }),
    findUnique({ where: { id: loserId }, select: { clinicId: true } }),
  ]);
  if (!survivor || survivor.clinicId !== clinicId) throw new Error(`Survivor ${entityLabel} not found`);
  if (!loser || loser.clinicId !== clinicId) throw new Error(`Loser ${entityLabel} not found`);
}

/**
 * Moves every Lead/User connection to Team `loserId` onto Team
 * `survivorId`. Three separate relations, all specific to Team: `Lead.teamId`
 * and `User.teamId` are plain nullable FKs (a normal `updateMany`), but
 * `Team.users` (implicit m2m, named "TeamMembers" in prisma/schema.prisma —
 * general membership, distinct from `User.teamId`'s "primary team") has no
 * queryable join-table model of its own, so it's moved by reading who's
 * connected to the loser, connecting them to the survivor, then
 * disconnecting them from the loser — leaving that connection in place
 * would be a real, visible inconsistency once the loser is archived, not
 * just an unused row.
 */
async function mergeTeamRelations(
  tx: Prisma.TransactionClient,
  clinicId: string,
  survivorId: string,
  loserId: string,
): Promise<number> {
  const [leadUpdate, userUpdate] = await Promise.all([
    tx.lead.updateMany({ where: { clinicId, teamId: loserId }, data: { teamId: survivorId } }),
    tx.user.updateMany({ where: { clinicId, teamId: loserId }, data: { teamId: survivorId } }),
  ]);

  const loserTeam = await tx.team.findUnique({ where: { id: loserId }, select: { users: { select: { id: true } } } });
  const memberIds = loserTeam?.users.map((user) => user.id) ?? [];
  if (memberIds.length > 0) {
    await tx.team.update({
      where: { id: survivorId },
      data: { users: { connect: memberIds.map((id) => ({ id })) } },
    });
    await tx.team.update({
      where: { id: loserId },
      data: { users: { disconnect: memberIds.map((id) => ({ id })) } },
    });
  }

  return leadUpdate.count + userUpdate.count + memberIds.length;
}

/**
 * Moves every `MedicalAnswer` pointing at question `loserId` onto question
 * `survivorId` — except where the same patient already answered *both*
 * questions, which would collide with `@@unique([patientId, questionId])`.
 * That one answer is deliberately left in place, still pointing at the
 * now-archived loser question, rather than deleted — this app soft-archives
 * everywhere (SEC-07) specifically so a historical medical record is never
 * silently destroyed by an admin cleanup action.
 */
async function mergeMedicalQuestionAnswers(tx: Prisma.TransactionClient, survivorId: string, loserId: string): Promise<number> {
  const loserAnswers = await tx.medicalAnswer.findMany({ where: { questionId: loserId }, select: { patientId: true } });
  if (loserAnswers.length === 0) return 0;

  const survivorAnswers = await tx.medicalAnswer.findMany({
    where: { questionId: survivorId, patientId: { in: loserAnswers.map((answer) => answer.patientId) } },
    select: { patientId: true },
  });
  const patientsWithSurvivorAnswer = new Set(survivorAnswers.map((answer) => answer.patientId));
  const movablePatientIds = loserAnswers.map((answer) => answer.patientId).filter((id) => !patientsWithSurvivorAnswer.has(id));

  if (movablePatientIds.length > 0) {
    await tx.medicalAnswer.updateMany({
      where: { questionId: loserId, patientId: { in: movablePatientIds } },
      data: { questionId: survivorId },
    });
  }

  return movablePatientIds.length;
}

/**
 * Moves every `LeadService` link pointing at service `loserId` onto
 * `survivorId` — except where the same lead is already linked to *both*
 * services, which would collide with the composite `[leadId, serviceId]`
 * primary key. Unlike `MedicalAnswer`, a `LeadService` row carries no
 * content beyond the link itself, so that now-redundant loser link is
 * safely deleted rather than left dangling — the lead still has the
 * service, via the survivor's own row.
 */
async function mergeServiceLeadLinks(tx: Prisma.TransactionClient, survivorId: string, loserId: string): Promise<number> {
  const loserLinks = await tx.leadService.findMany({ where: { serviceId: loserId }, select: { leadId: true } });
  if (loserLinks.length === 0) return 0;

  const survivorLinks = await tx.leadService.findMany({
    where: { serviceId: survivorId, leadId: { in: loserLinks.map((link) => link.leadId) } },
    select: { leadId: true },
  });
  const leadsWithSurvivorLink = new Set(survivorLinks.map((link) => link.leadId));
  const moveLeadIds = loserLinks.map((link) => link.leadId).filter((id) => !leadsWithSurvivorLink.has(id));
  const redundantLeadIds = loserLinks.map((link) => link.leadId).filter((id) => leadsWithSurvivorLink.has(id));

  if (moveLeadIds.length > 0) {
    await tx.leadService.updateMany({ where: { serviceId: loserId, leadId: { in: moveLeadIds } }, data: { serviceId: survivorId } });
  }
  if (redundantLeadIds.length > 0) {
    await tx.leadService.deleteMany({ where: { serviceId: loserId, leadId: { in: redundantLeadIds } } });
  }

  return moveLeadIds.length + redundantLeadIds.length;
}

export interface MergeResult {
  survivorId: string;
  loserId: string;
  movedCount: number;
}

/**
 * Merges `loserId` into `survivorId` for one of the 9 core CRM
 * definitions: every relation pointing at the loser is repointed at the
 * survivor, then the loser is archived — never deleted, same soft-archive
 * convention every definition in this app already uses (see
 * lib/services/definitions.ts). All inside one transaction, so a clinic
 * can never end up with some relations moved and others stranded on a
 * loser that's already archived.
 */
export async function mergeDefinitions(
  clinicId: string,
  entityType: MergeableEntityType,
  survivorId: string,
  loserId: string,
): Promise<MergeResult> {
  if (survivorId === loserId) {
    throw new Error("Survivor and loser must be different records");
  }

  const movedCount = await prisma.$transaction(async (tx) => {
    switch (entityType) {
      case "Stage": {
        await assertRecordsBelongToClinic((a) => tx.stage.findUnique(a), clinicId, survivorId, loserId, "stage");
        const { count } = await tx.lead.updateMany({ where: { clinicId, stageId: loserId }, data: { stageId: survivorId } });
        await tx.stage.update({ where: { id: loserId }, data: { isActive: false } });
        return count;
      }
      case "Source": {
        await assertRecordsBelongToClinic((a) => tx.source.findUnique(a), clinicId, survivorId, loserId, "source");
        const { count } = await tx.lead.updateMany({ where: { clinicId, sourceId: loserId }, data: { sourceId: survivorId } });
        await tx.source.update({ where: { id: loserId }, data: { isActive: false } });
        return count;
      }
      case "Team": {
        await assertRecordsBelongToClinic((a) => tx.team.findUnique(a), clinicId, survivorId, loserId, "team");
        const count = await mergeTeamRelations(tx, clinicId, survivorId, loserId);
        await tx.team.update({ where: { id: loserId }, data: { isActive: false } });
        return count;
      }
      case "CountrySetting": {
        await assertRecordsBelongToClinic((a) => tx.countrySetting.findUnique(a), clinicId, survivorId, loserId, "country setting");
        // Nothing in the schema references CountrySetting by foreign key
        // (see lib/services/definitions.ts's own archiveCountrySetting
        // note) — archiving the loser is the entire merge.
        await tx.countrySetting.update({ where: { id: loserId }, data: { isActive: false } });
        return 0;
      }
      case "Hotel": {
        await assertRecordsBelongToClinic((a) => tx.hotel.findUnique(a), clinicId, survivorId, loserId, "hotel");
        // Same reasoning as CountrySetting — nothing references Hotel.
        await tx.hotel.update({ where: { id: loserId }, data: { isActive: false } });
        return 0;
      }
      case "MedicalQuestion": {
        await assertRecordsBelongToClinic((a) => tx.medicalQuestion.findUnique(a), clinicId, survivorId, loserId, "medical question");
        const count = await mergeMedicalQuestionAnswers(tx, survivorId, loserId);
        await tx.medicalQuestion.update({ where: { id: loserId }, data: { isActive: false } });
        return count;
      }
      case "Service": {
        await assertRecordsBelongToClinic((a) => tx.service.findUnique(a), clinicId, survivorId, loserId, "service");
        const count = await mergeServiceLeadLinks(tx, survivorId, loserId);
        await tx.service.update({ where: { id: loserId }, data: { isActive: false } });
        return count;
      }
      case "Doctor": {
        await assertRecordsBelongToClinic((a) => tx.doctor.findUnique(a), clinicId, survivorId, loserId, "doctor");
        const { count } = await tx.treatmentPlan.updateMany({
          where: { clinicId, doctorId: loserId, deletedAt: null },
          data: { doctorId: survivorId },
        });
        await tx.doctor.update({ where: { id: loserId }, data: { isActive: false } });
        return count;
      }
      case "Hospital": {
        await assertRecordsBelongToClinic((a) => tx.hospital.findUnique(a), clinicId, survivorId, loserId, "hospital");
        const { count } = await tx.treatmentPlan.updateMany({
          where: { clinicId, hospitalId: loserId, deletedAt: null },
          data: { hospitalId: survivorId },
        });
        await tx.hospital.update({ where: { id: loserId }, data: { isActive: false } });
        return count;
      }
      default: {
        const exhaustiveCheck: never = entityType;
        throw new Error(`Unsupported entity type: ${String(exhaustiveCheck)}`);
      }
    }
  });

  return { survivorId, loserId, movedCount };
}
