import { Redis } from "@upstash/redis";
import { Ratelimit } from "@upstash/ratelimit";
import { isDemoClinic } from "@/lib/demo";

// `Redis.fromEnv()` reads UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN.
const redis = Redis.fromEnv();

/** RULES.md §5. The copilot is the one feature that costs money per use, and
 * the demo login is public. */
export const copilotIpLimit = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(5, "60 s"),
  analytics: true,
  prefix: "ratelimit:copilot-ip",
});

export const copilotIpDailyLimit = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(25, "86400 s"),
  analytics: true,
  prefix: "ratelimit:copilot-ip-day",
});

export const copilotClinicDailyLimit = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(200, "86400 s"),
  analytics: true,
  prefix: "ratelimit:copilot-clinic-day",
});

/** The backstop: one bad afternoon can't use up the shared provider quota. */
export const copilotGlobalDailyLimit = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(800, "86400 s"),
  analytics: true,
  prefix: "ratelimit:copilot-global",
});

export type CopilotLimitResult = "ALLOWED" | "LIMITED" | "UNAVAILABLE";

/**
 * Narrowest limit first, stopping at the first that trips, so one visitor
 * hammering the button doesn't also use up everyone's daily allowance.
 *
 * Per-IP limits apply to the demo only: a real clinic's whole team usually
 * shares one office IP. If Redis can't be reached the answer is UNAVAILABLE,
 * not ALLOWED, because without the counters nothing caps the spend.
 */
export async function checkCopilotLimits(clinicId: string, ip: string): Promise<CopilotLimitResult> {
  const checks = [
    ...(isDemoClinic(clinicId) ? [() => copilotIpLimit.limit(ip), () => copilotIpDailyLimit.limit(ip)] : []),
    () => copilotClinicDailyLimit.limit(clinicId),
    () => copilotGlobalDailyLimit.limit("all"),
  ];
  try {
    for (const check of checks) {
      if (!(await check()).success) return "LIMITED";
    }
    return "ALLOWED";
  } catch {
    return "UNAVAILABLE";
  }
}
