import { getServerSession } from "next-auth";
import { getTranslations } from "next-intl/server";
import { authOptions } from "@/lib/auth";
import { getClinicSettings } from "@/app/actions/settings";
import { ClinicSettingsForm } from "@/components/settings/ClinicSettingsForm";
import { DataExportButton } from "@/components/settings/DataExportButton";

// SAAS-04: settings now live in Postgres (`Clinic`), shared by every agent
// at this clinic — never statically prerendered, same reasoning as every
// other page here that reads live per-request data.
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const session = await getServerSession(authOptions);
  const [settings, t] = await Promise.all([getClinicSettings(), getTranslations("Settings")]);
  const isAdmin = session?.user?.role === "ADMIN";

  // Deliberately kept in English regardless of UI locale: this illustrates
  // the literal text an offer's own PDF cover page renders, which follows
  // that offer's own `pdfLocale` (chosen per offer, independent of the
  // agent's CRM UI language — see lib/store/offer-store.ts's own note) —
  // translating just this example into the CRM's UI language would show
  // an admin a preview that doesn't match what any real PDF actually says.
  const example = `Prepared by ${settings.agentName}${
    settings.doctorName ? ` for ${settings.doctorName.startsWith("Dr.") ? "" : "Dr. "}${settings.doctorName}` : ""
  }`;

  return (
    <main className="mx-auto w-full max-w-[640px] px-4 py-12 sm:px-6">
      <div className="rounded-4xl bg-white p-8 shadow-card sm:p-10">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">{t("kicker")}</span>
        <h1 className="m-0 mt-2 text-2xl font-extrabold tracking-[-.01em] text-navy-800">{t("title")}</h1>
        <p className="mt-2 max-w-[52ch] text-sm text-slate-500 [text-wrap:pretty]">{t("description", { example })}</p>

        <ClinicSettingsForm initialSettings={settings} isAdmin={isAdmin} />
      </div>

      {isAdmin ? (
        <div className="mt-8 rounded-4xl bg-white p-8 shadow-card sm:p-10">
          <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">{t("exportKicker")}</span>
          <h2 className="m-0 mt-2 text-xl font-extrabold tracking-[-.01em] text-navy-800">{t("exportTitle")}</h2>
          <p className="mt-2 max-w-[52ch] text-sm text-slate-500 [text-wrap:pretty]">{t("exportDescription")}</p>
          <div className="mt-6">
            <DataExportButton />
          </div>
        </div>
      ) : null}
    </main>
  );
}
