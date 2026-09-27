import Link from "next/link";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { authOptions } from "@/lib/auth";
import { getClinicAnalytics } from "@/app/actions/analytics";
import { getNextBestActions } from "@/app/actions/playbook";
import { AgentPlaybook } from "@/components/leads/AgentPlaybook";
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

const KPI_CARD = "flex flex-col gap-2 rounded-4xl bg-white p-6 shadow-card dark:bg-card dark:shadow-none dark:ring-1 dark:ring-border";
const KPI_LABEL = "text-[11px] font-bold uppercase tracking-[.18em] text-slate-400 dark:text-muted-foreground";
const KPI_VALUE = "text-3xl font-extrabold tracking-[-.02em] text-navy-800 dark:text-foreground";
const CHART_CARD = "rounded-4xl bg-white p-6 shadow-card sm:p-8 dark:bg-card dark:shadow-none dark:ring-1 dark:ring-border";
const CHART_TITLE = "m-0 text-xs font-bold uppercase tracking-[.2em] text-navy-800 dark:text-foreground";
const CHART_CAPTION = "m-0 text-sm text-slate-500 dark:text-muted-foreground";

export default async function DashboardPage() {
  const session = await getServerSession(authOptions);
  const isAdmin = session?.user?.role === "ADMIN";
  // Admins (clinic owners) live on the Traffic Light Board; login and every
  // "go home" link land here first, so this one redirect covers them all.
  if (isAdmin) redirect("/owner");
  const t = await getTranslations("Dashboard");

  // Phase 5 — Focus mode: the signed-in user's own next 10 leads to contact.
  const [analytics, playbook] = await Promise.all([getClinicAnalytics(), session?.user?.id ? getNextBestActions(session.user.id) : Promise.resolve([])]);
  const acceptedRate = analytics.totalPlans > 0 ? Math.round((analytics.acceptedCount / analytics.totalPlans) * 100) : 0;

  return (
    <main className="mx-auto w-full max-w-[1160px] px-4 py-12 sm:px-6">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">
            {t("kicker", { clinicName: analytics.clinicName ?? "Clinic" })}
          </span>
          <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800 dark:text-foreground">{t("title")}</h1>
          <p className="m-0 max-w-[60ch] text-sm text-slate-500 [text-wrap:pretty] dark:text-muted-foreground">
            {isAdmin ? t("subtitleAdmin") : t("subtitleAgent")}
          </p>
        </div>
        <Link
          href="/create"
          className="rounded-full bg-navy-800 px-6 py-3 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300"
        >
          {t("createOffer")}
        </Link>
      </div>

      <AgentPlaybook leads={playbook} now={new Date().toISOString()} />

      {analytics.totalPlans === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-4xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center dark:border-border dark:bg-card">
          <span className="text-sm font-semibold text-slate-500 dark:text-muted-foreground">{t("emptyState.title")}</span>
          <span className="text-xs text-slate-400 dark:text-muted-foreground">
            {t("emptyState.bodyPrefix")}
            <Link href="/create" className="font-semibold text-navy-800 underline dark:text-foreground">
              {t("createOffer")}
            </Link>
            {t("emptyState.bodySuffix")}
          </span>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            <div className={KPI_CARD}>
              <span className={KPI_LABEL}>{t("kpi.totalOffers")}</span>
              <span className={KPI_VALUE}>{analytics.totalPlans}</span>
            </div>
            <div className={KPI_CARD}>
              <span className={KPI_LABEL}>{t("kpi.totalPipelineValue")}</span>
              <span className={KPI_VALUE}>{formatMinor(analytics.totalPipelineValueMinor, DISPLAY_CURRENCY)}</span>
            </div>
            <div className={KPI_CARD}>
              <span className={KPI_LABEL}>{t("kpi.averageDealSize")}</span>
              <span className={KPI_VALUE}>{formatMinor(analytics.averageDealSizeMinor, DISPLAY_CURRENCY)}</span>
            </div>
            <div className={KPI_CARD}>
              <span className={KPI_LABEL}>{t("kpi.acceptedRate")}</span>
              <span className={KPI_VALUE}>
                {acceptedRate}%<span className="ml-2 text-sm font-semibold text-slate-400 dark:text-muted-foreground">({analytics.acceptedCount})</span>
              </span>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className={CHART_CARD}>
              <div className="mb-2 flex flex-col gap-1">
                <h2 className={CHART_TITLE}>{t("charts.statusTitle")}</h2>
                <p className={CHART_CAPTION}>{t("charts.statusCaption")}</p>
              </div>
              <StatusBarChart data={analytics.statusBreakdown} />
            </div>

            <div className={CHART_CARD}>
              <div className="mb-2 flex flex-col gap-1">
                <h2 className={CHART_TITLE}>{t("charts.trendTitle")}</h2>
                <p className={CHART_CAPTION}>{t("charts.trendCaption")}</p>
              </div>
              {analytics.monthlyPipeline.length > 0 ? (
                <PipelineTrendChart data={analytics.monthlyPipeline} />
              ) : (
                <div className="flex h-[280px] items-center justify-center text-sm text-slate-400 dark:text-muted-foreground">
                  {t("charts.trendEmpty")}
                </div>
              )}
            </div>
          </div>

          {session?.user?.role === "ADMIN" && analytics.agentPerformance.length > 0 ? (
            <div className={`mt-6 ${CHART_CARD}`}>
              <div className="mb-2 flex flex-col gap-1">
                <h2 className={CHART_TITLE}>{t("charts.agentTitle")}</h2>
                <p className={CHART_CAPTION}>{t("charts.agentCaption")}</p>
              </div>
              <AgentPerformanceChart data={analytics.agentPerformance} />
            </div>
          ) : null}
        </>
      )}
    </main>
  );
}
