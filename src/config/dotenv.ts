// O .env da raiz, lido na partida da app (o README manda copiar o
// .env.example; até a fase 5, ninguém lia o arquivo). O ambiente manda: uma
// variável já definida no shell ou no CI nunca é trocada pelo arquivo. O
// harness em Python lê o mesmo arquivo com as mesmas regras
// (evals/harness/dotenv.py), e um teste confere os dois.
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

/** Carrega as variáveis do arquivo que ainda não estão no ambiente e devolve só os nomes delas, nunca os valores. */
export function loadDotEnv(file = ".env", env: NodeJS.ProcessEnv = process.env): string[] {
  if (!existsSync(file)) return [];
  const loaded: string[] = [];
  for (const [key, value] of Object.entries(parseEnv(readFileSync(file, "utf8")))) {
    if (env[key] !== undefined || value === undefined) continue;
    env[key] = value;
    loaded.push(key);
  }
  return loaded;
}
