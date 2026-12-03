import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const STEP_TIMEOUT_MS = 300_000;
const MAX_OUTPUT_BYTES = 5 * 1024 * 1024;
const TAIL_LINES = 60;
const KEY_RULE = /^[a-z][a-z0-9-]*$/;
const SPEC_PATH = /packages[\\/]sources[\\/]sources[\\/]([^\\/\s"',;]+)\.json/g;
const UNKNOWN_SOURCE_HINT =
  "hint: add the spec's JSON file to packages/sources/sources and run npm run fingerprint -- <key>";

function collectStrings(value, out) {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const v of value) collectStrings(v, out);
  else if (value && typeof value === "object") {
    for (const v of Object.values(value)) collectStrings(v, out);
  }
}

// The existence check reads the directory from the repository root, never from the event's path.
export function findAcceptedKeys(event, repoRoot) {
  const strings = [];
  collectStrings(event, strings);
  let present;
  try {
    present = new Set(readdirSync(join(repoRoot, "packages", "sources", "sources")));
  } catch {
    return [];
  }
  const keys = [];
  for (const text of strings) {
    for (const match of text.matchAll(SPEC_PATH)) {
      const key = match[1];
      if (!KEY_RULE.test(key)) continue;
      if (!present.has(`${key}.json`)) continue;
      if (!keys.includes(key)) keys.push(key);
    }
  }
  return keys;
}

function killTree(child, platform) {
  try {
    if (platform === "win32") {
      spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], {
        stdio: "ignore",
        windowsHide: true,
      });
    } else {
      process.kill(-child.pid, "SIGKILL");
    }
  } catch {
    try {
      child.kill("SIGKILL");
    } catch {
      // The process is already gone.
    }
  }
}

// A runner takes { name, args, cwd } where args are fixed words plus the accepted key.
// Windows needs a shell because npm is npm.cmd there. The shell text is those words joined.
export function makeRunner(platform) {
  const windows = platform === "win32";
  return function runStep(step) {
    return new Promise((resolveRun) => {
      let child;
      try {
        child = windows
          ? spawn(["npm", ...step.args].join(" "), {
              cwd: step.cwd,
              shell: true,
              env: process.env,
              windowsHide: true,
            })
          : spawn("npm", step.args, {
              cwd: step.cwd,
              env: process.env,
              detached: true,
            });
      } catch {
        resolveRun({ code: 1, output: "could not start the step", timedOut: false });
        return;
      }
      let chunks = [];
      let size = 0;
      let timedOut = false;
      let settled = false;
      const keep = (chunk) => {
        chunks.push(chunk);
        size += chunk.length;
        while (size > MAX_OUTPUT_BYTES && chunks.length > 1) {
          size -= chunks.shift().length;
        }
        if (size > MAX_OUTPUT_BYTES) {
          const only = chunks[0].subarray(chunks[0].length - MAX_OUTPUT_BYTES);
          chunks = [only];
          size = only.length;
        }
      };
      child.stdout.on("data", keep);
      child.stderr.on("data", keep);
      const timer = setTimeout(() => {
        timedOut = true;
        killTree(child, platform);
      }, STEP_TIMEOUT_MS);
      const finish = (code) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolveRun({
          code: timedOut ? 1 : code ?? 1,
          output: Buffer.concat(chunks).toString("utf8"),
          timedOut,
        });
      };
      child.on("error", () => finish(1));
      child.on("close", (code) => finish(code));
    });
  };
}

function scrub(text, secret) {
  if (!secret) return text;
  // Removing one copy can join the text around it into a new copy, so repeat until none is left.
  let out = text;
  while (out.includes(secret)) out = out.split(secret).join("");
  return out;
}

function lastLines(text, count) {
  const lines = text.replace(/\r\n/g, "\n").replace(/\n+$/, "").split("\n");
  return lines.slice(-count).join("\n");
}

function failure(step, result, secret, extra) {
  const parts = [`step: ${step}`];
  if (result.timedOut) parts.push("timeout");
  if (extra) parts.push(extra);
  parts.push(lastLines(scrub(result.output ?? "", secret), TAIL_LINES));
  return parts.join("\n") + "\n";
}

