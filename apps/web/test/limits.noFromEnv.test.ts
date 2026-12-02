// Covers one source search over apps/web/src for the banned store constructor. It does
// not cover how the client is built instead (see env.reads.property.test.ts).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../src", import.meta.url));

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? sourceFiles(path) : [path];
  });
}

describe("store client construction", () => {
  it("never calls Redis.fromEnv in apps/web/src", () => {
    const files = sourceFiles(SRC);
    expect(files.length).toBeGreaterThan(0);
    const hits = files.filter((file) => readFileSync(file, "utf8").includes("Redis.fromEnv"));
    expect(hits).toEqual([]);
  });
});
