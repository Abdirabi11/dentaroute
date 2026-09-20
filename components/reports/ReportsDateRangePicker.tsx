"use client";

import { useCallback, type ChangeEvent } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";

const FIELD_LABEL = "text-[10px] font-bold uppercase tracking-[.14em] text-slate-400";
const FIELD_INPUT =
  "mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25";

function isoDateOnly(iso: string): string {
  return iso.slice(0, 10);
}

interface ReportsDateRangePickerProps {
  /** The actual [from, to] window the currently-displayed metrics were
   * computed over — `dateTo` here is the *inclusive* last day (matches
   * the action's own DTO note), so it can be dropped straight into a
   * plain `<input type="date">`'s value with no adjustment. */
  dateFrom: string;
  dateTo: string;
}

/**
 * URL-driven (`?dateFrom=`/`?dateTo=`), same immediate-navigate-on-change
 * convention `LeadFiltersBar.tsx`'s own date inputs already use — no
 * "Apply" button, each change is its own navigation. Absent params fall
 * back to the current calendar month (clinic-local) — see
 * `getClinicCurrentMonthBoundaries`, lib/datetime.ts — which is exactly
 * what `dateFrom`/`dateTo` already reflect when neither was set, so
 * "Reset to this month" is just clearing both params.
 */
export function ReportsDateRangePicker({ dateFrom, dateTo }: ReportsDateRangePickerProps) {
  const t = useTranslations("Reports");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const updateParams = useCallback(
    (updates: Record<string, string | null>) => {
      const params = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(updates)) {
        if (value) params.set(key, value);
        else params.delete(key);
      }
      router.push(params.size > 0 ? `${pathname}?${params.toString()}` : pathname);
    },
    [pathname, router, searchParams],
  );

  const handleDateChange = (key: "dateFrom" | "dateTo") => (e: ChangeEvent<HTMLInputElement>) =>
    updateParams({ [key]: e.target.value || null });

  const hasExplicitRange = searchParams.has("dateFrom") || searchParams.has("dateTo");

  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4 rounded-3xl bg-white p-5 shadow-card">
      <div className="flex flex-wrap items-end gap-4">
        <div>
          <label htmlFor="reportDateFrom" className={FIELD_LABEL}>
            {t("datePicker.from")}
          </label>
          <input
            id="reportDateFrom"
            type="date"
            key={`from-${dateFrom}`}
            defaultValue={isoDateOnly(dateFrom)}
            onChange={handleDateChange("dateFrom")}
            className={FIELD_INPUT}
          />
        </div>
        <div>
          <label htmlFor="reportDateTo" className={FIELD_LABEL}>
            {t("datePicker.to")}
          </label>
          <input
            id="reportDateTo"
            type="date"
            key={`to-${dateTo}`}
            defaultValue={isoDateOnly(dateTo)}
            onChange={handleDateChange("dateTo")}
            className={FIELD_INPUT}
          />
        </div>
      </div>

      {hasExplicitRange ? (
        <button
          type="button"
          onClick={() => router.push(pathname)}
          className="text-xs font-bold uppercase tracking-[.1em] text-slate-400 transition hover:text-navy-800"
        >
          {t("datePicker.resetToMonth")}
        </button>
      ) : (
        <span className="text-xs text-slate-400">{t("datePicker.showingCurrentMonth")}</span>
      )}
    </div>
  );
}
