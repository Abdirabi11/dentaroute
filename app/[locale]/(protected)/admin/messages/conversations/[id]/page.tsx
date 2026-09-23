import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { getServerSession } from "next-auth";
import { getTranslations } from "next-intl/server";
import { authOptions } from "@/lib/auth";
import { getConversationTranscript } from "@/app/actions/messages";
import { TranscriptView } from "@/components/messages/TranscriptView";
import { ChatInput } from "@/components/messages/ChatInput";

export const dynamic = "force-dynamic";

interface ConversationTranscriptPageProps {
  params: Promise<{ id: string }>;
}

/**
 * Task 3.4c, Step 2.2 — the transcript view. `getConversationTranscript`
 * (app/actions/messages.ts) is what actually fires the mandatory
 * `TRANSCRIPT_VIEWED` audit write — calling it here (rather than some
 * lighter read) is what makes opening this page itself the auditable
 * event, not an incidental side effect of some other action.
 */
export default async function ConversationTranscriptPage({ params }: ConversationTranscriptPageProps) {
  const session = await getServerSession(authOptions);
  if (session?.user?.role !== "ADMIN") {
    redirect("/dashboard");
  }

  const { id } = await params;
  const t = await getTranslations("MessagesAdmin.transcript");
  const transcript = await getConversationTranscript(id);
  if (!transcript) notFound();

  const contactName = transcript.patient
    ? `${transcript.patient.firstName} ${transcript.patient.lastName}`.trim()
    : transcript.lead?.fullName || null;

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
      <Link href="/admin/messages" className="text-xs font-bold uppercase tracking-[.12em] text-slate-400 transition hover:text-navy-800">
        {t("backToAudit")}
      </Link>

      <div className="mt-4 mb-6 flex flex-col gap-1">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">{t("kicker")}</span>
        <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800 tabular-nums">{transcript.contactPhone}</h1>
        <p className="m-0 text-sm font-semibold text-slate-500">
          {contactName ? `${contactName} · ` : ""}
          {t("assignedTo", { agent: transcript.agent ? transcript.agent.name || transcript.agent.email || t("noOne") : t("noOne") })}
        </p>
        {transcript.patient ? (
          <Link href={`/patients/${transcript.patient.id}`} className="text-xs font-bold text-navy-800 hover:underline">
            {t("viewPatientRecord")}
          </Link>
        ) : transcript.lead ? (
          <Link href={`/leads/${transcript.lead.id}`} className="text-xs font-bold text-navy-800 hover:underline">
            {t("viewLeadRecord")}
          </Link>
        ) : null}
      </div>

      <TranscriptView transcript={transcript} />
      <ChatInput conversationId={transcript.id} patientId={transcript.patient?.id} />
    </main>
  );
}
