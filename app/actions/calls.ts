"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireSessionUser } from "@/lib/session";
import { createSafeAction } from "@/lib/safe-action";
import { logCall as logCallService } from "@/lib/services/calls";

const logCallSchema = z.object({
  leadId: z.string().min(1),
  direction: z.enum(["INBOUND", "OUTBOUND"]),
  status: z.enum(["ANSWERED", "MISSED", "VOICEMAIL"]),
  durationSeconds: z.number().int().min(0).max(24 * 60 * 60),
  recordingUrl: z.url().optional().or(z.literal("")),
  notes: z.string().trim().max(2000).optional(),
});

/** Phase 5 — log a call against a lead, as the signed-in agent. There is
 * deliberately no edit/delete action: call logs are append-only. */
export const logCall = createSafeAction(logCallSchema, requireSessionUser, async (input, user) => {
  const call = await logCallService(user.clinicId, user.id, input);
  revalidatePath(`/leads/${input.leadId}`);
  revalidatePath("/dashboard");
  return { id: call.id };
});
