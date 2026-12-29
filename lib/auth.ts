import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";
import { UserRole } from "@prisma/client";
import { emailLoginRateLimit } from "@/lib/rate-limit";
import { DEMO_EMAIL } from "@/lib/demo";

const SEED_CLINIC_SLUG = "default-clinic";

/**
 * Self-healing lockout guard: if the `users` table has zero ADMIN rows —
 * a fresh database, or every admin got deleted through the Admin Users
 * page — this creates one before the credentials check runs, so the app
 * can never lock everyone out. Cheap (one indexed query) on every login
 * attempt, and only ever writes when the check below actually fails.
 *
 * SEC-03: the email/password used to be hardcoded literals
 * (`admin@clinic.com` / `password123`), committed in source and able to
 * silently resurface in a *production* database any time it had zero
 * working admins — not just a fresh dev clone. Sourcing both from env vars
 * means there's no credential to leak from the repo, and the `return`
 * below means a deployment that never set them simply has no auto-heal at
 * all, rather than falling back to some other guessable default —
 * recovering a fully locked-out clinic then requires an operator with
 * direct database access, not a known password anyone can read on GitHub.
 *
 * Checks for an ADMIN row that also has a `password` set, not just any row
 * with `role: ADMIN` — an earlier scaffold stage upserted an admin/clinic
 * pair with no concept of a password column at all (see git history of this
 * file), so a fresh clone of this database can already have an ADMIN row
 * that predates `password` and is `null` there — unable to ever log in.
 * Checking role alone would see that row, conclude an admin "exists", and
 * never backfill it — passing the check on a technicality while leaving
 * every admin account permanently unusable.
 */
async function ensureAdminAccountExists(): Promise<void> {
  const seedEmail = process.env.SEED_ADMIN_EMAIL;
  const seedPassword = process.env.SEED_ADMIN_PASSWORD;
  if (!seedEmail || !seedPassword) return;

  // The public demo admin doesn't count: it can't recover a real clinic.
  const workingAdmin = await prisma.user.findFirst({
    where: { role: UserRole.ADMIN, password: { not: null }, email: { not: DEMO_EMAIL } },
  });
  if (workingAdmin) return;

  // Lowercased for the same reason `authorize()` below lowercases
  // `credentials.email` before its own lookup, and `createUser`
  // (app/actions/users.ts) lowercases on write — every stored email in
  // this app is lowercase, so a mixed-case `SEED_ADMIN_EMAIL` env value
  // would otherwise create a row `authorize()`'s lookup could never match.
  const email = seedEmail.toLowerCase();
  const passwordHash = await bcrypt.hash(seedPassword, 10);
  const clinic = await prisma.clinic.upsert({
    where: { slug: SEED_CLINIC_SLUG },
    update: {},
    create: { slug: SEED_CLINIC_SLUG, name: "Europe Dental Clinic" },
  });

  await prisma.user.upsert({
    where: { email },
    update: { role: UserRole.ADMIN, password: passwordHash },
    create: {
      email,
      name: "Clinic Admin",
      role: UserRole.ADMIN,
      password: passwordHash,
      clinicId: clinic.id,
    },
  });
}

export const authOptions: NextAuthOptions = {
  // `maxAge` bounds both the session JWT's claim and its cookie's `Max-Age`
  // — after 3600s the cookie itself is gone, and even a copied/replayed
  // token fails `getToken`'s expiry check independently of the cookie.
  session: { strategy: "jwt", maxAge: 3600 },
  pages: {
    signIn: "/login",
  },
  providers: [
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) return null;
        const email = credentials.email.toLowerCase();

        // SEC-05: account-aware, ahead of everything else in this
        // function — including `ensureAdminAccountExists()`'s own DB
        // query — so a locked-out email doesn't cost a bcrypt compare (or
        // even a lookup) on every hammered attempt. `loginRateLimit`
        // (proxy.ts) already covers the IP dimension; this covers the
        // account dimension, which an attacker rotating IPs bypasses.
        const { success } = await emailLoginRateLimit.limit(email);
        if (!success) {
          throw new Error("Too many login attempts for this account");
        }

        await ensureAdminAccountExists();

        const user = await prisma.user.findUnique({
          where: { email },
        });
        // `password` is nullable (see prisma/schema.prisma) — a user with
        // no hash set yet can never pass a credentials check, by design.
        if (!user?.password) return null;

        const passwordMatches = await bcrypt.compare(credentials.password, user.password);
        if (!passwordMatches) return null;

        // A real login clears this email's failed-attempt count — the
        // limiter above counts every call (success or fail) against the
        // same budget, so without this a legitimate user who mistyped
        // their password a few times would still be creeping toward a
        // lockout even after getting back in.
        await emailLoginRateLimit.resetUsedTokens(email);

        return { id: user.id, name: user.name, email: user.email, role: user.role, isDoctor: user.isDoctor };
      },
    }),
  ],
  callbacks: {
    // Attaches id/role to the JWT once, right after `authorize` returns —
    // `user` is only defined on the sign-in request, not every subsequent
    // token refresh, so this is where the claim gets set.
    //
    // SEC-02: on every OTHER call (i.e. every subsequent request that
    // checks the session, not just sign-in), re-verify `token.id` still
    // names a real row in `users`. A JWT session is otherwise entirely
    // self-contained — deleting a user (app/actions/users.ts's
    // `deleteUser`) previously had no effect on a token they already held,
    // which would keep working, unchanged, until it naturally expired (up
    // to `maxAge` below). Returning `{}` here strips every claim,
    // including `id`/`role`/`email`, so `session.user.id` becomes
    // `undefined` on the very next request and every `session?.user?.id`
    // check in this app (`requireSessionUser()` in lib/session.ts chief
    // among them) fails closed instead of trusting a dead user's stale
    // claims for up to an hour.
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.role = user.role;
        token.isDoctor = user.isDoctor;
        return token;
      }

      if (token.id) {
        let dbUser;
        try {
          dbUser = await prisma.user.findUnique({ where: { id: token.id } });
        } catch (err) {
          // The database was unreachable (e.g. a Neon compute waking from
          // auto-suspend), not "this user is gone". Keep the existing claims
          // rather than logging the user out: nothing is granted by this —
          // every page and Server Action still re-reads the user from
          // Postgres (`requireSessionUser`) before touching any data.
          console.warn("[auth] user re-check skipped, database unavailable:", err instanceof Error ? err.message : err);
          return token;
        }
        if (!dbUser) {
          return {} as typeof token;
        }
        // Also keeps `role` current — a demotion takes effect on this same
        // next-request check, not just a deletion.
        token.role = dbUser.role;
        token.isDoctor = dbUser.isDoctor;
      }

      return token;
    },
    // Mirrors the JWT's id/role onto `session.user` so Server Components,
    // Server Actions, and the client (`useSession`) can all read
    // `session.user.role` directly — this is the field every RBAC check in
    // this app (app/actions/treatments.ts, app/actions/users.ts,
    // AppHeader.tsx, proxy.ts) reads.
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.id;
        session.user.role = token.role;
        session.user.isDoctor = token.isDoctor ?? false;
      }
      return session;
    },
  },
};
