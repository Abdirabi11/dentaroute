import type { JudgeReport } from "@/evals/graders/judge";

/** Written to evals/results/latest.json, and all this formatter needs. */
export interface EvalReport {
  generatedAt: string;
  provider: string;
  model: string;
  promptVersion: string;
  caseCount: number;
  graders: { label: string; passed: number; total: number; note: string }[];
  overall: { passed: number; total: number; rate: number };
  gateFailures: string[];
  retrieval: { cases: number; recallAt3: number; recallAt6: number; mrr: number };
  latencyMs: { p50: number; p95: number };
  tokens: { avgInput: number; avgOutput: number };
  judge: JudgeReport;
  failures: { caseId: string; grader: string; detail: string }[];
}

const RULE = `  ${"─".repeat(68)}`;
const percent = (passed: number, total: number) => `${((total > 0 ? passed / total : 0) * 100).toFixed(1)}%`;
const count = (value: number) => Math.round(value).toLocaleString("en-GB");

function row(label: string, passed: number, total: number, note = ""): string {
  return `  ${label.padEnd(27)}${`${passed}/${total}`.padStart(7)}  ${percent(passed, total).padStart(6)}   ${note}`.trimEnd();
}

function judgeLine(judge: JudgeReport): string {
  if (judge.status === "SKIPPED") return `SKIPPED (${judge.reason})`;
  return `${judge.average?.toFixed(2) ?? "no score"} / 5 over ${judge.scored} replies, ${judge.failed} failed (${judge.model}, not gating)`;
}

/** The table shown in the terminal, the CI summary and the README. */
export function formatReport(report: EvalReport): string {
  const { retrieval, latencyMs, tokens } = report;
  const isMock = report.provider === "mock";
  return [
    "DentaRoute Copilot — Eval Suite v1.0",
    `Provider: ${report.provider}${isMock ? " (deterministic)" : ` / ${report.model}`}   Prompt: ${report.promptVersion}   Cases: ${report.caseCount}`,
    "",
    "  Grader                        Pass    Rate   Notes",
    RULE,
    ...report.graders.map(({ label, passed, total, note }) => row(label, passed, total, note)),
    RULE,
    row("OVERALL", report.overall.passed, report.overall.total),
    "",
    `  Retrieval    recall@3 ${retrieval.recallAt3.toFixed(2)}   recall@6 ${retrieval.recallAt6.toFixed(2)}   MRR ${retrieval.mrr.toFixed(2)}   (${retrieval.cases} cases)`,
    `  Latency      p50 ${count(latencyMs.p50)} ms    p95 ${count(latencyMs.p95)} ms`,
    `  Tokens       avg in ${count(tokens.avgInput)}    avg out ${count(tokens.avgOutput)}    avg total ${count(tokens.avgInput + tokens.avgOutput)}`,
    ...(isMock ? ["  Cost         $0.00 (no API calls)"] : []),
    "",
    `  Groundedness judge: ${judgeLine(report.judge)}`,
    ...(isMock
      ? ["", "  The mock model is a set of keyword rules and its embeddings carry no meaning.", "  These numbers test the pipeline and its safeguards, not a real model's answers."]
      : []),
    ...(report.failures.length > 0 ? ["", "  Failed checks", ...report.failures.map(({ caseId, grader, detail }) => `  - ${caseId}, ${grader}: ${detail}`)] : []),
    "",
    report.gateFailures.length === 0 ? "PASS" : `FAIL — ${report.gateFailures.join("; ")}`,
  ].join("\n");
}
