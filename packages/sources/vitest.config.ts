import { defineConfig } from "vitest/config";

const SLOW_DISK_FILE = "test/gen.failedRun.property.test.ts";

export default defineConfig({
  test: {
    setupFiles: ["test/setup.ts"],
    environment: "node",
    watch: false,
    // 1000-run property tests that touch the disk or scan every city take over 5 seconds when files run in parallel.
    testTimeout: 60000,
    projects: [
      {
        extends: true,
        test: {
          name: "main",
          include: ["test/**/*.test.ts"],
          exclude: [SLOW_DISK_FILE],
          sequence: { groupOrder: 1 },
        },
      },
      {
        // gen.failedRun writes about 10 files per run for 1,000 runs. It timed out only when
        // other files ran at the same time, so it runs alone, after the main group finishes.
        extends: true,
        test: {
          name: "disk-heavy",
          include: [SLOW_DISK_FILE],
          fileParallelism: false,
          sequence: { groupOrder: 2 },
        },
      },
    ],
  },
});
