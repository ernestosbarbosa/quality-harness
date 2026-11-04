// Escreve a tabela de cobertura no resumo do job do GitHub Actions, para quem
// abre o PR ver o número sem ler o log. Fora do Actions, imprime no terminal.
import { appendFileSync, readFileSync } from "node:fs";
import path from "node:path";

interface Metric {
  pct: number;
}
interface FileSummary {
  lines: Metric;
  branches: Metric;
  functions: Metric;
  statements: Metric;
}

const LIMITS = { lines: 90, branches: 85, functions: 90, statements: 90 };

function mark(value: number, limit: number): string {
  return value < limit ? `**${value}%** (abaixo de ${limit}%)` : `${value}%`;
}

export function renderSummary(summary: Record<string, FileSummary>, root: string): string {
  const lines = [
    `## Cobertura por arquivo (limites: linhas ${LIMITS.lines}%, branches ${LIMITS.branches}%, funções ${LIMITS.functions}%)`,
    "",
    "| Arquivo | Linhas | Branches | Funções |",
    "| --- | --- | --- | --- |",
  ];
  for (const [file, m] of Object.entries(summary)) {
    const name = file === "total" ? "**total**" : path.relative(root, file);
    lines.push(`| ${name} | ${mark(m.lines.pct, LIMITS.lines)} | ${mark(m.branches.pct, LIMITS.branches)} | ${mark(m.functions.pct, LIMITS.functions)} |`);
  }
  return lines.join("\n") + "\n";
}

if (process.argv[1]?.endsWith("coverage-summary.ts")) {
  const file = path.resolve("coverage/coverage-summary.json");
  let summary: Record<string, FileSummary>;
  try {
    summary = JSON.parse(readFileSync(file, "utf8")) as Record<string, FileSummary>;
  } catch {
    console.error(`Sem ${file}: rode "npm test" antes.`);
    process.exit(0);
  }
  const text = renderSummary(summary, process.cwd());
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  else console.log(text);
}
