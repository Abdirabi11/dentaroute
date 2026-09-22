"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";

/**
 * Task 4.2, Step 3 — the tab strip shared by `/admin/messages` (Audit) and
 * `/admin/messages/templates`. Unlike `LeadDetailTabs.tsx`'s `?tab=`
 * pattern, these are two real routes with their own Server Component data
 * fetch each, so switching tabs is a `Link` navigation, not client state —
 * `usePathname` just decides which tab renders as active.
 */
export function MessagesAdminTabs() {
  const pathname = usePathname();
  const t = useTranslations("MessagesAdmin.tabs");

  const tabs = [
    { href: "/admin/messages", label: t("audit") },
    { href: "/admin/messages/templates", label: t("templates") },
  ] as const;

  return (
    <div className="mb-6 flex gap-1 border-b border-slate-200">
      {tabs.map((tab) => {
        const isActive = tab.href === "/admin/messages" ? pathname === tab.href : pathname.startsWith(tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-bold transition ${
              isActive ? "border-navy-800 text-navy-800" : "border-transparent text-slate-400 hover:text-navy-800"
            }`}
          >
            {tab.label}
          </Link>
        );
      })}
    </div>
  );
}
