/** Invisible characters: controls (except newline and tab), zero-width and
 * bidi characters, and the "tag" and variation-selector ranges used to hide
 * text. The excluded format characters are visible Arabic and Syriac signs. */
const INVISIBLE = /(?![\n\t\u0600-\u0605\u06DD\u070F\u08E2])[\p{Cc}\p{Cf}\u{E0100}-\u{E01EF}]/gu;

/** RULES.md §3. Right-to-left text needs no marks to survive: direction is a
 * property of the letters themselves, which are never touched. */
export function sanitizeText(text: string): string {
  return text.replace(/\r\n?|[\u0085\u2028\u2029]/g, "\n").replace(INVISIBLE, "");
}

/** Arabic-Indic, Persian and full-width characters, and Unicode spaces and
 * dashes, as their ASCII equivalents. Always the same length as the input, so
 * a match found in the folded text can be cut out of the original. */
export function foldToAscii(text: string): string {
  return text
    .replace(/[٠-٩]/g, (char) => String(char.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (char) => String(char.charCodeAt(0) - 0x06f0))
    .replace(/[！-～]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
    .replace(/[\p{Zs}\t]/gu, " ")
    .replace(/[\u2010-\u2015\u2212]/g, "-");
}
