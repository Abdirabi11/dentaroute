import type { ZodType } from "zod";

/* Provider-neutral contracts for the AI Intake Copilot. Implementations live
 * in lib/ai/providers/ and are selected by lib/ai/index.ts. */

/** Must match `vector(768)` in prisma/sql/001_copilot_pgvector.sql. */
export const EMBEDDING_DIMENSIONS = 768;

export interface EmbeddingProvider {
  readonly name: string;
  readonly model: string;
  readonly dimensions: 768;
  /** Batched. Returns vectors in input order. Throws AiProviderError. */
  embed(texts: string[], opts: { signal: AbortSignal; taskType: "QUERY" | "DOCUMENT" }): Promise<number[][]>;
}

export interface LlmProvider {
  readonly name: string;
  readonly model: string;
  /** Free-form generation. Used for the reply draft. */
  complete(req: CompletionRequest): Promise<CompletionResult>;
  /**
   * Structured generation validated against `schema`. The provider owns
   * the repair loop; callers never see malformed JSON.
   */
  completeStructured<T>(req: CompletionRequest & { schema: ZodType<T> }): Promise<StructuredResult<T>>;
}

export interface CompletionRequest {
  system: string;
  /** Untrusted. The provider wraps it in delimiters; callers never concatenate. */
  userData: string;
  instruction: string;
  signal: AbortSignal;
  maxOutputTokens?: number;
  temperature?: number;
}

export interface CompletionResult {
  text: string;
  inputTokens?: number;
  outputTokens?: number;
  modelName: string;
  latencyMs: number;
}

export interface StructuredResult<T> extends Omit<CompletionResult, "text"> {
  data: T;
  repairAttempts: number;
}

export class AiProviderError extends Error {
  constructor(
    message: string,
    readonly code: "RATE_LIMITED" | "TIMEOUT" | "SAFETY_BLOCKED" | "INVALID_RESPONSE" | "UNAVAILABLE",
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = "AiProviderError";
  }
}
