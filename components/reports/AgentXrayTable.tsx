import { getTranslations } from "next-intl/server";
import { formatDuration } from "@/lib/format-duration";
import type { AgentXrayRow } from "@/lib/services/xray";

/** Speed to lead inside the 15-minute first-contact SLA reads green; past
 * the 2-hour auto-reassign line reads orange (lib/services/sla.ts). */
const FAST_THRESHOLD_MS = 15 * 60 * 1000;
const SLOW_THRESHOLD_MS = 2 * 60 * 60 * 1000;

function speedClass(ms: number | null): string {
  if (ms === null) return "text-slate-400 dark:text-muted-foreground";
  if (ms > SLOW_THRESHOLD_MS) return "font-bold text-orange-600 dark:text-orange-400";
  if (ms <= FAST_THRESHOLD_MS) return "font-bold text-emerald-600 dark:text-emerald-400";
  return "text-navy-800 dark:text-foreground";
}

function countClass(count: number): string {
  return count > 0 ? "font-bold text-orange-600 dark:text-orange-400" : "text-slate-400 dark:text-muted-foreground";
}

function formatTalkTime(seconds: number): string {
  if (seconds === 0) return "—";
  const minutes = Math.floor(seconds / 60);
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m ${seconds % 60}s`;
}

const TH = "px-4 py-4 text-[10px] font-bold uppercase tracking-[.18em] text-slate-400";
const TD = "px-4 py-4 tabular-nums";

/** Phase 5 — the X-ray side-by-side agent comparison. Read-only, so a
 * Server Component; rows arrive pre-sorted from `getAgentXray`. */
export async function AgentXrayTable({ agents }: { agents: AgentXrayRow[] }) {
  const t = await getTranslations("Reports.xray");

  if (agents.length === 0) {
    return (
      <div className="rounded-3xl bg-white p-8 text-center text-sm text-slate-400 shadow-card dark:bg-card dark:text-muted-foreground">
        {t("emptyState")}
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-3xl bg-white shadow-card dark:bg-card">
      <table className="w-full min-w-[960px] border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-slate-100 dark:border-border">
            <th className={`${TH} pl-6`}>{t("columnAgent")}</th>
            <th className={TH}>{t("columnLeads")}</th>
            <th className={TH} title={t("hintSpeedToLead")}>{t("columnSpeedToLead")}</th>
            <th className={TH} title={t("hintTouchCadence")}>{t("columnTouchCadence")}</th>
            <th className={TH}>{t("columnSlaBreaches")}</th>
            <th className={TH}>{t("columnAutoReassigned")}</th>
            <th className={TH}>{t("columnRottingNow")}</th>
            <th className={TH}>{t("columnCalls")}</th>
            <th className={`${TH} pr-6`}>{t("columnTalkTime")}</th>
          </tr>
        </thead>
        <tbody>
          {agents.map((agent) => (
            <tr key={agent.agentId} className="border-b border-slate-50 last:border-0 dark:border-border/50">
              <td className="px-4 py-4 pl-6">
                <div className="font-bold text-navy-800 dark:text-foreground">{agent.name}</div>
                <div className="text-[11px] uppercase tracking-wider text-slate-400">{agent.role}</div>
              </td>
              <td className={`${TD} text-navy-800 dark:text-foreground`}>{agent.leads}</td>
              <td className={`${TD} ${speedClass(agent.avgSpeedToLeadMs)}`}>
                {formatDuration(agent.avgSpeedToLeadMs)}
                {agent.leads > agent.contactedLeads ? (
                  <div className="text-[11px] font-normal text-slate-400">
                    {t("uncontacted", { count: agent.leads - agent.contactedLeads })}
                  </div>
                ) : null}
              </td>
              <td className={`${TD} text-navy-800 dark:text-foreground`}>
                {agent.touchesPerLead === null ? "—" : agent.touchesPerLead.toFixed(1)}
                {agent.touches > 0 ? <div className="text-[11px] text-slate-400">{t("touchesTotal", { count: agent.touches })}</div> : null}
              </td>
              <td className={`${TD} ${countClass(agent.slaBreaches)}`}>{agent.slaBreaches}</td>
              <td className={`${TD} ${countClass(agent.autoReassigned)}`}>{agent.autoReassigned}</td>
              <td className={`${TD} ${countClass(agent.rottingNow)}`}>{agent.rottingNow}</td>
              <td className={`${TD} text-navy-800 dark:text-foreground`}>
                {agent.calls}
                {agent.calls > 0 ? <div className="text-[11px] text-slate-400">{t("answered", { count: agent.answeredCalls })}</div> : null}
              </td>
              <td className={`${TD} pr-6 text-navy-800 dark:text-foreground`}>{formatTalkTime(agent.talkSeconds)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
