# Design Document

## Overview

M8 fixes sixteen findings from the backend review, in two packages: the engine (`packages/sources`, bumped to version 0.11.0) and the site (`apps/web`). Each fix closes one gap named in `docs/security/threat-model.md`. The work is read-and-patch, not a rewrite: every function this design touches already exists, and the design states its real name and file so the tasks phase edits the right place.

Two requirements stop short of a code change. Requirement 2 produces a report for the owner and waits for a reply before any class map is touched. Requirement 16 is a list of commands only the owner can run, including pasting ten `fieldsHash` values; the agent does not fill those in.

This design confirmed every name against the current source. Three names in the requirements document differ from what the code actually exports, and the differences are called out below so the tasks phase does not chase a name that does not exist.

### Names confirmed against the code, and three corrections

| Requirement text | Actual name | File |
|---|---|---|
| `combine` | `combine` | `packages/sources/src/route.ts` |
| `lookupAtMatch` | `lookupAtMatch` | `packages/sources/src/route.ts` |
| `checkSample` | `checkSample` | `packages/sources/src/sample.ts` |
| `queryFieldList` | `queryFieldList` | `packages/sources/src/feed.ts` |
| `agent-scope.ts` | `agent-scope.ts` | `packages/sources/scripts/agent-scope.ts` |
| `guard.ts` | `guard.ts` | `apps/web/src/guard.ts` |
| `env.ts` | `env.ts` | `apps/web/src/env.ts` |
| `limits.ts` | `limits.ts` | `apps/web/src/limits.ts` |
| routes under `apps/web/app/api` | confirmed: `api/lookup/route.ts`, `api/check/route.ts`, `api/count/route.ts`, `api/cities/route.ts` | `apps/web/app/api/*/route.ts` |
| `db/schema.sql` | `schema.sql` | `apps/web/db/schema.sql` |
| `attack.mjs` | `attack.mjs` | `apps/web/db/attack.mjs` |
| `censusRow.ts` | `censusRow.ts` | `packages/sources/src/censusRow.ts` |
| `prove-live.ts` | `prove-live.ts` | `apps/web/scripts/prove-live.ts` |
| `census.ts` | `census.ts` | `packages/sources/src/census.ts` |
| `epa.ts` | `epa.ts` | `packages/sources/src/epa.ts` |
| **Correction 1**: Requirement 10.2 says "SHALL NOT call `Redis.fromEnv()`", implying the site currently calls it directly. The actual call site is `apps/web/src/limits.ts`, function `createLimits`, inside the lazily evaluated `store()` closure: `redis ??= Redis.fromEnv();`. The fix replaces that one line. |
| **Correction 2**: There is no `db/migrate.mjs` file today. Requirement 13.6 and 13.7 describe a script that does not exist yet; the closest existing script is `apps/web/db/setup.mjs`, which creates roles and runs `schema.sql` but is not meant for a safe re-apply against an existing database with existing data. Requirement 13.6 names a new file to create, not an existing one to edit. |
| **Correction 3**: Requirement 1.1 names `fieldFingerprint(fields)` as something the Engine exports. No such function exists yet anywhere in `packages/sources/src`. The nearest existing code is `queryFieldList` in `feed.ts`, which returns a sorted, de-duplicated `FieldInfo[]` (name and type only, no coded-value codes) with no hashing step. `fieldFingerprint` is new code, and the coded-value-code capture in `queryFieldList`'s ArcGIS path (Requirement 1.3) is also new: today `arcgis.ts`'s `readFieldList` reads only `name` and `type` from each field entry, never `domain.codedValues`. |

### Scope boundaries

- No file under `docs/security/` changes (Requirement 16.6).
- No change touches `apps/web/app` routing structure beyond the four existing route files (`routes.list.test.ts` already locks this down).
- The ten live `fieldsHash` values are pasted by the owner, never written by the agent (Requirement 16.3).

## Architecture

The engine and the site keep their existing shape: `packages/sources` holds the one normalizer and classifier, `apps/web` calls it and never copies logic (`tech` steering, C8). M8's changes slot into four existing seams:

1. **Field fingerprint seam** (new): `feed.ts` gains `fieldFingerprint`, and its ArcGIS field-list reader gains coded-value capture. `route.ts`'s `lookupAtMatch` and `sample.ts`'s `checkSample` gain a field-list check before they trust a source's shape, backed by a per-process, 15-minute cache. `route.ts`'s `combine` gains one more non-definite case. `spec.ts` gains the `fieldsHash` schema rule.
2. **Address and confirmation seam** (existing, extended): `address.ts`'s `rowAddress`, `where.ts`'s `buildCandidateWhere`, and `confirm.ts`'s row-keeping logic in `lookup.ts` gain fraction and unit handling for the split address pattern, and a new "unconfirmed, not kept" row class feeds a corrected no-row outcome in `matchAtGeocoded`.
3. **Classification seam** (existing, extended): `classify.ts`'s `sideResult` gains a null-class case for a side with no official part, threaded through `answer.ts`, `sample.ts`, and the two route body builders in `apps/web/app/api/lookup/route.ts` and `apps/web/app/api/check/route.ts`.
4. **Site request-handling seam** (existing, extended): `guard.ts` gets stricter raw-query-string checks, `limits.ts` gets a bounded count-refresh label and drops `Redis.fromEnv()`, the four route files get time budgets, and `cities.ts` gains a drop-detection calculation.

```mermaid
flowchart TD
    subgraph Engine [packages/sources]
        FEED[feed.ts: queryFieldList, fieldFingerprint] --> ROUTE[route.ts: lookupAtMatch, combine]
        FEED --> SAMPLE[sample.ts: checkSample]
        SPEC[spec.ts: fieldsHash schema rule] --> FEED
        ADDR[address.ts: rowAddress] --> WHERE[where.ts: buildCandidateWhere]
        WHERE --> LOOKUP[lookup.ts: matchAtGeocoded]
        CONFIRM[confirm.ts: row verdicts] --> LOOKUP
        CLASSIFY[classify.ts: sideResult] --> ANSWER[answer.ts: buildAnswer]
        CLASSIFY --> SAMPLE
        ANSWER --> ROUTE
    end
    subgraph Site [apps/web]
        GUARD[guard.ts] --> PIPE[pipeline.ts]
        LIMITS[limits.ts] --> PIPE
        PIPE --> LKR[api/lookup/route.ts]
        PIPE --> CKR[api/check/route.ts]
        PIPE --> CTR[api/count/route.ts]
        PIPE --> CIR[api/cities/route.ts]
        CITIES[cities.ts: countDrops] --> CIR
    end
    ROUTE --> LKR
    SAMPLE --> CKR
```

## Components and Interfaces

### 1. Field fingerprint (`packages/sources/src/feed.ts`, `dialects/arcgis.ts`, `src/spec.ts`, `scripts/gate.ts`, new `scripts/fingerprint.ts`)

**New export, `feed.ts`:**

```ts
export function fieldFingerprint(fields: readonly FieldInfo[]): string
```

Takes the `FieldInfo[]` that `queryFieldList` already produces (sorted by name, de-duplicated, size-capped), extends `FieldInfo` with an optional `codes?: readonly string[]` member (sorted coded-value codes, only present when the dialect publishes a domain), and returns `createHash('sha256').update(JSON.stringify(...)).digest('hex')` over the sorted entry list. Sorting happens once, in `queryFieldList`, so `fieldFingerprint` itself is a pure function of its input and needs no further sorting beyond the coded-value list within an entry.

**`FieldInfo` interface, `feed.ts`:**

