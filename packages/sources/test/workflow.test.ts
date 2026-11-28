// Covers the shape of the workflow files only. It does not run the workflow,
// does not check that a pinned SHA exists upstream, and does not check what
// the scope check itself decides. The package has no runtime dependencies, so
// the YAML reader below handles only the plain block style these files use.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const workflowDir = join(root, ".github", "workflows");
const scopePath = join(workflowDir, "agent-scope.yml");

type Node = string | Node[] | { [key: string]: Node };
type Line = { indent: number; text: string };

function toLines(source: string): Line[] {
  const lines: Line[] = [];
  for (const raw of source.split(/\r?\n/)) {
    const text = raw.replace(/(^|\s)#.*$/, "").trimEnd();
    if (text.trim() === "") continue;
    lines.push({ indent: raw.length - raw.trimStart().length, text: text.trim() });
  }
  return lines;
}

function parseYaml(source: string): Node {
  const lines = toLines(source);
  let pos = 0;

  const scalar = (value: string): string => value.replace(/^(["'])(.*)\1$/, "$2");

  function block(indent: number): Node {
    return lines[pos].text.startsWith("- ") ? list(indent) : map(indent);
  }

  function list(indent: number): Node[] {
    const out: Node[] = [];
    while (pos < lines.length && lines[pos].indent === indent && lines[pos].text.startsWith("- ")) {
      const rest = lines[pos].text.slice(2);
      if (/^[\w.-]+:(\s|$)/.test(rest)) {
        lines[pos] = { indent: indent + 2, text: rest };
        out.push(map(indent + 2));
      } else {
        out.push(scalar(rest));
        pos++;
      }
    }
    return out;
  }

  function map(indent: number): { [key: string]: Node } {
    const out: { [key: string]: Node } = {};
    while (pos < lines.length && lines[pos].indent === indent && !lines[pos].text.startsWith("- ")) {
      const match = /^([\w.-]+):\s*(.*)$/.exec(lines[pos].text);
      if (!match) throw new Error(`Unreadable line: ${lines[pos].text}`);
      const [, key, value] = match;
      pos++;
      if (value !== "") {
        out[key] = scalar(value);
      } else if (pos < lines.length && lines[pos].indent > indent) {
        out[key] = block(lines[pos].indent);
      } else {
        out[key] = "";
      }
    }
    return out;
  }

  return block(lines[0].indent);
}

const text = readFileSync(scopePath, "utf8");
const doc = parseYaml(text) as { [key: string]: Node };
const jobs = doc.jobs as { [name: string]: { [key: string]: Node } };

function stepsOf(job: string): { [key: string]: Node }[] {
  return jobs[job].steps as { [key: string]: Node }[];
}

function everyNode(node: Node, visit: (key: string, value: Node) => void): void {
  if (Array.isArray(node)) {
    for (const item of node) everyNode(item, visit);
  } else if (typeof node === "object") {
    for (const [key, value] of Object.entries(node)) {
      visit(key, value);
      everyNode(value, visit);
    }
  }
}

describe("agent-scope workflow structure", () => {
  it("defines exactly the jobs agent-scope and tests (18.1)", () => {
    expect(Object.keys(jobs).sort()).toEqual(["agent-scope", "tests"]);
  });

  it("triggers on pull_request with default types and no filters (18.2)", () => {
    expect(doc.on).toEqual({ pull_request: "" });
    expect(text).not.toContain("pull_request_target");
    const keys: string[] = [];
    everyNode(doc, (key) => keys.push(key));
    for (const banned of ["paths", "paths-ignore", "branches", "branches-ignore", "types"]) {
      expect(keys).not.toContain(banned);
    }
  });

  it("sets no if condition on any job or step (18.3)", () => {
    const keys: string[] = [];
    everyNode(doc, (key) => keys.push(key));
    expect(keys).not.toContain("if");
  });

  it("sets top-level permissions to contents read and nothing else raises a scope (18.4, 18.5)", () => {
    expect(doc.permissions).toEqual({ contents: "read" });
    for (const job of Object.values(jobs)) expect(job).not.toHaveProperty("permissions");
  });

  it("holds no secrets or environment (18.5)", () => {
    expect(text).not.toContain("secrets");
    for (const job of Object.values(jobs)) expect(job).not.toHaveProperty("environment");
  });

  it("passes the author through an env variable and a quoted expansion (18.7)", () => {
    const step = stepsOf("agent-scope").find((s) => typeof s.run === "string" && s.run.includes("agent-scope"));
    expect(step).toBeDefined();
    expect(step!.env).toEqual({ PR_AUTHOR: "${{ github.event.pull_request.user.login }}" });
    expect(step!.run).toContain('"$PR_AUTHOR"');
    for (const job of Object.keys(jobs)) {
      for (const s of stepsOf(job)) {
        if (typeof s.run === "string") expect(s.run).not.toContain("${{");
      }
    }
  });

  it("runs no code from pr/ in the agent-scope job (18.8)", () => {
    for (const s of stepsOf("agent-scope")) {
      if (typeof s.run !== "string") continue;
      expect(s["working-directory"]).not.toBe("pr");
      expect(s.run).not.toMatch(/\bcd\s+(\.\/)?pr\b/);
      expect(s.run).not.toMatch(/\b(npm|npx|node)\b[^\n]*(--prefix|-C)\s+(\.\/)?pr\b/);
    }
  });

  it("sets persist-credentials false on every checkout step in both jobs (18.12)", () => {
    const checkouts: { [key: string]: Node }[] = [];
    for (const job of Object.keys(jobs)) {
      for (const s of stepsOf(job)) {
        if (typeof s.uses === "string" && s.uses.startsWith("actions/checkout@")) checkouts.push(s);
      }
    }
    expect(checkouts).toHaveLength(3);
    for (const s of checkouts) {
      expect((s.with as { [key: string]: Node })["persist-credentials"]).toBe("false");
    }
  });
});

describe("workflow action pins", () => {
  const files = readdirSync(workflowDir).filter((f) => /\.ya?ml$/.test(f));

  it("finds at least one workflow file (19.3)", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  for (const file of files) {
    it(`pins every uses entry in ${file} to a 40-character SHA with a version comment (19.1, 19.2, 19.3)`, () => {
      const lines = readFileSync(join(workflowDir, file), "utf8").split(/\r?\n/);
      const uses = lines.filter((l) => /^\s*(-\s+)?uses:/.test(l));
      expect(uses.length).toBeGreaterThan(0);
      for (const line of uses) {
        expect(line).toMatch(/^\s*(-\s+)?uses:\s+[\w.-]+\/[\w./-]+@[0-9a-f]{40}\s+#\s*v?\d+(\.\d+)*\S*\s*$/);
      }
    });
  }
});
