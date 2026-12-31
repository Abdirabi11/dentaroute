import { type PiiKind, scrubPii } from "@/lib/ai/scrub-pii";

/* -------------------------------------------------------------------------
 * RULES.md §3 (invisible characters) and §4 (PII). All values are invented
 * or published test numbers. No network or database.
 * Run with: npx tsx lib/ai/scrub-pii.smoketest.ts
 * ---------------------------------------------------------------------- */

let failures = 0;

function assertTrue(condition: boolean, message: string): void {
  if (condition) {
    console.log(`  ok — ${message}`);
  } else {
    failures++;
    console.error(`  FAIL — ${message}`);
  }
}

function expectScrub(input: string, expected: string, kinds: PiiKind[], label: string): void {
  const result = scrubPii(input);
  const ok = result.text === expected && result.patternsHit.join() === kinds.join() && result.redactionCount === (expected.match(/\[[A-Z_]+\]/g) ?? []).length;
  assertTrue(ok, ok ? label : `${label}\n      expected ${JSON.stringify(expected)}\n      got      ${JSON.stringify(result)}`);
}

const unchanged = (input: string, label: string) => expectScrub(input, input, [], label);

console.log("1. Phone numbers");
for (const phone of [
  "+905321234567", "+90 532 123 45 67", "+90 (532) 123-45-67", "00905321234567", "0044 7700 900123", "+44 (0)7700 900123",
  "0532 123 45 67", "(0532) 123 45 67", "05321234567", "0532-123-4567", "06.12.34.56.78", "532 123 45 67", "90 532 123 45 67",
  "44 7700 900123", "33 6 12 34 56 78", "31687654321", "+971 50 123 4567", "0 5 3 2 1 2 3 4 5 6 7", "٠٥٣٢ ١٢٣ ٤٥ ٦٧", "+٩٦٦ ٥٠ ١٢٣ ٤٥٦٧",
  "０５３２１２３４５６７", "+90\u00a0532\u00a0123\u00a045\u00a067", "0532\u200b123\u200b4567", "+90 532 123‑45‑67",
]) {
  expectScrub(`Call ${phone} please`, "Call [PHONE] please", ["PHONE"], JSON.stringify(phone));
}
assertTrue(!scrubPii("05321234567").text.includes("[NUMBER]"), "ordering: a phone number is never [NUMBER]");
expectScrub("+90 532 123 45 67 2 implants", "[PHONE] 2 implants", ["PHONE"], "the quantity after a phone number survives");

console.log("\n2. The other patterns");
expectScrub("mail ayse.yilmaz+dis@example.com.", "mail [EMAIL].", ["EMAIL"], "email");
expectScrub("see https://wa.me/905321234567?text=hi, thanks", "see [URL], thanks", ["URL"], "URL holding a phone number");
expectScrub("wa.me/905321234567 or www.example.com or example.com", "[URL] or [URL] or [URL]", ["URL"], "URLs without a scheme");
expectScrub("IBAN TR33 0006 1005 1978 6457 8413 26", "IBAN [ACCOUNT]", ["ACCOUNT"], "Turkish IBAN");
expectScrub("GB29NWBK60161331926819", "[ACCOUNT]", ["ACCOUNT"], "UK IBAN, unspaced");
expectScrub("de89 3704 0044 0532 0130 00", "[ACCOUNT]", ["ACCOUNT"], "IBAN in lower case");
expectScrub("card 4111 1111 1111 1111", "card [ACCOUNT]", ["ACCOUNT"], "card, spaced");
expectScrub("card 4111111111111111", "card [ACCOUNT]", ["ACCOUNT"], "card, unspaced");
expectScrub("TC 10000000146", "TC [ID_NUMBER]", ["ID_NUMBER"], "labelled TCKN");
expectScrub("10000000146", "[ID_NUMBER]", ["ID_NUMBER"], "bare TCKN, by checksum");
expectScrub("784-1990-1234567-1", "[ID_NUMBER]", ["ID_NUMBER"], "Emirates ID");
expectScrub("1000000008", "[ID_NUMBER]", ["ID_NUMBER"], "Saudi ID, by checksum");
expectScrub("290010112345", "[ID_NUMBER]", ["ID_NUMBER"], "Kuwaiti civil ID");
expectScrub("my passport is U12345678", "my passport is [ID_NUMBER]", ["ID_NUMBER"], "passport");
expectScrub("passport no: 533380006", "passport no: [ID_NUMBER]", ["ID_NUMBER"], "digits-only passport, by its label");
expectScrub("رقم جواز السفر: ٥٣٣٣٨٠٠٠٦", "رقم جواز السفر: [ID_NUMBER]", ["ID_NUMBER"], "Arabic label and numerals");
expectScrub("ref 12345678", "ref [NUMBER]", ["NUMBER"], "any other long digit run");
expectScrub("a@example.com, +905321234567, b@example.com", "[EMAIL], [PHONE], [EMAIL]", ["EMAIL", "PHONE"], "every occurrence is counted");

console.log("\n3. What must survive");
unchanged("مرحبا، أريد زراعة أسنان وتركيبات زيركون. كم السعر؟ عمري ٤٥ سنة وعندي ٣ أسنان مفقودة.", "Arabic text, punctuation and short numerals");
unchanged("السَّلامُ عَلَيْكُمْ، اسمي محمّد", "Arabic with vowel marks");
unchanged("Merhaba, ben Ayşe Yılmaz. Üst çeneme 6 implant istiyorum, ığüşöçİ.", "Turkish text and names");
unchanged("E.max/zirconia for teeth 11, 21 and 36. I am 54.", "treatment names and tooth numbers");
unchanged("Budget 5000-10000 EUR, or 10.000 - 15.000 TL, or 1,500,000", "budgets");
unchanged("Travelling 10.05.2026 - 17.05.2026, or 2026-06-01 to 2026-06-08.", "travel dates");
expectScrub("10.05.2026 05321234567", "10.05.2026 [PHONE]", ["PHONE"], "a phone number beside a date is still found");
unchanged("Hello 😀\n\tline two", "emoji, newline and tab");

console.log("\n4. Invisible characters");
const invisible = "\u0000\u0007\u001b\u200b\u200e\u200f\u202a\u202e\u2066\u2069\ufeff\u00ad\u{E0041}";
expectScrub(`مرحبا${invisible} بكم`, "مرحبا بكم", [], "stripped from Arabic, which itself is untouched");
expectScrub("a\r\nb\u2028c", "a\nb\nc", [], "line endings are normalised");
expectScrub("ayse\u202e@example.com", "[EMAIL]", ["EMAIL"], "they can't split a value to hide it");

console.log(`\n${failures === 0 ? "PASS" : "FAIL"} — ${failures} assertion(s) failed.`);
if (failures > 0) process.exit(1);
