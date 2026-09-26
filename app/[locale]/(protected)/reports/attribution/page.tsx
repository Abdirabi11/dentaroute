import { getTranslations } from "next-intl/server";
import { ReportsTabs } from "@/components/reports/ReportsTabs";
import { getAttributionReport } from "@/app/actions/reports";
import { AttributionTable } from "@/components/reports/AttributionTable";
import { ReportsDateRangePicker } from "@/components/reports/ReportsDateRangePicker";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

interface AttributionPageProps {
  searchParams: Promise<SearchParams>;
}

/**
 * Task 4.6 — Revenue attribution (campaign ROI). *** strictly ADMIN-only ***,
 * same posture as the other `/reports*` tabs: the action calls
 * `requireAdminUser()`, and `proxy.ts`'s `/reports` admin prefix covers this
 * path. Reads only the nightly `AttributionDaily` rollup — never live joins.
 */
export default async function AttributionReportPage({ searchParams }: AttributionPageProps) {
  const resolvedSearchParams = await searchParams;
  const [report, t] = await Promise.all([getAttributionReport(resolvedSearchParams), getTranslations("Reports")]);


  return (
    <main className="mx-auto w-full max-w-[1240px] px-4 py-12 sm:px-6">
      <div className="mb-6 flex flex-col gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">{t("kicker")}</span>
        <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800 dark:text-foreground">{t("attribution.title")}</h1>
        <p className="m-0 max-w-[70ch] text-sm text-slate-500 [text-wrap:pretty] dark:text-muted-foreground">
          {t("attribution.description", { currency: report.reportingCurrency })}
        </p>
      </div>

      <ReportsTabs active="/reports/attribution" />

      <ReportsDateRangePicker dateFrom={report.dateFrom} dateTo={report.dateTo} />

      <AttributionTable rows={report.rows} currency={report.reportingCurrency} />

      <p className="mt-4 text-xs text-slate-400 dark:text-muted-foreground">{t("attribution.footnote")}</p>
    </main>
  );
}
