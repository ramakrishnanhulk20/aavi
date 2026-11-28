# Design Document

## Overview

This design makes a city's registration pure data. Today, adding a city means editing `src/specs.ts` by hand, editing the shared `BUILDINGS` table in `scripts/buildings.ts`, and relying on tests that count exactly nine cities. Under C32 and C33 the onboarding agent's pull request may only touch one city's spec and fixtures, so these hand edits are a problem: they are exactly the files a scoped pull request is not allowed to touch.

The fix has four parts, matching the four parts in the requirements brief:

1. Each spec file gains an `order` field. A small build-time generator script reads every file in `packages/sources/sources/` and writes a generated registry module. `src/specs.ts` keeps its existing public shape (`specs`, `specFor`, `detroitSpec`) but builds itself from that generated file instead of nine hand-written imports.
2. Each spec file gains a `testBuilding` field: the one public or commercial building the recorder, the prove command and the privacy scan use for that city. `scripts/buildings.ts` builds its `BUILDINGS` table by reading this field off every registered spec instead of holding its own literal table.
3. Tests that assert "there are exactly nine cities" are replaced with tests that iterate the registry, so a tenth city does not break them.
4. A `CODEOWNERS` file makes the owner the required reviewer everywhere. A new script, `scripts/agent-scope.ts`, and a new workflow, `.github/workflows/agent-scope.yml`, give GitHub a required check that fails any agent pull request touching anything outside one city's spec and fixtures, and that prints every class-map change found in the diff so the owner never has to trust the pull request's own description.

The package version becomes 0.9.0.

A fifth part, unrelated to city registration, rides in the same release: the Crew App's daily field check needs one read-only call per city that returns the city's current column names and types, so a renamed or dropped column is caught before a visitor gets a wrong answer. `src/feed.ts` gains `queryFieldList(spec, deps)`, and each dialect file gains one function pair that builds that one request and reads its reply. This reuses the same guarded JSON read, the same timeouts and the same size cap every other feed read already uses, and it changes no lookup, census or gate behavior.

A sixth part sets the shape the plan's own task file must follow, so the waves in `tasks.md` can run side by side without two tasks writing the same file.

### What stays the same

- The validator (`assertValidSpec` / `parseSpec` in `src/spec.ts`), the classifier (`src/classify.ts`), the normalizer (`src/address.ts`), and every dialect adapter are unchanged except for the two new required fields the validator checks.
- `declaredParts` (`src/parts.ts`) is unchanged and is reused, not reimplemented, by the scope check's class-change diff (Requirement 15), exactly as `src/spec.ts`'s own duplicate-field check already reuses it.
- `specs.get('detroit')`, `specFor(key)` and `detroitSpec` keep their existing types and behavior (Requirement 3.1). Nothing that imports `@aavi/sources` needs a code change.
- The nine existing JSON files in `packages/sources/sources/` keep every field they have today; they only gain `order` and `testBuilding`.
- `lookup`, `census`, `src/dialects/*`'s existing candidate, group, count, address and row functions, and the gate script are unchanged. The field list is a new, separate read path that shares the dialect files only for its own two functions per dialect.

### Research

**Why a generated file instead of reading the folder at run time.** `src/specs.ts` is imported by both the web app and the Crew App, both of which bundle for their own runtime (Vercel's build, and the Crew App's own packaged copy of `@aavi/sources`). A bundler cannot follow a dynamic `readdirSync` call at build time, and `packages/sources` must ship with no runtime dependency and only the built-in `fetch` (tech steering). Static JSON imports (`import x from '../sources/x.json' with { type: 'json' }`), which `specs.ts` already uses today, are what both bundlers can see and include. The generator therefore runs once, at build time, as a plain Node script with no library dependency, and writes a file of static imports. This is the same shape `specs.ts` has today, just regenerated instead of hand-maintained, so no caller-visible behavior changes and no bundler behavior changes.

**Why the generated file is git-ignored.** If an agent's pull request only touches `sources/<key>.json`, a checked-in generated file would need to change on every pull request too, which is exactly the kind of file Requirement 13 must treat as outside the one city's Allowed_Paths. Keeping it generated and git-ignored, like `dist/`, means the registry is never a file a pull request carries, and the scope check never has to special-case it.

**Why the Scope_Check validates with a build of `main`, never the pull request's own code.** This is the load-bearing security property in the threat model (C32, C33): a compromised or malicious pull request must not be able to change the rules it is checked against. `src/spec.ts`'s `parseSpec` is the one validator (C8); the Scope_Check calls that same function, built from `main`, treating the pull request's `sources/K.json` as a text file to read, never as code to run or import. This mirrors how `register()` in `specs.ts` already validates bundled JSON today, just invoked from an external build instead of from module load.

**Research into GitHub Actions pinning and CODEOWNERS.** GitHub's own guidance for third-party actions is to pin to a full commit SHA, with the human-readable version kept in a trailing comment, because a tag or branch ref can be moved by the action's maintainer (or an attacker who compromises their account) to point at different code without changing the pinned reference text a reviewer sees. CODEOWNERS applies only when branch protection requires a reviewing code owner's approval; this design covers the file (Requirement 11) and the required-check workflow (Requirement 18), both of which are config in this repository, while enabling the branch protection rule itself is out of scope and recorded in the Delivery_Report as something the owner must still turn on in GitHub's settings. Every `actions/checkout` step in the workflow also sets `persist-credentials: false`, so a checked-out working tree never carries the job's own GitHub token on disk; this is a one-line, no-behavior-change setting on top of the pinning already described, and it holds for both the `base/` and `pr/` checkouts in `agent-scope` and for the single checkout in `tests`.

