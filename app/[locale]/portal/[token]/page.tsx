import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { verifyPortalToken } from "@/lib/services/portal-auth";
import { getPortalPatientView } from "@/lib/services/portal";
import { formatMinor } from "@/lib/pricing";
import type { Currency } from "@/lib/types";

export const dynamic = "force-dynamic";

interface PortalPageProps {
  params: Promise<{ token: string }>;
}

/**
 * Task 4.3, Step 3 — the public-facing Patient Portal. Deliberately OUTSIDE
 * `app/[locale]/(protected)/`: a patient opening this link has no CRM
 * session cookie at all, so this route must never sit behind proxy.ts's
 * `PROTECTED_PATH_PREFIXES` auth gate — `/portal` isn't listed there, so
 * every request here falls straight through to `intlMiddleware`, same as
 * `/login`. The token itself — verified fresh on every request, never
 * cached across requests — is the only access control this page has.
 */
export default async function PortalPage({ params }: PortalPageProps) {
  const { token } = await params;
  const t = await getTranslations("Portal");
  const planStatus = await getTranslations("PlanStatus");

  const patientId = await verifyPortalToken(token);
  if (!patientId) notFound();

  const patient = await getPortalPatientView(patientId);
  if (!patient) notFound();

  return (
    <main className="min-h-screen bg-[radial-gradient(ellipse_at_60%_20%,#1B3B63,#071427)] px-4 py-12 sm:py-16">
      <div className="mx-auto flex w-full max-w-lg flex-col gap-4">
        <div className="rounded-4xl bg-white p-6 shadow-card sm:p-8">
          <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-500">{t("kicker")}</span>
          <h1 className="mt-2 text-2xl font-extrabold tracking-[-.02em] text-navy-800 sm:text-3xl">
            {t("welcome", { firstName: patient.firstName })}
          </h1>
          <p className="mt-2 text-sm text-slate-500">{t("subtitle")}</p>
        </div>

        <div className="rounded-4xl bg-white p-6 shadow-card sm:p-8">
          <h2 className="text-sm font-bold uppercase tracking-[.14em] text-navy-800">{t("plansHeading")}</h2>

          {patient.treatmentPlans.length === 0 ? (
            <p className="mt-3 text-sm text-slate-400">{t("plansEmptyState")}</p>
          ) : (
            <ul className="mt-4 flex flex-col gap-2">
              {patient.treatmentPlans.map((plan) => (
                <li key={plan.id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-4 py-3">
                  <div className="flex flex-col">
                    <span className="text-sm font-bold text-navy-800">{plan.title}</span>
                    <span className="text-xs text-slate-400">{planStatus(plan.status)}</span>
                  </div>
                  <span className="shrink-0 text-sm font-extrabold text-navy-800 tabular-nums">
                    {formatMinor(plan.totalMinor, plan.currency as Currency)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-4xl bg-white p-6 shadow-card sm:p-8">
          <h2 className="text-sm font-bold uppercase tracking-[.14em] text-navy-800">{t("medicalHistoryHeading")}</h2>
          <p className="mt-3 text-sm text-slate-500">
            {patient.answers.length > 0 ? t("medicalHistoryOnFile", { count: patient.answers.length }) : t("medicalHistoryEmptyState")}
          </p>
        </div>
      </div>
    </main>
  );
}
