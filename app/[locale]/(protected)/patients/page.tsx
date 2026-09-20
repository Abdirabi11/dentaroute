import { getTranslations } from "next-intl/server";
import { requireSessionUser } from "@/lib/session";
import { getCountrySettings } from "@/app/actions/definitions";
import { listPatients } from "@/app/actions/patients";
import { PatientFiltersBar } from "@/components/patients/PatientFiltersBar";
import { PatientListTable } from "@/components/patients/PatientListTable";
import { PatientsSectionTabs } from "@/components/patients/PatientsSectionTabs";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

interface PatientsPageProps {
  searchParams: Promise<SearchParams>;
}

/**
 * Task 3.1c — the patient list. Plain Server Component (no tabs/scope
 * split like app/[locale]/(protected)/leads/page.tsx — this task has no
 * "Needs Attention" equivalent yet), enforcing the plan's own 25/page
 * server-side pagination entirely inside `listPatients` (app/actions/
 * patients.ts) — this component only resolves `searchParams` and renders
 * whatever comes back.
 */
export default async function PatientsPage({ searchParams }: PatientsPageProps) {
  const resolvedSearchParams = await searchParams;
  const sessionUser = await requireSessionUser();

  const [{ rows, total }, countrySettings, t] = await Promise.all([
    listPatients(resolvedSearchParams),
    getCountrySettings(),
    getTranslations("Patients"),
  ]);

  const page = Number(resolvedSearchParams.page) || 1;
  const perPage = Number(resolvedSearchParams.perPage) || 25;
  const countryOptions = countrySettings.map((country) => ({ id: country.code, label: country.code }));

  return (
    <main className="mx-auto w-full max-w-[1240px] px-4 py-12 sm:px-6">
      <div className="mb-6 flex flex-col gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">{t("kicker")}</span>
        <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800">{t("title")}</h1>
      </div>

      <PatientsSectionTabs active="list" showAdminTabs={sessionUser.role === "ADMIN"} />

      <PatientFiltersBar countries={countryOptions} />
      <PatientListTable rows={rows} total={total} page={page} perPage={perPage} />
    </main>
  );
}
