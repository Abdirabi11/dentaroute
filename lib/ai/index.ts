import { isDemoClinic } from "@/lib/demo";
import type { EmbeddingProvider } from "@/lib/ai/provider";
import { createGeminiEmbeddingProvider } from "@/lib/ai/providers/gemini";
import { mockEmbeddingProvider } from "@/lib/ai/providers/mock";

/**
 * Google may use content submitted on Gemini's free tier to improve its
 * products, which is incompatible with real patient data (RULES.md
 * §4). Nothing in the API says whether a key is free or paid, so every key is
 * treated as free until the operator says otherwise.
 */
function assertGeminiAllowed(clinicId: string): void {
  if (isDemoClinic(clinicId) || process.env.AI_ALLOW_NONDEMO_FREE_TIER === "true") return;
  throw new Error(
    "Gemini is refused for this clinic: Google may use content sent on the free tier to improve its products, " +
      "so only the synthetic demo clinic may use it by default. Use a paid key and set AI_ALLOW_NONDEMO_FREE_TIER=true to allow it.",
  );
}

/** Takes the clinic because the choice of provider is a data-protection
 * decision about that clinic's content, not only configuration. */
export function getEmbeddingProvider(clinicId: string): EmbeddingProvider {
  const apiKey = process.env.GEMINI_API_KEY;
  const selected = process.env.AI_PROVIDER || (apiKey ? "gemini" : "mock");

  if (selected !== "gemini" && selected !== "mock") {
    throw new Error(`Unknown AI_PROVIDER "${selected}". Use "gemini" or "mock".`);
  }
  if (selected === "mock") return mockEmbeddingProvider;
  if (!apiKey) {
    console.warn("[ai] AI_PROVIDER is gemini but GEMINI_API_KEY is not set; using the mock provider.");
    return mockEmbeddingProvider;
  }
  assertGeminiAllowed(clinicId);
  return createGeminiEmbeddingProvider(apiKey);
}
