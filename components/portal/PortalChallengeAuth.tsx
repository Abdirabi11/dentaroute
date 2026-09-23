"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { verifyPortalChallenge } from "@/app/actions/portal";

export type PortalChallengeKind = "BIRTHDATE" | "PASSPORT_LAST4";

/**
 * Task 4.4, Step 3 — the 2FA-style gate `PortalOfferList` sits behind
 * whenever a token's `challenge` isn't `"NONE"`. Doesn't hold any
 * "verified" state of its own: on a correct answer, `verifyPortalChallenge`
 * (app/actions/portal.ts) sets an HttpOnly `PortalSession` cookie the
 * browser can't read, and `router.refresh()` re-runs the portal page's own
 * server-side session check — this component's only job is collecting the
 * answer and reporting a wrong one, never deciding access itself.
 */
export function PortalChallengeAuth({ token, challenge }: { token: string; challenge: PortalChallengeKind }) {
  const t = useTranslations("Portal");
  const router = useRouter();
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!answer.trim()) return;

    setError(null);
    startTransition(async () => {
      const result = await verifyPortalChallenge({ token, answer });
      if ("error" in result) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <p className="text-sm text-slate-500">
        {challenge === "BIRTHDATE" ? t("challengeIntroBirthDate") : t("challengeIntroPassport")}
      </p>
      <label htmlFor="portal-challenge-answer" className="text-sm font-semibold text-navy-800">
        {challenge === "BIRTHDATE" ? t("challengeBirthDateLabel") : t("challengePassportLabel")}
      </label>
      <input
        id="portal-challenge-answer"
        type={challenge === "BIRTHDATE" ? "date" : "text"}
        value={answer}
        onChange={(e) => setAnswer(e.target.value)}
        disabled={isPending}
        maxLength={challenge === "PASSPORT_LAST4" ? 20 : undefined}
        placeholder={challenge === "PASSPORT_LAST4" ? t("challengePassportPlaceholder") : undefined}
        className="w-full max-w-xs rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25 disabled:cursor-not-allowed disabled:bg-slate-50"
      />
      {error ? <p className="text-xs font-medium text-red-600">{error}</p> : null}
      <button
        type="submit"
        disabled={isPending || !answer.trim()}
        className="w-fit rounded-full bg-navy-800 px-6 py-2.5 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {isPending ? t("challengeVerifying") : t("challengeSubmit")}
      </button>
    </form>
  );
}
