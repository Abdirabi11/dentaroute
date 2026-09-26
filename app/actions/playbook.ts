"use server";

import { requireSessionUser } from "@/lib/session";
import { getNextBestActions as getNextBestActionsService, type PlaybookReason } from "@/lib/services/playbook";

/* -------------------------------------------------------------------------
 * Phase 5 — Focus mode. An agent can only load their own playbook; an admin
 * can load anyone's (e.g. to see what an agent is facing).
 * ---------------------------------------------------------------------- */

export interface PlaybookLeadDto {
  id: string;
  fullName: string | null;
  phone: string | null;
  phoneInvalid: boolean;
  email: string | null;
  country: string | null;
  reason: PlaybookReason;
  stage: { name: string; color: string };
  source: string;
  createdAt: string;
  assignedAt: string | null;
  lastTouchedAt: string | null;
  nextActionDueAt: string | null;
  nextTask: { title: string; dueAt: string } | null;
}

export async function getNextBestActions(agentId: string): Promise<PlaybookLeadDto[]> {
  const user = await requireSessionUser();
  if (agentId !== user.id && user.role !== "ADMIN") {
    throw new Error("You can only view your own playbook");
  }

  const leads = await getNextBestActionsService(user.clinicId, agentId);
  return leads.map((lead) => ({
    id: lead.id,
    fullName: lead.fullName,
    phone: lead.phoneE164 ?? (lead.phoneRaw || null),
    phoneInvalid: lead.phoneInvalid,
    email: lead.email,
    country: lead.country,
    reason: lead.reason,
    stage: { name: lead.stage.name, color: lead.stage.color },
    source: lead.source.name,
    createdAt: lead.createdAt.toISOString(),
    assignedAt: lead.assignedAt?.toISOString() ?? null,
    lastTouchedAt: lead.lastTouchedAt?.toISOString() ?? null,
    nextActionDueAt: lead.nextActionDueAt?.toISOString() ?? null,
    nextTask: lead.tasks[0] ? { title: lead.tasks[0].title, dueAt: lead.tasks[0].dueAt.toISOString() } : null,
  }));
}
