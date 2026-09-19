/**
 * Task 3.4a, Step 4 — without this hook, `sentry.server.config.ts` is dead
 * code: Next.js's App Router never imports a root-level `sentry.*.config.ts`
 * on its own, `instrumentation.ts`'s `register()` is what actually runs it,
 * per Sentry's own documented Next.js integration. Gated to the Node
 * runtime only — this app has no Edge routes/middleware that would need a
 * `sentry.edge.config.ts` counterpart.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./sentry.server.config");
  }
}
