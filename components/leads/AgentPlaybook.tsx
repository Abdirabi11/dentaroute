"use client";

import Link from "next/link";
import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { AlarmClock, ArrowRight, Flame, MessageCircle, PhoneCall, PhoneOutgoing, Sparkles } from "lucide-react";
import { logCall } from "@/app/actions/calls";
import type { PlaybookLeadDto } from "@/app/actions/playbook";
import { formatDuration } from "@/lib/format-duration";

/* -------------------------------------------------------------------------
 * Phase 5 — Focus mode: the agent's next 10 leads to contact, as action
 * cards (rotting → overdue → new). Everything needed to act is on the card:
 * call, WhatsApp, log the call's outcome, or open the lead.
 * ---------------------------------------------------------------------- */

const REASON_STYLE = {
  rotting: { stripe: "bg-red-500", badge: "bg-red-50 text-red-700 ring-red-200", Icon: Flame },
  overdue: { stripe: "bg-amber-500", badge: "bg-amber-50 text-amber-800 ring-amber-200", Icon: AlarmClock },
  new: { stripe: "bg-blue-500", badge: "bg-blue-50 text-blue-700 ring-blue-200", Icon: Sparkles },
} as const;

function digitsOnly(phone: string): string {
  return phone.replace(/\D/g, "");
}

function LogCallForm({ leadId, onDone }: { leadId: string; onDone: () => void }) {
  const t = useTranslations("Playbook");
  const router = useRouter();
  const [status, setStatus] = useState<"ANSWERED" | "MISSED" | "VOICEMAIL">("ANSWERED");
  const [direction, setDirection] = useState<"OUTBOUND" | "INBOUND">("OUTBOUND");
  const [minutes, setMinutes] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await logCall({
        leadId,
        direction,
        status,
        durationSeconds: status === "ANSWERED" ? Math.round((Number(minutes) || 0) * 60) : 0,
        notes: notes || undefined,
      });
      if ("error" in result) {
        setError(result.error);
        return;
      }
      onDone();
      router.refresh();
    });
  };

  const FIELD = "rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100";
  return (
    <form onSubmit={submit} className="mt-3 flex flex-col gap-2 rounded-xl bg-slate-50 p-3">
      <div className="grid grid-cols-3 gap-2">
        <select value={direction} onChange={(e) => setDirection(e.target.value as typeof direction)} className={FIELD} aria-label={t("call.direction")}>
          <option value="OUTBOUND">{t("call.outbound")}</option>
          <option value="INBOUND">{t("call.inbound")}</option>
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className={FIELD} aria-label={t("call.outcome")}>
          <option value="ANSWERED">{t("call.answered")}</option>
          <option value="MISSED">{t("call.missed")}</option>
          <option value="VOICEMAIL">{t("call.voicemail")}</option>
        </select>
        <input
          type="number"
          min={0}
          step={0.5}
          inputMode="decimal"
          value={status === "ANSWERED" ? minutes : ""}
          onChange={(e) => setMinutes(e.target.value)}
          disabled={status !== "ANSWERED"}
          placeholder={t("call.minutes")}
          aria-label={t("call.minutes")}
          className={`${FIELD} disabled:bg-slate-100`}
        />
      </div>
      <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t("call.notes")} maxLength={2000} className={FIELD} />
      {error ? <p className="text-xs font-medium text-red-600">{error}</p> : null}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onDone} disabled={isPending} className="rounded-full px-3 py-1.5 text-xs font-bold uppercase tracking-[.08em] text-slate-500 hover:bg-slate-100">
          {t("call.cancel")}
        </button>
        <button type="submit" disabled={isPending} className="rounded-full bg-blue-600 px-4 py-1.5 text-xs font-bold uppercase tracking-[.08em] text-white hover:bg-blue-700 disabled:opacity-50">
          {isPending ? t("call.saving") : t("call.save")}
        </button>
      </div>
    </form>
  );
}

