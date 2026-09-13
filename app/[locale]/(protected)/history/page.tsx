import Link from "next/link";
import { getTreatmentPlans } from "@/app/actions/treatments";
import { HISTORY_PAGE_SIZE } from "@/lib/pagination";
import { formatMinor } from "@/lib/pricing";
import { DeleteTreatmentButton } from "@/components/history/DeleteTreatmentButton";
import { StatusSelect } from "@/components/history/StatusSelect";

// Always reflects the latest saved plans — must never be statically
// prerendered at build time (and can't be: the DB schema isn't pushed yet
// when this project is first built, so a build-time query would fail).
export const dynamic = "force-dynamic";

const ROW_COLS = "grid-cols-[1fr_140px_110px_120px_130px_100px_240px]";

interface HistoryPageProps {
  searchParams: Promise<{ page?: string }>;
}

export default async function HistoryPage({ searchParams }: HistoryPageProps) {
  const { page: pageParam } = await searchParams;
  const page = Math.max(1, Number(pageParam) || 1);

  const { items: plans, totalCount } = await getTreatmentPlans(page);
  const totalPages = Math.max(1, Math.ceil(totalCount / HISTORY_PAGE_SIZE));
  const hasPrev = page > 1;
  const hasNext = page < totalPages;

  return (
    <main className="mx-auto w-full max-w-[1160px] px-4 py-12 sm:px-6">
      <div className="mb-8 flex flex-col gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">Clinic Records</span>
        <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800">Saved Treatments</h1>
        <p className="m-0 max-w-[60ch] text-sm text-slate-500 [text-wrap:pretty]">
          Every treatment plan saved from the builder, newest first. Open one to resume editing.
        </p>
      </div>

      {totalCount === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-4xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
          <span className="text-sm font-semibold text-slate-500">No treatment plans saved yet</span>
          <span className="text-xs text-slate-400">Use &ldquo;Save Treatment&rdquo; on the Create Offer page to store one here.</span>
        </div>
      ) : (
        <>
          <div className="overflow-hidden rounded-4xl bg-white shadow-card">
            <div className={`grid ${ROW_COLS} gap-4 border-b-2 border-navy-800 px-6 py-4 sm:px-8`}>
              <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">Patient</span>
              <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">Agent</span>
              <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">Case ID</span>
              <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">Date</span>
              <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">Status</span>
              <span className="text-right text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">Total</span>
              <span className="text-right text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">Actions</span>
            </div>
            <ul>
              {plans.map((plan, i) => {
                // SAAS-07: computed live from `validUntil`, independent of
                // whether the expire-offers cron (app/api/cron/expire-
                // offers/route.ts) has run yet — that job eventually flips
                // the persisted `status` to EXPIRED too, but an agent should
                // see a plan is stale the moment it actually is, not only
                // after the next scheduled sweep. ACCEPTED is exempt: a
                // patient who already said yes shouldn't read as "expired"
                // just because the clock ran out afterward.
                const isExpired =
                  !!plan.validUntil && plan.status !== "ACCEPTED" && new Date() > new Date(plan.validUntil);

                return (
                  <li
                    key={plan.id}
                    className={`grid ${ROW_COLS} items-center gap-4 px-6 py-4 sm:px-8 ${
                      isExpired ? "bg-red-50/60" : i % 2 === 1 ? "bg-[#FAFCFE]" : ""
                    } ${i < plans.length - 1 ? "border-b border-slate-100" : ""}`}
                  >
                    <Link
                      href={`/create/${plan.id}`}
                      className="truncate text-sm font-bold text-navy-800 transition hover:text-[#1B4A93] hover:underline"
                    >
                      {plan.patientName || "Unnamed patient"}
                    </Link>
                    <span className="truncate text-[13px] font-semibold text-slate-500">{plan.agentName}</span>
                    <span className="truncate text-[13px] font-semibold text-slate-500 tabular-nums">
                      {plan.caseId || "—"}
                    </span>
                    <span className="text-[13px] font-semibold text-slate-500 tabular-nums">
                      {new Date(plan.createdAt).toLocaleDateString("en-GB", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}
                    </span>
                    <span className="flex flex-col items-start gap-1">
                      <StatusSelect id={plan.id} status={plan.status} />
                      {isExpired ? (
                        <span className="inline-flex items-center rounded-full border border-red-200 bg-red-100 px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-[.1em] text-red-600">
                          Expired
                        </span>
                      ) : null}
                    </span>
                    <span className="text-right text-sm font-extrabold text-navy-800 tabular-nums">
                      {formatMinor(plan.totalMinor, plan.currency)}
                    </span>
                    <span className="flex items-center justify-end gap-2">
                      <Link
                        href={`/create/${plan.id}`}
                        className="rounded-full border border-navy-800/20 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[.1em] text-navy-800 transition hover:bg-navy-50"
                      >
                        Open
                      </Link>
                      <a
                        href={`/api/offer/pdf/${plan.id}?locale=${plan.pdfLocale}`}
                        className="rounded-full bg-navy-800 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[.1em] text-white transition hover:bg-navy-700 hover:text-gold-300"
                      >
                        Download PDF
                      </a>
                      <DeleteTreatmentButton id={plan.id} patientName={plan.patientName} />
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
            <span className="text-xs font-semibold text-slate-400">
              Page {page} of {totalPages} · {totalCount} treatment plan{totalCount === 1 ? "" : "s"}
            </span>
            <div className="flex items-center gap-2">
              <Link
                href={`/history?page=${page - 1}`}
                aria-disabled={!hasPrev}
                tabIndex={hasPrev ? undefined : -1}
                className={`rounded-full border px-4 py-2 text-[11px] font-bold uppercase tracking-[.1em] transition ${
                  hasPrev
                    ? "border-navy-800/20 text-navy-800 hover:bg-navy-50"
                    : "pointer-events-none border-slate-100 text-slate-300"
                }`}
              >
                ← Previous
              </Link>
              <Link
                href={`/history?page=${page + 1}`}
                aria-disabled={!hasNext}
                tabIndex={hasNext ? undefined : -1}
                className={`rounded-full border px-4 py-2 text-[11px] font-bold uppercase tracking-[.1em] transition ${
                  hasNext
                    ? "border-navy-800/20 text-navy-800 hover:bg-navy-50"
                    : "pointer-events-none border-slate-100 text-slate-300"
                }`}
              >
                Next →
              </Link>
            </div>
          </div>
        </>
      )}
    </main>
  );
}
