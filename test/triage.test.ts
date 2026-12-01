import { describe, expect, it } from "vitest";
import { triage } from "../src/triage/triage.js";
import { sampleReport, stubLlm, validReply } from "./helpers.js";

describe("triage", () => {
  it("usa o id que recebe, que é o id do trace na app", async () => {
    const result = await triage({ report: sampleReport, knownReports: [] }, stubLlm(validReply), { id: "trace-1", pricing: null });
    expect(result.id).toBe("trace-1");
  });

  it("sem id, gera um UUID novo a cada chamada", async () => {
    const llm = stubLlm(validReply);
    const [a, b] = await Promise.all([1, 2].map(() => triage({ report: sampleReport, knownReports: [] }, llm, { pricing: null })));
    expect(a?.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(a?.id).not.toBe(b?.id);
  });
});
