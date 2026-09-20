import { getTranslations } from "next-intl/server";
import { getApiKeys } from "@/app/actions/apikeys";
import { ApiKeysManager } from "./ApiKeysManager";

export const dynamic = "force-dynamic";

/** ADMIN-only — `getApiKeys()` itself calls `requireAdminUser()`, so a
 * non-admin who reaches this URL directly gets a clean "Forbidden" thrown
 * from this Server Component, not a rendered page. */
export default async function ApiKeysPage() {
  const [apiKeys, t] = await Promise.all([getApiKeys(), getTranslations("Definitions")]);

  return (
    <div>
      <div className="mb-6 flex flex-col gap-1">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">{t("eyebrow")}</span>
        <h1 className="m-0 text-2xl font-extrabold tracking-[-.02em] text-navy-800">{t("tabs.apiKeys")}</h1>
        <p className="m-0 max-w-[60ch] text-sm text-slate-500">{t("descriptions.apiKeys")}</p>
      </div>
      <ApiKeysManager data={apiKeys} />
    </div>
  );
}
