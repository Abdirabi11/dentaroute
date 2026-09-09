import { getRequestConfig } from "next-intl/server";
import { defineRouting } from "next-intl/routing";

/**
 * Shared locale config — imported by both this file's `getRequestConfig`
 * (below) and `proxy.ts`'s `createMiddleware(routing)`, so the supported
 * locales/default only ever live in one place.
 *
 * `localePrefix: "never"`: no `/en`/`/tr` URL prefix and no `[locale]`
 * route segment yet — this task only wires up the i18n plumbing, it
 * deliberately doesn't move any routes yet (see proxy.ts). The proxy still
 * negotiates a locale per request (`Accept-Language` header, then a
 * `NEXT_LOCALE` cookie once set) and this file resolves the matching
 * message file from it — that negotiation just isn't reflected in the URL
 * until the app is actually restructured under `[locale]`.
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