**Research into each dialect's metadata reply, done by reading the live endpoints and the existing dialect files.** ArcGIS's own layer URL, read with `f=json` the same way `arcgis.ts`'s `recordDateUrl` already reads it, carries a `fields` array of `{name, type, ...}` objects; only `name` and `type` are read, so the field list reuses that same request shape rather than adding a new one. Socrata's dataset id is not a separate spec field: `socrata.ts`'s `recordDateUrl` already derives it from the last path segment of `spec.endpoint` with `.json` stripped, and the same derivation gives the id for `/api/views/<id>.json`. A live read of that path for the NYS spec (`j63k-4n92`) returned 25 entries in its `columns` array, each carrying `fieldName` and `dataTypeName`, in a reply of about 48 KB, well inside the 1 MiB cap. CKAN has no metadata endpoint of its own in this package; the field list reuses `datastore_search` (the plain, non-SQL action), called with `limit=0` so no row is returned, and reads `result.fields`, each `{id, type}`. A live read for Pittsburgh's lead resource returned 8 fields in a 938-byte reply. For a CKAN spec with an `addressTable` (Pittsburgh is the only current example), the lead table and the address table are two separate resources with no single metadata call covering both, so the field list issues one `datastore_search` per resource and merges the two field lists, prefixing each name with the alias `ckan.ts` already uses internally for that table (`l.` for the lead table, `a.` for the address table) before the combined list is sorted. This confirms Assumption 10 in the requirements as written; no correction is needed there.

**One correction to the requirements, found while reading the code.** Requirement 22.11 expects a `bad-shape` result when "an entry has a `type` that is not text." Socrata's own reply nests the column type as `dataTypeName`, a string, exactly like the other two dialects' `type`/`id`-type fields, so this rule applies unchanged across all three dialects once each `Dialect_Field_Reader` reads its own pair of field names into the common `{name, type}` shape; the two dialect-specific field names (`fieldName`/`dataTypeName` for Socrata, `id`/`type` for CKAN and ArcGIS) are translated at the dialect boundary, not carried into the shared validation. This is a clarification of how Requirement 22.5's "read `fieldName` and `dataTypeName`" composes with 22.11's "a `type` that is not text," not a conflict; no wording in requirements.md needs to change.

## Architecture

```mermaid
flowchart TD
  subgraph build["Build time"]
    folder["packages/sources/sources/*.json"] --> gen["scripts/gen-registry.ts"]
    gen --> generated["src/registry.generated.ts (git-ignored)\none static import per file, one ordered list"]
  end

  generated --> registry["src/specs.ts\nspecs, specFor, detroitSpec (unchanged API)"]
  registry --> buildingsModule["scripts/buildings.ts\nBUILDINGS built from each spec's testBuilding"]
  buildingsModule --> recorder["scripts/record-fixtures.ts"]
  buildingsModule --> prove["scripts/prove.ts"]
  registry --> validator["src/spec.ts: assertValidSpec / parseSpec\n(order, testBuilding checks added)"]

  subgraph pr["Agent pull request"]
    changedFiles["git diff main...merge commit"] --> scope["scripts/agent-scope.ts"]
  end
  baseMain["checkout of main, built"] --> scope
  mergeCommit["checkout of the merge commit"] --> scope
  validator --> scope
  declaredParts["src/parts.ts: declaredParts"] --> scope
  scope --> verdict["agent-scope: pass / fail\nclass change list, confirm lines"]

  subgraph workflow[".github/workflows/agent-scope.yml"]
    jobA["job: agent-scope\nbuilds main, runs scope check against pr/, no secrets\nevery checkout: persist-credentials false"]
    jobB["job: tests\nchecks out merge commit, npm ci/build/test, no secrets, Fake_Fetch only\ncheckout: persist-credentials false"]
  end
  codeowners[".github/CODEOWNERS\nowner required on every path"] --> workflow
```

```mermaid
flowchart LR
  spec["SourceSpec (dialect, endpoint, resource, addressTable)"] --> qfl["queryFieldList(spec, deps)\nsrc/feed.ts"]
  qfl -->|arcgis| fa["fieldListUrl / readFieldList\nsrc/dialects/arcgis.ts"]
  qfl -->|socrata| fs["fieldListUrl / readFieldList\nsrc/dialects/socrata.ts"]
  qfl -->|ckan, no addressTable| fc["fieldListUrl / readFieldList\nsrc/dialects/ckan.ts"]
  qfl -->|ckan, with addressTable| fc2["two datastore_search calls\n(lead + address), merged and aliased"]
  fa --> guard["guardedJson\nsrc/net.ts: timeoutFor, 1 MiB cap, 3 redirects, same host"]
  fs --> guard
  fc --> guard
  fc2 --> guard
  guard --> outcome["Field_List_Outcome\n{ kind: 'fields', fields } sorted by name\nor { kind: 'failed', reason }"]
```

## Components and Interfaces

### 1. Spec shape additions (`src/types.ts`, `src/spec.ts`)

`SourceSpec` gains two required fields:

```ts
order: number;
testBuilding: { number: string; typedStreet: string; word: string; tail: string };
```

`assertValidSpec` gains the checks from Requirements 1 and 5:

- `order`: required, must be a whole number (`Number.isInteger`), range 1 to 9999. Rejection path is `order`.
- `testBuilding`: required, must be a plain object with exactly the four fields `number`, `typedStreet`, `word`, `tail`, and no other field. Each of the four must be a non-empty string, at most 64 characters, printable ASCII only (no control character, no character outside the printable range), and must hold none of: a double quote, a backslash, an angle bracket, a brace, or a line break. `number` must additionally be one to six ASCII digits. Rejection paths are `testBuilding`, `testBuilding.<field>`, or `testBuilding.number`.

`parseSpec` also refuses a spec file that writes a key twice in one object (Requirement 1.7). `JSON.parse` keeps the last of two equal keys, so a person reading the file would see one value and the program would use another. The check reads the text, not the parsed value, so it lives in `src/repeatedKey.ts` as `findRepeatedKey(text)`. That file has no imports, because `scripts/gen-registry.ts` runs under Node type stripping before any build and imports it as `../src/repeatedKey.ts` (the package `tsconfig.json` sets `rewriteRelativeImportExtensions` so `tsc` accepts that form and emits `.js`). The scan keeps a stack of per-object key sets and reads each string with every JSON escape (`\"`, `\\`, `\/`, `\b`, `\f`, `\n`, `\r`, `\t`, `\uXXXX` with surrogate pairs), so keys are compared by decoded value. It returns the path in the form `SpecError` already uses: dots between object keys and `[i]` after a list. `parseSpec` runs `JSON.parse` first, so invalid JSON still gives the path `spec`, and the scan only ever reads valid JSON. `checkDuplicateFields` is a different check (one field name used by two parts) and is unchanged.

