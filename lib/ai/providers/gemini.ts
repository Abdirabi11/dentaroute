import { z } from "zod";
import { AiProviderError, EMBEDDING_DIMENSIONS, type EmbeddingProvider } from "@/lib/ai/provider";
import { l2Normalize } from "@/lib/ai/vector";

/**
 * Gemini over REST. `gemini-embedding-001` rather than `gemini-embedding-2`:
 * the newer model rejects `taskType` in favour of prompt prefixes, and the
 * two models' vectors are incompatible. Changing this constant re-embeds
 * every chunk on the next reindex (see `embedPending`).
 */
const EMBEDDING_MODEL = "gemini-embedding-001";
const API_BASE = "https://generativelanguage.googleapis.com/v1beta";
const MAX_BATCH = 100;

const TASK_TYPES = { QUERY: "RETRIEVAL_QUERY", DOCUMENT: "RETRIEVAL_DOCUMENT" } as const;

const embedResponseSchema = z.object({
  embeddings: z.array(z.object({ values: z.array(z.number()).length(EMBEDDING_DIMENSIONS) })),
});

const errorResponseSchema = z.object({
  error: z.object({
    status: z.string().optional(),
    details: z.array(z.record(z.string(), z.unknown())).optional(),
  }),
});

const RETRY_INFO_TYPE = "type.googleapis.com/google.rpc.RetryInfo";

/** `retryDelay` is a protobuf Duration in JSON form: "37s", "1.5s". */
function parseRetryDelayMs(details: Record<string, unknown>[] | undefined): number | undefined {
  const delay = details?.find((detail) => detail["@type"] === RETRY_INFO_TYPE)?.retryDelay;
  const match = typeof delay === "string" ? /^(\d+(?:\.\d+)?)s$/.exec(delay) : null;
  return match ? Math.ceil(Number(match[1]) * 1000) : undefined;
}

/** Only Google's status code goes in the message, never its prose or our
 * request, so nothing submitted can reach logs through an error. */
async function toProviderError(response: Response): Promise<AiProviderError> {
  const parsed = errorResponseSchema.safeParse(await response.json().catch(() => null));
  const error = parsed.success ? parsed.data.error : undefined;
  const label = `Gemini returned HTTP ${response.status}${error?.status ? ` (${error.status})` : ""}`;

  if (response.status === 429) return new AiProviderError(label, "RATE_LIMITED", parseRetryDelayMs(error?.details));
  if (response.status === 408 || response.status === 504) return new AiProviderError(label, "TIMEOUT");
  return new AiProviderError(label, "UNAVAILABLE");
}

async function embedBatch(apiKey: string, texts: string[], taskType: "QUERY" | "DOCUMENT", signal: AbortSignal): Promise<number[][]> {
  const model = `models/${EMBEDDING_MODEL}`;
  let body: unknown;
  try {
    const response = await fetch(`${API_BASE}/${model}:batchEmbedContents`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        requests: texts.map((text) => ({
          model,
          content: { parts: [{ text }] },
          taskType: TASK_TYPES[taskType],
          outputDimensionality: EMBEDDING_DIMENSIONS,
        })),
      }),
      signal,
    });
    if (!response.ok) throw await toProviderError(response);
    body = await response.json();
  } catch (err) {
    // The signal can fire during the request or while reading either body.
    if (signal.aborted) throw new AiProviderError("Gemini request timed out or was aborted", "TIMEOUT");
    if (err instanceof AiProviderError) throw err;
    if (err instanceof SyntaxError) throw new AiProviderError("Gemini returned a body that is not JSON", "INVALID_RESPONSE");
    throw new AiProviderError("Could not reach Gemini", "UNAVAILABLE");
  }

  const parsed = embedResponseSchema.safeParse(body);
  if (!parsed.success || parsed.data.embeddings.length !== texts.length) {
    throw new AiProviderError(`Gemini did not return ${texts.length} vectors of ${EMBEDDING_DIMENSIONS} dimensions`, "INVALID_RESPONSE");
  }
  return parsed.data.embeddings.map(({ values }) => {
    // This model only returns unit vectors at its native 3072 dimensions;
    // truncating to 768 leaves them shorter than 1.
    const unit = l2Normalize(values);
    if (!unit) throw new AiProviderError("Gemini returned a zero vector", "INVALID_RESPONSE");
    return unit;
  });
}

export function createGeminiEmbeddingProvider(apiKey: string): EmbeddingProvider {
  return {
    name: "gemini",
    model: EMBEDDING_MODEL,
    dimensions: EMBEDDING_DIMENSIONS,
    async embed(texts, { signal, taskType }) {
      const vectors: number[][] = [];
      // One batch at a time, to stay gentle on the per-minute quota.
      for (let start = 0; start < texts.length; start += MAX_BATCH) {
        vectors.push(...(await embedBatch(apiKey, texts.slice(start, start + MAX_BATCH), taskType, signal)));
      }
      return vectors;
    },
  };
}
