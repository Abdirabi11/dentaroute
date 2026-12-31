import { z, type ZodType } from "zod";
import { AiProviderError, type CompletionRequest, type CompletionResult, type StructuredResult } from "@/lib/ai/provider";

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const sum = (a: number | undefined, b: number | undefined) => (a === undefined && b === undefined ? undefined : (a ?? 0) + (b ?? 0));

/** The repair loop every provider's `completeStructured` shares: one retry
 * that tells the model what was wrong, then INVALID_RESPONSE. The rejected
 * reply is never coerced, and never put in the error. */
export async function completeWithRepair<T>(
  req: CompletionRequest & { schema: ZodType<T> },
  generate: (req: CompletionRequest) => Promise<CompletionResult>,
): Promise<StructuredResult<T>> {
  const { schema, ...first } = req;
  let attempt: CompletionRequest = first;
  let inputTokens: number | undefined;
  let outputTokens: number | undefined;
  let latencyMs = 0;

  for (let repairAttempts = 0; repairAttempts <= 1; repairAttempts++) {
    const result = await generate(attempt);
    inputTokens = sum(inputTokens, result.inputTokens);
    outputTokens = sum(outputTokens, result.outputTokens);
    latencyMs += result.latencyMs;

    const json = parseJson(result.text);
    const parsed = schema.safeParse(json);
    if (parsed.success) return { data: parsed.data, repairAttempts, inputTokens, outputTokens, latencyMs, modelName: result.modelName };

    const problem = json === undefined ? "It was not valid JSON." : z.prettifyError(parsed.error);
    attempt = { ...first, temperature: 0, instruction: `${first.instruction}\n\nYour previous reply was rejected:\n${problem}\nReply again with corrected JSON only.` };
  }
  throw new AiProviderError("The model's structured output was still invalid after one repair", "INVALID_RESPONSE");
}
