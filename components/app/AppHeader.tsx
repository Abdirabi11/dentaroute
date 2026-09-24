"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { signOut, useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import { ThemeToggle } from "@/components/app/ThemeToggle";
import { LanguageSwitcher } from "@/components/ui/LanguageSwitcher";

/* -------------------------------------------------------------------------
 * The main header nav, consolidated down to 8 top-level entries (was 10+
 * flat links overflowing the row), plus Scheduling (Task 4.3) added on top
 * of that count — a real day-to-day coordinator surface, not admin-only,
 * so it earned a spot rather than living only inside another module.
 * `key` maps to messages/{en,tr}.json's "Navigation" namespace, resolved
 * with `t(key)` inside the component, same convention this file already
 * used.
 *
 * `adminOnly` is UI-only convenience: hiding a link here doesn't stop a
 * non-admin from typing the URL directly — `proxy.ts`'s
 * `ADMIN_ONLY_PATH_PREFIXES` and each page's own `requireAdminUser()` (or
 * page-level session redirect) are the real boundary. It only avoids
 * showing an agent a link to a page they'd immediately be redirected away
 * from — Sales (`/reports`), Users (`/admin/users`), and Integrations
 * (`/admin/integrations`) are all ADMIN-only pages today. Definitions is
 * deliberately NOT admin-only: DefinitionsLayout
 * (app/[locale]/(protected)/definitions/layout.tsx) already shows several
 * of its own sub-pages (Stages/Sources/Teams/Countries/Hotels/Medical
 * Questions) to every signed-in agent, not just admins.
 *
 * "New Lead", "Tasks", "Create Offer", "Treatments", and "History" are
 * gone from the header entirely — each is still reachable from inside its
 * own module (e.g. the Leads list page's own "+ New Lead" button), just no
 * longer a standalone top-level link.
 *
 * Integrations was briefly a dropdown (Data Import + WhatsApp Audit) —
 * replaced by a dedicated Integrations Hub page
 * (app/[locale]/(protected)/admin/integrations/page.tsx), an app-store-
 * style grid that both of those, and every future connection, now live on.
 * Back to a single top-level link; the dropdown machinery that supported
 * it is gone from this file entirely, not just unused.
 * ---------------------------------------------------------------------- */

// Every literal used below as a `t(key)` argument — kept as one explicit
// union (rather than letting each `key` field infer plain `string`) so
// next-intl's own generated `Navigation` message-key type still catches a
// typo'd key at compile time, the same guarantee a literal `t("dashboard")`
// call gets.
type NavKey = "dashboard" | "leads" | "operations" | "scheduling" | "patients" | "sales" | "users" | "integrations" | "definitions";

interface NavLinkConfig {
  key: NavKey;
  href: string;
  /** Which pathname prefix counts as "on this link" for the active-state
   * highlight — defaults to `href` itself. Definitions needs its own,
   * since its top-level link points at one specific sub-page
   * (`/definitions/stages`, there being no real `/definitions` index
   * route) but should read as active anywhere under `/definitions/*`. */
  activePrefix?: string;
  adminOnly?: boolean;
}

const MAIN_NAV: NavLinkConfig[] = [
  { key: "dashboard", href: "/dashboard" },
  { key: "leads", href: "/leads" },
  { key: "operations", href: "/operations" },
  { key: "scheduling", href: "/scheduling" },
  { key: "patients", href: "/patients" },
  { key: "sales", href: "/reports", adminOnly: true },
  { key: "users", href: "/admin/users", adminOnly: true },
  { key: "integrations", href: "/admin/integrations", adminOnly: true },
  { key: "definitions", href: "/definitions/stages", activePrefix: "/definitions" },
];

function isPathActive(pathname: string | null, href: string): boolean {
  return pathname === href || (pathname?.startsWith(`${href}/`) ?? false);
}

