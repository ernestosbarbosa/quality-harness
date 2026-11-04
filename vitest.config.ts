import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
    // Os testes nunca falam com a API de verdade: o modo gravado é o padrão.
    env: { LLM_MODE: "recorded" },
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      // Só o que não tem lógica própria fica de fora: o bootstrap do servidor
      // e o arquivo que declara a interface do cliente. Nada mais.
      exclude: ["src/index.ts", "src/llm/client.ts"],
      reporter: ["text", "json-summary"],
      // Gate de cobertura (fase 1): vale por arquivo, para um arquivo novo sem
      // teste não se esconder atrás da média. O CI e o pre-push falham abaixo
      // disto, dizendo o arquivo e a métrica.
      thresholds: {
        perFile: true,
        statements: 90,
        branches: 85,
        functions: 90,
        lines: 90,
      },
    },
  },
});
