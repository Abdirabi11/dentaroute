import { prisma } from "@/lib/db";
import { processHydratedLead } from "./processor";
import type { LeadIngestionAdapter, NormalizedLead } from "./types";

/* -------------------------------------------------------------------------
 * Task 4.5 — the channel-agnostic version of `hydrateMetaLead`
 * (lib/ingestion/meta-adapter.ts): hydrate via whichever adapter, then hand
 * the result to `processHydratedLead`. Same status transitions and failure
 * bookkeeping, so Google/TikTok leads land in exactly the same
 * `IngestedLead` states Meta's do. Meta keeps its own copy for now rather
 * than being refactored onto this one as a side effect of this task.
 * ---------------------------------------------------------------------- */

async function markFailed(ingestedLeadId: string, error: string): Promise<void> {
  await prisma.ingestedLead.update({
    where: { id: ingestedLeadId },
    data: { status: "FAILED", lastError: error, processedAt: new Date() },
  });
}

export async function hydrateIngestedLead(
  adapter: LeadIngestionAdapter,
  ingestedLeadId: string,
  externalId: string,
  accountRef: string,
): Promise<void> {
  await prisma.ingestedLead.update({
    where: { id: ingestedLeadId },
    data: { status: "HYDRATING", attempts: { increment: 1 } },
  });

  let normalized: NormalizedLead;
  try {
    normalized = await adapter.hydrate(externalId, accountRef);
  } catch (err) {
    await markFailed(ingestedLeadId, err instanceof Error ? err.message : "Unknown hydration error");
    return;
  }

  const adAccount = await prisma.adAccount.findFirst({ where: { channel: adapter.channel, externalId: accountRef, isActive: true } });
  if (!adAccount) {
    await markFailed(ingestedLeadId, `AdAccount for ${adapter.channel} account ${accountRef} is no longer active`);
    return;
  }

  try {
    await processHydratedLead(adAccount.clinicId, adAccount.id, ingestedLeadId, normalized);
  } catch (err) {
    await markFailed(ingestedLeadId, err instanceof Error ? err.message : "Unknown processing error");
  }
}

/** Both Google and TikTok deliver the full lead in the webhook body, so
 * their `hydrate` re-reads the persisted raw payload instead of calling out.
 * That also makes re-parsing history (plan-phase3.md §3.3) a re-run of
 * `hydrate`, not a re-fetch. */
export async function loadRawPayload(channel: string, externalId: string): Promise<unknown> {
  const ingested = await prisma.ingestedLead.findUnique({
    where: { channel_externalId: { channel, externalId } },
    select: { raw: true },
  });
  if (!ingested) {
    throw new Error(`No ingested ${channel} lead on file for ${externalId}`);
  }
  return ingested.raw;
}

/** Shared by the Google/TikTok adapters: turns a form question label
 * ("Phone number", "FULL_NAME") into a comparable key ("phone_number",
 * "full_name"). */
export function normalizeFieldKey(key: string): string {
  return key
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

/** A 2-letter ISO code is passed through; anything else (a country *name*
 * typed into a free-text form field) is left for the router to ignore
 * rather than guessed at. */
export function toCountryCode(value: string | undefined): string | undefined {
  return value && /^[A-Za-z]{2}$/.test(value.trim()) ? value.trim().toUpperCase() : undefined;
}
