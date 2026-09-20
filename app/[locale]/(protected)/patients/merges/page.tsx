import { getTranslations } from "next-intl/server";
import { listPatientMerges } from "@/app/actions/duplicates";
import { PatientsSectionTabs } from "@/components/patients/PatientsSectionTabs";
import { MergeHistoryTable } from "@/components/patients/MergeHistoryTable";

export const dynamic = "force-dynamic";

/**
 * Task 3.2d, Step 1 — merge history. ADMIN-only (`listPatientMerges`
 * itself calls `requireAdminUser`, matching `/patients/merges` in
 * proxy.ts's `ADMIN_ONLY_PATH_PREFIXES`).
 */
export default async function PatientMergesPage() {
  const [merges, t] = await Promise.all([listPatientMerges(), getTranslations("Patients")]);

  return (
    <main className="mx-auto w-full max-w-[1240px] px-4 py-12 sm:px-6">
      <div className="mb-6 flex flex-col gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">{t("kicker")}</span>
        <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800">{t("sectionTabs.mergeHistory")}</h1>
      </div>

      <PatientsSectionTabs active="merges" showAdminTabs />

      <MergeHistoryTable merges={merges} />
    </main>
  );
}
