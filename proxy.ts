// Next.js 16 renamed the `middleware.ts` file convention to `proxy.ts` (see
// node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/proxy.md
// — `middleware.ts` is deprecated but the underlying behavior is unchanged,
// only the file/export name moved).
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { withAuth, type NextRequestWithAuth } from "next-auth/middleware";
import createIntlMiddleware from "next-intl/middleware";
import { loginRateLimit } from "@/lib/rate-limit";
import { routing } from "@/lib/i18n";

// `withAuth(options)` returns the actual auth proxy function, bound to our
// custom sign-in page — a bare `export { default } from "next-auth/middleware"`
// would (a) use next-auth's default `/api/auth/signin` page instead of our
// `/login`, and (b) Next's build-time proxy-export check rejects a pure
// re-export here, so the call has to happen in this file.
const authMiddleware = withAuth({
  pages: {
    signIn: "/login",
  },
});

/**
 * Phase 2: `app/` was migrated to `app/[locale]/...` (`app/api` excepted —
 * see that folder's own CRITICAL note), so every page request now needs
 * `intlMiddleware`'s internal rewrite (`/dashboard` -> `/en/dashboard`) to
 * resolve at all — `localePrefix: "never"` (lib/i18n.ts) keeps that
 * rewrite invisible to the browser, so every external path this file
 * already reasons about (`/admin`, `/dashboard`, …) is completely
 * unaffected. This previously 404'd every route when tried before the
 * `[locale]` tree existed (see this file's git history) — safe now that
 * it does.
 */
const intlMiddleware = createIntlMiddleware(routing);

const PROTECTED_PATH_PREFIXES = [
  "/dashboard",
  "/leads",
  "/patients",
  "/tasks",
  "/operations",
  "/scheduling",
  "/create",
  "/settings",
  "/history",
  "/treatments",
  "/admin",
  "/definitions",
  "/reports",
  "/doctor",
  "/owner",
];

// `/definitions/services|doctors|hospitals|bank-accounts|api-keys` are
// ADMIN-only for the same reason `/admin` is (app/actions/definitions.ts's
// `getServices`/`getDoctors`/`getHospitals`, and app/actions/apikeys.ts's /
// app/actions/bank-accounts.ts's own reads, all call `requireAdminUser()`)
// — without this, an AGENT hitting one of those URLs directly gets a raw
// 500 (the page-level `requireAdminUser()` throw, uncaught) instead of the
// same clean redirect `/admin` already gives a wrong-role request.
const ADMIN_ONLY_PATH_PREFIXES = [
  "/admin",
  "/definitions/services",
  "/definitions/tags",
  "/definitions/doctors",
  "/definitions/hospitals",
  "/definitions/bank-accounts",
  "/definitions/api-keys",
  "/definitions/merge",
  "/reports",
  // The owner's Traffic Light Board.
  "/owner",
  // Task 3.2d: duplicate review + merge history — plan-phase3.md §3.2's
  // own "ADMIN-only. Merging clinical records is not an agent action,"
  // same reasoning as `/definitions/merge`'s own entry above.
  "/patients/duplicates",
  "/patients/merges",
];

/**
 * `withAuth` alone only checks *authentication* (is there a valid session?)
 * — it has no concept of role, so these admin-only paths need their own
 * explicit check. Read directly with `getToken` (the same primitive
 * `withAuth` uses internally) rather than `withAuth`'s `callbacks.authorized`
 * option, because that option can only return true/false and both outcomes
 * funnel into the same "redirect to sign-in" behavior — which would bounce
 * an already-authenticated AGENT back to `/login` for a role failure, a
 * confusing "please sign in" for someone who very much is signed in.
 * Redirecting straight to `/dashboard` here is a real UX improvement, not
 * just satisfying "denying access to agents" on paper.
 */
async function guardAdminRoute(req: NextRequest): Promise<NextResponse | null> {
  if (!ADMIN_ONLY_PATH_PREFIXES.some((prefix) => req.nextUrl.pathname.startsWith(prefix))) return null;

  const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });
  if (!token) {
    const signInUrl = new URL("/login", req.url);
    signInUrl.searchParams.set("callbackUrl", req.nextUrl.pathname);
    return NextResponse.redirect(signInUrl);
  }
  if (token.role !== "ADMIN") {
    return NextResponse.redirect(new URL("/dashboard", req.url));
  }
  return null;
}

/**
 * Wraps `authMiddleware` with brute-force protection on the credentials
 * login POST, role-gating on `/admin`, and (new in Phase 2) locale
 * negotiation for every page via `intlMiddleware`. Rate limiting runs
 * first and can short-circuit with a 429 before the request ever reaches
 * NextAuth's callback handler (and `authorize()`'s bcrypt compare) — that
 * branch returns immediately and never touches `intlMiddleware`, since
 * `/api` isn't part of the `[locale]` tree. For every other request: a
 * `PROTECTED_PATH_PREFIXES` path still gets exactly the admin-guard +
 * auth check it always got — an unauthenticated or wrong-role request is
 * redirected before `intlMiddleware` ever runs — and only an
 * authenticated request (or any public page, which was never gated here)
 * falls through to `intlMiddleware`, which every page now needs to
 * resolve into `app/[locale]/...`. `NextRequest` has no `.ip` in this
 * Next.js version (removed, not just deprecated — confirmed against the
 * bundled type declarations), so the IP comes from `x-forwarded-for`, the
 * mandate's own documented fallback.
 */
export default async function proxy(req: NextRequestWithAuth, event: NextFetchEvent) {
  const { pathname } = req.nextUrl;

  if (pathname === "/api/auth/callback/credentials" && req.method === "POST") {
    const forwardedFor = req.headers.get("x-forwarded-for");
    const ip = forwardedFor?.split(",")[0]?.trim() || "127.0.0.1";

    const { success } = await loginRateLimit.limit(ip);
    if (!success) {
      return new NextResponse("Too Many Requests", { status: 429 });
    }
    return NextResponse.next();
  }

  const isProtectedPath = PROTECTED_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix));
  if (isProtectedPath) {
    const adminRedirect = await guardAdminRoute(req);
    if (adminRedirect) return adminRedirect;

    const authResult = await authMiddleware(req, event);
    // Only an actual redirect (unauthenticated -> /login) should short-
    // circuit here. `authMiddleware` resolves to `undefined` on success
    // (no `onSuccess` callback was passed to `withAuth`, per next-auth's
    // own source — see node_modules/next-auth/next/middleware.js), so this
    // check is logically equivalent to a plain `if (authResult)`: the only
    // other possible value is a `NextResponse.redirect(...)`, which is
    // always status 307 here (neither this file nor next-auth ever passes
    // a custom status). Kept explicit anyway, at the architect's request.
    if (authResult && (authResult.status === 307 || authResult.status === 302 || authResult.status === 308)) {
      return authResult;
    }
    // Authorized — still falls through to `intlMiddleware` below.
  }

  return intlMiddleware(req);
}

export const config = {
  matcher: [
    "/api/auth/callback/credentials",
    // Everything except API routes, Next internals, Vercel internals, and
    // any path with a file extension (static assets) — next-intl's own
    // recommended pattern, so `intlMiddleware` can negotiate a locale on
    // every page, public and protected alike.
    "/((?!api|_next|_vercel|.*\\..*).*)",
  ],
};
