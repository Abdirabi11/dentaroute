"use client";

import { useEffect, useState, useTransition, type ChangeEvent, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { sendOutboundMessage } from "@/app/actions/messages";
import { listTemplatePickerOptions, type TemplatePickerOption } from "@/app/actions/templates";
import { generatePortalLink } from "@/app/actions/portal";

interface ChatInputProps {
  conversationId: string;
  /** Task 4.4 — when this conversation is linked to a `Patient`, renders
   * an "Insert Portal Link" button that drops a fresh, expiring
   * `/portal/[token]` link into the textarea. Omitted (no button rendered)
   * for a conversation with no linked patient — a conversation matched
   * only to a `Lead` has no `Patient` row yet for a portal token to grant
   * access to. */
  patientId?: string;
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
export function ChatInput({ conversationId, patientId, onSent }: ChatInputProps) {
  const t = useTranslations("MessagesAdmin.chatInput");
  const router = useRouter();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [templates, setTemplates] = useState<TemplatePickerOption[]>([]);
  // Its own pending state, separate from `isPending` (the send transition)
  // — sharing one would make the Send button read "Sending…" while a
  // portal link is still only being generated, and disable the textarea
  // for an action that has nothing to do with submitting it.
  const [isGeneratingLink, startGeneratingLink] = useTransition();
  const [linkError, setLinkError] = useState<string | null>(null);
  const [linkNotice, setLinkNotice] = useState<string | null>(null);

  // Task 4.2, Step 4 — fetched once per mounted ChatInput, same
  // self-contained client fetch `PatientMessagesTab.tsx` already uses for
  // its own transcript loads, rather than threading a `templates` prop
  // through both of this component's call sites (the admin transcript
  // page's Server Component, and PatientMessagesTab's client state).
  useEffect(() => {
    let cancelled = false;
    void listTemplatePickerOptions().then((result) => {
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

  const handleInsertPortalLink = () => {
    if (!patientId) return;

    setLinkError(null);
    setLinkNotice(null);
    startGeneratingLink(async () => {
      const result = await generatePortalLink({ patientId });
      if ("error" in result) {
        setLinkError(result.error);
        return;
      }
      setText((prev) => (prev.trim() ? `${prev}\n\n${result.data.url}` : result.data.url));
      if (!result.data.planReview) setLinkNotice(t("portalLinkQuestionnaireOnly"));
    });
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
      {linkError ? <p className="text-xs font-medium text-red-600">{linkError}</p> : null}
      {linkNotice ? <p className="text-xs font-medium text-amber-700">{linkNotice}</p> : null}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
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
          ) : null}
          {patientId ? (
            <button
              type="button"
              onClick={handleInsertPortalLink}
              disabled={isGeneratingLink}
              title={t("insertPortalLink")}
              className="inline-flex items-center gap-1.5 rounded-full border border-navy-800/20 bg-white px-3 py-1.5 text-[11px] font-bold uppercase tracking-[.1em] text-navy-800 shadow-sm transition hover:bg-navy-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <LinkIcon />
              {isGeneratingLink ? t("generatingLink") : t("insertPortalLink")}
            </button>
          ) : null}
        </div>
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

/** Hand-rolled inline SVG, matching components/definitions/DefinitionTable.tsx's
 * own icon convention (24x24 viewBox, currentColor stroke) — not a shared
 * icon library or emoji glyph. */
function LinkIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}
