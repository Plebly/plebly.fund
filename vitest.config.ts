import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "happy-dom",
    setupFiles: ["./src/test-setup.ts"],
    include: ["src/**/*.test.ts"],
    env: {
      // Avoid DNS to live APIs during unit tests.
      VITE_WORKERS_API: "https://api.test",
      // Unset means off. Tests that cover the on-chain pane start with it on.
      VITE_ONCHAIN_PAYMENTS: "1",
    },
  },
});
