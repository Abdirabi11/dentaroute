"use server";

import { revalidatePath } from "next/cache";
import { requireAdminUser } from "@/lib/session";
import { createSafeAction } from "@/lib/safe-action";
import { mergeDefinitionsSchema, type MergeableEntityType } from "@/lib/validation/crm";
import {
  getMergeCandidates as getMergeCandidatesService,
  mergeDefinitions as mergeDefinitionsService,
} from "@/lib/services/merge";

const ENTITY_TYPE_PATH: Record<MergeableEntityType, string> = {
  Stage: "/definitions/stages",
  Source: "/definitions/sources",
  Team: "/definitions/teams",
  CountrySetting: "/definitions/countries",
  Hotel: "/definitions/hotels",
  MedicalQuestion: "/definitions/medical-questions",
  Service: "/definitions/services",
  Doctor: "/definitions/doctors",
  Hospital: "/definitions/hospitals",
};

/** ADMIN-only — same defense-in-depth as every other Task 5/6 read
 * (app/actions/definitions.ts's Service/Doctor/Hospital reads,
 * app/actions/apikeys.ts, app/actions/bank-accounts.ts). */
export async function getMergeCandidates(entityType: MergeableEntityType) {
  const sessionUser = await requireAdminUser();
  return getMergeCandidatesService(sessionUser.clinicId, entityType);
}

export const mergeDefinitions = createSafeAction(
  mergeDefinitionsSchema,
  requireAdminUser,
  async ({ entityType, survivorId, loserId }, user) => {
    const result = await mergeDefinitionsService(user.clinicId, entityType, survivorId, loserId);
    revalidatePath("/definitions/merge");
    // Also revalidate the entity's own management page, so its list
    // reflects the now-archived loser the next time it's viewed.
    revalidatePath(ENTITY_TYPE_PATH[entityType]);
    return result;
  },
);