The registry (`src/specs.ts`) receives objects from static JSON imports, which the JSON loader has already collapsed, so it cannot see a repeat. The generator refusing the file first (Requirement 1.8) is what protects it. `scripts/agent-scope.ts` reads K.json as text and calls `parseSpec`, so it fails with `spec-invalid` and prints the path.

No other validator rule changes. `declaredParts`, `checkDuplicateFields` and the class-map checks are untouched; `order` and `testBuilding` carry no field name and are not subject to the duplicate-field-name check.

### 2. The generator (`scripts/gen-registry.ts`)

A standalone Node script, invoked by the package's `build` and `test` scripts before `tsc` runs. It has one job: turn the contents of `packages/sources/sources/` into `src/registry.generated.ts`.

```ts
export interface GeneratedEntry { key: string; order: number; relativePath: string }

// Pure function: given the folder's file list and each file's parsed (key, order), returns
// the entries in the order the generated file's list must use. Exported so property tests can
// drive it without touching the file system.
export function sortEntries(entries: readonly GeneratedEntry[]): GeneratedEntry[];

// Validates one file name against Key_Pattern and checks spec.key matches it. Throws a
// GenError naming the file, the pattern, or the expected vs found key, as Requirement 2 specifies.
export class GenError extends Error { readonly file: string }
export function checkFileName(fileName: string): string; // returns the key, or throws GenError
export function checkKeyMatches(fileName: string, specKey: string): void; // throws GenError

// Renders the final TypeScript text for src/registry.generated.ts from a sorted entry list.
// A pure string-building function, so its output is exactly reproducible and independently testable.
export function renderRegistry(entries: readonly GeneratedEntry[]): string;

// The entry point: reads the folder, calls the pure functions above, writes the file atomically
// (write to a temp path, rename over the target), and exits non-zero on any GenError, leaving
// any existing generated file untouched.
export async function main(sourcesDir: string, outPath: string): Promise<number>;
```

`checkFileName` and `checkKeyMatches` run before `sortEntries`, so a bad file name or key mismatch fails before any sort happens. A duplicate `order` value is caught inside `sortEntries` (Requirement 1.5): since it is the generator's job to produce one definite order, `sortEntries` throws a `GenError` naming both file names when two entries share an `order`.

`renderRegistry` writes only static imports, one per spec file, each with `import { type: 'json' }`, followed by one array literal of `[key, imported]` pairs in sorted order. No dynamic `import()`, no `fs` call, and no code other than imports and one array literal appear in the generated file, so both the web app's and the Crew App's bundlers can see every dependency statically.

### 3. The registry module (`src/specs.ts`)

```ts
import { REGISTERED } from './registry.generated.js';
import { assertValidSpec } from './spec.js';
import type { SourceSpec } from './types.js';

function register(entries: ReadonlyArray<readonly [string, unknown]>): ReadonlyMap<string, SourceSpec> {
  // unchanged body: assertValidSpec per entry, throw on key mismatch, build a Map
}

export const specs: ReadonlyMap<string, SourceSpec> = register(REGISTERED);
export function specFor(key: string): SourceSpec | undefined { /* unchanged */ }
export const detroitSpec: SourceSpec = specFor('detroit') as SourceSpec;
```

`register`'s body does not change at all; only where its input list comes from changes, from nine literal tuples to `REGISTERED`, the generated file's exported list. This keeps the validation-at-load behavior (Requirement 3.2) and the key-mismatch throw (Requirement 3.3) exactly as they are today, and keeps `specFor`'s `Map`-based lookup, which already refuses `constructor` and `__proto__` (Requirement 3.4) because `Map.prototype.get` does not consult the prototype chain.

### 4. The buildings module (`scripts/buildings.ts`)

```ts
import { specs } from '../src/index.js';
import type { Class } from '../src/types.js';

export interface Building { number: string; typedStreet: string; word: string; tail: string }

// Built once from the registry, not read from a separate literal table.
export const BUILDINGS: Readonly<Record<string, Building>> = Object.freeze(
  Object.fromEntries([...specs].map(([key, spec]) => [key, spec.testBuilding])),
);

export interface DemoEntry extends Building { expectedClass: Class }
export const DEMO: readonly DemoEntry[] = [ /* unchanged, two Detroit demo addresses */ ];
export function buildingAddress(building: Building): string { /* unchanged */ }
```

`BUILDINGS` is frozen and derived, so it can hold no entry for a key that is not in `specs` (Requirement 6.6), and every entry equals that spec's own `testBuilding` by construction (Requirement 6.1, 6.5). `DEMO` and `buildingAddress` are untouched: the two Detroit demo addresses are deliberately not drawn from any spec, so a fixture is never recorded for them (as today).

### 5. The recorder (`scripts/record-fixtures.ts`)

No change to its exported functions' signatures. `addressCheck(key)` and `collect` keep reading `BUILDINGS[key]`, which now comes from the spec instead of a literal table; the regex-building logic (`^${number} +(?:[NSEW] +)?${word}(?![A-Z0-9])`) and the Detroit refusal (`key === 'detroit'`) are unchanged. Because `BUILDINGS` is now keyed by whatever is in the registry, a tenth city's fixtures record without any edit here (Requirement 7.1, 7.3).

### 6. The prove command (`scripts/prove.ts`)

No change to its control flow. It already iterates `specs` in Map insertion order (`for (const [key, spec] of specs)`) and already reads `BUILDINGS[key]` through `Object.hasOwn`, falling back to the `no-building` failure kind when absent (Requirement 8.4). Because `register()` preserves the generated list's sorted order when building the `Map`, iteration order equals registry order (Requirement 8.2).

### 7. The scope check (`scripts/agent-scope.ts`)

This is the one new piece of runtime logic. Its job: given a pull request's merge commit and a base build of `main`, answer "does this pull request touch only one city's data, and if so, what changed."

