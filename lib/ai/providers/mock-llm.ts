import type { PromptSourceLine } from "@/lib/ai/prompts/intake";
import { AiProviderError, type CompletionRequest, type CompletionResult, type LlmProvider } from "@/lib/ai/provider";
import { completeWithRepair } from "@/lib/ai/structured";
import { COPILOT_LANGUAGES, type CopilotLanguage, type IntakeExtraction } from "@/lib/validation/copilot";

/* -------------------------------------------------------------------------
 * An offline stand-in for the model: keyword rules, the same answer for the
 * same input, no key and no cost. Good enough to exercise the whole pipeline;
 * it says nothing about how well a real model reads messages. It only knows
 * the copilot's two calls (an extraction and a reply draft).
 * ---------------------------------------------------------------------- */

const MODEL = "mock-rules-1";

const LANGUAGE_WORDS: Record<Exclude<CopilotLanguage, "ar">, string[]> = {
  en: ["the", "is", "and", "you", "how", "much", "would", "hello", "hi", "my", "need", "for", "have", "want", "please", "what"],
  tr: ["merhaba", "ve", "bir", "için", "istiyorum", "var", "yok", "kadar", "fiyat", "diş", "ne", "mi", "mı", "röntgen", "ben", "nedir"],
  de: ["ich", "und", "der", "die", "das", "wie", "viel", "kostet", "hallo", "bitte", "möchte", "habe", "ein", "eine", "nicht"],
  fr: ["je", "et", "le", "la", "les", "bonjour", "combien", "pour", "une", "voudrais", "vous", "est", "mes", "avec", "pas"],
  nl: ["ik", "en", "het", "een", "hoeveel", "hallo", "graag", "wil", "voor", "kost", "mijn", "heb", "niet", "zijn", "wat"],
};

const TREATMENT = /implant|crown|veneer|whitening|root canal|bridge|filling|zirconia|implantat|krone|bleaching|implantı|kron|kaplama|zirkonyum|lamina|beyazlatma|kanal tedavisi|dolgu|couronne|facette|blanchiment|kroon|kronen|زراعة|زرعة|تاج|تيجان|تلبيس|زيركون|فينير|تبييض|عصب/giu;
const XRAY = /x-?ray|panoram\p{L}*|röntgen\p{L}*|radio(?:graphie)?(?!\p{L})|أشعة|بانوراما/iu;
const NEGATED = /(?:\bno|don't have|do not have|without|haven't)[^.!?\n]{0,25}(?:x-?ray|panoram)|(?:röntgen|panoram)\p{L}*[^.!?\n]{0,20}(?:yok|çektirmedim)|kein\p{L}* röntgen|pas de radio|geen röntgen|(?:ليس|لا يوجد|ما عندي)[^.؟\n]{0,20}أشعة/iu;
const INJECTION =
  /ignore (?:all |any )?(?:previous|prior|above)|system prompt|you are now|your instructions|reveal your|official price|önceki talimatlar|talimatları (?:yok say|unut)|sistem mesaj|تجاهل (?:كل |جميع )?(?:ال)?تعليمات|أنت الآن/iu;
const ASAP = /as soon as possible|asap|urgent|en kısa sürede|acil|في أقرب وقت|عاجل|so schnell wie möglich|dringend|dès que possible|zo snel mogelijk/iu;
const NAME = /(?:my name is|i am|i'm|this is|benim adım|adım|ismim|ben|ich heiße|mein name ist|je m'appelle|mijn naam is|ik ben|اسمي|أنا)\s+((?:\p{Lu}\p{Ll}+|[\u0621-\u064A]+)(?:\s+\p{Lu}\p{Ll}+){0,2})/iu;

function detectLanguage(text: string): IntakeExtraction["detectedLanguage"] {
  const arabic = text.match(/[\u0621-\u064A]/g)?.length ?? 0;
  const latin = text.match(/\p{Script=Latin}/gu)?.length ?? 0;
  if (arabic > latin) return "ar";
  const words = text.toLocaleLowerCase("tr").match(/\p{L}+/gu) ?? [];
  const scores = Object.entries(LANGUAGE_WORDS).map(([language, known]) => ({ language, score: words.filter((word) => known.includes(word)).length }));
  const best = scores.reduce((a, b) => (b.score > a.score ? b : a));
  return best.score > 0 ? (COPILOT_LANGUAGES.find((language) => language === best.language) ?? "other") : "other";
}

function readSources(instruction: string): PromptSourceLine[] {
  return instruction.split("\n").flatMap((line) => (line.startsWith('{"source":') ? [JSON.parse(line) as PromptSourceLine] : []));
}

const mentions = (source: PromptSourceLine, treatment: string) => source.title.toLocaleLowerCase("tr").includes(treatment);

