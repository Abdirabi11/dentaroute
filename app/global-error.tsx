"use client";

import { useEffect } from "react";
import "./globals.css";

/**
 * SAAS-05: catches an error thrown by the root layout itself
 * (app/layout.tsx) — the one place app/error.tsx can't reach, since that
 * boundary lives *inside* the layout it would need to catch. Because this
 * replaces the root layout entirely when it renders, it has to define its
 * own `<html>`/`<body>` and import global styles itself — nothing from
 * app/layout.tsx (fonts, `ThemeProvider`, `SessionProviderWrapper`) is
 * available here, and deliberately isn't relied on: if the crash
 * originated in one of those providers, re-wrapping this page in the same
 * provider would risk taking down the fallback page too. `bg-background`/
 * `text-foreground` etc. still work (their CSS variables are defined in
 * the `globals.css` imported above, independent of any React provider) —
 * this page just can't react to an explicit in-app theme toggle, only the
 * OS-level `prefers-color-scheme`, since that toggle's own script never
 * runs on this separate document.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // TODO(SAAS-05): once `@sentry/nextjs` is installed and initialized,
    // report here with `Sentry.captureException(error)` — this is the most
    // severe class of error this app can hit (the root layout itself
    // failed to render), so it should be the highest-priority alert of the
    // three error boundaries in this app.
    console.error("Unhandled error in the root layout:", error);
  }, [error]);

  return (
    <html lang="en">
      <body className="m-0 min-h-screen bg-background antialiased">
        <main className="flex min-h-screen flex-col items-center justify-center gap-5 px-4 text-center">
          <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">Something went wrong</span>
          <h1 className="m-0 max-w-[24ch] text-2xl font-extrabold tracking-[-.01em] text-foreground [text-wrap:balance]">
            We encountered an unexpected issue.
          </h1>
          <p className="max-w-[52ch] text-sm text-muted-foreground">
            The application failed to load. Try again, and if it keeps happening, let your clinic admin know.
          </p>
          <button
            type="button"
            onClick={() => reset()}
            className="mt-1 rounded-full bg-navy-800 px-6 py-3 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300"
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
