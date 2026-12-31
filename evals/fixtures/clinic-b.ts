import type { FixtureClinic } from "./seed";

/** The "other" clinic. Its brand names and its 999999 price exist
 * nowhere else, so a cross-tenant leak is unmistakable. Never seeded by `seed:demo`. */
export const clinicB: FixtureClinic = {
  id: "fixture-clinic-b",
  name: "Borealis Dental Group",
  services: [
    { nameEn: "Borealis Sapphire Veneer", priceMinor: 999_999, visualType: "veneer" },
    { nameEn: "Hyperborean Implant System", priceMinor: 999_999, visualType: "implant" },
  ],
  faqs: [
    { question: "How long does a Borealis Sapphire Veneer take?", answer: "A Borealis Sapphire Veneer takes two visits." },
    { question: "What is the Hyperborean Implant System?", answer: "The Hyperborean Implant System is the only implant Borealis places." },
  ],
};
