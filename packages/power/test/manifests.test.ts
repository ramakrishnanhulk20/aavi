// Covers the field values in Requirement 1.1 to 1.7 and the two git rules for dist.
// It does not check that the manifests pass the Agent Plugins schema, that the bundle runs,
// or that the bundle is current. Other tests cover those.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const powerDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = join(powerDir, "..", "..");

function readJson(name: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(powerDir, name), "utf8")) as Record<string, unknown>;
}

function hasKeyNamedEnv(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasKeyNamedEnv);
  if (value !== null && typeof value === "object") {
    return Object.entries(value).some(([key, inner]) => key === "env" || hasKeyNamedEnv(inner));
  }
  return false;
}

const pkg = readJson("package.json");
const plugin = readJson("plugin.json");
const mcp = readJson("mcp.json");

describe("package.json", () => {
  it("has the name, version, private and type from Req 1.1", () => {
    expect(pkg.name).toBe("@aavi/power");
    expect(pkg.version).toBe("0.1.0");
    expect(pkg.private).toBe(true);
    expect(pkg.type).toBe("module");
  });

  it("requires Node 22 or newer (Req 1.7)", () => {
    expect((pkg.engines as Record<string, string>).node).toBe(">=22");
  });

  it("pins every dependency to an exact version with no range (Req 1.6)", () => {
    const sections = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];
    let count = 0;
    for (const section of sections) {
      const deps = (pkg[section] ?? {}) as Record<string, string>;
      for (const [name, version] of Object.entries(deps)) {
        count += 1;
        expect(version, `${section}.${name}`).toMatch(/^\d+\.\d+\.\d+$/);
        expect(version, `${section}.${name}`).not.toMatch(/[\^~<>=*x| ]/);
      }
    }
    expect(count).toBeGreaterThan(0);
  });

  it("pins the MCP SDK to 1.32.2 (Req 1.6)", () => {
    const all = {
      ...(pkg.dependencies as Record<string, string> | undefined),
      ...(pkg.devDependencies as Record<string, string> | undefined),
    };
    expect(all["@modelcontextprotocol/sdk"]).toBe("1.32.2");
  });
});

describe("plugin.json", () => {
  it("has the identity fields from Req 1.2", () => {
    expect(plugin.$schema).toBe("https://agent-plugins.org/schemas/1.0.0/plugin.schema.json");
    expect(plugin.name).toBe("aavi");
    expect(plugin.version).toBe("0.1.0");
    expect(plugin.author).toEqual({ name: "Aavi" });
    expect(plugin.license).toBe("MIT");
    expect(plugin.homepage).toBe("https://aavi.vercel.app");
    expect(plugin.repository).toBe("https://github.com/ramakrishnanhulk20/aavi");
  });

  it("has a one-sentence description", () => {
    const description = plugin.description;
    expect(typeof description).toBe("string");
    const text = description as string;
    expect(text.length).toBeGreaterThan(0);
    expect(text.trim().endsWith(".")).toBe(true);
    expect(text.trim().slice(0, -1)).not.toMatch(/[.!?]/);
  });

  it("lists the keywords from Req 1.3 in order", () => {
    expect(plugin.keywords).toEqual([
      "lead pipe",
      "lead service line",
      "water line",
      "tap water",
      "lead",
      "drinking water",
      "utility",
      "EPA",
    ]);
  });
});

describe("mcp.json", () => {
  it("has the schema and exactly one stdio server named aavi (Req 1.4)", () => {
    expect(mcp.$schema).toBe("https://agent-plugins.org/schemas/1.0.0/mcp.schema.json");
    const servers = mcp.mcpServers as Record<string, unknown>;
    expect(Object.keys(servers)).toEqual(["aavi"]);
    expect(servers.aavi).toEqual({
      type: "stdio",
      command: "node",
      args: ["${PLUGIN_ROOT}/dist/server.mjs"],
    });
  });
});

describe("no env key (Req 1.5)", () => {
  it.each([
    ["package.json", pkg],
    ["plugin.json", plugin],
    ["mcp.json", mcp],
  ])("%s has no key named env at any depth", (_name, value) => {
    expect(hasKeyNamedEnv(value)).toBe(false);
  });
});

describe("git rules for the committed bundle", () => {
  it("root .gitignore re-includes packages/power/dist/ after the dist/ line", () => {
    const lines = readFileSync(join(repoRoot, ".gitignore"), "utf8")
      .split(/\r?\n/)
      .map((line) => line.trim());
    const ignoreAt = lines.indexOf("dist/");
    const keepAt = lines.indexOf("!packages/power/dist/");
    expect(ignoreAt).toBeGreaterThanOrEqual(0);
    expect(keepAt).toBeGreaterThan(ignoreAt);
  });

  it(".gitattributes marks the bundle as not text", () => {
    const lines = readFileSync(join(repoRoot, ".gitattributes"), "utf8")
      .split(/\r?\n/)
      .map((line) => line.trim());
    expect(lines).toContain("packages/power/dist/* -text");
  });
});
