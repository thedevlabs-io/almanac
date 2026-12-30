import js from "@eslint/js";
import tseslint from "typescript-eslint";

const browser = ["window", "document", "CSS", "FormData", "acquireVsCodeApi"];

export default tseslint.config(
  // The fixture is released 1.x code, kept exactly as it was built.
  { ignores: ["dist/**", "node_modules/**", "test/fixtures/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["scripts/**/*.mjs"],
    languageOptions: { globals: { console: "readonly", process: "readonly", setTimeout: "readonly", URL: "readonly", Buffer: "readonly", WebSocket: "readonly" } },
  },
  {
    files: ["media/**/*.js"],
    languageOptions: { sourceType: "script", globals: Object.fromEntries(browser.map((name) => [name, "readonly"])) },
  },
  {
    files: ["**/*.ts"],
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      "@typescript-eslint/consistent-type-imports": ["error", { prefer: "type-imports" }],
      eqeqeq: ["error", "always"],
      curly: "error",
    },
  },
  { files: ["src/**/*.ts"], rules: { "no-console": ["error", { allow: ["error"] }] } }
);
