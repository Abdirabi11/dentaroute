import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { getTranslations } from "next-intl/server";
import { authOptions } from "@/lib/auth";
import { listTemplates } from "@/app/actions/templates";
import { MessagesAdminTabs } from "@/components/messages/MessagesAdminTabs";
import { TemplatesTable } from "./TemplatesTable";

export const dynamic = "force-dynamic";

/**
 * Task 4.2, Step 3 — the WhatsApp Template Manager. Same third, page-level
 * admin check every other `/admin/*` page in this app repeats (defense in
 * depth over `proxy.ts`'s own `/admin` prefix gate — see `AdminMessagesPage`'s
 * own note), and `listTemplates` (app/actions/templates.ts) independently
 * scopes to the current session's `clinicId` regardless.
 */
export default async function MessageTemplatesPage() {
  const session = await getServerSession(authOptions);
  if (session?.user?.role !== "ADMIN") {
    redirect("/dashboard");
  }

  const t = await getTranslations("TemplatesAdmin");
  const templates = await listTemplates();

  return (
    <main className="mx-auto w-full max-w-[1240px] px-4 py-12 sm:px-6">
      <div className="mb-8 flex flex-col gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">{t("kicker")}</span>
        <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800">{t("title")}</h1>
        <p className="m-0 max-w-[60ch] text-sm text-slate-500 [text-wrap:pretty]">{t("description")}</p>
      </div>

      <MessagesAdminTabs />

      <TemplatesTable templates={templates} />
    </main>
  );
}
