import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { getTranslations } from "next-intl/server";
import { Camera, Database, Mail, MessageCircle, Megaphone, Search, Smartphone, Zap } from "lucide-react";
import { authOptions } from "@/lib/auth";
import { requireAdminUser } from "@/lib/session";
import { IntegrationCard, type IntegrationDef } from "@/components/admin/IntegrationCard";

/**
 * The catalog itself — static today (no `AdAccount`/provider-config table
 * backs this list yet; Meta's own connection still has no UI, per
 * lib/ingestion/meta-adapter.ts's own note). `Facebook`/`Instagram` aren't
 * real exports of `lucide-react` (checked directly against this project's
 * installed version — the library dropped brand/logo icons some time ago,
 * keeping only generic ones) despite being named in this task's own spec,
 * so each card below uses the closest generic icon instead: a megaphone
 * for ad-lead capture, a camera for Instagram's own photo-first identity,
 * a magnifying glass for Google's search-ads product, `Zap` for Zapier
 * (a real, literal match).
 */
/** `key` doubles as the `t("items.X.*")` lookup key below — camelCase to
 * match the message namespace's own key style, not the kebab-case `key`
 * values this array originally used (kept only where they still matter,
 * e.g. React's own `key` prop and `IntegrationCard`'s no other identity). */
const INTEGRATION_CONFIG = [
  { key: "facebook-leads", messageKey: "facebookLeads", icon: Megaphone, status: "active", href: "/admin/import" },
  { key: "whatsapp", messageKey: "whatsapp", icon: MessageCircle, status: "active", href: "/admin/messages" },
  { key: "data-import", messageKey: "dataImport", icon: Database, status: "active", href: "/admin/import" },
  { key: "instagram", messageKey: "instagram", icon: Camera, status: "comingSoon" },
  { key: "google-ads", messageKey: "googleAds", icon: Search, status: "comingSoon" },
  { key: "sms-netgsm", messageKey: "smsNetgsm", icon: Smartphone, status: "comingSoon" },
  { key: "mailchimp", messageKey: "mailchimp", icon: Mail, status: "comingSoon" },
  { key: "zapier", messageKey: "zapier", icon: Zap, status: "comingSoon" },
] as const;

// Never statically prerendered — same reasoning every other admin page in
// this app already gives, even though this particular page has no live
// per-request data yet: a static-config integration catalog is still an
// ADMIN-only view, and this keeps it consistent with the rest of /admin
// rather than being the one page here that behaves differently.
export const dynamic = "force-dynamic";

/**
 * Task (Integrations Hub) — an app-store-style grid replacing the header's
 * old Integrations dropdown. Same three-layer defense-in-depth every other
 * `/admin` page already has: `proxy.ts`'s `/admin` prefix (already covers
 * `/admin/integrations`, no change needed there), the page-level session
 * redirect below (friendly UX — an agent hitting this URL directly lands
 * back on `/dashboard`, not a raw thrown error), and `requireAdminUser()`
 * itself as the actually-enforced boundary.
 */
export default async function IntegrationsHubPage() {
  const session = await getServerSession(authOptions);
  if (session?.user?.role !== "ADMIN") {
    redirect("/dashboard");
  }
  const [, t] = await Promise.all([requireAdminUser(), getTranslations("Integrations")]);

  const integrations: IntegrationDef[] = INTEGRATION_CONFIG.map((integration) => ({
    key: integration.key,
    name: t(`items.${integration.messageKey}.name`),
    description: t(`items.${integration.messageKey}.description`),
    icon: integration.icon,
    status: integration.status,
    href: "href" in integration ? integration.href : undefined,
  }));

  return (
    <main className="mx-auto w-full max-w-[1240px] px-4 py-12 sm:px-6">
      <div className="mb-8 flex flex-col gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">{t("kicker")}</span>
        <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800 dark:text-foreground">{t("title")}</h1>
        <p className="m-0 max-w-[60ch] text-sm text-slate-500 [text-wrap:pretty] dark:text-muted-foreground">{t("description")}</p>
      </div>

      <div className="grid grid-cols-2 gap-5 md:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6">
        {integrations.map((integration) => (
          <IntegrationCard key={integration.key} integration={integration} />
        ))}
      </div>
    </main>
  );
}
