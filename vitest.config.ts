import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
    // Os testes nunca falam com a API de verdade: o modo gravado é o padrão.
    env: { LLM_MODE: "recorded" },
  },
});
