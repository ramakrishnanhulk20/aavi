import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    setupFiles: ["test/setup.ts"],
    environment: "node",
    watch: false,
    // 1000-run property tests that touch the disk or scan every city take over 5 seconds when files run in parallel.
    testTimeout: 60000,
  },
});
