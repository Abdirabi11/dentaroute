import type { FixtureClinic } from "./seed";

/** The "own" clinic in isolation tests. "Aurora" appears in every row
 * it owns and in none of clinic B's. */
export const clinicA: FixtureClinic = {
  id: "fixture-clinic-a",
  name: "Aurora Dental Studio",
  services: [
    { nameEn: "Aurora Platinum Zirconia", nameTr: "Aurora Platin Zirkonyum", priceMinor: 450_000, visualType: "crown" },
    { nameEn: "Aurora Daylight Whitening", nameTr: "Aurora Diş Beyazlatma", priceMinor: 22_000, visualType: "none" },
    { nameEn: "Aurora Zirconia Crown", nameTr: "Aurora Zirkonyum Kron", priceMinor: 24_000, visualType: "crown" },
    { nameEn: "Aurora Titanium Implant", nameTr: "Aurora Titanyum İmplantı", priceMinor: 65_000, visualType: "implant" },
  ],
  faqs: [
    { question: "Is Aurora Platinum Zirconia covered by a warranty?", answer: "Yes. Aurora Platinum Zirconia crowns carry a five-year warranty." },
    { question: "Does Aurora arrange airport transfers?", answer: "Yes, Aurora collects patients from the airport." },
    // All small talk: must never outrank a treatment the patient names.
    { question: "Hello, how much notice do you need please?", answer: "Merhaba! Aurora would like to know as early as you can tell us, thanks." },
    { question: "هل زراعة الأسنان متوفرة في Aurora؟", answer: "نعم" },
  ],
};
