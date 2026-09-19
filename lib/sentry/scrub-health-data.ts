import type { ErrorEvent } from "@sentry/nextjs";

/* -------------------------------------------------------------------------
 * Task 3.4a, Step 4 — the Sentry scrubber. plan-phase3.md's own rule,
 * stated verbatim: "Never send message content to error reporting." Kept
 * as a pure function, independent of `sentry.server.config.ts`'s own
 * `Sentry.init()` call, so it's testable without initializing the SDK at
 * all (see lib/sentry/scrub-health-data.smoketest.ts) — `sentryBeforeSend`
 * below is the exact function `sentry.server.config.ts` passes as
 * `beforeSend`, not a stand-in for it.
 * ---------------------------------------------------------------------- */

const REDACTED = "[REDACTED_HEALTH_DATA]";

/** Any object key named exactly this is scrubbed, anywhere in the tree —
 * `Message.body`/`Message.raw` (Task 3.4a's own health-data columns) are
 * the motivating case, but this is deliberately key-name-based, not
 * type-based: a `body`/`raw` key can surface nested inside `extra`,
 * `contexts`, a breadcrumb's own `data`, or anywhere else Sentry lets an
 * app attach arbitrary structured data to an event, and all of those paths
 * need the same guarantee. */
const SCRUBBED_KEYS = new Set(["body", "raw"]);

function scrubValue(value: unknown, ancestors: Set<object>): unknown {
  if (value === null || typeof value !== "object") return value;

  // `ancestors` is the *current recursion path*, not "every object ever
  // seen" — a real cycle (this object is its own ancestor) is short-
  // circuited to prevent infinite recursion, but the same object appearing
  // twice in unrelated branches (a shared reference — two array entries
  // pointing at the same `Message` object is exactly this app's own
  // shape) must still be independently scrubbed both times. Added before
  // recursing into children and removed once this call returns, so a
  // sibling branch never sees a stale ancestor from a branch that already
  // finished.
  if (ancestors.has(value)) return value;
  ancestors.add(value);

  try {
    if (Array.isArray(value)) {
      return value.map((entry) => scrubValue(entry, ancestors));
    }

    const result: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      result[key] = SCRUBBED_KEYS.has(key) ? REDACTED : scrubValue(entry, ancestors);
    }
    return result;
  } finally {
    ancestors.delete(value);
  }
}

/**
 * Recursively walks an arbitrary object tree and replaces every `body`/
 * `raw` key's value with a fixed redaction marker — never deletes the key
 * (a missing key vs. a redacted one look different in Sentry's UI, and
 * "this event had message content, and it was removed" is itself useful
 * signal to keep). Never mutates its input; returns a new tree.
 */
export function scrubHealthData<T>(value: T): T {
  return scrubValue(value, new Set()) as T;
}

/** The literal `beforeSend` hook — `sentry.server.config.ts` passes this
 * function directly, so proving this function redacts health data is
 * proving the wired-up hook does. */
export function sentryBeforeSend(event: ErrorEvent): ErrorEvent {
  return scrubHealthData(event);
}
