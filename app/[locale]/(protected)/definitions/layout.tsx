import type { ReactNode } from "react";
import { requireSessionUser } from "@/lib/session";
import { DefinitionsNav, type DefinitionsNavLink } from "@/components/definitions/DefinitionsNav";

const AGENT_LINKS: DefinitionsNavLink[] = [
  { href: "/definitions/stages", label: "Stages" },
  { href: "/definitions/sources", label: "Sources" },
  { href: "/definitions/teams", label: "Teams" },
  { href: "/definitions/countries", label: "Countries" },
  { href: "/definitions/hotels", label: "Hotels" },
  { href: "/definitions/medical-questions", label: "Medical Questions" },
];

const ADMIN_ONLY_LINKS: DefinitionsNavLink[] = [
  { href: "/definitions/services", label: "Services" },
  { href: "/definitions/tags", label: "Tags" },
  { href: "/definitions/doctors", label: "Doctors" },
  { href: "/definitions/hospitals", label: "Hospitals" },
  { href: "/definitions/bank-accounts", label: "Bank Accounts" },
  { href: "/definitions/api-keys", label: "API Keys" },
  { href: "/definitions/merge", label: "Merge Tool" },
];

/**
 * Shared sidebar shell for every /definitions/* page. `next-intl` isn't
 * wired up for these labels — `useTranslations("Navigation")`
 * (AppHeader.tsx) only covers the existing top-level nav's own message
 * keys, and adding 9 new keys across messages/{en,tr}.json is a bigger
 * scope than "assemble these pages" — plain English labels for now, per
 * this task's own explicit fallback.
 *
 * Hiding the ADMIN-only links here is a UI convenience only, same as
 * AppHeader.tsx's own note on its admin-only "Team" link — the real
 * boundary is every Service/Doctor/Hospital action *and* read in
 * app/actions/definitions.ts independently calling `requireAdminUser()`,
 * so a non-admin hitting one of those URLs directly still gets a clean
 * "Forbidden" error, not a page that quietly renders anyway.
 */
export default async function DefinitionsLayout({ children }: { children: ReactNode }) {
  const sessionUser = await requireSessionUser();
  const links = sessionUser.role === "ADMIN" ? [...AGENT_LINKS, ...ADMIN_ONLY_LINKS] : AGENT_LINKS;

  return (
    <main className="mx-auto flex w-full max-w-[1160px] gap-8 px-4 py-12 sm:px-6">
      <DefinitionsNav links={links} />
      <div className="min-w-0 flex-1">{children}</div>
    </main>
  );
}
