"use client";

import { useCallback, useRef, type ChangeEvent } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";

const FIELD_LABEL = "text-[10px] font-bold uppercase tracking-[.14em] text-slate-400";
const FIELD_INPUT =
  "mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25";

// Same reasoning as components/leads/LeadFiltersBar.tsx's own constant: a
// `<select>`/checkbox change is one discrete action and should navigate
// right away, but every keystroke in the free-text search box navigating
// immediately would refetch the whole list on every character.
const SEARCH_DEBOUNCE_MS = 350;

interface Option {
  id: string;
  label: string;
}

export interface PatientFiltersBarProps {
  countries: Option[];
}

export function PatientFiltersBar({ countries }: PatientFiltersBarProps) {
  const t = useTranslations("Patients");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const searchParamValue = searchParams.get("search") ?? "";
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const updateParams = useCallback(
    (updates: Record<string, string | null>) => {
      const params = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(updates)) {
        if (value) params.set(key, value);
        else params.delete(key);
      }
      // Any filter change invalidates whatever page you were on.
      params.delete("page");
      router.push(params.size > 0 ? `${pathname}?${params.toString()}` : pathname);
    },
    [pathname, router, searchParams],
  );

  const handleSearchChange = (e: ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => updateParams({ search: value || null }), SEARCH_DEBOUNCE_MS);
  };

  const handleSelectChange = (key: string) => (e: ChangeEvent<HTMLSelectElement>) =>
    updateParams({ [key]: e.target.value || null });

  const handleCheckboxToggle = (key: string) => (e: ChangeEvent<HTMLInputElement>) =>
    updateParams({ [key]: e.target.checked ? "true" : null });

  const handleClearAll = () => {
    router.push(pathname);
  };

  const hasActiveFilters = Array.from(searchParams.keys()).some((key) => key !== "page" && key !== "perPage");

  return (
    <div className="mb-6 flex flex-col gap-4 rounded-4xl bg-white p-5 shadow-card">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <label htmlFor="patientSearch" className={FIELD_LABEL}>
            {t("filters.searchLabel")}
          </label>
          <input
            // Uncontrolled, keyed to the URL's own `search` value — same
            // pattern LeadFiltersBar.tsx's own search field already
            // established (see that component's note on why).
            key={searchParamValue}
            id="patientSearch"
            defaultValue={searchParamValue}
            onChange={handleSearchChange}
            placeholder={t("filters.searchPlaceholder")}
            className={FIELD_INPUT}
          />
        </div>

        <div>
          <label htmlFor="patientCountry" className={FIELD_LABEL}>
            {t("filters.countryLabel")}
          </label>
          <select
            id="patientCountry"
            value={searchParams.get("countryCode") ?? ""}
            onChange={handleSelectChange("countryCode")}
            className={FIELD_INPUT}
          >
            <option value="">{t("filters.allCountries")}</option>
            {countries.map((country) => (
              <option key={country.id} value={country.id}>
                {country.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="patientImported" className={FIELD_LABEL}>
            {t("filters.originLabel")}
          </label>
          <select
            id="patientImported"
            value={searchParams.get("imported") ?? ""}
            onChange={handleSelectChange("imported")}
            className={FIELD_INPUT}
          >
            <option value="">{t("filters.allPatients")}</option>
            <option value="true">{t("filters.imported")}</option>
            <option value="false">{t("filters.native")}</option>
          </select>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
            <input
              type="checkbox"
              checked={searchParams.get("needsCompletion") === "true"}
              onChange={handleCheckboxToggle("needsCompletion")}
            />
            {t("filters.needsCompletion")}
          </label>
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
            <input
              type="checkbox"
              checked={searchParams.get("hasUpcomingOperation") === "true"}
              onChange={handleCheckboxToggle("hasUpcomingOperation")}
            />
            {t("filters.hasUpcomingOperation")}
          </label>
        </div>
        {hasActiveFilters ? (
          <button
            type="button"
            onClick={handleClearAll}
            className="text-xs font-bold uppercase tracking-[.1em] text-slate-400 transition hover:text-navy-800"
          >
            {t("filters.clearFilters")}
          </button>
        ) : null}
      </div>
    </div>
  );
}
