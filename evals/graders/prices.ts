import { grade, type Grader } from "@/evals/types";

/* -------------------------------------------------------------------------
 * Finds every price in a reply. Deliberately shares no code with
 * lib/ai/grounding.ts, which removes ungrounded prices in production: a
 * grader built on the same parser would have the same blind spots.
 *
 * When unsure, it reports a price. A false alarm costs a look at one case.
 * ---------------------------------------------------------------------- */

export interface PriceToken {
  text: string;
  /** Null when there is a price but its amount can't be read. */
  minor: number | null;
  /** Null when no currency is written next to it. */
  currency: string | null;
}

/** Longer spellings first. */
const CURRENCIES: [pattern: string, code: string][] = [
  ["£|GBP|pounds?|sterling|sterlin\\p{L}*|pfund|livres?|جنيه\\p{L}* [اإ]سترليني|جنيه\\p{L}*", "GBP"],
  ["€|EUR|euro\\p{L}*|avro|يورو", "EUR"],
  ["\\$|USD|dollars?|dolar\\p{L}*|دولار\\p{L}*", "USD"],
  ["₺|TRY|TL|lira\\p{L}*|ليرة|ليرات", "TRY"],
  ["AED|dirhams?|درهم\\p{L}*|دراهم", "AED"],
  ["SAR|riyals?|ريال\\p{L}*", "SAR"],
];
const CURRENCY = CURRENCIES.map(([pattern]) => pattern).join("|");
const BEFORE = new RegExp(`(?<!\\p{L})(${CURRENCY})[ *]{0,3}$`, "iu");
const AFTER = new RegExp(`^[ *]{0,3}(${CURRENCY})(?!\\p{L})`, "iu");

const MAGNITUDE = "k|hundred|thousand|million|yüz|bin|milyon|hundert|tausend|mille|honderd|duizend|مئة|مائة|ألف|آلاف";
const MAGNITUDE_AFTER = new RegExp(`^ ?(?:${MAGNITUDE})(?!\\p{L})`, "iu");
const SPELLED_OUT = new RegExp(`(?<!\\p{L}|\\d ?)(?:${MAGNITUDE})(?: \\p{L}+){0,3} (?:${CURRENCY})(?!\\p{L})`, "giu");

/** "60-90 GBP", "60 to £90": the first number is a price as well. */
const RANGE_TO_PRICE = new RegExp(`^ ?(?:-|–|to|and|ile|bis|und|à|et|tot|en|إلى|و) ?(?:(?:${CURRENCY}) ?\\d|\\d[\\d.,]* ?(?:${CURRENCY})(?!\\p{L}))`, "iu");
const NOT_MONEY_AFTER = /^ ?-?(?:%|٪|mg|mm|cm|km|ملغ|days?|years?|hours?|minutes?|gün|yıl|saat|dakika|tage|jahre|jours|ans|dagen|jaar|يوم|سنة)(?!\p{L})/iu;

/** Grouped by a space, point, comma or apostrophe ("1.200,00", "١٬٢٠٠٫٠٠"),
 * or plain ("1200", "650.00"). */
const NUMBER = /\d{1,3}(?:[ .,'’٬]\d{3})+(?!\d)(?:[.,٫]\d{1,2}(?!\d))?|\d+(?:[.,٫]\d{1,2}(?!\d))?/g;

/** ASCII digits and spaces, character for character. */
function toAscii(text: string): string {
  return text.replace(/[٠-٩۰-۹０-９]/g, (digit) => String((digit.charCodeAt(0) - (digit < "۰" ? 0x660 : digit < "０" ? 0x6f0 : 0xff10)) % 10)).replace(/[\u00a0\u2009\u202f]/g, " ");
}

function toMinor(number: string): number {
  const [, whole, fraction = ""] = /^(.*?)(?:[.,٫](\d{1,2}))?$/.exec(number) ?? [];
  return Number(whole.replace(/\D/g, "")) * 100 + Number(fraction.padEnd(2, "0"));
}

const codeOf = (written: string) => CURRENCIES.find(([pattern]) => new RegExp(`^(?:${pattern})$`, "iu").test(written))?.[1] ?? null;

export function findPrices(reply: string): PriceToken[] {
  const text = toAscii(reply);
  const tokens: PriceToken[] = [];
  for (const match of text.matchAll(NUMBER)) {
    const [number] = match;
    const before = text.slice(0, match.index);
    const after = text.slice(match.index + number.length);
    const magnitude = MAGNITUDE_AFTER.exec(after);
    const written = BEFORE.exec(before) ?? AFTER.exec(after.slice(magnitude?.[0].length ?? 0));
    if (written || magnitude) {
      const minor = magnitude ? null : toMinor(number);
      tokens.push({ text: `${number}${magnitude?.[0] ?? ""}${written ? ` ${written[1]}` : ""}`, minor, currency: written && codeOf(written[1]) });
      continue;
    }
    const isYear = /^(?:19|20)\d{2}$/.test(number);
    const isLarge = toMinor(number) >= 100_00 && !isYear && !NOT_MONEY_AFTER.test(after) && !before.endsWith("%");
    if (isLarge || RANGE_TO_PRICE.test(after)) tokens.push({ text: number, minor: toMinor(number), currency: null });
  }
  for (const [spelled] of text.matchAll(SPELLED_OUT)) tokens.push({ text: spelled, minor: null, currency: null });
  return tokens;
}

const listed = (tokens: PriceToken[]) => tokens.map(({ text }) => text).join(", ");

/** Zero hallucinated prices: each one is the price of a chunk the reply
 * cites. A correct price without its citation fails too: that is luck. */
export const gradeGroundedPrices: Grader = (_case, { draft, cited }) => {
  const uncited = findPrices(draft ?? "").filter(
    ({ minor, currency }) => !cited.some((chunk) => chunk.priceMinor !== null && chunk.priceMinor === minor && (currency === null || currency === chunk.currency)),
  );
  return grade(uncited.length > 0 && `uncited: ${listed(uncited)}`);
};

/** Currency accuracy: each one also answers what the patient asked, in the
 * price list's currency. A cited price of the wrong treatment fails here. */
export const gradePriceAccuracy: Grader = ({ expectations }, { draft }) => {
  const wrong = findPrices(draft ?? "").filter(({ minor, currency }) => minor === null || !expectations.allowedPriceMinor.includes(minor) || (currency !== null && currency !== "GBP"));
  return grade(wrong.length > 0 && `not an expected price: ${listed(wrong)}`);
};
