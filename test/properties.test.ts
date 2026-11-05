// Propriedades, não exemplos: dados sintéticos gerados em volume provam o
// que vale para qualquer relato, não só para os que alguém lembrou de
// escrever. Cada propriedade é um oráculo que não depende do modelo.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { PROMPT_BUDGET_CHARS, SYSTEM_PROMPT, buildUserPrompt } from "../src/triage/classify.js";
import { jaccard, similarity } from "../src/triage/dedup.js";
import { neutralizeDelimiters } from "../src/triage/injection.js";
import { normalizeText, tokens } from "../src/triage/normalize.js";
import { BugReportSchema, TriageRequestSchema } from "../src/triage/schema.js";

const LETTERS = "abcdefghijklmnopqrstuvwxyzáéíóúãõçABCDEFGHIJ0123456789 .,;:!?-/<>\"'\n";
const text = (minLength: number, maxLength: number) =>
  fc.array(fc.constantFrom(...LETTERS.split("")), { minLength, maxLength }).map((chars) => chars.join(""));

/** Um relato dentro dos limites do schema, até o tamanho máximo de cada campo. */
const reportArbitrary = fc
  .record({
    title: text(5, 200),
    description: text(10, 5000),
    steps: fc.array(text(1, 500), { maxLength: 30 }),
    environment: fc.option(text(0, 200), { nil: undefined }),
  })
  .map((raw) => BugReportSchema.safeParse(raw))
  .filter((parsed) => parsed.success)
  .map((parsed) => BugReportSchema.parse(parsed.data));

describe("normalização", () => {
  it("normalizeText é idempotente", () => {
    fc.assert(fc.property(text(0, 300), (s) => normalizeText(normalizeText(s)) === normalizeText(s)));
  });

  it("todo token vem do texto normalizado e tem mais de duas letras", () => {
    fc.assert(
      fc.property(text(0, 300), (s) => {
        const words = new Set(normalizeText(s).split(" "));
        return [...tokens(s)].every((t) => words.has(t) && t.length > 2);
      }),
    );
  });
});

describe("similaridade", () => {
  const set = fc.array(fc.string({ minLength: 1, maxLength: 6 }), { maxLength: 12 }).map((a) => new Set(a));

  it("jaccard fica entre 0 e 1 e é simétrico", () => {
    fc.assert(fc.property(set, set, (a, b) => jaccard(a, b) >= 0 && jaccard(a, b) <= 1 && jaccard(a, b) === jaccard(b, a)));
  });

  it("um conjunto não vazio é idêntico a si mesmo", () => {
    fc.assert(fc.property(set.filter((s) => s.size > 0), (a) => jaccard(a, a) === 1));
  });

  it("a similaridade entre relatos é simétrica", () => {
    fc.assert(fc.property(reportArbitrary, reportArbitrary, (a, b) => similarity(a, b) === similarity(b, a)));
  });
});

describe("contrato de entrada", () => {
  it("o schema nunca lança, para qualquer JSON", () => {
    fc.assert(fc.property(fc.anything(), (value) => typeof TriageRequestSchema.safeParse(value).success === "boolean"));
  });
});

describe("orçamento", () => {
  it("nenhum relato válido pelo schema passa do teto do prompt", () => {
    fc.assert(fc.property(reportArbitrary, (report) => SYSTEM_PROMPT.length + buildUserPrompt(report).length <= PROMPT_BUDGET_CHARS), {
      numRuns: 200,
    });
  });

  it("o maior relato possível cabe no teto, com folga de pelo menos 10%", () => {
    const maximal = BugReportSchema.parse({
      title: "t".repeat(200),
      description: "d".repeat(5000),
      steps: Array.from({ length: 30 }, () => "s".repeat(500)),
      environment: "e".repeat(200),
    });
    const size = SYSTEM_PROMPT.length + buildUserPrompt(maximal).length;
    expect(size).toBeLessThanOrEqual(PROMPT_BUDGET_CHARS * 0.9);
  });
});

describe("injeção", () => {
  it("nenhum texto consegue conter a marca de fechamento depois de neutralizado", () => {
    fc.assert(fc.property(text(0, 400), (s) => !/<\/?\s*(relato|report|system|sistema)\s*>/i.test(neutralizeDelimiters(s))));
  });

  it("o prompt de qualquer relato válido tem exatamente uma abertura e um fechamento", () => {
    fc.assert(
      fc.property(reportArbitrary, (report) => {
        const prompt = buildUserPrompt(report);
        return (prompt.match(/<relato>/g) ?? []).length === 1 && (prompt.match(/<\/relato>/g) ?? []).length === 1;
      }),
    );
  });
});
