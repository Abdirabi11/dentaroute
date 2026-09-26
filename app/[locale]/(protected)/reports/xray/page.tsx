import { getTranslations } from "next-intl/server";
import { ReportsTabs } from "@/components/reports/ReportsTabs";
import { getAgentXrayReport } from "@/app/actions/reports";
import { ReportsDateRangePicker } from "@/components/reports/ReportsDateRangePicker";
import { AgentXrayTable } from "@/components/reports/AgentXrayTable";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

interface XrayPageProps {
  searchParams: Promise<SearchParams>;
}

/**
 * Phase 5 — Manager's X-ray. ADMIN-only: the action calls
 * `requireAdminUser()`, and `proxy.ts`'s `/reports` prefix already covers
 * this route.
 */
export default async function AgentXrayPage({ searchParams }: XrayPageProps) {
  const resolvedSearchParams = await searchParams;
  const [report, t] = await Promise.all([getAgentXrayReport(resolvedSearchParams), getTranslations("Reports.xray")]);

  return (
    <main className="mx-auto w-full max-w-[1240px] px-4 py-12 sm:px-6">
      <div className="mb-6 flex flex-col gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">{t("kicker")}</span>
        <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800 dark:text-foreground">{t("title")}</h1>
        <p className="m-0 max-w-[60ch] text-sm text-slate-500 [text-wrap:pretty] dark:text-muted-foreground">{t("description")}</p>
      </div>

      <ReportsTabs active="/reports/xray" />

      <ReportsDateRangePicker dateFrom={report.dateFrom} dateTo={report.dateTo} />

      <AgentXrayTable agents={report.agents} />
    </main>
  );
}
