import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { findPatientMatches, getLeadById } from "@/app/actions/leads";
import { ConvertManager } from "@/components/leads/ConvertManager";

export const dynamic = "force-dynamic";

interface ConvertLeadPageProps {
  params: Promise<{ id: string }>;
}

const BACK_LINK = "text-xs font-bold uppercase tracking-[.12em] text-slate-400 transition hover:text-navy-800";

export default async function ConvertLeadPage({ params }: ConvertLeadPageProps) {
  const { id } = await params;
  const t = await getTranslations("Leads");
  const lead = await getLeadById(id);
  if (!lead) notFound();

  // A Lead converts exactly once (`Lead.patientId`, set by `convertLead` —
  // see lib/services/leads.ts) — this page's whole job is choosing *how*
  // that happens, so an already-converted lead has nothing left to do here
  // beyond pointing back to what it already became.
  if (lead.patient) {
    return (
      <main className="mx-auto w-full max-w-2xl px-4 py-12 sm:px-6">
        <Link href={`/leads/${id}`} className={BACK_LINK}>
          {t("convert.backToLead")}
        </Link>
        <div className="mt-6 rounded-3xl bg-white p-8 shadow-card">
          <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">{t("kicker")}</span>
          <h1 className="m-0 mt-1 text-2xl font-extrabold text-navy-800">{t("convert.alreadyConvertedTitle")}</h1>
          <p className="mt-2 text-sm text-slate-500">
            {t.rich("convert.alreadyConvertedMessage", {
              name: lead.patient.fullName,
              b: (chunks) => <span className="font-semibold text-navy-800">{chunks}</span>,
            })}
          </p>
          <Link
            href={`/patients/${lead.patient.id}`}
            className="mt-4 inline-block rounded-full bg-navy-800 px-5 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300"
          >
            {t("convert.goToPatientRecord")}
          </Link>
        </div>
      </main>
    );
  }

  const matches = await findPatientMatches(id);

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
      <Link href={`/leads/${id}`} className={BACK_LINK}>
        {t("convert.backToLead")}
      </Link>

      <div className="mt-4 mb-6 flex flex-col gap-1">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">{t("kicker")}</span>
        <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800">{t("convert.pageTitle")}</h1>
        <p className="m-0 text-sm font-semibold text-slate-500">
          {lead.fullName || t("detail.unnamedLead")} &middot; {lead.phoneRaw}
        </p>
      </div>

      <ConvertManager lead={lead} matches={matches} />
    </main>
  );
}
