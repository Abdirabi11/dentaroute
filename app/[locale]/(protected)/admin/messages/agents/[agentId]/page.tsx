import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getAgentMessageMetrics } from "@/app/actions/messages";
import { ReportsDateRangePicker } from "@/components/reports/ReportsDateRangePicker";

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

function formatDuration(ms: number | null): string {
  if (ms === null) return "—";
  const minutes = ms / 60_000;
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const hours = minutes / 60;
  if (hours < 24) return `${hours.toFixed(1)} hr`;
  return `${(hours / 24).toFixed(1)} days`;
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

  const { agentId } = await params;
  const resolvedSearchParams = await searchParams;

  const [agent, metrics] = await Promise.all([
    prisma.user.findUnique({ where: { id: agentId }, select: { name: true, email: true } }),
    getAgentMessageMetrics(agentId, resolvedSearchParams),
  ]);

  return (
    <main className="mx-auto w-full max-w-[1160px] px-4 py-12 sm:px-6">
      <Link href="/admin/messages" className="text-xs font-bold uppercase tracking-[.12em] text-slate-400 transition hover:text-navy-800">
        &larr; Back to WhatsApp Audit
      </Link>

      <div className="mt-4 mb-6 flex flex-col gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">Clinic Administration</span>
        <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800">{agent?.name || agent?.email || "Agent"}</h1>
        <p className="m-0 text-sm text-slate-500">WhatsApp responsiveness</p>
      </div>

      <ReportsDateRangePicker dateFrom={metrics.dateFrom} dateTo={metrics.dateTo} />

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
        <MetricCard label="Outbound Volume" value={String(metrics.totalOutboundVolume)} hint="Messages this agent sent" />
        <MetricCard
          label="No Reply in 24h"
          value={String(metrics.conversationsNoReply24h)}
          hint="Assigned conversations awaiting a reply right now"
        />
        <MetricCard label="Median First Response" value={formatDuration(metrics.medianFirstResponseMs)} />
      </div>
    </main>
  );
}
