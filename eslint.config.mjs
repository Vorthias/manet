// Wat dit doet: de regels voor de code van MANET. De standaardregels van Next.js, plus: schermen lezen geen
// omgevingsvariabelen zelf, zodat een geheime sleutel nooit in de browser kan komen.

import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { FlatCompat } from "@eslint/eslintrc";

const compat = new FlatCompat({ baseDirectory: dirname(fileURLToPath(import.meta.url)) });

const config = [
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  { ignores: [".next/**", "node_modules/**", "supabase/**", "tests/**", "tools/**", "next-env.d.ts"] },
  {
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  {
    files: ["src/**/*.tsx"],
    rules: {
      "no-restricted-properties": [
        "error",
        {
          object: "process",
          property: "env",
          message: "Lees omgevingsvariabelen via src/lib/env.ts. Zo komt een geheime sleutel nooit in de browser.",
        },
      ],
    },
  },
];

export default config;
