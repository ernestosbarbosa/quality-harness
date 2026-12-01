import { anthropicClient } from "./anthropic.js";
import type { LlmClient } from "./client.js";
import { openaiClient } from "./openai.js";
import PROVIDERS from "./providers.json" with { type: "json" };
import { recordedClient, recordingClient } from "./recorded.js";

export type LlmMode = "recorded" | "live" | "record";

// Os provedores, a variável da chave e o modelo padrão de cada um vivem em
// providers.json, que o harness em Python também lê: uma lista, dois leitores.
// A ordem do arquivo é a ordem de preferência quando LLM_PROVIDER não é dito.
export type LlmProvider = keyof typeof PROVIDERS;
export { PROVIDERS };

// Um provedor novo em providers.json sem cliente aqui é erro de tipo.
const CLIENTS: Record<LlmProvider, (options: { apiKey: string; model: string }) => LlmClient> = {
  anthropic: anthropicClient,
  openai: openaiClient,
};

const PROVIDER_NAMES = Object.keys(PROVIDERS) as LlmProvider[];

export const DEFAULT_FIXTURES_DIR = "fixtures/llm";

export interface LlmSettings {
  mode: LlmMode;
  provider: LlmProvider;
  model: string;
  fixturesDir: string;
  apiKey?: string;
}

const isProvider = (value: string): value is LlmProvider => Object.hasOwn(PROVIDERS, value);

/** LLM_PROVIDER manda. Sem ele, o primeiro provedor cuja chave está no ambiente; sem chave nenhuma, o primeiro da lista. */
export function providerFromEnv(env: NodeJS.ProcessEnv = process.env): LlmProvider {
  const explicit = env.LLM_PROVIDER;
  if (explicit) {
    if (!isProvider(explicit)) throw new Error(`LLM_PROVIDER inválido: "${explicit}". Use ${PROVIDER_NAMES.join(" ou ")}.`);
    return explicit;
  }
  return PROVIDER_NAMES.find((name) => env[PROVIDERS[name].keyVar]) ?? "anthropic";
}

// Variável vazia vale como ausente: o CI passa inputs vazios como "".
export function settingsFromEnv(env: NodeJS.ProcessEnv = process.env): LlmSettings {
  const mode = env.LLM_MODE || "recorded";
  if (mode !== "recorded" && mode !== "live" && mode !== "record") {
    throw new Error(`LLM_MODE inválido: "${mode}". Use recorded, live ou record.`);
  }
  const provider = providerFromEnv(env);
  const settings: LlmSettings = {
    mode,
    provider,
    model: env.LLM_MODEL || PROVIDERS[provider].defaultModel,
    fixturesDir: env.LLM_FIXTURES_DIR || DEFAULT_FIXTURES_DIR,
  };
  const apiKey = env[PROVIDERS[provider].keyVar];
  if (apiKey) settings.apiKey = apiKey;
  return settings;
}

export function llmFromSettings(settings: LlmSettings): LlmClient {
  if (settings.mode === "recorded") return recordedClient(settings.fixturesDir);
  if (!settings.apiKey) {
    const options = PROVIDER_NAMES.map((name) => `${name} (${PROVIDERS[name].keyVar})`).join(", ");
    throw new Error(
      `LLM_MODE=${settings.mode} com o provedor ${settings.provider} precisa de ${PROVIDERS[settings.provider].keyVar}. ` +
        `Provedores: ${options}; escolha com LLM_PROVIDER.`,
    );
  }
  const live = CLIENTS[settings.provider]({ apiKey: settings.apiKey, model: settings.model });
  return settings.mode === "live" ? live : recordingClient(live, settings.fixturesDir, settings.model);
}

export function llmFromEnv(env: NodeJS.ProcessEnv = process.env): LlmClient {
  return llmFromSettings(settingsFromEnv(env));
}

export type { LlmClient, LlmRequest, LlmResponse } from "./client.js";
