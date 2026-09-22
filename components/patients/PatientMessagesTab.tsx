"use client";

import { useState, useTransition } from "react";
import { useSession } from "next-auth/react";
import { useFormatter, useTranslations } from "next-intl";
import { getConversationTranscript, type ConversationListRowDto, type ConversationTranscriptDto } from "@/app/actions/messages";
import { TranscriptView } from "@/components/messages/TranscriptView";
import { ChatInput } from "@/components/messages/ChatInput";

/**
 * Task 3.4c, Step 3 — the Patient detail page's "Messages" tab.
 * `conversations` (metadata only) is preloaded server-side alongside this
 * patient's other tabs, same as `PatientEnquiriesTab`/`PatientPlansTab` —
 * listing that a WhatsApp thread exists carries no message content, so
 * there's nothing to audit there. Opening a transcript is a genuinely
 * separate, on-demand fetch: `getConversationTranscript` is `requireAdminUser`-
 * gated and fires the mandatory `TRANSCRIPT_VIEWED` audit entry on every
 * call, so it must only ever run when someone actually clicks "View
 * Transcript" — never preloaded, and never re-fetched just from switching
 * back to this tab (the fetched transcript is kept in state, not
 * re-requested on every render).
 */
export function PatientMessagesTab({ conversations }: { conversations: ConversationListRowDto[] }) {
  const { data: session } = useSession();
  const isAdmin = session?.user?.role === "ADMIN";
  const format = useFormatter();
  const t = useTranslations("Patients");

  const [openConversationId, setOpenConversationId] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<ConversationTranscriptDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const fetchTranscript = (conversationId: string) => {
    startTransition(async () => {
      const result = await getConversationTranscript(conversationId);
      if (!result) {
        setError(t("messagesTab.transcriptError"));
        return;
      }
      setTranscript(result);
    });
  };

  const handleViewTranscript = (conversationId: string) => {
    setOpenConversationId(conversationId);
    setTranscript(null);
    setError(null);
    fetchTranscript(conversationId);
  };

  if (conversations.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
        <span className="text-sm font-semibold text-slate-500">{t("messagesTab.emptyState")}</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col gap-2">
        {conversations.map((conversation) => (
          <li
            key={conversation.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-white px-6 py-4 shadow-card"
          >
            <div className="flex flex-col">
              <span className="text-sm font-bold text-navy-800 tabular-nums">{conversation.contactPhone}</span>
              <span className="text-xs text-slate-400">
                {t("messagesTab.countLabel", { count: conversation.messageCount })}
                {conversation.lastMessageAt
                  ? ` · ${t("messagesTab.lastMessagePrefix", { date: format.dateTime(new Date(conversation.lastMessageAt), { dateStyle: "medium", timeStyle: "short" }) })}`
                  : ""}
              </span>
            </div>
            <span className="text-xs font-semibold text-slate-500">
              {conversation.agent ? conversation.agent.name || conversation.agent.email : t("messagesTab.unassigned")}
            </span>
            {isAdmin ? (
              <button
                type="button"
                onClick={() => handleViewTranscript(conversation.id)}
                className="rounded-full border border-navy-800/20 px-4 py-1.5 text-[11px] font-bold uppercase tracking-[.1em] text-navy-800 transition hover:bg-navy-50"
              >
                {t("messagesTab.viewTranscriptButton")}
              </button>
            ) : (
              <span className="text-[11px] font-bold uppercase tracking-[.1em] text-slate-300">{t("messagesTab.adminOnly")}</span>
            )}
          </li>
        ))}
      </ul>

      {openConversationId ? (
        <div>
          {isPending ? <p className="text-sm font-semibold text-slate-400">{t("messagesTab.loadingTranscript")}</p> : null}
          {error ? <p className="text-sm font-semibold text-red-600">{error}</p> : null}
          {transcript ? (
            <>
              <TranscriptView transcript={transcript} />
              {/* Phase 4.1, Step 5 — only an admin or the conversation's own
                  assigned agent may reply from here. `getConversationTranscript`
                  is already `requireAdminUser`-gated (this tab's own doc
                  comment above), so only an admin can reach a loaded
                  `transcript` today; the assigned-agent branch is forward-
                  compatible for whenever that read gate widens. */}
              {isAdmin || transcript.agent?.id === session?.user?.id ? (
                <ChatInput conversationId={transcript.id} patientId={transcript.patient?.id} onSent={() => fetchTranscript(transcript.id)} />
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
