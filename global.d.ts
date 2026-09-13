// Type-safe next-intl messages/locales, per next-intl's documented `AppConfig`
// augmentation — every `useTranslations()`/`getTranslations()` key is checked
// against `messages/en.json`'s actual shape, so a typo'd or removed key is a
// `tsc` error instead of a silent raw-key render. `messages/tr.json` is kept
// to the same shape by lib/i18n-key-check.ts, run as part of the same
// `tsc --noEmit`.
//
// `Locale` here is the union `use-intl` (the shared library backing both
// `useLocale()`/`useTranslations()` *and* `createTranslator()`, which
// lib/pdf/get-pdf-translator.ts calls directly) checks every locale value
// against — there's only one such global type, so it has to cover both
// consumers. `routing.locales` (the app's own UI locales) is `["en", "tr"]`
// and stays that way; `"ar"` is added on top only because
// `lib/pdf/resolve-locale.ts`'s separate `PDF_LOCALES` list needs it for
// `createTranslator()` calls to type-check. `useLocale()` itself can never
// actually return `"ar"` — proxy.ts/lib/i18n.ts never negotiate it — this
// widening doesn't change what the UI does, only what TypeScript allows.
import { routing } from "@/lib/i18n";

declare module "next-intl" {
  interface AppConfig {
    Locale: (typeof routing.locales)[number] | "ar";
    Messages: typeof import("./messages/en.json");
  }
}
