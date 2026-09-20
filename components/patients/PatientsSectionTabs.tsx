import Link from "next/link";
import { getTranslations } from "next-intl/server";

/**
 * Task 3.2d, Step 4 — "prominent tabs on the main /patients list page"
 * (the plan's own alternative to a header submenu). Three real routes, not
 * a `?view=` toggle — same reasoning components/operations/OperationsTabs.tsx
 * already gives for its own Manage/Today split: these are genuinely
 * different pages with different data shapes, not renderings of one list.
 * `showAdminTabs` mirrors AppHeader.tsx's own "Team" link precedent — UI
 * convenience only, not the real boundary; `requireAdminUser()` inside
 * every duplicates/merges action is what actually enforces it, matching
 * proxy.ts's `ADMIN_ONLY_PATH_PREFIXES` for these same two routes.
 * `async` for the same reason `components/operations/OperationsTabs.tsx`
 * is: no client interactivity needed, just a translated label lookup.
 */
export async function PatientsSectionTabs({
  active,
  showAdminTabs,
}: {
  active: "list" | "duplicates" | "merges";
  showAdminTabs: boolean;
}) {
  const t = await getTranslations("Patients");

  return (
    <div className="mb-6 flex gap-1 border-b border-slate-200">
      <Link
        href="/patients"
        className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-bold transition ${
          active === "list" ? "border-navy-800 text-navy-800" : "border-transparent text-slate-400 hover:text-navy-800"
        }`}
      >
        {t("sectionTabs.allPatients")}
      </Link>
      {showAdminTabs ? (
        <>
          <Link
            href="/patients/duplicates"
            className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-bold transition ${
              active === "duplicates" ? "border-navy-800 text-navy-800" : "border-transparent text-slate-400 hover:text-navy-800"
            }`}
          >
            {t("sectionTabs.duplicatesQueue")}
          </Link>
          <Link
            href="/patients/merges"
            className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-bold transition ${
              active === "merges" ? "border-navy-800 text-navy-800" : "border-transparent text-slate-400 hover:text-navy-800"
            }`}
          >
            {t("sectionTabs.mergeHistory")}
          </Link>
        </>
      ) : null}
    </div>
  );
}
