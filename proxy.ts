// Next.js 16 renamed the `middleware.ts` file convention to `proxy.ts` (see
// node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/proxy.md
// — `middleware.ts` is deprecated but the underlying behavior is unchanged,
// only the file/export name moved).
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { withAuth, type NextRequestWithAuth } from "next-auth/middleware";
import { loginRateLimit } from "@/lib/rate-limit";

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
 * `withAuth` alone only checks *authentication* (is there a valid session?)
 * — it has no concept of role, so `/admin/:path*` needs its own explicit
 * check. Read directly with `getToken` (the same primitive `withAuth` uses
 * internally) rather than `withAuth`'s `callbacks.authorized` option,
 * because that option can only return true/false and both outcomes funnel
 * into the same "redirect to sign-in" behavior — which would bounce an
 * already-authenticated AGENT back to `/login` for a role failure, a
 * confusing "please sign in" for someone who very much is signed in.
 * Redirecting straight to `/dashboard` here is a real UX improvement, not
 * just satisfying "denying access to agents" on paper.
 */
async function guardAdminRoute(req: NextRequest): Promise<NextResponse | null> {
  if (!req.nextUrl.pathname.startsWith("/admin")) return null;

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
 * login POST and role-gating on `/admin`. Rate limiting runs first and can
 * short-circuit with a 429 before the request ever reaches NextAuth's
 * callback handler (and `authorize()`'s bcrypt compare); the admin guard
 * runs next; every other request — including a login POST that passes the
 * limit, or an admin request that passes the role check — falls through to
 * `authMiddleware` exactly as before. `NextRequest` has no `.ip` in this
 * Next.js version (removed, not just deprecated — confirmed against the
 * bundled type declarations), so the IP comes from `x-forwarded-for`, the
 * mandate's own documented fallback.
 */
export default async function proxy(req: NextRequestWithAuth, event: NextFetchEvent) {
  if (req.nextUrl.pathname === "/api/auth/callback/credentials" && req.method === "POST") {
    const forwardedFor = req.headers.get("x-forwarded-for");
    const ip = forwardedFor?.split(",")[0]?.trim() || "127.0.0.1";

    const { success } = await loginRateLimit.limit(ip);
    if (!success) {
      return new NextResponse("Too Many Requests", { status: 429 });
    }
  }

  const adminRedirect = await guardAdminRoute(req);
  if (adminRedirect) return adminRedirect;

  return authMiddleware(req, event);
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/create/:path*",
    "/settings/:path*",
    "/history/:path*",
    "/treatments/:path*",
    "/admin/:path*",
    "/api/auth/callback/credentials",
  ],
};