```ts
export interface FieldInfo {
  name: string;
  type: string;
  codes?: readonly string[];
}
```

**ArcGIS dialect change, `dialects/arcgis.ts`:**

`readFieldList`'s loop over `body.fields` currently reads only `entry.name` and `entry.type`. It gains a read of `entry.domain`, and when `domain.type === 'codedValue'` and `domain.codedValues` is an array of `{ code: string | number }`, it collects the codes, converts each to its string form, sorts them, and attaches them as `codes`. Any other `domain` shape (range domain, no domain, malformed) leaves `codes` undefined, matching the requirement's "where the dialect publishes them" qualifier. Socrata and CKAN never publish coded-value domains in their metadata replies, so their `readFieldList` functions are unchanged.

**`fieldFingerprint`'s input set (Requirement 1.2):** the caller assembles the field list from the same functions that already build `candidateFields` and `classifierFields` in `feed.ts`, plus the row-date field. A new private helper, `fingerprintFields(spec)`, unions: `partFields(spec)` (already exists), `spec.addressField`, `spec.houseNumberField` (if present), `spec.fractionField` (new, see Component 2), `spec.unitField` (new, see Component 2), `spec.cityField` (if present), `spec.zipField` (if present), and the row-date field when `spec.asOf.kind === 'row-field'`. This mirrors `candidateFields` but is driven by the spec's shape, not by what `queryFieldList` happens to return that day, so the fingerprint input list is deterministic from the spec alone. Note: the live Field_Fingerprint compared against Fields_Hash is still computed over what `queryFieldList` actually read from the city's server (Requirement 1.1's "sorted list of entries" is the live list); `fingerprintFields` only decides which live field names the gate and the hash check care about when a dialect's metadata reply contains more fields than the spec reads. In practice `fieldFingerprint` is called with the live `FieldInfo[]` filtered to the names in `fingerprintFields(spec)`, so a city adding an unrelated column never changes the hash. C14's "a new field the spec does not read raises a flag but does not stop answers" still holds, enforced by the gate separately, not by the hash.

**Package entry (Requirement 1.14):** `src/index.ts` re-exports `fieldFingerprint`, `fingerprintFields` and the `FieldInfo` type from `feed.ts`. The packed package must carry both functions, because the Crew App installs the packed copy and has to compute the same fingerprint as the Site. The package version is 0.11.2.

**Census row fields line (Requirements 1.16 and 1.17):** the Crew App 0.5.0 writes `codes` on each field entry of a fields line, because the fingerprint covers ArcGIS coded values. `parseFieldsLine` in `censusRow.ts` accepts `{ name, type, codes? }` per entry. `codes`, when present, must be an array of strings, held to the same count and length caps the file already applies to names. Any other value for `codes`, and any other unknown key on an entry, is refused. The stored row is unchanged: it keeps `field_count` and `fields_hash` only, and no code is stored (C48). The census push refused four real lines on 2 December because this key was unknown.

**`spec.ts` schema change:**

A new required `fieldsHash` field, string, exactly `/^[0-9a-f]{64}$/`, added to `REQUIRED_FIELDS` and checked by a new `checkText`-style assertion. Every one of the ten source JSON files gets a `fieldsHash` property; the agent writes a syntactically valid 64-character placeholder (the string `"0".repeat(64)`, which never matches a real SHA-256 by chance but satisfies the schema so the build and other tests keep running) and the owner replaces each with the output of `npm run fingerprint -- <key>` as the final, owner-run task.

**New script, `scripts/fingerprint.ts`:** a thin CLI, same shape as `scripts/census.ts` (`main(argv, io, deps)`, `isEntryPoint()` guard, `npm run fingerprint -w @aavi/sources --` wiring in `package.json`). It resolves the source by key, calls `queryFieldList`, filters to `fingerprintFields(spec)`, calls `fieldFingerprint`, and prints the hex string on its own line. It prints only the hash (or `error: <kind>`), never a field name or a raw value from the reply, consistent with every other script's C40 discipline.

**Gate change, `scripts/gate.ts`:** `main` already calls `queryCount` and `queryPartGroups`; it gains a `queryFieldList` call before those, filters to `fingerprintFields(spec)`, computes `fieldFingerprint`, and prints `fields sha256 live: <hash>` followed by `fields sha256 spec: <spec.fieldsHash>`. When they differ, `fail('fields-changed')` (a new `GateKind` member) runs before the existing count and value scan, so a structural mismatch is reported without also dumping a long values table that may now be meaningless.

**Field-list cache (Requirement 1.7):** a new module-level `Map<string, { fields: FieldInfo[]; fetchedAt: number }>` inside `feed.ts`, read and written by a new function `cachedFieldList(spec, deps)` that wraps `queryFieldList`. `lookupAtMatch` (via a new helper in `route.ts`) and `checkSample` (in `sample.ts`) call `cachedFieldList` instead of `queryFieldList` directly before they proceed with a candidate query. A cache hit younger than 15 minutes (using `deps.now?.() ?? Date.now()`, so tests can control the clock) returns the stored list with no network call; an expired or missing entry calls `queryFieldList` and stores the result keyed by `spec.key`. A failed read (`{ kind: 'failed', ... }`) is never cached, so the next call retries rather than pinning a transient failure for 15 minutes.

**Where the check runs:** inside `lookupAtMatch` (`route.ts`), after `matchAtGeocoded` would otherwise proceed, and inside `checkSample` (`sample.ts`), both call `cachedFieldList(spec, deps)` first:

- Failed read leads to returning `source-unavailable` with no class (Requirement 1.8), matching the existing catch-all shape used everywhere else in these two functions.
- Succeeded, but `fieldFingerprint(filtered) !== spec.fieldsHash` leads to returning a new non-answer state, `source-changed`, with no class (Requirement 1.9).

**`types.ts` change:** `NonAnswerState` gains `'source-changed'`. Because `NonAnswer`'s plain-state branch is `Exclude<NonAnswerState, 'more-than-one-address' | 'confirm-address' | 'not-covered' | 'could-not-confirm-utility'>`, `'source-changed'` automatically lands in the plain `{ state }`-only branch with no code change to the `NonAnswer` union itself (Requirement 1.10 is satisfied by this existing type structure, not by new code).

**`combine` change (`route.ts`), Requirements 1.11 and 1.12:** the function's existing per-result loop (`else if (r.state !== 'no-exact-match') unavailable = true;`) treats every non-definite, non-`could-not-confirm-unique-match` state as `unavailable`. That loop is replaced with a loop that tracks three booleans instead of two: `unavailable`, `unconfirmed` (unchanged), and a new `onlySourceChanged` tracking flag initialized `true` and set `false` the moment any non-definite result is anything other than `source-changed` or `no-exact-match`. A `could-not-confirm-unique-match` result is a different kind of non-definite result, so it also sets the flag `false`. The decision order becomes:

1. If `unconfirmed` and no `source-changed` result is present, the result is `could-not-confirm-unique-match` (unchanged).
2. Else if there is at least one `source-changed` result and no other kind of non-definite result, the result is `source-changed`. A `source-changed` result together with a `could-not-confirm-unique-match` result is not this case, because two kinds of non-definite result are present.
3. Else if `unavailable` or a `source-changed` result is present with another non-definite kind, the result is `source-unavailable`.
4. Else the existing answer-count branching applies (unchanged).

This reproduces Requirement 1.11 ("the only kind of non-definite result") and 1.12 ("any non-definite result is not source-changed" leads to unavailable) exactly, and gives `source-unavailable` when `source-changed` meets `could-not-confirm-unique-match`.

