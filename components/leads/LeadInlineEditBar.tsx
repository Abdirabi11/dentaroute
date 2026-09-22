"use client";

import { useState, useTransition, type ChangeEvent } from "react";
import { useTranslations } from "next-intl";
import { assignLead, updateLeadStage, updateLeadTeam, type LeadDetailDto } from "@/app/actions/leads";

const FIELD_LABEL = "text-[10px] font-bold uppercase tracking-[.12em] text-slate-400";
const FIELD_INPUT =
  "mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25 disabled:cursor-not-allowed disabled:opacity-60";

interface Option {
  id: string;
  label: string;
}

interface LeadInlineEditBarProps {
  lead: LeadDetailDto;
  stages: Option[];
  teams: Option[];
  agents: Option[];
}

/** If the lead's current stage/team isn't in the *active* options list (it
 * was archived or merged away since this lead was put there), inject it
 * anyway so the `<select>` shows the real current value instead of
 * silently falling back to whatever option happens to be first — a
 * `<select>` with no matching `<option>` for its own value is exactly the
 * kind of "looks like something changed, but nothing actually did yet"
 * trap this inline-edit bar must not fall into. */
function withCurrentValueEnsured(
  options: Option[],
  currentId: string | null | undefined,
  currentLabel: string | undefined,
  archivedLabel: (label: string) => string,
  unknownLabel: string,
): Option[] {
  if (!currentId || options.some((option) => option.id === currentId)) return options;
  return [{ id: currentId, label: archivedLabel(currentLabel ?? unknownLabel) }, ...options];
}

export function LeadInlineEditBar({ lead, stages, teams, agents }: LeadInlineEditBarProps) {
  const t = useTranslations("Leads.inlineEdit");
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [savedField, setSavedField] = useState<string | null>(null);

  const archivedLabel = (label: string) => t("archived", { label });
  const stageOptions = withCurrentValueEnsured(stages, lead.stage.id, lead.stage.name, archivedLabel, t("unknown"));
  const teamOptions = withCurrentValueEnsured(teams, lead.team?.id, lead.team?.name, archivedLabel, t("unknown"));

  const flashSaved = (field: string) => {
    setSavedField(field);
    window.setTimeout(() => setSavedField((current) => (current === field ? null : current)), 1800);
  };

  const handleStageChange = (e: ChangeEvent<HTMLSelectElement>) => {
    setError(null);
    const stageId = e.target.value;
    startTransition(async () => {
      const result = await updateLeadStage({ id: lead.id, stageId });
      if ("error" in result) {
        setError(result.error);
        return;
      }
      flashSaved("stage");
    });
  };

  const handleAgentChange = (e: ChangeEvent<HTMLSelectElement>) => {
    setError(null);
    const assignedToId = e.target.value;
    startTransition(async () => {
      const result = await assignLead({ id: lead.id, assignedToId });
      if ("error" in result) {
        setError(result.error);
        return;
      }
      flashSaved("agent");
    });
  };

  const handleTeamChange = (e: ChangeEvent<HTMLSelectElement>) => {
    setError(null);
    const teamId = e.target.value;
    startTransition(async () => {
      const result = await updateLeadTeam({ id: lead.id, teamId });
      if ("error" in result) {
        setError(result.error);
        return;
      }
      flashSaved("team");
    });
  };

  return (
    <div className="mb-6 flex flex-wrap items-end gap-5 rounded-3xl bg-white p-4 shadow-card">
      <div className="flex flex-col">
        <label htmlFor="inlineStage" className={FIELD_LABEL}>
          {t("stage")}
        </label>
        <div className="flex items-center gap-2">
          <select id="inlineStage" defaultValue={lead.stage.id} onChange={handleStageChange} disabled={isPending} className={FIELD_INPUT}>
            {stageOptions.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
          {savedField === "stage" ? <span className="text-xs font-semibold text-emerald-600">{t("saved")}</span> : null}
        </div>
      </div>

      <div className="flex flex-col">
        <label htmlFor="inlineAgent" className={FIELD_LABEL}>
          {t("assignedAgent")}
        </label>
        <div className="flex items-center gap-2">
          <select
            id="inlineAgent"
            defaultValue={lead.assignedTo?.id ?? ""}
            onChange={handleAgentChange}
            disabled={isPending}
            className={FIELD_INPUT}
          >
            <option value="">{t("unassigned")}</option>
            {agents.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
          {savedField === "agent" ? <span className="text-xs font-semibold text-emerald-600">{t("saved")}</span> : null}
        </div>
      </div>

      <div className="flex flex-col">
        <label htmlFor="inlineTeam" className={FIELD_LABEL}>
          {t("team")}
        </label>
        <div className="flex items-center gap-2">
          <select id="inlineTeam" defaultValue={lead.team?.id ?? ""} onChange={handleTeamChange} disabled={isPending} className={FIELD_INPUT}>
            <option value="">{t("noTeam")}</option>
            {teamOptions.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
          {savedField === "team" ? <span className="text-xs font-semibold text-emerald-600">{t("saved")}</span> : null}
        </div>
      </div>

      {error ? <span className="text-xs font-medium text-red-600">{error}</span> : null}
    </div>
  );
}
