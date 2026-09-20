import Link from "next/link";
import { getTranslations } from "next-intl/server";

/**
 * Two real routes, not a `?view=` query-param toggle (contrast `/leads`'s
 * own Needs-Attention/All-Leads tabs) — `/operations` (the full CRUD
 * management list, Task 17) and `/operations/today` (the day-of
 * coordination board, Task 18) are genuinely different pages with
 * different data shapes, not two renderings of the same list. A plain
 * Server Component (no client interactivity needed just to know which of
 * two fixed hrefs is "active") — now `async` so it can call
 * `getTranslations` itself, same as `NeedsAttentionSection` (app/[locale]/
 * (protected)/leads/page.tsx) already does for the same reason.
 */
export async function OperationsTabs({ active }: { active: "manage" | "today" }) {
  const t = await getTranslations("Operations");

  return (
    <div className="mb-6 flex gap-1 border-b border-slate-200">
      <Link
        href="/operations"
        className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-bold transition ${
          active === "manage" ? "border-navy-800 text-navy-800" : "border-transparent text-slate-400 hover:text-navy-800"
        }`}
      >
        {t("tabs.manage")}
      </Link>
      <Link
        href="/operations/today"
        className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-bold transition ${
          active === "today" ? "border-navy-800 text-navy-800" : "border-transparent text-slate-400 hover:text-navy-800"
        }`}
      >
        {t("tabs.today")}
      </Link>
    </div>
  );
}