### 2. Split-address fraction and unit fields (`packages/sources/src/types.ts`, `address.ts`, `where.ts`, `confirm.ts`, `lookup.ts`, `spec.ts`, `sources/pittsburgh.json`)

**`types.ts`:** `SourceSpec` gains two new optional fields, following the existing `houseNumberField` pattern exactly:

```ts
fractionField?: string;
unitField?: string;
```

**`spec.ts`:** both are checked with `checkIdentifier`, only accepted when `Object.hasOwn`, and both are added to `OPTIONAL_FIELDS`. Per Requirement 3.1, they are accepted on any spec using `addressPattern: 'split'` (the schema does not require `houseNumberField` to co-occur beyond the existing split-pattern rule already requiring it). `checkDuplicateFields` gains `fractionField` and `unitField` to its field-name collision check, same as every other declared field.

**`address.ts`, `rowAddress`:** the split-pattern branch currently builds `` `${trimmedNumber} ${trimmedStreet}` ``. It becomes: read `spec.fractionField` from the row when declared; if the trimmed fraction value is non-blank, insert it between the number and the street: `` `${trimmedNumber} ${trimmedFraction} ${trimmedStreet}` ``; otherwise keep the existing two-part join (Requirement 3.3). "Blank" uses the same trim rule already applied to the house number and street (`trimEdges`, then checking for `''`), not `engineKeyFor`, since this is address-building, not classification.

**Unconfirmed-row handling for a non-blank unit (Requirement 3.4):** today, a feed row with a declared `unitField` has no special handling: `rowAddress` ignores `unitField` entirely, so a unit row's geocoded address check runs against the bare street address same as a unit-less row, and because it is the same address text, the Geocoder comparison in `rowPasses` can legitimately return `keep`, letting a different unit's record answer for the plain house. The fix adds a check at the start of `confirm.ts`'s `rowPasses`, right after the town and zip checks and before the address-based Geocoder call: if `spec.unitField` is declared and the row's trimmed unit value is non-blank, return a new `RowVerdict` member, `'unconfirmed-unit-present'`. `toConfirmResult` maps this new verdict to `'unconfirmed'` (it already maps every `'unconfirmed-*'`-prefixed verdict that way via `verdict.startsWith('unconfirmed-')`, so no change is needed there beyond adding the verdict name to the `RowVerdict` union). This guarantees a unit row is counted in `confirmed.unconfirmed`, never in `confirmed.kept`, matching "SHALL NOT keep the row" exactly, and matching `unconfirmedIsMoreSevere`'s existing severity comparison without any change to that function.

**`pittsburgh.json`:** gains `"fractionField": "PROPERTYFRACTION"` and `"unitField": "PROPERTYUNIT"`, gated on the owner's confirmation that both live columns exist (Requirement 3.2, 3.6). Until that confirmation lands, the task that edits `pittsburgh.json` is marked owner-blocked in `tasks.md`; the schema and logic changes above ship and are tested with a synthetic spec fixture, independent of whether Pittsburgh's real spec is updated yet.

### 3. No-row outcome distinguishes "ruled out" from "could not confirm" (`packages/sources/src/lookup.ts`)

**Current code**, `matchAtGeocoded`:

```ts
if (confirmed.kept.length === 0) return nonAnswer('no-exact-match');
```

This line runs regardless of whether `confirmed.unconfirmed` is empty. Requirement 5 corrects it: when no row is kept, the outcome depends on whether any candidate was left unconfirmed (town, zip, or address unusable, a non-singular Geocoder match, or now a present unit).

**New code:**

```ts
if (confirmed.kept.length === 0) {
  return confirmed.unconfirmed.length > 0
    ? nonAnswer('could-not-confirm-unique-match')
    : nonAnswer('no-exact-match');
}
```

This sits before the existing `unconfirmedIsMoreSevere` check (which only applies once at least one row is kept), so the function's shape becomes: no candidates at all leads to `no-exact-match` (unchanged, handled earlier by `feed.rows.length === 0`); candidates exist, none confirmed, some unconfirmed leads to `could-not-confirm-unique-match` (new); candidates exist, none confirmed, none unconfirmed (every candidate was a proven non-match: wrong town, wrong zip, or the Geocoder placed it elsewhere) leads to `no-exact-match` (unchanged meaning, now reached by a narrower condition); candidates confirmed, but an unconfirmed one is more severe, leads to `could-not-confirm-unique-match` (unchanged, existing `unconfirmedIsMoreSevere` branch below).

### 4. Side with no official part reads as null, not a hidden class (`packages/sources/src/classify.ts`, `types.ts`, `answer.ts`, `sample.ts`, route bodies)

**Current code**, `classify.ts`, `sideResult`:

```ts
function sideResult(side: ReadSide | undefined): SideResult {
  if (!side) return 'not-published';
  const raiseClasses = side.raise.map((p) => p.class);
  const cls = side.official
    ? applyRaise(side.official.class, raiseClasses)
    : overallClass(raiseClasses);
  const parts = side.official ? [side.official, ...side.raise] : side.raise;
  return { class: cls, parts };
}
```

When `side.official` is absent but `side.raise` is non-empty (a side declared with only `raiseOnly` parts), today's code calls `overallClass(raiseClasses)`, which can return `'non-lead'` whenever every raise-only value happens to map to `'non-lead'`, inventing a non-lead classification for a side the city never officially classified. This is exactly the gap Requirement 4 closes.

**`types.ts` change:** `SideRecord['class']` becomes `Class | null`, so `SideResult` is `(SideRecord with class: Class | null) | 'not-published'`. `'not-published'` keeps meaning "the spec declares no such side"; the new `class: null` case means "the spec declares only descriptive fields for this side, so the city gave this side no official status", a distinct, now-representable state (Requirement 4.1).

**`classify.ts` change:**

```ts
function sideResult(side: ReadSide | undefined): SideResult {
  if (!side) return 'not-published';
  const raiseClasses = side.raise.map((p) => p.class);
  const cls = side.official ? applyRaise(side.official.class, raiseClasses) : null;
  const parts = side.official ? [side.official, ...side.raise] : side.raise;
  return { class: cls, parts };
}
```

**`overallClass` and `classifyRecord` unaffected (Requirement 4.2):** `classifyRecord`'s `officials` array is already built only from `whole`, `util?.official`, `home?.official`. It never read `util`/`home`'s computed `sideResult` class, so the overall and base class computation is untouched by this change. The side's displayed `class` field was already cosmetic with respect to the overall answer whenever an official part existed; this fix only changes what gets displayed when no official part exists, which is exactly the case `classifyRecord` already excludes from `officials` (and already requires at least one of `whole`, `util.official`, `home.official` to exist, enforced by the "needs an official part for every side" throw when there is no `wholeLine`). So the overall class a visitor sees is provably unchanged for every input. The exhaustive-equivalence property in Correctness Properties formalizes this.

**`answer.ts`, `sample.ts`, route bodies:** none of `buildAnswer`, `checkSample`'s `sidePart`, or the two route body-shaping functions (`sideBody` in `apps/web/app/api/lookup/route.ts`, the inline parts-building in `apps/web/app/api/check/route.ts`) currently assume `side.class` is non-null; they all just forward it. `sideBody`'s return type becomes `{ class: Class | null; parts: ... }`, which, being `null` rather than `undefined`, serializes through `JSON.stringify` as the JSON value `null`, directly satisfying Requirements 4.4 and 4.5 ("carry null for a side with a null class") with no body-shaping logic change beyond the type widening. `checkSample`'s `sidePart` helper picks `side.parts.find((p) => p.class === side.class) ?? side.parts[0]`; when `side.class` is `null`, no raise-only part's `class` is ever `null` (raise-only parts only hold real `Class` values from `readPart`), so the `find` always falls through to `side.parts[0]`, which is still correct: the UI shows the first declared raise-only value and the (new, nullable) side class, satisfying Requirement 4.3 with no change to `sidePart` itself.

