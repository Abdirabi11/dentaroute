import { createHash } from "node:crypto";
import { AiProviderError, EMBEDDING_DIMENSIONS, type EmbeddingProvider } from "@/lib/ai/provider";
import { l2Normalize } from "@/lib/ai/vector";

/** Expands sha256(text) into 768 values in [-1, 1): block `i` is
 * sha256(seed + i), read as eight unsigned 32-bit integers. */
function vectorFor(text: string): number[] {
  const seed = createHash("sha256").update(text).digest();
  const values: number[] = [];
  for (let block = 0; values.length < EMBEDDING_DIMENSIONS; block++) {
    const digest = createHash("sha256").update(seed).update(String(block)).digest();
    for (let offset = 0; offset < digest.length; offset += 4) {
      values.push(digest.readUInt32BE(offset) / 2 ** 31 - 1);
    }
  }
  const unit = l2Normalize(values);
  if (!unit) throw new AiProviderError("Mock embedding has no direction", "INVALID_RESPONSE");
  return unit;
}

/** Offline and deterministic: the same text always gets the same vector. The
 * vectors carry no meaning, so similarity between different texts is noise. */
export const mockEmbeddingProvider: EmbeddingProvider = {
  name: "mock",
  model: "mock-sha256-768",
  dimensions: EMBEDDING_DIMENSIONS,
  async embed(texts, { signal }) {
    if (signal.aborted) throw new AiProviderError("Embedding was aborted", "TIMEOUT");
    return texts.map(vectorFor);
  },
};
