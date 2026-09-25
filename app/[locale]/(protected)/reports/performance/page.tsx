import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { getAgentSpeedMetrics } from "@/app/actions/reports";
import { ReportsDateRangePicker } from "@/components/reports/ReportsDateRangePicker";
import { AgentSpeedLeaderboard } from "@/components/reports/AgentSpeedLeaderboard";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

interface PerformancePageProps {
  searchParams: Promise<SearchParams>;
}

/**
 * Agent Speed & Performance Metrics — *** strictly ADMIN-only ***, same
 * posture as `/reports` (the action itself calls `requireAdminUser()`;
 * `proxy.ts`'s `ADMIN_ONLY_PATH_PREFIXES` already covers the bare
 * `/reports` prefix, so `/reports/performance` is covered too with no
 * change needed there).
 */
export default async function AgentPerformancePage({ searchParams }: PerformancePageProps) {
  const resolvedSearchParams = await searchParams;
  const [metrics, t] = await Promise.all([getAgentSpeedMetrics(resolvedSearchParams), getTranslations("Reports")]);

  const reportsTabs = [
    { href: "/reports", label: t("tabs.sales") },
    { href: "/reports/performance", label: t("tabs.performance") },
    { href: "/reports/attribution", label: t("tabs.attribution") },
  ];

  return (
    <main className="mx-auto w-full max-w-[1240px] px-4 py-12 sm:px-6">
      <div className="mb-6 flex flex-col gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">{t("performance.kicker")}</span>
        <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800 dark:text-foreground">
          {t("performance.title")}
        </h1>
        <p className="m-0 max-w-[60ch] text-sm text-slate-500 [text-wrap:pretty] dark:text-muted-foreground">
          {t("performance.description")}
        </p>
      </div>

      <nav className="mb-6 flex gap-1 border-b border-slate-100 dark:border-border">
        {reportsTabs.map((tab) => {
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
