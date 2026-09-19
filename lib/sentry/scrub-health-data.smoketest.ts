import { scrubHealthData, sentryBeforeSend } from "./scrub-health-data";
import type { ErrorEvent } from "@sentry/nextjs";

/* -------------------------------------------------------------------------
 * Task 3.4a, Step 4 — proves `sentryBeforeSend` (the literal function
 * `sentry.server.config.ts` wires up as Sentry's `beforeSend`) redacts
 * `Message.body`/`Message.raw` wherever they appear in an event, proving
 * it's impossible for WhatsApp message content to leak to error reporting.
 * Run with: npx tsx lib/sentry/scrub-health-data.smoketest.ts
 * ---------------------------------------------------------------------- */

let failures = 0;

function assertTrue(condition: boolean, message: string): void {
  if (condition) {
    console.log(`  ok — ${message}`);
  } else {
    failures++;
    console.error(`  FAIL — ${message}`);
  }
}

console.log("Task 3.4a smoke test — Sentry beforeSend health-data scrubber\n");

// A realistic mock error event: a WhatsApp `Message` row (real `body`/`raw`
// health data) surfaces in three different places an actual Sentry event
// can carry arbitrary structured data — `extra`, a breadcrumb's own `data`,
// and an array of such objects. The cyclic-reference case is tested
// separately below (it can't be JSON.stringify'd for display here even
// after scrubbing, since a real cycle in the *input* is intentionally left
// structurally intact wherever the scrubber's own visited-set short-
// circuits re-descending into it).
const mockMessage = {
  id: "msg_123",
  conversationId: "conv_456",
  direction: "INBOUND",
  body: "Patient: I have a severe toothache and think I need a root canal, my HIV medication is also due",
  mediaKey: null,
  raw: { text: { body: "Patient: I have a severe toothache..." }, from: "+447700900123", type: "text" },
};

const mockEvent = {
  event_id: "abc123",
  message: "TypeError: Cannot read properties of undefined",
  level: "error",
  extra: {
    lastMessage: mockMessage,
    conversationHistory: [mockMessage, { ...mockMessage, id: "msg_124", body: "Another message with clinical detail" }],
  },
  breadcrumbs: [
    { category: "console", message: "processing webhook", data: { body: "raw webhook body text", other: "kept" } },
    { category: "http", message: "POST /api/ingest/wazzup", data: { raw: { chatId: "c1" }, status: 200 } },
  ],
  tags: { clinicId: "clinic_1", environment: "production" },
} as unknown as ErrorEvent;

console.log("Input event (before scrubbing):", JSON.stringify(mockEvent, null, 2), "\n");

const scrubbed = sentryBeforeSend(mockEvent);
const serialized = JSON.stringify(scrubbed);

console.log("Output event (after scrubbing):", JSON.stringify(scrubbed, null, 2), "\n");

console.log("1. No message content survives anywhere in the tree:");
assertTrue(!serialized.includes("toothache"), "extra.lastMessage.body's clinical content is gone");
assertTrue(!serialized.includes("HIV medication"), "extra.lastMessage.body's sensitive clinical detail is gone");
assertTrue(!serialized.includes("Another message with clinical detail"), "the second array entry's body is gone too");
assertTrue(!serialized.includes("raw webhook body text"), "breadcrumbs[0].data.body is gone");
assertTrue(!serialized.includes("+447700900123"), "raw.from (nested inside the scrubbed raw key) is gone");

console.log("\n2. Every body/raw key is present but replaced with the redaction marker, not deleted:");
const scrubbedExtra = (scrubbed as unknown as { extra: { lastMessage: { body: string; raw: unknown } } }).extra;
assertTrue(scrubbedExtra.lastMessage.body === "[REDACTED_HEALTH_DATA]", "extra.lastMessage.body === marker");
assertTrue(scrubbedExtra.lastMessage.raw === "[REDACTED_HEALTH_DATA]", "extra.lastMessage.raw === marker");

const scrubbedBreadcrumbs = (scrubbed as unknown as { breadcrumbs: { data: Record<string, unknown> }[] }).breadcrumbs;
assertTrue(scrubbedBreadcrumbs[0].data.body === "[REDACTED_HEALTH_DATA]", "breadcrumbs[0].data.body === marker");
assertTrue(scrubbedBreadcrumbs[1].data.raw === "[REDACTED_HEALTH_DATA]", "breadcrumbs[1].data.raw === marker");

console.log("\n3. Everything that isn't named body/raw survives untouched:");
assertTrue((scrubbed as unknown as { event_id: string }).event_id === "abc123", "event_id is preserved");
assertTrue((scrubbed as unknown as { level: string }).level === "error", "level is preserved");
assertTrue((scrubbed as unknown as { tags: { clinicId: string } }).tags.clinicId === "clinic_1", "tags.clinicId is preserved");
assertTrue(scrubbedExtra.lastMessage.body !== undefined, "the body KEY still exists (redacted, not deleted)");
assertTrue(
  (scrubbedBreadcrumbs[0].data as { other: string }).other === "kept",
  "a sibling key in the same object as a scrubbed one survives",
);
assertTrue((scrubbedBreadcrumbs[1].data as { status: number }).status === 200, "breadcrumbs[1].data.status is preserved");

console.log("\n4. A cyclic reference doesn't hang or crash the scrubber:");
const cyclic: Record<string, unknown> = { name: "cyclic", body: "should still be redacted" };
cyclic.self = cyclic;
// If `scrubValue`'s visited-set guard didn't exist, this call would recurse
// forever (a stack overflow, not a hang) instead of returning — reaching
// the assertion below at all is the proof.
const scrubbedCyclic = scrubHealthData({ nested: cyclic }) as { nested: { name: string; body: string; self: unknown } };
assertTrue(scrubbedCyclic.nested.name === "cyclic", "scrubbing a self-referencing object returns instead of recursing forever");
assertTrue(scrubbedCyclic.nested.body === "[REDACTED_HEALTH_DATA]", "a body key on the cyclic object itself is still redacted");

console.log("\n5. The input event object itself is never mutated:");
assertTrue(mockMessage.body.includes("toothache"), "the original mockMessage.body is untouched after scrubbing");
assertTrue((mockEvent as unknown as { extra: { lastMessage: { body: string } } }).extra.lastMessage.body.includes("toothache"), "the original event's nested body is untouched");

console.log(`\n${failures === 0 ? "PASS" : "FAIL"} — ${failures} assertion(s) failed.`);
if (failures > 0) process.exit(1);
