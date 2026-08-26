import { Redis } from "@upstash/redis";
import { Ratelimit } from "@upstash/ratelimit";

// `Redis.fromEnv()` reads UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN.
const redis = Redis.fromEnv();

/**
 * Brute-force protection for the credentials login POST
 * (`/api/auth/callback/credentials`) — 5 attempts per IP per rolling
 * 60-second window. Checked in `proxy.ts` before the request ever reaches
 * NextAuth's callback handler, so a lockout never even touches
 * `authorize()`'s bcrypt compare.
 */
export const loginRateLimit = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(5, "60 s"),
  analytics: true,
  prefix: "ratelimit:login",
});

/**
 * SEC-05: account-aware brute-force protection, on top of `loginRateLimit`
 * above (which is IP-only — a distributed attacker rotating IPs can still
 * hammer one specific account without limit under that alone). Keyed by
 * the submitted email, checked in `authorize()` (lib/auth.ts) before the
 * bcrypt compare even runs.
 *
 * Backed by the same Upstash Redis already wired up here, not an in-memory
 * `Map` — this app runs as serverless functions, where an in-memory
 * counter lives only inside one function instance and provides close to
 * zero real protection once traffic is spread across several (which
 * happens automatically under any real attack, not just multi-server
 * hosting). Redis is the only place this counter can actually be shared.
 */
export const emailLoginRateLimit = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(5, "15 m"),
  analytics: true,
  prefix: "ratelimit:login-email",
});
