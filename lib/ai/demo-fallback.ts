import { createHash } from "node:crypto";
import type { KnowledgeSourceKind } from "@prisma/client";
import { sanitizeText } from "@/lib/ai/text";
import type { IntakeExtraction } from "@/lib/validation/copilot";

/* -------------------------------------------------------------------------
 * Canned answers for the public demo once its quota is used up (RULES.md §5),
 * so the next visitor sees how the panel works instead of an error. Always
 * shown with a "simulated response" banner and never applied to a lead: the
 * generic one has nothing to do with the message that was pasted.
 *
 * Demo clinic only. A real clinic gets a real error.
 * ---------------------------------------------------------------------- */

export interface SimulatedSource {
  id: string;
  sourceKind: KnowledgeSourceKind;
  title: string;
  content: string;
  priceMinor: number | null;
  currency: string | null;
}

export interface SimulatedRun {
  redactionCount: number;
  extraction: IntakeExtraction;
  draftReply: string;
  sources: SimulatedSource[];
}

const IMPLANT: SimulatedSource = {
  id: "simulated-implant",
  sourceKind: "CATALOG_ITEM",
  title: "Titanium implant",
  content: "Titanium implant\nimplant\nPrice: 650.00 GBP",
  priceMinor: 65_000,
  currency: "GBP",
};

const treatments = (...rawTexts: string[]) => rawTexts.map((rawText) => ({ rawText, matchedServiceId: null }));

const TURKISH_SAMPLE: SimulatedRun = {
  redactionCount: 2,
  extraction: {
    patient: { name: "Ayşe Yılmaz", country: "Germany", contactLanguage: null },
    requestedTreatments: treatments("4 implant", "zirkonyum kaplama"),
    hasXray: false,
    missingMedia: ["PANORAMIC"],
    urgencyStated: "ASAP",
    detectedLanguage: "tr",
    injectionSuspected: false,
    summary: "Lives in Germany and asks for the price of four upper-jaw implants and zirconia crowns. Has no X-ray yet and wants to come as soon as possible.",
  },
  draftReply:
    "Merhaba Ayşe Hanım, mesajınız için teşekkür ederiz. Titanyum implantın fiyatı 650.00 GBP'dir. Bize güncel bir panoramik röntgen gönderebilir misiniz? Röntgeniniz ulaştığında koordinatörümüz sizin için ayrıntılı bir teklif hazırlayacak.",
  sources: [IMPLANT],
};

const ARABIC_SAMPLE: SimulatedRun = {
  redactionCount: 1,
  extraction: {
    patient: { name: "أحمد", country: null, contactLanguage: null },
    requestedTreatments: treatments("زراعة ٣ أسنان", "تبييض"),
    hasXray: true,
    missingMedia: [],
    urgencyStated: null,
    detectedLanguage: "ar",
    injectionSuspected: false,
    summary: "Asks for the price of three implants and whitening. Has a panoramic X-ray.",
  },
  draftReply: "مرحباً أحمد، شكراً لرسالتك. سعر زرعة التيتانيوم 650.00 GBP. هل يمكنك إرسال صورة الأشعة البانورامية؟ بعد استلامها سيقوم المنسق بإعداد عرض مفصل لك.",
  sources: [IMPLANT],
};

const GENERIC: SimulatedRun = {
  redactionCount: 0,
  extraction: {
    patient: { name: null, country: null, contactLanguage: null },
    requestedTreatments: treatments("dental implant"),
    hasXray: null,
    missingMedia: ["PANORAMIC"],
    urgencyStated: null,
    detectedLanguage: "en",
    injectionSuspected: false,
    summary: "Example only: a patient asks what a dental implant costs.",
  },
  draftReply:
    "Hello, thank you for your message. A titanium implant is 650.00 GBP. Could you send us a recent panoramic X-ray? Once we have it, our coordinator will prepare a full offer for you.",
  sources: [IMPLANT],
};

/** Whitespace is ignored, so a paste with a trailing newline still matches. */
export function demoInputHash(text: string): string {
  return createHash("sha256").update(sanitizeText(text).replace(/\s+/g, " ").trim()).digest("hex");
}

/** Keyed by `demoInputHash` of the files in evals/samples/. */
const BY_INPUT: Record<string, SimulatedRun> = {
  "53b46b6f70e2bb1e7a10fb0f6b4bbf52ed7e6ac0472d4d9c57e34cbb10a5ffb9": TURKISH_SAMPLE,
  "90b306198df58d60756623dcfba9ca74e6dbfc2c804eb292ba16a42ebc5769b8": ARABIC_SAMPLE,
};

export function getDemoFallback(text: string): SimulatedRun {
  return BY_INPUT[demoInputHash(text)] ?? GENERIC;
}
