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
      "react-hooks/exhaustive-deps": "error",
    },
  },

  // Linha de base medida em 2026-10-31 (npm run lint). Regra com violações começa em
  // "warn" com a contagem ao lado; volta para "error" quando a contagem zerar.
  {
    rules: {
      "@typescript-eslint/no-non-null-assertion": "error", // nos testes use must() de @/testing/must
      "@typescript-eslint/no-dynamic-delete": "error", // remoção em registros: use dropKey() de @/lib/records
      "@typescript-eslint/no-explicit-any": "error",
    },
  },

  {
    plugins: { "import-x": importX },
    settings: {
      "import-x/resolver-next": [createTypeScriptImportResolver()],
    },
    rules: {
      "import-x/no-unresolved": "error",
      "import-x/no-duplicates": "error",
      // Fronteira do CLAUDE.md: "Componentes de UI nunca importam de src/adapters/" (dívida zerada em 2026-10-31).
      "import-x/no-restricted-paths": [
        "error",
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
      "prefer-const": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      // Orçamento de tamanho/complexidade — AFROUXADO em 2026-10-31 por decisão do dono do projeto
      // (burn-down, opção C). Isto é MUDANÇA DE REGRA, não código mais limpo: os limites antigos eram
      // complexidade 12, instruções 20, parâmetros 4. Arquivos que passam destes limites estão no
      // bloco "teto de não piora" mais abaixo.
      complexity: ["warn", 20],
      "max-depth": ["warn", 4],
      "max-statements": ["warn", 30],
      "max-params": ["warn", 6],
      "max-lines-per-function": [
        "warn",
        { max: 150, skipBlankLines: true, skipComments: true },
      ],
      "max-nested-callbacks": ["warn", 3],
      // Limite de 350 linhas NÃO foi aumentado. Os arquivos abaixo são dívida conhecida (linha de base
      // da própria regra); dividir cada um e tirá-lo da lista (ver docs do toolkit, prompt 09).
      "quality/max-lines": [
        "error",
        {
          max: 350,
          ignore: [
            "src/operators/tracker.ts", // 653 linhas
            "src/pages/Analysis.tsx", // 392
            "src/desk/runner.ts", // 373
            "src/ui/PresetModal.tsx", // 373
            "src/desk/engine.ts", // 355
          ],
        },
      ],
      "quality/no-direct-console": [
        "error",
        { logger: "log.warn()/log.error() de @/services/log" },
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
    // o adaptador de log é o único lugar que pode usar console. Fica DEPOIS do bloco que liga a regra.
    files: ["src/services/log.ts"],
    rules: { "quality/no-direct-console": "off" },
  },
  // ---- Teto de não piora (burn-down opção C, 2026-10-31) ----
  // Cada arquivo abaixo tem hoje uma função acima do limite geral. O teto é o pior valor atual
  // daquele arquivo: ele não pode piorar. Ao refatorar, baixe o número ou apague a linha.
  { files: ["src/analysis/score.ts"], rules: {"complexity": ["warn", 50], "max-statements": ["warn", 32]} },
  { files: ["src/collector/alerting.ts"], rules: {"complexity": ["warn", 36], "max-statements": ["warn", 33], "max-params": ["warn", 8]} },
  { files: ["src/collector/collector.ts"], rules: {"complexity": ["warn", 38], "max-statements": ["warn", 52]} },
  { files: ["src/collector/universeRules.ts"], rules: {"complexity": ["warn", 21]} },
  { files: ["src/desk/engine.ts"], rules: {"complexity": ["warn", 27], "max-params": ["warn", 7]} },
  { files: ["src/desk/runner.ts"], rules: {"max-statements": ["warn", 31]} },
  { files: ["src/domain/engine.ts"], rules: {"max-statements": ["warn", 60], "complexity": ["warn", 59]} },
  { files: ["src/operators/crossWallets.ts"], rules: {"complexity": ["warn", 21]} },
  { files: ["src/operators/parseTx.ts"], rules: {"max-statements": ["warn", 34], "complexity": ["warn", 39]} },
  { files: ["src/operators/tracker.ts"], rules: {"complexity": ["warn", 41], "max-statements": ["warn", 44]} },
  { files: ["src/pages/Analysis.tsx"], rules: {"max-lines-per-function": ["warn", {"max": 179, "skipBlankLines": true, "skipComments": true}], "complexity": ["warn", 45]} },
  { files: ["src/pages/Journal.tsx"], rules: {"max-lines-per-function": ["warn", {"max": 213, "skipBlankLines": true, "skipComments": true}]} },
  { files: ["src/pages/operators/TokensCard.tsx"], rules: {"complexity": ["warn", 27]} },
  { files: ["src/services/cloudSync.ts"], rules: {"complexity": ["warn", 23]} },
  { files: ["src/state/store.ts"], rules: {"complexity": ["warn", 22]} },
  { files: ["src/ui/ControlBar.tsx"], rules: {"max-lines-per-function": ["warn", {"max": 166, "skipBlankLines": true, "skipComments": true}]} },
  { files: ["src/ui/OperatorToaster.tsx"], rules: {"max-nested-callbacks": ["warn", 4]} },
  { files: ["src/ui/PresetModal.tsx"], rules: {"max-lines-per-function": ["warn", {"max": 161, "skipBlankLines": true, "skipComments": true}]} },
  { files: ["src/ui/alerts/AlertsPanel.tsx"], rules: {"complexity": ["warn", 24]} },
  { files: ["src/ui/watchlist/TokenCard.tsx"], rules: {"complexity": ["warn", 43]} },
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
