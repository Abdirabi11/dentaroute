"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Sparkles } from "lucide-react";
import { runCopilotAction } from "@/app/actions/copilot";
import { findContactDetails } from "@/lib/ai/scrub-pii";
import { matchCountryName } from "@/lib/country-match";
import { CharacterCount, Notice, outcomeKey } from "./LeadCopilotTab";

export interface LeadPrefill {
  fullName: string | null;
  phone: string | null;
  email: string | null;
  country: string | null;
  serviceIds: string[];
}

/**
 * "Paste a message" shortcut on the New Lead form. The phone number and email
 * are read here in the browser, because they are removed before the message
 * reaches the model. They are filled in even when the copilot can't answer.
 */
export function LeadPasteBox({ maxChars, onPrefill }: { maxChars: number; onPrefill: (prefill: LeadPrefill) => void }) {
  const t = useTranslations("Copilot");
  const [text, setText] = useState("");
  const [message, setMessage] = useState<{ tone: "warning" | "info"; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  const fill = () => {
    setMessage(null);
    const contact = findContactDetails(text);
    startTransition(async () => {
      const result = await runCopilotAction({ text, extractOnly: true });
      // A simulated answer isn't about this message, so nothing is taken from it.
      const run = "data" in result && !result.data.simulated ? result.data : null;
      const extraction = run?.extraction ?? null;
      onPrefill({
        ...contact,
        fullName: extraction?.patient.name ?? null,
        country: matchCountryName(extraction?.patient.country),
        serviceIds: extraction?.requestedTreatments.flatMap((treatment) => treatment.matchedServiceId ?? []) ?? [],
      });

      const outcome = run ? outcomeKey(run) : null;
      if ("error" in result) setMessage({ tone: "warning", text: result.error });
      else if (!run) setMessage({ tone: "warning", text: t("paste.demoLimit") });
      else if (outcome) setMessage({ tone: "warning", text: t(`outcomes.${outcome}`) });
      else setMessage({ tone: "info", text: t("paste.done") });
    });
  };

  return (
    <details className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
      <summary className="cursor-pointer text-sm font-semibold text-navy-800">{t("paste.title")}</summary>
      <label htmlFor="leadPaste" className="mt-3 block text-xs text-slate-600">
        {t("paste.hint")}
      </label>
      <textarea
        id="leadPaste"
        dir="auto"
        rows={4}
        value={text}
        onChange={(e) => setText(e.target.value)}
        disabled={isPending}
        placeholder={t("input.placeholder")}
        className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-start text-sm text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25 disabled:cursor-not-allowed"
      />
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={fill}
          disabled={isPending || !text.trim() || text.length > maxChars}
          className="inline-flex items-center gap-2 rounded-full border border-navy-800 px-4 py-2 text-xs font-bold text-navy-800 transition hover:bg-navy-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Sparkles size={13} aria-hidden="true" />
          {isPending ? t("paste.filling") : t("paste.fill")}
        </button>
        <CharacterCount length={text.length} max={maxChars} />
      </div>
      <div aria-live="polite" className={message ? "mt-3" : undefined}>
        {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      </div>
    </details>
  );
}
