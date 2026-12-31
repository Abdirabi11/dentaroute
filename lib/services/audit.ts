import { z } from "zod";
import type { AuditAlert, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { NOT_COPILOT_NOTE } from "@/lib/services/copilot-note";
import { getClinicDayBoundaries, getClinicTodayBoundaries } from "@/lib/datetime";
import { localDateKey } from "@/lib/services/attribution";
import { OFFER_SENT_STAGE_NAME_HINT } from "@/lib/services/leads";
import { createTaskInTx } from "@/lib/services/tasks";

/* -------------------------------------------------------------------------
 * Overnight audit — "Things to check" on the owner's board. Runs once a
 * night (/api/cron/audit) over the previous clinic-local day:
 *
 *   GHOST_CALL     — calls logged as ANSWERED but shorter than
 *                    `GHOST_CALL_MAX_SECONDS`. One alert per agent + lead,
 *                    carrying how many such calls there were.
 *   FAKE_PROGRESS  — an agent moved a lead into a late stage (an "offer
 *                    sent" stage, or any WON stage) without a CALL,
 *                    WHATSAPP or NOTE activity — or an outbound CRM
 *                    WhatsApp message — of their own on that lead in the
 *                    `FAKE_PROGRESS_LOOKBACK_HOURS` before the move.
 *
 * Each alert has a `dedupeKey` (rule:agent:lead:day), so running the same
 * night twice adds nothing. The owner then asks the agent to explain
 * (creates a Task → SENT) or dismisses it (DISMISSED).
 * ---------------------------------------------------------------------- */

export const GHOST_CALL_MAX_SECONDS = 10;
export const FAKE_PROGRESS_LOOKBACK_HOURS = 48;
/** How many open alerts the owner's board shows at once. */
export const THINGS_TO_CHECK_LIMIT = 3;
/** How long the agent gets to answer an "Ask Agent" task. */
const EXPLAIN_TASK_DUE_HOURS = 24;

const HOUR_MS = 60 * 60 * 1000;

export type AuditRule = "GHOST_CALL" | "FAKE_PROGRESS";

const ghostCallEvidenceSchema = z.object({ calls: z.number().int(), maxSeconds: z.number().int() });
const fakeProgressEvidenceSchema = z.object({ stageName: z.string(), movedAt: z.string(), lookbackHours: z.number().int() });

export type GhostCallEvidence = z.infer<typeof ghostCallEvidenceSchema>;
export type FakeProgressEvidence = z.infer<typeof fakeProgressEvidenceSchema>;

export type AuditFinding = { rule: "GHOST_CALL"; evidence: GhostCallEvidence } | { rule: "FAKE_PROGRESS"; evidence: FakeProgressEvidence };

/** Reads an alert's `rule` + `evidence` back into a typed finding, or null
 * for a row this code doesn't understand (an unknown or retired rule). */
export function parseFinding(alert: Pick<AuditAlert, "rule" | "evidence">): AuditFinding | null {
  if (alert.rule === "GHOST_CALL") {
    const parsed = ghostCallEvidenceSchema.safeParse(alert.evidence);
    return parsed.success ? { rule: "GHOST_CALL", evidence: parsed.data } : null;
  }
  if (alert.rule === "FAKE_PROGRESS") {
    const parsed = fakeProgressEvidenceSchema.safeParse(alert.evidence);
    return parsed.success ? { rule: "FAKE_PROGRESS", evidence: parsed.data } : null;
  }
  return null;
}

/* ------------------------------------------------------------------ rules */

interface AuditWindow {
  clinicId: string;
  start: Date;
  end: Date;
}

interface NewAlert {
  agentId: string;
  leadId: string;
  finding: AuditFinding;
}

async function findGhostCalls({ clinicId, start, end }: AuditWindow): Promise<NewAlert[]> {
  const groups = await prisma.callLog.groupBy({
    by: ["agentId", "leadId"],
    where: { clinicId, calledAt: { gte: start, lt: end }, status: "ANSWERED", durationSeconds: { lt: GHOST_CALL_MAX_SECONDS } },
    _count: { _all: true },
  });
  return groups.map((group) => ({
    agentId: group.agentId,
    leadId: group.leadId,
    finding: { rule: "GHOST_CALL", evidence: { calls: group._count._all, maxSeconds: GHOST_CALL_MAX_SECONDS } },
  }));
}

function metaString(meta: Prisma.JsonValue, key: string): string | null {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return null;
  const value = (meta as Record<string, unknown>)[key];
  return typeof value === "string" ? value : null;
}

async function findFakeProgress({ clinicId, start, end }: AuditWindow): Promise<NewAlert[]> {
  const [stages, users] = await Promise.all([
    prisma.stage.findMany({ where: { clinicId }, select: { id: true, name: true, kind: true } }),
    prisma.user.findMany({ where: { clinicId }, select: { id: true } }),
  ]);
  const lateStageName = new Map(
    stages.filter((stage) => stage.kind === "WON" || stage.name.toLowerCase().includes(OFFER_SENT_STAGE_NAME_HINT)).map((stage) => [stage.id, stage.name]),
  );
  if (lateStageName.size === 0) return [];
  const clinicUserIds = new Set(users.map((user) => user.id));

  // Moves made by a real clinic user (not the system) into a late stage.
  // A day's stage changes are few, so the stage match happens here rather
  // than as a JSON-path filter.
  const stageChanges = await prisma.activity.findMany({
    where: { clinicId, type: "STAGE_CHANGE", createdAt: { gte: start, lt: end } },
    select: { leadId: true, userId: true, meta: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  });
  const moves = stageChanges.flatMap((activity) => {
    const toStageId = metaString(activity.meta, "toStageId");
    const stageName = toStageId ? lateStageName.get(toStageId) : undefined;
    return stageName && clinicUserIds.has(activity.userId) ? [{ leadId: activity.leadId, agentId: activity.userId, stageName, at: activity.createdAt }] : [];
  });
  if (moves.length === 0) return [];

  const leadIds = [...new Set(moves.map((move) => move.leadId))];
  const lookbackStart = new Date(start.getTime() - FAKE_PROGRESS_LOOKBACK_HOURS * HOUR_MS);
  const [contacts, messages] = await Promise.all([
    prisma.activity.findMany({
      where: { leadId: { in: leadIds }, type: { in: ["CALL", "WHATSAPP", "NOTE"] }, createdAt: { gte: lookbackStart, lt: end }, ...NOT_COPILOT_NOTE },
      select: { leadId: true, userId: true, createdAt: true },
    }),
    prisma.message.findMany({
      where: { clinicId, direction: "OUTBOUND", authorAgentId: { not: null }, sentAt: { gte: lookbackStart, lt: end }, conversation: { leadId: { in: leadIds } } },
      select: { authorAgentId: true, sentAt: true, conversation: { select: { leadId: true } } },
    }),
  ]);
  const contactTimes = new Map<string, number[]>();
  const addContact = (leadId: string, agentId: string, at: Date) => {
    const key = `${leadId}:${agentId}`;
    contactTimes.set(key, [...(contactTimes.get(key) ?? []), at.getTime()]);
  };
  for (const contact of contacts) addContact(contact.leadId, contact.userId, contact.createdAt);
  for (const message of messages) {
    if (message.conversation.leadId && message.authorAgentId) addContact(message.conversation.leadId, message.authorAgentId, message.sentAt);
  }

  const alerts = new Map<string, NewAlert>();
  for (const move of moves) {
    const key = `${move.leadId}:${move.agentId}`;
    if (alerts.has(key)) continue; // one alert per agent + lead per night: the first suspicious move
    const windowStart = move.at.getTime() - FAKE_PROGRESS_LOOKBACK_HOURS * HOUR_MS;
    const hadContact = (contactTimes.get(key) ?? []).some((time) => time >= windowStart && time <= move.at.getTime());
    if (hadContact) continue;
    alerts.set(key, {
      agentId: move.agentId,
      leadId: move.leadId,
      finding: {
        rule: "FAKE_PROGRESS",
        evidence: { stageName: move.stageName, movedAt: move.at.toISOString(), lookbackHours: FAKE_PROGRESS_LOOKBACK_HOURS },
      },
    });
  }
  return [...alerts.values()];
}

/* ------------------------------------------------------------------ sweep */

export interface ClinicAuditResult {
  clinicId: string;
  auditDate: string;
  ghostCalls: number;
  fakeProgress: number;
  created: number;
}

/** Audits one clinic's previous local day. Idempotent (see `dedupeKey`). */
export async function runClinicAudit(clinic: { id: string; timezone: string }, now: Date = new Date()): Promise<ClinicAuditResult> {
  const today = getClinicTodayBoundaries(clinic.timezone, now);
  const auditDate = localDateKey(new Date(today.start.getTime() - 1), clinic.timezone);
  const { start, end } = getClinicDayBoundaries(clinic.timezone, auditDate);
  const window: AuditWindow = { clinicId: clinic.id, start, end };

  const [ghostCalls, fakeProgress] = await Promise.all([findGhostCalls(window), findFakeProgress(window)]);
  const findings = [...ghostCalls, ...fakeProgress];

  const { count } = findings.length
    ? await prisma.auditAlert.createMany({
        data: findings.map(({ agentId, leadId, finding }) => ({
          clinicId: clinic.id,
          agentId,
          leadId,
          rule: finding.rule,
          evidence: finding.evidence,
          auditDate: new Date(`${auditDate}T00:00:00.000Z`),
          dedupeKey: `${finding.rule}:${agentId}:${leadId}:${auditDate}`,
        })),
        skipDuplicates: true,
      })
    : { count: 0 };

  return { clinicId: clinic.id, auditDate, ghostCalls: ghostCalls.length, fakeProgress: fakeProgress.length, created: count };
}

/* ------------------------------------------------------------ owner board */

const ALERT_INCLUDE = {
  agent: { select: { id: true, name: true, email: true } },
  lead: { select: { id: true, fullName: true, phoneRaw: true } },
} satisfies Prisma.AuditAlertInclude;

export type AuditAlertWithRelations = Prisma.AuditAlertGetPayload<{ include: typeof ALERT_INCLUDE }>;

/** The newest open alerts (at most `THINGS_TO_CHECK_LIMIT`) plus how many
 * are open in total. */
export async function getOpenAuditAlerts(clinicId: string): Promise<{ alerts: AuditAlertWithRelations[]; openCount: number }> {
  const where: Prisma.AuditAlertWhereInput = { clinicId, status: "OPEN" };
  const [alerts, openCount] = await Promise.all([
    prisma.auditAlert.findMany({ where, include: ALERT_INCLUDE, orderBy: [{ auditDate: "desc" }, { createdAt: "desc" }], take: THINGS_TO_CHECK_LIMIT }),
    prisma.auditAlert.count({ where }),
  ]);
  return { alerts, openCount };
}

/** Moves an OPEN alert to its final status. Throws when it's already been
 * handled (or isn't this clinic's), so a double-click can't act twice. */
async function closeAlert(tx: Prisma.TransactionClient, clinicId: string, alertId: string, actorId: string, status: "SENT" | "DISMISSED", taskId?: string) {
  const { count } = await tx.auditAlert.updateMany({
    where: { id: alertId, clinicId, status: "OPEN" },
    data: { status, taskId, resolvedById: actorId, resolvedAt: new Date() },
  });
  if (count === 0) throw new Error("This alert has already been handled");
}

/** "Ask Agent": creates a "please explain" Task for the agent on the lead
 * and marks the alert SENT, together. `buildTitle` turns the alert into
 * the task's text (the caller owns the wording/locale). */
export async function askAgentAboutAlert(
  clinicId: string,
  actorId: string,
  alertId: string,
  buildTitle: (alert: AuditAlertWithRelations) => string,
): Promise<{ taskId: string; leadId: string | null }> {
  return prisma.$transaction(async (tx) => {
    const alert = await tx.auditAlert.findUnique({ where: { id: alertId }, include: ALERT_INCLUDE });
    if (!alert || alert.clinicId !== clinicId) throw new Error("Alert not found");
    if (alert.status !== "OPEN") throw new Error("This alert has already been handled");

    const task = await createTaskInTx(tx, clinicId, actorId, {
      leadId: alert.leadId ?? undefined,
      title: buildTitle(alert),
      description: undefined,
      type: "GENERIC",
      dueAt: new Date(Date.now() + EXPLAIN_TASK_DUE_HOURS * HOUR_MS),
      assignedToId: alert.agentId,
    });
    await closeAlert(tx, clinicId, alertId, actorId, "SENT", task.id);
    return { taskId: task.id, leadId: alert.leadId };
  });
}

export async function dismissAuditAlert(clinicId: string, actorId: string, alertId: string): Promise<void> {
  await prisma.$transaction((tx) => closeAlert(tx, clinicId, alertId, actorId, "DISMISSED"));
}
