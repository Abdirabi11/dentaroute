"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { addLeadNote, type LeadDetailDto } from "@/app/actions/leads";

interface Option {
  id: string;
  label: string;
}

interface LeadActivityTabProps {
  lead: LeadDetailDto;
  stages: Option[];
  teams: Option[];
  agents: Option[];
  services: Option[];
  /** "notes": the note composer and notes only (the Notes tab);
   * "all": the full read-only timeline (the Activities tab). */
  view?: "notes" | "all";
}

/** What "Apply to Lead" can record (lib/services/copilot.ts). */
const APPLIED_FIELDS = ["fullName", "country", "contactLang", "treatmentInterest", "services", "hasXray", "urgency"] as const;

/**
 * Resolves an `Activity.meta` id (stageId/teamId/agentId/serviceId) into a
 * human-readable name using the *active* option lists this page already
 * fetches for the inline-edit-bar/create-form dropdowns — not a full,
 * always-up-to-date history. If the referenced row was since archived or
 * merged away, this shows "Unknown …" rather than the name it had at the
 * time; a fully historically-accurate log would need to snapshot names
 * onto the `Activity` row itself at write time, which none of Task 3/7/10's
 * `Activity.meta` shapes do today.
 */
function resolveName(
  options: Option[],
  id: unknown,
  fallback: string,
  notFoundLabel: string,
): string {
  if (typeof id !== "string" || !id) return fallback;
  return options.find((option) => option.id === id)?.label ?? notFoundLabel;
}

