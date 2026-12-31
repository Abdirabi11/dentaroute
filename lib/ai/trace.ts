import { randomBytes } from "node:crypto";
import type { CopilotRunStatus } from "@prisma/client";
import type { AiProviderError } from "@/lib/ai/provider";
import type { PiiKind } from "@/lib/ai/scrub-pii";
import type { IntakeExtraction } from "@/lib/validation/copilot";

/* -------------------------------------------------------------------------
 * Langfuse tracing for the copilot, over plain `fetch`.
 *
 * Uses the OpenTelemetry endpoint: Langfuse switched off the older
 * /api/public/ingestion on its cloud on 2026-11-16.
 *
 * HARD RULE: no patient text, draft text or chunk content, ever. Langfuse is
 * a third party. Spans carry ids, counts, scores, timings and fixed
 * vocabularies only, enforced twice:
 *   - by type: no field below may be a plain `string` (`NoFreeText` stops the
 *     build), and the only way to make a `SafeToken` is `safeToken()`;
 *   - at run time: `safeToken` and the serialiser refuse anything that is not
 *     a short identifier.
 * ---------------------------------------------------------------------- */

declare const safe: unique symbol;
export type SafeToken = string & { readonly [safe]: true };

/** Ids, model names, versions. No spaces and no non-ASCII letters. */
const TOKEN = /^[A-Za-z0-9][A-Za-z0-9@._:/+-]{0,63}$/;
const REFUSED = "REFUSED_NOT_A_TOKEN" as SafeToken;

export function safeToken(value: string): SafeToken {
  return TOKEN.test(value) ? (value as SafeToken) : REFUSED;
}

interface TraceMetadata {
  clinicId: SafeToken;
  promptVersion: SafeToken;
  providerName: SafeToken;
  modelName: SafeToken;
  inputChars: number;
  redactionCount: number;
  isDemo: boolean;
}

interface TraceResult {
  runId: SafeToken;
  status: CopilotRunStatus;
  failureCode: SafeToken | null;
  locale: IntakeExtraction["detectedLanguage"] | null;
}

/** What each child span may carry. */
interface SpanData {
  scrub: { charCount: number; redactionCount: number; patternsHit: PiiKind[] };
  "embed.query": { charCount: number; dims: number };
  /** One SQL statement runs both legs and the fusion, so they are one span:
   * separate timings for each would be made up. */
  "retrieve.hybrid": { k: number; fusedIds: SafeToken[]; rrfScores: number[]; vectorScores: (number | null)[]; ftsScores: (number | null)[] };
  extract: { sourceCount: number; schemaValid: boolean; repairAttempts: number; detectedLanguage: IntakeExtraction["detectedLanguage"]; fieldsPopulated: number };
  draft: { sourceCount: number; citationCount: number };
  "validate.citations": { valid: boolean; citedIds: SafeToken[]; strippedPriceCount: number; bannedPhraseCount: number };
}
export type SpanName = keyof SpanData;

interface Generation {
  model: SafeToken;
  inputTokens?: number;
  outputTokens?: number;
}

/** `true` if a plain `string` could be assigned anywhere inside T. */
type HasFreeText<T> = string extends T ? true : T extends readonly (infer Item)[] ? HasFreeText<Item> : T extends SafeToken ? false : T extends object ? true extends { [K in keyof T]-?: HasFreeText<T[K]> }[keyof T] ? true : false : false;
type NoFreeText<T> = true extends HasFreeText<T> ? "a span field accepts free text" : true;
const _noFreeText: [NoFreeText<TraceMetadata>, NoFreeText<TraceResult>, NoFreeText<SpanData>, NoFreeText<Generation>] = [true, true, true, true];
void _noFreeText;

/* ---------------------------------------------------------- OTLP over JSON */

const OBSERVATION_TYPES: Record<SpanName, string> = {
  scrub: "span",
  "embed.query": "embedding",
  "retrieve.hybrid": "retriever",
  extract: "generation",
  draft: "generation",
  "validate.citations": "guardrail",
};

type Attribute = { key: string; value: { stringValue: string } };
const attribute = (key: string, value: string): Attribute => ({ key, value: { stringValue: value } });

/** The run-time half of the hard rule: every string is checked again here. */
const toJson = (data: object) => JSON.stringify(data, (_key, value: unknown) => (typeof value === "string" ? safeToken(value) : value));

