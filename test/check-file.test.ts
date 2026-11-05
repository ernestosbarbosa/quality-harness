import { describe, expect, it } from "vitest";
import { checksFor, fileFromInput, runChecks } from "../scripts/check-file.js";

const root = "/repo";
const names = (file: string) => checksFor(file, root).map((c) => c.name);

describe("checksFor", () => {
  it("código do projeto passa por lint, typecheck e segredos", () => {
    expect(names("/repo/src/triage/priority.ts")).toEqual(["lint", "typecheck", "segredos"]);
    expect(names("test/x.test.ts")).toEqual(["lint", "typecheck", "segredos"]);
    expect(names("scripts/guard-push.ts")).toEqual(["lint", "typecheck", "segredos"]);
  });

  it("workflow do GitHub Actions passa por actionlint e segredos (regra 9)", () => {
    expect(names("/repo/.github/workflows/ci.yml")).toEqual(["actionlint", "segredos"]);
    expect(checksFor(".github/workflows/evals-live.yml", root)[0]?.command).toEqual(["sh", "scripts/actionlint.sh", ".github/workflows/evals-live.yml"]);
    expect(names("/repo/.github/dependabot.yml")).toEqual(["segredos"]);
  });

  it("código Python dos evals passa por ruff e segredos", () => {
    expect(names("/repo/evals/harness/graders.py")).toEqual(["ruff", "ruff-format", "segredos"]);
    expect(checksFor("evals/eval_triage.py", root)[0]?.command).toEqual(["sh", "scripts/py.sh", "-m", "ruff", "check", "evals/eval_triage.py"]);
    expect(names("/repo/outro/script.py")).toEqual(["segredos"]);
  });

  it("arquivo que não é código só passa por segredos", () => {
    expect(names("/repo/README.md")).toEqual(["segredos"]);
    expect(names("/repo/.env")).toEqual(["segredos"]);
    expect(names("/repo/docs/fases/02-regras.md")).toEqual(["segredos"]);
  });

  it("ignora o que não é do repositório ou é gerado", () => {
    expect(names("/outro/lugar/a.ts")).toEqual([]);
    expect(names("/repo/node_modules/x/index.js")).toEqual([]);
    expect(names("/repo/dist/app.js")).toEqual([]);
    expect(names("/repo/coverage/lcov.info")).toEqual([]);
    expect(names("/repo/.venv/lib/x.py")).toEqual([]);
  });

  it("passa o caminho relativo ao lint", () => {
    expect(checksFor("/repo/src/app.ts", root)[0]?.command).toEqual(["npx", "eslint", "src/app.ts"]);
  });
});

describe("fileFromInput", () => {
  it("lê tool_input.file_path", () => {
    expect(fileFromInput('{"tool_name":"Edit","tool_input":{"file_path":"/repo/src/app.ts","old_string":"a"}}')).toBe("/repo/src/app.ts");
  });

  it("devolve vazio sem arquivo, com JSON quebrado ou vazio", () => {
    expect(fileFromInput('{"tool_input":{"command":"ls"}}')).toBe("");
    expect(fileFromInput("{")).toBe("");
    expect(fileFromInput("")).toBe("");
  });
});

describe("runChecks", () => {
  it("devolve só as verificações que falharam, com a saída", () => {
    const failures = runChecks(
      [
        { name: "ok", command: ["node", "-e", "process.exit(0)"] },
        { name: "falha", command: ["node", "-e", "console.log('motivo'); process.exit(1)"] },
      ],
      process.cwd(),
    );
    expect(failures).toEqual([{ name: "falha", output: "motivo" }]);
  });
});
