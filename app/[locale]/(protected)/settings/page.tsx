import { getServerSession } from "next-auth";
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
  const settings = await getClinicSettings();
  const isAdmin = session?.user?.role === "ADMIN";

  return (
    <main className="mx-auto w-full max-w-[640px] px-4 py-12 sm:px-6">
      <div className="rounded-4xl bg-white p-8 shadow-card sm:p-10">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">Clinic Settings</span>
        <h1 className="m-0 mt-2 text-2xl font-extrabold tracking-[-.01em] text-navy-800">Clinic Identity &amp; Cover Page</h1>
        <p className="mt-2 max-w-[52ch] text-sm text-slate-500 [text-wrap:pretty]">
          Shared by every agent at this clinic — shown on every generated offer&apos;s cover page, e.g. &ldquo;Prepared by{" "}
          {settings.agentName}
          {settings.doctorName
            ? ` for ${settings.doctorName.startsWith("Dr.") ? "" : "Dr. "}${settings.doctorName}`
            : ""}
          &rdquo;.
        </p>

        <ClinicSettingsForm initialSettings={settings} isAdmin={isAdmin} />
      </div>

      {isAdmin ? (
        <div className="mt-8 rounded-4xl bg-white p-8 shadow-card sm:p-10">
          <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">Data Export</span>
          <h2 className="m-0 mt-2 text-xl font-extrabold tracking-[-.01em] text-navy-800">Export Clinic Data</h2>
          <p className="mt-2 max-w-[52ch] text-sm text-slate-500 [text-wrap:pretty]">
            Download every patient, treatment plan, and staff record tied to this clinic as a single JSON file.
          </p>
          <div className="mt-6">
            <DataExportButton />
          </div>
        </div>
      ) : null}
    </main>
  );
}
