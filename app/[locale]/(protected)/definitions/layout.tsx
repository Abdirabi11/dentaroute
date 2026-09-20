import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { requireSessionUser } from "@/lib/session";
import { DefinitionsNav, type DefinitionsNavLink } from "@/components/definitions/DefinitionsNav";

/**
 * Shared sidebar shell for every /definitions/* page. Labels come from the
 * `Definitions.tabs` namespace (messages/{en,tr}.json), resolved here with
 * `getTranslations` (a Server Component) and passed down as already-
 * translated strings — `DefinitionsNavLink.label` stays a plain string, so
 * `DefinitionsNav.tsx` (a Client Component) needs no interface change to
 * receive them.
 *
 * Hiding the ADMIN-only links here is a UI convenience only, same as
 * AppHeader.tsx's own note on its admin-only "Team" link — the real
 * boundary is every Service/Doctor/Hospital action *and* read in
 * app/actions/definitions.ts independently calling `requireAdminUser()`,
 * so a non-admin hitting one of those URLs directly still gets a clean
 * "Forbidden" error, not a page that quietly renders anyway.
 */
export default async function DefinitionsLayout({ children }: { children: ReactNode }) {
  const [sessionUser, t] = await Promise.all([requireSessionUser(), getTranslations("Definitions")]);

  const agentLinks: DefinitionsNavLink[] = [
    { href: "/definitions/stages", label: t("tabs.stages") },
    { href: "/definitions/sources", label: t("tabs.sources") },
    { href: "/definitions/teams", label: t("tabs.teams") },
    { href: "/definitions/countries", label: t("tabs.countries") },
    { href: "/definitions/hotels", label: t("tabs.hotels") },
    { href: "/definitions/medical-questions", label: t("tabs.medicalQuestions") },
  ];

  const adminOnlyLinks: DefinitionsNavLink[] = [
    { href: "/definitions/services", label: t("tabs.services") },
    { href: "/definitions/tags", label: t("tabs.tags") },
    { href: "/definitions/doctors", label: t("tabs.doctors") },
    { href: "/definitions/hospitals", label: t("tabs.hospitals") },
    { href: "/definitions/bank-accounts", label: t("tabs.bankAccounts") },
    { href: "/definitions/api-keys", label: t("tabs.apiKeys") },
    { href: "/definitions/merge", label: t("tabs.mergeTool") },
  ];

  const links = sessionUser.role === "ADMIN" ? [...agentLinks, ...adminOnlyLinks] : agentLinks;

  return (
    <main className="mx-auto flex w-full max-w-[1160px] gap-8 px-4 py-12 sm:px-6">
      <DefinitionsNav links={links} />
      <div className="min-w-0 flex-1">{children}</div>
    </main>
  );
}
