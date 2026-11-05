import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PROVIDERS, llmFromEnv, llmFromSettings, providerFromEnv, settingsFromEnv } from "../src/llm/index.js";
import { recordedClient, recordingClient, requestKey, type Recording } from "../src/llm/recorded.js";
import { stubLlm } from "./helpers.js";

describe("requestKey", () => {
  it("é estável para a mesma pergunta, ignora o teto e muda com o texto", () => {
    const request = { system: "s", user: "u" };
    expect(requestKey(request)).toBe(requestKey({ ...request, maxTokens: 99 }));
    expect(requestKey(request)).not.toBe(requestKey({ ...request, user: "u2" }));
    expect(requestKey(request)).not.toBe(requestKey({ ...request, system: "s2" }));
    expect(requestKey(request)).toMatch(/^[0-9a-f]{16}$/);
  });

  it("é a mesma do harness em Python, que grava as perguntas do juiz", () => {
    // O mesmo valor está em evals/tests/test_llm.py.
    expect(requestKey({ system: "Você é um triador.", user: 'Relato: "checkout" não abre\n\tno Safari' })).toBe("f154b9ebd5c0b219");
  });
});

describe("gravação e reprodução", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "llm-"));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("grava quem respondeu e reproduz sem chamar o cliente de dentro de novo", async () => {
    const inner = stubLlm("resposta gravada", "modelo-real-2026");
    const recorder = recordingClient(inner, dir, "modelo-real");
    const request = { system: "sistema", user: "pergunta" };

    const live = await recorder.complete(request);
    expect(live.text).toBe("resposta gravada");
    expect(await readdir(dir)).toEqual([`${requestKey(request)}.json`]);

    const saved = JSON.parse(await readFile(path.join(dir, `${requestKey(request)}.json`), "utf8")) as Recording;
    expect(saved.request).toEqual(request);
    expect(saved.provider).toBe("stub");
    expect(saved.model).toBe("modelo-real");
    expect(saved.response.model).toBe("modelo-real-2026");

    const replay = await recordedClient(dir).complete(request);
    expect(replay).toEqual(live);
    expect(inner.calls).toHaveLength(1);
  });

  it("sem gravação, falha dizendo a chave, como gravar e as duas chaves possíveis", async () => {
    const failure = recordedClient(dir).complete({ system: "a", user: "b" });
    await expect(failure).rejects.toThrow(/npm run llm:record/);
    await expect(failure).rejects.toThrow(/ANTHROPIC_API_KEY ou OPENAI_API_KEY/);
  });
});

describe("providerFromEnv", () => {
  it("sem nada, o primeiro da lista", () => {
    expect(providerFromEnv({})).toBe("anthropic");
  });

  it("sem LLM_PROVIDER, o provedor da chave que está no ambiente, na ordem da lista", () => {
    expect(providerFromEnv({ OPENAI_API_KEY: "o" })).toBe("openai");
    expect(providerFromEnv({ ANTHROPIC_API_KEY: "a" })).toBe("anthropic");
    expect(providerFromEnv({ ANTHROPIC_API_KEY: "a", OPENAI_API_KEY: "o" })).toBe("anthropic");
  });

  it("LLM_PROVIDER manda, mesmo com a chave do outro no ambiente", () => {
    expect(providerFromEnv({ LLM_PROVIDER: "openai", ANTHROPIC_API_KEY: "a", OPENAI_API_KEY: "o" })).toBe("openai");
  });

  it("vazio vale como ausente; desconhecido é rejeitado dizendo as opções", () => {
    expect(providerFromEnv({ LLM_PROVIDER: "", OPENAI_API_KEY: "o" })).toBe("openai");
    expect(() => providerFromEnv({ LLM_PROVIDER: "gemini" })).toThrow(/LLM_PROVIDER inválido: "gemini". Use anthropic ou openai/);
  });
});

describe("settingsFromEnv", () => {
  it("usa gravado, o provedor, o modelo e a pasta padrão quando nada é dito", () => {
    expect(settingsFromEnv({})).toEqual({ mode: "recorded", provider: "anthropic", model: "claude-haiku-5-5", fixturesDir: "fixtures/llm" });
  });

  it("cada provedor tem o seu modelo padrão e a sua chave", () => {
    expect(settingsFromEnv({ LLM_MODE: "live", OPENAI_API_KEY: "o" })).toEqual({
      mode: "live",
      provider: "openai",
      model: PROVIDERS.openai.defaultModel,
      fixturesDir: "fixtures/llm",
      apiKey: "o",
    });
  });

  it("lê as variáveis", () => {
    expect(settingsFromEnv({ LLM_MODE: "live", LLM_MODEL: "x", LLM_FIXTURES_DIR: "d", ANTHROPIC_API_KEY: "k" })).toEqual({
      mode: "live",
      provider: "anthropic",
      model: "x",
      fixturesDir: "d",
      apiKey: "k",
    });
  });

  it("a chave é só a do provedor escolhido", () => {
    expect(settingsFromEnv({ LLM_PROVIDER: "openai", ANTHROPIC_API_KEY: "a" }).apiKey).toBeUndefined();
  });

  it("variável vazia vale como ausente", () => {
    expect(settingsFromEnv({ LLM_MODE: "", LLM_MODEL: "", LLM_FIXTURES_DIR: "" })).toEqual(settingsFromEnv({}));
  });

  it("rejeita modo desconhecido", () => {
    expect(() => settingsFromEnv({ LLM_MODE: "fake" })).toThrow(/LLM_MODE inválido/);
  });
});

describe("llmFromSettings", () => {
  const base = { model: "m", fixturesDir: "f" } as const;

  it("gravado não precisa de chave, de nenhum provedor", () => {
    expect(llmFromSettings({ ...base, mode: "recorded", provider: "anthropic" }).name).toBe("recorded");
    expect(llmFromSettings({ ...base, mode: "recorded", provider: "openai" }).name).toBe("recorded");
  });

  it("live e record exigem a chave do provedor e dizem como escolher outro", () => {
    expect(() => llmFromSettings({ ...base, mode: "live", provider: "anthropic" })).toThrow(/precisa de ANTHROPIC_API_KEY/);
    expect(() => llmFromSettings({ ...base, mode: "record", provider: "openai" })).toThrow(/precisa de OPENAI_API_KEY/);
    expect(() => llmFromSettings({ ...base, mode: "record", provider: "openai" })).toThrow(/escolha com LLM_PROVIDER/);
  });

  it("monta o cliente do provedor; record embrulha o cliente real", () => {
    expect(llmFromSettings({ ...base, mode: "live", provider: "anthropic", apiKey: "k" }).name).toBe("anthropic");
    expect(llmFromSettings({ ...base, mode: "live", provider: "openai", apiKey: "k" }).name).toBe("openai");
    expect(llmFromSettings({ ...base, mode: "record", provider: "anthropic", apiKey: "k" }).name).toBe("recording(anthropic)");
    expect(llmFromSettings({ ...base, mode: "record", provider: "openai", apiKey: "k" }).name).toBe("recording(openai)");
  });
});

describe("llmFromEnv", () => {
  it("monta o cliente a partir das variáveis", () => {
    expect(llmFromEnv({}).name).toBe("recorded");
    expect(llmFromEnv({ LLM_MODE: "live", ANTHROPIC_API_KEY: "k" }).name).toBe("anthropic");
    expect(llmFromEnv({ LLM_MODE: "live", OPENAI_API_KEY: "k" }).name).toBe("openai");
  });
});
