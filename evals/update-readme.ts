import { readFile, writeFile } from "node:fs/promises";
import { type EvalReport, formatReport } from "@/evals/report";

/**
 * Copies the last eval result into the README, between the two markers, so
 * that nobody types those numbers by hand. Run it after evals/run-evals.ts:
 *
 *   npx tsx evals/update-readme.ts
 */
const SECTION = /(<!-- evals:start[^\n]*-->\n)[\s\S]*?(<!-- evals:end -->)/;

async function main(): Promise<void> {
  const report = JSON.parse(await readFile("evals/results/latest.json", "utf8")) as EvalReport;
  const readme = await readFile("README.md", "utf8");
  if (!SECTION.test(readme)) throw new Error("README.md has no evals:start / evals:end markers");
  const table = `\`\`\`text\n${formatReport(report)}\n\`\`\`\n\n_Run on ${report.generatedAt.slice(0, 10)}._\n`;
  await writeFile("README.md", readme.replace(SECTION, (_match, start: string, end: string) => `${start}${table}${end}`));
  console.log(`README.md updated from the run of ${report.generatedAt}`);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