interface OtlpSpan {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  kind: 1;
  startTimeUnixNano: string;
  endTimeUnixNano: string;
  attributes: Attribute[];
  status: { code: 0 | 2 };
}

/** Milliseconds since the epoch, monotonic within a run. */
export const traceNow = () => performance.timeOrigin + performance.now();
const toNanos = (ms: number) => String(BigInt(Math.round(ms * 1_000)) * BigInt(1_000));

interface LangfuseConfig {
  url: string;
  projectId: string;
  secretKey: string;
}

const DEFAULT_BASE_URL = "https://cloud.langfuse.com";
const EXPORT_TIMEOUT_MS = 5_000;

function readConfig(): LangfuseConfig | null {
  const projectId = process.env.LANGFUSE_PROJECT_ID;
  const secretKey = process.env.LANGFUSE_SECRET_KEY;
  if (!projectId || !secretKey) return null;
  return { url: `${(process.env.LANGFUSE_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, "")}/api/public/otel/v1/traces`, projectId, secretKey };
}

export interface CopilotTrace {
  /** Null when tracing is off. */
  readonly id: string | null;
  span<Name extends SpanName>(name: Name, startedAt: number, data: SpanData[Name], generation?: Generation): void;
  /** A step that ended in a provider error. */
  failedSpan(name: SpanName, startedAt: number, code: AiProviderError["code"]): void;
  end(result: TraceResult): void;
  /** Sends everything. Never throws: tracing must not break a run. */
  flush(): Promise<void>;
}

const DISABLED: CopilotTrace = { id: null, span() {}, failedSpan() {}, end() {}, async flush() {} };

export function startCopilotTrace(startedAt: number, metadata: TraceMetadata): CopilotTrace {
  const config = readConfig();
  if (!config) return DISABLED;

  const traceId = randomBytes(16).toString("hex");
  const rootId = randomBytes(8).toString("hex");
  const spans: OtlpSpan[] = [];

  const add = (name: string, start: number, attributes: Attribute[], failed: boolean, spanId = randomBytes(8).toString("hex")) => {
    spans.push({
      traceId,
      spanId,
      ...(spanId === rootId ? {} : { parentSpanId: rootId }),
      name,
      kind: 1,
      startTimeUnixNano: toNanos(start),
      endTimeUnixNano: toNanos(traceNow()),
      attributes: [attribute("langfuse.trace.name", "copilot.intake"), ...attributes],
      status: { code: failed ? 2 : 0 },
    });
  };

  return {
    id: traceId,
    span(name, start, data, generation) {
      const usage = generation && { input: generation.inputTokens ?? 0, output: generation.outputTokens ?? 0 };
      add(
        name,
        start,
        [
          attribute("langfuse.observation.type", OBSERVATION_TYPES[name]),
          attribute("langfuse.observation.output", toJson(data)),
          ...(generation ? [attribute("langfuse.observation.model.name", safeToken(generation.model)), attribute("langfuse.observation.usage_details", toJson(usage ?? {}))] : []),
        ],
        false,
      );
    },
    failedSpan(name, start, code) {
      add(name, start, [attribute("langfuse.observation.type", OBSERVATION_TYPES[name]), attribute("langfuse.observation.output", toJson({ errorCode: code }))], true);
    },
    end(result) {
      const entries = Object.entries({ ...metadata, locale: result.locale });
      add(
        "copilot.intake",
        startedAt,
        [
          attribute("langfuse.observation.type", "span"),
          attribute("langfuse.observation.output", toJson(result)),
          ...entries.map(([key, value]) => attribute(`langfuse.trace.metadata.${key}`, safeToken(String(value)))),
        ],
        result.status !== "COMPLETED",
        rootId,
      );
    },
    async flush() {
      try {
        const response = await fetch(config.url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${config.secretKey}`,
            "langfuse-project-id": config.projectId,
            "x-langfuse-ingestion-version": "4",
          },
          body: JSON.stringify({
            resourceSpans: [{ resource: { attributes: [attribute("service.name", "dentaroute")] }, scopeSpans: [{ scope: { name: "copilot" }, spans }] }],
          }),
          signal: AbortSignal.timeout(EXPORT_TIMEOUT_MS),
        });
        if (!response.ok) console.warn(`[copilot] Langfuse rejected a trace: HTTP ${response.status}`);
      } catch {
        console.warn("[copilot] Could not reach Langfuse; trace dropped.");
      }
    },
  };
}
