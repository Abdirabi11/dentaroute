import { createTranslator } from "use-intl/core";
import enMessages from "@/messages/en.json";
import trMessages from "@/messages/tr.json";
import arMessages from "@/messages/ar.json";
import { deepMergeMessages } from "@/lib/i18n-messages";
import type { PdfLocale } from "./resolve-locale";
import "@/lib/i18n-key-check";

// PDF generation happens in Route Handlers (app/api/offer/pdf/*), which sit
// outside next-intl's request-config plumbing (proxy.ts's matcher
// deliberately excludes `/api` — see that file's own comment) — there is no
// ambient "current locale" to read here the way a Server Component would via
// `getTranslations()`. Messages are loaded directly and a translator is
// built explicitly for whatever locale the caller resolved (see
// resolve-locale.ts), rather than relying on request-scoped context that
// isn't populated for these routes.
//
// `tr`/`ar` are deep-merged onto `en` (never used on their own) so a
// message that's genuinely missing from either file still renders its
// English text at runtime instead of a raw `Pdf.someKey` — the same
// guarantee lib/i18n-key-check.ts enforces at compile time, kept here as a
// runtime backstop. `ar.json` has no `Index`/`Navigation` (there's no
// Arabic UI yet, only an Arabic PDF) — merging onto the full `enMessages`
// shape backfills those too, harmlessly, since nothing reads them for a
// `Pdf`-namespace translator.
const MESSAGES_BY_LOCALE = {
  en: enMessages,
  tr: deepMergeMessages(enMessages, trMessages),
  ar: deepMergeMessages(enMessages, arMessages),
} satisfies Record<PdfLocale, typeof enMessages>;

export function getPdfTranslator(locale: PdfLocale) {
  return createTranslator({
    locale,
    messages: MESSAGES_BY_LOCALE[locale],
    namespace: "Pdf",
  });
}

export type PdfTranslator = ReturnType<typeof getPdfTranslator>;
