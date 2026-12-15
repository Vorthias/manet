// Wat dit doet: de instellingen voor de codetests van MANET (menu, barcodes, wachtrij, accounts naar Vorth).
// De database heeft eigen tests in tests/ (SQL).

import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  test: { environment: "node", include: ["src/**/*.test.ts"] },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "@data": fileURLToPath(new URL("./data", import.meta.url)),
    },
  },
});
