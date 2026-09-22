"use client";

import { useEffect, useState, useTransition, type ChangeEvent, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { sendOutboundMessage } from "@/app/actions/messages";
import { listTemplates, type MessageTemplateDto } from "@/app/actions/templates";

interface ChatInputProps {
  conversationId: string;
  /** Called after a successful send, in addition to `router.refresh()`.
   * The admin transcript page (a Server Component) needs nothing else —
   * `router.refresh()` alone re-fetches it. The Patient detail page's
   * "Messages" tab (components/patients/PatientMessagesTab.tsx) holds its
   * open transcript in client state fetched via a Server Action, which
   * `router.refresh()` never touches, so that call site passes its own
   * re-fetch here instead. */
  onSent?: () => void;
}

/** Phase 4.1, Step 4 — the reply box under a transcript. Same
 * useTransition-wrapped Server Action + inline error convention every
 * other form in this app already uses (e.g. components/leads/
 * LeadActivityTab.tsx's own note add form). */
export function ChatInput({ conversationId, onSent }: ChatInputProps) {
  const t = useTranslations("MessagesAdmin.chatInput");
  const router = useRouter();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [templates, setTemplates] = useState<MessageTemplateDto[]>([]);

  // Task 4.2, Step 4 — fetched once per mounted ChatInput, same
  // self-contained client fetch `PatientMessagesTab.tsx` already uses for
  // its own transcript loads, rather than threading a `templates` prop
  // through both of this component's call sites (the admin transcript
  // page's Server Component, and PatientMessagesTab's client state).
  useEffect(() => {
    let cancelled = false;
    void listTemplates().then((result) => {
      if (!cancelled) setTemplates(result);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleUseTemplate = (e: ChangeEvent<HTMLSelectElement>) => {
    const template = templates.find((candidate) => candidate.id === e.target.value);
    e.target.value = "";
    if (!template) return;
    setText(template.body);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const body = text.trim();
    if (!body) return;

    setError(null);
    startTransition(async () => {
      const result = await sendOutboundMessage({ conversationId, text: body });
      if ("error" in result) {
        setError(result.error);
        return;
      }
      setText("");
      router.refresh();
      onSent?.();
    });
  };

  return (
    <form onSubmit={handleSubmit} className="mt-3 flex flex-col gap-2 rounded-3xl bg-white p-4 shadow-card">
      <label htmlFor={`chatInput-${conversationId}`} className="sr-only">
        {t("placeholder")}
      </label>
      <textarea
        id={`chatInput-${conversationId}`}
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={2}
        disabled={isPending}
        placeholder={t("placeholder")}
        className="w-full resize-none rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25 disabled:cursor-not-allowed disabled:bg-slate-50"
      />
      {error ? <p className="text-xs font-medium text-red-600">{error}</p> : null}
      <div className="flex items-center justify-between gap-2">
        {templates.length > 0 ? (
          <div className="relative">
            <label htmlFor={`chatInput-template-${conversationId}`} className="sr-only">
              {t("useTemplate")}
            </label>
            <select
              id={`chatInput-template-${conversationId}`}
              value=""
              onChange={handleUseTemplate}
              disabled={isPending}
              title={t("useTemplate")}
              className="rounded-full border border-navy-800/20 bg-white px-3 py-1.5 text-[11px] font-bold uppercase tracking-[.1em] text-navy-800 shadow-sm transition hover:bg-navy-50 focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <option value="" disabled>
                {t("useTemplate")}
              </option>
              {templates.map((template) => (
                <option key={template.id} value={template.id}>
                  {template.name} ({template.locale.toUpperCase()})
                </option>
              ))}
            </select>
          </div>
        ) : (
          <span />
        )}
        <button
          type="submit"
          disabled={isPending || !text.trim()}
          className="w-fit rounded-full bg-navy-800 px-5 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isPending ? t("sending") : t("send")}
        </button>
      </div>
    </form>
  );
}