/** Desktop nav item — a sleek bottom-border underline on the active item
 * (modern minimalist CRM styling) instead of a solid pill background.
 * `border-b-2 border-transparent` on every item (not just conditionally
 * added) keeps each link's own height identical whether active or not —
 * an active item that alone gained a border would sit `2px` taller than
 * its neighbors and shift the whole row. */
const NAV_LINK_CLASS = (active: boolean) =>
  `flex-shrink-0 whitespace-nowrap border-b-2 px-0.5 pb-1 pt-1 text-sm font-bold transition ${
    active
      ? "border-gold-400 text-navy-800 dark:text-foreground"
      : "border-transparent text-slate-500 hover:text-navy-800 dark:text-muted-foreground dark:hover:text-foreground"
  }`;

/** A mobile/tablet menu item — a filled rounded row, same style the
 * account menu's own panel items already use. */
const PANEL_ITEM_CLASS = (active: boolean) =>
  `block rounded-xl px-3.5 py-2.5 text-sm font-bold transition ${
    active
      ? "bg-navy-50 text-navy-800 dark:bg-muted dark:text-foreground"
      : "text-slate-600 hover:bg-navy-50 hover:text-navy-800 dark:text-muted-foreground dark:hover:bg-muted dark:hover:text-foreground"
  }`;

function MenuIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 6h16M4 12h16M4 18h16" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

/**
 * Shared click-outside/Escape-to-close behavior for both floating panels
 * in this header (the mobile nav menu and the account menu).
 */
function useDismissiblePanel(open: boolean, onDismiss: () => void) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(e: PointerEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onDismiss();
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onDismiss();
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onDismiss]);

  return ref;
}

/**
 * Below the breakpoint where 8 items can't stay on one line, the desktop
 * `<nav>` (see `AppHeader`'s own `hidden xl:flex`) is replaced by a single
 * hamburger trigger opening every item as one stacked list.
 */
