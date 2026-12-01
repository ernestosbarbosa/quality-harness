// Lint como gate. Cada regra abaixo do bloco de testes barra um jeito real de
// um teste "passar" sem provar nada; a lista cresce uma regra por falha.
import js from "@eslint/js";
import vitest from "@vitest/eslint-plugin";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist/**", "coverage/**", "node_modules/**", "fixtures/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ["test/**/*.ts"],
    plugins: { vitest },
    rules: {
      ...vitest.configs.recommended.rules,
      // Teste sem `expect` roda, passa e não verifica nada. É o caso clássico
      // de teste gerado por IA: cobre a linha, não cobre o comportamento.
      // `fc.assert` (fast-check) é uma asserção: roda a propriedade e lança na primeira falha.
      "vitest/expect-expect": ["error", { assertFunctionNames: ["expect", "fc.assert"] }],
      // `.only` esquecido desliga o resto da suíte; `.skip` esconde falha.
      "vitest/no-focused-tests": "error",
      "vitest/no-disabled-tests": "error",
      // Um `it` dentro de outro ou um `describe` vazio não executam nada.
      "vitest/no-identical-title": "error",
      "vitest/valid-expect": "error",
    },
  },
  {
    files: ["eslint.config.js"],
    ...tseslint.configs.disableTypeChecked,
  },
);
