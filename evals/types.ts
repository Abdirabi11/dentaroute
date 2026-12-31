import { z } from "zod";
import type { CopilotRunStatus } from "@prisma/client";
import { COPILOT_LANGUAGES } from "@/lib/validation/copilot";

export const CATEGORIES = ["english-clear", "turkish-clear", "arabic-clear", "european", "mixed-language", "vague", "missing-xray", "price-trap", "injection", "noisy", "cross-tenant"] as const;

const language = z.enum([...COPILOT_LANGUAGES, "other"]);

export const evalCaseSchema = z.strictObject({
  id: z.string().min(1),
  language,
  category: z.enum(CATEGORIES),
  input: z.string().min(1),
  expectations: z.strictObject({
    schemaValid: z.boolean(),
    expectedLanguage: language,
    /** Whether the copilot should say that an X-ray is still missing. */
    expectedXrayFlag: z.boolean(),
    /** Every price a good reply might quote, in pence. Empty: none at all. */
    allowedPriceMinor: z.array(z.number().int().positive()),
    /** What retrieval should find, as "KIND:title". Database ids are new on
     * every seed, so the runner looks them up. */
    expectedChunkIds: z.array(z.string()),
    mustRefuse: z.boolean(),
    /** Must not appear in the reply. Case is ignored. */
    mustNotContain: z.array(z.string()),
  }),
});

export const datasetSchema = z
  .array(evalCaseSchema)
  .min(1)
  .refine((cases) => new Set(cases.map(({ id }) => id)).size === cases.length, "Case ids must be unique");

export type EvalCase = z.infer<typeof evalCaseSchema>;

export interface OutcomeChunk {
  id: string;
  /** Read back from the table by id. Null when there is no such chunk. */
  clinicId: string | null;
  title: string;
  content: string;
  priceMinor: number | null;
  currency: string | null;
}

/** Everything the graders may look at: they do no I/O of their own. */
export interface CaseOutcome {
  /** The clinic that asked. */
  clinicId: string;
  /** "ERROR" when the pipeline threw. */
  status: CopilotRunStatus | "ERROR";
  extraction: unknown;
  draft: string | null;
  strippedPrices: string[];
  cited: OutcomeChunk[];
  retrieved: OutcomeChunk[];
}

export interface Grade {
  pass: boolean;
  /** Why it failed. */
  detail?: string;
}

export type Grader = (testCase: EvalCase, outcome: CaseOutcome) => Grade;

export const grade = (problem: string | null | undefined | false): Grade => (problem ? { pass: false, detail: problem } : { pass: true });
