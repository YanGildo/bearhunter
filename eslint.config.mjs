// Fast lint tier (sem informação de tipos). As regras que precisam do type checker
// ficam em eslint.typed.config.mjs, num script separado (npm run lint:typed).
//
// Origem: vibe-coding-toolkit templates/eslint (revisão 21b71b6), adaptado ao BearHunter:
//   - app no navegador (src/), scripts Node (scripts/, configs), Cloudflare Functions (functions/, proxy/)
//   - fronteira de arquitetura do CLAUDE.md: UI (src/ui, src/pages) nunca importa de src/adapters/
//   - "cliente de dados" = Supabase (src/services/supabase.ts, export `supabase`)
//   - não existe adaptador de log no projeto: nenhum arquivo é liberado de quality/no-direct-console
import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import { createTypeScriptImportResolver } from "eslint-import-resolver-typescript";
import importX from "eslint-plugin-import-x";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

import quality from "./eslint-rules/index.cjs";

const testFiles = [
  "**/*{.,-}{test,spec}.{js,jsx,ts,tsx,mjs,cjs,mts,cts}",
  "**/{__tests__,__mocks__,fixtures,mocks}/**/*.{js,jsx,ts,tsx,mjs,cjs,mts,cts}",
];

export default defineConfig([
  {
    languageOptions: {
      parserOptions: { tsconfigRootDir: import.meta.dirname },
      // o app roda no navegador (inclui Web Worker do relógio e IndexedDB)
      globals: { ...globals.browser },
    },
  },
  {
    // scripts Node: teste de fumaça, configs, verificação das regras
    files: ["scripts/**/*.{js,mjs,cjs}", "*.config.{js,mjs,cjs,ts}", "eslint.typed.config.mjs"],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    // Cloudflare Pages Functions / Worker do proxy: runtime de service worker (Request, Response, fetch…)
    files: ["functions/**/*.js", "proxy/**/*.js"],
    languageOptions: { globals: { ...globals.serviceworker } },
  },
  js.configs.recommended,
  ...tseslint.configs.strict,

  // React: só a regra de dependências dos hooks (o código já referencia ela num
  // eslint-disable). Nada do preset inteiro.
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/exhaustive-deps": "warn", // linha de base: 2
    },
  },

  // Linha de base medida em 2026-10-31 (npm run lint). Regra com violações começa em
  // "warn" com a contagem ao lado; volta para "error" quando a contagem zerar.
  {
    rules: {
      "@typescript-eslint/no-non-null-assertion": "warn", // linha de base: 26
      "@typescript-eslint/no-dynamic-delete": "warn", // linha de base: 15
      "@typescript-eslint/no-explicit-any": "warn", // linha de base: 1 (vite.config.ts)
    },
  },

  {
    plugins: { "import-x": importX, "import-x-debt": importX },
    settings: {
      "import-x/resolver-next": [createTypeScriptImportResolver()],
    },
    rules: {
      "import-x/no-unresolved": "error",
      "import-x/no-duplicates": "error",
      // linha de base: 2 (src/pages/Settings.tsx, src/ui/Header.tsx)
      "import-x-debt/no-restricted-paths": [
        "warn",
        {
          zones: [
            {
              target: ["./src/ui/**/*", "./src/pages/**/*"],
              from: "./src/adapters/**/*",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/**/*.{js,jsx,ts,tsx,mjs,cjs,mts,cts}"],
    plugins: { quality },
    rules: {
      "no-empty": ["error", { allowEmptyCatch: true }],
      "no-var": "error",
      "prefer-const": "warn", // linha de base: 1
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      // Orçamento de tamanho/complexidade: sempre "warn" (conversa sobre fatoração, não portão).
      complexity: ["warn", 12], // linha de base: 49
      "max-depth": ["warn", 4], // linha de base: 0
      "max-statements": ["warn", 20], // linha de base: 20
      "max-params": ["warn", 4], // linha de base: 12
      "max-lines-per-function": [
        "warn", // linha de base: 4
        { max: 150, skipBlankLines: true, skipComments: true },
      ],
      "max-nested-callbacks": ["warn", 3], // linha de base: 1
      "quality/max-lines": ["warn", { max: 350 }], // linha de base: 8 arquivos
      "quality/no-direct-console": [
        "warn", // linha de base: 4
        { logger: "um helper de log do projeto (ainda não existe)" },
      ],
      "quality/no-direct-data-access": [
        "warn", // linha de base: 1 (src/pages/Admin.tsx)
        {
          modules: ["@/services/supabase"],
          bindings: ["supabase"],
          layers: ["/src/pages/", "/src/ui/"],
          extensions: [".tsx"],
        },
      ],
    },
  },
  {
    files: testFiles,
    plugins: { quality },
    rules: {
      "quality/max-lines": ["warn", { max: 350, includeTests: true }],
    },
  },
  {
    files: testFiles,
    rules: {
      "max-statements": "off",
      "max-lines-per-function": "off",
      "max-nested-callbacks": "off",
      "import-x/no-restricted-paths": "off",
      "import-x-debt/no-restricted-paths": "off",
    },
  },
  {
    files: ["eslint-rules/**/*.cjs"],
    languageOptions: {
      sourceType: "commonjs",
      globals: { module: "readonly", require: "readonly" },
    },
    rules: {
      "@typescript-eslint/no-require-imports": "off",
    },
  },
  globalIgnores([
    ".claude/**",
    "node_modules/**",
    "dist/**",
    "build/**",
    "coverage/**",
    "public/**",
    "**/*.tsbuildinfo",
    "package-lock.json",
    "src/generated/**",
  ]),
]);
