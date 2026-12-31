import { readFileSync } from "node:fs";
import { getDemoFallback } from "@/lib/ai/demo-fallback";
import { safeToken, startCopilotTrace, traceNow } from "@/lib/ai/trace";

/* -------------------------------------------------------------------------
 * Langfuse payloads and the demo fallback. `fetch` is stubbed: no network.
 * The full-pipeline check that no patient text is traced lives in
 * lib/services/copilot.smoketest.ts.
 * Run with: npx tsx lib/ai/trace.smoketest.ts
 * ---------------------------------------------------------------------- */

let failures = 0;

function assertTrue(condition: boolean, message: string): void {
  if (condition) {
    console.log(`  ok — ${message}`);
  } else {
    failures++;
    console.error(`  FAIL — ${message}`);
  }
}

const metadata = { clinicId: safeToken("c1"), promptVersion: safeToken("intake@2026-12-31.1"), providerName: safeToken("mock"), modelName: safeToken("m"), inputChars: 5, redactionCount: 0, isDemo: true };
const result = { runId: safeToken("r1"), status: "COMPLETED", failureCode: null, locale: "tr" } as const;

async function main(): Promise<void> {
  const requests: { url: string; headers: Headers; body: string }[] = [];
  globalThis.fetch = async (url, init) => {
    requests.push({ url: String(url), headers: new Headers(init?.headers), body: String(init?.body) });
    return new Response("{}");
  };

  console.log("1. Langfuse");
  delete process.env.LANGFUSE_PROJECT_ID;
  delete process.env.LANGFUSE_SECRET_KEY;
  const off = startCopilotTrace(traceNow(), metadata);
  off.end(result);
  await off.flush();
  assertTrue(off.id === null && requests.length === 0, "without the env vars: no trace id and no request");

  process.env.LANGFUSE_PROJECT_ID = "project";
  process.env.LANGFUSE_SECRET_KEY = "secret";
  process.env.LANGFUSE_BASE_URL = "https://langfuse.example/";
  const trace = startCopilotTrace(traceNow(), metadata);
  // What the types forbid, forced through with a cast.
  const smuggled = "Ayşe has pain" as ReturnType<typeof safeToken>;
  trace.span("validate.citations", traceNow(), { valid: true, citedIds: [smuggled, safeToken("chunk1")], strippedPriceCount: 0, bannedPhraseCount: 0 });
  trace.end(result);
  await trace.flush();
  const [request] = requests;
  assertTrue(request.url === "https://langfuse.example/api/public/otel/v1/traces", "sent to the OpenTelemetry endpoint");
  assertTrue(request.headers.get("authorization") === "Bearer secret" && request.headers.get("langfuse-project-id") === "project", "authenticated");
  assertTrue(!request.body.includes("Ay") && !request.body.includes("pain") && request.body.includes("chunk1"), "text forced past the types is refused when sending");
  assertTrue(safeToken("two words") === safeToken("şifre") && safeToken("cmy8-ok_1") === "cmy8-ok_1", "only short identifiers are tokens");

  globalThis.fetch = () => Promise.reject(new Error("offline"));
  assertTrue(await trace.flush().then(() => true, () => false), "an unreachable Langfuse never throws");

  console.log("\n2. Demo fallback");
  const sample = (name: string) => getDemoFallback(readFileSync(`evals/samples/${name}.txt`, "utf8")).extraction.detectedLanguage;
  assertTrue(sample("tr-01") === "tr" && sample("ar-01") === "ar", "the sample messages have their own answers");
  assertTrue(getDemoFallback("anything else").extraction.detectedLanguage === "en", "everything else gets the generic one");

  console.log(`\n${failures === 0 ? "PASS" : "FAIL"} — ${failures} assertion(s) failed.`);
  if (failures > 0) process.exit(1);
}

void main();