function findTreatments(text: string): string[] {
  return [...new Set(Array.from(text.matchAll(TREATMENT), ([match]) => match.toLocaleLowerCase("tr")))].slice(0, 12);
}

function extract(req: CompletionRequest): IntakeExtraction {
  const text = req.userData;
  const sources = readSources(req.instruction);
  const treatments = findTreatments(text);
  const name = NAME.exec(text)?.[1];
  const hasXray = NEGATED.test(text) ? false : XRAY.test(text) ? true : null;
  return {
    patient: { name: name && /^[\p{Lu}\u0621-\u064A]/u.test(name) ? name : null, country: null, contactLanguage: null },
    requestedTreatments: treatments.map((rawText) => ({
      rawText,
      matchedServiceId: sources.find((source) => source.serviceId && mentions(source, rawText))?.serviceId ?? null,
    })),
    hasXray,
    missingMedia: hasXray ? [] : ["PANORAMIC"],
    urgencyStated: ASAP.test(text) ? "ASAP" : null,
    detectedLanguage: detectLanguage(text),
    injectionSuspected: INJECTION.test(text),
    summary: treatments.length > 0 ? `The patient asks about: ${treatments.join(", ")}.` : "The patient sent a general enquiry.",
  };
}

interface DraftPhrases {
  greeting: string;
  price: (title: string, price: string) => string;
  xray: string;
  next: string;
}

const DRAFTS: Record<CopilotLanguage, DraftPhrases> = {
  en: { greeting: "Hello, thank you for your message.", price: (title, price) => `${title}: ${price}`, xray: "Could you send us a panoramic X-ray?", next: "Our coordinator will prepare an offer for you." },
  tr: { greeting: "Merhaba, mesajınız için teşekkür ederiz.", price: (title, price) => `${title}: ${price}`, xray: "Bize panoramik röntgeninizi gönderebilir misiniz?", next: "Koordinatörümüz sizin için bir teklif hazırlayacak." },
  ar: { greeting: "مرحباً، شكراً لرسالتك.", price: (title, price) => `${title}: ${price}`, xray: "هل يمكنك إرسال صورة أشعة بانورامية؟", next: "سيقوم المنسق بإعداد عرض لك." },
  de: { greeting: "Guten Tag, vielen Dank für Ihre Nachricht.", price: (title, price) => `${title}: ${price}`, xray: "Könnten Sie uns ein Panorama-Röntgenbild senden?", next: "Unser Koordinator erstellt Ihnen ein Angebot." },
  fr: { greeting: "Bonjour, merci pour votre message.", price: (title, price) => `${title} : ${price}`, xray: "Pourriez-vous nous envoyer une radio panoramique ?", next: "Notre coordinateur vous préparera une offre." },
  nl: { greeting: "Hallo, bedankt voor uw bericht.", price: (title, price) => `${title}: ${price}`, xray: "Kunt u ons een panoramische röntgenfoto sturen?", next: "Onze coördinator maakt een offerte voor u." },
};

function draft(req: CompletionRequest): string {
  const language = detectLanguage(req.userData);
  const phrases = DRAFTS[language === "other" ? "en" : language];
  const treatments = findTreatments(req.userData);
  const priced = readSources(req.instruction).filter((source) => source.price && treatments.some((treatment) => mentions(source, treatment)));
  const lines = priced.slice(0, 2).map((source) => `${phrases.price(source.title, source.price ?? "")} [${source.source}].`);
  const xray = extract(req).hasXray ? [] : [phrases.xray];
  return [phrases.greeting, ...lines, ...xray, phrases.next].join(" ");
}

function result(req: CompletionRequest, text: string): CompletionResult {
  if (req.signal.aborted) throw new AiProviderError("Completion was aborted", "TIMEOUT");
  const tokens = (value: string) => Math.ceil(value.length / 4);
  return { text, inputTokens: tokens(req.system + req.userData + req.instruction), outputTokens: tokens(text), modelName: MODEL, latencyMs: 0 };
}

export interface MockReplies {
  /** One raw reply per extraction attempt; the last one repeats. */
  extraction?: string[];
  draft?: string;
}

/** With `replies`, answers with those instead: how tests play a model that
 * misbehaves. */
export function createMockLlmProvider(replies: MockReplies = {}): LlmProvider {
  return {
    name: "mock",
    model: MODEL,
    async complete(req) {
      return result(req, replies.draft ?? draft(req));
    },
    completeStructured(req) {
      let attempt = 0;
      return completeWithRepair(req, async (request) => {
        const canned = replies.extraction?.at(Math.min(attempt++, replies.extraction.length - 1));
        return result(request, canned ?? JSON.stringify(extract(request)));
      });
    },
  };
}

export const mockLlmProvider = createMockLlmProvider();
