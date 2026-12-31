import { BANNED_PHRASES, sourceLabel } from "@/lib/ai/prompts/intake";
import { foldToAscii, sanitizeText } from "@/lib/ai/text";
import { COPILOT_LANGUAGES, type CopilotLanguage } from "@/lib/validation/copilot";

/* -------------------------------------------------------------------------
 * Checks a draft after generation (RULES.md §2). The prompt asks the model
 * not to invent prices; this makes sure. Anything that might be a price and
 * can't be matched exactly to a cited chunk goes, with its whole sentence:
 * a sentence lost by mistake is visible and easily retyped, an invented
 * price sent to a patient is neither.
 * ---------------------------------------------------------------------- */

export interface CitedPrice {
  priceMinor: number | null;
  currency: string | null;
}

export interface BannedPhraseHit {
  locale: CopilotLanguage;
  phrase: string;
}

export interface GroundingResult {
  draft: string;
  /** Each unmatched price as written, one entry per occurrence. */
  strippedPrices: string[];
  bannedPhraseHits: BannedPhraseHit[];
}

/* ------------------------------------------------------------- citations */

const CITATION = /\s*\[\s*S\d+(?:\s*[,;،]\s*S\d+)*\s*\]/gi;

/** Reads the draft's [S1] markers, which refer to `sources` by position, and
 * removes them. Markers that point at no source are removed too. */
export function resolveCitations<T>(draft: string, sources: T[]): { draft: string; cited: T[] } {
  const labels = new Set(Array.from(draft.matchAll(CITATION), ([marker]) => marker.toUpperCase().match(/S\d+/g) ?? []).flat());
  return { draft: draft.replace(CITATION, ""), cited: sources.filter((_, index) => labels.has(sourceLabel(index))) };
}

/* ---------------------------------------------------------------- prices */

/** Currency names with the codes each may mean. No codes: always unmatched. */
const CURRENCIES: { pattern: string; codes: string[] }[] = [
  { pattern: "US\\$", codes: ["USD"] },
  { pattern: "(?:CA?|A|AU|NZ|HK|S)\\$", codes: [] },
  { pattern: "\\$|dollars?|dolar\\p{L}*|دولار\\p{L}*", codes: ["USD"] },
  { pattern: "£|pounds?|sterlin\\p{L}*|quid|pfund|livres?|ponden|pond|جنيه\\p{L}* [اإ]?سترليني|باوند", codes: ["GBP"] },
  { pattern: "€|euro\\p{L}*|avro|[اأي]?[وي]ورو", codes: ["EUR"] },
  { pattern: "₺|TL|liras?|lira\\p{L}*|ليرة|ليرات", codes: ["TRY"] },
  { pattern: "dirhams?|dirhem|درهم\\p{L}*|دراهم", codes: ["AED", "MAD"] },
  { pattern: "riyals?|riyal|ريال\\p{L}*", codes: ["SAR", "QAR", "OMR"] },
  { pattern: "dinars?|dinar|دينار\\p{L}*|دنانير", codes: ["KWD", "BHD", "JOD"] },
  { pattern: "جنيه\\p{L}*", codes: ["EGP", "GBP"] },
  { pattern: "pence|cents?|kuruş", codes: [] },
  ...["GBP", "EUR", "USD", "TRY", "AED", "SAR", "QAR", "KWD", "BHD", "OMR", "JOD", "EGP", "MAD", "CHF", "CAD", "AUD", "SEK", "NOK", "DKK", "PLN"].map((code) => ({ pattern: code, codes: [code] })),
];
const CURRENCY = CURRENCIES.map(({ pattern }) => pattern).join("|");
/** Between a number and its currency, including markdown bold. */
const GAP = "[ *_:()]{0,4}";
const CURRENCY_AFTER = new RegExp(`^${GAP}(${CURRENCY})(?!\\p{L})(?!/CAM)`, "iu");
const CURRENCY_BEFORE = new RegExp(`(?<!\\p{L})(${CURRENCY})${GAP}$`, "iu");

const MAGNITUDE = "k|hundred|thousand|million|yüz|bin|milyon|hundert|tausend|mille|honderd|duizend|مئة|مائة|مئات|ألف|الف|آلاف|مليون";
const MAGNITUDE_AFTER = new RegExp(`^ ?(?:${MAGNITUDE})(?!\\p{L})`, "iu");
/** "twelve hundred pounds": a price without a digit in it. */
const SPELLED_PRICE = new RegExp(`(?<!\\p{L})(?:${MAGNITUDE})(?: \\p{L}+){0,3} (?:${CURRENCY})(?!\\p{L})`, "giu");

