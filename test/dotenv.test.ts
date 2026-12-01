import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadDotEnv } from "../src/config/dotenv.js";

describe("loadDotEnv", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "dotenv-"));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("carrega o que falta no ambiente e devolve só os nomes", async () => {
    const file = path.join(dir, ".env");
    await writeFile(file, "# comentário\nLLM_MODE=live\nOPENAI_API_KEY=chave-do-arquivo\nVAZIA=\n", "utf8");
    const env: NodeJS.ProcessEnv = {};
    expect(loadDotEnv(file, env)).toEqual(["LLM_MODE", "OPENAI_API_KEY", "VAZIA"]);
    expect(env).toEqual({ LLM_MODE: "live", OPENAI_API_KEY: "chave-do-arquivo", VAZIA: "" });
  });

  it("o ambiente manda, inclusive vazio: o arquivo não troca nada que já está definido", async () => {
    const file = path.join(dir, ".env");
    await writeFile(file, "LLM_MODE=live\nLLM_PROVIDER=openai\n", "utf8");
    const env: NodeJS.ProcessEnv = { LLM_MODE: "recorded", LLM_PROVIDER: "" };
    expect(loadDotEnv(file, env)).toEqual([]);
    expect(env).toEqual({ LLM_MODE: "recorded", LLM_PROVIDER: "" });
  });

  it("sem arquivo, não faz nada", () => {
    const env: NodeJS.ProcessEnv = {};
    expect(loadDotEnv(path.join(dir, "nao-existe"), env)).toEqual([]);
    expect(env).toEqual({});
  });
});
