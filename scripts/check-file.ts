// Hook PostToolUse: depois que o agente edita ou cria um arquivo, roda nele o
// lint, o typecheck e o scan de segredos, e devolve o erro na hora. O agente
// corrige antes de seguir, em vez de descobrir no commit ou no CI.
//
// Recebe pelo stdin o JSON do Claude Code (tool_input.file_path). Saída 2 com
// a falha no stderr é o que o Claude Code mostra ao modelo.
import { spawnSync } from "node:child_process";
import path from "node:path";

export interface Check {
  name: string;
  command: string[];
}

const CODE = /\.(ts|tsx|js|mjs|cjs)$/;
const PROJECT_CODE = /^(src|test|scripts)\//;
const PYTHON = /^evals\/.*\.py$/;
const WORKFLOW = /^\.github\/workflows\/[^/]+\.ya?ml$/;
const IGNORED = /^(node_modules|dist|coverage|\.git|\.venv)\//;

/** Quais verificações se aplicam ao arquivo; vazio quando nenhuma. */
export function checksFor(filePath: string, root: string): Check[] {
  const rel = path.relative(root, path.resolve(root, filePath)).split(path.sep).join("/");
  if (rel.startsWith("..") || IGNORED.test(rel)) return [];
  const checks: Check[] = [];
  if (CODE.test(rel) && PROJECT_CODE.test(rel)) {
    checks.push({ name: "lint", command: ["npx", "eslint", rel] });
    checks.push({ name: "typecheck", command: ["npx", "tsc", "--noEmit"] });
  }
  if (PYTHON.test(rel)) {
    // ruff vem de evals/requirements.txt; sem ele instalado, o hook falha dizendo isso.
    // scripts/py.sh usa o Python do .venv quando existe.
    checks.push({ name: "ruff", command: ["sh", "scripts/py.sh", "-m", "ruff", "check", rel] });
    checks.push({ name: "ruff-format", command: ["sh", "scripts/py.sh", "-m", "ruff", "format", "--check", rel] });
  }
  if (WORKFLOW.test(rel)) {
    // Regra 9: um workflow quebrado não roda gate nenhum no CI.
    checks.push({ name: "actionlint", command: ["sh", "scripts/actionlint.sh", rel] });
  }
  checks.push({ name: "segredos", command: ["npx", "secretlint", rel] });
  return checks;
}

/** O caminho do arquivo no JSON do hook; vazio quando a ferramenta não mexe em arquivo. */
export function fileFromInput(stdin: string): string {
  if (!stdin.trim()) return "";
  try {
    const parsed = JSON.parse(stdin) as { tool_input?: { file_path?: unknown } };
    return typeof parsed.tool_input?.file_path === "string" ? parsed.tool_input.file_path : "";
  } catch {
    return "";
  }
}

export function runChecks(checks: Check[], cwd: string): { name: string; output: string }[] {
  const failures: { name: string; output: string }[] = [];
  for (const check of checks) {
    const [bin = "", ...args] = check.command;
    const result = spawnSync(bin, args, { cwd, encoding: "utf8" });
    if (result.status !== 0) failures.push({ name: check.name, output: `${result.stdout}${result.stderr}`.trim() });
  }
  return failures;
}

if (process.argv[1]?.endsWith("check-file.ts")) {
  const chunks: Buffer[] = [];
  process.stdin.on("data", (chunk: Buffer) => chunks.push(chunk));
  process.stdin.on("end", () => {
    const file = fileFromInput(Buffer.concat(chunks).toString("utf8"));
    if (!file) process.exit(0);
    const failures = runChecks(checksFor(file, process.cwd()), process.cwd());
    if (failures.length === 0) process.exit(0);
    console.error(`check-file: ${path.relative(process.cwd(), file)} falhou em ${failures.map((f) => f.name).join(", ")}. Corrija antes de seguir.`);
    for (const failure of failures) console.error(`\n[${failure.name}]\n${failure.output}`);
    process.exit(2);
  });
}
