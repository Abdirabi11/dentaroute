import { prisma } from "@/lib/db";

/* -------------------------------------------------------------------------
 * Task 3.3e — the heartbeat alarm. Two independent checks per active
 * `AdAccount`: is its page access token about to expire, and has this
 * channel gone silent for this clinic. Neither check depends on the other,
 * so an account can surface both issues at once.
 * ---------------------------------------------------------------------- */

const DAY_MS = 24 * 60 * 60 * 1000;

const TOKEN_EXPIRY_WARNING_DAYS = 14;
const MEDIAN_LOOKBACK_DAYS = 30;
const SILENT_DEATH_MULTIPLIER = 3;

export type AdAccountHealthIssue =
  | { type: "TOKEN_EXPIRED"; expiresAt: Date }
  | { type: "TOKEN_EXPIRING"; expiresAt: Date; daysRemaining: number }
  | { type: "SILENT_DEATH"; lastLeadAt: Date | null; medianIntervalMs: number; silenceMs: number | null };

export interface AdAccountHealthResult {
  adAccountId: string;
  clinicId: string;
  channel: string;
  externalId: string;
  name: string;
  issues: AdAccountHealthIssue[];
}

function median(sortedAscending: number[]): number {
  const mid = Math.floor(sortedAscending.length / 2);
  return sortedAscending.length % 2 !== 0 ? sortedAscending[mid] : (sortedAscending[mid - 1] + sortedAscending[mid]) / 2;
}

/**
 * Median gap between consecutive `IngestedLead`s for one clinic+channel
 * over the last 30 days. Scoped to `channel`, not a single `AdAccount` —
 * `IngestedLead` carries no `adAccountId` (only `channel`/`externalId`),
 * so a channel's lead cadence is the finest grain this schema can answer
 * without a migration this task's scope doesn't call for. Returns `null`
 * when there aren't at least two leads to form an interval from — too
 * little data to call anything "silent" yet, not the same as zero gap.
 */
async function computeMedianLeadIntervalMs(clinicId: string, channel: string, now: Date): Promise<number | null> {
  const since = new Date(now.getTime() - MEDIAN_LOOKBACK_DAYS * DAY_MS);
  const leads = await prisma.ingestedLead.findMany({
    where: { clinicId, channel, receivedAt: { gte: since } },
    orderBy: { receivedAt: "asc" },
    select: { receivedAt: true },
  });
  if (leads.length < 2) return null;

  const intervals: number[] = [];
  for (let i = 1; i < leads.length; i++) {
    intervals.push(leads[i].receivedAt.getTime() - leads[i - 1].receivedAt.getTime());
  }
  intervals.sort((a, b) => a - b);
  return median(intervals);
}

/**
 * Fetches every active `AdAccount` and flags:
 *  - a page access token that's already expired or expires within
 *    `TOKEN_EXPIRY_WARNING_DAYS`.
 *  - "silent death": `lastLeadAt` is more than 3x this channel's own
 *    median inter-lead gap in the past — a channel that historically
 *    delivers a lead every ~2 days but has gone quiet for 10 is almost
 *    certainly broken (a revoked token, a paused campaign, a disconnected
 *    form), not just having a slow week.
 *
 * Returns the structured list of failing accounts rather than throwing —
 * callers decide how loudly to alert (this function also logs each one at
 * `console.error` severity as a baseline, since there's no alerting
 * pipeline wired up yet).
 */
export async function checkAdAccountHealth(): Promise<AdAccountHealthResult[]> {
  const now = new Date();
  const accounts = await prisma.adAccount.findMany({ where: { isActive: true } });
  const results: AdAccountHealthResult[] = [];

  // One clinic can run more than one AdAccount on the same channel — the
  // median is per clinic+channel, so it's computed once and reused rather
  // than re-queried per account.
  const medianCache = new Map<string, number | null>();

  for (const account of accounts) {
    const issues: AdAccountHealthIssue[] = [];

    if (account.tokenExpiresAt) {
      const daysRemaining = (account.tokenExpiresAt.getTime() - now.getTime()) / DAY_MS;
      if (daysRemaining < 0) {
        issues.push({ type: "TOKEN_EXPIRED", expiresAt: account.tokenExpiresAt });
      } else if (daysRemaining <= TOKEN_EXPIRY_WARNING_DAYS) {
        issues.push({ type: "TOKEN_EXPIRING", expiresAt: account.tokenExpiresAt, daysRemaining: Math.floor(daysRemaining) });
      }
    }

    const cacheKey = `${account.clinicId}:${account.channel}`;
    if (!medianCache.has(cacheKey)) {
      medianCache.set(cacheKey, await computeMedianLeadIntervalMs(account.clinicId, account.channel, now));
    }
    const medianIntervalMs = medianCache.get(cacheKey) ?? null;

    if (medianIntervalMs !== null) {
      const silenceMs = account.lastLeadAt ? now.getTime() - account.lastLeadAt.getTime() : null;
      // No `lastLeadAt` at all, on a channel that otherwise has an
      // established cadence for this clinic, is the clearest "silent
      // death" signal there is — treated the same as a silence longer
      // than 3x the median.
      const isSilent = silenceMs === null || silenceMs > medianIntervalMs * SILENT_DEATH_MULTIPLIER;
      if (isSilent) {
        issues.push({ type: "SILENT_DEATH", lastLeadAt: account.lastLeadAt, medianIntervalMs, silenceMs });
      }
    }

    if (issues.length > 0) {
      console.error(`[alarm] AdAccount health check failed for ${account.channel}/${account.name} (${account.id}):`, issues);
      results.push({
        adAccountId: account.id,
        clinicId: account.clinicId,
        channel: account.channel,
        externalId: account.externalId,
        name: account.name,
        issues,
      });
    }
  }

  return results;
}
