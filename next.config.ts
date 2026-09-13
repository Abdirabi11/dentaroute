import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./lib/i18n.ts");

// SEC-04: baseline hardening headers, applied to every route. Standalone
// from the rest of `nextConfig` so the `headers()` addition can't
// accidentally disturb `turbopack.root` above it.
const SECURITY_HEADERS = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  // Legacy header, ignored by every modern browser (Chrome/Firefox/Edge all
  // removed their XSS auditors years ago) — included anyway since it's
  // harmless and still expected by some header-scanning compliance tools.
  { key: "X-XSS-Protection", value: "1; mode=block" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  turbopack: {
    root: __dirname,
  },
  // Keeps these out of the server bundle Next traces for each route/Server
  // Action, instead letting Node `require` them normally at runtime —
  // needed for @prisma/client's compiled query-engine binary (see
  // prisma/schema.prisma's `binaryTargets`), which Next's bundler can't
  // usefully process. `bcryptjs` here, not `bcrypt`: this project depends
  // on `bcryptjs` (a pure-JS implementation, no native binary) — `bcrypt`
  // isn't installed, and listing a package that's never imported wouldn't
  // do anything.
  serverExternalPackages: ["@prisma/client", "bcryptjs"],
  // The two PDF-export route handlers (app/api/offer/pdf/route.tsx,
  // app/api/offer/pdf/[id]/route.tsx) register lib/pdf/fonts/*.ttf by
  // absolute path at module load (lib/pdf/theme.ts) rather than reading
  // from `public/` — Vercel's serverless output doesn't reliably ship
  // `public/` alongside a function's own trace, but files matched here are
  // guaranteed to be bundled with that function. `[id]`'s brackets are
  // escaped (`\\[id\\]`) so picomatch treats them as literal path text, not
  // a character class — same convention Next's own docs use for dynamic
  // route keys here.
  outputFileTracingIncludes: {
    "/api/offer/pdf": ["lib/pdf/fonts/**/*"],
    "/api/offer/pdf/\\[id\\]": ["lib/pdf/fonts/**/*"],
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: SECURITY_HEADERS,
      },
    ];
  },
};

export default withNextIntl(nextConfig);