function PlaybookCard({ lead, now }: { lead: PlaybookLeadDto; now: number }) {
  const t = useTranslations("Playbook");
  const [logging, setLogging] = useState(false);
  const style = REASON_STYLE[lead.reason];
  const callable = Boolean(lead.phone) && !lead.phoneInvalid;

  const since = (iso: string | null) => (iso ? formatDuration(Math.max(0, now - new Date(iso).getTime())) : "—");
  const detail =
    lead.reason === "rotting"
      ? t("reason.rottingDetail", { waiting: since(lead.assignedAt) })
      : lead.reason === "overdue"
        ? lead.nextTask && lead.nextActionDueAt && lead.nextTask.dueAt === lead.nextActionDueAt
          ? t("reason.overdueTask", { overdue: since(lead.nextActionDueAt), task: lead.nextTask.title })
          : t("reason.overdueDetail", { overdue: since(lead.nextActionDueAt) })
        : t("reason.newDetail", { age: since(lead.createdAt) });

  const ACTION = "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition";
  return (
    <li className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 pl-5 shadow-sm">
      <span aria-hidden="true" className={`absolute inset-y-0 left-0 w-1 ${style.stripe}`} />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href={`/leads/${lead.id}`} className="block truncate text-[15px] font-bold text-slate-900 hover:text-blue-700 hover:underline">
            {lead.fullName || t("unnamedLead")}
          </Link>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: lead.stage.color }} />
              {lead.stage.name}
            </span>
            <span aria-hidden="true">·</span>
            <span>{lead.source}</span>
            {lead.country ? (
              <>
                <span aria-hidden="true">·</span>
                <span>{lead.country}</span>
              </>
            ) : null}
          </div>
        </div>
        <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ${style.badge}`}>
          <style.Icon size={12} aria-hidden="true" />
          {t(`reason.${lead.reason}`)}
        </span>
      </div>

      <p className="mt-2 text-sm font-medium text-slate-700">{detail}</p>
      {lead.phone ? <p className="mt-0.5 text-sm text-slate-500 tabular-nums">{lead.phone}</p> : null}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {callable ? (
          <a href={`tel:${lead.phone}`} className={`${ACTION} bg-green-700 text-white hover:bg-green-800`}>
            <PhoneCall size={13} aria-hidden="true" />
            {t("actions.call")}
          </a>
        ) : null}
        {callable ? (
          <a href={`https://wa.me/${digitsOnly(lead.phone!)}`} target="_blank" rel="noopener noreferrer" className={`${ACTION} bg-[#25D366] text-white hover:bg-[#1FB855]`}>
            <MessageCircle size={13} aria-hidden="true" />
            {t("actions.whatsapp")}
          </a>
        ) : null}
        <button type="button" onClick={() => setLogging((v) => !v)} aria-expanded={logging} className={`${ACTION} bg-slate-100 text-slate-700 hover:bg-slate-200`}>
          <PhoneOutgoing size={13} aria-hidden="true" />
          {t("actions.logCall")}
        </button>
        <Link href={`/leads/${lead.id}`} className={`${ACTION} ml-auto text-blue-700 hover:bg-blue-50`}>
          {t("actions.open")}
          <ArrowRight size={13} aria-hidden="true" />
        </Link>
      </div>

      {logging ? <LogCallForm leadId={lead.id} onDone={() => setLogging(false)} /> : null}
    </li>
  );
}

/** `now` comes from the server render so SSR and hydration agree. */
export function AgentPlaybook({ leads, now }: { leads: PlaybookLeadDto[]; now: string }) {
  const t = useTranslations("Playbook");
  const nowMs = new Date(now).getTime();
  const rotting = leads.filter((lead) => lead.reason === "rotting").length;

  return (
    <section className="mb-8 rounded-4xl bg-white p-6 shadow-card sm:p-8 dark:bg-card dark:shadow-none dark:ring-1 dark:ring-border">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="m-0 text-xs font-bold uppercase tracking-[.2em] text-navy-800 dark:text-foreground">{t("title")}</h2>
          <p className="m-0 mt-1 text-sm text-slate-500 dark:text-muted-foreground">{leads.length > 0 ? t("subtitle", { count: leads.length }) : t("emptySubtitle")}</p>
        </div>
        {rotting > 0 ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-3 py-1.5 text-xs font-bold text-red-700 ring-1 ring-red-200">
            <Flame size={13} aria-hidden="true" />
            {t("rottingCount", { count: rotting })}
          </span>
        ) : null}
      </div>

      {leads.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 px-6 py-8 text-center text-sm font-semibold text-slate-500">{t("empty")}</p>
      ) : (
        <ol className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {leads.map((lead) => (
            <PlaybookCard key={lead.id} lead={lead} now={nowMs} />
          ))}
        </ol>
      )}
    </section>
  );
}
