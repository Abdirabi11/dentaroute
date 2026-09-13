/**
 * Compile-time half of the translation fallback (the runtime half is
 * `deepMergeMessages`, lib/i18n-messages.ts): fails `npx tsc --noEmit` if
 * any PDF locale's messages/*.json is missing a dotted key path that exists
 * under `messages/en.json`'s `Pdf` namespace. Nothing here runs — `tsc`'s
 * `include` glob type-checks every `.ts` file in the project regardless of
 * whether it's imported, so this file only has to exist for the assertions
 * below to be enforced.
 *
 * Scoped to the `Pdf` namespace specifically, not the whole file: PDF
 * locales (`lib/pdf/resolve-locale.ts`'s `PDF_LOCALES`) are a different,
 * deliberately-separate list from the app's own UI locales
 * (`routing.locales`, lib/i18n.ts) — `messages/ar.json` has no `Index`/
 * `Navigation` (there is no Arabic UI yet) and isn't meant to, so comparing
 * whole files here would be a false mismatch, not a real bug.
 *
 * Adding a 4th PDF locale later needs exactly two lines: an `import type`
 * for its messages file, and one `AssertHasEveryPdfKey<...>` use below —
 * the generic assertion itself never changes.
 *
 * If an assertion line is red, the type TypeScript prints names the exact
 * missing path(s) — add them to that locale's messages file.
 */
import type enMessages from "@/messages/en.json";
import type trMessages from "@/messages/tr.json";
import type arMessages from "@/messages/ar.json";

type DeepKeys<T> = T extends readonly unknown[]
  ? never
  : T extends object
    ? { [K in keyof T & string]: T[K] extends object ? K | `${K}.${DeepKeys<T[K]>}` : K }[keyof T & string]
    : never;

type EnPdfKeys = DeepKeys<typeof enMessages.Pdf>;

type MissingKeys<T> = Exclude<EnPdfKeys, DeepKeys<T>>;

type AssertHasEveryPdfKey<T> = MissingKeys<T> extends never ? true : ["missing Pdf key(s):", MissingKeys<T>];

const _trHasEveryPdfKey: AssertHasEveryPdfKey<typeof trMessages.Pdf> = true;
const _arHasEveryPdfKey: AssertHasEveryPdfKey<typeof arMessages.Pdf> = true;
void _trHasEveryPdfKey;
void _arHasEveryPdfKey;
