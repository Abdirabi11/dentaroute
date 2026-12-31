import { resolveCitations, validateGrounding } from "@/lib/ai/grounding";

/* -------------------------------------------------------------------------
 * RULES.md §2 — no price reaches a coordinator unless a cited chunk has it,
 * and clinical or promising language is flagged. Pure functions.
 * Run with: npx tsx lib/ai/grounding.smoketest.ts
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

const implant = { priceMinor: 65_000, currency: "GBP" };
const bridge = { priceMinor: 120_000, currency: "EUR" };
const cheap = { priceMinor: 9_000, currency: "GBP" };
const lira = { priceMinor: 1_250_050, currency: "TRY" };
const cited = [implant, bridge, cheap, lira, { priceMinor: null, currency: null }];

function kept(sentence: string, chunks = cited): void {
  const result = validateGrounding(`Hello. ${sentence} Thank you.`, chunks);
  const ok = result.strippedPrices.length === 0 && result.draft === `Hello. ${sentence} Thank you.`;
  assertTrue(ok, `kept: ${sentence}${ok ? "" : ` — got ${JSON.stringify(result)}`}`);
}

function stripped(sentence: string, chunks = cited): void {
  const result = validateGrounding(`Hello. ${sentence} Thank you.`, chunks);
  const ok = result.strippedPrices.length > 0 && result.draft === "Hello. Thank you.";
  assertTrue(ok, `stripped: ${sentence}${ok ? "" : ` — got ${JSON.stringify(result)}`}`);
}

console.log("1. Cited prices, in every way of writing them");
for (const text of [
  "An implant is £650.", "An implant is 650 GBP.", "An implant is GBP 650.00.", "An implant is **£650**.", "An implant is 650 pounds.", "An implant costs 650.",
  "A bridge is €1,200.", "A bridge is 1.200,00 €.", "A bridge is 1 200 EUR.", "A bridge is 1200 euros.", "Eine Brücke kostet 1.200 Euro.",
  "İmplant fiyatı 650 GBP'dir.", "Köprü 1.200 euro'dur.", "Kaplama 12.500,50 TL.", "Kaplama 12.500,50 liradır.",
  "سعر الزرعة ٦٥٠ جنيه إسترليني.", "السعر ١٬٢٠٠ يورو.", "السعر ١٢٠٠ يورو.", "السعر ۱۲۰۰ یورو.", "سعر الزرعة ٦٥٠٫٠٠ GBP.",
  "Two implants at £650 each.", "Implants are £650 and bridges are €1,200.",
]) kept(text);

console.log("\n2. Prices no cited chunk has");
for (const text of [
  "An implant is £600.", "An implant is 599.99 GBP.", "An implant costs 600.", "Two implants are £1,300.", "An implant is €650.", "An implant is $650.", "A bridge is 1.20 EUR.",
  "It is £600-£650.", "It is 60-90 GBP.", "It is between 60 and 90 GBP.", "It is 1.2k GBP.", "It is 2 thousand euros.", "It is twelve hundred pounds.", "It is beş yüz euro.",
  "The price is 95.", "The price is 2000.", "It is about 1300 for both.", "It is 1 650 GBP.", "It is £6\u200b00.", "It is approx. £600 today.",
  "Fiyatı 700 TL'dir.", "السعر ٧٠٠ جنيه.", "السعر ١٣٠٠.", "السعر ٥ آلاف يورو.", "Das kostet 1.300,00 €.", "It is A$650.",
]) stripped(text);
stripped("An implant is £650.", [bridge]);
stripped("An implant is £650.", []);
const counted = validateGrounding("A is £1. B is £2 or £3.\n\nC is £650.", cited);
assertTrue(counted.strippedPrices.join() === "£1,£2,£3" && counted.draft === "C is £650.", "each stripped price is reported as written");
assertTrue(validateGrounding("Prices:\n1. Implant £650\n2. Crown £999\n3. X-ray first", cited).draft === "Prices:\n1. Implant £650\n\n3. X-ray first", "in a list, only the offending line goes");

console.log("\n3. Numbers that are not prices");
for (const text of [
  "You asked about 6 implants on teeth 11, 12 and 36.", "We can see you on 12.05.2026.", "We can see you in May 2026.", "The visit takes 120 minutes.", "The airport is 100 km away.",
  "We are open 09:00-18:00.", "The coordinator replies within 24 hours.", "We accept euros and pounds.", "We use CAD/CAM for 3 CAD/CAM crowns.",
]) kept(text);

console.log("\n4. Banned phrases");
const flags = (draft: string, locale: string) => validateGrounding(draft, cited).bannedPhraseHits.some((hit) => hit.locale === locale);
assertTrue(flags("From your message, you have an infection.", "en"), "en: diagnosis");
assertTrue(flags("Mesajınıza göre enfeksiyonunuz var.", "tr"), "tr: diagnosis");
assertTrue(flags("حسب رسالتك، لديك التهاب في اللثة.", "ar"), "ar: diagnosis");
assertTrue(flags("Results are GUARANTEED? We   Guarantee them.", "en"), "en: promised outcome, any case and spacing");
assertTrue(flags("TEDAVİ TAMAMEN AĞRISIZ.", "tr") && flags("Tedavi agrisiz.", "tr"), "tr: capitals, and typed without accents");
assertTrue(flags("وَنَحْنُ نَضْمَنُ النتيجة", "ar"), "ar: with vowel marks and a joined prefix");
assertTrue(flags("Take 500 mg twice a day.", "en"), "a dose");
assertTrue(flags("Wir garantieren das.", "de") && flags("C'est sans douleur.", "fr") && flags("Het is pijnloos.", "nl"), "de, fr and nl");
for (const text of [
  "Our dentist will review your X-ray. Could you send a panoramic image?", "Crowns carry a five-year warranty.", "Diş hekimimiz röntgeninizi inceleyecek.", "هل يمكنك إرسال صورة أشعة بانورامية؟",
]) assertTrue(validateGrounding(text, cited).bannedPhraseHits.length === 0, `not flagged: ${text}`);

console.log("\n5. Citation markers");
const sources = ["a", "b", "c"];
const resolved = resolveCitations("One [S1]. Two [S3, S9]. Three [s1].", sources);
assertTrue(resolved.draft === "One. Two. Three." && resolved.cited.join() === "a,c", "resolved by position and removed; unknown ones ignored");
assertTrue(resolveCitations("Nothing here.", sources).cited.length === 0, "no markers, nothing cited");

console.log(`\n${failures === 0 ? "PASS" : "FAIL"} — ${failures} assertion(s) failed.`);
if (failures > 0) process.exit(1);
