"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut, useSession } from "next-auth/react";
import { ThemeToggle } from "@/components/app/ThemeToggle";
import { LanguageSwitcher } from "@/components/ui/LanguageSwitcher";

const NAV_LINKS = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/create", label: "Create Offer" },
  { href: "/treatments", label: "Treatments" },
  { href: "/history", label: "History" },
  { href: "/settings", label: "Settings" },
];

const ADMIN_NAV_LINK = { href: "/admin/users", label: "Team" };

/**
 * Shared nav for every route under app/(protected) — kept out of
 * components/offer since it's app chrome, not offer-builder logic.
 *
 * The "Team" link is UI-only convenience, not a security boundary — hiding
 * it here doesn't stop a non-admin from typing `/admin/users` in directly.
 * `proxy.ts` and `getUsers()`'s own `requireAdminUser()` check are what
 * actually enforce that; this just avoids showing agents a link to a page
 * they'd immediately be redirected away from.
 */
export function AppHeader() {
  const pathname = usePathname();
  const { data: session } = useSession();
  const navLinks = session?.user?.role === "ADMIN" ? [...NAV_LINKS, ADMIN_NAV_LINK] : NAV_LINKS;

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/90 backdrop-blur dark:border-border dark:bg-background/90">
      <div className="mx-auto flex w-full max-w-[1080px] items-center justify-between px-4 py-3.5 sm:px-6">
        <Link href="/dashboard" className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-navy-800 text-[11px] font-black tracking-[.05em] text-gold-300">
            ED
          </span>
          <span className="text-[13px] font-bold uppercase tracking-[.16em] text-navy-800 dark:text-foreground">
            EUROPE DENTAL CLINIC
          </span>
        </Link>

        <nav className="flex items-center gap-1">
          {navLinks.map((link) => {
            const active = pathname === link.href || pathname?.startsWith(`${link.href}/`);
            return (
              <Link
                key={link.href}
                href={link.href}
                className={`rounded-full px-4 py-2 text-[12.5px] font-bold transition ${
                  active
                    ? "bg-navy-800 text-white"
                    : "text-slate-500 hover:bg-navy-50 hover:text-navy-800 dark:text-muted-foreground dark:hover:bg-muted dark:hover:text-foreground"
                }`}
              >
                {link.label}
              </Link>
            );
          })}
          <LanguageSwitcher />
          <ThemeToggle />
          <button
            type="button"
            onClick={() => signOut({ callbackUrl: "/" })}
            className="ml-2 rounded-full border border-slate-200 px-4 py-2 text-[12.5px] font-bold text-slate-500 transition hover:border-red-300 hover:text-red-500 dark:border-border dark:text-muted-foreground dark:hover:border-red-400/60 dark:hover:text-red-400"
          >
            Log out
          </button>
        </nav>
      </div>
    </header>
  );
}
