import { getTranslations } from "next-intl/server";
import { getBankAccounts } from "@/app/actions/bank-accounts";
import { BankAccountsManager } from "./BankAccountsManager";

export const dynamic = "force-dynamic";

/** ADMIN-only — `getBankAccounts()` itself calls `requireAdminUser()`, so a
 * non-admin who reaches this URL directly gets a clean "Forbidden" thrown
 * from this Server Component, not a rendered page. */
export default async function BankAccountsPage() {
  const [bankAccounts, t] = await Promise.all([getBankAccounts(), getTranslations("Definitions")]);

  return (
    <div>
      <div className="mb-6 flex flex-col gap-1">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">{t("eyebrow")}</span>
        <h1 className="m-0 text-2xl font-extrabold tracking-[-.02em] text-navy-800">{t("tabs.bankAccounts")}</h1>
        <p className="m-0 max-w-[60ch] text-sm text-slate-500">{t("descriptions.bankAccounts")}</p>
      </div>
      <BankAccountsManager data={bankAccounts} />
    </div>
  );
}
