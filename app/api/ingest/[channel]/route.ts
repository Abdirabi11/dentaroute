import { NextResponse, type NextRequest } from "next/server";
import { after } from "next/server";
import { prisma } from "@/lib/db";
import { googleAdsAdapter } from "@/lib/ingestion/adapters/google";
import { tiktokAdapter } from "@/lib/ingestion/adapters/tiktok";
import { hydrateIngestedLead } from "@/lib/ingestion/hydrate";
import type { LeadIngestionAdapter } from "@/lib/ingestion/types";

// `crypto` (adapter verification) and Prisma's driver adapter need Node APIs.
export const runtime = "nodejs";

/**
 * Task 4.5 — one webhook endpoint for every generic ad-lead adapter:
 * `/api/ingest/google` and `/api/ingest/tiktok`. The static `meta` and
 * `wazzup` routes next to this one take precedence over this dynamic
 * segment, so they keep their own handlers (Meta's GET handshake, Wazzup's
 * conversation webhook) untouched.
 *
 * Same flow as the Meta route: verify → persist raw (deduped on
 * `[channel, externalId]`) → ack fast → hydrate + process in `after()`.
 */
const ADAPTERS: Record<string, LeadIngestionAdapter> = {
  google: googleAdsAdapter,
  tiktok: tiktokAdapter,
};

export async function POST(req: NextRequest, ctx: { params: Promise<{ channel: string }> }): Promise<NextResponse> {
  const { channel } = await ctx.params;
  const adapter = ADAPTERS[channel];
  if (!adapter) {
    return NextResponse.json({ error: "Unknown ingestion channel" }, { status: 404 });
  }

  // Clone before either side reads: `verify` consumes the body (HMAC /
  // key check) and this handler needs it again to persist.
  if (!(await adapter.verify(req.clone()))) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(await req.text());
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  for (const { externalId, accountRef } of adapter.extract(payload)) {
    const adAccount = await prisma.adAccount.findFirst({
      where: { channel: adapter.channel, externalId: accountRef, isActive: true },
    });
    if (!adAccount) {
      // Never guess a tenant — same reasoning as the Meta route.
      console.error(`[${channel} webhook] no active AdAccount for account=${accountRef}; dropping lead=${externalId}`);
      continue;
    }

    let ingested;
    try {
      ingested = await prisma.ingestedLead.create({
        data: { clinicId: adAccount.clinicId, channel: adapter.channel, externalId, raw: payload as object, status: "RECEIVED" },
      });
    } catch (err) {
      // Both platforms deliver at-least-once; a redelivery hits
      // `@@unique([channel, externalId])` and has nothing left to do.
      if (err instanceof Error && "code" in err && (err as { code?: string }).code === "P2002") continue;
      throw err;
    }

    after(() => hydrateIngestedLead(adapter, ingested.id, externalId, accountRef));
  }

  // Google expects a 200 with an empty JSON body; TikTok just a 200.
  return NextResponse.json({}, { status: 200 });
}
