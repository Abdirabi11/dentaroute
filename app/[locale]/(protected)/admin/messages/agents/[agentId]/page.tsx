import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { getTranslations } from "next-intl/server";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getAgentMessageMetrics } from "@/app/actions/messages";
import { ReportsDateRangePicker } from "@/components/reports/ReportsDateRangePicker";
import { formatDuration } from "@/lib/format-duration";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

interface AgentMetricsPageProps {
  params: Promise<{ agentId: string }>;
  searchParams: Promise<SearchParams>;
}

function MetricCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-3xl bg-white p-6 shadow-card">
      <span className="text-[10px] font-bold uppercase tracking-[.18em] text-slate-400">{label}</span>
      <span className="text-3xl font-black tracking-[-.02em] text-navy-800">{value}</span>
      {hint ? <span className="text-xs text-slate-400">{hint}</span> : null}
    </div>
  );
}

/**
 * Task 3.4c, Step 2.3 — one agent's WhatsApp responsiveness. Same
 * ADMIN-only defense-in-depth pattern every other page under `/admin`
 * already uses. `agentId` isn't re-validated against `clinicId` here
 * before rendering the header — `getAgentMessageMetrics` itself is
 * clinic-scoped (it can only ever count *this* clinic's messages/
 * conversations for that id), so a cross-clinic id just renders a page of
 * all-zero metrics for a name this admin can't otherwise see, not a data
 * leak.
 */
export default async function AgentMessageMetricsPage({ params, searchParams }: AgentMetricsPageProps) {
  const session = await getServerSession(authOptions);
  if (session?.user?.role !== "ADMIN") {
    redirect("/dashboard");
  }

  const t = await getTranslations("MessagesAdmin.agentMetrics");
  const { agentId } = await params;
  const resolvedSearchParams = await searchParams;

  const [agent, metrics] = await Promise.all([
    prisma.user.findUnique({ where: { id: agentId }, select: { name: true, email: true } }),
    getAgentMessageMetrics(agentId, resolvedSearchParams),
  ]);

  return (
    <main className="mx-auto w-full max-w-[1160px] px-4 py-12 sm:px-6">
      <Link href="/admin/messages" className="text-xs font-bold uppercase tracking-[.12em] text-slate-400 transition hover:text-navy-800">
        {t("backToAudit")}
      </Link>

      <div className="mt-4 mb-6 flex flex-col gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">{t("kicker")}</span>
        <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800">{agent?.name || agent?.email || t("defaultAgentName")}</h1>
        <p className="m-0 text-sm text-slate-500">{t("subtitle")}</p>
      </div>

      <ReportsDateRangePicker dateFrom={metrics.dateFrom} dateTo={metrics.dateTo} />

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
        <MetricCard label={t("outboundVolume")} value={String(metrics.totalOutboundVolume)} hint={t("outboundVolumeHint")} />
        <MetricCard label={t("noReply24h")} value={String(metrics.conversationsNoReply24h)} hint={t("noReply24hHint")} />
        <MetricCard label={t("medianFirstResponse")} value={formatDuration(metrics.medianFirstResponseMs)} />
      </div>
    </main>
  );
}
