"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { requireAdminUser } from "@/lib/session";
import { createSafeAction } from "@/lib/safe-action";
import {
  askAgentAboutAlert,
  dismissAuditAlert,
  getOpenAuditAlerts as getOpenAuditAlertsService,
  parseFinding,
  type AuditFinding,
} from "@/lib/services/audit";

/* -------------------------------------------------------------------------
 * "Things to check" on the owner's board. ADMIN-only, like the board.
 * ---------------------------------------------------------------------- */

export interface AuditAlertDto {
  id: string;
  finding: AuditFinding;
  auditDate: string;
  agent: { id: string; name: string };
  lead: { id: string; name: string } | null;
}

export interface ThingsToCheckDto {
  alerts: AuditAlertDto[];
  /** All OPEN alerts, including those beyond the cards shown. */
  openCount: number;
}

function leadName(lead: { fullName: string | null; phoneRaw: string }): string {
  return lead.fullName || lead.phoneRaw;
}

export async function getThingsToCheck(): Promise<ThingsToCheckDto> {
  const user = await requireAdminUser();
  const { alerts, openCount } = await getOpenAuditAlertsService(user.clinicId);
  return {
    openCount,
    alerts: alerts.flatMap((alert) => {
      const finding = parseFinding(alert);
      if (!finding) return [];
      return [
        {
          id: alert.id,
          finding,
          auditDate: alert.auditDate.toISOString().slice(0, 10),
          agent: { id: alert.agent.id, name: alert.agent.name || alert.agent.email || alert.agent.id },
          lead: alert.lead ? { id: alert.lead.id, name: leadName(alert.lead) } : null,
        },
      ];
    }),
  };
}

const alertIdSchema = z.object({ alertId: z.string().min(1) });

/** Creates a "please explain" task for the agent and marks the alert SENT. */
export const askAgent = createSafeAction(alertIdSchema, requireAdminUser, async ({ alertId }, user) => {
  const t = await getTranslations("Owner.audit.taskTitle");
  const result = await askAgentAboutAlert(user.clinicId, user.id, alertId, (alert) => {
    const finding = parseFinding(alert);
    const lead = alert.lead ? leadName(alert.lead) : "—";
    if (finding?.rule === "GHOST_CALL") return t("GHOST_CALL", { calls: finding.evidence.calls, seconds: finding.evidence.maxSeconds, lead });
    if (finding?.rule === "FAKE_PROGRESS") return t("FAKE_PROGRESS", { stage: finding.evidence.stageName, hours: finding.evidence.lookbackHours, lead });
    return t("fallback", { lead });
  });
  revalidatePath("/owner");
  revalidatePath("/tasks");
  if (result.leadId) revalidatePath(`/leads/${result.leadId}`);
  return { taskId: result.taskId };
});

export const dismissAlert = createSafeAction(alertIdSchema, requireAdminUser, async ({ alertId }, user) => {
  await dismissAuditAlert(user.clinicId, user.id, alertId);
  revalidatePath("/owner");
  return { id: alertId };
});
