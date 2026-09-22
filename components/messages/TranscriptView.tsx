"use client";

import { useFormatter, useTranslations } from "next-intl";
import type { ConversationTranscriptDto } from "@/app/actions/messages";

/**
 * Task 3.4c, Step 2.2/3.1 — the reusable chat-bubble transcript UI. Shared
 * between `/admin/messages/conversations/[id]` (the full admin transcript
 * page) and the Patient detail page's own "Messages" tab — same component,
 * same data shape (`ConversationTranscriptDto`), so a transcript looks
 * identical no matter which surface opened it.
 *
 * INBOUND (the contact) aligns left in a neutral bubble; OUTBOUND (a
 * clinic agent) aligns right in the clinic's own navy — the same
 * left/right convention every WhatsApp-style chat UI uses, so this reads
 * correctly without a legend.
 */
export function TranscriptView({ transcript }: { transcript: ConversationTranscriptDto }) {
  const format = useFormatter();
  const t = useTranslations("MessagesAdmin.transcript");

  if (transcript.messages.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
        <span className="text-sm font-semibold text-slate-500">{t("noMessages")}</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 rounded-3xl bg-white p-6 shadow-card">
      {transcript.messages.map((message) => {
        const isOutbound = message.direction === "OUTBOUND";
        return (
          <div key={message.id} className={`flex flex-col ${isOutbound ? "items-end" : "items-start"}`}>
            <div
              className={`max-w-[75%] rounded-2xl px-4 py-2.5 text-sm ${
                isOutbound ? "rounded-br-sm bg-navy-800 text-white" : "rounded-bl-sm bg-slate-100 text-navy-800"
              }`}
            >
              {message.body ? (
                <p className="m-0 whitespace-pre-wrap [text-wrap:pretty]">{message.body}</p>
              ) : (
                <p className={`m-0 italic ${isOutbound ? "text-white/70" : "text-slate-400"}`}>{t("noText")}</p>
              )}
              {message.mediaKey ? (
                <p className={`m-0 mt-1.5 text-xs font-semibold ${isOutbound ? "text-white/70" : "text-slate-400"}`}>
                  {t("attachment")}
                  {message.mediaMime ? ` (${message.mediaMime})` : ""}
                </p>
              ) : null}
            </div>
            <span className="mt-1 px-1 text-[11px] font-semibold text-slate-400 tabular-nums">
              {isOutbound && message.authorAgent ? `${message.authorAgent.name || message.authorAgent.email} · ` : ""}
              {format.dateTime(new Date(message.sentAt), { dateStyle: "medium", timeStyle: "short" })}
            </span>
          </div>
        );
      })}
    </div>
  );
}
