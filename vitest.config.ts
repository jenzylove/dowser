import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["replay/engine/test/**/*.test.ts", "keeper/test/**/*.test.ts"] },
});
