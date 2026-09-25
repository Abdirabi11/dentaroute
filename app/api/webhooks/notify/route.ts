import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { processEmailEvent, type EmailEventResult } from "@/lib/notify/email-events";

// `crypto` (signature check) and Prisma's driver adapter need Node APIs.
export const runtime = "nodejs";

/**
 * Task 4.4b — email bounce / complaint / unsubscribe webhook (see
 * lib/notify/email-events.ts for what each event does).
 *
 * Provider-neutral on purpose, like the SMTP sender: the body is
 * `{ "events": [{ "type", "email", "occurredAt"?, "providerRef"? }] }`
 * (a single event object is accepted too), so whichever provider is chosen
 * maps its own bounce/complaint payload onto this shape.
 *
 * Authentication: `X-Notify-Signature: sha256=<hex>` — HMAC-SHA256 of the
 * raw body keyed with `NOTIFY_WEBHOOK_SECRET`. Unsigned or wrongly signed
 * requests get 401; an unset secret rejects everything.
 */

const eventSchema = z.object({
  type: z.enum(["hard_bounce", "soft_bounce", "complaint", "unsubscribe"]),
  email: z.string().trim().email(),
  occurredAt: z.coerce.date().optional(),
  providerRef: z.string().trim().min(1).max(500).optional(),
});

const bodySchema = z.union([z.object({ events: z.array(eventSchema).min(1).max(500) }), eventSchema.transform((event) => ({ events: [event] }))]);

function isValidSignature(rawBody: string, header: string | null): boolean {
  const secret = process.env.NOTIFY_WEBHOOK_SECRET;
  if (!secret || !header?.startsWith("sha256=")) return false;
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest();
  const provided = Buffer.from(header.slice("sha256=".length), "hex");
  return provided.length === expected.length && crypto.timingSafeEqual(provided, expected);
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const rawBody = await req.text();
  if (!isValidSignature(rawBody, req.headers.get("x-notify-signature"))) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid payload", issues: parsed.error.flatten() }, { status: 400 });
  }

  const results: EmailEventResult[] = [];
  for (const event of parsed.data.events) {
    results.push(await processEmailEvent(event));
  }
  return NextResponse.json({ processed: results.length, results });
}
