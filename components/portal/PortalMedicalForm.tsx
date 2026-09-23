"use client";

import { useEffect, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { submitPortalMedicalHistory } from "@/app/actions/portal";

export interface PortalMedicalQuestion {
  id: string;
  text: string;
  answerType: "YES_NO" | "YES_NO_DETAIL" | "TEXT" | "NUMBER" | "DATE";
  isCritical: boolean;
}

interface AnswerState {
  value: string;
  detail: string;
}

const YES = "yes";
const NO = "no";

/** A per-viewer convenience only (never read back by anyone but this same
 * browser, never a source of truth the server relies on) — a long
 * questionnaire a patient starts on a phone and finishes later must not
 * lose everything typed so far just because the tab closed before the
 * final Submit. Scoped to the token, not the patient, matching how the
 * link itself scopes everything else on this page. */
function draftStorageKey(token: string): string {
  return `portal-medical-draft-${token}`;
}

function loadDraft(token: string): Record<string, AnswerState> {
  try {
    const raw = window.localStorage.getItem(draftStorageKey(token));
    return raw ? (JSON.parse(raw) as Record<string, AnswerState>) : {};
  } catch {
    return {};
  }
}

function saveDraft(token: string, answers: Record<string, AnswerState>): void {
  try {
    window.localStorage.setItem(draftStorageKey(token), JSON.stringify(answers));
  } catch {
    // Private browsing / storage quota / disabled storage — the form still
    // works without it, just without the save-progress convenience.
  }
}

function clearDraft(token: string): void {
  try {
    window.localStorage.removeItem(draftStorageKey(token));
  } catch {
    // See `saveDraft`'s own note.
  }
}

const INPUT_CLASS =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25 disabled:cursor-not-allowed disabled:bg-slate-50";

/**
 * Task 4.4, Step 3 — the Patient Portal's own medical-history intake. The
 * first write UI this app has ever had for `MedicalAnswer` (see
 * lib/services/patients.ts's own note on `submitPortalMedicalAnswers`) —
 * a clinic's questionnaire (Definitions > Medical Questions) previously
 * had no answer UI at all, agent- or patient-facing.
 *
 * `Yes`/`No` answers are stored as the fixed lowercase `"yes"`/`"no"`
 * vocabulary regardless of the portal's own display language, matching the
 * `NEGATIVE_VALUES` check `PatientMedicalTab.tsx` (the CRM-side reader of
 * this same data) already keys off of — a Turkish-language submission must
 * still read as a negative answer to that existing, English-cased check.
 *
 * Calls `router.refresh()` on success rather than lifting "submitted"
 * state up into the (Server Component) portal page — same pattern
 * `ChatInput.tsx`/`PatientMessagesTab.tsx` already use for a Server Action
 * that should flip what the page renders next.
 */
export function PortalMedicalForm({ token, questions }: { token: string; questions: PortalMedicalQuestion[] }) {
  const t = useTranslations("Portal");
  const router = useRouter();
  const [answers, setAnswers] = useState<Record<string, AnswerState>>({});
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [hasRestoredDraft, setHasRestoredDraft] = useState(false);

  // Restore once, on mount — a `useState` lazy initializer can't be used
  // here since `window.localStorage` isn't available during this
  // component's server-rendered first pass, and reading it synchronously
  // during the client's own first (hydrating) render would produce
  // controlled-input `value`s that don't match the server-rendered HTML.
  // The `Promise.resolve().then(...)` defers the `setState` calls out of
  // the effect's own synchronous body — same shape `ChatInput.tsx`'s own
  // `listTemplates().then(setTemplates)` already uses, which avoids the
  // React Compiler's "don't setState synchronously inside an effect" rule
  // for the same reason: a `.then()` continuation isn't part of the
  // effect's synchronous execution, so it can't cascade a same-tick render.
  useEffect(() => {
    void Promise.resolve().then(() => {
      const draft = loadDraft(token);
      if (Object.keys(draft).length > 0) {
        setAnswers(draft);
        setHasRestoredDraft(true);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- token is stable for this component's lifetime
  }, []);

  // Auto-save on every change — this is the "save progress" behavior
  // itself; there is no separate "Save Draft" button to click.
  useEffect(() => {
    if (Object.keys(answers).length > 0) saveDraft(token, answers);
  }, [token, answers]);

  const setAnswerValue = (questionId: string, patch: Partial<AnswerState>) => {
    setAnswers((prev) => {
      const current = prev[questionId] ?? { value: "", detail: "" };
      return { ...prev, [questionId]: { value: patch.value ?? current.value, detail: patch.detail ?? current.detail } };
    });
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const payload: { questionId: string; value: string; detail?: string }[] = [];
    for (const question of questions) {
      const answer = answers[question.id];
      const value = answer?.value.trim();
      if (!value) continue;
      const detail = answer?.detail.trim();
      payload.push({ questionId: question.id, value, detail: detail || undefined });
    }

    if (payload.length === 0) {
      setError(t("medicalFormEmptyError"));
      return;
    }

    startTransition(async () => {
      const result = await submitPortalMedicalHistory({ token, answers: payload });
      if ("error" in result) {
        setError(result.error);
        return;
      }
      clearDraft(token);
      router.refresh();
    });
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      {hasRestoredDraft ? <p className="text-xs font-semibold text-slate-400">{t("medicalFormDraftRestored")}</p> : null}

      {questions.map((question) => (
        <div key={question.id} className="flex flex-col gap-2">
          <label className="text-sm font-semibold text-navy-800">
            {question.text}
            {question.isCritical ? <span className="ml-1 text-red-500">*</span> : null}
          </label>

          {question.answerType === "YES_NO" || question.answerType === "YES_NO_DETAIL" ? (
            <div className="flex gap-2">
              {[YES, NO].map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setAnswerValue(question.id, { value: option })}
                  disabled={isPending}
                  className={`rounded-full border px-4 py-1.5 text-xs font-bold uppercase tracking-[.08em] transition disabled:cursor-not-allowed disabled:opacity-50 ${
                    answers[question.id]?.value === option
                      ? "border-navy-800 bg-navy-800 text-white"
                      : "border-slate-300 text-navy-800 hover:bg-navy-50"
                  }`}
                >
                  {option === YES ? t("yes") : t("no")}
                </button>
              ))}
            </div>
          ) : (
            <input
              type={question.answerType === "NUMBER" ? "number" : question.answerType === "DATE" ? "date" : "text"}
              value={answers[question.id]?.value ?? ""}
              onChange={(e) => setAnswerValue(question.id, { value: e.target.value })}
              disabled={isPending}
              className={INPUT_CLASS}
            />
          )}

          {question.answerType === "YES_NO_DETAIL" && answers[question.id]?.value === YES ? (
            <input
              type="text"
              value={answers[question.id]?.detail ?? ""}
              onChange={(e) => setAnswerValue(question.id, { detail: e.target.value })}
              disabled={isPending}
              placeholder={t("detailsPlaceholder")}
              className={INPUT_CLASS}
            />
          ) : null}
        </div>
      ))}

      {error ? <p className="text-xs font-medium text-red-600">{error}</p> : null}

      <button
        type="submit"
        disabled={isPending}
        className="w-fit rounded-full bg-navy-800 px-6 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {isPending ? t("submittingMedicalHistory") : t("submitMedicalHistory")}
      </button>
    </form>
  );
}
