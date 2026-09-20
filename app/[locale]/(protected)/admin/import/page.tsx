import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { getTranslations } from "next-intl/server";
import { authOptions } from "@/lib/auth";
import { getImportProgress } from "@/app/actions/import";
import { ImportBatchPanel } from "@/components/admin/ImportBatchPanel";

// Always the current batch's live progress — never statically prerendered.
export const dynamic = "force-dynamic";

/**
 * Defense in depth: `proxy.ts`'s `/admin` prefix already keeps non-admins
 * off this page, and `getImportProgress()` (app/actions/import.ts)
 * independently throws unless the *current* session is ADMIN. Same
 * third, page-level check `AdminUsersPage` already established.
 */
export default async function AdminImportPage() {
  const session = await getServerSession(authOptions);
  if (session?.user?.role !== "ADMIN") {
    redirect("/dashboard");
  }

  const [progress, t] = await Promise.all([getImportProgress(), getTranslations("Import")]);

  return (
    <main className="mx-auto w-full max-w-[1160px] px-4 py-12 sm:px-6">
      <div className="mb-8 flex flex-col gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">{t("kicker")}</span>
        <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800">{t("title")}</h1>
        <p className="m-0 max-w-[60ch] text-sm text-slate-500 [text-wrap:pretty]">{t("description")}</p>
      </div>

      <ImportBatchPanel initialProgress={progress} />
    </main>
  );
}
