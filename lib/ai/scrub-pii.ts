import { foldToAscii, sanitizeText } from "@/lib/ai/text";

/* -------------------------------------------------------------------------
 * Removes contact details and identifiers from patient text before it leaves
 * the app (RULES.md §4). Works on the shape of values; the Sentry scrubber
 * (lib/sentry/scrub-health-data.ts) works on key names. Neither replaces the
 * other.
 *
 * When unsure it redacts: a lost number costs the coordinator a glance at the
 * original, a leaked one can't be taken back. Names are deliberately kept.
 * ---------------------------------------------------------------------- */

export type PiiKind = "URL" | "EMAIL" | "ACCOUNT" | "PHONE" | "ID_NUMBER" | "NUMBER";

export interface ScrubResult {
  text: string;
  redactionCount: number;
  /** Which kinds were found, never the values. */
  patternsHit: PiiKind[];
}

interface PiiPattern {
  kind: PiiKind;
  regex: RegExp;
  /** Extra check on the matched digits. */
  accept?: (digits: string) => boolean;
}

function isTurkishId(digits: string): boolean {
  const d = [...digits].map(Number);
  const odd = d[0] + d[2] + d[4] + d[6] + d[8];
  const even = d[1] + d[3] + d[5] + d[7];
  const tenth = (((odd * 7 - even) % 10) + 10) % 10;
  return d[9] === tenth && d[10] === (odd + even + tenth) % 10;
}

function passesLuhn(digits: string): boolean {
  const sum = [...digits].reverse().reduce((total, char, i) => {
    const value = Number(char) * (i % 2 === 1 ? 2 : 1);
    return total + (value > 9 ? value - 9 : value);
  }, 0);
  return sum % 10 === 0;
}

/** What people put between the digits of a phone number. */
const SEP = "[ .()/-]{0,3}";
const ID_LABEL =
  "(?:(?<!\\p{L})(?:passport|pasaport\\p{L}*|reisepass|passeport|paspoort|t\\.? ?c\\.?|tckn|kimlik|iqama|civil id|id)|جواز|هوية|الهوية|إقامة|الإقامة)";
const ID_FILLER = "(?:[ :#=.-]|no|nr|num(?:ber|ara\\p{L}*|mer)?|numéro|card|kart\\p{L}*|kimlik|is|رقم\\p{L}*|هو|هي|السفر){0,8}";

/** Tried in order, most specific first. Each one only sees what the earlier
 * ones left, so a phone number is gone before the generic digit rule runs. */
