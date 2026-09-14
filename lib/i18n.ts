import { getRequestConfig } from "next-intl/server";
import { defineRouting } from "next-intl/routing";

/**
 * Shared locale config — imported by both this file's `getRequestConfig`
 * (below) and `proxy.ts`'s `createMiddleware(routing)`, so the supported
 * locales/default only ever live in one place.
 *
 * `localePrefix: "never"`: no `/en`/`/tr` URL prefix, even though `app/` is
 * now restructured under `app/[locale]/...` (see proxy.ts's own "Phase 2"
 * note) — `intlMiddleware` still rewrites every request into that segment
 * internally (`Accept-Language` header, then a `NEXT_LOCALE` cookie once
 * set), it's just invisible to the browser, and this file resolves the
 * matching message file from whatever locale that rewrite lands on.
 */
export const routing = defineRouting({
  locales: ["en", "tr"],
  defaultLocale: "en",
  localePrefix: "never",
});

function isSupportedLocale(value: string | undefined): value is (typeof routing.locales)[number] {
  return !!value && (routing.locales as readonly string[]).includes(value);
}

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = isSupportedLocale(requested) ? requested : routing.defaultLocale;

  return {
    locale,
    messages: (await import(`../messages/${locale}.json`)).default,
  };
});