### 5. Scope check marks locality- and match-changing edits (`packages/sources/scripts/agent-scope.ts`)

`agent-scope.ts` already has `diffClassMaps` for class-map changes and prints them with a `TOWARD_NON_LEAD_SUFFIX` marker (Requirement 6.5, unchanged). It has no equivalent for the fields named in Requirements 6.1 through 6.4. A new function, `diffMatchFields`, compares the old and new parsed specs (the same `oldSpec: SourceSpec | 'none'` and `newSpec: SourceSpec` pair `main` already has in scope) and returns a list of plain-text change lines:

```ts
interface MatchFieldDiffLine {
  field: string;
  before: string; // printableLine'd JSON of the old value, or 'none'
  after: string;  // printableLine'd JSON of the new value
}

function diffMatchFields(oldSpec: SourceSpec | 'none', newSpec: SourceSpec): MatchFieldDiffLine[]
```

It walks a fixed list of top-level and nested paths and reports any that changed by strict value inequality (comparing JSON-stringified values so object or array fields like `locality` compare by content, not by reference):

- Every declared part's `field` and its role (`wholeLine`, `utilitySide.official`, `utilitySide.raiseOnly[i]`, `homeSide.official`, `homeSide.raiseOnly[i]`), built the same way `diffClassMaps` already walks `declaredParts`, but comparing the part path and field name for each slot index rather than the class map contents (Requirement 6.1: "changes a part's field or role").
- `locality` (whole-object comparison), `cityField`, `zipField`, `houseNumberField`, `fractionField`, `unitField`, `exclude` (Requirement 6.2).
- The host of `endpoint`, read via `new URL(spec.endpoint).host` on both sides, so a scheme or path change that keeps the same host is not flagged, matching "the host of a Spec's endpoint" precisely (Requirement 6.3).
- `fieldsHash` (Requirement 6.4).

Each changed entry is printed by `main`. Per Requirement 6.1 through 6.4's wording the mark is the literal string "changes which record answers", not the lead-specific suffix used for class maps (that suffix is specific to the class-map severity direction and does not apply here, since a locality or field-name change is not itself more or less severe; it is a different kind of risk, matching an entirely different home). So the printed line is:

```
match: <printableLine(path)> <before> -> <after> -- changes which record answers
```

cut to `MAX_PRINTED` (200 characters) exactly like every other `say()` call in this file, preserving the existing C41 line-length discipline. This block runs in `main` right after the existing `diffClassMaps` block, before the test-building owner-confirmation lines, so a reviewer sees both kinds of change together.

### 6. Engine housekeeping (`packages/sources/src/census.ts`, `src/epa.ts`)

**`census.ts` byte-order mark:** confirmed present. A byte-level check shows `census.ts` opens with the three bytes `EF BB BF` before its first `import`. The fix re-saves the file without that mark. A repeated comment was named in the requirement but not found by inspection; if the tasks phase finds one (for example a duplicated `// JSON.stringify writes -0 as 0...` line, which currently does appear twice in a row inside the `basis === 'combined sides'` branch) it is collapsed to one occurrence.

**`epa.ts`:** `epaSystemsAt`'s `URLSearchParams` call does not include `resultRecordCount`. It gains `resultRecordCount: '3'`, placed alongside the existing `outFields`, `returnGeometry`, and `f` parameters, consistent with `MAX_SYSTEMS = 3` already capping the parsed result to three systems after the fact. This makes the server-side cap match the client-side cap instead of relying on client-side slicing alone, matching C21's "each upstream query sets its own row limit".

### 7. Guard: exact raw query-string matching (`apps/web/src/guard.ts`)

Today's `runGuard` for GET routes does `[...params.keys()].length > 0` for `count`, and `for (const key of params.keys()) if (key !== 'source') return refuse('bad-query')` plus `sources.length > 1` for `cities` and `check`. This already rejects extra keys and repeated `source` keys by iterating `URLSearchParams`, which is a parsed view, exactly what Requirement 8.5 says must not be the basis of comparison, because `URLSearchParams` normalizes encoding and silently accepts a trailing `?` or a different key ordering as equivalent to no query at all.

The fix adds a raw-string check before the existing parsed-param logic, using `url.search` directly (the raw, still-percent-encoded query string including its leading `?` or empty string):

