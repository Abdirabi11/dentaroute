"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireAdminUser, requireSessionUser } from "@/lib/session";
import { logAuditEvent } from "@/lib/audit";
import { createSafeAction } from "@/lib/safe-action";
import { updateClinicSettingsSchema } from "@/lib/validation/settings-schema";

export interface ClinicSettings {
  name: string;
  brandColor: string | null;
  logoUrl: string | null;
  agentName: string;
  doctorName: string | null;
}

/**
 * SAAS-04: any signed-in clinic member can view the current settings — an
 * AGENT needs to know what will show on their exported PDFs even though
 * only an ADMIN can change it (see `updateClinicSettings` below), the same
 * read/write split app/actions/catalog.ts already uses (SEC-06).
 */
export async function getClinicSettings(): Promise<ClinicSettings> {
  const sessionUser = await requireSessionUser();

  const clinic = await prisma.clinic.findUniqueOrThrow({
    where: { id: sessionUser.clinicId },
    select: { name: true, brandColor: true, logoUrl: true, agentName: true, doctorName: true },
  });

  return clinic;
}

export type UpdateClinicSettingsInput = z.infer<typeof updateClinicSettingsSchema>;

/**
 * ADMIN-only: this is clinic-wide identity (what every agent's exported
 * offer says the clinic — and who prepared it — is called), not a personal
 * preference, so it gets the same admin gate as
 * app/actions/catalog.ts's `createCatalogItem` and every action in
 * app/actions/users.ts.
 *
 * `updateClinicSettingsSchema` (lib/validation/settings-schema.ts) now
 * enforces non-empty `name`/`agentName` and correct hex/URL format for
 * `brandColor`/`logoUrl` before this handler ever runs — the manual checks
 * that used to live here are gone. Converting an empty string to `null`
 * for storage stays here: that's "how to store a cleared field," not a
 * format rule, so it isn't the schema's job.
 */
export const updateClinicSettings = createSafeAction(
  updateClinicSettingsSchema,
  requireAdminUser,
  async (data, sessionUser) => {
    const brandColor = data.brandColor || null;
    const logoUrl = data.logoUrl || null;
    const doctorName = data.doctorName || null;

    await prisma.clinic.update({
      where: { id: sessionUser.clinicId },
      data: { name: data.name, brandColor, logoUrl, agentName: data.agentName, doctorName },
    });

    await logAuditEvent({
      userId: sessionUser.id,
      clinicId: sessionUser.clinicId,
      action: "UPDATE",
      entityType: "CLINIC_SETTINGS",
      entityId: sessionUser.clinicId,
      details: { name: data.name, agentName: data.agentName, doctorName },
    });

    revalidatePath("/settings");
  },
);