```ts
export interface ScopeInputs {
  author: string;
  botLogin: string;
  baseCheckout: string; // path to a checkout + build of main
  mergeCheckout: string; // path to a checkout of the merge commit, full history
}

export type ChangedFileStatus = 'added' | 'modified' | 'deleted' | 'type-changed';
export interface ChangedFile { path: string; status: ChangedFileStatus }

// Runs `git diff --name-status --no-renames main...<merge commit>` in mergeCheckout.
// Bounded by a 60s timeout and a 1 MiB output cap (C21). Throws a ScopeFault naming the kind
// ('git-timeout' | 'git-output-cap' | 'git-failed') on any bound violation.
export function listChangedFiles(mergeCheckout: string, run: GitRunner): Promise<ChangedFile[]>;

export type PathVerdict =
  | { ok: true; key: string }
  | { ok: false; reason: 'no-files' | 'outside-allowed' | 'multiple-keys' | 'spec-deleted' | 'not-regular-file'
      | 'bad-key'; offending: readonly string[] };

// Pure function over a list of changed files (plus a predicate for "is this path a regular
// file in the merge commit", injected so it is testable without git). Implements Requirement 13
// in full: single-key scoping, Key_Pattern check, the spec-deletion rule, and the
// not-a-regular-file rule.
export function checkScope(
  files: readonly ChangedFile[],
  isRegularFile: (path: string) => boolean,
): PathVerdict;

export interface ClassMapDiffLine {
  partPath: string;
  rawKey: string;
  oldClass: string | 'none'; // 'none' for a key added in the new spec
  newClass: string; // 'unknown (removed)' for a key removed from the new spec
  towardNonLead: boolean;
}

// Pure function: compares the class maps of every DeclaredPart (by path) between two SourceSpec
// values (or 'none' for a city new to main), in declaredParts order then raw-key code-point
// order. Never throws (Requirement 15.11): a malformed classMap entry is treated as absent.
// A removed key reads unknown (C1): its new class is 'unknown (removed)' and it is compared as
// unknown. towardNonLead is true when the new class ranks less severe than the old class by
// SEVERITY_ORDER, whatever the cause, and for a key added as non-lead.
export function diffClassMaps(oldSpec: SourceSpec | 'none', newSpec: SourceSpec): ClassMapDiffLine[];

// Formats one path or raw key for printing: JSON-quoted, ASCII-escaped, cut at 200 characters.
// The one shared formatting primitive for every printed value (C40, C41).
export function printableLine(value: string): string;

// The whole job for one invocation. Reads argv, short-circuits for a non-agent author (Requirement
// 12), otherwise runs listChangedFiles, checkScope, reads and validates K.json with main's own
// parseSpec, builds the Class_Change_List, prints the confirm lines, and returns the exit code.
export async function main(argv: readonly string[], io: Io, deps?: ScopeDeps): Promise<number>;
```

`checkScope` and `diffClassMaps` are pure functions taking plain data, which is what makes them suitable for property-based testing: no git process, no file system, no network inside the function under test. `main` wires them to the real git process (via an injected `GitRunner`, the same "runner as an injected argument" pattern the `city-gate` design already used for its Windows/non-Windows command branch) and to `parseSpec` imported from the base build.

`diffClassMaps` reuses `declaredParts` from `src/parts.ts` to enumerate parts in the fixed order (whole line, utility official, utility raise-only, home official, home raise-only), so the scope check can never disagree with the engine about which parts exist (C8).

### 8. CODEOWNERS and the workflow

`.github/CODEOWNERS` is two fixed lines:

```
* @ramakrishnanhulk20
/.github/ @ramakrishnanhulk20
```

`.github/workflows/agent-scope.yml` defines two jobs with no `secrets`, no `environment`, and `permissions: contents: read` at the top level:

- `agent-scope`: checks out `main` into `base/` and the merge commit into `pr/` (full history), builds `base/`, and runs the built scope check from `base/`, passing the pull request author through an environment variable (`env: PR_AUTHOR: ${{ github.event.pull_request.user.login }}`) and a quoted shell expansion (`"$PR_AUTHOR"`), never joined into script text. It runs no code from `pr/` other than the scope check reading `pr/packages/sources/sources/K.json` as a text file.
- `tests`: checks out the merge commit and runs `npm ci && npm run build && npm test`, with no secret and no network-dependent test (the suite already uses a scripted fake fetch).

Every `actions/checkout` step in both jobs (`base/`, `pr/`, and the single checkout in `tests`) sets `persist-credentials: false`. This is independent of `fetch-depth`: a checkout can keep full history and still not leave the job's token in the local git config, so no later step in the same job, and no code the job might run, can read that token off disk.

Every `uses:` entry in both this workflow and any existing workflow is pinned to a full 40-character commit SHA with the human-readable version in a trailing comment on the same line.

### 9. The delivery report's path rule

The Delivery_Report is a document the builder writes by hand (`.kiro/specs/city-as-data/delivery-report.md`), not a generated file, but it carries one checkable rule: every path in it is a Repository_Relative_Path, with no drive letter, no user folder name, and no other absolute path, including inside quoted command output (Requirement 21.9, 21.10). Command output that naturally includes an absolute path, such as a `git check-ignore -v` line or a scope-check run's own working directory, is rewritten to its repository-relative form before it is quoted in the report, rather than quoted verbatim.

A test (not a property test; this is a single fixed document, not a space of generated inputs) reads `delivery-report.md` and fails if it finds a drive letter pattern (`[A-Za-z]:\\`), a `/home/`, `/Users/`, or a Windows user folder (a drive letter followed by the Users folder)-shaped segment, or any path starting with a leading slash followed by a user-name-shaped segment outside this repository's own folder names. This is listed with the other delivery-report checks in the Testing Strategy below.

### 10. The field list (`src/feed.ts` and one pair per dialect file)

```ts
export interface FieldInfo { name: string; type: string }

export type FieldListOutcome =
  | { kind: 'fields'; fields: readonly FieldInfo[] }
  | { kind: 'failed'; reason: FeedFailReason };

// The cap below which a reply is accepted. Chosen well above every known city's column count
// (the largest live reply seen while researching this design, Socrata's NYS dataset, has 25),
// so it bounds a reply without ever being the thing that fails a real city (C21).
export const MAX_FIELD_COUNT = 2000;

export async function queryFieldList(spec: SourceSpec, deps: Deps = {}): Promise<FieldListOutcome>;
```

The one new piece of runtime logic that is not the scope check or the delivery-report check. Its job: read a city's current column names and types, with no row data, no address and no visitor text.

`queryFieldList` picks the dialect the same way every other `feed.ts` entry point does, through `dialectFor(spec)`, and delegates to that dialect's own pair of functions:

