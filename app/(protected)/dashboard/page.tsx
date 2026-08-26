import Link from "next/link";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getClinicAnalytics } from "@/app/actions/analytics";
import { StatusBarChart } from "@/components/dashboard/StatusBarChart";
import { PipelineTrendChart } from "@/components/dashboard/PipelineTrendChart";
import { AgentPerformanceChart } from "@/components/dashboard/AgentPerformanceChart";
import { formatMinor } from "@/lib/pricing";

// KPIs must always reflect the latest saved plans — never statically
// prerendered.
export const dynamic = "force-dynamic";

// `ClinicAnalytics` sums `totalMinor` across every plan regardless of its
// own `currency` (see the JSDoc on `getClinicAnalytics`) — GBP here matches
// that same single-currency assumption for display.
const DISPLAY_CURRENCY = "GBP" as const;

const KPI_CARD =
  "flex flex-col gap-2 rounded-4xl bg-white p-6 shadow-card";
const KPI_LABEL = "text-[11px] font-bold uppercase tracking-[.18em] text-slate-400";
const KPI_VALUE = "text-3xl font-extrabold tracking-[-.02em] text-navy-800";

export default async function DashboardPage() {
  const session = await getServerSession(authOptions);
  const isAdmin = session?.user?.role === "ADMIN";

  const analytics = await getClinicAnalytics();
  const acceptedRate = analytics.totalPlans > 0 ? Math.round((analytics.acceptedCount / analytics.totalPlans) * 100) : 0;

  return (
    <main className="mx-auto w-full max-w-[1160px] px-4 py-12 sm:px-6">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">
            {analytics.clinicName ?? "Clinic"} Overview
          </span>
          <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800">Dashboard</h1>
          <p className="m-0 max-w-[60ch] text-sm text-slate-500 [text-wrap:pretty]">
            {isAdmin
              ? "A live snapshot of every treatment plan your clinic has built."
              : "A live snapshot of the treatment plans you've built."}
          </p>
        </div>
        <Link
          href="/create"
          className="rounded-full bg-navy-800 px-6 py-3 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300"
        >
          + Create Offer
        </Link>
      </div>

      {analytics.totalPlans === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-4xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
          <span className="text-sm font-semibold text-slate-500">No treatment plans yet</span>
          <span className="text-xs text-slate-400">
            Build one on the{" "}
            <Link href="/create" className="font-semibold text-navy-800 underline">
              Create Offer
            </Link>{" "}
            page and save it to see it here.
          </span>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            <div className={KPI_CARD}>
              <span className={KPI_LABEL}>Total Offers</span>
              <span className={KPI_VALUE}>{analytics.totalPlans}</span>
            </div>
            <div className={KPI_CARD}>
              <span className={KPI_LABEL}>Total Pipeline Value</span>
              <span className={KPI_VALUE}>{formatMinor(analytics.totalPipelineValueMinor, DISPLAY_CURRENCY)}</span>
            </div>
            <div className={KPI_CARD}>
              <span className={KPI_LABEL}>Average Deal Size</span>
              <span className={KPI_VALUE}>{formatMinor(analytics.averageDealSizeMinor, DISPLAY_CURRENCY)}</span>
            </div>
            <div className={KPI_CARD}>
              <span className={KPI_LABEL}>Accepted Rate</span>
              <span className={KPI_VALUE}>
                {acceptedRate}%<span className="ml-2 text-sm font-semibold text-slate-400">({analytics.acceptedCount})</span>
              </span>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-4xl bg-white p-6 shadow-card sm:p-8">
              <div className="mb-2 flex flex-col gap-1">
                <h2 className="m-0 text-xs font-bold uppercase tracking-[.2em] text-navy-800">Pipeline by Status</h2>
                <p className="m-0 text-sm text-slate-500">How every saved offer is distributed across the sales pipeline.</p>
              </div>
              <StatusBarChart data={analytics.statusBreakdown} />
            </div>

            <div className="rounded-4xl bg-white p-6 shadow-card sm:p-8">
              <div className="mb-2 flex flex-col gap-1">
                <h2 className="m-0 text-xs font-bold uppercase tracking-[.2em] text-navy-800">Pipeline Over Time</h2>
                <p className="m-0 text-sm text-slate-500">Total offer value created each month.</p>
              </div>
              {analytics.monthlyPipeline.length > 0 ? (
                <PipelineTrendChart data={analytics.monthlyPipeline} />
              ) : (
                <div className="flex h-[280px] items-center justify-center text-sm text-slate-400">Not enough data yet</div>
              )}
            </div>
          </div>

          {session?.user?.role === "ADMIN" && analytics.agentPerformance.length > 0 ? (
            <div className="mt-6 rounded-4xl bg-white p-6 shadow-card sm:p-8">
              <div className="mb-2 flex flex-col gap-1">
                <h2 className="m-0 text-xs font-bold uppercase tracking-[.2em] text-navy-800">Agent Performance (Admin View)</h2>
                <p className="m-0 text-sm text-slate-500">Revenue and offer volume, broken down by who created each offer.</p>
              </div>
              <AgentPerformanceChart data={analytics.agentPerformance} />
            </div>
          ) : null}
        </>
      )}
    </main>
  );
}
