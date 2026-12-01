// As gravações são a referência dos testes e dos evals no modo gravado. A
// chave delas não inclui o modelo, então quem garante que a referência é uma
// só é este teste: uma regravação pela metade, com outro provedor ou outro
// modelo, misturaria duas referências sem ninguém ver.
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_FIXTURES_DIR } from "../src/llm/index.js";
import { requestKey, type Recording } from "../src/llm/recorded.js";

const loadRecordings = async (): Promise<{ file: string; recording: Recording }[]> => {
  const files = (await readdir(DEFAULT_FIXTURES_DIR).catch(() => [] as string[])).filter((file) => file.endsWith(".json"));
  return Promise.all(
    files.map(async (file) => ({ file, recording: JSON.parse(await readFile(path.join(DEFAULT_FIXTURES_DIR, file), "utf8")) as Recording })),
  );
};

describe(`gravações em ${DEFAULT_FIXTURES_DIR}`, () => {
  it("vêm todas do mesmo provedor e do mesmo modelo", async () => {
    const origins = [...new Set((await loadRecordings()).map(({ recording }) => `${recording.provider}/${recording.model}`))];
    expect(origins.length, `origens misturadas: ${origins.join(", ")}; regrave tudo com "npm run llm:record"`).toBeLessThanOrEqual(1);
  });

  it("o nome de cada arquivo é a chave da pergunta que ele guarda", async () => {
    const mismatched = (await loadRecordings()).filter(({ file, recording }) => file !== `${requestKey(recording.request)}.json`);
    expect(mismatched.map(({ file }) => file)).toEqual([]);
  });
});