export function LeadActivityTab({
  lead,
  stages,
  teams,
  agents,
  services,
  view = "all",
}: LeadActivityTabProps) {
  const format = useFormatter();
  const t = useTranslations("Leads.activityTab");
  const tCopilot = useTranslations("Copilot");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function describe(activity: LeadDetailDto["activities"][number]): string {
    if (activity.type === "NOTE") {
      const { origin, fields } = (activity.meta ?? {}) as Record<string, unknown>;
      if (origin !== "copilot" || !Array.isArray(fields)) return activity.body ?? "";
      const known = APPLIED_FIELDS.filter((field) => fields.includes(field)).map((field) => tCopilot(`fields.${field}`));
      return tCopilot("activity", { agent: resolveName(agents, activity.userId, t("describe.unknown"), t("describe.unknown")), fields: known.join(", ") });
    }
    if (activity.type === "DOCTOR_DECISION") {
      const meta = (activity.meta ?? {}) as Record<string, unknown>;
      const decisionLabel: Record<string, string> = {
        PLAN: t("doctorDecision.PLAN"),
        NEED_XRAY: t("doctorDecision.NEED_XRAY"),
        NOT_CANDIDATE: t("doctorDecision.NOT_CANDIDATE"),
      };
      const decision = typeof meta.decision === "string" ? (decisionLabel[meta.decision] ?? meta.decision) : t("describe.unknown");
      const details = [typeof meta.reason === "string" ? meta.reason : null, activity.body].filter(Boolean).join(" — ");
      return details ? `${t("describe.doctorDecided", { decision })}: ${details}` : t("describe.doctorDecided", { decision });
    }
    if (activity.body) return activity.body;

    const unknown = t("describe.unknown");
    const meta = (activity.meta ?? {}) as Record<string, unknown>;
    switch (activity.type) {
      case "STAGE_CHANGE": {
        const from = meta.fromStageId;
        const to = meta.toStageId;
        if (from)
          return t("describe.stageChangedFromTo", {
            from: resolveName(stages, from, unknown, unknown),
            to: resolveName(stages, to, unknown, unknown),
          });
        if (to)
          return t("describe.stageSetTo", {
            to: resolveName(stages, to, unknown, unknown),
          });
        return t("describe.stageChanged");
      }
      case "ASSIGNED":
        return t("describe.assignedTo", {
          agent: resolveName(
            agents,
            meta.toAssignedToId,
            t("describe.unassigned"),
            unknown,
          ),
        });
      case "TEAM_CHANGED":
        return t("describe.teamChangedTo", {
          team: resolveName(
            teams,
            meta.toTeamId,
            t("describe.noTeam"),
            unknown,
          ),
        });
      case "SERVICES_CHANGED": {
        const service = resolveName(
          services,
          meta.serviceId,
          t("describe.unknownService"),
          unknown,
        );
        return meta.action === "removed"
          ? t("describe.serviceRemoved", { service })
          : t("describe.serviceAdded", { service });
      }
      // Phase 2: Follow-up Tasks — `meta.title` is a snapshot of the task's
      // title at the time of this event (not a live lookup), same
      // deliberate "not a fully historically-accurate log" tradeoff this
      // function's own doc comment already accepts for stage/team/agent
      // names.
      case "TASK_CREATED":
        return t("describe.taskCreated", {
          title:
            typeof meta.title === "string"
              ? meta.title
              : t("describe.untitledTask"),
        });
      case "TASK_COMPLETED":
        return t("describe.taskCompleted", {
          title:
            typeof meta.title === "string"
              ? meta.title
              : t("describe.untitledTask"),
        });
      case "TASK_CANCELLED":
        return t("describe.taskCancelled", {
          title:
            typeof meta.title === "string"
              ? meta.title
              : t("describe.untitledTask"),
        });
      default: {
        const activityTypeLabel: Record<string, string> = {
          NOTE: t("types.note"),
          STAGE_CHANGE: t("types.stageChange"),
          ASSIGNED: t("types.assignment"),
          TEAM_CHANGED: t("types.teamChange"),
          SOURCE_CHANGED: t("types.sourceChange"),
          SLA_BREACH: t("types.slaBreach"),
          AUTO_REASSIGNED: t("types.autoReassigned"),
          SENT_TO_DOCTOR: t("types.sentToDoctor"),
          SERVICES_CHANGED: t("types.services"),
          CALL: t("types.call"),
          WHATSAPP: t("types.whatsapp"),
          EMAIL: t("types.email"),
          OFFER_SENT: t("types.offerSent"),
          CONVERTED: t("types.converted"),
          LINKED_EXISTING_PATIENT: t("types.linkedExistingPatient"),
          // Phase 2: Lead Tags — fills a gap Task 14 left behind: with no entry
          // here, TAG_ADDED/TAG_REMOVED fell through `describe()`'s own default
          // case and rendered as the raw enum string instead of a label.
          TAG_ADDED: t("types.tagAdded"),
          TAG_REMOVED: t("types.tagRemoved"),
        };
        return activityTypeLabel[activity.type] ?? activity.type;
      }
    }
  }

  const handleAddNote = (e: FormEvent) => {
    e.preventDefault();
    const body = note.trim();
    if (!body) return;
    setError(null);
    startTransition(async () => {
      const result = await addLeadNote({ id: lead.id, body });
      if ("error" in result) {
        setError(result.error);
        return;
      }
      setNote("");
    });
  };

  const activities =
    view === "notes"
      ? lead.activities.filter((activity) => activity.type === "NOTE")
      : lead.activities;

  return (
    <div className="flex flex-col gap-6">
      {view === "notes" ? (
        <form
          onSubmit={handleAddNote}
          className="flex flex-col gap-3 rounded-3xl bg-white p-5 shadow-card"
        >
          <label
            htmlFor="leadNote"
            className="text-[10px] font-bold uppercase tracking-[.14em] text-slate-400"
          >
            {t("addNote")}
          </label>
          <textarea
            id="leadNote"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            disabled={isPending}
            placeholder={t("notePlaceholder")}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25 disabled:cursor-not-allowed disabled:bg-slate-50"
          />
          {error ? (
            <p className="text-xs font-medium text-red-600">{error}</p>
          ) : null}
          <button
            type="submit"
            disabled={isPending || !note.trim()}
            className="w-fit rounded-full bg-navy-800 px-5 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isPending ? t("adding") : t("addNoteButton")}
          </button>
        </form>
      ) : null}

      {activities.length === 0 ? (
        <p className="text-sm text-slate-400">
          {view === "notes" ? t("noNotes") : t("noActivity")}
        </p>
      ) : (
        <ol className="flex flex-col gap-5 border-l-2 border-slate-100 pl-5">
          {activities.map((activity) => (
            <li key={activity.id} className="relative">
              <span
                className={`absolute -left-[27px] top-1 h-3 w-3 rounded-full ${
                  activity.type === "NOTE" ? "bg-gold-400" : "bg-slate-300"
                }`}
              />
              <p className="m-0 whitespace-pre-wrap text-sm text-navy-800">
                {describe(activity)}
              </p>
              <p className="mt-0.5 text-xs text-slate-400">
                {format.dateTime(new Date(activity.createdAt), {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
              </p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
