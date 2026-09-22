import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { getTranslations } from "next-intl/server";
import { authOptions } from "@/lib/auth";
import { listConversations } from "@/app/actions/messages";
import { getAssignableAgents } from "@/app/actions/leads";
import { ConversationFiltersBar } from "@/components/messages/ConversationFiltersBar";
import { ConversationListTable } from "@/components/messages/ConversationListTable";
import { MessagesAdminTabs } from "@/components/messages/MessagesAdminTabs";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

interface AdminMessagesPageProps {
  searchParams: Promise<SearchParams>;
}

/**
 * Task 3.4c, Step 2.1 — the WhatsApp Audit Archive's global search.
 * Defense in depth, same third, page-level check `AdminUsersPage`/
 * `ReportsPage` already establish: `proxy.ts`'s `/admin` prefix keeps
 * non-admins off this route, and `listConversations` (app/actions/
 * messages.ts) independently throws unless the *current* session is
 * ADMIN. Metadata only — `contactPhone`/agent/`lastMessageAt`/
 * `messageCount`, never a message's own content (that's the transcript
 * page's own job, and its own audit trail).
 */
export default async function AdminMessagesPage({ searchParams }: AdminMessagesPageProps) {
  const session = await getServerSession(authOptions);
  if (session?.user?.role !== "ADMIN") {
    redirect("/dashboard");
  }

  const t = await getTranslations("MessagesAdmin");
  const resolvedSearchParams = await searchParams;
  const [{ rows, total }, agents] = await Promise.all([listConversations(resolvedSearchParams), getAssignableAgents()]);

  const page = Number(resolvedSearchParams.page) || 1;
  const perPage = Number(resolvedSearchParams.perPage) || 20;

  return (
    <main className="mx-auto w-full max-w-[1240px] px-4 py-12 sm:px-6">
      <div className="mb-8 flex flex-col gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">{t("kicker")}</span>
        <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800">{t("title")}</h1>
        <p className="m-0 max-w-[60ch] text-sm text-slate-500 [text-wrap:pretty]">{t("description")}</p>
      </div>

      <MessagesAdminTabs />

      {agents.length > 0 ? (
        <div className="mb-6 flex flex-wrap items-center gap-2 rounded-3xl bg-white p-5 shadow-card">
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-slate-400">{t("agentMetricsLabel")}</span>
          {agents.map((agent) => (
            <Link
              key={agent.id}
              href={`/admin/messages/agents/${agent.id}`}
              className="rounded-full border border-navy-800/20 px-4 py-1.5 text-[11px] font-bold uppercase tracking-[.1em] text-navy-800 transition hover:bg-navy-50"
            >
              {agent.name}
            </Link>
          ))}
        </div>
      ) : null}

      <ConversationFiltersBar agents={agents} />
      <ConversationListTable rows={rows} total={total} page={page} perPage={perPage} />
    </main>
  );
}
