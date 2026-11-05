import { beforeEach, describe, expect, it, vi } from "vitest";

// O SDK é substituído por um dublê: o teste confere o que mandamos para a API
// e como lemos a resposta, sem rede.
const { create } = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("openai", () => ({
  default: class {
    chat = { completions: { create } };
  },
}));

import { openaiClient } from "../src/llm/openai.js";

const completion = (overrides: Record<string, unknown> = {}) => ({
  model: "gpt-4.1-mini-2025-04-14",
  choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: '{"severity":"major"}' } }],
  usage: { prompt_tokens: 42, completion_tokens: 7, total_tokens: 49 },
  ...overrides,
});

describe("openaiClient", () => {
  beforeEach(() => {
    create.mockReset();
    create.mockResolvedValue(completion());
  });

  it("manda sistema e pergunta como mensagens, e o teto em max_completion_tokens", async () => {
    await openaiClient({ apiKey: "k", model: "gpt-4.1-mini" }).complete({ system: "sistema", user: "pergunta", maxTokens: 50 });
    expect(create).toHaveBeenCalledWith({
      model: "gpt-4.1-mini",
      max_completion_tokens: 50,
      messages: [
        { role: "system", content: "sistema" },
        { role: "user", content: "pergunta" },
      ],
    });
  });

  it("usa 400 tokens quando o pedido não diz", async () => {
    await openaiClient({ apiKey: "k", model: "m" }).complete({ system: "s", user: "u" });
    expect(create.mock.calls[0]?.[0]).toMatchObject({ max_completion_tokens: 400 });
  });

  it("devolve o texto, o modelo que a API diz e os tokens", async () => {
    const response = await openaiClient({ apiKey: "k", model: "m" }).complete({ system: "s", user: "u" });
    expect(response).toEqual({ text: '{"severity":"major"}', model: "gpt-4.1-mini-2025-04-14", inputTokens: 42, outputTokens: 7 });
  });

  it("sem uso informado, não inventa tokens", async () => {
    create.mockResolvedValue(completion({ usage: undefined }));
    const response = await openaiClient({ apiKey: "k", model: "m" }).complete({ system: "s", user: "u" });
    expect(response).toEqual({ text: '{"severity":"major"}', model: "gpt-4.1-mini-2025-04-14" });
  });

  it("conteúdo nulo ou nenhuma escolha viram texto vazio, e o contrato decide", async () => {
    create.mockResolvedValueOnce(completion({ choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: null } }] }));
    create.mockResolvedValueOnce(completion({ choices: [] }));
    const client = openaiClient({ apiKey: "k", model: "m" });
    expect((await client.complete({ system: "s", user: "u" })).text).toBe("");
    expect((await client.complete({ system: "s", user: "u" })).text).toBe("");
  });

  it("teto gasto sem texto falha alto, dizendo o teto e o que fazer", async () => {
    create.mockResolvedValue(completion({ choices: [{ index: 0, finish_reason: "length", message: { role: "assistant", content: "" } }] }));
    const failure = openaiClient({ apiKey: "k", model: "m" }).complete({ system: "s", user: "u", maxTokens: 300 });
    await expect(failure).rejects.toThrow(/teto de 300 tokens sem escrever a resposta \(finish_reason=length\)/);
    await expect(failure).rejects.toThrow(/modelo sem raciocínio/);
  });

  it("resposta cortada com texto segue para o contrato decidir", async () => {
    create.mockResolvedValue(completion({ choices: [{ index: 0, finish_reason: "length", message: { role: "assistant", content: '{"sever' } }] }));
    expect((await openaiClient({ apiKey: "k", model: "m" }).complete({ system: "s", user: "u" })).text).toBe('{"sever');
  });

  it("se chama openai", () => {
    expect(openaiClient({ apiKey: "k", model: "m" }).name).toBe("openai");
  });
});
