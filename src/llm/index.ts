import { anthropicClient } from "./anthropic.js";
import type { LlmClient } from "./client.js";
import { recordedClient, recordingClient } from "./recorded.js";

export type LlmMode = "recorded" | "live" | "record";

export const DEFAULT_MODEL = "claude-haiku-5-5";
export const DEFAULT_FIXTURES_DIR = "fixtures/llm";

export interface LlmSettings {
  mode: LlmMode;
  model: string;
  fixturesDir: string;
  apiKey?: string;
}

export function settingsFromEnv(env: NodeJS.ProcessEnv = process.env): LlmSettings {
  const mode = env.LLM_MODE ?? "recorded";
  if (mode !== "recorded" && mode !== "live" && mode !== "record") {
    throw new Error(`LLM_MODE inválido: "${mode}". Use recorded, live ou record.`);
  }
  const settings: LlmSettings = {
    mode,
    model: env.LLM_MODEL ?? DEFAULT_MODEL,
    fixturesDir: env.LLM_FIXTURES_DIR ?? DEFAULT_FIXTURES_DIR,
  };
  if (env.ANTHROPIC_API_KEY) settings.apiKey = env.ANTHROPIC_API_KEY;
  return settings;
}

export function llmFromSettings(settings: LlmSettings): LlmClient {
  if (settings.mode === "recorded") return recordedClient(settings.fixturesDir, settings.model);
  if (!settings.apiKey) throw new Error(`LLM_MODE=${settings.mode} precisa de ANTHROPIC_API_KEY.`);
  const live = anthropicClient({ apiKey: settings.apiKey, model: settings.model });
  return settings.mode === "live" ? live : recordingClient(live, settings.fixturesDir, settings.model);
}

export function llmFromEnv(env: NodeJS.ProcessEnv = process.env): LlmClient {
  return llmFromSettings(settingsFromEnv(env));
}

export type { LlmClient, LlmRequest, LlmResponse } from "./client.js";
