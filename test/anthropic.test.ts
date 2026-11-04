import { beforeEach, describe, expect, it, vi } from "vitest";

// O SDK é substituído por um dublê: o teste confere o que mandamos para a API
// e como lemos a resposta, sem rede.
const { create } = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    messages = { create };
  },
}));

import { anthropicClient } from "../src/llm/anthropic.js";

describe("anthropicClient", () => {
  beforeEach(() => {
    create.mockReset();
    create.mockResolvedValue({
      model: "claude-haiku-5-5-20260101",
      content: [
        { type: "text", text: '{"severity":' },
        { type: "tool_use", id: "x", name: "y", input: {} },
        { type: "text", text: '"major"}' },
      ],
      usage: { input_tokens: 42, output_tokens: 7 },
    });
  });

  it("manda sistema, pergunta e limite de tokens para a API", async () => {
    const client = anthropicClient({ apiKey: "k", model: "claude-haiku-5-5" });
    await client.complete({ system: "sistema", user: "pergunta", maxTokens: 50 });
    expect(create).toHaveBeenCalledWith({
      model: "claude-haiku-5-5",
      max_tokens: 50,
      system: "sistema",
      messages: [{ role: "user", content: "pergunta" }],
    });
  });

  it("usa 400 tokens quando o pedido não diz", async () => {
    await anthropicClient({ apiKey: "k", model: "m" }).complete({ system: "s", user: "u" });
    expect(create.mock.calls[0]?.[0]).toMatchObject({ max_tokens: 400 });
  });

  it("junta só os blocos de texto e devolve modelo e tokens", async () => {
    const response = await anthropicClient({ apiKey: "k", model: "m" }).complete({ system: "s", user: "u" });
    expect(response).toEqual({
      text: '{"severity":"major"}',
      model: "claude-haiku-5-5-20260101",
      inputTokens: 42,
      outputTokens: 7,
    });
  });

  it("se chama anthropic", () => {
    expect(anthropicClient({ apiKey: "k", model: "m" }).name).toBe("anthropic");
  });
});
