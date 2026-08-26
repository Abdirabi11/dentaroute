/**
 * SEC-08: fail fast if a required secret is missing, rather than let the
 * app boot in a degraded state and fail confusingly deep inside NextAuth
 * or a Prisma connection attempt later. Runs once, as a module side
 * effect — imported for that effect (not any export) at the top of
 * lib/db.ts, this app's actual Prisma singleton (there's no lib/prisma.ts).
 * `lib/db.ts` is itself transitively imported by nearly every server code
 * path in this app (lib/auth.ts, lib/session.ts, every app/actions/*.ts
 * file), so this check effectively runs before the first real request is
 * served, not only in the one file that happens to import it directly.
 */
if (!process.env.DATABASE_URL) {
  throw new Error("CRITICAL: DATABASE_URL is missing.");
}
if (!process.env.NEXTAUTH_SECRET) {
  throw new Error("CRITICAL: NEXTAUTH_SECRET is missing.");
}
