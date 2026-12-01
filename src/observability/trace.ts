// Um trace por chamada de POST /triage: o que aconteceu, quanto custou e
// quanto demorou. Guarda metadados, nunca o texto do relato: relato de bug
// carrega e-mail, nome de cliente e print de tela, e um trace vive mais que
// o bug. A fase 5 soma os traces no eval e no scorecard.
import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";

/** O desfecho de uma chamada; a resposta de erro da API traz o mesmo valor em `code`. */
export const OUTCOMES = ["ok", "invalid", "over_budget", "contract", "llm_auth", "error"] as const;
export type Outcome = (typeof OUTCOMES)[number];

export interface Trace {
  traceId: string;
  at: string;
  outcome: Outcome;
  status: number;
  latencyMs: number;
  /** O cliente de LLM ligado: anthropic, openai, recorded, recording(...). */
  llm: string;
  /** O modelo que respondeu; null quando nenhuma resposta chegou. */
  model: string | null;
  attempts: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number | null;
  flags: string[];
  severity: string | null;
  component: string | null;
  duplicate: boolean;
  /** A causa, nos desfechos que não são ok. */
  error?: string;
}

export interface TraceSink {
  readonly name: string;
  write(trace: Trace): Promise<void>;
}

export const noTraces: TraceSink = { name: "none", write: () => Promise.resolve() };

export function memoryTraces(): TraceSink & { traces: Trace[] } {
  const traces: Trace[] = [];
  return {
    name: "memory",
    traces,
    write(trace) {
      traces.push(trace);
      return Promise.resolve();
    },
  };
}

/** Uma linha JSON por trace, no fim do arquivo. "-" escreve na saída padrão, que é onde um coletor de produção lê. */
export function fileTraces(file: string): TraceSink {
  if (file === "-") {
    return {
      name: "stdout",
      write(trace) {
        process.stdout.write(JSON.stringify(trace) + "\n");
        return Promise.resolve();
      },
    };
  }
  return {
    name: `file(${file})`,
    async write(trace) {
      await mkdir(path.dirname(file), { recursive: true });
      await appendFile(file, JSON.stringify(trace) + "\n", "utf8");
    },
  };
}

export function tracesFromEnv(env: NodeJS.ProcessEnv = process.env): TraceSink {
  return env.TRACE_FILE ? fileTraces(env.TRACE_FILE) : noTraces;
}
