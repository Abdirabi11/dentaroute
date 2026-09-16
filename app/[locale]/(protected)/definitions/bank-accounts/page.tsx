import { getBankAccounts } from "@/app/actions/bank-accounts";
import { BankAccountsManager } from "./BankAccountsManager";

export const dynamic = "force-dynamic";

/** ADMIN-only — `getBankAccounts()` itself calls `requireAdminUser()`, so a
 * non-admin who reaches this URL directly gets a clean "Forbidden" thrown
 * from this Server Component, not a rendered page. */
export default async function BankAccountsPage() {
  const bankAccounts = await getBankAccounts();

  return (
    <div>
      <div className="mb-6 flex flex-col gap-1">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">Definitions</span>
        <h1 className="m-0 text-2xl font-extrabold tracking-[-.02em] text-navy-800">Bank Accounts</h1>
        <p className="m-0 max-w-[60ch] text-sm text-slate-500">Payment accounts a treatment plan can be linked to.</p>
      </div>
      <BankAccountsManager data={bankAccounts} />
    </div>
  );
}
