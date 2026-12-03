// Scans the source text of every apps/web file that imports pg (skipping node_modules, .next and test).
// It does not run any client, does not check what storeSettings returns (see storeSettings.test.ts),
// and does not follow a client built in another file or through an alias of the pg import.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SKIP = new Set(["node_modules", ".next", "test"]);
const EXTENSIONS = /\.(ts|tsx|js|mjs|cjs|mts|cts)$/;
const IMPORTS_PG = /from\s*['"]pg['"]|require\(\s*['"]pg['"]\s*\)|import\s*['"]pg['"]/;
const NEW_CLIENT = /\bnew\s+(?:pg\.)?(?:Pool|Client)\s*\(/g;

function sourceFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP.has(entry.name)) found.push(...sourceFiles(join(dir, entry.name)));
    } else if (EXTENSIONS.test(entry.name)) {
      found.push(join(dir, entry.name));
    }
  }
  return found;
}

// Returns the text between the parentheses that open at `open`.
function argumentText(text: string, open: number): string {
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === "(") depth += 1;
    if (text[i] === ")") {
      depth -= 1;
      if (depth === 0) return text.slice(open + 1, i);
    }
  }
  return text.slice(open + 1);
}

function problems(name: string, text: string): string[] {
  const out: string[] = [];
  for (const match of text.matchAll(NEW_CLIENT)) {
    const arg = argumentText(text, match.index + match[0].length - 1).trim();
    const where = `${name}: ${match[0].trim()}`;
    if (/\bconnectionString\b/.test(arg)) out.push(`${where} is given a connectionString`);
    const direct = /^storeSettings\s*\(/.test(arg);
    const named =
      /^[A-Za-z_$][\w$]*$/.test(arg) &&
      new RegExp(`\\b${arg.replace(/\$/g, "\\$")}\\s*=\\s*storeSettings\\s*\\(`).test(text);
    if (!direct && !named) out.push(`${where} is not built from storeSettings output`);
  }
  return out;
}

const files = sourceFiles(ROOT)
  .map((path) => ({ name: relative(ROOT, path).split(sep).join("/"), text: readFileSync(path, "utf8") }))
  .filter((file) => IMPORTS_PG.test(file.text));

describe("C49: every pg client takes its settings from storeSettings", () => {
  it("finds the four known files that import pg", () => {
    const names = files.map((file) => file.name);
    for (const known of ["src/db.ts", "db/attack.mjs", "db/migrate.mjs", "db/setup.mjs"]) {
      expect(names).toContain(known);
    }
  });

  for (const file of files) {
    it(`${file.name} builds each client from storeSettings, with no connectionString`, () => {
      expect([...file.text.matchAll(NEW_CLIENT)].length).toBeGreaterThan(0);
      expect(problems(file.name, file.text)).toEqual([]);
    });
  }
});