```ts
// Added to the Dialect interface already shown above.
fieldListUrl(spec: SourceSpec): string | readonly string[]; // one URL, or two for CKAN with an addressTable
readFieldList(spec: SourceSpec, bodies: readonly unknown[]): FieldListOutcome;
```

A dialect without an `addressTable` returns a single-element URL list and a single-element body list; `queryFieldList` always reads every URL the dialect returns through the same `readJson` wrapper `feed.ts` already uses for every other request (same `guardedJson`, same `timeoutFor(spec, 'fields')`, same Socrata app-token-to-own-host rule), and passes every parsed body to `readFieldList` together, so a CKAN spec with an `addressTable` fails the whole call on either resource's failure, with no partial field list (Requirement 22.8).

**ArcGIS.** `fieldListUrl` returns `${spec.endpoint}?f=json` (the same URL `recordDateUrl` already builds for the layer-edit-date read). `readFieldList` reads `body.fields`, an array of objects; from each it takes `name` and `type`, both required to be strings.

**Socrata.** `fieldListUrl` derives the dataset id the same way `recordDateUrl` does today (the last path segment of `spec.endpoint`, with `.json` stripped) and returns `/api/views/<id>.json` on `spec.endpoint`'s own host. `readFieldList` reads `body.columns`, an array of objects; from each it takes `fieldName` as `name` and `dataTypeName` as `type`.

**CKAN.** Without an `addressTable`, `fieldListUrl` returns one `datastore_search` call (not `datastore_search_sql`) for `spec.resource` with `limit=0`, built the same way `candidateUrl` builds its own SQL call but through the plain action, which takes the resource id as a parameter rather than embedded SQL text. `readFieldList` reads `result.fields`, an array of objects; from each it takes `id` as `name` and `type` as `type`.

With an `addressTable`, `fieldListUrl` returns two `datastore_search` calls, one for `spec.resource` (the lead table) and one for `spec.addressTable.resource` (the address table), each with `limit=0`. `readFieldList` reads both resources' `result.fields`, prefixes every lead-table name with `l.` and every address-table name with `a.` (the same two aliases `column`, `leadColumn` and `addressColumn` already use internally in this file for the SQL dialect's own queries), and merges the two lists before the combined duplicate check and sort described below.

**Shared rules, enforced once in `queryFieldList` rather than three times:**

