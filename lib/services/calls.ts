import type { CallDirection, CallLog, CallStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { markLeadTouched } from "@/lib/services/sla";

/* -------------------------------------------------------------------------
 * Phase 5 — call logging. Append-only by design: this module has no update
 * or delete, so a logged call can't be edited or removed through the app.
 * Each call also writes a CALL activity on the lead's timeline, and an
 * answered or outbound call counts as contact for the SLA.
 * ---------------------------------------------------------------------- */

export interface LogCallInput {
  leadId: string;
  direction: CallDirection;
  status: CallStatus;
  durationSeconds: number;
  recordingUrl?: string | null;
  notes?: string | null;
  calledAt?: Date;
}

export async function logCall(clinicId: string, agentId: string, input: LogCallInput): Promise<CallLog> {
  return prisma.$transaction(async (tx) => {
    const lead = await tx.lead.findUnique({ where: { id: input.leadId }, select: { clinicId: true } });
    if (!lead || lead.clinicId !== clinicId) throw new Error("Lead not found");

    // A missed/voicemail call still has a duration of 0 by definition.
    const durationSeconds = input.status === "ANSWERED" ? Math.max(0, Math.round(input.durationSeconds)) : 0;
    const call = await tx.callLog.create({
      data: {
        clinicId,
        leadId: input.leadId,
        agentId,
        direction: input.direction,
        status: input.status,
        durationSeconds,
        recordingUrl: input.recordingUrl || null,
        notes: input.notes || null,
        calledAt: input.calledAt ?? new Date(),
      },
    });

    await tx.lead.update({ where: { id: input.leadId }, data: { lastActivityAt: new Date(), touchCount: { increment: 1 } } });
    await tx.activity.create({
      data: {
        clinicId,
        leadId: input.leadId,
        userId: agentId,
        type: "CALL",
        body: input.notes || null,
        meta: { callLogId: call.id, direction: call.direction, status: call.status, durationSeconds },
      },
    });

    // Trying to reach the lead (any outbound attempt) or actually talking
    // to them counts as contact; a missed inbound call does not.
    if (input.direction === "OUTBOUND" || input.status === "ANSWERED") {
      await markLeadTouched(tx, input.leadId);
    }
    return call;
  });
}
