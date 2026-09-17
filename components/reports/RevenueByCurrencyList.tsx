import { formatMinor } from "@/lib/pricing";
import type { ClinicMetricsDto } from "@/app/actions/reports";
import type { Currency } from "@/lib/types";

/**
 * A plain list rather than a chart (Task 19 Step 3.5 explicitly allows
 * "a Bar chart or list") — different currencies' totals aren't
 * comparable magnitudes on one shared axis without an FX rate this app
 * has no source for, so charting them side by side would visually imply
 * a comparison that isn't real. No client interactivity needed, so this
 * stays a plain Server Component, importing `formatMinor` (lib/pricing.ts
 * — a general money-formatting utility, not part of the Offer
 * Builder/PDF pipeline itself) for the same currency-aware formatting
 * every price in this app already goes through.
 */
export function RevenueByCurrencyList({ data }: { data: ClinicMetricsDto["revenueByCurrency"] }) {
  return (
    <div className="rounded-3xl bg-white p-6 shadow-card">
      <h2 className="m-0 text-xs font-bold uppercase tracking-[.2em] text-navy-800">Revenue by Currency</h2>
      <p className="m-0 mt-1 text-xs text-slate-400">Accepted treatment plans only — drafts, sent, declined, and expired offers are excluded.</p>

      {data.length === 0 ? (
        <p className="mt-3 text-sm text-slate-400">No accepted plans in this period.</p>
      ) : (
        <ul className="mt-4 flex flex-col gap-2">
          {data.map((row) => (
            <li key={row.currency} className="flex items-center justify-between gap-4 rounded-lg border border-slate-100 px-4 py-3">
              <span className="text-sm font-bold text-navy-800">{row.currency}</span>
              <span className="text-xs text-slate-400">
                {row.planCount} plan{row.planCount === 1 ? "" : "s"}
              </span>
              <span className="text-lg font-extrabold text-navy-800 tabular-nums">{formatMinor(row.totalMinor, row.currency as Currency)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
