import Link from "next/link";
import { getClinicMetrics } from "@/app/actions/reports";
import { ReportsDateRangePicker } from "@/components/reports/ReportsDateRangePicker";
import { StageFunnelChart } from "@/components/reports/StageFunnelChart";
import { SourcePieChart } from "@/components/reports/SourcePieChart";
import { RevenueByCurrencyList } from "@/components/reports/RevenueByCurrencyList";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

interface ReportsPageProps {
  searchParams: Promise<SearchParams>;
}

const REPORTS_TABS = [
  { href: "/reports", label: "Sales Reporting" },
  { href: "/reports/performance", label: "Agent Speed Performance" },
] as const;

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
 * Sales Reporting — *** strictly ADMIN-only *** (the action itself calls
 * `requireAdminUser()`; `proxy.ts`'s `ADMIN_ONLY_PATH_PREFIXES` mirrors
 * that at the route level, same defense-in-depth every other admin page
 * in this app already has). No `viewAllLeads`-style non-admin access path
 * exists — per the Phase 2 executive decision (plan-phase2.md §7 item 4),
 * there's deliberately no `viewReports` flag to check.
 */
export default async function ReportsPage({ searchParams }: ReportsPageProps) {
  const resolvedSearchParams = await searchParams;
  const metrics = await getClinicMetrics(resolvedSearchParams);
  const conversionPercent = (metrics.conversionRate * 100).toFixed(1);

  return (
    <main className="mx-auto w-full max-w-[1240px] px-4 py-12 sm:px-6">
      <div className="mb-6 flex flex-col gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">CRM</span>
        <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800">Sales Reporting</h1>
      </div>

      <nav className="mb-6 flex gap-1 border-b border-slate-100">
        {REPORTS_TABS.map((tab) => {
          const active = tab.href === "/reports";
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={`border-b-2 px-4 py-2.5 text-sm font-bold transition ${
                active ? "border-gold-400 text-navy-800" : "border-transparent text-slate-400 hover:text-navy-800"
              }`}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>

      <ReportsDateRangePicker dateFrom={metrics.dateFrom} dateTo={metrics.dateTo} />

      <div className="mb-6 grid grid-cols-1 gap-5 sm:grid-cols-3">
        <MetricCard label="Total Leads" value={String(metrics.totalLeads)} />
        <MetricCard label="Converted" value={String(metrics.convertedLeads)} hint="Leads linked to a patient" />
        <MetricCard label="Conversion Rate" value={`${conversionPercent}%`} />
      </div>

      <div className="mb-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <StageFunnelChart data={metrics.stageBreakdown} />
        <SourcePieChart data={metrics.sourceBreakdown} />
      </div>

      <RevenueByCurrencyList data={metrics.revenueByCurrency} />
    </main>
  );
}
