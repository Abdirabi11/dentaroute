import "@/lib/env";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

declare global {
  var __prisma: PrismaClient | undefined;
}

/**
 * P1017 ("Server has closed the connection") plus multi-second request
 * stalls: this is Neon's pooled (PgBouncer) endpoint silently dropping idle
 * backend connections server-side, combined with `pg`'s own defaults
 * setting no connection timeout at all (`connectionTimeoutMillis` defaults
 * to 0, meaning "wait forever"). A dead/hung TCP attempt against a
 * cold-starting Neon compute can then block for as long as the OS's own TCP
 * timeout — the "10-20 second" stalls reported — not multiple `PrismaClient`
 * instances; the singleton below is confirmed (grepped the whole codebase)
 * to be the only place `new PrismaClient()` is ever called, exactly
 * matching the official Next.js pattern already. A short, explicit
 * `idleTimeoutMillis` recycles a pooled connection *before* Neon's own
 * server-side timeout can silently kill it out from under `pg`'s pool, and
 * a short `connectionTimeoutMillis` makes a genuinely dead connection
 * attempt fail fast with a clear Prisma error instead of hanging.
 */
function createPrismaClient() {
  const adapter = new PrismaPg(
    {
      connectionString: process.env.DATABASE_URL,
      max: 10,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
    },
    {
      onPoolError: (err) => console.error("[prisma] pg pool error:", err.message),
      onConnectionError: (err) => console.error("[prisma] pg connection error:", err.message),
    },
  );
  return new PrismaClient({ adapter });
}

export const prisma = globalThis.__prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalThis.__prisma = prisma;
}
