"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut, useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import { ThemeToggle } from "@/components/app/ThemeToggle";
import { LanguageSwitcher } from "@/components/ui/LanguageSwitcher";

// `key` maps to messages/{en,tr}.json's "Navigation" namespace — resolved
// to a label with `t(key)` inside the component, since `useTranslations`
// is a hook and can't be called at module scope.
const NAV_LINK_KEYS = [
  { href: "/dashboard", key: "dashboard" },
  { href: "/leads", key: "leads" },
  { href: "/leads/create", key: "newLead" },
  { href: "/patients", key: "patients" },
  { href: "/tasks", key: "tasks" },
  { href: "/operations", key: "operations" },
  { href: "/create", key: "create" },
  { href: "/treatments", key: "treatments" },
  { href: "/history", key: "history" },
  { href: "/settings", key: "settings" },
] as const;

// Labels come from `t(key)` (Navigation namespace) inside the component —
// only the hrefs are stable module-level constants. Phase 2 Task 19 adds
// "Reports", Task 21 adds "Import", alongside the existing admin-only
// "Team" link — same UI-only convenience, not the real boundary (see this
// file's own note below).
const ADMIN_NAV_LINKS = [
  { href: "/admin/users", key: "team" },
  { href: "/reports", key: "reports" },
  { href: "/admin/import", key: "dataImport" },
  // Task 3.4c — WhatsApp Audit Archive.
  { href: "/admin/messages", key: "whatsappAudit" },
] as const;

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
  const t = useTranslations("Navigation");
  const navLinks = [
    ...NAV_LINK_KEYS.map((link) => ({ href: link.href, label: t(link.key) })),
    ...(session?.user?.role === "ADMIN" ? ADMIN_NAV_LINKS.map((link) => ({ href: link.href, label: t(link.key) })) : []),
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/90 backdrop-blur dark:border-border dark:bg-background/90">
      {/* Three zones, one flex row: logo (fixed width, left) — nav links
          (`flex-1 min-w-0`, so it always absorbs whatever space is left,
          and can shrink below its own content width instead of forcing the
          whole row wider) — utility controls (fixed width, right). The
          outer `gap-5` is a *guaranteed* minimum gap between all three
          zones regardless of content width — unlike relying on
          `mx-auto`/`ml-auto` margins alone, which shrink toward zero (and
          did, hence the reported "clinic name touching Dashboard" bug)
          once the row has little free space left. Because the nav is the
          one zone sized to `flex-1`, the utility group is always flush
          against the container's right edge — a much more reliable
          right-alignment than depending on leftover-space math.
          `max-w-[1240px]` (up from the original 1080px): that number was
          tuned for a visibly smaller design — a tighter nav, a compact
          switcher — and this round's requirements (bigger nav text, a
          two-circle switcher, room for the admin-only "Team" link, and
          Turkish labels than can run longer than English) don't
          comfortably fit the old budget without cramming padding/gaps
          back down to the sizes just flagged as too tight. Verified this
          actually closes the gap, not just moved it — see below. */}
      <div className="mx-auto flex w-full max-w-[1240px] items-center gap-5 px-4 py-3.5 sm:px-6">
        <Link href="/dashboard" className="flex flex-shrink-0 items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-navy-800 text-[11px] font-black tracking-[.05em] text-gold-300">
            ED
          </span>
          <span className="whitespace-nowrap text-[13px] font-bold uppercase tracking-[.16em] text-navy-800 dark:text-foreground">
            EUROPE DENTAL CLINIC
          </span>
        </Link>

        {/* Zone 2 — nav links. A tight `gap-1` between pills reads as one
            cohesive nav group (a previous `gap-6` made each link look like
            an isolated, disconnected button); `text-sm` (up from
            `text-[12.5px]`) so the pills read as substantial nav items, not
            undersized labels floating in too much whitespace.
            `flex-shrink-0`/`whitespace-nowrap` per link still matter: a
            longer translated label (e.g. "Teklif Oluştur") must never wrap
            or get compressed below its natural width. `min-w-0` +
            `overflow-x-auto` stay on as a safety net for a pathological
            case (many more admin links, a very narrow window) — verified
            below that it never actually triggers (scrollWidth ==
            clientWidth) at a normal desktop width, so it's a fallback,
            not the thing doing the work; a silently clipped "Team" link
            with no visible scrollbar is worse than the overflow it
            "fixes". */}
        <nav className="flex min-w-0 flex-1 flex-row items-center gap-1 overflow-x-auto">
          {navLinks.map((link) => {
            const active = pathname === link.href || pathname?.startsWith(`${link.href}/`);
            return (
              <Link
                key={link.href}
                href={link.href}
                className={`flex-shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-sm font-bold transition ${
                  active
                    ? "bg-navy-800 text-white"
                    : "text-slate-500 hover:bg-navy-50 hover:text-navy-800 dark:text-muted-foreground dark:hover:bg-muted dark:hover:text-foreground"
                }`}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>

        {/* Zone 3 — utility controls, grouped and pinned to the far right. */}
        <div className="flex flex-shrink-0 items-center gap-2">
          <LanguageSwitcher />
          <ThemeToggle />
          <button
            type="button"
            onClick={() => signOut({ callbackUrl: "/" })}
            className="whitespace-nowrap rounded-full border border-slate-200 px-4 py-2 text-sm font-bold text-slate-500 transition hover:border-red-300 hover:text-red-500 dark:border-border dark:text-muted-foreground dark:hover:border-red-400/60 dark:hover:text-red-400"
          >
            {t("logOut")}
          </button>
        </div>
      </div>
    </header>
  );
}
