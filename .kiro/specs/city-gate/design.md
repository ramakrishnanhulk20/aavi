# Design Document

## Overview

This design adds two scripts to `@aavi/sources` (`gate` and `prove`), one hook that runs the gate on every save of a source spec, and one shared table of public test buildings. No engine file changes behavior. One engine export is added so the gate can read the same key rule the classifier already uses. The package version becomes 0.7.0.

Today, `scripts/crosscheck.ts` already prints per-group lines and totals for one source, and `scripts/record-fixtures.ts` already holds a `BUILDINGS` table of public addresses. The gate and the buildings file both grow out of this existing code instead of duplicating it:

- `gate.ts` is a new script, built on the same primitives as `crosscheck.ts` and `census.ts`: `resolveSource`, `queryCount`, `queryPartGroups`, `classifyRecord`, `SEVERITY_ORDER`. It adds one thing none of the existing scripts need: a per-value breakdown of what the source actually sent today, marked `unlisted` or `not seen` against the spec's own class maps.
- `prove.ts` is a new script that runs `lookup`, `census` and the crosscheck summary for every registered source in one pass, the way a person would today by running `lookup`, `census` and `crosscheck` nine times by hand.
- `scripts/buildings.ts` lifts the `BUILDINGS` table out of `record-fixtures.ts` into its own file, adds a ninth entry for Detroit, and exports one join function. `record-fixtures.ts` imports it instead of declaring its own copy, and both `gate.ts`'s sibling `prove.ts` reads from the same file.
- `.kiro/hooks/city-gate.json` and `.kiro/hooks/scripts/city-gate.mjs` follow the same two-file shape as the existing `block-em-dash.json` / `block-em-dash.mjs` pair: a small JSON hook description and a Node script with no dependency on the TypeScript build, read from standard input and run with `node`. The hook file holds two hooks. The first runs the script. The second is an agent hook that has the agent read the report the script wrote.

### Measured facts

- `npm run build` takes about 1 second and `npm test` takes about 69 seconds for 1,114 tests (stated in requirements.md). A 300 second per-step timeout has wide margin. The hook timeout is 960 seconds: three steps at 300 seconds is 900, and the extra 60 seconds lets the script, not Kiro, report a timeout.
- Live findings from Kiro IDE 1.5.37: (1) Kiro never passes a PostFileSave or PostFileCreate command hook's standard output or standard error to the agent, at any exit code, but an agent action's prompt is added to the agent's context after every hook for that save has finished. (2) Kiro reads `timeout` only at the hook level, beside `action`; inside `action` it is dropped and the hook runs with the default 60 seconds. (3) Kiro fires PostFileSave for a file the agent creates as well as one it saves, so a PostFileCreate hook would gate a new spec twice.
- The classifier's key rule (`src/classify.ts`, function `readValue`) already trims text to the four ASCII whitespace characters and turns a safe integer into its decimal text, and already refuses to resolve `constructor` or `__proto__` through `Object.hasOwn`. The gate needs this exact rule, not a re-implementation, so Requirement 4.4 asks for it to be exported.
- `declaredParts(spec)` (`src/parts.ts`) already returns every `Class_Field` in the fixed order: whole line, utility official, utility raise-only, home official, home raise-only. The gate's shape printout and value scan both iterate this list, so they can never disagree with the engine about which fields exist or their order.
- `groupCap(spec)` and `timeoutFor(spec, kind)` (`src/feed.ts`) already give the per-dialect group cap (1,000 ArcGIS, 5,000 Socrata/CKAN) and the per-spec timeout. The gate reuses both, exactly as `crosscheck.ts` does.
- `summarizeGroups` (`scripts/crosscheck.ts`) already turns a list of grouped rows into per-class totals and a more/equal/less breakdown against the whole-line class. The gate's total section calls it directly rather than re-deriving the same arithmetic.
- `specs.ts` validates every bundled spec at module load time (`register` calls `assertValidSpec` on import), which is why Requirement 6.4 asks the gate to load the registry through its own dynamic `import()` inside its own `try`: a validator failure on a changed spec file must become `gate: fail bad-spec`, not an uncaught exception that happens before `main` even runs.

### Design decisions