- A reply failing any guarded read's own checks (scheme, timeout, too-large, tls, redirect-host, redirect-limit, http-status, network, bad-json) returns that `FailReason` unchanged, as `{ kind: 'failed', reason }` (Requirement 22.10).
- A reply missing its list, where the list is not an array, where an entry is not an object, where an entry's name is missing or not a string, or where an entry's type is not a string, returns `{ kind: 'failed', reason: 'bad-shape' }` (Requirement 22.11).
- A list (or, for CKAN with an `addressTable`, either list before the merge) longer than `MAX_FIELD_COUNT` returns `{ kind: 'failed', reason: 'bad-shape' }` before any sort or dedupe runs (Requirement 22.13, C21).
- Two entries sharing the same final name (after CKAN's alias prefix is applied, where relevant) return `{ kind: 'failed', reason: 'bad-shape' }` (Requirement 22.12).
- On success, the fields are sorted by `name` in code-point order and returned as `{ kind: 'fields', fields }`. Calling `queryFieldList` again over the same reply data gives the identical sorted list (Requirement 22.18).

No part of this path sends visitor text, an address or a row id, and no part reads or returns a row (Requirement 22.14). `queryFieldList` is not called by `lookup`, `census`, or any gate script; it is a new, independent export that the Crew App's own daily job calls on its own schedule.

## Data Models

### Spec file (JSON, data only)

```json
{
  "key": "newcity",
  "order": 10,
  "testBuilding": { "number": "100", "typedStreet": "Main St", "word": "MAIN", "tail": "New City, ST 00000" },
  "name": "...",
  "publisherPage": "https://...",
  "...": "every existing field, unchanged"
}
```

### Generated registry (`src/registry.generated.ts`, not checked in)

```ts
import s0 from '../sources/akron.json' with { type: 'json' };
import s1 from '../sources/dallas.json' with { type: 'json' };
// ... one import per file, import variable order is irrelevant; the array below carries the real order
export const REGISTERED: ReadonlyArray<readonly [string, unknown]> = [
  ['detroit', s7],
  ['denver', s3],
  // ... sorted ascending by each spec's own `order` field
];
```

### Scope check's internal data

`ChangedFile { path: string; status: 'added' | 'modified' | 'deleted' | 'type-changed' }`, `PathVerdict`, and `ClassMapDiffLine` as shown above. None of these hold anything from outside the fixed vocabulary of file paths, class names and the four statuses; no address, token or raw record value flows through them except a spec's own class-map keys and the one `testBuilding` line, both printed through `printableLine`.

### Field list data (Component 10)

`FieldInfo { name: string; type: string }` and `FieldListOutcome` as shown in Components section 10. `name` and `type` are column metadata only; for CKAN with an `addressTable`, `name` carries the `l.`/`a.` alias prefix and nothing else about either table's rows. `FeedFailReason` is the existing union from `src/feed.ts` (`FailReason` plus `'bad-shape'`); no new failure kind is added.

## Correctness Properties

A property is a characteristic or behavior that should hold true across all valid executions of a system, essentially a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.

### Property 1: Order field validation is total and correct

For any value that is not a whole number from 1 to 9999 (including negative numbers, fractions, zero, text, null, `NaN`, and infinity), `assertValidSpec` rejects a spec carrying that value as `order`, with a `SpecError` whose `field` is `order`. For any whole number from 1 to 9999, a spec otherwise valid and carrying that value as `order` is accepted.

**Validates: Requirements 1.2, 1.3, 1.6**

### Property 2: Duplicate order values fail the generator and name both files

For any set of two or more spec entries where two share the same `order` value, `sortEntries` throws a `GenError` whose message names both of their file names.

**Validates: Requirements 1.5**

### Property 3: Generator output order is a pure function of the order field

For any set of spec entries with distinct `order` values, the key order of `sortEntries`'s output equals the entries sorted ascending by `order`, regardless of the order the entries were given in.

**Validates: Requirements 2.2, 2.4, 2.11, 2.12, 10.4**

### Property 4: A bad file name or key mismatch fails the generator, naming the file

For any file name whose stem (without `.json`) does not match `^[a-z][a-z0-9]{0,31}$`, `checkFileName` throws a `GenError` naming the file and the pattern. For any pair of a file name and a spec whose `key` differs from that file name's stem, `checkKeyMatches` throws a `GenError` naming the file, the expected key and the found key.

**Validates: Requirements 2.5, 2.6, 10.5**

### Property 5: A failed generator run leaves any earlier output unchanged

For any sequence of generator inputs where the first run succeeds and writes a file, and a second run over an input that triggers a `GenError`, the file on disk after the second run is byte-identical to the file after the first run.

**Validates: Requirements 2.8**

### Property 6: The registered spec equals the parsed file (round trip)

For any spec file in the sources folder, the `SourceSpec` found in `specs` under that file's key equals the result of calling `parseSpec` on that file's own text.

**Validates: Requirements 3.6**

### Property 7: A key mismatch between registered name and spec key always throws

For any pair of a registration name and a spec object whose `key` field differs from that name, `register` throws.

**Validates: Requirements 3.3**

### Property 8: specFor never resolves an inherited name

For any string that is not an own key actually present in the registry, including `constructor`, `__proto__`, `toString` and other `Object.prototype` names, `specFor` returns `undefined`.

**Validates: Requirements 3.4**

### Property 9: No source file under src/ or scripts/ names a Known_Nine city, except the two named exceptions

For every file under `packages/sources/src/` and `packages/sources/scripts/` other than the two named exceptions (`detroitSpec`'s lookup and the recorder's Detroit refusal), scanning its text for any of the nine Known_Nine key strings as a quoted literal finds none.

**Validates: Requirements 4.1, 4.3**

### Property 10: Test building field validation is total and correct

For any object that is missing the `testBuilding` field, is not an object, is missing one of its four required fields, or carries an extra field, `assertValidSpec` rejects it, naming `testBuilding` or the specific field. For any value assigned to one of the four fields that is not a string, is empty, exceeds 64 characters, contains a character outside printable ASCII, or contains a control character, a double quote, a backslash, an angle bracket, a brace, or a line break, `assertValidSpec` rejects it with path `testBuilding.<field>`. For any value assigned to `number` that is not one to six ASCII digits, `assertValidSpec` rejects it with path `testBuilding.number`.

**Validates: Requirements 5.1, 5.2, 5.3, 5.4, 5.5, 5.7, 10.6**

### Property 11: BUILDINGS mirrors the registry exactly

For any set of registered specs, the `BUILDINGS` table has exactly one entry per registered key, and that entry equals that spec's own `testBuilding` field, field for field.

**Validates: Requirements 6.1, 6.5, 6.6**

### Property 12: The recorder's address check matches only its own building

For any building's `number` and `word`, a candidate address string that starts with that number, optionally one directional letter, then that word followed by a non-alphanumeric character or the end of the string, is accepted by `addressCheck`. A candidate address where the word is only a strict prefix of a longer word at that position (for example, the word `MAIN` immediately followed by `STREET` with no boundary) is rejected.

**Validates: Requirements 7.5**

### Property 13: An unregistered or malformed key always refuses with no side effect

For any string key that does not match `^[a-z][a-z0-9]{0,31}$`, or that is not present in `specs`, `recordFixtures` returns `{ ok: false, kind: 'unknown-source' }`, makes no network call, and writes no file.

**Validates: Requirements 7.3, 7.4**

### Property 14: Prove runs one block per registered spec in registry order

For any registry (a non-empty, ordered list of keys), `main`'s block run order equals that registry's iteration order, followed by the demo block.

**Validates: Requirements 8.2**

### Property 15: A registry key missing from BUILDINGS always reports no-building

For any key present in the spec map but absent from the buildings table (a state normally unreachable once Requirement 10 holds, kept as a second guard), `runBlock` reports that source failed with kind `no-building` and performs no lookup.

**Validates: Requirements 8.4**

### Property 16: A changed pinned building always fails the privacy scan, naming the city

For any Known_Nine city and any `testBuilding` value that differs from that city's pinned value, the privacy scan fails and names that city.

**Validates: Requirements 9.2**

### Property 17: A city's own building is allowed only in its own spec and its own fixtures, and nowhere else

For any City_Key and any building-shaped text drawn from that key's own `testBuilding`, the privacy scan allows that text in `sources/<key>.json` and under `test/fixtures/<key>/`, and reports a violation naming the file for every other file, including another city's folder, a top-level fixture file, a source file, or a script file.

**Validates: Requirements 9.3, 9.4**

### Property 18: The scope check accepts only a single key's files and rejects everything else

For any set of changed file paths that all fall under the Allowed_Paths of some single key K matching the Key_Pattern, `checkScope` returns `{ ok: true, key: K }`. For any set of changed file paths that includes at least one path outside the Allowed_Paths of every single key, `checkScope` returns a failure whose `offending` list names every path that does not belong to the lone matching key (or, when paths span more than one key, every path not under the first key in sorted order).

**Validates: Requirements 13.2, 13.3, 13.4, 13.10**

### Property 19: Deleting the spec file always fails, regardless of what else changed

For any key K and any set of changed files that includes the deletion of `packages/sources/sources/K.json`, `checkScope` fails and names that path, even when every other changed file is within `Allowed_Paths(K)`.

**Validates: Requirements 13.5**

### Property 20: Printed paths and raw keys are always quoted, escaped and bounded

For any string, `printableLine` returns that string JSON-quoted, with every character outside the printable ASCII range escaped, and the result cut at 200 characters.

**Validates: Requirements 13.9, 15.8, 17.5**

### Property 21: parseSpec failure never leaks the spec text

For any text that fails `parseSpec` (malformed JSON, or JSON that fails a validation rule), the scope check's output contains the `SpecError`'s field path and never contains the input text verbatim.

**Validates: Requirements 14.2**

### Property 22: A spec key mismatch with the file's key always fails, naming path "key"

For any key K and any spec text whose own `key` field differs from K, the scope check fails with a `SpecError` path of exactly `key`.

**Validates: Requirements 14.3**

### Property 23: The class change diff equals a reference diff over the union of keys

For any two class maps (including one being the sentinel `'none'` for a city new to main, and including maps where a part exists in only one version), the set of `(partPath, rawKey)` pairs `diffClassMaps` prints as changed equals the set of pairs whose class differs between the two maps under a straightforward reference comparison over the union of their keys.

**Validates: Requirements 15.4, 15.5, 15.6, 15.12**

### Property 24: Toward-non-lead marking is exactly the severity-decreasing and newly-non-lead changes

For any two class maps, the set of diff lines marked `towardNonLead` equals exactly the set of keys whose new class has lower severity than its old class under `SEVERITY_ORDER`, with a removed key read as unknown, plus the keys that are newly added with class `non-lead`. Removing a lead or galvanized-requiring-replacement key is marked. Removing a non-lead key is not.

**Validates: Requirements 15.7, 15.13**

### Property 25: Diff lines are always printed in a fixed order

For any two class maps spanning multiple declared parts, the printed diff lines are ordered first by declared-part path in `declaredParts` order, then by raw key in code-point order.

**Validates: Requirements 15.9**

### Property 26: The class change diff never throws

For any two values accepted as class maps, including maps with non-string values, empty maps, and maps with inherited-name keys, `diffClassMaps` returns a result and never throws.

**Validates: Requirements 15.11**

### Property 27: The confirm lines are a pure, total function of the spec's own fields

For any spec whose `testBuilding` and `publisherPage` satisfy the validator's own rules, the printed confirm lines equal the fixed template applied to those two fields, and printing them never changes the pass/fail outcome of the surrounding check.

**Validates: Requirements 16.1, 16.2, 16.3**

### Property 28: Malformed invocation arguments always exit 2 without running git

For any argument list whose length is not exactly four, or that contains an empty string, `main` prints the usage line, runs no git command, and returns exit code 2.

**Validates: Requirements 12.2**

### Property 29: A non-agent author always short-circuits cleanly

For any pair of distinct strings (author, botLogin), compared as exact case-sensitive text, `main` prints the not-an-agent message, runs no git command, and returns exit code 0.

**Validates: Requirements 12.3, 12.4**

### Property 30: The exit code and final line always agree with the pass/fail outcome

For any scenario built from the scope and validation checks above, the process exits 0 with a final line `agent-scope: pass` exactly when every check passed, and otherwise exits 1 with a final line starting with `agent-scope: fail`.

**Validates: Requirements 17.1, 17.2**

### Property 31: The field list, when it succeeds, is always sorted by name and repeatable

For any list of valid `{name, type}` entries in any order, with no duplicate name and no more than `MAX_FIELD_COUNT` entries, `queryFieldList` returns those same entries sorted by `name` in code-point order, and calling it again over the same reply returns an identical result (round trip through sorting, and idempotence).

**Validates: Requirements 22.2, 22.18**

### Property 32: An invalid reply never produces a fields outcome

For any reply that is not valid for the spec's dialect, including a missing field list, a list that is not an array, an entry that is not an object, an entry with no string `name`, or an entry with a non-string `type`, `queryFieldList` returns `{ kind: 'failed', reason: 'bad-shape' }` and never a `fields` outcome.

**Validates: Requirements 22.11, 22.19**

### Property 33: A duplicate name or an oversized list always fails as bad-shape

For any list of entries that contains two entries with the same final name, or that has more than `MAX_FIELD_COUNT` entries, `queryFieldList` returns `{ kind: 'failed', reason: 'bad-shape' }`, whether the oversized or duplicated list comes from a single-resource dialect or from either resource of a CKAN spec with an `addressTable`.

**Validates: Requirements 22.12, 22.13**

### Property 34: A transport failure always passes its own reason through unchanged

For any `FailReason` a guarded read can produce (`scheme`, `timeout`, `too-large`, `tls`, `redirect-host`, `redirect-limit`, `http-status`, `network`, `bad-json`), `queryFieldList` returns `{ kind: 'failed', reason }` with that same reason, for every dialect.

**Validates: Requirements 22.10**

### Property 35: A key written twice in one object is always found, with its path

For any JSON text built from objects (as lists of key and value entries, nested in objects and lists), `findRepeatedKey` reports a repeat exactly when some object writes a key twice, comparing keys by decoded value, and names the path of the first repeat in text order. The same key in two different objects is not a repeat. For any generated valid spec with no repeat, `parseSpec` accepts the text. For any generated valid spec text with the `key` field written a second time, `parseSpec` throws a `SpecError` whose path is `key`.

**Validates: Requirements 1.7, 1.8, 1.9**

### Why some criteria share one property

Several acceptance criteria describe the same underlying guarantee from different angles and were consolidated above rather than kept as separate properties:

- Requirements 15.4, 15.5, 15.6 and 15.12 all describe the same reference-diff guarantee; 15.5 and 15.6 are the special cases of 15.12 where one side of the comparison is empty, so they are covered by generating class maps where one side is `'none'` or a part is entirely absent, rather than by three separate properties.
- Requirements 2.2, 2.4, 2.11 and 2.12 are the same "output order is sort-by-order, independent of input order" guarantee, stated once as Property 3 and exercised by permutation-based generation.
- Requirements 13.2, 13.3 and 13.10 are the positive and negative sides of one scoping guarantee, stated once as Property 18.
- Requirements 13.9 and 15.8 use the identical formatting primitive (`printableLine`) on two different kinds of string (file paths and raw class-map keys); they are one property (Property 20) applied to both call sites, with 17.5's "every line cut at 200 characters" folded in as the same bound restated at the output level.
- Requirements 16.3 and 17.1/17.2 both state "this does not change the pass/fail outcome"; 16.3 is folded into Property 27 directly, since it concerns only the two confirm lines, while 17.1/17.2 remain their own property (Property 30) because they cover every failure path, not just the confirm lines.
- Requirement 17.4 and 17.7 state the same no-leaked-address guarantee; this is covered by construction rather than as a dedicated generated-input property: Property 20's bounded, escaped printing primitive is the only way any string reaches the output, and the data model section enumerates every value that is printed, so no address-shaped value from a fixture or spec field other than the one `testBuilding` line can reach the output. A unit test (not a property test) plants an address-shaped string in a fixture file and asserts it is absent from a captured run's output, as a concrete check alongside this structural argument.
- Requirement 22.17's list of reply shapes to cover (missing list, non-array, no name, duplicate name, oversized, transport failure) is one acceptance criterion naming test cases rather than a separate guarantee; its cases are split across Properties 32, 33 and 34 by failure kind, and its CKAN-with-`addressTable` case is covered by generating both the merged case and each single-resource failure case under the same properties, rather than as a fourth property.
- Requirement 22.4 to 22.7 (one per dialect's request shape and field names) are facts about each `Dialect_Field_Reader`'s own URL and reply reading, not a cross-input property; they are covered by one unit test per dialect using a recorded good reply, listed in the Testing Strategy, with Properties 31 to 34 then applying uniformly across all three dialects' already-translated `{name, type}` output.

## Error Handling

- **Spec validation failures** (Requirements 1, 5): `assertValidSpec` throws `SpecError` with a `field` path, exactly as it does today for every other field. A spec that fails validation never loads into `specs` (C3); there is no default `order` or default `testBuilding`.
- **Generator failures** (Requirement 2): `GenError` carries the offending file name(s) and a human-readable reason. `main` catches it, prints the message to stderr, exits non-zero, and performs no write to the output path, so a half-written or stale registry is never produced (Property 5).
- **Registry load failures** (Requirement 3): unchanged. `register()` throws synchronously at module evaluation; any script or app that imports `@aavi/sources` and gets a thrown error at import time is exactly today's behavior for a bad bundled spec.
- **Scope check failures** (Requirements 12 to 17): every failure path is a named, bounded, non-throwing outcome from `main`'s point of view. `listChangedFiles` raises a `ScopeFault` with a kind (`git-timeout`, `git-output-cap`, `git-failed`) that `main` catches and turns into `agent-scope: fail` with that kind printed; it never lets a raw git stderr or stdout fragment reach the output (C40). `checkScope`'s failures carry an `offending` path list that is always printed through `printableLine`, never as raw text. `diffClassMaps` is specified to never throw (Property 26), so a malformed class map in either the base or pull request spec cannot crash the check; such a map is instead treated the same as a map with no matching keys for the affected entries.
- **Workflow-level failures**: a failing `agent-scope` or `tests` job is GitHub's own required-check failure, blocking merge once branch protection requires the check; the workflow itself sets no custom retry or fallback behavior.
- **Field list failures** (Requirement 22): every failure is a named, non-throwing `{ kind: 'failed', reason }` from `queryFieldList`'s point of view; there is no default or partial field list for any failure (C3, C21). A guarded-read failure passes its own `FailReason` through unchanged. A shape failure, a duplicate name, or a list over `MAX_FIELD_COUNT` is always `'bad-shape'`, never a thrown error, so the Crew App's daily job can treat every outcome of `queryFieldList` as data and never needs a try/catch around it.

## Testing Strategy

**Unit tests** cover concrete examples and integration points: the Known_Nine's fixed `order` and `testBuilding` values (Requirement 1.4, 5.6), the `CODEOWNERS` file's exact two lines (Requirement 11), the workflow YAML's structural facts (triggers, permissions, job shape, SHA pinning, and `persist-credentials: false` on every `actions/checkout` step: Requirements 18, 19), package and lockfile version strings (Requirement 20.4), the one test asserting the Known_Nine are the registry's first nine keys in order (Requirement 10.2), the fixed "no changed files" message (Requirement 13.7), fault injection for git timeouts and output caps using a handful of representative cases rather than generated ones (Requirement 13.8, 17.6), the clean-clone build smoke test (Requirement 20.3), and the delivery report's own repository-relative-path check (Requirement 21.9, 21.10).

**Property tests** (vitest + fast-check, minimum 100 runs each) cover the universal properties listed above: validator boundaries for `order` and `testBuilding`, the generator's sort-and-report behavior, the registry's round trip and prototype-safety guarantees, the buildings table's mirroring of the registry, the recorder's address-matching regex, the privacy scan's per-city allowance boundary, and the scope check's path-scoping, diff, formatting and exit-code behavior. Each property test is tagged with a comment referencing its design property number, for example:

```ts
// Feature: city-as-data, Property 18: For any set of changed file paths that all fall under
// the Allowed_Paths of some single key K matching the Key_Pattern, checkScope returns
// { ok: true, key: K }. For any set that includes a path outside every key's Allowed_Paths,
// checkScope fails and names every offending path.
it('accepts a single key and rejects anything outside it', () => {
  fc.assert(fc.property(/* generators for changed-file sets */, (files) => { /* ... */ }), { numRuns: 100 });
});
```

Generators are built from the existing `Key_Pattern` (`^[a-z][a-z0-9]{0,31}$`), the fixed `Class` union, and small path-shape generators (a key, a sub-path under `src/`, `scripts/`, `.github/`, or `packages/sources/test/fixtures/<key>/`), so every generated case stays inside the shapes the acceptance criteria actually describe.

For the field list, **unit tests** (using the scripted `Fake_Fetch`, per Requirement 22.17) cover each dialect's own good reply shape (one per dialect, pinning the exact request URL and the exact `name`/`type` translation), the CKAN-with-`addressTable` case with both resources, a reply missing its field list, a non-array list, an entry with no `name`, and a transport failure. **Property tests** (vitest + fast-check, minimum 100 runs each) cover Properties 31 to 34: sorting and repeatability, every invalid-shape case, duplicate names and the size cap, and transport failure pass-through, each tagged the same way as the other property tests in this design, for example:

```ts
// Feature: city-as-data, Property 31: For any list of valid {name, type} entries in any order,
// with no duplicate name and no more than MAX_FIELD_COUNT entries, queryFieldList returns those
// same entries sorted by name in code-point order, and calling it again gives an identical result.
it('sorts fields by name and is idempotent', () => {
  fc.assert(fc.property(/* generator for a valid field list, any order */, (fields) => { /* ... */ }), { numRuns: 100 });
});
```

Two kinds of criteria are deliberately not covered by any test, because they are process obligations rather than code behavior: Requirement 4.2 ("test files name a city only where pinning known facts on purpose" is an authoring judgment, checked at review) and Requirement 21's delivery-report obligations (stating counts, running local scope-check scenarios, cleaning up branches), which the builder fulfills directly rather than through an automated test. Requirement 23 (the shape of `tasks.md` itself, its `- Files:` lines, its wave structure, and its checkpoints) is a planning-document rule the builder follows while writing the task list, not a property of the shipped code; `tasks.md` is reviewed against it directly rather than through a vitest file.
