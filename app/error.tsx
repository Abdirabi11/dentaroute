"use client";

import { useEffect } from "react";
import Link from "next/link";

/**
 * SAAS-05: catches a render/data error anywhere under a route segment (any
 * page/layout below this one in app/) and shows this instead of Next's raw
 * default error screen. Must stay a Client Component — this is a React
 * error boundary under the hood, which can only be a client-side construct.
 * Does NOT catch an error thrown by the root layout itself
 * (app/layout.tsx) — that's what app/global-error.tsx is for.
 */
export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // TODO(SAAS-05): once `@sentry/nextjs` is installed and initialized
    // (sentry.client.config.ts / sentry.server.config.ts), report here with
    // `Sentry.captureException(error)` — `error.digest` is the id Next.js
    // already prints server-side for this same error, so include it as
    // Sentry tag/context to line the two up. For now this is just a
    // server-side console trace so an error isn't completely silent.
    console.error("Unhandled error in a route segment:", error);
  }, [error]);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-5 bg-background px-4 text-center">
      <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">Something went wrong</span>
      <h1 className="m-0 max-w-[24ch] text-2xl font-extrabold tracking-[-.01em] text-foreground [text-wrap:balance]">
        We encountered an unexpected issue.
      </h1>
      <p className="max-w-[52ch] text-sm text-muted-foreground">
        Try again — if it keeps happening, let your clinic admin know.
      </p>
      <div className="mt-1 flex items-center gap-3">
        <button
          type="button"
          onClick={() => reset()}
          className="rounded-full bg-navy-800 px-6 py-3 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300"
        >
          Try again
        </button>
        <Link
          href="/dashboard"
          className="rounded-full border border-border px-6 py-3 text-xs font-bold uppercase tracking-[.14em] text-muted-foreground transition hover:text-foreground"
        >
          Dashboard
        </Link>
      </div>
    </main>
  );
}