function MobileNavMenu({ items, pathname }: { items: NavLinkConfig[]; pathname: string | null }) {
  const t = useTranslations("Navigation");
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useDismissiblePanel(open, close);

  return (
    <div ref={ref} className="relative xl:hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Menu"
        className="flex h-9 w-9 items-center justify-center rounded-full text-slate-500 transition hover:bg-navy-50 hover:text-navy-800 dark:text-muted-foreground dark:hover:bg-muted dark:hover:text-foreground"
      >
        {open ? <CloseIcon /> : <MenuIcon />}
      </button>
      {open ? (
        <div
          role="menu"
          className="absolute right-0 top-full z-50 mt-2 w-64 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-lux dark:border-border dark:bg-card"
        >
          {items.map((entry) => {
            const active = isPathActive(pathname, entry.activePrefix ?? entry.href);
            return (
              <Link key={entry.key} href={entry.href} role="menuitem" onClick={close} className={PANEL_ITEM_CLASS(active)}>
                {t(entry.key)}
              </Link>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function userInitial(name: string | null | undefined, email: string | null | undefined): string {
  const source = name?.trim() || email?.trim();
  return source ? source[0].toUpperCase() : "?";
}

/**
 * Every utility/account control lives in one right-aligned popup, triggered
 * by a user avatar button. No Radix/shadcn in this project's dependencies
 * (checked: neither `@radix-ui/*` nor a `components.json` exists) — a
 * plain accessible React-state dropdown instead.
 */
function UserMenu() {
  const { data: session } = useSession();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useDismissiblePanel(open, close);
  const t = useTranslations("Navigation");

  const name = session?.user?.name;
  const email = session?.user?.email;

  return (
    <div ref={ref} className="relative flex-shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account menu"
        className="flex h-9 w-9 items-center justify-center rounded-full bg-navy-800 text-xs font-black text-gold-300 transition hover:bg-navy-700"
      >
        {userInitial(name, email)}
      </button>
      {open ? (
        <div
          role="menu"
          className="absolute right-0 top-full z-50 mt-2 w-64 rounded-2xl border border-slate-200 bg-white p-2 shadow-lux dark:border-border dark:bg-card"
        >
          {(name || email) && (
            <div className="border-b border-slate-100 px-3 py-2.5 dark:border-border">
              <p className="m-0 truncate text-sm font-bold text-navy-800 dark:text-foreground">{name || email}</p>
              {name && email ? <p className="m-0 truncate text-xs text-slate-400">{email}</p> : null}
            </div>
          )}

          <div className="flex items-center justify-between gap-2 px-3 py-2.5">
            <LanguageSwitcher />
            <ThemeToggle />
          </div>

          <div className="my-1 border-t border-slate-100 dark:border-border" />

          <Link
            href="/settings"
            role="menuitem"
            onClick={close}
            className="block rounded-xl px-3 py-2.5 text-sm font-bold text-slate-600 transition hover:bg-navy-50 hover:text-navy-800 dark:text-muted-foreground dark:hover:bg-muted dark:hover:text-foreground"
          >
            {t("settings")}
          </Link>
          <button
            type="button"
            role="menuitem"
            onClick={() => signOut({ callbackUrl: "/" })}
            className="block w-full rounded-xl px-3 py-2.5 text-left text-sm font-bold text-red-500 transition hover:bg-red-50"
          >
            {t("logOut")}
          </button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Shared nav for every route under app/(protected) — kept out of
 * components/offer since it's app chrome, not offer-builder logic.
 */
export function AppHeader() {
  const pathname = usePathname();
  const { data: session } = useSession();
  const t = useTranslations("Navigation");
  const isAdmin = session?.user?.role === "ADMIN";

  const visibleNav = MAIN_NAV.filter((entry) => !entry.adminOnly || isAdmin);

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/90 backdrop-blur dark:border-border dark:bg-background/90">
      {/* Three true zones, not two flex-1 zones plus a nav that also
          claimed flex-1 — that third flex-1 (the old bug) grew the nav's
          own box to fill the leftover width, but left-aligned its links
          inside that box instead of centering them, which is what actually
          produced the "links clustered next to the logo, big gap in the
          middle" look. Only the logo (left) and hamburger+account (right)
          zones get `flex-1` now; the nav in between keeps its natural
          width and `justify-center`, so the two equal flex-1 side zones
          push it to true visual center regardless of how wide the logo or
          account controls happen to be. */}
      <div className="mx-auto flex w-full max-w-[1400px] items-center justify-between px-6 py-3.5">
        <div className="flex flex-1 items-center justify-start">
          <Link href="/dashboard" className="flex flex-shrink-0 items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-navy-800 text-[11px] font-black tracking-[.05em] text-gold-300">
              ED
            </span>
            <span className="whitespace-nowrap text-[13px] font-bold uppercase tracking-[.16em] text-navy-800 dark:text-foreground">
              EUROPE DENTAL CLINIC
            </span>
          </Link>
        </div>

        {/* Zone 2 — nav links, centered. `hidden xl:flex`, not `flex-wrap`:
            on any screen that genuinely can't fit all 8 items on one line,
            wrapping to a second row is exactly the "looks terrible" result
            the last header pass fixed — `MobileNavMenu` below is the real
            fallback for that case, not a second nav row. */}
        <nav className="hidden items-center justify-center gap-4 xl:flex">
          {visibleNav.map((entry) => {
            const active = isPathActive(pathname, entry.activePrefix ?? entry.href);
            return (
              <Link key={entry.key} href={entry.href} className={NAV_LINK_CLASS(active)}>
                {t(entry.key)}
              </Link>
            );
          })}
        </nav>

        {/* Zone 3 — below `xl` the nav above is hidden entirely and the
            hamburger takes its place; the account menu is always shown.
            Both live in this one `flex-1 justify-end` zone so they land
            flush right together. */}
        <div className="flex flex-1 items-center justify-end gap-2">
          <MobileNavMenu items={visibleNav} pathname={pathname} />
          <UserMenu />
        </div>
      </div>
    </header>
  );
}
