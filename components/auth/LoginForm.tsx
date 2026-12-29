"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { getSession, signIn } from "next-auth/react";
import { useTranslations } from "next-intl";
import { DEMO_EMAIL, DEMO_PASSWORD } from "@/lib/demo";
import { homePathFor } from "@/lib/home-path";

function DiamondMark() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
      <path d="M12 3 4 9l8 12 8-12-8-6Z" />
      <path d="M4 9h16" />
      <path d="M12 3 9 9l3 12 3-12-3-6" />
    </svg>
  );
}

const FIELD_LABEL = "text-[10px] font-bold uppercase tracking-[.18em] text-slate-400";
const FIELD_INPUT =
  "rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25";

export function LoginForm() {
  const router = useRouter();
  const t = useTranslations("Login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    const result = await signIn("credentials", { email, password, redirect: false });

    setIsSubmitting(false);
    if (!result || result.error) {
      setError("Invalid email or password.");
      return;
    }
    // Owners land on the Traffic Light Board, agents on the Dashboard.
    const session = await getSession();
    router.push(homePathFor(session?.user?.role));
    router.refresh();
  };

  const fillDemoCredentials = () => {
    setEmail(DEMO_EMAIL);
    setPassword(DEMO_PASSWORD);
    setError(null);
  };

  return (
    <div className="w-full max-w-[420px] rounded-4xl bg-white p-9 shadow-lux sm:p-10">
      <div className="flex flex-col items-center gap-3 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-[18px] border border-gold-400/50 bg-[linear-gradient(160deg,rgba(200,169,106,.22),rgba(200,169,106,.04))] text-gold-400">
          <DiamondMark />
        </span>
        <h1 className="m-0 text-xl font-extrabold tracking-[-.01em] text-navy-800">Sign in to Europe Dental Clinic</h1>
        <p className="m-0 text-sm text-slate-500">Access your treatment plan workspace.</p>
      </div>

      <form onSubmit={handleSubmit} className="mt-8 flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="email" className={FIELD_LABEL}>
            Email
          </label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={FIELD_INPUT}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="password" className={FIELD_LABEL}>
            Password
          </label>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={FIELD_INPUT}
          />
        </div>

        {error ? <p className="text-xs font-medium text-red-600">{error}</p> : null}

        <button
          type="submit"
          disabled={isSubmitting}
          className="mt-2 rounded-full bg-navy-800 px-6 py-3 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300 disabled:opacity-50"
        >
          {isSubmitting ? "Signing in…" : "Sign In"}
        </button>
      </form>

      <div className="mt-6 flex flex-col items-center gap-2 border-t border-slate-100 pt-5 text-center">
        <button
          type="button"
          onClick={fillDemoCredentials}
          disabled={isSubmitting}
          className="rounded-full border border-navy-800/20 px-5 py-2 text-[11px] font-bold uppercase tracking-[.1em] text-navy-800 transition hover:bg-navy-50 disabled:opacity-50"
        >
          {t("demoButton")}
        </button>
        <p className="m-0 text-xs text-slate-400">{t("demoHint")}</p>
      </div>
    </div>
  );
}
