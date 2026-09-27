import type { Currency, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getClinicTodayBoundaries } from "@/lib/datetime";

/* -------------------------------------------------------------------------
 * The owner's Traffic Light Board: three clinic-wide numbers and one
 * red/yellow/green verdict per agent, computed fresh on every load.
 *
 *   New today        leads created since clinic-local midnight
 *   Waiting for call leads in a NEW-kind stage no agent has touched yet
 *                    (same "touch" rule as the SLA clock)
 *   Money waiting    offers SENT or ACCEPTED, on open leads, with no deposit
 *                    received — per currency (mixed currencies are never
 *                    added into one number)
 *
 * Agent verdict, strictly in this order:
 *   RED     any lead rotting right now, or >= 3 SLA breaches today
 *   YELLOW  otherwise, any open lead whose next action is overdue
 *   GREEN   otherwise
 * ---------------------------------------------------------------------- */

export const RED_BREACHES_TODAY = 3;

export type AgentLight = "RED" | "YELLOW" | "GREEN";

export interface AgentLightRow {
  agentId: string;
  name: string;
  light: AgentLight;
  rotting: number;
  breachesToday: number;
  /** `breachesToday` reached the RED threshold on its own. */
  tooManyBreaches: boolean;
  overdue: number;
  openLeads: number;
  newToday: number;
}

export interface OwnerBoard {
  newToday: number;
  waitingForCall: number;
  moneyWaiting: { currency: Currency; totalMinor: number }[];
  agents: AgentLightRow[];
}

/** Leads still in play — not won, lost or discarded. */
const OPEN_LEAD: Prisma.LeadWhereInput = { stage: { kind: { in: ["NEW", "ACTIVE"] } } };

const SEVERITY: Record<AgentLight, number> = { RED: 0, YELLOW: 1, GREEN: 2 };

function countBy<T>(rows: T[], key: (row: T) => string | null | undefined): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const k = key(row);
    if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return counts;
}

function metaAgentId(meta: Prisma.JsonValue): string | null {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return null;
  const value = (meta as Record<string, unknown>).agentId;
  return typeof value === "string" ? value : null;
}

export async function getOwnerBoard(clinicId: string, now: Date = new Date()): Promise<OwnerBoard> {
  const clinic = await prisma.clinic.findUniqueOrThrow({ where: { id: clinicId }, select: { timezone: true } });
  const { start: todayStart } = getClinicTodayBoundaries(clinic.timezone, now);

  const [users, newToday, waitingForCall, money, openLeads, breaches] = await Promise.all([
    prisma.user.findMany({ where: { clinicId }, select: { id: true, name: true, email: true, role: true } }),
    prisma.lead.count({ where: { clinicId, createdAt: { gte: todayStart } } }),
    prisma.lead.count({ where: { clinicId, stage: { kind: "NEW" }, lastTouchedAt: null } }),
    prisma.treatmentPlan.groupBy({
      by: ["currency"],
      where: {
        clinicId,
        deletedAt: null,
        status: { in: ["SENT", "ACCEPTED"] },
        patient: { leads: { some: { ...OPEN_LEAD, depositReceivedAt: null } } },
      },
      _sum: { totalMinor: true },
    }),
    prisma.lead.findMany({
      where: { clinicId, ...OPEN_LEAD, assignedToId: { not: null } },
      select: { assignedToId: true, isRotting: true, nextActionDueAt: true, createdAt: true },
    }),
    // By the agent the lead was assigned to *at the time* (`meta.agentId`),
    // not whoever holds it now — a lead auto-reassigned away still counts
    // against the agent who let it rot.
    prisma.activity.findMany({ where: { clinicId, type: "SLA_BREACH", createdAt: { gte: todayStart } }, select: { meta: true } }),
  ]);

  const openByAgent = countBy(openLeads, (lead) => lead.assignedToId);
  const rottingByAgent = countBy(
    openLeads.filter((lead) => lead.isRotting),
    (lead) => lead.assignedToId,
  );
  const overdueByAgent = countBy(
    openLeads.filter((lead) => !lead.isRotting && lead.nextActionDueAt !== null && lead.nextActionDueAt < now),
    (lead) => lead.assignedToId,
  );
  const newTodayByAgent = countBy(
    openLeads.filter((lead) => lead.createdAt >= todayStart),
    (lead) => lead.assignedToId,
  );
  const breachesByAgent = countBy(breaches, (activity) => metaAgentId(activity.meta));

  // Every agent, plus any admin who actually holds leads or breached today
  // (an owner doesn't need a tile for themselves otherwise).
  const agents = users
    .filter((user) => user.role === "AGENT" || openByAgent.has(user.id) || breachesByAgent.has(user.id))
    .map((user): AgentLightRow => {
      const rotting = rottingByAgent.get(user.id) ?? 0;
      const breachesToday = breachesByAgent.get(user.id) ?? 0;
      const overdue = overdueByAgent.get(user.id) ?? 0;
      const tooManyBreaches = breachesToday >= RED_BREACHES_TODAY;
      const light: AgentLight = rotting > 0 || tooManyBreaches ? "RED" : overdue > 0 ? "YELLOW" : "GREEN";
      return {
        agentId: user.id,
        name: user.name || user.email || user.id,
        light,
        rotting,
        breachesToday,
        tooManyBreaches,
        overdue,
        openLeads: openByAgent.get(user.id) ?? 0,
        newToday: newTodayByAgent.get(user.id) ?? 0,
      };
    })
    // Problems first, worst first; then alphabetical.
    .sort(
      (a, b) =>
        SEVERITY[a.light] - SEVERITY[b.light] ||
        b.rotting - a.rotting ||
        b.breachesToday - a.breachesToday ||
        b.overdue - a.overdue ||
        a.name.localeCompare(b.name),
    );

  return {
    newToday,
    waitingForCall,
    moneyWaiting: money
      .map((group) => ({ currency: group.currency, totalMinor: group._sum.totalMinor ?? 0 }))
      .filter((group) => group.totalMinor > 0)
      .sort((a, b) => b.totalMinor - a.totalMinor),
    agents,
  };
}
