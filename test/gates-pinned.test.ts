import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Regra 4 do AGENTS.md, como gate: as ferramentas de que os gates dependem
// entram com versão exata. Um `^` deixou o @vitest/eslint-plugin pular para
// uma versão que exigia TypeScript 6 e a instalação quebrou (04/11).
const GATE_TOOLS = [
  "lefthook",
  "@vitest/eslint-plugin",
  "@vitest/coverage-v8",
  "secretlint",
  "@secretlint/secretlint-rule-preset-recommend",
  "@secretlint/secretlint-rule-pattern",
];

describe("ferramentas de gate", () => {
  const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { devDependencies: Record<string, string> };

  it.each(GATE_TOOLS)("%s está com versão exata", (tool) => {
    const version = pkg.devDependencies[tool];
    expect(version, `${tool} não está em devDependencies`).toBeDefined();
    expect(version).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
