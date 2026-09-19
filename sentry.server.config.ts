import * as Sentry from "@sentry/nextjs";
import { sentryBeforeSend } from "@/lib/sentry/scrub-health-data";

/**
 * Task 3.4a, Step 4 — server-side Sentry init. `dsn` is intentionally
 * `undefined` when `SENTRY_DSN` isn't set: the SDK treats a missing/empty
 * `dsn` as "disabled, capture nothing" rather than throwing, so this file
 * is safe to ship even in an environment that hasn't configured Sentry
 * yet — same "fine to import unconditionally, no-op until configured"
 * pattern lib/ingestion/meta-capi.ts's own `sendToMetaCapi` already
 * follows for its `META_PIXEL_ID`/`META_CAPI_ACCESS_TOKEN`.
 *
 * `beforeSend: sentryBeforeSend` is the plan's own rule, stated verbatim:
 * "Never send message content to error reporting." `Message.body`/
 * `Message.raw` (Task 3.4a) are exactly that content — a stack trace or
 * breadcrumb that happens to capture a WhatsApp message object must have
 * it scrubbed before this function returns, since `beforeSend` is the last
 * point before an event leaves this server. See
 * lib/sentry/scrub-health-data.ts for the actual redaction logic and its
 * own test.
 */
Sentry.init({
  dsn: process.env.SENTRY_DSN,
  tracesSampleRate: 0,
  beforeSend: sentryBeforeSend,
});
