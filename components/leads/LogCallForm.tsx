"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { logCall } from "@/app/actions/calls";

/** Log one call's outcome against a lead (writes an immutable `CallLog`
 * plus a CALL activity, and stops the SLA clock). Shared by the Focus-mode
 * playbook cards and the lead page's "Santral" button. */
export function LogCallForm({ leadId, onDone }: { leadId: string; onDone: () => void }) {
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
    <form onSubmit={submit} className="@container mt-3 flex flex-col gap-2 rounded-xl bg-slate-50 p-3">
      {/* Sized by the form's own width (it sits in narrow cards), not the screen's. */}
      <div className="grid grid-cols-1 gap-2 @xs:grid-cols-3">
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