const PRICE_WORD_BEFORE = /(?:price|cost|fee|charge|fiyat|ücret|tutar|maliyet|سعر|تكلفة|كلفة|preis|kostet|kosten|prix|coût|tarif|prijs)[^\d\n]{0,20}$/iu;
const ENDS_CLAUSE = /^\s*(?:$|[.!?؟،,;)]|per |each |for )/iu;
const UNIT_AFTER = /^ ?-?(?:%|٪|mg|ملغ|ملجم|مجم|km|mm|cm|met(?:re|er)s?|min(?:utes?)?|minuten|dakika|hours?|saat|days?|gün|tage|jours|dagen|years?|yıl|دقيقة|يوم|سنة)(?!\p{L})/iu;
const RANGE = new RegExp(`^${GAP}(?:${CURRENCY})?${GAP}(?:-|to|and|ile|ve|bis|und|à|et|tot|en|إلى|الى|و)${GAP}(?:${CURRENCY})?${GAP}$`, "iu");

/** Grouped ("1.200,00", "1 200", "١٬٢٠٠") or plain ("1200", "650.00"). */
const NUMBER = /\d{1,3}(?:[ .,'’٬،]\d{3})+(?!\d)(?:[.,٫]\d{1,2}(?!\d))?|\d+(?:[.,٫]\d+)*/g;

/** Minor units, by string rather than float. Null when it can't be read with
 * certainty. One separator before three digits groups thousands: no currency
 * is quoted to three decimals here. */
function parseMinor(number: string): number | null {
  const match = /^(\d+|\d{1,3}(?:[ .,'’٬،]\d{3})+)(?:[.,٫](\d{1,2}))?$/.exec(number);
  if (!match) return null;
  const [, whole, fraction = ""] = match;
  const separators = new Set(whole.replace(/\d/g, ""));
  if (separators.size > 1 || (separators.size === 1 && whole.startsWith("0"))) return null;
  if (fraction && separators.has(number.at(-fraction.length - 1) ?? "")) return null;
  const minor = Number(whole.replace(/\D/g, "")) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(minor) ? minor : null;
}

function currencyCodes(written: string): string[] | null {
  // Lower-case "try" and "cad" are far more likely to be words.
  if (written === "try" || written === "cad") return null;
  return CURRENCIES.find(({ pattern }) => new RegExp(`^(?:${pattern})$`, "iu").test(written))?.codes ?? null;
}

interface NumberToken {
  start: number;
  end: number;
  /** As far as the currency or magnitude next to it. */
  shownStart: number;
  shownEnd: number;
  minor: number | null;
  /** Null when no currency is written next to it. */
  codes: string[] | null;
  isPrice: boolean;
}

function readNumber(sentence: string, start: number, number: string): NumberToken {
  const end = start + number.length;
  const before = sentence.slice(0, start);
  const after = sentence.slice(end);
  const token: NumberToken = { start, end, shownStart: start, shownEnd: end, minor: parseMinor(number), codes: null, isPrice: false };

  const magnitude = MAGNITUDE_AFTER.exec(after);
  if (magnitude) return { ...token, shownEnd: end + magnitude[0].length, minor: null, isPrice: true };

  const prefix = CURRENCY_BEFORE.exec(before);
  const suffix = CURRENCY_AFTER.exec(after);
  // "£650" binds tighter than whatever follows. Otherwise "650 GBP" order wins.
  const usePrefix = prefix !== null && (suffix === null || prefix[0].length === prefix[1].length);
  const written = usePrefix ? prefix[1] : suffix?.[1];
  const codes = written ? currencyCodes(written) : null;
  if (codes) {
    if (usePrefix) token.shownStart = start - prefix[0].length;
    else token.shownEnd = end + (suffix?.[0].length ?? 0);
    return { ...token, codes, isPrice: true };
  }

  // No currency. A large number is presumed to be a price unless it plainly isn't.
  const isDate = /^\d{1,2}\.\d{1,2}\.(?:\d{2}|\d{4})$/.test(number);
  const isPercentage = /%$/.test(before);
  const isModelName = /[a-z]-?$/i.test(before);
  if (isDate || isPercentage || isModelName || UNIT_AFTER.test(after)) return token;
  const isYear = /^(?:19|20)\d{2}$/.test(number);
  const afterPriceWord = PRICE_WORD_BEFORE.test(before);
  const isLarge = token.minor === null || token.minor >= 100_00;
  return { ...token, isPrice: isYear ? afterPriceWord : isLarge || (afterPriceWord && ENDS_CLAUSE.test(after)) };
}

function findUngrounded(sentence: string, cited: CitedPrice[]): string[] {
  const folded = foldToAscii(sentence);
  const tokens = Array.from(folded.matchAll(NUMBER), (match) => readNumber(folded, match.index, match[0]));

  // In "60-90 GBP" and "between 60 and 90 GBP" the first number is a price too.
  for (let i = 1; i < tokens.length; i++) {
    const [left, right] = [tokens[i - 1], tokens[i]];
    if ((left.codes || right.codes) && RANGE.test(folded.slice(left.end, right.start))) left.isPrice = right.isPrice = true;
  }

  const isCited = ({ minor, codes }: NumberToken) =>
    cited.some(({ priceMinor, currency }) => priceMinor !== null && currency !== null && priceMinor === minor && (codes === null || codes.includes(currency.toUpperCase())));

  return [
    ...tokens.filter((token) => token.isPrice && !isCited(token)).map((token) => sentence.slice(token.shownStart, token.shownEnd).trim()),
    ...Array.from(folded.matchAll(SPELLED_PRICE), (match) => sentence.slice(match.index, match.index + match[0].length)),
  ];
}

const ABBREVIATION = /(?:^|[^\p{L}])(?:approx|ca|incl|excl|min|max|no|nr|dr|mr|mrs|ms|vs|e\.g|i\.e|vb|örn|yakl|yak|z\.b|bzw|env)\.$/iu;

/** Splits into sentences, each keeping its trailing whitespace. */
function splitSentences(text: string): string[] {
  const sentences: string[] = [];
  let start = 0;
  for (const match of text.matchAll(/[.!?؟…。]+["'”’»)*_]*\s+|\n+/g)) {
    const end = match.index + match[0].length;
    const upToMark = text.slice(start, match.index + 1);
    const isListNumber = /^\s*\d{1,2}\.$/.test(upToMark);
    if (!match[0].includes("\n") && (isListNumber || ABBREVIATION.test(upToMark))) continue;
    sentences.push(text.slice(start, end));
    start = end;
  }
  if (start < text.length) sentences.push(text.slice(start));
  return sentences;
}

/* -------------------------------------------------------- banned phrases */

/** Case, accents, vowel marks and Arabic letter variants removed, so
 * "AĞRISIZ", "agrisiz" and "ağrısız" are all the same. */
function normalize(text: string): string {
  return foldToAscii(sanitizeText(text))
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\p{M}ـ*_]/gu, "")
    .replace(/ı/g, "i")
    .replace(/ى/g, "ي")
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, " ");
}

/** Arabic joins "and" or "the" to the next word, so it may match mid-word. */
const BANNED = COPILOT_LANGUAGES.flatMap((locale) =>
  BANNED_PHRASES[locale].map((phrase) => ({
    locale,
    phrase,
    regex: new RegExp(`${locale === "ar" ? "" : "(?<!\\p{L})"}${normalize(phrase).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "u"),
  })),
);
const DOSE = /\d ?(?:mg|ملغ|ملجم|مجم)(?!\p{L})/u;

/** Every locale's list, whatever language the draft is in: one draft can mix
 * languages, and the detected language could be wrong. */
function findBannedPhrases(draft: string): BannedPhraseHit[] {
  const text = normalize(draft);
  const hits = BANNED.filter(({ regex }) => regex.test(text)).map(({ locale, phrase }) => ({ locale, phrase }));
  const dose = DOSE.exec(text);
  return dose ? [...hits, { locale: /mg/.test(dose[0]) ? "en" : "ar", phrase: dose[0] }] : hits;
}

/* ------------------------------------------------------------------------ */

/** `citedChunks` must be only the chunks the draft cites: a correct price
 * from an uncited chunk is luck, not grounding, and is stripped as well. */
export function validateGrounding(draft: string, citedChunks: CitedPrice[]): GroundingResult {
  const strippedPrices: string[] = [];
  const kept = splitSentences(sanitizeText(draft)).map((sentence) => {
    const ungrounded = findUngrounded(sentence, citedChunks);
    if (ungrounded.length === 0) return sentence;
    strippedPrices.push(...ungrounded);
    return /\n/.test(sentence) ? sentence.slice(sentence.search(/\s*$/)) : "";
  });
  const checked = kept.join("").replace(/\n{3,}/g, "\n\n").trim();
  return { draft: checked, strippedPrices, bannedPhraseHits: findBannedPhrases(checked) };
}
