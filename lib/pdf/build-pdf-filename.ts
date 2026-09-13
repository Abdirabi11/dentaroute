import type { PdfLocale } from "./resolve-locale";

// The real, language-appropriate word for each locale — used in the
// non-ASCII `utf8` filename (the one modern browsers actually display via
// `filename*=UTF-8''...`). "عرض علاجي" ("treatment offer/proposal") matches
// the exact phrase already used in messages/ar.json's `cover.subtitle`
// ("عرض علاجي مخصص"), for consistency with the PDF's own cover page.
const FILENAME_WORD: Record<PdfLocale, string> = {
  en: "treatment-offer",
  tr: "tedavi-teklifi",
  ar: "عرض-علاجي",
};

// A SEPARATE ascii-only fallback, used only in the `ascii` variant below.
// Turkish's word is already plain ASCII and English needs no fallback at
// all, so both simply reuse `FILENAME_WORD` — Arabic is the one script
// here with no Latin-transliteration path via Unicode decomposition (see
// the `ascii` derivation below), so "عرض-علاجي" would vanish entirely from
// the ASCII `filename=` param rather than degrade gracefully; this is its
// one hardcoded romanized stand-in, never shown to a modern browser.
const FILENAME_WORD_ASCII: Record<PdfLocale, string> = {
  en: FILENAME_WORD.en,
  tr: FILENAME_WORD.tr,
  ar: "arabic-treatment-offer",
};

/**
 * The suggested download filename for a PDF export, in both forms a
 * `Content-Disposition` header needs: `ascii` (RFC 6266's plain `filename=`
 * param, which must be a valid ASCII quoted-string) and `utf8` (the real,
 * possibly non-ASCII name — Turkish last names routinely contain Ş/Ğ/İ/ö/ü/ç
 * — for the RFC 5987 `filename*=UTF-8''...` param modern browsers actually
 * display). `ascii` strips diacritics via Unicode decomposition rather than
 * just deleting non-ASCII bytes outright, so e.g. "Şahin" degrades to
 * "Sahin" instead of "ahin" — dotless ı/I (U+0131/0130) have no canonical
 * decomposition in the Turkish case the language needs, so those two still
 * fall out; acceptable since `ascii` is only ever a fallback for a client
 * too old to parse `filename*` (virtually none in practice).
 */
export function buildPdfFilename(lastName: string, locale: PdfLocale): { ascii: string; utf8: string } {
  const safeLastName = (lastName || "patient").replace(/\s+/g, "-");
  const utf8 = `${safeLastName}-${FILENAME_WORD[locale]}.pdf`;
  // NFKD decomposes e.g. "Ş" into "S" + a combining cedilla — the second
  // replace then drops that (and every other) combining mark along with any
  // remaining non-ASCII code point in one pass, since combining marks
  // (U+0300–U+036F) are themselves outside \x20-\x7E. Arabic last names have
  // no such decomposition and are dropped to "patient" here, same as they
  // already were before this word was made locale-appropriate.
  const asciiName = safeLastName.normalize("NFKD").replace(/[^\x20-\x7E]/g, "");
  const ascii = `${asciiName || "patient"}-${FILENAME_WORD_ASCII[locale]}.pdf`;
  return { ascii, utf8 };
}

/** A complete, ready-to-send `Content-Disposition` header value. */
export function buildContentDisposition(lastName: string, locale: PdfLocale): string {
  const { ascii, utf8 } = buildPdfFilename(lastName, locale);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(utf8)}`;
}
