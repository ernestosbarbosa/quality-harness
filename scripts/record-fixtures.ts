// Grava as respostas do modelo para os relatos de fixtures/inputs, para os
// testes e os PRs rodarem sem rede. Uso:
//   LLM_MODE=record ANTHROPIC_API_KEY=... npm run llm:record
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { llmFromSettings, settingsFromEnv } from "../src/llm/index.js";
import { BugReportSchema } from "../src/triage/schema.js";
import { classify } from "../src/triage/classify.js";

const INPUTS_DIR = "fixtures/inputs";

async function main(): Promise<void> {
  const settings = settingsFromEnv();
  if (settings.mode !== "record") {
    console.error('Defina LLM_MODE=record (e ANTHROPIC_API_KEY) para gravar.');
    process.exit(1);
  }
  const llm = llmFromSettings(settings);
  const files = (await readdir(INPUTS_DIR)).filter((f) => f.endsWith(".json")).sort();
  for (const file of files) {
    const raw: unknown = JSON.parse(await readFile(path.join(INPUTS_DIR, file), "utf8"));
    const report = BugReportSchema.parse(raw);
    const result = await classify(report, llm);
    console.log(`${file}: ${result.severity} / ${result.component} (${result.latencyMs} ms)`);
  }
  console.log(`${files.length} gravações em ${settings.fixturesDir} com o modelo ${settings.model}.`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
