import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { llmFromEnv, llmFromSettings, settingsFromEnv } from "../src/llm/index.js";
import { recordedClient, recordingClient, requestKey, type Recording } from "../src/llm/recorded.js";
import { stubLlm } from "./helpers.js";

describe("requestKey", () => {
  it("é estável para a mesma pergunta e muda com o modelo", () => {
    const request = { system: "s", user: "u" };
    expect(requestKey(request, "m1")).toBe(requestKey({ ...request, maxTokens: 99 }, "m1"));
    expect(requestKey(request, "m1")).not.toBe(requestKey(request, "m2"));
    expect(requestKey(request, "m1")).toMatch(/^[0-9a-f]{16}$/);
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

  it("grava a resposta do cliente de dentro e reproduz sem chamá-lo de novo", async () => {
    const inner = stubLlm("resposta gravada", "modelo-real");
    const recorder = recordingClient(inner, dir, "modelo-real");
    const request = { system: "sistema", user: "pergunta" };

    const live = await recorder.complete(request);
    expect(live.text).toBe("resposta gravada");
    expect(await readdir(dir)).toEqual([`${requestKey(request, "modelo-real")}.json`]);

    const saved = JSON.parse(await readFile(path.join(dir, `${requestKey(request, "modelo-real")}.json`), "utf8")) as Recording;
    expect(saved.request).toEqual(request);
    expect(saved.response.model).toBe("modelo-real");

    const replay = await recordedClient(dir, "modelo-real").complete(request);
    expect(replay).toEqual(live);
    expect(inner.calls).toHaveLength(1);
  });

  it("sem gravação, falha dizendo a chave e como gravar", async () => {
    await expect(recordedClient(dir, "m").complete({ system: "a", user: "b" })).rejects.toThrow(/npm run llm:record/);
  });
});

describe("settingsFromEnv", () => {
  it("usa gravado, o modelo e a pasta padrão quando nada é dito", () => {
    expect(settingsFromEnv({})).toEqual({ mode: "recorded", model: "claude-haiku-5-5", fixturesDir: "fixtures/llm" });
  });

  it("lê as variáveis", () => {
    expect(settingsFromEnv({ LLM_MODE: "live", LLM_MODEL: "x", LLM_FIXTURES_DIR: "d", ANTHROPIC_API_KEY: "k" })).toEqual({
      mode: "live",
      model: "x",
      fixturesDir: "d",
      apiKey: "k",
    });
  });

  it("rejeita modo desconhecido", () => {
    expect(() => settingsFromEnv({ LLM_MODE: "fake" })).toThrow(/LLM_MODE inválido/);
  });
});

describe("llmFromSettings", () => {
  it("gravado não precisa de chave", () => {
    expect(llmFromSettings({ mode: "recorded", model: "m", fixturesDir: "f" }).name).toBe("recorded");
  });

  it("live e record exigem a chave", () => {
    expect(() => llmFromSettings({ mode: "live", model: "m", fixturesDir: "f" })).toThrow(/ANTHROPIC_API_KEY/);
    expect(() => llmFromSettings({ mode: "record", model: "m", fixturesDir: "f" })).toThrow(/ANTHROPIC_API_KEY/);
  });

  it("record embrulha o cliente real", () => {
    expect(llmFromSettings({ mode: "record", model: "m", fixturesDir: "f", apiKey: "k" }).name).toBe("recording(anthropic)");
    expect(llmFromSettings({ mode: "live", model: "m", fixturesDir: "f", apiKey: "k" }).name).toBe("anthropic");
  });
});

describe("llmFromEnv", () => {
  it("monta o cliente a partir das variáveis", () => {
    expect(llmFromEnv({}).name).toBe("recorded");
    expect(llmFromEnv({ LLM_MODE: "live", ANTHROPIC_API_KEY: "k" }).name).toBe("anthropic");
  });
});