| # | Decision | Why |
|---|---|---|
| 1 | **One new engine export, `engineKeyFor` in `src/classify.ts`.** It is the existing `readValue` key-derivation logic (trim text to the four ASCII whitespace characters, or the decimal text of a safe integer that is not `-0`), split out and exported, returning the key string or `null`. `readValue` and `classify` call it instead of repeating the logic. Nothing about their external behavior changes. | Requirement 4.4 and C8: the gate must not hold a second copy of the trim rule or the number rule. Requirement 14.7 allows a new export only when it is the sole way to reach this rule, and this is that case. |
| 2 | **The registry loads through a dynamic `import('../src/specs.js')` inside the gate's own `try` block**, never through a static top-level import of `specs.js`. | `specs.ts` throws at module evaluation time when a bundled spec fails validation (Requirement 6.4). A static import would crash the whole script, including its usage and argument handling, before `main` runs. A dynamic import inside a `try` turns that crash into `gate: fail bad-spec` with the `SpecError`'s `field` path, and into a bare `gate: fail bad-spec` for any other throw. |
| 3 | **`gate.ts` takes a `classifyRecord`-shaped classifier and a `queryCount`/`queryPartGroups`-shaped feed as optional arguments to its exported functions**, defaulting to the real engine functions, the same pattern `crosscheck.ts`'s `summarizeGroups` already uses for its classifier argument. | Lets property tests feed synthetic groups and a synthetic registry without a scripted-fetch round trip for every case, while the default path used by `main` is the real engine. |
| 4 | **One `GateKind` union, mirrored in `CensusErrorKind` and `CrosscheckFailureKind`'s style.** Feed failures reuse the same four kinds census already uses (`feed-error`, `bad-json`, `transport-limit`, `bad-count`) plus `too-many-groups`, and the gate adds its own `unknown-source`, `bad-spec`, `count-mismatch`, `less-severe`. | C3 and C8: one shared vocabulary for "why did the Feed fail," already proven correct by the census and crosscheck tests. |
| 5 | **The value scan builds its own group-reading pass over `queryPartGroups`' reply, independent of `summarizeGroups`.** `summarizeGroups` only tracks per-class totals and the more/equal/less split; it has no idea which raw value produced which line, and the requirements need a line per distinct raw value per field. The gate's own `scanValues(groups, spec)` function builds the per-field, per-value table; the total section still calls `summarizeGroups` for the three totals it needs. | Keeps `summarizeGroups` unchanged (no existing test touches it) and keeps the gate's new logic in one new, independently testable function. |
| 6 | **The Windows shell branch takes a command runner as an injected argument**, `type Runner = (cmd: string, args: readonly string[], opts: RunnerOptions) => Promise<RunResult>`, with a real implementation using `node:child_process` `spawn` and a default export wired in `main`. | Requirement 9.9 and 15.19: tests must drive both the Windows and non-Windows branches without starting a real process. The runner's shape mirrors Node's own `spawn(command, args, options)` closely enough that the real implementation is a thin wrapper. |
| 7 | **The hook script is plain Node with no TypeScript and no import from `packages/sources`**, exactly like `block-em-dash.mjs`. Its command-running logic is self-contained, not imported from `dist/scripts/gate.js`, because the three steps it runs (`build`, `gate`, `test`) are npm scripts run as child processes, not library calls. | Matches the existing hook's shape and keeps the hook working even if the package has never been built yet (the first of the three steps it runs is the build itself). |
| 8 | **`buildings.ts` exports a `Building` interface with four string fields (`number`, `typedStreet`, `word`, `tail`) and one function `buildingAddress(b: Building): string`** that joins `` `${b.number} ${b.typedStreet}, ${b.tail}` ``. `record-fixtures.ts`'s own `addressCheck` keeps using `b.number` and `b.word` directly; only the join for the Geocoder call moves to the shared function. | Requirement 11.4 and 11.10: one join function, and no file under `scripts/` holds a full address as one string literal. The existing `addressCheck` regex already treats number and word apart, so it needs no change beyond reading from the shared table. |
| 9 | **Detroit's entry in `buildings.ts` is real data (2 Woodward Ave, Detroit, MI 48226) but `record-fixtures.ts` keeps refusing the key `detroit`** via its own explicit check, not by Detroit being absent from the table. | Requirement 11.6 asks for the Recorder to still refuse Detroit by name, now that the table holds all nine keys for the Prove_Command's sake (Requirement 13.8 needs every registered key present). |
| 10 | **The script reports through a file, and a second hook makes the agent read it.** The command hook writes `.city-gate/report.txt`. The agent hook `city-gate-report` has a fixed prompt that tells the agent to read the file and show named lines. Standard output and standard error stay as they were, for a person running the script by hand. | Finding 1: Kiro passes no command hook output to the agent, but it does add an agent action's prompt to the agent's context after all hooks for the save have finished, so the file is complete by then. |
| 11 | **Every report write goes to `report.txt.tmp` and is renamed over `report.txt`.** The first write holds `city gate: running`, so a gate that dies or times out inside Kiro leaves a visible marker. | A reader never sees half a file. A stale pass can never be mistaken for the current run, because the prompt checks line 1 and line 3 and the file is replaced at the start of every run. |
| 12 | **One hook only on PostFileSave, with `timeout` 960 at the hook level.** | Findings 2 and 3. |
| 13 | **`runHookEvent(eventText, repoRoot, runStep, env, now)` is the one exported function that does the whole job.** `main` only reads standard input, calls it, writes its `stdout` and `stderr`, and exits with its `code`. The earlier exports `findAcceptedKeys`, `runGateForKey` and `makeRunner` stay. | Tests drive the whole behavior, including the report file, in a temporary folder with a fake runner and a fake clock, and never touch the real repository. |
| 14 | **`prove.ts` never imports `gate.ts` and `gate.ts` never imports `prove.ts`.** Both import the same lower-level pieces (`resolveSource`, `buildings.ts`, `src/index.ts`, `src/feed.ts`, `scripts/crosscheck.ts`'s `summarizeGroups`). | Keeps the two commands independently testable and keeps the dependency graph a DAG with no risk of one script's failure path calling into the other's. |

### Files that change

| File | Change |
|---|---|
| `src/classify.ts` | New exported function `engineKeyFor(raw: unknown): string \| null`. `readValue` calls it. No behavior change. |
| `src/index.ts` | Exports `engineKeyFor`. |
| `scripts/buildings.ts` (new) | `Building`, `BUILDINGS` (nine entries), `buildingAddress`. |
| `scripts/record-fixtures.ts` | Imports `BUILDINGS` and `buildingAddress` from `buildings.ts` instead of declaring its own table. `addressCheck` and `collect` read the shared table. Behavior for the eight existing keys and the Detroit refusal are unchanged. |
| `scripts/gate.ts` (new) | `main`, `resolveShape`, `scanValues`, `GateKind`, exported for tests. |
| `scripts/prove.ts` (new) | `main`, per-source block runner, exported for tests. |
| `package.json` (package) | Scripts `gate` and `prove`. Version 0.7.0. |
| `package.json` (root) | Scripts `gate` and `prove`, each `npm run <name> -w @aavi/sources --`. |
| `package-lock.json` | Workspace version 0.7.0. |
| `.kiro/hooks/city-gate.json` (new) | Two hooks, both `PostFileSave`, same matcher: `city-gate` runs the script (timeout 960 at hook level), `city-gate-report` is an agent hook with the fixed prompt. No `PostFileCreate` hook. |
| `.kiro/hooks/block-em-dash.json` | The `timeout` 10 moves from `action` to the hook level. Nothing else changes. |
| `.kiro/hooks/scripts/city-gate.mjs` (new) | Exports `runHookEvent` and the earlier helpers. Reads the Event from stdin, finds Spec_Paths, runs build/gate/test per key, writes `.city-gate/report.txt`, reports on stdout and stderr. |
| `.kiro/hooks/scripts/city-gate.d.mts` (new) | Declares the exports, including `runHookEvent`. |
| `.gitignore` (root) | Gains `.city-gate/`. |
| `docs/security/threat-model.md` | Gains control C41. |
| `test/gate.test.ts`, `test/gate.property.test.ts` (new) | Unit and property coverage of the gate's report, scan and verdict. |
| `test/prove.test.ts`, `test/prove.property.test.ts` (new) | Unit and property coverage of the proof's blocks and verdict. |
| `test/buildings.test.ts` (new) | The nine-key table matches the registry; the Recorder still refuses Detroit. |
| `test/hooks/cityGate.test.ts`, `test/hooks/cityGate.property.test.ts` (new) | Key extraction, key rule, the injectable runner's two branches, secret scrubbing, timeouts. |
| `test/classify.property.test.ts` | Extended to cover `engineKeyFor` directly (round trip with `readValue`'s own behavior). |
| `test/scan.test.ts` | New assertions: `gate.ts` and `prove.ts` call `classify(` nowhere (joins the existing "no script calls classify(" rule); the privacy scan's `BUILDINGS` reference moves to `scripts/buildings.ts`. |
| `test/privacy.test.ts` | `buildingsAllowedIn` gains `scripts/buildings.ts` as a file allowed to hold every building (it is the one place the full table lives, replacing `record-fixtures.ts` as that allowance). |
| `test/package.test.ts`, `test/census.property.test.ts`, `test/bundle.test.ts` (version assertions) | Expect 0.7.0. |

Nothing outside `packages/sources`, `.kiro/hooks` and this spec changes. No git command is run. No change to `src/feed.ts`, `src/census.ts`, `src/spec.ts`, `src/specs.ts`, `src/answer.ts`, `src/lookup.ts`, `src/address.ts`, `src/confirm.ts`, `src/asof.ts`, `src/where.ts`, `src/quote.ts`, `src/net.ts`, or any dialect file.

### Notes for the owner

- `engineKeyFor` is the one new engine export this feature needs. It is a pure extraction of code that already exists inside `readValue`; `readValue`'s own behavior, and therefore `classify`'s and `classifyRecord`'s, is unchanged.
- The gate never writes a file and never calls the Geocoder. It makes exactly two requests per run: one `queryCount` and one `queryPartGroups`, the same two request shapes `census.ts` and `crosscheck.ts` already make.
- The hook script's three steps run from the repository root with the environment untouched (so `SOCRATA_APP_TOKEN` passes through), and scrub that token's value from anything they print, mirroring `appToken.ts`'s own rule that the token never prints.

## Architecture

```mermaid
flowchart TD
  subgraph gate["scripts/gate.ts"]
    resolve["resolveSource(key)"] --> shape["print shape: dialect, declaredParts, addressPattern, locality keys, asOf kind"]
    shape --> count["feed.ts: queryCount(spec)"]
    shape --> groups["feed.ts: queryPartGroups(spec)"]
    groups --> scan["scanValues(groups, spec): per-field, per-value lines using engineKeyFor and classify"]
    groups --> totals["crosscheck.ts: summarizeGroups(groups, spec)"]
    count --> verdict["compare count vs grouped total, less-severe check -> gate: pass/fail"]
    totals --> verdict
    scan --> verdict
  end
  registry["dynamic import('../src/specs.js'), inside gate's own try"] --> resolve
  engine["src/classify.ts: engineKeyFor, classify, classifyRecord"] --> scan
  engine --> totals

  subgraph prove["scripts/prove.ts"]
    forEach["for each key in Source_Registry order"] --> lookupCall["src/index.ts: lookup(spec, buildingAddress(building))"]
    forEach --> censusCall["src/index.ts: census(spec)"]
    forEach --> feedCount["feed.ts: queryCount(spec)"]
    forEach --> crossCall["crosscheck.ts: summarizeGroups via queryPartGroups(spec)"]
    lookupCall --> blockVerdict["pass/fail per source"]
    censusCall --> blockVerdict
    feedCount --> blockVerdict
    crossCall --> blockVerdict
    blockVerdict --> finalVerdict["m3: pass/fail"]
  end
  buildingsFile["scripts/buildings.ts: BUILDINGS, buildingAddress"] --> prove
  buildingsFile --> recordFixtures["scripts/record-fixtures.ts"]

  subgraph hook["Gate_Hook: city-gate command hook"]
    event["stdin: Event JSON"] --> findKeys["find every Spec_Path, take accepted keys in order of first appearance"]
    findKeys --> running["write .city-gate/report.txt: city gate: running"]
    running --> runSteps["for each key: npm run build, npm run gate -- key, npm test"]
    runSteps --> report["print Gate_Report or failing Step's last 60 lines, scrub SOCRATA_APP_TOKEN"]
    report --> final["replace report.txt with the final report"]
  end
  hookJson[".kiro/hooks/city-gate.json: two PostFileSave hooks"] --> hook
  final --> agentHook["city-gate-report agent hook: prompt tells the agent to read report.txt and show named lines"]
```

Dependency rules that already hold and stay: `net.ts` is the only file that calls `fetch`. `feed.ts` and `geocode.ts` are the only files that call `guardedJson`. `classify.ts` is the only reader of class values, and only `classify.ts` and `census.ts` call `classify(`. New rule: `gate.ts` and `prove.ts` never call `classify(` directly; they read classes only through `classifyRecord` (for `prove.ts`'s per-part printout) and through `scanValues`'s own call into `classify.ts`'s exported `classify` function being the single call site added there, consistent with the existing "only classify.ts and census.ts call classify(" scan rule being updated to also allow `scripts/gate.ts` for this one purpose, OR (chosen) `scanValues` calls `classifyRecord` per group row to get each part's class, exactly as `summarizeGroups` does, and never calls `classify(` directly. This keeps the existing scan rule unchanged.

### Gate command flow

```mermaid
sequenceDiagram
  participant M as gate.ts main
  participant R as resolveSource
  participant Reg as specs.js (dynamic import)
  participant F as feed.ts
  participant C as classify.ts / parts.ts
  participant X as crosscheck.ts
  M->>M: check argv.length === 1, else usage, exit 2
  M->>Reg: await import('../src/specs.js') inside try
  alt import throws SpecError
    Reg-->>M: SpecError with field path
    M-->>M: print gate: fail bad-spec, the path, exit 1
  else import throws any other error
    Reg-->>M: error
    M-->>M: print gate: fail bad-spec, exit 1
  else import succeeds
    Reg-->>M: specFor
    M->>R: resolveSource(key) via the loaded registry
    alt unknown-source
      R-->>M: 'unknown-source'
      M-->>M: print error: unknown-source, exit 1, no network call
    else spec found
      R-->>M: spec
      M->>C: declaredParts(spec), print shape (before any network call)
      M->>F: queryCount(spec)
      M->>F: queryPartGroups(spec)
      alt either Feed call fails or truncates
        F-->>M: failed/truncated outcome
        M-->>M: gate: fail <feed-error|bad-json|transport-limit|bad-count|too-many-groups>, no counts, no value lines
      else both succeed
        F-->>M: count, groups
        M->>C: scanValues(groups, spec) using engineKeyFor
        M->>X: summarizeGroups(groups, spec)
        M-->>M: print value lines, not-seen lines, totals
        M-->>M: compare grouped total vs count -> count-mismatch?
        M-->>M: less-severe rows > 0 -> less-severe?
        M-->>M: else gate: pass (unlisted values only ever warn)
      end
    end
  end
```

### Hook event flow

```mermaid
sequenceDiagram
  participant Hook as city-gate.mjs
  participant FS as repository root
  Hook->>Hook: read stdin, JSON.parse
  alt not valid JSON
    Hook-->>Hook: exit 0, print nothing
  else valid JSON
    Hook->>Hook: walk every string value at any depth, match Spec_Path regex
    Hook->>Hook: for each match, take file name without .json
    Hook->>Hook: keep keys matching ^[a-z][a-z0-9-]*$ that exist as a file in packages/sources/sources/
    Hook->>FS: write report.txt via report.txt.tmp: city gate: running, time, keys
    alt no accepted key
      Hook->>FS: write nothing-gated report
      Hook-->>Hook: exit 0, print nothing
    else one or more accepted keys, first-appearance order
      Hook->>FS: read each spec file, hash its bytes
      loop each accepted key
        Hook->>FS: build Step (bounded 300s)
        alt build fails or times out
          Hook-->>Hook: print Step name, [timeout], last 60 lines, exit 1
        else build passes
          Hook->>FS: gate Step: npm run gate -- <key> (bounded 300s)
          alt gate fails or times out
            Hook-->>Hook: print Step name, hints, last 60 lines (scrubbed), exit 1
          else gate passes
            Hook->>FS: test Step (bounded 300s)
            alt test fails or times out
              Hook-->>Hook: print Step name, last 60 lines (scrubbed), exit 1
            else test passes
              Hook-->>Hook: print Gate_Report (scrubbed), continue to next key
            end
          end
        end
      end
      Hook->>FS: replace report.txt with the final report (pass, or fail with the step name)
      alt final write fails
        Hook-->>Hook: print report: not written to stderr, exit 1
      else final write succeeds
        Hook-->>Hook: exit 0 if every key's three Steps passed
      end
    end
  end
```

## Components and Interfaces

### `src/classify.ts` (new export only)

```ts
// The one function that turns a raw value into the key the reader would look up.
// Returns null when readValue would read unknown without ever consulting the class map
// (not text or a safe integer, or trims/encodes to the empty string).
export function engineKeyFor(raw: unknown): string | null;
```

`readValue` is rewritten to call `engineKeyFor` and then look the result up in the class map; its external behavior (including hasOwn-based prototype safety) is unchanged. No other export of `classify.ts` changes shape.

### `scripts/buildings.ts` (new)

```ts
export interface Building {
  number: string;
  typedStreet: string;
  word: string;
  tail: string;
}

// Nine entries, one per Source_Key: detroit, denver, philadelphia, dallas, stlouis, dc, akron, nys, pittsburgh.
export const BUILDINGS: Readonly<Record<string, Building>>;

// Joins number, typedStreet and tail into the typed address. The only join function; no file
// under scripts/ holds a full address as one string literal.
export function buildingAddress(building: Building): string;
```

`record-fixtures.ts` drops its own `BUILDINGS` constant and imports this one. Its `addressCheck(key)` function is unchanged except that it reads from the imported table. Its `collect` function calls `buildingAddress(building)` in place of the inline template it used for the Geocoder call. The Recorder's explicit `detroit` refusal (`if (spec === 'unknown-source' || !Object.hasOwn(BUILDINGS, key))`, see `recordFixtures`) is replaced by a direct key check (`if (key === 'detroit') return { ok: false, kind: 'unknown-source' }`, checked before the table lookup) so that Detroit's new table entry does not accidentally let the Recorder write Detroit fixtures.

### `scripts/gate.ts` (new)

```ts
export interface Io {
  out: (line: string) => void;
  err: (line: string) => void;
}

export type GateKind =
  | 'unknown-source'
  | 'bad-spec'
  | 'feed-error'
  | 'bad-json'
  | 'transport-limit'
  | 'bad-count'
  | 'too-many-groups'
  | 'count-mismatch'
  | 'less-severe';

export interface ValueLine {
  field: string;
  role: 'wholeLine' | 'utilitySide.official' | 'utilitySide.raiseOnly' | 'homeSide.official' | 'homeSide.raiseOnly';
  raw: unknown;          // printed ASCII-escaped by the same rule scripts/crosscheck.ts uses
  class: Class;
  count: number;
  mark: 'unlisted' | 'blank' | undefined;
}

export interface UnusedKeyLine {
  field: string;
  key: string;
  class: Class;
}

// The one new scan over a source's grouped reply. Builds one ValueLine per distinct raw
// value per declared field, in declaredParts(spec) order, plus one UnusedKeyLine per class
// map key no row holds. Reads classes through classifyRecord, and unlisted-ness through
// engineKeyFor, so it holds no second copy of either rule.
export function scanValues(
  groups: readonly { values: Record<string, unknown>; n: unknown }[],
  spec: SourceSpec,
  classifier?: typeof classifyRecord,
): { values: ValueLine[]; unused: UnusedKeyLine[] } | GateKind;

// Entry point. Resolves the registry itself, inside its own try, so a validator failure on a
// changed spec file becomes gate: fail bad-spec rather than an uncaught exception.
export async function main(
  argv: readonly string[],
  io: Io,
  deps?: Deps,
  loadRegistry?: () => Promise<{ specFor: (key: string) => SourceSpec | undefined }>,
): Promise<number>;
```

`loadRegistry` defaults to `() => import('../src/specs.js')`. Tests replace it with a function that throws a `SpecError` or any other error, without needing a second copy of `specs.ts` on disk, satisfying Requirement 6.4 without coupling the test suite to a real bad spec file on disk.

### `scripts/prove.ts` (new)

```ts
export interface Io {
  out: (line: string) => void;
  err: (line: string) => void;
}

export type BlockFailureKind =
  | 'no-building'
  | 'non-answer'
  | 'census-mismatch'
  | 'less-severe'
  | GateKind; // feed-error, bad-json, transport-limit, bad-count, too-many-groups

export interface BlockResult {
  key: string;
  pass: boolean;
  failureKind?: BlockFailureKind;
}

// Runs one source's block: lookup, census, queryCount, crosscheck summary. Never throws;
// every step's failure is caught and turned into a BlockResult with pass: false.
export async function runBlock(key: string, spec: SourceSpec, io: Io, deps?: Deps): Promise<BlockResult>;

// Entry point. Rejects any argument with a usage line and exit code 2. Iterates specs in
// Source_Registry order. Continues through a failing block so every source is reported.
export async function main(argv: readonly string[], io: Io, deps?: Deps): Promise<number>;
```

### `.kiro/hooks/city-gate.json` (new)

The `timeout` sits beside `action`. Kiro drops a `timeout` inside `action`. The report prompt below is one line in the file.

```json
{
  "version": "v1",
  "hooks": [
    {
      "name": "city-gate",
      "description": "Gates, builds and tests a source spec the agent creates or saves, and writes .city-gate/report.txt",
      "trigger": "PostFileSave",
      "matcher": "packages[\\/]sources[\\/]sources[\\/][^\\/]+\\.json$",
      "action": { "type": "command", "command": "node .kiro/hooks/scripts/city-gate.mjs" },
      "timeout": 960
    },
    {
      "name": "city-gate-report",
      "description": "Has the agent show the city gate report in the chat",
      "trigger": "PostFileSave",
      "matcher": "packages[\\/]sources[\\/]sources[\\/][^\\/]+\\.json$",
      "action": { "type": "agent", "prompt": "<the Report_Prompt text of Requirement 7, criterion 9>" }
    }
  ]
}
```

`.kiro/hooks/block-em-dash.json` keeps its content except that its `timeout` 10 moves from `action` to the hook level.

### `.kiro/hooks/scripts/city-gate.mjs` (new)

```js
// Exported for tests, mirroring block-em-dash.mjs's shape but with an injectable runner
// so a test drives both the Windows shell branch and the non-Windows argument-list branch
// without starting a real npm process.
export function findAcceptedKeys(event, repoRoot) { /* ... */ }
export async function runGateForKey(key, repoRoot, runStep) { /* ... */ }
export function makeRunner(platform) { /* returns the Windows-shell or argument-list runner */ }

// Does everything the entry point does and returns the three results. `now` is a function
// that returns a Date, so tests control the clock. `env` carries SOCRATA_APP_TOKEN.
export async function runHookEvent(eventText, repoRoot, runStep, env, now) {
  /* returns { code, stdout, stderr } */
}
```

`runHookEvent` does these things in order: parse the Event and find the accepted keys; write the running report; read and hash each accepted spec file; run each key's three Steps; build the stdout and stderr text exactly as before; write the final report with the same failure text as its body; return the code. A final-write failure replaces the result with stderr `report: not written` and code 1.

The file's bottom section, run only when invoked directly (mirroring every script's `isEntryPoint()` pattern), reads stdin, calls `runHookEvent` with the real runner from `makeRunner(process.platform)`, `process.env` and the real clock, writes the returned `stdout` and `stderr`, and exits with the returned `code`. It holds no other logic.

`.kiro/hooks/scripts/city-gate.d.mts` declares `runHookEvent(eventText: string, repoRoot: string, runStep: Runner, env: Record<string, string | undefined>, now: () => Date): Promise<{ code: number; stdout: string; stderr: string }>` beside the earlier declarations.

## Data Models

### Gate_Kind set (Requirement 6)

```
unknown-source | bad-spec | feed-error | bad-json | transport-limit | bad-count | too-many-groups | count-mismatch | less-severe
```

Priority order when more than one applies (Requirement 6.7): a Feed failure (`feed-error`, `bad-json`, `transport-limit`, `bad-count`, `too-many-groups`) is reported before `count-mismatch`, which is reported before `less-severe`. `unknown-source` and `bad-spec` can only occur before any Feed call is made, so they never compete with the other kinds.

### ValueLine and UnusedKeyLine (Requirement 4)

A `ValueLine` is built per distinct raw value seen in a `Class_Field`'s grouped column, across all groups, with its row count summed. Its `mark` is:

- `blank` when `engineKeyFor(raw)` would see the value as blank before even reaching the trim/number rule: `raw === null`, or `raw` is a string that is empty after trimming the four ASCII whitespace characters.
- `unlisted` when `engineKeyFor(raw)` returns a non-null key that is not `Object.hasOwn` on the field's class map.
- `undefined` (no mark) when the key is a listed key of the class map.

An `UnusedKeyLine` is built once per class map key (across every declared field) that no `ValueLine` claims, i.e. no row's `engineKeyFor` result equals that key for that field.

### Gate_Report shape (Requirement 2, 4, 5, 6)

```
<dialect>
<one line per declaredParts(spec) entry: field name, role>
<address pattern>
<locality key names>
<record date kind: none | row-field | layer-edit>
<one ValueLine per distinct value per field, in declaredParts order>
<one UnusedKeyLine per unused class map key, after that field's value lines>
rows total <queryCount result>
rows grouped <grouped total>
rows lead <n>
rows galvanized-requiring-replacement <n>
rows unknown <n>
rows non-lead <n>
[rows more-severe <n>]       // only when spec.wholeLine is declared
[rows equal <n>]
[rows less-severe <n>]
[warning: field <name> has <n> unlisted value(s)]   // once per field with an unlisted value
gate: pass
```
or, replacing the tail from the point of failure:
```
gate: fail <Gate_Kind>
[<SpecError.field>]   // bad-spec only, when the thrown error was a SpecError
```

### Report_File (Requirement 9)

Running report, written first:

```
city gate: running
time: <ISO 8601 UTC, run start>
keys: <accepted keys, space-separated> | none
```

Final report, replacing it:

```
city gate: pass | city gate: fail <build|gate|test> | city gate: nothing gated
time: <ISO 8601 UTC, run end>
keys: <accepted keys, space-separated> | none
spec sha256 <key>: <64 lowercase hex>      (one per accepted key, SHA-256 of the file bytes read at run start)

<body>
```

The body is each key's Gate_Report on a pass, exactly the standard error text on a fail, and empty (no line after the blank line) when nothing is gated. Every line longer than 200 characters becomes its first 200 characters plus `...[cut]`. The `SOCRATA_APP_TOKEN` value is removed from every line. Each write goes to `report.txt.tmp` and is renamed over `report.txt`.

### Buildings_Table (Requirement 11)

| key | number | typedStreet | word | tail |
|---|---|---|---|---|
| detroit | 2 | Woodward Ave | WOODWARD | Detroit, MI 48226 |
| denver | 10 | W 14th Ave Pkwy | 14TH | Denver, CO 80204 |
| philadelphia | 1400 | John F Kennedy Blvd | JOHN | Philadelphia, PA 19107 |
| dallas | 1500 | Marilla St | MARILLA | Dallas, TX 75201 |
| stlouis | 1200 | Market St | MARKET | St. Louis, MO 63103 |
| dc | 2000 | 14th St NW | 14TH | Washington, DC 20009 |
| akron | 166 | S High St | HIGH | Akron, OH 44308 |
| nys | 65 | Niagara Sq | NIAGARA | Buffalo, NY 14202 |
| pittsburgh | 414 | Grant St | GRANT | Pittsburgh, PA 15219 |

The eight non-Detroit rows are copied unchanged from today's `record-fixtures.ts`. Detroit's `word` (`WOODWARD`) is chosen to match the existing `addressCheck` pattern's expectations (number, optional one-letter direction, then a word boundary), consistent with the other entries.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system, essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Every seen value appears exactly once with its true class and count

For all lists of grouped rows and all registered specs, `scanValues` SHALL produce exactly one `ValueLine` per distinct raw value that appears in a given `Class_Field`'s column across the groups, whose `class` equals `classifyRecord`'s class for a row holding that value in that field and whose `count` equals the sum of the `n` values of every group holding that value in that field.

**Validates: Requirements 4.1, 4.2, 4.3, 15.2**

### Property 2: Unlisted marks exactly the non-blank, non-own-key values

For all raw values and all class maps, `scanValues` SHALL mark a `ValueLine` `unlisted` if and only if `engineKeyFor(raw)` returns a non-null string that is not `Object.hasOwn` on that field's class map, including values that differ from a class map key only by letter case, an inner space, or a non-breaking space.

**Validates: Requirements 4.5, 4.7, 15.3**

### Property 3: Blank marks exactly null and all-whitespace text, and never doubles as unlisted

For all raw values, `scanValues` SHALL mark a `ValueLine` `blank` if and only if the value is `null` or a string that is empty after trimming space, tab, CR and LF, and a line marked `blank` SHALL never also be marked `unlisted`.

**Validates: Requirements 4.6**

### Property 4: Not-seen marks exactly the class map keys no row holds

For all class maps and all grouped rows, `scanValues` SHALL produce an `UnusedKeyLine` for a class map key if and only if no group's value for that field has `engineKeyFor` equal to that key, and SHALL produce no `UnusedKeyLine` for a key at least one row's value resolves to.

**Validates: Requirements 4.8, 4.9, 15.4**

### Property 5: Printed counts sum to the grouped total, for every field and for the whole report

For all lists of grouped rows, for every `Class_Field`, the sum of that field's `ValueLine` counts SHALL equal the sum of every group's `n`, and the four overall-class totals the gate prints SHALL sum to that same grouped total.

**Validates: Requirements 4.11, 5.2, 5.5, 15.5**

### Property 6: The verdict is pass exactly when no Feed failure, no count mismatch and no less-severe row occurred

For all combinations of a Feed outcome, a row count and a set of grouped rows, `main` SHALL print `gate: pass` and exit 0 if and only if the Feed calls succeeded, the grouped total equals the row count, and every row's `classifyRecord` overall class is at least as severe as the source's own whole-line class (or the source declares no whole-line class). Otherwise it SHALL print `gate: fail <kind>` and exit 1 with the kind chosen by the fixed priority order: a Feed failure kind first, then `count-mismatch`, then `less-severe`.

**Validates: Requirements 3.5, 6.1, 6.2, 6.3, 6.7, 15.6, 15.7**

### Property 7: A report whose only finding is an unlisted value still passes

For all sources whose rows contain at least one `Unlisted_Value` and no other finding, `main` SHALL end with `gate: pass`, because an `Unlisted_Value` reads unknown under C1.

**Validates: Requirements 6.5, 15.8**

### Property 8: The hook finds the accepted key regardless of event shape

For all JSON values that embed a Spec_Path string at any depth, nested inside `tool_input` or not, written with forward slashes or backslashes, alone or beside other path-shaped strings, `findAcceptedKeys` SHALL return the key taken from that Spec_Path's file name whenever that key matches `^[a-z][a-z0-9-]*$` and a file of that name exists in `packages/sources/sources/`, and SHALL return it exactly once per distinct accepted key, in order of first appearance.

**Validates: Requirements 8.2, 8.3, 8.4, 8.7, 15.9**

### Property 9: An event with no accepted key yields silent success

For all JSON values that embed no Spec_Path, and for all inputs that fail to parse as JSON, `findAcceptedKeys` SHALL return an empty list, and the hook's entry point SHALL exit 0 and print nothing.

**Validates: Requirements 8.6, 15.10**

### Property 10: No accepted key ever holds a shell-meaningful character

For all strings accepted as a key (matching `^[a-z][a-z0-9-]*$`), the string SHALL contain none of the characters a POSIX or Windows shell treats specially (space, quote, backtick, `$`, `&`, `|`, `;`, `<`, `>`, `(`, `)`, newline), so that building a shell command from fixed text plus the key introduces no new token or redirection.

**Validates: Requirements 8.5, 10.1, 15.11, 15.20**

### Property 11: The runner receives the right shape on each platform branch

For all accepted keys, when the injected platform is Windows, the real runner SHALL be invoked with a single shell command string equal to fixed text with the key substituted in its one placeholder, and `shell: true`; when the injected platform is not Windows, the real runner SHALL be invoked with the literal program name `npm` (or `npm.cmd`'s non-Windows equivalent), an argument list whose elements are never concatenated into one string, and `shell: false` (or omitted).

**Validates: Requirements 10.1, 15.19**

### Property 12: A matching secret value never appears in the hook's printed output

For all non-empty strings used as `SOCRATA_APP_TOKEN` and all Step output strings that embed that value one or more times, the hook's printed report SHALL contain zero occurrences of the token value.

**Validates: Requirements 10.4, 10.5, 15.12**

### Property 13: The proof marks a source failed exactly when its block has a problem

For all combinations of a lookup outcome, a census total/count pair and a crosscheck less-severe count for the nine registered sources, `runBlock` SHALL return `pass: true` if and only if the lookup is an answer, the census total equals the count, and the crosscheck reports zero rows less severe than the source's own class; otherwise it SHALL return `pass: false` with the matching `failureKind`, and `main` SHALL print `m3: pass` if and only if every block passed.

**Validates: Requirements 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 15.13**

### Property 14: A missing Buildings_Table entry fails that source alone, with no network call

For all subsets of the nine registered keys removed from a test double of the Buildings_Table, `runBlock` for a removed key SHALL return `pass: false` with `failureKind: 'no-building'` and SHALL make no network call for that key, while every other key's block proceeds normally.

**Validates: Requirements 13.8**

### Property 15: The privacy scan finds a planted building anywhere outside its allowed home

For all of the nine public buildings and all file locations outside the locations each building is allowed to appear in (its own city's fixture folder, `scripts/buildings.ts`, test source files, and spec Markdown), planting that building's address text in that location SHALL be reported by the privacy scan as an offending file.

**Validates: Requirements 11.10**

### Property 16: Line 1 of the report always agrees with the exit code

For all sequences of Step outcomes (pass, fail with output, timeout) over all counts of accepted keys from 0 to 3, `runHookEvent` SHALL write a final report whose line 1 is `city gate: pass` or `city gate: nothing gated` if and only if the returned code is 0, and `city gate: fail <step>` naming the first failing Step if and only if the returned code is 1, with a failing-write case that returns code 1 and `report: not written`.

**Validates: Requirements 9.11, 9.13, 9.17, 15.22, 15.26**

### Property 17: Report lines are cut and scrubbed

For all raw text, of any length, and all non-empty token values spliced into Step output, every line of the report SHALL be at most 200 characters plus the `...[cut]` marker, a line cut at 200 SHALL equal the first 200 characters of the original followed by `...[cut]`, and the report SHALL hold zero occurrences of the token.

**Validates: Requirements 9.15, 9.16, 15.24**

## Error Handling

- **Argument errors** (Requirement 1.4, 12.2): wrong argument count prints a usage line to `io.err` and returns exit code 2 before any network call, matching the existing scripts' `USAGE` constant pattern.
- **Unknown source** (Requirement 1.3): `resolveSource` returning `'unknown-source'` prints `error: unknown-source` to `io.err`, exit 1, no network call. This check happens after the registry has loaded successfully; a registry load failure is reported as `bad-spec` instead, per Requirement 6.4's priority (the registry is needed before `resolveSource` can even be called).
- **Registry load failure** (Requirement 6.4): the dynamic `import()` runs inside the gate's own `try`. A thrown `SpecError` prints `gate: fail bad-spec` and the error's `field` path, nothing else from the spec's values. Any other thrown value prints `gate: fail bad-spec` alone. Both exit 1.
- **Feed failures** (Requirement 3.5, 3.6): `queryCount` or `queryPartGroups` returning `failed`, `error`, or `truncated` short-circuits before any value line or count is printed, choosing the Gate_Kind by the existing `failed.reason` mapping census and crosscheck already use (`bad-json`/`bad-shape` to `bad-json`, everything else to `transport-limit`; `error` to `feed-error`; `truncated` to `too-many-groups`). Exit 1.
- **Count mismatch and less-severe** (Requirement 6.2, 6.3): computed only after a full, successful scan, so a value scan is always printed before either of these verdicts can fire. Both exit with code 1.
- **Hook: unparseable or keyless event** (Requirement 8.6): caught at the point of `JSON.parse`, or when `findAcceptedKeys` returns an empty list; the script writes the nothing-gated report, exits 0 and prints nothing.
- **Hook: report write failures** (Requirement 9.17): the running report is written first, and a failure there is not fatal to the run. A failure of the final write prints `report: not written` to standard error and exits 1. A rename that fails removes the `.tmp` file where it can.
- **Hook: report read by the agent** (Requirement 7.9, C41): the report holds raw city values, printed JSON-quoted and ASCII-escaped, and cut at 200 characters per line. The agent hook's prompt tells the agent to treat them as quoted data and to ask the owner before changing a spec after a failure. A report whose line 1 says `running` or `nothing gated`, a missing file, or a line 3 that does not name the saved spec makes the agent tell the owner the gate did not finish for that spec.
- **Hook: a Step fails or times out** (Requirement 9.4, 9.5): the runner's result carries an exit code and captured output (capped at 5 MiB, keeping the tail when cut). On failure or timeout the script stops immediately, prints the Step's name, `timeout` if that was the cause, and the last 60 lines of captured output to `stderr`, with the token scrubbed, then exits 1. It never proceeds to the next Step for that key, but a later key (from a multi-key event) is unaffected only if it is processed as a wholly separate iteration starting fresh; per Requirement 9.1 each key's three Steps run as its own build-gate-test sequence, so a failure on one key's Steps stops that key's sequence and the script's single exit code reflects the first key (in order of first appearance) that failed, per Requirement 2 ("runs the build and the tests once" per event, gating each key once in order).
- **Hook: `error: unknown-source` for an existing spec file** (Requirement 9.7): detected by a text match on the gate Step's captured output when the event's key is known to exist on disk; appends a fixed hint line to `stderr` about adding the import line and registry entry.
- **No default classification anywhere.** Every failure path above ends in a named kind or a bare `gate: fail`/`m3: fail`/usage line; nothing supplies a class in a failure branch (C3), matching the engine's own `CensusError` and `NonAnswer` conventions.

## Testing Strategy

PBT applies to this feature: the gate's scan, the verdict logic, the hook's key search, the key rule, the two runner branches and the proof's per-block verdict are all pure functions over structured input (grouped rows, specs, JSON events, strings) with universal properties that must hold across a wide input space, exactly the shape `summarizeGroups` and `classifyRecord` already have in the existing property suite.

**Library**: `fast-check`, matching every other property test in `packages/sources/test`. Each property test runs with `numRuns: RUNS_HEAVY` (from `test/helpers/propertyConfig.ts`) and is tagged with a comment in the form:

**Feature: city-gate, Property N: <property text>**

**Unit and integration tests** (not properties):

- `gate.test.ts`: the full `Gate_Report` text for a hand-built set of grouped rows against Detroit's real spec (shape lines, value lines, totals, `gate: pass`); usage errors for 0 and 2+ arguments; `unknown-source` for an empty, mismatched-case, and `constructor`-named argument, each with zero fetch calls (using `createFakeFetch`'s call counter); a registry load replaced with a function that throws a `SpecError` and with a function that throws a plain `Error`, each asserting the exact `bad-spec` output; each Feed failure kind via `createFakeFetch`'s scripted faults, as `census.test.ts` and `crosscheck.test.ts` already do; the priority order between a Feed failure and `count-mismatch` (feed error reported) and between `count-mismatch` and `less-severe` (mismatch reported) via directly-constructed scenarios.
- `prove.test.ts`: nine blocks printed in registry order from a scripted fetch that answers every source; one block forced to a non-answer, one to a census mismatch, one to a less-severe row, each asserting that source alone is marked `fail` and the run continues; `m3: pass` only when every block passes.
- `buildings.test.ts`: the table's key set equals `specs.ts`'s registry key set (Requirement 11.9); the Recorder still refuses `detroit` with no file written (Requirement 11.6); the eight non-Detroit entries produce the same joined address string the 0.6.0 Recorder built inline.
- `hooks/cityGate.test.ts`: updated for `runHookEvent`. Every test uses a temporary folder as `repoRoot` with `sources/` files copied in, a fake runner and a fake clock, and writes nothing under the real repository. It covers: the hook's output and exit code for a scripted passing run, a scripted failing Step at each of build, gate and test, a scripted timed-out Step, an event naming an unknown key, and output containing a planted token value; the report file (line 1, the keys line, each sha256 against the copied file's hash, the body equal to the standard error text on a fail, an empty body and exit 0 with no key); the fake runner reading `city gate: running` during the gate Step; no `.tmp` file left after a run; a 1,000-character raw value with instruction-like text cut to 200 characters plus `...[cut]`; the token absent from the report; a failing final write giving `report: not written` and exit 1; the hook JSON read and asserted directly (two hooks in order, both PostFileSave, `timeout` 960 beside `action` and none inside either action, the exact prompt text, the matcher cases, no PostFileCreate hook); `block-em-dash.json` with `timeout` 10 at the hook level and none inside `action`; and the root `.gitignore` holding `.city-gate/`. The existing `cityGate.*.property.test.ts` files are updated to call `runHookEvent` where they used the old entry flow.
- A dependency/scan check (added to `test/scan.test.ts`) that `gate.ts` and `prove.ts` never call `classify(` directly (extending the existing "only classify.ts and census.ts call classify(" rule's allow-list check, keeping that rule's intent: no second class-reading call site, since both scripts read classes only through `classifyRecord`).

**Property tests** (one `*.property.test.ts` file per property, or grouped where the generators overlap, following the existing one-file-per-concern pattern in `test/`):

- Properties 1 to 5 (`gate.property.test.ts`, `gate.scan.property.test.ts`): generators build random `Record<string, unknown>` groups over a small set of candidate raw values (strings, numbers, null, case/whitespace variants of real class map keys) paired with a real registered spec (reusing `test/helpers/generators.ts`'s existing spec-and-group generators from `crosscheck.property.test.ts` where shapes match), and assert the per-value, per-unused-key and total invariants against `scanValues`'s output directly, with no network layer involved.
- Property 6 and 7 (`gate.verdict.property.test.ts`): generators build a `{ count, groups }` pair where the grouped total is forced equal to or different from `count`, and where the whole-line class of a generated row is forced equal to, milder than, or stricter than its own `classifyRecord` result, then assert the printed verdict and exit code against the three-condition formula.
- Property 8 and 9 (`hooks/cityGate.keys.property.test.ts`): generators build nested JSON objects/arrays that embed zero or more path-like strings at random depths and under random key names (including `tool_input`), with forward or backward slashes, and assert `findAcceptedKeys`'s output against a reference implementation built directly from the regex and the `sources/` directory listing.
- Property 10 (`hooks/cityGate.keyRule.property.test.ts`): generates strings matching `^[a-z][a-z0-9-]*$` and asserts none contain a shell-meaningful character, and separately generates arbitrary strings and asserts the regex rejects every one containing such a character.
- Property 11 (`hooks/cityGate.runner.property.test.ts`): generators build random accepted keys; a fake runner records every call's arguments; the test asserts the Windows branch's single-string shape and the non-Windows branch's argument-list shape, for all three Steps.
- Property 12 (`hooks/cityGate.secret.property.test.ts`): generators build random non-empty token strings and random output text with the token spliced in one or more times at random positions; asserts the scrubbed output contains zero occurrences.
- Property 16 (`hooks/cityGate.report.property.test.ts`): generators build random Step outcomes and 0 to 3 accepted keys, run `runHookEvent` in a temporary folder with a fake runner, and assert that line 1 of the report agrees with the exit code.
- Property 17 (`hooks/cityGate.cut.property.test.ts`): generators build random long and short raw text and token values, and assert the 200-character cut rule and the absence of the token in every report line.
- Property 13 and 14 (`prove.property.test.ts`): generators build random combinations of per-source outcomes (answer/non-answer, matching/mismatching census, zero/nonzero less-severe count, present/absent building) across the nine keys and assert the pass/fail/kind formula and the no-network-call guarantee for a missing building.
- Property 15 (`privacy.buildings.property.test.ts`, or an extension of the existing `privacy.test.ts` generator list): reuses `privacy.test.ts`'s existing planting mechanism with `scripts/buildings.ts` added to the allowed-everywhere file set and asserts a planted building is still caught in every other location, exactly as the existing "fails on any building in src" test already does, extended to the new file.
