import { notFound } from "next/navigation";
import { cookies } from "next/headers";
import { getLocale, getTranslations } from "next-intl/server";
import { verifyPortalToken, getValidPortalSession } from "@/lib/services/portal-auth";
import { getPortalPatientView } from "@/lib/services/portal";
import { PortalMedicalForm, type PortalMedicalQuestion } from "@/components/portal/PortalMedicalForm";
import { PortalOfferList } from "@/components/portal/PortalOfferList";
import { PortalChallengeAuth, type PortalChallengeKind } from "@/components/portal/PortalChallengeAuth";

export const dynamic = "force-dynamic";

const PORTAL_SESSION_COOKIE = "portal_session";

interface PortalPageProps {
  params: Promise<{ token: string }>;
}

/**
 * Task 4.3 / 4.4 — the public-facing Patient Portal. Deliberately OUTSIDE
 * `app/[locale]/(protected)/`: a patient opening this link has no CRM
 * session cookie at all, so this route must never sit behind proxy.ts's
 * `PROTECTED_PATH_PREFIXES` auth gate — `/portal` isn't listed there, so
 * every request here falls straight through to `intlMiddleware`, same as
 * `/login`. The token itself — verified fresh on every request, never
 * cached across requests — is the primary access control; a
 * `PLAN_REVIEW`/`BOTH`-purpose token with a `challenge` set adds a second,
 * session-backed layer on top of it before the plans section renders at
 * all (see `getValidPortalSession`'s own note on why this is re-checked
 * here as well as inside `submitPlanDecision`).
 */
export default async function PortalPage({ params }: PortalPageProps) {
  const { token } = await params;
  const [t, locale] = await Promise.all([getTranslations("Portal"), getLocale()]);

  const verified = await verifyPortalToken(token);
  if (!verified) notFound();

  const patient = await getPortalPatientView(verified.patientId);
  if (!patient) notFound();

  const showQuestionnaire = verified.purpose === "QUESTIONNAIRE" || verified.purpose === "BOTH";
  // Plan review always requires the second factor: a token without a
  // challenge never shows plans, whatever its purpose says.
  const showPlanReview = (verified.purpose === "PLAN_REVIEW" || verified.purpose === "BOTH") && verified.challenge !== "NONE";

  let hasValidSession = false;
  if (showPlanReview) {
    const cookieStore = await cookies();
    const sessionId = cookieStore.get(PORTAL_SESSION_COOKIE)?.value;
    hasValidSession = sessionId ? await getValidPortalSession(sessionId, verified.tokenId, verified.patientId) : false;
  }

  // Once submitted at all, the questionnaire is considered complete —
  // this app has no concept yet of a patient revising individual answers,
  // and a patient legitimately leaving an optional (non-critical) question
  // blank must not re-show the form forever waiting for every single one.
  const hasCompletedMedicalHistory = patient.answers.length > 0;
  const medicalQuestions: PortalMedicalQuestion[] = patient.medicalQuestions.map((question) => ({
    id: question.id,
    text: locale === "tr" && question.textTr ? question.textTr : question.textEn,
    answerType: question.answerType,
    isCritical: question.isCritical,
  }));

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

        {showPlanReview ? (
          <div className="rounded-4xl bg-white p-6 shadow-card sm:p-8">
            <h2 className="text-sm font-bold uppercase tracking-[.14em] text-navy-800">{t("plansHeading")}</h2>
            <div className="mt-4">
              {hasValidSession ? (
                <PortalOfferList
                  token={token}
                  plans={patient.treatmentPlans.map((plan) => ({
                    id: plan.id,
                    title: plan.title,
                    status: plan.status,
                    currency: plan.currency,
                    totalMinor: plan.totalMinor,
                  }))}
                />
              ) : (
                <PortalChallengeAuth token={token} challenge={verified.challenge as PortalChallengeKind} />
              )}
            </div>
          </div>
        ) : null}

        {showQuestionnaire ? (
          <div className="rounded-4xl bg-white p-6 shadow-card sm:p-8">
            <h2 className="text-sm font-bold uppercase tracking-[.14em] text-navy-800">{t("medicalHistoryHeading")}</h2>

            {hasCompletedMedicalHistory ? (
              <p className="mt-3 text-sm text-slate-500">{t("medicalHistoryOnFile", { count: patient.answers.length })}</p>
            ) : medicalQuestions.length > 0 ? (
              <div className="mt-4">
                <PortalMedicalForm token={token} questions={medicalQuestions} />
              </div>
            ) : (
              <p className="mt-3 text-sm text-slate-500">{t("medicalHistoryEmptyState")}</p>
            )}
          </div>
        ) : null}
      </div>
    </main>
  );
}