// Returns { ok: true, report } or { ok: false, message }. Build and test can be skipped so that
// several keys share one build and one test run.
export async function runGateForKey(
  key,
  repoRoot,
  runStep,
  options = {},
  env = process.env
) {
  const { build = true, test = true } = options;
  const secret = env.SOCRATA_APP_TOKEN;
  if (build) {
    const r = await runStep({ name: "build", args: ["run", "build"], cwd: repoRoot });
    if (r.timedOut || r.code !== 0) {
      return { ok: false, message: failure("build", r, secret) };
    }
  }
  const g = await runStep({
    name: "gate",
    args: ["run", "gate", "--", key],
    cwd: repoRoot,
  });
  if (g.timedOut || g.code !== 0) {
    const hint = (g.output ?? "").includes("error: unknown-source")
      ? UNKNOWN_SOURCE_HINT
      : undefined;
    return { ok: false, message: failure("gate", g, secret, hint) };
  }
  if (test) {
    const t = await runStep({ name: "test", args: ["test"], cwd: repoRoot });
    if (t.timedOut || t.code !== 0) {
      return { ok: false, message: failure("test", t, secret) };
    }
  }
  return { ok: true, report: scrub(g.output ?? "", secret) };
}

function isEntryPoint() {
  try {
    return resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
}

const LINE_LIMIT = 200;

function cutLine(line) {
  return line.length > LINE_LIMIT ? `${line.slice(0, LINE_LIMIT)}...[cut]` : line;
}

// The running report has no body. The final report always has the blank line, even with no body.
function formatReport(head, body, secret) {
  const text =
    scrub(head.join("\n"), secret) + "\n" + (body === null ? "" : "\n" + scrub(body, secret));
  const cut = text.split("\n").map(cutLine).join("\n");
  // Cutting can leave a piece that joins into the secret with its neighbour, so scrub again.
  return scrub(cut, secret);
}

// The temporary file is renamed over the report so a reader never sees half a file.
function writeReport(repoRoot, text) {
  const dir = join(repoRoot, ".city-gate");
  const tmp = join(dir, "report.txt.tmp");
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(tmp, text, "utf8");
    renameSync(tmp, join(dir, "report.txt"));
    return true;
  } catch {
    try {
      rmSync(tmp, { force: true });
    } catch {
      // Nothing more can be done about the leftover file.
    }
    return false;
  }
}

function stepFromMessage(message) {
  const m = /^step: (\S+)/.exec(message);
  return m ? m[1] : "gate";
}

export async function runHookEvent(eventText, repoRoot, runStep, env, now) {
  const secret = env?.SOCRATA_APP_TOKEN;
  let keys = [];
  try {
    keys = findAcceptedKeys(JSON.parse(eventText), repoRoot);
  } catch {
    keys = [];
  }
  const keysLine = `keys: ${keys.length ? keys.join(" ") : "none"}`;
  const startHead = ["city gate: running", `time: ${now().toISOString()}`, keysLine];
  writeReport(repoRoot, formatReport(startHead, null, secret));

  const hashes = [];
  for (const key of keys) {
    try {
      const bytes = readFileSync(join(repoRoot, "packages", "sources", "sources", `${key}.json`));
      hashes.push(`spec sha256 ${key}: ${createHash("sha256").update(bytes).digest("hex")}`);
    } catch {
      // A file that cannot be read gets no hash line.
    }
  }

  let code = 0;
  let stdout = "";
  let stderr = "";
  let status = keys.length === 0 ? "city gate: nothing gated" : "city gate: pass";
  let body = "";
  const reports = [];
  for (let i = 0; i < keys.length; i += 1) {
    const result = await runGateForKey(
      keys[i],
      repoRoot,
      runStep,
      { build: i === 0, test: i === keys.length - 1 },
      env
    );
    if (!result.ok) {
      code = 1;
      stderr = result.message;
      status = `city gate: fail ${stepFromMessage(result.message)}`;
      body = result.message;
      break;
    }
    reports.push(result.report);
  }
  if (code === 0 && keys.length > 0) {
    stdout = reports.join("\n");
    body = stdout;
  }

  const endHead = [status, `time: ${now().toISOString()}`, keysLine, ...hashes];
  if (!writeReport(repoRoot, formatReport(endHead, body, secret))) {
    return { code: 1, stdout: "", stderr: "report: not written" };
  }
  return { code, stdout, stderr };
}

async function main() {
  let eventText = "";
  try {
    eventText = readFileSync(0, "utf8");
  } catch {
    eventText = "";
  }
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
  const result = await runHookEvent(
    eventText,
    repoRoot,
    makeRunner(process.platform),
    process.env,
    () => new Date()
  );
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  process.exit(result.code);
}

if (isEntryPoint()) {
  await main();
}
