import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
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
const INTEGRATIONS: IntegrationDef[] = [
  {
    key: "facebook-leads",
    name: "Facebook Leads",
    description: "Meta lead ads ingestion",
    icon: Megaphone,
    status: "active",
    href: "/admin/import",
  },
  {
    key: "whatsapp",
    name: "WhatsApp",
    description: "Message archive & audit",
    icon: MessageCircle,
    status: "active",
    href: "/admin/messages",
  },
  {
    key: "data-import",
    name: "Data Import",
    description: "Legacy CRM migration",
    icon: Database,
    status: "active",
    href: "/admin/import",
  },
  { key: "instagram", name: "Instagram", description: "DM lead capture", icon: Camera, status: "comingSoon" },
  { key: "google-ads", name: "Google Ads", description: "Search lead ingestion", icon: Search, status: "comingSoon" },
  { key: "sms-netgsm", name: "SMS / NetGsm", description: "Outbound SMS campaigns", icon: Smartphone, status: "comingSoon" },
  { key: "mailchimp", name: "Mailchimp", description: "Email campaign sync", icon: Mail, status: "comingSoon" },
  { key: "zapier", name: "Zapier", description: "Custom workflow automation", icon: Zap, status: "comingSoon" },
];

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
  await requireAdminUser();

  return (
    <main className="mx-auto w-full max-w-[1240px] px-4 py-12 sm:px-6">
      <div className="mb-8 flex flex-col gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">Clinic Administration</span>
        <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800 dark:text-foreground">Integrations</h1>
        <p className="m-0 max-w-[60ch] text-sm text-slate-500 [text-wrap:pretty] dark:text-muted-foreground">
          Connect other apps to use in one place!
        </p>
      </div>

      <div className="grid grid-cols-2 gap-5 md:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6">
        {INTEGRATIONS.map((integration) => (
          <IntegrationCard key={integration.key} integration={integration} />
        ))}
      </div>
    </main>
  );
}
