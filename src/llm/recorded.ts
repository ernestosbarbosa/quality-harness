// Gravações: cada chamada ao modelo vira um arquivo JSON com a pergunta e a
// resposta, identificado pelo hash da pergunta. Nos testes e nos PRs o
// cliente gravado responde a partir desses arquivos, sem rede e sem custo.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { LlmClient, LlmRequest, LlmResponse } from "./client.js";
import PROVIDERS from "./providers.json" with { type: "json" };

export interface Recording {
  key: string;
  /** Quem respondeu: o provedor e o modelo pedido. O modelo exato que a API devolveu está em response.model. */
  provider: string;
  model: string;
  request: LlmRequest;
  response: LlmResponse;
  recordedAt: string;
}

/**
 * A chave é o hash da pergunta, sem o modelo: a gravação diz quem respondeu,
 * e o modo gravado responde igual qualquer que seja o provedor configurado.
 * Trocar de modelo é regravar tudo; `test/fixtures-llm.test.ts` garante que
 * as gravações vêm de um modelo só.
 */
export function requestKey(request: LlmRequest): string {
  const material = JSON.stringify({ system: request.system, user: request.user });
  return createHash("sha256").update(material).digest("hex").slice(0, 16);
}

const fileFor = (dir: string, key: string) => path.join(dir, `${key}.json`);
const KEY_VARS = Object.values(PROVIDERS)
  .map((provider) => provider.keyVar)
  .join(" ou ");

/** Responde só com o que está gravado. Sem gravação, falha alto e diz como gravar. */
export function recordedClient(dir: string): LlmClient {
  return {
    name: "recorded",
    async complete(request: LlmRequest): Promise<LlmResponse> {
      const key = requestKey(request);
      let raw: string;
      try {
        raw = await readFile(fileFor(dir, key), "utf8");
      } catch {
        throw new Error(`Sem gravação para esta chamada (chave ${key}) em ${dir}. Rode "npm run llm:record" com ${KEY_VARS} para gravar.`);
      }
      const recording = JSON.parse(raw) as Recording;
      return recording.response;
    },
  };
}

/** Chama o cliente de verdade e grava a resposta para o cliente gravado usar depois. O provedor é o nome do cliente de dentro. */
export function recordingClient(inner: LlmClient, dir: string, model: string): LlmClient {
  return {
    name: `recording(${inner.name})`,
    async complete(request: LlmRequest): Promise<LlmResponse> {
      const response = await inner.complete(request);
      const key = requestKey(request);
      const recording: Recording = { key, provider: inner.name, model, request, response, recordedAt: new Date().toISOString() };
      await mkdir(dir, { recursive: true });
      await writeFile(fileFor(dir, key), JSON.stringify(recording, null, 2) + "\n", "utf8");
      return response;
    },
  };
}
