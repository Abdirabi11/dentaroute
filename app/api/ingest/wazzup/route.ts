import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { after } from "next/server";
import { prisma } from "@/lib/db";
import { processWazzupWebhook } from "@/lib/ingestion/wazzup-processor";

// `crypto.timingSafeEqual` and Prisma's driver adapter both need Node
// APIs — same reasoning app/api/ingest/meta/route.ts's own runtime pin
// already gives.
export const runtime = "nodejs";

/**
 * Task 3.4a, Step 2 — Wazzup has no per-request HMAC the way Meta's
 * `X-Hub-Signature-256` does; its webhooks authenticate with a static
 * shared secret instead, sent as either a bearer `Authorization` header or
 * a provider-specific `X-Wazzup-Signature` header (exact header Wazzup
 * actually uses should be confirmed against a real delivery — both are
 * accepted here so either convention works). Constant-time comparison,
 * same discipline `metaAdapter.verify`'s own HMAC check already applies —
 * a static shared secret is exactly as vulnerable to a timing side-channel
 * as an HMAC digest is.
 */
function isAuthorized(req: NextRequest): boolean {
  const apiKey = process.env.WAZZUP_API_KEY;
  if (!apiKey) return false;

  const bearerToken = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  const provided = bearerToken ?? req.headers.get("x-wazzup-signature");
  if (!provided) return false;

  const expectedBuf = Buffer.from(apiKey);
  const providedBuf = Buffer.from(provided);
  return expectedBuf.length === providedBuf.length && crypto.timingSafeEqual(expectedBuf, providedBuf);
}

/**
 * Task 3.4a, Step 2 — the WhatsApp message webhook. Wazzup has no
 * per-channel "connect a number to a clinic" flow yet (no equivalent of
 * `AdAccount` for this provider), so — same single-tenant-deployment
 * assumption this app's other external integrations already rely on (see
 * lib/auth.ts's own `SEED_CLINIC_SLUG`, and Phase 2's own "MedicalCRM's API
 * credentials... single-clinic" decision) — this webhook attributes every
 * delivery to whichever `Clinic` row exists first. Revisit if this app ever
 * needs to run more than one clinic against one Wazzup account.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  if (!isAuthorized(req)) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return new NextResponse("Invalid JSON", { status: 400 });
  }

  const clinic = await prisma.clinic.findFirst({ orderBy: { createdAt: "asc" }, select: { id: true } });
  if (!clinic) {
    // Never fabricate a clinicId — same rule the Meta webhook route's own
    // "no active AdAccount" branch already follows. Should never happen
    // outside a fresh, unseeded database.
    console.error("[wazzup webhook] no Clinic exists to attribute this delivery to; dropping payload");
    return NextResponse.json({ received: true }, { status: 200 });
  }

  // Task 3.4a, Step 2.3 — ack immediately, process after responding.
  // `after()` (next/server), same reasoning the Meta webhook route's own
  // Step 3.6 already gives: on a serverless deployment the function
  // instance can be frozen the instant the response below is sent, which
  // would silently kill an un-awaited fire-and-forget call before it runs.
  after(() => processWazzupWebhook(clinic.id, payload));

  return NextResponse.json({ received: true }, { status: 200 });
}
