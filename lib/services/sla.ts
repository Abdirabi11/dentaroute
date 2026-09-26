import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

/* -------------------------------------------------------------------------
 * Phase 5 — lead SLA enforcement. Every rule lives here:
 *
 *   Clock: starts when a lead is ASSIGNED (`Lead.assignedAt`), not when it
 *   was created — re-assigning an old lead gives the new agent a fair
 *   window rather than an instant breach. Unassigned leads have no clock.
 *
 *   Touch: a real agent contact — a note, a logged call, an outbound
 *   WhatsApp, a stage move (`markLeadTouched`). Assigning, tagging or
 *   editing fields is not contact.
 *
 *   15 minutes untouched in a NEW-kind stage → `isRotting` + SLA_BREACH.
 *   2 hours untouched in a NEW-kind stage    → unassigned + AUTO_REASSIGNED
 *                                              (back into the shared pool).
 *
 * The sweep (`runSlaSweep`) is idempotent: each rule is a guarded
 * `updateMany`, so a lead breaches once per assignment and is unassigned
 * once, however often the cron runs or overlaps.
 * ---------------------------------------------------------------------- */

export const FIRST_CONTACT_SLA_MINUTES = 15;
export const AUTO_REASSIGN_AFTER_MINUTES = 120;
/** `Activity.userId` for entries the system writes (no FK on that column). */
export const SYSTEM_ACTOR_ID = "system";

const MINUTE_MS = 60_000;

type Tx = Prisma.TransactionClient;

/** Earliest due date among the lead's open tasks, or null. */
async function earliestOpenTaskDue(tx: Tx, leadId: string): Promise<Date | null> {
  const task = await tx.task.findFirst({
    where: { leadId, status: "OPEN", deletedAt: null },
    orderBy: { dueAt: "asc" },
    select: { dueAt: true },
  });
  return task?.dueAt ?? null;
}

function earliest(...dates: (Date | null)[]): Date | null {
  const real = dates.filter((d): d is Date => d !== null);
  return real.length === 0 ? null : new Date(Math.min(...real.map((d) => d.getTime())));
}

/** `nextActionDueAt` = earliest of the pending first-contact deadline (only
 * while assigned and untouched since assignment) and any open task. */
export async function recomputeNextActionDueAt(tx: Tx, leadId: string): Promise<void> {
  const lead = await tx.lead.findUnique({ where: { id: leadId }, select: { assignedToId: true, assignedAt: true, lastTouchedAt: true } });
  if (!lead) return;
  const awaitingFirstContact = lead.assignedToId && lead.assignedAt && (!lead.lastTouchedAt || lead.lastTouchedAt < lead.assignedAt);
  const firstContactDue = awaitingFirstContact ? new Date(lead.assignedAt!.getTime() + FIRST_CONTACT_SLA_MINUTES * MINUTE_MS) : null;
  await tx.lead.update({ where: { id: leadId }, data: { nextActionDueAt: earliest(firstContactDue, await earliestOpenTaskDue(tx, leadId)) } });
}

/** Call on every (re)assignment — starts a fresh SLA clock, or clears it
 * when the lead is unassigned. */
export async function startAssignmentClock(tx: Tx, leadId: string, assignedToId: string | null, now: Date = new Date()): Promise<void> {
  await tx.lead.update({ where: { id: leadId }, data: { assignedAt: assignedToId ? now : null, isRotting: false } });
  await recomputeNextActionDueAt(tx, leadId);
}

/** Call whenever an agent actually contacts the lead. Stops the SLA clock
 * and clears the rotting flag. */
export async function markLeadTouched(tx: Tx, leadId: string, now: Date = new Date()): Promise<void> {
  await tx.lead.update({ where: { id: leadId }, data: { lastTouchedAt: now, isRotting: false } });
  await recomputeNextActionDueAt(tx, leadId);
}

/* ------------------------------------------------------------------ sweep */

/** Assigned, in a NEW-kind stage, and not touched since its assignment. */
function untouchedAssignedNewLead(assignedBefore: Date): Prisma.LeadWhereInput {
  return {
    assignedToId: { not: null },
    assignedAt: { lte: assignedBefore },
    stage: { kind: "NEW" },
    OR: [{ lastTouchedAt: null }, { lastTouchedAt: { lt: prisma.lead.fields.assignedAt } }],
  };
}

export interface SlaSweepResult {
  breached: number;
  reassigned: number;
}

export async function runSlaSweep(now: Date = new Date()): Promise<SlaSweepResult> {
  const breachCutoff = new Date(now.getTime() - FIRST_CONTACT_SLA_MINUTES * MINUTE_MS);
  const reassignCutoff = new Date(now.getTime() - AUTO_REASSIGN_AFTER_MINUTES * MINUTE_MS);

  // 1. Breach: flag once per assignment (`isRotting: false` guard).
  const toBreach = await prisma.lead.findMany({
    where: { ...untouchedAssignedNewLead(breachCutoff), isRotting: false },
    select: { id: true, clinicId: true, assignedToId: true, assignedAt: true },
  });
  let breached = 0;
  for (const lead of toBreach) {
    const flagged = await prisma.$transaction(async (tx) => {
      const { count } = await tx.lead.updateMany({
        where: { id: lead.id, isRotting: false, assignedToId: lead.assignedToId, assignedAt: lead.assignedAt },
        data: { isRotting: true },
      });
      if (count === 0) return false; // touched, reassigned or flagged meanwhile
      await tx.activity.create({
        data: {
          clinicId: lead.clinicId,
          leadId: lead.id,
          userId: SYSTEM_ACTOR_ID,
          type: "SLA_BREACH",
          meta: {
            agentId: lead.assignedToId,
            assignedAt: lead.assignedAt?.toISOString() ?? null,
            slaMinutes: FIRST_CONTACT_SLA_MINUTES,
            minutesWaiting: lead.assignedAt ? Math.floor((now.getTime() - lead.assignedAt.getTime()) / MINUTE_MS) : null,
          },
        },
      });
      return true;
    });
    if (flagged) breached++;
  }

  // 2. Auto-reassign: back to the unassigned pool.
  const toReassign = await prisma.lead.findMany({
    where: untouchedAssignedNewLead(reassignCutoff),
    select: { id: true, clinicId: true, assignedToId: true, assignedAt: true },
  });
  let reassigned = 0;
  for (const lead of toReassign) {
    const done = await prisma.$transaction(async (tx) => {
      const { count } = await tx.lead.updateMany({
        where: { id: lead.id, assignedToId: lead.assignedToId, assignedAt: lead.assignedAt },
        data: { assignedToId: null, assignedAt: null, isRotting: false },
      });
      if (count === 0) return false;
      await tx.activity.create({
        data: {
          clinicId: lead.clinicId,
          leadId: lead.id,
          userId: SYSTEM_ACTOR_ID,
          type: "AUTO_REASSIGNED",
          meta: {
            fromAgentId: lead.assignedToId,
            toAgentId: null,
            reason: "no_first_contact",
            afterMinutes: AUTO_REASSIGN_AFTER_MINUTES,
          },
        },
      });
      await recomputeNextActionDueAt(tx, lead.id);
      return true;
    });
    if (done) reassigned++;
  }

  return { breached, reassigned };
}
