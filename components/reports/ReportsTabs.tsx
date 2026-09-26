import Link from "next/link";
import { getTranslations } from "next-intl/server";

const TABS = [
  { href: "/reports", key: "sales" },
  { href: "/reports/performance", key: "performance" },
  { href: "/reports/attribution", key: "attribution" },
  { href: "/reports/xray", key: "xray" },
] as const;

export type ReportsTabHref = (typeof TABS)[number]["href"];

/** The tab bar shared by every `/reports*` page. */
export async function ReportsTabs({ active }: { active: ReportsTabHref }) {
  const t = await getTranslations("Reports.tabs");
  return (
    <nav className="mb-6 flex gap-1 overflow-x-auto border-b border-slate-100 dark:border-border">
      {TABS.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={tab.href === active ? "page" : undefined}
          className={`whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-bold transition ${
            tab.href === active
              ? "border-gold-400 text-navy-800 dark:text-foreground"
              : "border-transparent text-slate-400 hover:text-navy-800 dark:hover:text-foreground"
          }`}
        >
          {t(tab.key)}
        </Link>
      ))}
    </nav>
  );
}
