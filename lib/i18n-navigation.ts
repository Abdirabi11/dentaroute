import { createNavigation } from "next-intl/navigation";
import { routing } from "@/lib/i18n";

/**
 * next-intl's locale-aware `Link`/`useRouter`/`usePathname`, bound to this
 * app's `routing` config (lib/i18n.ts). With `localePrefix: "never"`,
 * calling `useRouter().replace(pathname, { locale })` still briefly
 * targets a `/<locale>/...` URL internally (next-intl always does this
 * when a locale change is requested, regardless of prefix mode) — but it
 * also writes the `NEXT_LOCALE` cookie before navigating, and proxy.ts's
 * `intlMiddleware` immediately strips that prefix back off on the next
 * request, since "never" mode never shows one externally. Net effect: one
 * extra redirect hop, the same URL the user started on, new locale
 * applied — this is next-intl's own documented trade-off for switching
 * locale without a visible prefix, not a bug to work around.
 */
export const { Link, usePathname, useRouter, redirect, getPathname } = createNavigation(routing);
