import Link from "next/link";
import { getAgentSpeedMetrics } from "@/app/actions/reports";
import { ReportsDateRangePicker } from "@/components/reports/ReportsDateRangePicker";
import { AgentSpeedLeaderboard } from "@/components/reports/AgentSpeedLeaderboard";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

interface PerformancePageProps {
  searchParams: Promise<SearchParams>;
}

const REPORTS_TABS = [
  { href: "/reports", label: "Sales Reporting" },
  { href: "/reports/performance", label: "Agent Speed Performance" },
] as const;

/**
 * Agent Speed & Performance Metrics — *** strictly ADMIN-only ***, same
 * posture as `/reports` (the action itself calls `requireAdminUser()`;
 * `proxy.ts`'s `ADMIN_ONLY_PATH_PREFIXES` already covers the bare
 * `/reports` prefix, so `/reports/performance` is covered too with no
 * change needed there).
 */
export default async function AgentPerformancePage({ searchParams }: PerformancePageProps) {
  const resolvedSearchParams = await searchParams;
  const metrics = await getAgentSpeedMetrics(resolvedSearchParams);

  return (
    <main className="mx-auto w-full max-w-[1240px] px-4 py-12 sm:px-6">
      <div className="mb-6 flex flex-col gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">Clinic Administration</span>
        <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800 dark:text-foreground">
          Agent Speed Performance
        </h1>
        <p className="m-0 max-w-[60ch] text-sm text-slate-500 [text-wrap:pretty] dark:text-muted-foreground">
          How fast each agent reacts to a new lead — first contact, treatment plan, and offer sent.
        </p>
      </div>

      <nav className="mb-6 flex gap-1 border-b border-slate-100 dark:border-border">
        {REPORTS_TABS.map((tab) => {
          const active = tab.href === "/reports/performance";
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={`border-b-2 px-4 py-2.5 text-sm font-bold transition ${
                active
                  ? "border-gold-400 text-navy-800 dark:text-foreground"
                  : "border-transparent text-slate-400 hover:text-navy-800 dark:hover:text-foreground"
              }`}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>

      <ReportsDateRangePicker dateFrom={metrics.dateFrom} dateTo={metrics.dateTo} />

      <AgentSpeedLeaderboard agents={metrics.agents} />
    </main>
  );
}
