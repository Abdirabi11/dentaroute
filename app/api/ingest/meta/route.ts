import { NextResponse, type NextRequest } from "next/server";
import { after } from "next/server";
import { prisma } from "@/lib/db";
import { hydrateMetaLead, metaAdapter } from "@/lib/ingestion/meta-adapter";

// `crypto.timingSafeEqual` (inside `metaAdapter.verify`) and Prisma's
// driver adapter both need Node APIs — same reasoning every other route
// in this app that isn't pure Edge-compatible logic already gives.
export const runtime = "nodejs";

/**
 * Task 3.3a, Step 3 — Meta's webhook subscription handshake. GET, not
 * POST: not one of this task's own numbered POST-handling steps, but
 * Meta refuses to save a webhook subscription pointed at this URL unless
 * this handshake succeeds first — the POST handler below can never
 * receive real traffic without it, so it's included as an essential
 * precondition, not scope creep.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const { searchParams } = new URL(req.url);
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  const verifyToken = process.env.META_WEBHOOK_VERIFY_TOKEN;
  if (mode === "subscribe" && verifyToken && token === verifyToken && challenge) {
    return new NextResponse(challenge, { status: 200 });
  }
  return new NextResponse("Forbidden", { status: 403 });
}

/**
 * Task 3.3a, Step 3 — the leadgen webhook itself.
 *
 * `req.clone()` before any body read: `metaAdapter.verify` needs the raw
 * body to compute the HMAC, and this handler separately needs it too (to
 * parse and persist) — a `Request` body can only be consumed once, and
 * `.clone()` must happen before either side reads, so the clone is taken
 * first and handed to `verify` exclusively, leaving the original `req`
 * untouched for this handler's own `req.text()` below.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const isValid = await metaAdapter.verify(req.clone());
  if (!isValid) {
    return new NextResponse("Invalid signature", { status: 401 });
  }

  const rawBody = await req.text();
  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return new NextResponse("Invalid JSON", { status: 400 });
  }

  const extracted = metaAdapter.extract(payload);

  for (const { externalId, accountRef } of extracted) {
    const adAccount = await prisma.adAccount.findFirst({
      where: { channel: "meta", externalId: accountRef, isActive: true },
    });

    if (!adAccount) {
      // Never fabricate a `clinicId` — `IngestedLead.clinicId` is required
      // precisely because this pipeline must never guess which tenant a
      // lead belongs to. In normal operation an `AdAccount` is configured
      // before its page is ever subscribed to this webhook; this branch
      // only fires for a misconfigured/removed page, and the correct
      // response is to drop this one lead with a loud server-side log,
      // not to corrupt multi-tenant data or make Meta retry forever.
      console.error(`[meta webhook] no active AdAccount for page_id=${accountRef}; dropping leadgen_id=${externalId}`);
      continue;
    }

    // `@@unique([channel, externalId])` makes a redelivered webhook
    // harmless — Meta retries on a slow/failed ack, and this must never
    // re-create or re-trigger hydration for a `leadgen_id` already on file.
    const existing = await prisma.ingestedLead.findUnique({
      where: { channel_externalId: { channel: "meta", externalId } },
      select: { id: true },
    });
    if (existing) continue;

    let ingested;
    try {
      // Persisted before any parsing, always (plan-phase3.md §3.3's own
      // rule) — `raw` is the entire webhook delivery, not just this one
      // leadgen change: `extract()`'s return shape (`{ externalId,
      // accountRef }`) is deliberately channel-agnostic and doesn't carry
      // the original per-change payload back out, so the full body is what
      // this handler actually still has on hand. A multi-lead delivery
      // means the same body is stored once per lead it contains — a small
      // duplication, but never a lossy reconstruction of "the raw payload."
      ingested = await prisma.ingestedLead.create({
        data: { clinicId: adAccount.clinicId, channel: "meta", externalId, raw: payload as object, status: "RECEIVED" },
      });
    } catch (err) {
      // A raced redelivery landing between the `findUnique` above and this
      // `create` hits the same unique constraint — already recorded by
      // the other request, so this one has nothing left to do.
      if (err instanceof Error && "code" in err && (err as { code?: string }).code === "P2002") continue;
      throw err;
    }

    // Task 3.3a Step 3.6 — "asynchronously trigger the hydration process."
    // `after()` (next/server, stable since Next 15.1) rather than a bare
    // `void hydrateMetaLead(...)`: on a serverless deployment the function
    // instance can be frozen the instant the response below is sent,
    // which would silently kill an un-awaited fire-and-forget call before
    // it ever runs. `after` is Next's own documented primitive for
    // exactly this "do real work after responding" pattern and keeps the
    // invocation alive until it settles.
    after(() => hydrateMetaLead(ingested.id, externalId, accountRef));
  }

  // Meta requires a fast 200 ack regardless of how many leads were in this
  // delivery, or it will retry (and eventually disable) the subscription.
  return NextResponse.json({ received: true }, { status: 200 });
}