const PATTERNS: PiiPattern[] = [
  { kind: "URL", regex: /(?:https?:\/\/|www\.)[^\s<>"]*[^\s<>".,;:!?)\]'،؟]/giu },
  // Without a scheme: any common domain with a path, or a bare generic one.
  { kind: "URL", regex: /(?<![@\p{L}\p{N}._-])(?:[a-z0-9-]+\.)+(?:(?:com|net|org|info|me|io|co|app|link|ly|gl|gle|be|uk|tr|de|fr|nl|ae|sa)\/[^\s<>"]*[^\s<>".,;:!?)\]'،؟]|(?:com|net|org|info)(?:\.[a-z]{2})?(?![\p{L}\p{N}@]))/giu },
  { kind: "EMAIL", regex: /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu },
  { kind: "ACCOUNT", regex: /(?<![\p{L}\p{N}])[A-Z]{2}\d{2}(?:[ -]?[A-Z0-9]{4}){2,7}(?:[ -]?[A-Z0-9]{1,3})?(?![\p{L}\p{N}])/gu, accept: (digits) => digits.length >= 10 },
  { kind: "ACCOUNT", regex: /(?<![\p{L}\p{N}])[a-z]{2}\d{2}(?:[ -]?\d){11,28}(?!\d)/giu },
  // Every phone rule ends on two adjacent digits, so that "... 45 67 2 implants" keeps its 2.
  { kind: "PHONE", regex: new RegExp(`(?:\\+|(?<![\\d.,])00)${SEP}[1-9](?:${SEP}\\d){5,13}\\d(?!\\d)`, "gu") },
  { kind: "ID_NUMBER", regex: /(?<!\d)784[ -]?(?:19|20)\d{2}[ -]?\d{7}[ -]?\d(?!\d)/gu }, // Emirates ID
  {
    kind: "ID_NUMBER",
    // A labelled number, unless it is shaped like a national phone number.
    regex: new RegExp(`(?<=${ID_LABEL}${ID_FILLER})(?<![a-z0-9])(?!0\\d{9,10}(?!\\d))(?:(?:[a-z]{1,3}[ -]?)?\\d(?:[ -]?\\d){4,14}|(?=(?:[a-z]*\\d){4})[a-z0-9]{6,15})(?![a-z0-9])`, "giu"),
  },
  { kind: "ACCOUNT", regex: /(?<![\d.,])\d(?:[ -]?\d){12,18}(?!\d)/gu },
  { kind: "ID_NUMBER", regex: /(?<![\p{L}\p{N}])[a-z]{1,2}\d{6,9}(?![\p{L}\p{N}])/giu }, // Passport
  { kind: "ID_NUMBER", regex: /(?<!\d)[1-9]\d{10}(?!\d)/gu, accept: isTurkishId },
  { kind: "ID_NUMBER", regex: /(?<!\d)[12]\d{9}(?!\d)/gu, accept: passesLuhn }, // Saudi ID and iqama
  { kind: "ID_NUMBER", regex: /(?<!\d)[23]\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{5}(?!\d)/gu }, // Kuwaiti civil ID
  { kind: "PHONE", regex: new RegExp(`(?<![\\d.,])\\(?0${SEP}[1-9](?:${SEP}\\d){6,9}\\d(?!\\d)`, "gu") },
  // A country code typed without its plus, as WhatsApp shows it.
  { kind: "PHONE", regex: /(?<![\d.,])(?:90|44|49|33|31|32|20|1|21[236]|96\d|97\d)[ -]\(?[1-9](?:[ ()-]{0,2}\d){6,10}\d(?!\d)/gu },
  { kind: "PHONE", regex: /(?<![\d.,])\(?[2-9]\d{2}\)?[ -]\d{3}[ -]\d{2}[ -]?\d{2}(?!\d)/gu },
  { kind: "PHONE", regex: /(?<!\d)\d(?:[ .-]\d(?!\d)){6,}/gu }, // "0 5 3 2 ..."
  { kind: "PHONE", regex: /(?<!\d)[1-9]\d{9,11}(?!\d)/gu },
  { kind: "NUMBER", regex: /\d{7,}/gu },
];

/** Travel dates matter and would otherwise join up into phone numbers. */
const DATE = /(?<!\d|\d[./-])(?:\d{1,2}([./-])\d{1,2}\1(?:19|20)\d{2}|(?:19|20)\d{2}([./-])\d{1,2}\2\d{1,2})(?!\d|[./-]\d)/g;
/** Stands in for a date's digits while matching. A private-use character. */
const MASK = "\uE000";

interface FoundPii {
  kind: PiiKind;
  value: string;
}

function redact(input: string): { text: string; found: FoundPii[] } {
  let text = sanitizeText(input);
  // Matching runs on this same-length copy; replacements go into both.
  let folded = foldToAscii(text).replace(DATE, (date) => date.replace(/\d/g, MASK));
  const found: FoundPii[] = [];

  for (const { kind, regex, accept } of PATTERNS) {
    const matches = [...folded.matchAll(regex)].filter(([match]) => !accept || accept(match.replace(/\D/g, "")));
    found.push(...matches.map((match) => ({ kind, value: text.slice(match.index, match.index + match[0].length) })));
    // Last first, so that earlier indices stay valid.
    for (const match of matches.reverse()) {
      const end = match.index + match[0].length;
      text = `${text.slice(0, match.index)}[${kind}]${text.slice(end)}`;
      folded = `${folded.slice(0, match.index)}[${kind}]${folded.slice(end)}`;
    }
  }

  return { text, found };
}

export function scrubPii(input: string): ScrubResult {
  const { text, found } = redact(input);
  return { text, redactionCount: found.length, patternsHit: [...new Set(found.map(({ kind }) => kind))] };
}

/** The first phone number and email in a message, for filling in a lead form.
 * The model never sees these, so they are read here instead. Runs in the
 * browser: nothing is sent anywhere. */
export function findContactDetails(input: string): { phone: string | null; email: string | null } {
  const { found } = redact(input);
  const first = (kind: PiiKind) => found.find((item) => item.kind === kind)?.value ?? null;
  const phone = first("PHONE");
  return { phone: phone && foldToAscii(phone).trim(), email: first("EMAIL") };
}
