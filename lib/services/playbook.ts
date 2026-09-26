import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

/* -------------------------------------------------------------------------
 * Phase 5 — "Focus mode": the 10 leads an agent should contact right now,
 * in strict priority order:
 *   1. rotting     — first-contact SLA already breached (oldest breach first)
 *   2. overdue     — `nextActionDueAt` in the past (most overdue first)
 *   3. new         — NEW-stage leads, oldest first
 * Closed leads (WON/LOST/DISCARDED stages) never appear.
 * ---------------------------------------------------------------------- */

export const PLAYBOOK_SIZE = 10;

export type PlaybookReason = "rotting" | "overdue" | "new";

const PLAYBOOK_SELECT = {
  id: true,
  fullName: true,
  phoneRaw: true,
  phoneE164: true,
  phoneInvalid: true,
  email: true,
  country: true,
  createdAt: true,
  assignedAt: true,
  lastTouchedAt: true,
  nextActionDueAt: true,
  stage: { select: { name: true, color: true, kind: true } },
  source: { select: { name: true } },
  tasks: {
    where: { status: "OPEN", deletedAt: null },
    orderBy: { dueAt: "asc" },
    take: 1,
    select: { title: true, dueAt: true },
  },
} satisfies Prisma.LeadSelect;

export type PlaybookLead = Prisma.LeadGetPayload<{ select: typeof PLAYBOOK_SELECT }> & { reason: PlaybookReason };

export async function getNextBestActions(clinicId: string, agentId: string, now: Date = new Date()): Promise<PlaybookLead[]> {
  const base: Prisma.LeadWhereInput = { clinicId, assignedToId: agentId, stage: { kind: { in: ["NEW", "ACTIVE"] } } };

  const [rotting, overdue, fresh] = await Promise.all([
    prisma.lead.findMany({
      where: { ...base, isRotting: true },
      orderBy: [{ assignedAt: "asc" }, { createdAt: "asc" }],
      take: PLAYBOOK_SIZE,
      select: PLAYBOOK_SELECT,
    }),
    prisma.lead.findMany({
      where: { ...base, isRotting: false, nextActionDueAt: { lt: now } },
      orderBy: { nextActionDueAt: "asc" },
      take: PLAYBOOK_SIZE,
      select: PLAYBOOK_SELECT,
    }),
    prisma.lead.findMany({
      where: { ...base, isRotting: false, stage: { kind: "NEW" }, OR: [{ nextActionDueAt: null }, { nextActionDueAt: { gte: now } }] },
      orderBy: { createdAt: "asc" },
      take: PLAYBOOK_SIZE,
      select: PLAYBOOK_SELECT,
    }),
  ]);

  const seen = new Set<string>();
  const result: PlaybookLead[] = [];
  for (const [reason, leads] of [
    ["rotting", rotting],
    ["overdue", overdue],
    ["new", fresh],
  ] as const) {
    for (const lead of leads) {
      if (result.length >= PLAYBOOK_SIZE) return result;
      if (seen.has(lead.id)) continue;
      seen.add(lead.id);
      result.push({ ...lead, reason });
    }
  }
  return result;
}
