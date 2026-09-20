"use client";

import { useTranslations } from "next-intl";
import type { PatientMedicalAnswerDto } from "@/app/actions/patients";

// "No"-shaped values that should never surface a critical flag on their
// own, even when the underlying question `isCritical`. Case-insensitive —
// there is no established answer-value vocabulary yet (nothing in this app
// writes a `MedicalAnswer` today; the questionnaire's own answer UI is a
// future task), so this reads defensively rather than assuming one exact
// casing/spelling.
const NEGATIVE_VALUES = new Set(["no", "false", "none", "n/a", "na"]);

/** A critical question is only flagged once it actually has an answer that
 * isn't a plain "no" — an unanswered critical question is a completeness
 * gap (already surfaced by `completeness`'s own 15-point medical-answers
 * weight), not a clinical alert. */
function isCriticalFlag(answer: PatientMedicalAnswerDto): boolean {
  if (!answer.question.isCritical) return false;
  const value = answer.value?.trim().toLowerCase();
  return Boolean(value) && !NEGATIVE_VALUES.has(value!);
}

/**
 * Task 3.1d, Tab 4 — the questionnaire. Critical flags (allergy, blood
 * thinners, anticoagulants, etc. — whatever the clinic has marked
 * `isCritical` in Definitions > Medical Questions) surface first, in a
 * dedicated red banner, exactly as the task calls for — "highlight them
 * visually at the top of the tab" — before the full answer list below.
 */
export function PatientMedicalTab({ answers }: { answers: PatientMedicalAnswerDto[] }) {
  const t = useTranslations("Patients");
  const criticalFlags = answers.filter(isCriticalFlag);

  if (answers.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
        <span className="text-sm font-semibold text-slate-500">{t("medical.emptyState")}</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {criticalFlags.length > 0 ? (
        <div className="flex flex-col gap-2 rounded-3xl border border-red-200 bg-red-50 p-5">
          <span className="text-xs font-bold uppercase tracking-[.14em] text-red-600">
            ⚠ {t("medical.criticalFlagsLabel", { count: criticalFlags.length })}
          </span>
          <ul className="flex flex-col gap-1">
            {criticalFlags.map((flag) => (
              <li key={flag.id} className="text-sm font-semibold text-red-700">
                {flag.question.textEn}: <span className="font-bold">{flag.value}</span>
                {flag.detail ? <span className="font-normal text-red-600"> — {flag.detail}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="flex flex-col gap-2 rounded-3xl bg-white p-6 shadow-card">
        <ul className="flex flex-col gap-2">
          {answers.map((answer) => (
            <li key={answer.id} className="flex flex-col gap-0.5 border-b border-slate-100 pb-3 last:border-0 last:pb-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-navy-800">{answer.question.textEn}</span>
                {answer.question.isCritical ? (
                  <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[.08em] text-red-600">
                    {t("medical.criticalBadge")}
                  </span>
                ) : null}
              </div>
              <span className="text-sm text-slate-600">
                {answer.value || "—"}
                {answer.detail ? <span className="text-slate-400"> — {answer.detail}</span> : null}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