- `count`: accept only when `url.search === ''`. (Requirement 8.1. This is already effectively true today since `[...params.keys()].length > 0` is reached only when `url.search` is non-empty in the normal case, but a URL like `?` alone, or `?&`, parses to zero keys yet has non-empty raw `search`; today's check would wrongly accept those. The fix changes the test from "no parsed keys" to "raw string is exactly empty", closing that gap.)
- `cities`: accept only when `url.search === ''` or `url.search` matches `/^\?source=[a-z][a-z0-9]{0,31}$/` exactly, with the key validated against `specs.has(...)` after the regex match (Requirement 8.2).
- `check`: accept only when `url.search` matches that same regex exactly, with no empty-search allowance, since `check` already requires a source (Requirement 8.3).

This is implemented as a new small helper in `guard.ts`:

```ts
const SOURCE_QUERY = /^\?source=([a-z][a-z0-9]{0,31})$/;

function exactSourceQuery(search: string): string | null {
  return SOURCE_QUERY.exec(search)?.[1] ?? null;
}
```

and the `count`, `cities`, and `check` branches of `runGuard` are rewritten to check `url.search` first (raw-string equality or this regex) before touching `url.searchParams` at all, so a request with a repeated key, a reordered extra key, a percent-encoded variant of `source` (for example `%73ource`), or a trailing bare `?` is refused by the raw-string check alone, never reaching `URLSearchParams` (Requirement 8.4, 8.5, 8.6). The existing `lookup` branch (POST, body-based) is unaffected.

### 8. Bounded count refresh (`apps/web/app/api/count/route.ts`, `apps/web/src/limits.ts`, `apps/web/src/response.ts`)

Today's `count` route calls `census(spec, deps)` and `sourceAsOf(spec, deps)` directly on every request with no shared draw limit and no in-flight de-duplication. `pipeline.ts`'s per-client limiter already caps callers, but every allowed caller still triggers its own upstream Detroit call.

**New limiter label, `limits.ts`:** `labelCap` already special-cases `'census'` and `'epa'` by name; a third label, `'count-refresh'`, is added with its own cap, 6 per 60 seconds (`LABEL_CAPS.countRefresh = 6`), matching `WINDOW_SECONDS = 60` already defined in the file.

**Route change, `apps/web/app/api/count/route.ts`:** before calling `census`/`sourceAsOf`, the handler calls `beforeRequest('count-refresh')`. If that returns `false`, the handler returns a non-answer outcome (`{ state: 'source-unavailable', ok: false }`, status unchanged at 200 per the existing non-throwing contract) and makes no call to `census` (Requirement 9.6). When the draw succeeds, the subsequent `census(spec, deps)` call still passes `deps.beforeRequest` through to the engine's own `'detroit'`-keyed label exactly as today, so the Detroit-specific cap in `limits.ts` still applies on top of the new count-refresh cap (Requirement 9.3, two independent caps, not one replacing the other).

**In-flight de-duplication (Requirement 9.4):** a module-level variable in the route file, `let inFlight: Promise<HandlerOutcome> | undefined`, holds the one shared refresh promise per server instance. The handler's body becomes: if `inFlight` is set, await and return it; otherwise set `inFlight` to the refresh's promise, await it, clear `inFlight` in a `finally`, and return the result. Every concurrent request within one instance observes the same resolved value, and only one upstream call happens per overlapping burst, independent of the count-refresh label (which still bounds the rate of new refreshes starting, not concurrent waiters on one in-flight refresh).

**Failed refresh caching (Requirement 9.5):** `response.ts`'s `cacheControl` already special-cases `count` with `ok`; the route already sets `ok: asOf !== 'date unavailable'`. The fix extends that `ok` condition to also go `false` whenever the refresh failed outright (caught exception) or the count-refresh label was exhausted, and the route attaches a short cache window for that case through a new field on `HandlerOutcome`, `cacheOverride?: string`, that `pipeline.ts`'s `jsonResponse` call honors ahead of the route-level default (`'public, s-maxage=30, stale-while-revalidate=10'`). The design prefers this approach because it keeps `response.ts`'s `cacheControl` function free of count-route-specific knowledge, preserving the existing route and cache separation.

### 9. Single-source environment reads (`apps/web/src/limits.ts`, `src/env.ts`)

**`limits.ts` change:** `createLimits`'s `store()` closure currently does `redis ??= Redis.fromEnv();`. It becomes `redis ??= new Redis({ url: kvRestApiUrl(), token: kvRestApiToken(), enableTelemetry: false });`, using the two functions `env.ts` already exports. This removes the only call to `Redis.fromEnv()` in the tree, and removes the client library's own internal `process.env.UPSTASH_REDIS_REST_URL` and `UPSTASH_DISABLE_TELEMETRY` reads (confirmed present in the installed `@upstash/redis@1.41.1` package's `nodejs.mjs`) from ever running, satisfying Requirement 10.3's "reads no variable other than" guarantee at the call-site level. `env.ts` itself already reads exactly `DATABASE_URL`, `KV_REST_API_URL`, `KV_REST_API_TOKEN`, and `SOCRATA_APP_TOKEN`, confirmed by the existing `apps/web/test/env.test.ts` Proxy-based test.

**`env.ts`:** unchanged; it already has the right shape. No new export is needed since `kvRestApiUrl()` and `kvRestApiToken()` already exist and already throw `EnvError` on a missing or malformed value, which is the correct failure mode for a store client that must fail closed.

**Code-search test (Requirement 10.4):** a new test does a plain-text scan of every file under `apps/web/src` for the literal substring `Redis.fromEnv`, asserting zero matches, parallel to how `routes.list.test.ts` already scans the file tree for structural facts.

### 10. Per-route time budgets (`apps/web/app/api/*/route.ts`)

`packages/sources/src/route.ts` already races candidate lookups against `TIME_BUDGET_MS` (25 seconds) via `lookupAddress`'s own internal `runCandidates` and `Promise.race`. The `check`, `count`, and `cities` routes have no equivalent budget around their own upstream work (`checkSample`, `census` plus `sourceAsOf`, `readStoreRows`).

A small shared helper is added to `apps/web/src/pipeline.ts`, or a new `apps/web/src/budget.ts` kept separate so `pipeline.ts` stays about request lifecycle, not timing mechanics:

```ts
export async function withBudget<T>(work: Promise<T>, budgetMs: number): Promise<T | 'timed-out'> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const expired = new Promise<'timed-out'>((resolve) => { timer = setTimeout(() => resolve('timed-out'), budgetMs) })
  try {
    return await Promise.race([work, expired])
  } finally {
    clearTimeout(timer)
  }
}
```

- `api/check/route.ts`: wraps the `checkSample(spec, deps)` call: `const raced = await withBudget(checkSample(spec, deps), 25_000)`; if `raced === 'timed-out'`, return the existing `failure()` outcome, already `source-unavailable` with no class (Requirement 11.1, 11.2).
- `api/count/route.ts`: wraps the `Promise.all([census, sourceAsOf])` call with the route's own budget constant, a new `COUNT_BUDGET_MS` set to a value under Vercel's function timeout, for example `20_000` (Requirement 11.3).
- `api/cities/route.ts`: wraps the `readStoreRows(guard.source)` call with its own budget constant (`CITIES_BUDGET_MS`, for example `8_000`, generous for a bounded, parameterized, 2000-row-capped query) (Requirement 11.4).

Each timeout path returns the route's existing `source-unavailable` (check) or `store-unavailable` (count and cities, matching `pipeline.ts`'s existing `FAILURE` table) shape with no class, reusing shapes that already exist rather than inventing new ones.

**`maxDuration` exports (Requirement 11.5):** `api/lookup/route.ts` and `api/check/route.ts` each gain `export const maxDuration = 60` alongside their existing `export const dynamic = 'force-dynamic'`, matching the Next.js route-segment config convention already used for `dynamic`.

### 11. Prove_Live content checks (`apps/web/scripts/prove-live.ts`)

The file already does real shape and content checking (`hasExactKeys`, `validAsOf`, pinned demo-building classes in `lookupCases`). Requirements 12.1 through 12.8 are mostly implemented, with the gaps listed below: `stepCount` checks exact keys and summed counts; `stepLookup` checks `source` and `class` against pinned expectations for `detroit`, `stlouis`, `nys`, and a `not-covered` San Francisco case; `stepCities` checks exact-keyed, non-repeated city entries and an https `publisherPage`; `stepCheck` checks exact keys and per-row shape. Reviewing against the requirement text line by line:

- 12.1 (exact key set per state): already done via `hasExactKeys`.
- 12.2 (`matchedAddress` equals the confirmed choice): this is a gap. `runLookupCase` currently checks `body.source` and `body.class` after a confirm round trip but never re-reads `body.matchedAddress` to compare it against the `choice` string that was sent as `confirm`. The fix adds, immediately after a confirm round trip succeeds, a check that `body.matchedAddress` equals `choice`, failing the step with a descriptive message when it does not.
- 12.3 (pinned classes for the demo buildings): already done for `detroit` (`expectClass: 'lead'`) and implicitly for `not-covered`. This is a gap for the others: `stlouis` and `nys` cases have no `expectClass`, only `expectSource`, and there is no Norfolk case. Per Requirement 12.3's wording ("St. Louis City Hall, Buffalo City Hall and Norfolk City Hall non-lead"), `stlouis` and `nys` gain `expectClass: 'non-lead'` once pinned, and a new `norfolk` case is added (see 12.8).
- 12.4 (owner reads live once to pin the value): this is the owner-run action (Requirement 16) that produces the `expectClass` values added in 12.3 for St. Louis, Buffalo and Norfolk; the agent writes the code path above expecting `'non-lead'` per the requirement text, and the task list carries an owner step to confirm this value against the live site before the pin is trusted in production. If the owner's live read finds a different class, the owner updates the `expectClass` literals directly.
- 12.5 (exact keys on every `/api/cities` entry): this is a gap. `stepCities` currently checks `entry.name` and `entry.publisherPage` individually but never calls `hasExactKeys` on an entry against the full documented shape (`key, name, publisherPage, city, state, status, takenAt, stale, days, fieldsChangedOn`, soon also `countDrops` per Component 12). The fix adds an exact-key check per entry using that list, including `countDrops` once Component 12 ships.
- 12.6 (type checks on count-reply values): this is partially covered. `stepCount` already checks `typeof total === 'number'`, `Number.isSafeInteger`, and the same for each class count. It does not check `typeof body.source === 'string'`, `typeof body.name === 'string'`, or `typeof body.askedAt === 'string'` with a parseable date. The fix adds those three checks alongside the existing ones.
- 12.8 (Norfolk City Hall lookup): Norfolk is a looked-up building like Detroit, not only a class pin. A new `lookupCases` entry, `norfolk`, asks for the Norfolk City Hall street address as the Geocoder takes it (kept in the Building list, not in this document), runs the confirm round trip through the same `runLookupCase` path, and expects `expectSource: 'norfolk'` and `expectClass: 'non-lead'`. After the confirm succeeds, the 12.2 check requires `body.matchedAddress` to equal the `choice` that was sent. A mismatch in source, class or matched address fails the step.
- 12.9 (direct answers and null parts): Census matches the Norfolk City Hall line exactly, so the site answers directly with no choice list (C11). `runLookupCase` therefore accepts either a direct answer or a confirm-address with a single choice, for every building including Norfolk City Hall. Both paths require the exact answer keys, the source, the pinned class and a `matchedAddress` equal to the line Census matched. In `stepCheck`, a part's class may be null, because raise-only parts carry null by design (C2). The row's class must still be one of the four class words.

### 12. `countDrops` on the cities route (`apps/web/src/cities.ts`, `apps/web/app/api/cities/route.ts`)

**`cities.ts` change:** a new pure function,

```ts
export function countDrops(days: readonly CityDay[]): readonly string[]
```

walks `days` (already sorted ascending by `byDay` before this would be called) and, for each day whose `status === 'ok'` and whose `counts` is non-null, compares `counts.lead + counts.unknown` against the same sum from the nearest earlier day that also has `status === 'ok'` and non-null `counts`, skipping over any non-ok days in between. This matches Requirement 14.3's "no previous ok day" meaning the nearest-earlier-ok lookup finds nothing at all, not strictly the immediately prior day. A day is included in the returned list only when the previous ok sum is greater than zero and the current sum is strictly more than 10% lower than it: `current < previous * 0.9` (Requirement 14.4 says exactly 10%, meaning `current === previous * 0.9`, must not be listed, so the comparison is strict `<`, not `<=`). A previous-ok sum of zero is excluded from being a comparison base (dividing from zero is always a 0% or undefined-percent change, never a meaningful drop, and this also sidesteps the "source with zero in the previous day" seed case named in Requirement 14.6).

**`shape` function change:** `CityEntry` gains `countDrops: readonly string[]`, computed as `countDrops(days)` using the already-computed, already-sliced `days` array, so the drop detection runs over the same capped 90-day window already shown, per Requirement 14.5, not a separate unbounded query.

**`api/cities/route.ts`:** no change needed. `shapeCities` already builds the full `CityEntry` objects that the route returns verbatim; `countDrops` becomes part of that object automatically once `cities.ts`'s `shape` function includes it.

### 13. Source-changed routing, link parsing, and Retry-After (`apps/web/app/api/lookup/route.ts`, `apps/web/app/api/check/route.ts`, `apps/web/src/cities.ts`, `apps/web/src/pipeline.ts`, `apps/web/src/response.ts`)

**`api/lookup/route.ts`:** `toBody`'s `switch` already has a catch-all case list (`'address-not-found' | 'no-exact-match' | 'could-not-confirm-unique-match' | 'source-unavailable'`) that maps straight to `{ state: result.state, body: { state: result.state } }`. `'source-changed'` is added to that same case list (Requirement 15.1), no new logic, just widening an existing exhaustive list, which also means TypeScript's exhaustiveness checking on the `LookupResult['state']` union will catch if a future state is added and forgotten here.

**`api/check/route.ts`:** `checkSample` can now return the `source-changed` non-answer (via Component 1's `cachedFieldList` check inside it). `handle`'s current code only checks `'rows' in result`; a `source-changed` result has no `rows` key, so it already falls into the existing `return failure()` path, but `failure()` hard-codes `{ state: 'source-unavailable', ... }`, which would mislabel a `source-changed` result as `source-unavailable`. The fix changes `handle` to check the result's `state` explicitly: if `result.state === 'source-changed'`, return `{ body: { state: 'source-changed' }, state: 'source-changed', ok: false }`; otherwise keep the existing `'rows' in result` check and its `failure()` fallback for every other non-answer shape (Requirement 15.2).

**`cities.ts`, `publisherPage` (Requirement 15.3):** `shape` currently does `publisherPage: spec.publisherPage`, the raw spec string, not a parsed-and-reconstructed `href`. It becomes `publisherPage: new URL(spec.publisherPage).href` (safe without a try/catch because `spec.publisherPage` already passed `checkHttps` at spec-validation time, so parsing cannot fail here; the design still wraps it in a one-line fallback to `spec.publisherPage` on the off chance of an exotic edge case, consistent with the project's general fail-closed-but-never-crash posture).

**`response.ts`, Retry-After (Requirement 15.4):** `tooManyRequests()` constructs its `Response` with `baseHeaders(NO_STORE)` and status 429 but sets no `Retry-After`. It gains a parameter, `tooManyRequests(retryAfterSeconds: number = WINDOW_SECONDS)`, that calls `headers.set('Retry-After', String(retryAfterSeconds))` on the returned headers before constructing the `Response`. `pipeline.ts`'s one call site, `return finish(tooManyRequests(), 'refused')`, passes the window the limiter actually used. Since `pipeline.ts` does not currently know which window fired (the client limiter window is fixed at `WINDOW_SECONDS` from `limits.ts`), the simplest correct value is that same constant, passed down explicitly: `tooManyRequests(WINDOW_SECONDS)`. This keeps `response.ts` free of a `limits.ts` import.

## Data Models

No new persisted data model is introduced. Three existing TypeScript types change shape:

- `packages/sources/src/types.ts`: `SourceSpec` gains `fieldsHash: string`, `fractionField?: string`, `unitField?: string`. `NonAnswerState` gains `'source-changed'`. `SideRecord['class']` widens from `Class` to `Class | null`.
- `packages/sources/src/feed.ts`: `FieldInfo` gains `codes?: readonly string[]`.
- `packages/sources/src/confirm.ts`: `RowVerdict` gains `'unconfirmed-unit-present'`.

The ten JSON spec files each gain one required string property, `fieldsHash`; `pittsburgh.json` additionally gains `fractionField` and `unitField` once the owner confirms the live columns (Requirement 3.2, 3.6).

No change touches `apps/web/db/schema.sql`'s column list or constraint shapes (Requirement 13 is about script and test behavior around the existing `taken_at` window trigger, not a schema change; see Correction 2 above regarding the new `db/migrate.mjs` file, which applies the unchanged `schema.sql`).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system: essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Fingerprint is order-independent and deterministic

*For any* list of field entries (name, type, and optional sorted codes), computing `fieldFingerprint` over the list in any permutation of entry order gives the same hash, and computing it twice over the same list gives the same hash.

**Validates: Requirements 1.1**

### Property 2: Fingerprint changes if and only if the field set changes

*For any* two field-entry lists that differ in at least one entry's name, type, or codes, `fieldFingerprint` gives different hashes for the two lists; for any two lists that are identical as sets of entries, it gives the same hash.

**Validates: Requirements 1.1, 1.6**

### Property 3: ArcGIS coded-value codes are captured and sorted when published

*For any* ArcGIS field-list reply where some fields declare a coded-value domain and others do not, `readFieldList` attaches a `codes` array, sorted ascending, to exactly the fields that declared one, and attaches no `codes` property to the rest.

**Validates: Requirements 1.3**

### Property 4: `fieldsHash` schema acceptance matches its exact shape

*For any* string, `assertValidSpec` accepts it as `fieldsHash` if and only if it is exactly 64 characters of lowercase hex digits.

**Validates: Requirements 1.4**

### Property 5: A failed field-list read never answers and never carries a class

*For any* field-list read failure reason, `lookupAtMatch` and `checkSample` return a result whose only key is `state`, with `state` equal to `source-unavailable`.

**Validates: Requirements 1.8**

### Property 6: A fingerprint mismatch gives `source-changed` with no class

*For any* live field list whose filtered `fieldFingerprint` differs from the spec's `fieldsHash`, `lookupAtMatch` and `checkSample` return a result whose only key is `state`, with `state` equal to `source-changed`.

**Validates: Requirements 1.9, 1.10**

### Property 7: The field-list cache serves one read per 15-minute window

*For any* sequence of calls to the cached field-list reader for one source, spaced less than 15 minutes apart, only the first call reaches `queryFieldList`; a call made 15 minutes or more after the last successful read reaches `queryFieldList` again. A failed read is never cached.

**Validates: Requirements 1.7**

### Property 8: `combine` resolves `source-changed` only when it is the sole non-definite kind

*For any* list of per-source results where every result that is not a definite answer or `no-exact-match` is `source-changed`, and at least one result is `source-changed`, `combine` returns `source-changed`. *For any* list where a `source-changed` result appears together with any other kind of non-definite result, including `could-not-confirm-unique-match`, `combine` returns `source-unavailable`.

**Validates: Requirements 1.11, 1.12**

### Property 9: The lead-word predicate matches exactly the stated token rule

*For any* class-map key string and any assigned class, the Lead_Word_Predicate reports a hit if and only if the key's normalized text contains the word LEAD or the token PB and the assigned class is milder than lead, or the key's normalized text contains GALV, GIP, or GSLRR and the assigned class is milder than galvanized-requiring-replacement.

**Validates: Requirements 2.1, 2.2**

### Property 10: `fractionField` and `unitField` follow the same identifier rule as other declared fields

*For any* string, the spec schema accepts it as `fractionField` or `unitField` if and only if it matches the plain-identifier rule already applied to `houseNumberField`, `cityField`, and `zipField`.

**Validates: Requirements 3.1**

### Property 11: Row address with a fraction inserts it between the number and the street

*For any* house number, street text, and optional fraction text, `rowAddress` on a split-pattern spec returns the house number, then the fraction when it is non-blank, then the street, each separated by one space; when the fraction is blank or absent, it returns the house number and street with no fraction.

**Validates: Requirements 3.3**

### Property 12: A non-blank unit value takes a row out of contention

*For any* candidate row with a declared `unitField` whose trimmed value is non-blank, that row is in `confirmed.unconfirmed` and never in `confirmed.kept`, regardless of every other field on the row.

**Validates: Requirements 3.4**

### Property 13: A side with no official part always reads a null class

*For any* record and any spec where a side (utility or home) declares only raise-only parts and no official part, `classifyRecord`'s result for that side has `class: null`, while its `parts` array still holds every declared raise-only part with its own individually computed class.

**Validates: Requirements 4.1**

### Property 14: A null-class side never changes the overall answer

*For any* record and any spec, the overall class `classifyRecord` returns is identical whether or not a side with no official part is given a null class instead of an invented class; equivalently, for every combination of official classes, raise-only classes, and the presence or absence of an official part on each side, the new code's overall class equals a reference implementation's overall class computed using only the existing official-class and raise rules.

**Validates: Requirements 4.2, 4.6**

### Property 15: A null side class serializes as JSON null in both route bodies

*For any* `Answer` or `CheckResult` whose utility side or home side has `class: null`, the lookup route's body and the check route's body carry `null` at that side's `class` key, not `undefined` and not an omitted key.

**Validates: Requirements 4.4, 4.5**

### Property 16: No kept row with an unconfirmed candidate gives "could not confirm," never "no match"

*For any* set of candidate rows where no row is kept and at least one candidate is in the unconfirmed set, `matchAtGeocoded` returns `could-not-confirm-unique-match`; for any such set where no row is kept and the unconfirmed set is empty, it returns `no-exact-match`.

**Validates: Requirements 5.1, 5.2, 5.4**

### Property 17: Scope check flags every match-affecting field change

*For any* pair of specs differing only in one declared part's field name, or in `locality`, `cityField`, `zipField`, `houseNumberField`, `fractionField`, `unitField`, or `exclude`, or in the host portion of `endpoint`, or in `fieldsHash`, `diffMatchFields` reports exactly that changed field, marked as changing which record answers; for any pair of specs identical in all of these respects, it reports no lines.

**Validates: Requirements 6.1, 6.2, 6.3, 6.4**

### Property 18: The Guard accepts only the exact documented raw query string per route

*For any* raw query string, the Guard accepts a request to `count` if and only if the string is empty; accepts a request to `cities` if and only if the string is empty or matches `^\?source=<key>$` for a registered key; accepts a request to `check` if and only if the string matches `^\?source=<key>$` for a registered key. This holds for adversarial strings built by repeating the `source` key, adding an unrelated key, percent-encoding a character of the key name, or appending a trailing `?` to an otherwise-valid string.

**Validates: Requirements 8.1, 8.2, 8.3, 8.4, 8.5**

### Property 19: The count-refresh label admits at most 6 draws per 60-second window

*For any* sequence of draw attempts against the count-refresh label within a 60-second window, at most 6 succeed; every attempt after the 6th within that window fails and triggers no census call.

**Validates: Requirements 9.2, 9.6**

### Property 20: Concurrent count requests share one upstream call

*For any* number of requests to the count route arriving while a refresh is already in flight on one server instance, exactly one call reaches `census`, and every request resolves with that call's result.

**Validates: Requirements 9.4**

### Property 21: `env.ts`'s reads stay within its four names

*For any* sequence of calls to `databaseUrl`, `kvRestApiUrl`, `kvRestApiToken`, and `socrataAppToken`, every `process.env` key read during that sequence is one of `DATABASE_URL`, `KV_REST_API_URL`, `KV_REST_API_TOKEN`, `SOCRATA_APP_TOKEN`.

**Validates: Requirements 10.3**

### Property 22: A route's own time budget yields a non-answer with no class

*For any* delay in the underlying work longer than a route's stated budget, `check`, `count`, and `cities` each return their documented unavailable state with no class before the real result would have arrived; for any delay shorter than the budget, the real result is returned.

**Validates: Requirements 11.1, 11.2, 11.3, 11.4**

### Property 23: Prove_Live's key-set check rejects any missing or extra key

*For any* response body for a known state, mutated by removing one documented key or adding one undocumented key, Prove_Live's exact-key check fails; for the unmutated body, it passes.

**Validates: Requirements 12.1, 12.5**

### Property 24: Prove_Live's confirm check requires the matched address to equal the confirmed choice

*For any* confirmed choice string and any `matchedAddress` value returned after confirming, Prove_Live's check passes if and only if the two are equal.

**Validates: Requirements 12.2**

### Property 25: Prove_Live's type check rejects a wrong-typed count field

*For any* count-reply body with one of `source`, `name`, `askedAt`, `total`, or a per-class count replaced by a value of the wrong type, Prove_Live's check fails; for a body with every field of its documented type, it passes.

**Validates: Requirements 12.6**

### Property 26: `countDrops` lists exactly the days where lead or unknown each fell more than 10% from the base day

*For any* sequence of per-source daily status, package version and count entries, `countDrops` returns exactly the `ok` days that have a base day and where the lead count, or the unknown count, is strictly less than 90% of the same count on the base day, each count compared on its own. Each package version has its own base: the nearest earlier `ok` day of the same package version. A day of another version between the base and the day does not remove the base, so a returning version is compared with its own latest `ok` day. The first `ok` day of a version has no base and is not compared. A count whose base value is zero is not compared. A fall of exactly 10% is not listed. A day that is not `ok` is never listed and never a base. This is the rule of Requirements 6.2 to 6.9 of m8-fixes-2, which replaces the earlier lead-plus-unknown sum.

**Validates: Requirements 14.1, 14.2, 14.3, 14.4**

### Property 27: `publisherPage` is always the parsed href of a valid https URL

*For any* spec whose `publisherPage` is a valid https URL, including variants that differ only in default port, path normalization, or case of the host, the cities route's `publisherPage` field equals `new URL(value).href`, never the raw spec string when the two differ.

**Validates: Requirements 15.3**

## Error Handling

Every new failure path in this design returns an existing non-answer shape or a narrowly new one (`source-changed`), never a thrown error that reaches a client, consistent with C3, "every failure is a named non-answer with no class in it":

| Failure | Where | Result |
|---|---|---|
| Live field-list read fails | `lookupAtMatch`, `checkSample` (via `cachedFieldList`) | `source-unavailable`, no class |
| Live fingerprint differs from `fieldsHash` | `lookupAtMatch`, `checkSample` | `source-changed`, no class |
| Every non-definite combine input is `source-changed` | `combine` | `source-changed` |
| Any other non-definite combine input | `combine` | `source-unavailable` (unchanged) |
| No row kept, some candidate unconfirmed | `matchAtGeocoded` | `could-not-confirm-unique-match` (corrected from `no-exact-match`) |
| No row kept, no candidate unconfirmed | `matchAtGeocoded` | `no-exact-match` (unchanged) |
| Candidate row has a non-blank unit | `rowPasses` | row lands in `unconfirmed`, never `kept` |
| Guard raw query string does not match the route's exact shape | `runGuard` | refusal response, no upstream call, no Store query |
| Count-refresh label exhausted | `api/count/route.ts` | non-answer, `ok: false`, short cache window, no census call |
| Refresh fails outright | `api/count/route.ts` | non-answer, `ok: false`, short cache window |
| Check, count, or cities route exceeds its time budget | respective route files | existing unavailable shape, no class |
| `check` route gets `source-changed` from `checkSample` | `api/check/route.ts` | `{ state: 'source-changed' }`, not mislabeled as `source-unavailable` |

No new error class is introduced. `GateKind` in `scripts/gate.ts` gains one member, `'fields-changed'`, following the file's existing pattern of printing only a fixed kind word, never a raw value (C40).

## Testing Strategy

**Unit and integration tests** cover: fixed-value facts (package version, `census.ts`'s byte-order mark, `epa.ts`'s exact query string, `maxDuration` exports, the `Redis.fromEnv` code search, the known lead-word hit listing against the ten live specs), CLI wiring (`fingerprint.ts`'s single scripted-fetch example, `gate.ts`'s new fail-on-mismatch example), schema and document facts (`schema.sql`'s unchanged shape, `db/migrate.mjs`'s owner-env-required exit), and the concrete scenarios each requirement names as its own example (the Pittsburgh case of a plain house number versus the same number with a fraction, the single confirmed demo lookup per city, the 11%, 10%, first-day, and zero-previous `countDrops` seeds).

**Property-based tests**, using `fast-check` (already a dependency in both `packages/sources` and `apps/web`, confirmed in both `package.json` files) and `vitest`, implement the 27 properties above. Every property test:

- Runs a minimum of 100 iterations. The project's existing `RUNS_HEAVY = 1000` and `RUNS = 100` constants in `packages/sources/test/helpers/propertyConfig.ts` are reused; `apps/web` gets an equivalent small constants file if one does not already exist for its own property tests.
- Is tagged with a comment referencing its design property number, in the same style already used throughout the existing test suite (for example, `route.combiner.property.test.ts`'s `// Feature: public-routes, Property 2: ...` header), using the format: **Feature: m8-fixes, Property N: \<property text\>**.
- Implements exactly one correctness property per test file (or one `describe` block when co-located with closely related example tests), matching the codebase's existing one-property-per-file convention (`feed.fieldList.sorted.property.test.ts`, `route.combiner.property.test.ts`, and so on).

**Database-touching checks** (Requirement 13) are integration tests, not property tests: Postgres's trigger-level time rule is exercised with a small number of boundary examples (just before midnight, exactly at the future-slack boundary, exactly at the earliest possible date) run against a disposable database via `attack.mjs`-style scripted attempts, because each iteration costs a real connection and transaction and the behavior being tested, the SQL clock comparison, does not vary meaningfully with hundreds of random inputs. A handful of boundary values exercises every reachable branch of the trigger. The equivalent pure logic already extracted into TypeScript (`censusRow.ts`'s `inWindow`, `stampMs`, `storedDay`) keeps its existing property-test coverage; this design does not touch `censusRow.ts`.

**Required test files, by component** (new or extended; file names follow the existing naming convention of `<module>.<aspect>.property.test.ts` for property tests and `<module>.test.ts` for example tests):

- `packages/sources/test/feed.fieldFingerprint.property.test.ts`: Properties 1, 2.
- `packages/sources/test/dialect.arcgis.codedValues.property.test.ts`: Property 3.
- `packages/sources/test/spec.fieldsHash.property.test.ts`: Property 4.
- `packages/sources/test/route.fieldListFailure.property.test.ts` and `route.sourceChanged.property.test.ts`: Properties 5, 6.
- `packages/sources/test/feed.fieldListCache.property.test.ts`: Property 7.
- Extend `packages/sources/test/route.combiner.property.test.ts`: Property 8.
- `packages/sources/test/leadWordPredicate.property.test.ts`: Property 9.
- Extend `packages/sources/test/spec.property.test.ts`: Property 10.
- `packages/sources/test/address.rowaddress.fraction.property.test.ts`: Property 11.
- `packages/sources/test/confirm.unitPresent.property.test.ts`: Property 12.
- `packages/sources/test/classify.nullSide.property.test.ts`: Properties 13, 14.
- Extend `packages/sources/test/lookup.answer.property.test.ts` or add `routes.sideNull.property.test.ts` at the `apps/web` level: Property 15.
- Extend `packages/sources/test/lookup.unconfirmed.property.test.ts`: Property 16.
- `packages/sources/test/agentScope.matchFieldDiff.property.test.ts`: Property 17.
- `apps/web/test/guard.exactQuery.property.test.ts`: Property 18.
- `apps/web/test/limits.countRefresh.property.test.ts`: Property 19.
- `apps/web/test/routes.count.inFlight.property.test.ts`: Property 20.
- Extend `apps/web/test/env.test.ts` with a property-based call-sequence variant: Property 21.
- `apps/web/test/routes.budget.property.test.ts`: Property 22.
- `apps/web/test/proveLive.keySet.property.test.ts`, `proveLive.confirm.property.test.ts`, `proveLive.types.property.test.ts`: Properties 23, 24, 25.
- `apps/web/test/cities.countDrops.property.test.ts`: Property 26.
- `apps/web/test/cities.publisherPage.property.test.ts`: Property 27.

Every property test must be shown failing against the pre-fix code and passing after the fix, per Requirement 16.5. This is a task-execution discipline (run the test, confirm red, apply the fix, confirm green) rather than something encoded in the test file itself.
