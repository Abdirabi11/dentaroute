"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useFormatter } from "next-intl";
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
}

const ACTIVITY_TYPE_LABEL: Record<string, string> = {
  NOTE: "Note",
  STAGE_CHANGE: "Stage change",
  ASSIGNED: "Assignment",
  TEAM_CHANGED: "Team change",
  SERVICES_CHANGED: "Services",
  CALL: "Call",
  WHATSAPP: "WhatsApp",
  EMAIL: "Email",
  OFFER_SENT: "Offer sent",
  CONVERTED: "Converted",
  LINKED_EXISTING_PATIENT: "Linked to existing patient",
  // Phase 2: Lead Tags — fills a gap Task 14 left behind: with no entry
  // here, TAG_ADDED/TAG_REMOVED fell through `describe()`'s own default
  // case and rendered as the raw enum string instead of a label.
  TAG_ADDED: "Tag added",
  TAG_REMOVED: "Tag removed",
};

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
function resolveName(options: Option[], id: unknown, fallback: string): string {
  if (typeof id !== "string" || !id) return fallback;
  return options.find((option) => option.id === id)?.label ?? "Unknown";
}

export function LeadActivityTab({ lead, stages, teams, agents, services }: LeadActivityTabProps) {
  const format = useFormatter();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function describe(activity: LeadDetailDto["activities"][number]): string {
    if (activity.type === "NOTE") return activity.body ?? "";
    if (activity.body) return activity.body;

    const meta = (activity.meta ?? {}) as Record<string, unknown>;
    switch (activity.type) {
      case "STAGE_CHANGE": {
        const from = meta.fromStageId;
        const to = meta.toStageId;
        if (from) return `Stage changed from ${resolveName(stages, from, "Unknown")} to ${resolveName(stages, to, "Unknown")}`;
        if (to) return `Stage set to ${resolveName(stages, to, "Unknown")}`;
        return "Stage changed";
      }
      case "ASSIGNED":
        return `Assigned to ${resolveName(agents, meta.toAssignedToId, "Unassigned")}`;
      case "TEAM_CHANGED":
        return `Team changed to ${resolveName(teams, meta.toTeamId, "No team")}`;
      case "SERVICES_CHANGED": {
        const action = meta.action === "removed" ? "removed" : "added";
        return `Service ${action}: ${resolveName(services, meta.serviceId, "Unknown service")}`;
      }
      // Phase 2: Follow-up Tasks — `meta.title` is a snapshot of the task's
      // title at the time of this event (not a live lookup), same
      // deliberate "not a fully historically-accurate log" tradeoff this
      // function's own doc comment already accepts for stage/team/agent
      // names.
      case "TASK_CREATED":
        return `Task created: ${typeof meta.title === "string" ? meta.title : "Untitled task"}`;
      case "TASK_COMPLETED":
        return `Task completed: ${typeof meta.title === "string" ? meta.title : "Untitled task"}`;
      case "TASK_CANCELLED":
        return `Task cancelled: ${typeof meta.title === "string" ? meta.title : "Untitled task"}`;
      default:
        return ACTIVITY_TYPE_LABEL[activity.type] ?? activity.type;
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

  return (
    <div className="flex flex-col gap-6">
      <form onSubmit={handleAddNote} className="flex flex-col gap-3 rounded-3xl bg-white p-5 shadow-card">
        <label htmlFor="leadNote" className="text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">
          Add a note
        </label>
        <textarea
          id="leadNote"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={3}
          disabled={isPending}
          placeholder="Type a note about this lead…"
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25 disabled:cursor-not-allowed disabled:bg-slate-50"
        />
        {error ? <p className="text-xs font-medium text-red-600">{error}</p> : null}
        <button
          type="submit"
          disabled={isPending || !note.trim()}
          className="w-fit rounded-full bg-navy-800 px-5 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isPending ? "Adding…" : "Add Note"}
        </button>
      </form>

      {lead.activities.length === 0 ? (
        <p className="text-sm text-slate-400">No activity yet.</p>
      ) : (
        <ol className="flex flex-col gap-5 border-l-2 border-slate-100 pl-5">
          {lead.activities.map((activity) => (
            <li key={activity.id} className="relative">
              <span
                className={`absolute -left-[27px] top-1 h-3 w-3 rounded-full ${
                  activity.type === "NOTE" ? "bg-gold-400" : "bg-slate-300"
                }`}
              />
              <p className="m-0 whitespace-pre-wrap text-sm text-navy-800">{describe(activity)}</p>
              <p className="mt-0.5 text-xs text-slate-400">
                {format.dateTime(new Date(activity.createdAt), { dateStyle: "medium", timeStyle: "short" })}
              </p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
