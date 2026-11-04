// Gravações: cada chamada ao modelo vira um arquivo JSON com a pergunta e a
// resposta, identificado pelo hash da pergunta. Nos testes e nos PRs o
// cliente gravado responde a partir desses arquivos, sem rede e sem custo.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { LlmClient, LlmRequest, LlmResponse } from "./client.js";

export interface Recording {
  key: string;
  model: string;
  request: LlmRequest;
  response: LlmResponse;
  recordedAt: string;
}

export function requestKey(request: LlmRequest, model: string): string {
  const material = JSON.stringify({ model, system: request.system, user: request.user });
  return createHash("sha256").update(material).digest("hex").slice(0, 16);
}

const fileFor = (dir: string, key: string) => path.join(dir, `${key}.json`);

/** Responde só com o que está gravado. Sem gravação, falha alto e diz como gravar. */
export function recordedClient(dir: string, model: string): LlmClient {
  return {
    name: "recorded",
    async complete(request: LlmRequest): Promise<LlmResponse> {
      const key = requestKey(request, model);
      let raw: string;
      try {
        raw = await readFile(fileFor(dir, key), "utf8");
      } catch {
        throw new Error(
          `Sem gravação para esta chamada (chave ${key}, modelo ${model}) em ${dir}. ` +
            `Rode "npm run llm:record" com ANTHROPIC_API_KEY para gravar.`,
        );
      }
      const recording = JSON.parse(raw) as Recording;
      return recording.response;
    },
  };
}

/** Chama o cliente de verdade e grava a resposta para o cliente gravado usar depois. */
export function recordingClient(inner: LlmClient, dir: string, model: string): LlmClient {
  return {
    name: `recording(${inner.name})`,
    async complete(request: LlmRequest): Promise<LlmResponse> {
      const response = await inner.complete(request);
      const key = requestKey(request, model);
      const recording: Recording = { key, model, request, response, recordedAt: new Date().toISOString() };
      await mkdir(dir, { recursive: true });
      await writeFile(fileFor(dir, key), JSON.stringify(recording, null, 2) + "\n", "utf8");
      return response;
    },
  };
}
