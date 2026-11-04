import { describe, expect, it } from "vitest";
import { renderSummary } from "../scripts/coverage-summary.js";

const metric = (pct: number) => ({ pct });
const file = (lines: number, branches: number, functions: number) => ({
  lines: metric(lines),
  branches: metric(branches),
  functions: metric(functions),
  statements: metric(lines),
});

describe("renderSummary", () => {
  it("lista o total e os arquivos relativos à raiz", () => {
    const text = renderSummary({ total: file(100, 98.75, 100), "/repo/src/app.ts": file(100, 100, 100) }, "/repo");
    expect(text).toContain("| **total** | 100% | 98.75% | 100% |");
    expect(text).toContain("| src/app.ts | 100% | 100% | 100% |");
  });

  it("marca em negrito o que ficou abaixo do limite", () => {
    const text = renderSummary({ "/repo/src/priority.ts": file(100, 50, 100) }, "/repo");
    expect(text).toContain("| src/priority.ts | 100% | **50%** (abaixo de 85%) | 100% |");
  });
});
