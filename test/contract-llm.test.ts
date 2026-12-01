// Teste de contrato: a mesma suíte roda contra cada implementação do
// LlmClient. O que a app pode esperar de um cliente é o que está aqui, e
// nada mais; uma implementação nova entra na lista e tem de passar.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { LlmClient } from "../src/llm/client.js";
import { recordedClient, recordingClient } from "../src/llm/recorded.js";
import { stubLlm } from "./helpers.js";

const { create, createChat } = vi.hoisted(() => ({ create: vi.fn(), createChat: vi.fn() }));
vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    messages = { create };
  },
}));
vi.mock("openai", () => ({
  default: class {
    chat = { completions: { create: createChat } };
  },
}));
create.mockResolvedValue({ model: "claude-x", content: [{ type: "text", text: "ok" }], usage: { input_tokens: 3, output_tokens: 1 } });
createChat.mockResolvedValue({
  model: "gpt-x",
  choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "ok" } }],
  usage: { prompt_tokens: 3, completion_tokens: 1 },
});

import { anthropicClient } from "../src/llm/anthropic.js";
import { openaiClient } from "../src/llm/openai.js";

const REQUEST = { system: "sistema", user: "pergunta", maxTokens: 20 };

interface Implementation {
  name: string;
  make: () => Promise<{ client: LlmClient; cleanup: () => Promise<void> }>;
}

const IMPLEMENTATIONS: Implementation[] = [
  { name: "stub", make: () => Promise.resolve({ client: stubLlm("ok"), cleanup: () => Promise.resolve() }) },
  { name: "anthropic (SDK simulado)", make: () => Promise.resolve({ client: anthropicClient({ apiKey: "k", model: "m" }), cleanup: () => Promise.resolve() }) },
  { name: "openai (SDK simulado)", make: () => Promise.resolve({ client: openaiClient({ apiKey: "k", model: "m" }), cleanup: () => Promise.resolve() }) },
  {
    name: "recorded",
    make: async () => {
      const dir = await mkdtemp(path.join(tmpdir(), "contract-"));
      await recordingClient(stubLlm("ok", "m"), dir, "m").complete(REQUEST);
      return { client: recordedClient(dir), cleanup: () => rm(dir, { recursive: true, force: true }) };
    },
  },
  {
    name: "recording",
    make: async () => {
      const dir = await mkdtemp(path.join(tmpdir(), "contract-"));
      return { client: recordingClient(stubLlm("ok", "m"), dir, "m"), cleanup: () => rm(dir, { recursive: true, force: true }) };
    },
  },
];

describe.each(IMPLEMENTATIONS)("contrato do LlmClient: $name", ({ make }) => {
  it("tem nome", async () => {
    const { client, cleanup } = await make();
    expect(client.name.length).toBeGreaterThan(0);
    await cleanup();
  });

  it("devolve texto e modelo como strings não vazias", async () => {
    const { client, cleanup } = await make();
    const response = await client.complete(REQUEST);
    expect(typeof response.text).toBe("string");
    expect(response.model.length).toBeGreaterThan(0);
    await cleanup();
  });

  it("tokens, quando vêm, são inteiros não negativos", async () => {
    const { client, cleanup } = await make();
    const response = await client.complete(REQUEST);
    const tokens = [response.inputTokens, response.outputTokens];
    expect(tokens.every((value) => value === undefined || (Number.isInteger(value) && value >= 0))).toBe(true);
    await cleanup();
  });

  it("é idempotente para o mesmo pedido: duas chamadas, a mesma resposta", async () => {
    const { client, cleanup } = await make();
    const first = await client.complete(REQUEST);
    const second = await client.complete(REQUEST);
    expect(second.text).toBe(first.text);
    expect(second.model).toBe(first.model);
    await cleanup();
  });
});
