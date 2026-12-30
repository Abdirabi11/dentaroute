import { DEMO_CLINIC_ID } from "@/lib/demo";
import { getEmbeddingProvider } from "@/lib/ai";
import { AiProviderError } from "@/lib/ai/provider";
import { createGeminiEmbeddingProvider } from "@/lib/ai/providers/gemini";
import { mockEmbeddingProvider } from "@/lib/ai/providers/mock";

/* -------------------------------------------------------------------------
 * Embedding providers and the free-tier refusal. `fetch` is stubbed: no
 * network, no key, no cost.
 * Run with: npx tsx lib/ai/providers.smoketest.ts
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

const isUnit = (vector: number[]) => Math.abs(Math.hypot(...vector) - 1) < 1e-9;
const live = () => ({ signal: new AbortController().signal, taskType: "DOCUMENT" as const });

async function errorOf(run: () => unknown): Promise<unknown> {
  try {
    await run();
    return null;
  } catch (err) {
    return err;
  }
}

interface EmbedBody {
  requests: { model: string; content: { parts: { text: string }[] }; taskType: string; outputDimensionality: number }[];
}

async function main(): Promise<void> {
  console.log("1. Mock provider");
  const [a, b] = await mockEmbeddingProvider.embed(["zirconia crown", "hotel"], live());
  const [again] = await mockEmbeddingProvider.embed(["zirconia crown"], live());
  assertTrue(a.length === 768 && isUnit(a) && isUnit(b), "768 dimensions, unit length");
  assertTrue(JSON.stringify(a) === JSON.stringify(again), "same text, same vector");
  assertTrue(JSON.stringify(a) !== JSON.stringify(b), "different text, different vector");

  console.log("\n2. Gemini provider");
  const gemini = createGeminiEmbeddingProvider("test-key");
  const batches: EmbedBody[] = [];
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body)) as EmbedBody;
    batches.push(body);
    // Not unit length, and the first two values identify the input text.
    const embeddings = body.requests.map((request) => ({ values: [Number(request.content.parts[0].text), 1, ...Array<number>(766).fill(0)] }));
    return Response.json({ embeddings });
  };
  const vectors = await gemini.embed(Array.from({ length: 250 }, (_, i) => String(i)), live());
  assertTrue(batches.map((batch) => batch.requests.length).join() === "100,100,50", "250 texts go out as batches of 100, 100 and 50");
  assertTrue(vectors.every((vector, i) => isUnit(vector) && Math.abs(vector[0] / vector[1] - i) < 1e-6), "vectors are normalised and in input order");
  assertTrue(batches[0].requests[0].outputDimensionality === 768 && batches[0].requests[0].taskType === "RETRIEVAL_DOCUMENT", "asks for 768 dimensions and the document task type");

  const failWith = async (respond: () => Response | Promise<Response>, signal = new AbortController().signal) => {
    globalThis.fetch = async () => respond();
    const err = await errorOf(() => gemini.embed(["x"], { signal, taskType: "QUERY" }));
    return err instanceof AiProviderError ? err : null;
  };
  const retryInfo = { "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "1.5s" };
  const limited = await failWith(() => Response.json({ error: { status: "RESOURCE_EXHAUSTED", details: [retryInfo] } }, { status: 429 }));
  assertTrue(limited?.code === "RATE_LIMITED" && limited.retryAfterMs === 1500, "429 is RATE_LIMITED with RetryInfo's delay");
  const limitedBare = await failWith(() => new Response("slow down", { status: 429 }));
  assertTrue(limitedBare?.code === "RATE_LIMITED" && limitedBare.retryAfterMs === undefined, "429 without RetryInfo is still RATE_LIMITED");
  assertTrue((await failWith(() => new Response("", { status: 503 })))?.code === "UNAVAILABLE", "503 is UNAVAILABLE");
  assertTrue((await failWith(() => new Response("", { status: 504 })))?.code === "TIMEOUT", "504 is TIMEOUT");
  assertTrue((await failWith(() => Promise.reject(new TypeError("fetch failed"))))?.code === "UNAVAILABLE", "a network failure is UNAVAILABLE");
  assertTrue((await failWith(() => new Response("<html>")))?.code === "INVALID_RESPONSE", "a non-JSON body is INVALID_RESPONSE");
  assertTrue((await failWith(() => Response.json({ embeddings: [{ values: [1, 2] }] })))?.code === "INVALID_RESPONSE", "a wrong vector size is INVALID_RESPONSE");

  // Unlike the stubs above, this one only ends when the signal fires.
  globalThis.fetch = (_url, init) =>
    new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal?.reason)));
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 20);
  const aborted = await errorOf(() => gemini.embed(["x"], { signal: controller.signal, taskType: "QUERY" }));
  assertTrue(aborted instanceof AiProviderError && aborted.code === "TIMEOUT", "aborting the signal ends the request as TIMEOUT");

  console.log("\n3. Provider selection and the free-tier refusal");
  const configure = (env: { AI_PROVIDER?: string; GEMINI_API_KEY?: string; AI_ALLOW_NONDEMO_FREE_TIER?: string }) => {
    for (const key of ["AI_PROVIDER", "GEMINI_API_KEY", "AI_ALLOW_NONDEMO_FREE_TIER"] as const) {
      if (env[key] === undefined) delete process.env[key];
      else process.env[key] = env[key];
    }
  };
  configure({});
  assertTrue(getEmbeddingProvider("real-clinic").name === "mock", "no configuration: mock");
  configure({ AI_PROVIDER: "gemini" });
  assertTrue(getEmbeddingProvider("real-clinic").name === "mock", "gemini without a key: mock");
  configure({ GEMINI_API_KEY: "k" });
  assertTrue(getEmbeddingProvider(DEMO_CLINIC_ID).name === "gemini", "key set, demo clinic: gemini");
  const refusal = await errorOf(() => getEmbeddingProvider("real-clinic"));
  assertTrue(refusal instanceof Error && refusal.message.includes("free tier"), "key set, real clinic: refused, and the message says why");
  configure({ GEMINI_API_KEY: "k", AI_ALLOW_NONDEMO_FREE_TIER: "1" });
  assertTrue((await errorOf(() => getEmbeddingProvider("real-clinic"))) instanceof Error, 'the flag must be exactly "true"');
  configure({ GEMINI_API_KEY: "k", AI_ALLOW_NONDEMO_FREE_TIER: "true" });
  assertTrue(getEmbeddingProvider("real-clinic").name === "gemini", "key and flag set, real clinic: gemini");
  configure({ AI_PROVIDER: "gemnii", GEMINI_API_KEY: "k" });
  assertTrue((await errorOf(() => getEmbeddingProvider(DEMO_CLINIC_ID))) instanceof Error, "an unknown provider name is an error");

  console.log(`\n${failures === 0 ? "PASS" : "FAIL"} — ${failures} assertion(s) failed.`);
  if (failures > 0) process.exit(1);
}

void main();
