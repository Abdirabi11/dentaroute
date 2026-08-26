import type { NextConfig } from "next";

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
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: SECURITY_HEADERS,
      },
    ];
  },
};

export default nextConfig;
