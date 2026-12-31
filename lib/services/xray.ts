import type { ActivityType, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { NOT_COPILOT_NOTE } from "@/lib/services/copilot-note";

/* -------------------------------------------------------------------------
 * Phase 5 — Manager's X-ray: per-agent performance over a date range.
 *
 * Cohort: leads CREATED in the range and currently assigned to the agent.
 *
 *   Speed to lead   — avg time from `Lead.createdAt` to the assigned agent's
 *                     first real contact: a note, call, WhatsApp, email,
 *                     stage move or offer (Activity), or an outbound
 *                     WhatsApp sent from the CRM (Message). Assigning,
 *                     tagging and the automatic "Lead created" entry don't
 *                     count. Leads with no contact yet are counted apart.
 *   Touch cadence   — the agent's outbound touches per cohort lead: CALL /
 *                     WHATSAPP / EMAIL activities + outbound CRM messages.
 *   SLA breaches    — SLA_BREACH activities in the range, by agent at the
 *                     time of the breach (`meta.agentId`).
 *   Auto-unassigned — AUTO_REASSIGNED in the range (`meta.fromAgentId`).
 *   Rotting now     — leads currently flagged `isRotting`, by assignee.
 *   Calls           — CallLog rows in the range: total / answered / talk time.
 * ---------------------------------------------------------------------- */

const CONTACT_ACTIVITY_TYPES: ActivityType[] = ["NOTE", "CALL", "WHATSAPP", "EMAIL", "STAGE_CHANGE", "OFFER_SENT"];
const OUTBOUND_TOUCH_TYPES: ActivityType[] = ["CALL", "WHATSAPP", "EMAIL"];
const LEAD_CREATED_BODY = "Lead created";

export interface AgentXrayRow {
  agentId: string;
  name: string;
  role: string;
  leads: number;
  contactedLeads: number;
  avgSpeedToLeadMs: number | null;
  touches: number;
  touchesPerLead: number | null;
  slaBreaches: number;
  autoReassigned: number;
  rottingNow: number;
  calls: number;
  answeredCalls: number;
  talkSeconds: number;
}

function metaString(meta: Prisma.JsonValue, key: string): string | null {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return null;
  const value = (meta as Record<string, unknown>)[key];
  return typeof value === "string" ? value : null;
}

export async function getAgentXray(clinicId: string, range: { from: Date; to: Date }): Promise<AgentXrayRow[]> {
  const inRange = { gte: range.from, lt: range.to };

  const [users, cohort, slaEvents, rotting, calls] = await Promise.all([
    prisma.user.findMany({ where: { clinicId }, select: { id: true, name: true, email: true, role: true }, orderBy: { name: "asc" } }),
    prisma.lead.findMany({ where: { clinicId, createdAt: inRange, assignedToId: { not: null } }, select: { id: true, assignedToId: true, createdAt: true } }),
    prisma.activity.findMany({ where: { clinicId, type: { in: ["SLA_BREACH", "AUTO_REASSIGNED"] }, createdAt: inRange }, select: { type: true, meta: true } }),
    prisma.lead.groupBy({ by: ["assignedToId"], where: { clinicId, isRotting: true, assignedToId: { not: null } }, _count: { _all: true } }),
    prisma.callLog.findMany({ where: { clinicId, calledAt: inRange }, select: { agentId: true, status: true, durationSeconds: true } }),
  ]);

  const leadIds = cohort.map((lead) => lead.id);
  const [activities, messages] = leadIds.length
    ? await Promise.all([
        prisma.activity.findMany({
          where: {
            leadId: { in: leadIds },
            type: { in: CONTACT_ACTIVITY_TYPES },
            OR: [{ body: null }, { body: { not: LEAD_CREATED_BODY } }],
            AND: NOT_COPILOT_NOTE,
          },
          select: { leadId: true, userId: true, type: true, createdAt: true },
        }),
        prisma.message.findMany({
          where: { clinicId, direction: "OUTBOUND", authorAgentId: { not: null }, conversation: { leadId: { in: leadIds } } },
          select: { authorAgentId: true, sentAt: true, conversation: { select: { leadId: true } } },
        }),
      ])
    : [[], []];

  // Per lead: the assignee's first contact and outbound touch count.
  const assigneeOf = new Map(cohort.map((lead) => [lead.id, lead.assignedToId!]));
  const firstContact = new Map<string, number>();
  const touchesByLead = new Map<string, number>();
  const noteContact = (leadId: string, at: Date) => {
    const current = firstContact.get(leadId);
    if (current === undefined || at.getTime() < current) firstContact.set(leadId, at.getTime());
  };
  for (const activity of activities) {
    if (assigneeOf.get(activity.leadId) !== activity.userId) continue;
    noteContact(activity.leadId, activity.createdAt);
    if (OUTBOUND_TOUCH_TYPES.includes(activity.type)) touchesByLead.set(activity.leadId, (touchesByLead.get(activity.leadId) ?? 0) + 1);
  }
  for (const message of messages) {
    const leadId = message.conversation.leadId;
    if (!leadId || assigneeOf.get(leadId) !== message.authorAgentId) continue;
    noteContact(leadId, message.sentAt);
    touchesByLead.set(leadId, (touchesByLead.get(leadId) ?? 0) + 1);
  }

  const rows = new Map<string, AgentXrayRow>(
    users.map((user) => [
      user.id,
      {
        agentId: user.id,
        name: user.name || user.email || user.id,
        role: user.role,
        leads: 0,
        contactedLeads: 0,
        avgSpeedToLeadMs: null,
        touches: 0,
        touchesPerLead: null,
        slaBreaches: 0,
        autoReassigned: 0,
        rottingNow: 0,
        calls: 0,
        answeredCalls: 0,
        talkSeconds: 0,
      },
    ]),
  );

  const speedSums = new Map<string, number>();
  for (const lead of cohort) {
    const row = rows.get(lead.assignedToId!);
    if (!row) continue;
    row.leads++;
    row.touches += touchesByLead.get(lead.id) ?? 0;
    const contactAt = firstContact.get(lead.id);
    if (contactAt !== undefined) {
      row.contactedLeads++;
      speedSums.set(row.agentId, (speedSums.get(row.agentId) ?? 0) + Math.max(0, contactAt - lead.createdAt.getTime()));
    }
  }
  for (const row of rows.values()) {
    row.avgSpeedToLeadMs = row.contactedLeads > 0 ? (speedSums.get(row.agentId) ?? 0) / row.contactedLeads : null;
    row.touchesPerLead = row.leads > 0 ? row.touches / row.leads : null;
  }

  for (const event of slaEvents) {
    const agentId = metaString(event.meta, event.type === "SLA_BREACH" ? "agentId" : "fromAgentId");
    const row = agentId ? rows.get(agentId) : undefined;
    if (!row) continue;
    if (event.type === "SLA_BREACH") row.slaBreaches++;
    else row.autoReassigned++;
  }
  for (const group of rotting) {
    const row = group.assignedToId ? rows.get(group.assignedToId) : undefined;
    if (row) row.rottingNow = group._count._all;
  }
  for (const call of calls) {
    const row = rows.get(call.agentId);
    if (!row) continue;
    row.calls++;
    if (call.status === "ANSWERED") row.answeredCalls++;
    row.talkSeconds += call.durationSeconds;
  }

  // Agents with any activity first, busiest first; idle users last.
  return [...rows.values()].sort((a, b) => b.leads - a.leads || b.calls - a.calls || a.name.localeCompare(b.name));
}
