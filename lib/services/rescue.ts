import type { Currency, Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db";
import { startAssignmentClock } from "@/lib/services/sla";
import { createTaskInTx } from "@/lib/services/tasks";
import { getAgentXray } from "@/lib/services/xray";

/* -------------------------------------------------------------------------
 * "Money on the table" — the owner's one-tap rescue.
 *
 *   High-value lead  an open (NEW/ACTIVE) assigned lead with no deposit
 *                    whose patient has an offer SENT or ACCEPTED. Its value
 *                    is the patient's latest such offer (older revisions
 *                    aren't added on top), per currency — mixed currencies
 *                    are never summed into one number.
 *   Neglected        any of: rotting (first-contact SLA breached), next
 *                    action overdue, or untouched for longer than its
 *                    stage's `staleAfterDays`. `isRotting` alone almost
 *                    never applies to a lead that already has an offer (it
 *                    only covers NEW-stage leads, for at most two hours), so
 *                    the stage's own staleness rule carries most of the
 *                    weight here.
 *   Rescuer          the AGENT who did best over the last 7 days: fewest SLA
 *                    breaches, then fewest neglected high-value leads of
 *                    their own, then fewest rotting now, then fastest speed
 *                    to lead. Agents who contacted at least one lead in that
 *                    window are preferred over idle ones.
 *
 * The rescue moves every neglected high-value lead the rescuer doesn't
 * already hold to them, in one transaction: a fresh SLA clock, their open
 * tasks follow them, an AUTO_REASSIGNED activity on each lead, and one task
 * telling the rescuer what they've been given.
 * ---------------------------------------------------------------------- */

const DAY_MS = 24 * 60 * 60 * 1000;
const RESCUER_WINDOW_DAYS = 7;
/** How soon the rescuer's "you've been given N leads" task is due. */
const RESCUE_TASK_DUE_MS = 60 * 60 * 1000;
/** Many leads × several writes each, over a remote database. */
const RESCUE_TX_TIMEOUT_MS = 60_000;

type Db = PrismaClient | Prisma.TransactionClient;

export type NeglectReason = "rotting" | "overdue" | "stale";

export interface NeglectedLead {
  id: string;
  name: string;
  assignedToId: string;
  reason: NeglectReason;
  plan: { id: string; currency: Currency; totalMinor: number };
}

export interface CurrencyTotal {
  currency: Currency;
  totalMinor: number;
}

export interface Rescuer {
  id: string;
  name: string;
}

export interface MoneyOnTable {
  totals: CurrencyTotal[];
  /** Every neglected high-value lead. */
  leadCount: number;
  rescuer: Rescuer | null;
  /** Leads a rescue would move — `leadCount` minus the rescuer's own. */
  rescuableCount: number;
}

export async function findNeglectedHighValueLeads(db: Db, clinicId: string, now: Date = new Date()): Promise<NeglectedLead[]> {
  const leads = await db.lead.findMany({
    where: {
      clinicId,
      stage: { kind: { in: ["NEW", "ACTIVE"] } },
      assignedToId: { not: null },
      depositReceivedAt: null,
      patient: { treatmentPlans: { some: { deletedAt: null, status: { in: ["SENT", "ACCEPTED"] } } } },
    },
    select: {
      id: true,
      fullName: true,
      phoneRaw: true,
      assignedToId: true,
      isRotting: true,
      nextActionDueAt: true,
      lastTouchedAt: true,
      assignedAt: true,
      createdAt: true,
      stage: { select: { staleAfterDays: true } },
      patient: {
        select: {
          treatmentPlans: {
            where: { deletedAt: null, status: { in: ["SENT", "ACCEPTED"] } },
            orderBy: { updatedAt: "desc" },
            take: 1,
            select: { id: true, currency: true, totalMinor: true },
          },
        },
      },
    },
  });

  return leads.flatMap((lead): NeglectedLead[] => {
    const plan = lead.patient?.treatmentPlans[0];
    if (!plan || plan.totalMinor <= 0 || !lead.assignedToId) return [];

    const lastTouch = lead.lastTouchedAt ?? lead.assignedAt ?? lead.createdAt;
    const staleDays = lead.stage.staleAfterDays;
    const reason: NeglectReason | null = lead.isRotting
      ? "rotting"
      : lead.nextActionDueAt && lead.nextActionDueAt < now
        ? "overdue"
        : staleDays !== null && now.getTime() - lastTouch.getTime() > staleDays * DAY_MS
          ? "stale"
          : null;
    if (!reason) return [];

    return [{ id: lead.id, name: lead.fullName || lead.phoneRaw, assignedToId: lead.assignedToId, reason, plan }];
  });
}

/** Per-currency totals, counting each offer once even if two leads share a patient. */
function sumByCurrency(leads: NeglectedLead[]): CurrencyTotal[] {
  const seenPlans = new Set<string>();
  const totals = new Map<Currency, number>();
  for (const { plan } of leads) {
    if (seenPlans.has(plan.id)) continue;
    seenPlans.add(plan.id);
    totals.set(plan.currency, (totals.get(plan.currency) ?? 0) + plan.totalMinor);
  }
  return [...totals.entries()].map(([currency, totalMinor]) => ({ currency, totalMinor })).sort((a, b) => b.totalMinor - a.totalMinor);
}

export async function findRescuer(clinicId: string, neglected: NeglectedLead[], now: Date = new Date()): Promise<Rescuer | null> {
  const rows = await getAgentXray(clinicId, { from: new Date(now.getTime() - RESCUER_WINDOW_DAYS * DAY_MS), to: now });
  const agents = rows.filter((row) => row.role === "AGENT");
  const active = agents.filter((row) => row.contactedLeads > 0);
  const pool = active.length > 0 ? active : agents;
  if (pool.length === 0) return null;

  const neglectedHeld = new Map<string, number>();
  for (const lead of neglected) neglectedHeld.set(lead.assignedToId, (neglectedHeld.get(lead.assignedToId) ?? 0) + 1);

  const [best] = [...pool].sort(
    (a, b) =>
      a.slaBreaches - b.slaBreaches ||
      (neglectedHeld.get(a.agentId) ?? 0) - (neglectedHeld.get(b.agentId) ?? 0) ||
      a.rottingNow - b.rottingNow ||
      (a.avgSpeedToLeadMs ?? Infinity) - (b.avgSpeedToLeadMs ?? Infinity) ||
      a.name.localeCompare(b.name),
  );
  return { id: best.agentId, name: best.name };
}

export async function getMoneyOnTable(clinicId: string, now: Date = new Date()): Promise<MoneyOnTable> {
  const neglected = await findNeglectedHighValueLeads(prisma, clinicId, now);
  const rescuer = neglected.length > 0 ? await findRescuer(clinicId, neglected, now) : null;
  return {
    totals: sumByCurrency(neglected),
    leadCount: neglected.length,
    rescuer,
    rescuableCount: rescuer ? neglected.filter((lead) => lead.assignedToId !== rescuer.id).length : 0,
  };
}

/** Wording for what the rescue writes — the caller owns language. */
export interface RescueTexts {
  activityBody: (rescuerName: string) => string;
  taskTitle: (count: number) => string;
}

export interface RescueResult {
  moved: number;
  rescuer: Rescuer;
  taskId: string;
}

export async function rescueNeglectedLeads(clinicId: string, actorId: string, texts: RescueTexts, now: Date = new Date()): Promise<RescueResult> {
  // The ranking reads a week of history; it's picked before the
  // transaction, and the lead set is re-read inside it so nothing touched
  // in between is moved by mistake.
  const rescuer = await findRescuer(clinicId, await findNeglectedHighValueLeads(prisma, clinicId, now), now);
  if (!rescuer) throw new Error("No agent available to take these leads");

  return prisma.$transaction(
    async (tx) => {
      const leads = (await findNeglectedHighValueLeads(tx, clinicId, now)).filter((lead) => lead.assignedToId !== rescuer.id);
      if (leads.length === 0) throw new Error("There are no neglected leads to rescue");

      const moved: NeglectedLead[] = [];
      for (const lead of leads) {
        // Guarded on the current assignee: a lead someone else re-assigned
        // a moment ago is left alone.
        const { count } = await tx.lead.updateMany({
          where: { id: lead.id, clinicId, assignedToId: lead.assignedToId },
          data: { assignedToId: rescuer.id, lastActivityAt: now },
        });
        if (count === 0) continue;
        moved.push(lead);

        await tx.task.updateMany({
          where: { leadId: lead.id, status: "OPEN", deletedAt: null, assignedToId: lead.assignedToId },
          data: { assignedToId: rescuer.id },
        });
        // Fresh first-contact window for the rescuer; clears `isRotting`
        // and recomputes `nextActionDueAt`.
        await startAssignmentClock(tx, lead.id, rescuer.id, now);
        await tx.activity.create({
          data: {
            clinicId,
            leadId: lead.id,
            userId: actorId,
            type: "AUTO_REASSIGNED",
            body: texts.activityBody(rescuer.name),
            meta: { fromAgentId: lead.assignedToId, toAgentId: rescuer.id, reason: "owner_rescue", neglect: lead.reason },
          },
        });
      }

      if (moved.length === 0) throw new Error("There are no neglected leads to rescue");

      const task = await createTaskInTx(tx, clinicId, actorId, {
        leadId: undefined,
        title: texts.taskTitle(moved.length),
        description: moved.map((lead) => `• ${lead.name}`).join("\n"),
        type: "CALL",
        dueAt: new Date(now.getTime() + RESCUE_TASK_DUE_MS),
        assignedToId: rescuer.id,
      });

      return { moved: moved.length, rescuer, taskId: task.id };
    },
    { timeout: RESCUE_TX_TIMEOUT_MS },
  );
}
