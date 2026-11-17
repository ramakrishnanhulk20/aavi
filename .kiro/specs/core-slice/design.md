# Design Document: core-slice

## Overview

The core slice proves Aavi's lookup path for one city, Detroit, against live data. It is one npm workspace package, `@aavi/sources` (version 0.1.0, `packages/sources`), with zero runtime dependencies. It contains:

- a data-only Detroit source spec (`sources/detroit.json`)
- one classifier, one quoting function and one where-clause builder
- a Network_Guard that every outbound call passes through
- a `lookup` function (geocode, query the Feed, confirm each candidate locally, build an Answer or a Non_Answer)
- a `census` function (grouped counts of the Feed by raw whole-line value)
- three scripts: `census`, `lookup`, `sample`

Design decisions and their reasons:

- **The Feed only proposes, we decide.** The Feed query returns at most 5 candidate rows. Each candidate is sent to the Geocoder, and a candidate is kept only when the Geocoder returns exactly one match whose matched address is character-for-character equal to the visitor's matched address (C9, C7). A wrong, wide or wildcard-matched Feed filter can add candidates, but it cannot add a kept record.
- **Failure is a value, not a class.** Every function on the lookup path returns a tagged result or throws into a single catch at the top of `lookup`, which maps to `{ state: 'source-unavailable' }`. No code path has a default class (C3).
- **One network door.** `guardedFetch` in `src/net.ts` is the only code that calls `fetch`. It owns https-only, timeout, size cap, redirect and TLS rules (C21, C22, C23).
- **Injected dependencies for tests.** `lookup`, `census` and the scripts take an optional `deps` object (`fetch`, `rng`, `now`). Production passes nothing and gets global `fetch`. Tests pass fakes, so the test suite issues zero live calls (Requirement 16.1).
- **Pure cores, thin edges.** Classification, quoting, where-building, overall-class selection, census arithmetic and sample index selection are pure functions. These are the property-test targets.

### Research summary: what was verified against the live services

I fetched the live layer and Geocoder while designing. Everything below marked "verified" was observed on the day the design was written. Everything marked "assumed" was not observed and is covered by the live definition of done in Requirement 16 or by a stated fail-closed behaviour.

| Item | Status | What was observed |
|---|---|---|
| Layer metadata at `<endpoint>?f=json` | Verified | `objectIdField` is `OBJECTID`. `maxRecordCount` is 2000. `advancedQueryCapabilities.supportsPagination`, `supportsOrderBy` and `supportsStatistics` are all `true`. The field names in the Detroit_Spec (`PROPERTYADDRESS`, `FEDERALCLASSIFICATION`, `PUBLICMATERIAL`, `PRIVATEMATERIAL`, `SERVICETYPE`) all exist. `PROPERTYADDRESS` is a string of length 200 and nullable. |
| `FEDERALCLASSIFICATION` coded values | Verified | Metadata codes are `Lead Status Unknown`, `Non-Lead`, `Lead`, `Galvanized`. These are exactly the four `classMap` keys. The domain is not enforced on the data (see the next row). |
| `outStatistics` grouped by `FEDERALCLASSIFICATION`, counting `OBJECTID` | Verified | Returned groups `Non-Lead` 31248, `Galvanized` 1775, `null` 8, `Lead Status Unknown` 203773, `Lead` 17146. The sum is 253950. A separate `returnCountOnly` with `where=1=1` returned 253950, so the two totals matched. A null group appears as `"FEDERALCLASSIFICATION": null`. |
| `returnCountOnly` with the exclusion filter | Verified | `where=SERVICETYPE IS NULL OR SERVICETYPE <> 'Fire Line'` returned `{"count":253509}`. |
| Offset paging with a stable order | Verified | `orderByFields=OBJECTID&resultOffset=253500&resultRecordCount=1` returned one row. `OBJECTID` was 534004 at index 253500 of 253509, so object ids are sparse and are not row indexes. Ordering by `OBJECTID` while `outFields` names a different field also worked. |
| `exceededTransferLimit` on a 1-row page | Verified | A page of one row returned `exceededTransferLimit: true` because more rows exist beyond the page. The sample code must not treat this flag as an error. The lookup code does treat it as an error (Requirement 7.3), because there it means the candidate list is incomplete. |
| Geocoder response shape | Verified for `2 Woodward Ave, Detroit, MI 48226` | `result.addressMatches[0].matchedAddress` is `"2 WOODWARD AVE, DETROIT, MI, 48226"`. `addressComponents` holds `zip`, `streetName` (`"WOODWARD"`), `preDirection`, `preType`, `suffixType` (`"AVE"`), `suffixDirection`, `city`, `state`, `fromAddress`, `toAddress`. `streetName` does not include the suffix. |
| Feed rows for the Woodward prefix | Verified | `UPPER(PROPERTYADDRESS) LIKE '2 WOODWARD%'` returned four rows, all `Lead Status Unknown`. One of the four is a fire line, and the exclusion clause drops it. The other three are `2 WOODWARD` and `2 WOODWARD AVENUE` (twice). The Feed's address text is free form: suffix spelled out or missing, mixed case. |
| Geocoder match of the three kept Woodward rows | Verified | All three rows (`2 WOODWARD` and `2 WOODWARD AVENUE` twice), sent as `<row address>, Detroit, MI <zip>`, geocode to `2 WOODWARD AVE, DETROIT, MI, 48226`. So `recordCount` 3 for `2 Woodward Ave` is the expected result (Requirement 16.5). |
| Exact `where` for lookup combined with the exclusion clause | Verified | `UPPER(PROPERTYADDRESS) LIKE '2 WOODWARD%' AND (SERVICETYPE IS NULL OR SERVICETYPE <> 'Fire Line')` returned 3 rows and no error. |
| Detroit stores the directional in `PROPERTYADDRESS` | Verified | For one Detroit street that has a directional, a live count with the directional in the prefix found the row, and the same count without it found none. So the street part of the prefix must include the directional (see "Address helpers"). |
| Server-side behaviour when the Feed gets a malformed or oversize filter | Assumed | Not tested. Any error object, non-JSON body or HTTP error maps to `source-unavailable` regardless. |
| Rate limits, latency and the 10 second budget under 100 sequential lookups | Assumed | Not tested. Requirement 16.6 runs 30. |
| One-row sample pages with `outFields=PROPERTYADDRESS` | Verified | `orderByFields=OBJECTID` and `resultRecordCount=1` at offsets 0, 126000 and 253000 each returned one row of about 350 bytes, in 1.1 to 1.4 seconds. This is far under the 1 MB cap. |

Findings that affect behaviour and that the user should know about:

1. **The Feed's `PROPERTYADDRESS` is mixed case and spelled variably**, so the filter must be case-insensitive (`UPPER(...)`, which Requirement 7.1 already says) and the final decision cannot depend on string equality of Feed addresses. That is why each Candidate is re-geocoded (Requirement 8).
2. **The census counts `OBJECTID`, not the classification field.** Counting a nullable field in a grouped statistic can drop null rows, and a count of `FEDERALCLASSIFICATION` would be the wrong choice here. `OBJECTID` is the layer's `objectIdField` (verified), so the null group is counted (verified: 8 rows). The name is a constant in the ArcGIS dialect code and the `returnCountOnly` cross-check in the Census_Script (Requirement 13.1) is the safety net if a future layer differs.

## Architecture

```mermaid
flowchart TD
    subgraph Scripts["scripts (thin CLI wrappers)"]
        CS[census.ts]
        LS[lookup.ts]
        SS[sample.ts]
    end

    subgraph Core["packages/sources/src"]
        IDX[index.ts<br/>single entry point]
        LK[lookup.ts]
        CN[census.ts]
        CL[classify.ts<br/>classify, overallClass]
        QT[quote.ts<br/>quoteLiteral]
        WH[where.ts<br/>buildCandidateWhere<br/>buildExclusionClause]
        AD[address.ts<br/>splitMatched, asciiUpper]
        GC[geocode.ts<br/>GEOCODER_URL, geocode]
        FD[feed.ts<br/>candidate, statistics, count, sample page]
        NT[net.ts<br/>guardedFetch]
        SP[spec.ts<br/>parseSpec, detroitSpec]
        VR[version.ts<br/>packageVersion]
    end

    subgraph Ext["external, https only"]
        GEO[(Census Geocoder)]
        FEED[(Detroit ArcGIS Feed)]
    end

    JSON[sources/detroit.json<br/>JSON import] --> SP
    PKG[package.json<br/>JSON import] --> VR
    LS --> LK
    CS --> CN
    SS --> LK
    SS --> FD
    LK --> GC
    LK --> FD
    LK --> WH
    LK --> CL
    LK --> AD
    CN --> FD
    CN --> CL
    CN --> VR
    WH --> QT
    GC --> NT
    FD --> NT
    NT --> GEO
    NT --> FEED
    IDX --> LK
    IDX --> CN
    IDX --> CL
    IDX --> QT
    IDX --> SP
```

### Lookup sequence

```mermaid
sequenceDiagram
    participant V as caller
    participant L as lookup
    participant G as Geocoder
    participant F as Feed
    V->>L: lookup(spec, typedAddress)
    L->>L: a. validate input (1 to 100 chars)
    L->>G: a. onelineaddress (typed text, URL-encoded param only)
    G-->>L: matches
    L->>L: b. 0 matches: address-not-found, 2+ matches: more-than-one-address
    L->>L: b. split house number, street part, zip
    L->>L: c. build where (quote, then builder adds trailing %)
    L->>F: c. one query, limit 6, ordered by OBJECTID
    F-->>L: rows
    L->>L: d. error / limit / zero rows / row cap checks
    loop e. each candidate, 5 in flight at most
        L->>G: "address, Detroit, MI zip"
        G-->>L: matches
        L->>L: keep only if exactly 1 match and matchedAddress is identical
    end
    L->>L: e. a worse unconfirmed candidate: could-not-confirm-unique-match
    L->>L: f. classify kept candidates, overall class, build Answer
    L-->>V: Answer or Non_Answer
```

Step letters a to f match the lookup steps named in Requirements 10 and 15:

| Step | Work |
|---|---|
| a | validate input, geocode typed address |
| b | interpret the Geocoder reply (match count, house number, street, zip) |
| c | build the where clause and query the Feed |
| d | interpret the Feed reply (error object, limits, zero rows, row cap) |
| e | geocode and compare each Candidate, and check that no unconfirmed Candidate is more severe than the kept ones |
| f | classify, choose the overall class, build the Answer |

## Components and Interfaces

### File layout

```
package.json                      (Workspace_Root: workspaces ["packages/*"], scripts.test)
LICENSE                           (MIT, with holder and year)
packages/sources/
  package.json                    (name @aavi/sources, 0.1.0, type module, engines.node ">=22",
                                   files ["dist","sources","!dist/scripts/record-fixtures.*"], scripts build/test/census/lookup/sample,
                                   no "dependencies", devDependencies: typescript, vitest, fast-check,
                                   @types/node, esbuild at an exact version)
  tsconfig.json                   (strict true, module NodeNext, resolveJsonModule true, outDir dist,
                                   declaration true, rootDir "." includes src and scripts)
  vitest.config.ts
  sources/
    detroit.json                  (the Detroit_Spec, data only)
  src/
    index.ts                      single entry point (C8)
    types.ts                      Class, SourceSpec, Answer, NonAnswer, LookupResult, Census, Deps
    spec.ts                       parseSpec, assertValidSpec, detroitSpec (JSON import of sources/detroit.json)
    classify.ts                   classify, SEVERITY_ORDER, overallClass
    quote.ts                      quoteLiteral (the Quoting_Function)
    address.ts                    splitMatched, asciiUpper (the one normalizer)
    where.ts                      buildCandidateWhere, buildExclusionClause
    net.ts                        guardedFetch (the Network_Guard), limits as constants
    geocode.ts                    GEOCODER_URL, geocode
    feed.ts                       queryCandidates, queryGroupedCounts, queryCount, queryAddressAt
    lookup.ts                     lookup (flow only; steps b to f call the module-level functions below)
    confirm.ts                    confirmCandidates, comparison of candidates, unconfirmed severity check (step e)
    answer.ts                     buildAnswer (step f)
    census.ts                     census
    sample.ts                     selectIndices, runSample, formatSummary (pure parts of the script)
    version.ts                    packageVersion (JSON import of package.json)
  scripts/
    census.ts                     CLI wrapper
    lookup.ts                     CLI wrapper
    sample.ts                     CLI wrapper
    record-fixtures.ts            maintainer-run recorder for Requirement 14 (writes only allowed addresses; upper-cases with asciiUpper from src/address.ts; built but kept out of the tarball by a `files` negation)
  test/
    fixtures/
      geocode-2-woodward.json             recorded, Geocoder match
      feed-candidates-2-woodward.json     recorded, Feed candidate query
      geocode-candidate-<n>-2-woodward.json  recorded, one per Feed candidate
      geocode-260-broadway.json           recorded, multiple matches
      feed-census.json                    recorded, outStatistics
      feed-count.json                     recorded, returnCountOnly
    helpers/fakeFetch.ts          scripted fake transport and fault injector
    helpers/generators.ts         fast-check arbitraries
    helpers/packageFolder.ts      PACKAGE_FOLDER, the package folder found from the test file's own location (replaces packageRoot)
    spec.test.ts
    classify.test.ts
    classify.property.test.ts
    overall.property.test.ts
    quote.test.ts
    quote.property.test.ts
    where.property.test.ts
    address.property.test.ts
    net.test.ts
    net.property.test.ts
    lookup.test.ts
    lookup.answer.property.test.ts
    lookup.localmatch.property.test.ts
    lookup.failures.property.test.ts
    lookup.unconfirmed.property.test.ts
    census.test.ts
    census.property.test.ts
    sample.test.ts
    sample.property.test.ts
    index.test.ts
    bundle.test.ts                esbuild bundle of src/index.ts, imported from a temporary file
    scan.test.ts                  static scans (single definitions, no TLS-off, banned words, fetch sites, no node:fs or node:path in src)
    privacy.test.ts               fixture and source address scan
```

The tarball holds `dist` and `sources` and no fixture recorder. `files` carries the negation `!dist/scripts/record-fixtures.*`, which removes both the `.js` and the `.d.ts`. If a given npm version ignores the negation, the recorder is excluded from the build with a second tsconfig instead. Either way the tar listing in the final run must show no `record-fixtures` entry, and `test/package.test.ts` asserts the `files` entry.

#### Build layout

`scripts/*.ts` compile to `dist/scripts/*.js` and `src/*.ts` to `dist/src/*.js` (tsconfig `rootDir` is `.`). The `census`, `lookup` and `sample` npm scripts run the compiled files. `package.json` sets `main` to `dist/src/index.js` and `types` to `dist/src/index.d.ts`, and `exports` and `files` stay as they are.

The package reads no file from disk at run time, because the Crew App bundles it into one file with esbuild and a bundle has no package folder beside it. `src/spec.ts` and `src/version.ts` take their data with JSON imports:

```ts
import detroit from '../sources/detroit.json' with { type: 'json' };   // src/spec.ts
import pkg from '../package.json' with { type: 'json' };               // src/version.ts
```

The relative path is the same from `src/` and from `dist/src/`. That is the point of the layout: `rootDir` is `.`, so the compiled `src/spec.ts` lands in `dist/src/spec.js`, and the compiled JSON lands beside it at `dist/sources/detroit.json`. From `dist/src/`, `../sources/detroit.json` is `dist/sources/detroit.json`. From `src/` (vitest), it is `sources/detroit.json` at the package root. The `../../sources/detroit.json` form is not needed. No `rootDir` or `outDir` change is needed either.

tsconfig carries `"resolveJsonModule": true` next to `"module": "NodeNext"` and `"moduleResolution": "NodeNext"`. NodeNext requires the `with { type: 'json' }` import attribute on a JSON import, and Node 22 and esbuild both accept it.

Checked with the package's own TypeScript 7.0.2 on a scratch copy with the same options (`rootDir` `.`, `include` of `src` and `scripts`, `outDir` `dist`):

| Observation | Result |
|---|---|
| `tsc` copies each imported JSON file into `outDir` | Yes. `dist/sources/detroit.json` and `dist/package.json` were both written. |
| `include` has to list the JSON files | No. The import alone pulls them in, as long as they sit inside `rootDir`. |
| The emitted import path | Unchanged: `../sources/detroit.json` and `../package.json`. |
| `node dist/scripts/<file>.js` resolves the import | Yes, it ran and printed the value from the JSON. |

Consequences for the tarball. `dist/sources/detroit.json` and `dist/package.json` are now inside `dist`, so `files` needs no new entry and both ship through `dist`. The top-level `sources` folder still ships because Requirement 1.10 asks for it, and it holds the same file the build copied. The copied `dist/package.json` is a second `package.json` in the tarball. It is inert: npm and Node resolve `@aavi/sources` from the package root file only, and the copy exists only so the compiled import resolves. The task that wires this checks the tar listing for both copies. If a later tsc version stops copying imported JSON, the build check fails because `dist/sources/detroit.json` is missing, and the fix is a copy step in the `build` script. Nothing else changes.

A bundle of `src/index.ts` reads `package.json` from the package folder at build time and inlines the whole JSON object for a default import, `devDependencies` included. That is acceptable: the file is public and holds no secret. If the bundle size ever matters, a named import of `version` lets esbuild drop the other fields.

Where `packageRoot()` was used, these replace it:

| Former use | Replacement |
|---|---|
| `src/spec.ts` (`detroitSpec`) | JSON import of `../sources/detroit.json` |
| `src/version.ts` (`packageVersion`) | JSON import of `../package.json` |
| Tests that read `package.json`, `sources/detroit.json`, `test/fixtures` or `src/` (`census.test.ts`, `census.property.test.ts`, `spec.test.ts`, `package.test.ts`, `scan.test.ts`, `privacy.test.ts`) | `PACKAGE_FOLDER` from `test/helpers/packageFolder.ts`, computed with `fileURLToPath(new URL('../..', import.meta.url))`. Tests are never bundled, so a file read in a test is allowed. |
| `scripts/record-fixtures.ts` (default fixture folder) | `fileURLToPath(new URL('../../test/fixtures/', import.meta.url))`. The recorder only runs compiled, from `dist/scripts/`, so two levels up is the package folder. It is a maintainer script, is not bundled and is kept out of the tarball. |

`packageRoot()` is deleted. Nothing in `src/` or `scripts/` needs a package root any more, so no replacement function exists in `src/`.

### Types (`src/types.ts`)

```ts
export type Class = 'lead' | 'galvanized-requiring-replacement' | 'unknown' | 'non-lead';

export interface SourceSpec {
  key: string; name: string; publisherPage: string; dialect: 'arcgis'; endpoint: string;
  locality: { city: string; state: string };
  addressField: string; wholeLineField: string; utilitySideField: string; homeSideField: string;
  excludeField: string; excludeValue: string;
  classMap: Readonly<Record<string, Class>>;
}

export type NonAnswerState =
  | 'address-not-found' | 'more-than-one-address' | 'no-exact-match'
  | 'could-not-confirm-unique-match' | 'source-unavailable';

export interface NonAnswer { readonly state: NonAnswerState }   // no other property, ever

export interface Answer {
  state: 'answer';
  matchedAddress: string;
  class: Class;
  wholeLineRaw: unknown; utilitySideRaw: unknown; homeSideRaw: unknown;   // JSON values from the Feed, null kept as null
  recordCount: number;
  sourceName: string; sourceUrl: string;
  asOf: 'date not published';
}

export type LookupResult = Answer | NonAnswer;

export interface Deps {
  fetch?: typeof fetch;            // default: globalThis.fetch
  now?: () => Date;                // default: () => new Date()   (census takenAt only)
  randomInt?: (maxExclusive: number) => number;   // default: crypto.randomInt (sample only)
}
```

### Spec loading (`src/spec.ts`)

```ts
export function parseSpec(text: string): SourceSpec;          // throws SpecError naming the field or condition
export const detroitSpec: SourceSpec;                         // JSON import of sources/detroit.json, validated once at load
```

`detroitSpec` is built like this. No file read, no `node:fs`, no `node:path`:

```ts
import detroit from '../sources/detroit.json' with { type: 'json' };

assertValidSpec(detroit);                  // throws SpecError at load if the data file breaks a rule
export const detroitSpec: SourceSpec = detroit;
```

`assertValidSpec` takes an object, so the JSON import goes straight in and the same rules apply as for `parseSpec` (Requirement 17.7). TypeScript types the import from the file's shape, so `assertValidSpec(detroit)` narrows it to `SourceSpec` and the export needs no cast. `parseSpec(text)` stays for callers that hold JSON text.

`parseSpec` enforces Requirement 2.2, 2.4, 2.5 and 2.7: valid JSON, a JSON object, exactly the 13 fields (extra or missing fields are rejected), string fields non-empty and at most 2,048 characters, `locality` an object of two non-empty strings, `classMap` an object whose values are all in the four-value Class set, and `endpoint` and `publisherPage` parse with `new URL` and have protocol `https:`.

Two stricter rules, chosen as defensive additions that do not conflict with the approved values: `dialect` must equal `arcgis` (the only implemented dialect), and `addressField`, `wholeLineField`, `utilitySideField`, `homeSideField` and `excludeField` must match `/^[A-Za-z][A-Za-z0-9_]*$/`. The second rule matters because these names are inserted into the where clause unquoted; restricting them to identifiers means a spec cannot carry query syntax (C20). Detroit's values all satisfy it.

`parseSpec` makes no Network_Call and the module imports nothing from `net.ts`, so a rejected spec cannot cause a call (Requirement 2.7). `lookup` and `census` also call `assertValidSpec(spec)` on their argument (the same checks on an object) so a hand-built spec object is held to the same rules. A failing check makes `lookup` return `source-unavailable` and `census` reject, both before any call.

### Version (`src/version.ts`)

```ts
import pkg from '../package.json' with { type: 'json' };

export function packageVersion(): string {
  const version: unknown = (pkg as { version?: unknown }).version;
  if (typeof version !== 'string' || version.trim() === '') {
    throw new Error('the package version could not be read');
  }
  return version;
}
```

The checks and the error message are the same as before: a missing, empty or non-string version throws, so no census row is stamped with a blank version (Requirement 17.4). Only the source of the value changed. The import is evaluated once, at load. The module has no `node:fs`, `node:path` or `node:url` import and no walk up the folder tree. `packageRoot()` is removed (see "Build layout"). Tests reach a bad version the same way as before, by mocking `packageVersion` in `../src/version.js`, because the real `package.json` is valid.

### Classifier (`src/classify.ts`)

```ts
export const SEVERITY_ORDER: readonly Class[] =
  ['lead', 'galvanized-requiring-replacement', 'unknown', 'non-lead'];   // most to least severe

export function classify(rawValue: unknown, spec: Pick<SourceSpec, 'classMap'>): Class {
  if (typeof rawValue !== 'string') return 'unknown';          // null, undefined, number, object ...
  const trimmed = trimAscii(rawValue);                          // removes only ' ', '\t', '\r', '\n' at both ends
  if (trimmed === '') return 'unknown';
  if (!Object.hasOwn(spec.classMap, trimmed)) return 'unknown'; // exact, case-sensitive; no inherited keys
  const c = spec.classMap[trimmed];
  return isClass(c) ? c : 'unknown';                            // defensive: only the four known values escape
}

export function overallClass(classes: readonly Class[]): Class;  // most severe; throws on []
```

Notes:

- Trim is a hand-written loop over exactly the four characters in Requirement 3.1, not `String.prototype.trim`, which also strips Unicode spaces such as U+00A0 and U+FEFF. A value like `"Lead\u00A0"` therefore stays unknown.
- `Object.hasOwn` prevents `"constructor"`, `"__proto__"` and `"toString"` from resolving through the prototype chain.
- The `unknown` literal appears here only as the result for "not positively listed". There is no `catch` and no `default:` that returns a class.
- `overallClass` is called only with a non-empty array. The empty-list case is handled in `lookup` (no kept Candidates) and never reaches it.
- `classify` returns `unknown` on every path that is not an exact `classMap` hit (C1). `non-lead` is only ever produced by the `classMap` lookup of a key the spec lists.

### Quoting (`src/quote.ts`)

```ts
const ALLOWED = /^[A-Za-z0-9 '.\-/]*$/;     // letters, digits, space, apostrophe, hyphen, period, slash

export function quoteLiteral(text: string): string | null {
  if (typeof text !== 'string' || !ALLOWED.test(text)) return null;
  return "'" + text.replaceAll("'", "''") + "'";
}
```

This is the only function in the package that creates a quoted literal. The return is always a string that starts with `'` and ends with `'`, or `null`. Details in "Where the LIKE wildcard comes from" below. `ALLOWED` has no `m` flag and uses `^...$` with a character class that excludes `\n`, and `$` without the `m` flag matches only at the true end of the input in JavaScript, so a trailing newline is refused (JavaScript's `$` does not match before a final `\n`, unlike some other regex engines).

### Address helpers (`src/address.ts`)

```ts
export interface HomeKey { houseNumber: string; streetPart: string; zip: string }

export function splitMatched(match: GeocoderMatch): HomeKey | null;   // null if any part is missing
export function asciiUpper(s: string): string;                        // maps only a-z to A-Z
```

`splitMatched` implements Requirements 6.5 and 6.7:

- `houseNumber` is the first token of `matchedAddress` split on whitespace.
- `streetPart` is built from `addressComponents.preQualifier`, `preDirection`, `preType` and `streetName`, in that order. Each value that is a non-empty string is kept, and each missing, non-string or empty value is skipped. The kept values are joined with single spaces. The values are used as the Geocoder gave them, so the join adds no leading, trailing or doubled space.
- `zip` comes from `addressComponents.zip`.
- `streetName` must be a non-empty string. If `streetName`, `zip` or the first token is missing, not a string or empty, the result is `null`, which `lookup` maps to `source-unavailable`.

The directionals are in the street part because Detroit stores them in `PROPERTYADDRESS`. A live count with the directional in the prefix found the row, and the same count without it found none (see the research table). For the Woodward fixture the verified prefix is `2 WOODWARD%`, so its street part is `WOODWARD`. The recorded fixture shows whether its `preQualifier`, `preDirection` and `preType` are empty. The join is proved by Property 21, which generates the components at run time. No stored example address is used for it.

`asciiUpper` replaces `toUpperCase`. Reason: `String.prototype.toUpperCase` maps some non-ASCII characters to ASCII letters (U+0131 dotless i becomes `I`, U+017F long s becomes `S`). If upper-casing ran before the allowed-character check, a disallowed character could turn into an allowed one and slip through. `asciiUpper` changes only `a` to `z`, so any non-ASCII character reaches `quoteLiteral` untouched and is refused. For all text the Quoting_Function accepts, the result equals what `toUpperCase` would produce, so Requirement 7.2 holds.

This is the package's only normalizer (C8). The scripts use it too: `scripts/record-fixtures.ts` calls `asciiUpper` from `src/address.ts` and has no upper-casing helper of its own. It is deliberately small: there is no suffix or directional rewriting in this slice, because the final decision is the Geocoder equality in step e.

### Where-clause builder (`src/where.ts`)

```ts
export function buildExclusionClause(spec: SourceSpec): string | null;
export function buildCandidateWhere(spec: SourceSpec, key: HomeKey): string | null;
```

Both return `null` when the Quoting_Function refuses a value. See "Where the LIKE wildcard comes from".

### Network_Guard (`src/net.ts`)

```ts
export const TIMEOUT_MS = 10_000;
export const MAX_BODY_BYTES = 1_048_576;
export const MAX_REDIRECTS = 3;

export type FailReason =
  | 'scheme' | 'timeout' | 'too-large' | 'tls' | 'redirect-host' | 'redirect-limit'
  | 'http-status' | 'network' | 'bad-json';

export type GuardResult =
  | { ok: true; text: string }
  | { ok: false; reason: FailReason };       // never carries the URL, a header or a body

export async function guardedFetch(url: string, deps?: Pick<Deps, 'fetch'>): Promise<GuardResult>;
export async function guardedJson(url: string, deps?: Pick<Deps, 'fetch'>): Promise<{ ok: true; value: unknown } | { ok: false; reason: FailReason }>;
```

Behaviour:

1. Parse the URL with `new URL`. A parse failure or protocol other than `https:` returns `{ ok:false, reason:'scheme' }` before `fetch` is called (zero bytes sent).
2. One `AbortController` and one 10 second timer cover the whole call: request, redirects and body read. The timer is cleared in `finally`. A timeout aborts, drops the partial body and returns `timeout`.
3. `fetch(url, { redirect: 'manual', signal, headers: { accept: 'application/json' } })`. A 3xx response with a `Location` header is resolved against the current URL. The target must have protocol `https:` (else `scheme`), and the same `host` (hostname plus port) as the current URL (else `redirect-host`, and no request is sent to the new host). At most 3 redirects are followed; the 4th returns `redirect-limit`.
4. A non-2xx final status returns `http-status`.
5. The body is read with `response.body.getReader()`, adding up byte lengths. When the total would exceed 1,048,576 the reader is cancelled, collected chunks are dropped and `too-large` is returned. A body of exactly 1,048,576 bytes is accepted. A declared `content-length` above the cap short-circuits to `too-large` before reading, but the streaming count is the authority.
6. A thrown `fetch` error is classified by its `cause.code`: codes starting with `CERT_`, `ERR_TLS_`, `DEPTH_ZERO_SELF_SIGNED_CERT`, `UNABLE_TO_VERIFY_LEAF_SIGNATURE`, `SELF_SIGNED_CERT_IN_CHAIN` or `ERR_SSL_` give `tls`; an `AbortError` gives `timeout`; anything else gives `network`. Either way the result carries no message text and no URL.
7. There is no option, parameter or environment read that touches TLS verification. The module contains no `dispatcher`, `Agent`, `rejectUnauthorized` or `NODE_TLS_REJECT_UNAUTHORIZED` text (a static scan test enforces this).

Because the guard's failure value is only a `reason` code, no caller can leak a URL into an error message. This matters for the Sample_Script (Requirement 13.8), because Geocoder URLs contain the sampled address in the query string.

`guardedJson` calls `guardedFetch` then `JSON.parse`, returning `bad-json` on a parse error or an empty body.

Every `fetch` in the package is inside `net.ts` (scan-tested). Callers build URLs only through `geocode.ts` (from `GEOCODER_URL`) and `feed.ts` (from `spec.endpoint`).

### Geocoder (`src/geocode.ts`)

```ts
export const GEOCODER_URL = 'https://geocoding.geo.census.gov/geocoder/locations/onelineaddress';

export type GeocodeOutcome =
  | { ok: true; matches: GeocoderMatch[] }
  | { ok: false; reason: FailReason | 'bad-shape' };

export async function geocode(address: string, deps?: Deps): Promise<GeocodeOutcome>;
```

The URL is built with `URLSearchParams`: `address`, `benchmark=Public_AR_Current`, `format=json`. The typed text is only ever a `URLSearchParams` value, which percent-encodes it (Requirement 6.6). `result.addressMatches` must be an array; each element must have a string `matchedAddress` and an object `addressComponents`, otherwise `bad-shape`.

### Feed access (`src/feed.ts`)

```ts
const OBJECT_ID_FIELD = 'OBJECTID';      // ArcGIS dialect constant, verified for this layer

export async function queryCandidates(spec, where): Promise<FeedOutcome>;     // step c
export async function queryGroupedCounts(spec): Promise<GroupOutcome>;        // census
export async function queryCount(spec, where?: string): Promise<CountOutcome>;// returnCountOnly
export async function queryAddressAt(spec, index): Promise<AddressOutcome>;   // sample, one row
```

All build URLs as `${spec.endpoint}/query?` plus `URLSearchParams`. `queryCandidates` sends `f=json`, `returnGeometry=false`, `resultRecordCount=6`, `where=<clause>` and `outFields` limited to `addressField`, `wholeLineField`, `utilitySideField`, `homeSideField` (so unread columns never arrive, which supports C27). It also sends `orderByFields=OBJECTID` (the `OBJECT_ID_FIELD` constant), so the rows always come back in the same order and "the first candidate in Feed order" is the same row on every run (Requirement 7.1). Ordering by a field that `outFields` does not return was verified. It parses the reply into one of: `{kind:'error'}` (an `error` object present), `{kind:'incomplete'}` (`exceededTransferLimit === true` or `features.length >= 6`), `{kind:'rows', rows}` (0 to 5 rows), or `{kind:'failed', reason}`. The error check comes first, so an error object wins over any rows or flag (Requirement 7.6).

### Lookup (`src/lookup.ts`)

```ts
export async function lookup(spec: SourceSpec, typedAddress: unknown, deps?: Deps): Promise<LookupResult>;
```

Outline (every early return is a plain `{ state }` object built by one helper `nonAnswer(state)`, so there is no way to attach a class):

```ts
export async function lookup(spec, typedAddress, deps = {}) {
  try {
    assertValidSpec(spec);                                              // throws before any call
    if (typeof typedAddress !== 'string') return nonAnswer('address-not-found');
    if (typedAddress.trim().length === 0 || typedAddress.length > 100) return nonAnswer('address-not-found');

    const g = await geocode(typedAddress, deps);                        // step a
    if (!g.ok) return nonAnswer('source-unavailable');
    if (g.matches.length === 0) return nonAnswer('address-not-found');   // step b
    if (g.matches.length > 1)  return nonAnswer('more-than-one-address');
    const visitor = g.matches[0];
    const home = splitMatched(visitor);
    if (!home) return nonAnswer('source-unavailable');

    const where = buildCandidateWhere(spec, home);                      // step c
    if (where === null) return nonAnswer('no-exact-match');             // Quoting_Function refused
    const f = await queryCandidates(spec, where, deps);
    switch (f.kind) {                                                   // step d
      case 'failed': case 'error': return nonAnswer('source-unavailable');
      case 'incomplete':           return nonAnswer('could-not-confirm-unique-match');
      case 'rows': if (f.rows.length === 0) return nonAnswer('no-exact-match');
    }

    const c = await confirmCandidates(spec, home, visitor.matchedAddress, f.rows, deps); // step e
    if (c === 'failed') return nonAnswer('source-unavailable');
    if (c.kept.length === 0) return nonAnswer('no-exact-match');
    if (unconfirmedIsMoreSevere(spec, c)) return nonAnswer('could-not-confirm-unique-match');

    return buildAnswer(spec, visitor.matchedAddress, c.kept);           // step f
  } catch {
    return nonAnswer('source-unavailable');                              // C3: anything unforeseen
  }
}
```

`confirmCandidates` works as follows:

- For each row, `address = row[spec.addressField]`. A null, non-string or empty value marks the row not kept with no call, and the row is unconfirmed (Requirement 8.7).
- Otherwise the geocoder input is `` `${address}, ${spec.locality.city}, ${spec.locality.state} ${home.zip}` ``. It travels only as the `address` query parameter.
- A worker pool of 5 pulls row indexes from a shared counter. When any call fails (`ok:false`) a shared `failed` flag is set; workers check the flag before starting a new call and stop. In-flight calls finish, but the function returns `'failed'` and discards all results (Requirement 8.6, 10.6).
- A row is kept only if `matches.length === 1` and `matches[0].matchedAddress === visitorMatchedAddress` (strict `===`, no trimming or case change).
- A row is unconfirmed when its address is null or empty, or when the Geocoder returns zero matches or more than one match for it. A row that the Geocoder confirms as one different address is not unconfirmed: it is a known neighbour and is dropped. An unconfirmed row cannot be shown to be a different home, so it might be the visitor's home. If it were hiding a worse record, a kept Non-Lead row would give a wrong answer (C1, C7).
- The result is `{ kept, unconfirmed }`, both in Feed order. `kept` holds the rows. `unconfirmed` holds only the `wholeLineField` raw value of each unconfirmed row, because nothing else about it is needed and nothing about it may reach the Answer (C27).
- `unconfirmedIsMoreSevere(spec, c)` classifies each unconfirmed raw value with `classify`, takes the most severe, and compares it with `overallClass` of the kept rows using `SEVERITY_ORDER`. It is true only when the unconfirmed class ranks strictly more severe. An equal or less severe unconfirmed row does not change the result: the Answer is built from `kept` alone, so `recordCount` and the raw triple come only from kept rows. When no row is kept the result stays `no-exact-match` and the check does not run.
- The result keeps Feed order: kept rows are collected by original index, then filtered.

Steps b to f call module-level functions that `lookup.ts` imports, so a test can replace each one with `vi.mock` or a spy that throws: `splitMatched` and the match-count check (step b, `address.ts`), `buildCandidateWhere` (step c, `where.ts`), `readFeedReply` (step d, `feed.ts`, the function that turns a parsed Feed reply into an outcome), `confirmCandidates` and its comparison of candidates (step e, `confirm.ts`) and `buildAnswer` (step f, `answer.ts`). They are separate modules because a function that lives in `lookup.ts` and is called by another function in the same file cannot be replaced by a module mock. Moving them changes no behaviour. `lookup.ts` re-exports `buildAnswer` and the pool function so earlier tests keep their imports. The single top-level `try/catch` in `lookup` maps a throw from any of these to `source-unavailable`, so no throw can escape or leave a class in a result (Requirement 10.3, 10.4).

`buildAnswer`:

- `classes = kept.map(r => classify(r[spec.wholeLineField], spec))`
- `overall = overallClass(classes)`; `pick = kept[classes.indexOf(overall)]` (the first kept row with that class, in Feed order). Feed order is `OBJECTID` order, because the candidate query sends `orderByFields=OBJECTID` and `confirmCandidates` keeps that order. When several kept rows share the overall class, the same row is therefore picked on every run.
- The raw triple is taken together from `pick`: `wholeLineRaw`, `utilitySideRaw`, `homeSideRaw`. A value that is absent from the row becomes `null`, since JSON has no `undefined`. Present values are not touched.
- The Answer is an object literal with exactly the ten fields. `asOf` is the string literal `'date not published'`, with no `Date` call anywhere in `lookup.ts`. `recordCount = kept.length`. `sourceName = spec.name`, `sourceUrl = spec.publisherPage`.
- If `matchedAddress` is not a non-empty string, `overall` is not one of the four classes, or `sourceName`/`sourceUrl` are not non-empty strings, `buildAnswer` throws and the top-level catch returns `source-unavailable` (Requirement 9.8).
- Non-kept rows are never passed to `buildAnswer`, so nothing from them can appear in the Answer (C27).

### Census (`src/census.ts`)

```ts
export interface Census {
  source: string; takenAt: string; version: string; total: number;
  counts: Record<Class, number>; rawCounts: Record<string, number>;
}
export async function census(spec: SourceSpec, deps?: Deps): Promise<Census>;   // rejects with CensusError
export class CensusError extends Error { kind: 'feed-error' | 'bad-json' | 'transport-limit' | 'bad-count' | 'no-version' | 'bad-spec' }
```

Steps:

1. `version = packageVersion()` first. If missing, empty or not a string it throws `CensusError('no-version')` and nothing else runs (Requirement 17.4).
2. `queryGroupedCounts(spec)` sends `f=json`, `returnGeometry=false`, `where=1=1`, `groupByFieldsForStatistics=<wholeLineField>` and `outStatistics=[{"statisticType":"count","onStatisticField":"OBJECTID","outStatisticFieldName":"n"}]`. An `error` object gives `feed-error`; invalid JSON gives `bad-json`; a guard failure gives `transport-limit`.
3. Each feature's `attributes[wholeLineField]` is the raw group value (string or null) and `attributes.n` is the count. A count that is not a whole number of zero or more (`Number.isInteger(n) && n >= 0`) gives `bad-count` and no partial census. A group value that is neither a string nor null, or a reply with no `features` array, gives `bad-json` because the shape is wrong.
4. `rawCounts`: key is the raw string unchanged; `null` is stored under `""`; if both `null` and `""` occur their counts are added under `""`. Strings that differ only by whitespace stay separate keys (Requirement 12.8). Built on `Object.create(null)`-safe keys: the result is a plain object created via `Object.fromEntries` from a `Map`, so a raw value such as `__proto__` becomes an own data property and not a prototype write.
5. `counts` has the four keys starting at 0. For each `[raw, n]` in `rawCounts`, `counts[classify(raw, spec)] += n`. The `""` key classifies to `unknown` (Requirement 3.5). `total` is the sum of `rawCounts` values.
6. `takenAt = (deps.now ?? (() => new Date()))().toISOString()` (UTC with a `Z` suffix), `source = spec.key`.

The Census_Script additionally calls `queryCount(spec)` (`where=1=1`, `returnCountOnly=true`) and compares.

### Sample selection (`src/sample.ts`, `scripts/sample.ts`)

Described in "How the Sample_Script picks random rows" below.

### Scripts

| Script | Behaviour |
|---|---|
| `census` | Runs `census(detroitSpec)`, prints JSON, runs `queryCount`, prints `returnCountOnly total equals census total: yes` or a mismatch message with both numbers and exits 1. Any failure prints `error: <kind>` and exits 1. |
| `lookup` | Requires exactly one non-empty argument. Else prints `usage: npm run lookup -w @aavi/sources -- "<address>"` and exits 2 without a network call. Prints `JSON.stringify(result, null, 2)` and exits 0. The user's own typed address is allowed in this script's output because the user supplied it. |
| `sample` | See below. |

Each script's `main(argv, io, deps)` is exported and the file's top-level call is guarded so tests can run `main` with a fake `io` and a fake fetch. The scripts import from `../src/index.js` so they use the same exported functions as the tests (Requirement 17.5).

### Single entry point (`src/index.ts`)

```ts
export { classify, overallClass, SEVERITY_ORDER } from './classify.js';
export { census } from './census.js';
export { lookup } from './lookup.js';
export { quoteLiteral } from './quote.js';
export { detroitSpec, parseSpec } from './spec.js';
export type { Class, SourceSpec, Answer, NonAnswer, LookupResult, Census } from './types.js';
```

`package.json` sets `"main": "dist/src/index.js"`, `"types": "dist/src/index.d.ts"` and `"exports": { ".": ... }`.

## Bundle test (`test/bundle.test.ts`)

The Crew App bundles this package into one file with esbuild. This test does the same thing and checks the result works (Requirements 17.6 to 17.8). It is an example test, not a property test: nothing varies with input, and the cost of a bundle per iteration would add nothing.

Steps:

1. `esbuild` is a devDependency at an exact version, the latest stable at install time, written with `--save-exact`. It is not a dependency, so the package keeps zero runtime dependencies (Requirement 1.6).
2. Make a temporary folder with `mkdtempSync(join(tmpdir(), 'aavi-bundle-'))`. The output file is `bundle.mjs` inside it. The folder is outside the repository, so nothing is left in the tree if the run is killed.
3. Call esbuild's JS API: `build({ entryPoints: [<PACKAGE_FOLDER>/src/index.ts], bundle: true, format: 'esm', platform: 'node', target: 'node22', outfile, logLevel: 'silent' })`. A JSON import with attributes is inlined, and node built-ins stay external because of `platform: 'node'`. The bundle must have no import of a file in the package folder, and none is needed: the JSON is inside the output.
4. `await import(pathToFileURL(outfile).href)`.
5. Assert `detroitSpec.key` is `detroit`.
6. Assert that `census(detroitSpec, { fetch: fake.fetch })` from the Bundled_File, with the fake transport serving the recorded `feed-census.json`, returns a `version` equal to the `version` in `package.json`. The test takes the expected value from `PACKAGE_FOLDER`'s `package.json` through a file read in the test, which is allowed because tests are never bundled.
7. Remove the temporary folder in a `finally` block with `rmSync(dir, { recursive: true, force: true })`, whether the test passed or failed. A second assertion after cleanup checks that the folder no longer exists.

The test also confirms the bundle holds no leftover read: it searches the bundle text for `node:fs` and `node:path` and expects none, which would show a run-time file read slipped in through a dependency of `src/`. The test runs with `test/setup.ts` active, so the fake `fetch` is the only transport and no live call is made. A bundle is built in well under a second, so the test needs no special timeout, but it sets a 30 second limit to survive a slow CI machine.

What it does not cover: the Crew App's own esbuild settings, and bundlers other than esbuild.

## Where the LIKE wildcard comes from

The only `%` in a Where_Clause is typed by the builder in `where.ts`, after `quoteLiteral` has already accepted the value. No `%` can come from text, because text containing `%` never leaves `quoteLiteral`.

### The builder's shape

```ts
export function buildCandidateWhere(spec: SourceSpec, key: HomeKey): string | null {
  // 1. Upper-case only ASCII letters, then hand the whole "<number> <street part>" value to the one quoting function.
  const quotedKey = quoteLiteral(asciiUpper(`${key.houseNumber} ${key.streetPart}`));   // e.g. "'2 WOODWARD'"  or null
  const quotedExclude = quoteLiteral(spec.excludeValue);                                // e.g. "'Fire Line'" or null
  if (quotedKey === null || quotedExclude === null) return null;                        // refusal: no clause exists at all

  // 2. The wildcard is added here, by the builder, inside the closing quote.
  //    quoteLiteral always returns a string that ends in a single closing quote, so slice(0, -1) drops
  //    exactly that quote and nothing else.
  const likePattern = quotedKey.slice(0, -1) + "%'";                                    // "'2 WOODWARD%'"

  return (
    `UPPER(${spec.addressField}) LIKE ${likePattern}` +
    ` AND (${spec.excludeField} IS NULL OR ${spec.excludeField} <> ${quotedExclude})`
  );
}

export function buildExclusionClause(spec: SourceSpec): string | null {
  const q = quoteLiteral(spec.excludeValue);
  return q === null ? null : `(${spec.excludeField} IS NULL OR ${spec.excludeField} <> ${q})`;
}
```

For the Woodward fixture the full clause is:

```
UPPER(PROPERTYADDRESS) LIKE '2 WOODWARD%' AND (SERVICETYPE IS NULL OR SERVICETYPE <> 'Fire Line')
```

For a street part with an apostrophe (`ST JOHN'S`) and a house number `<n>`, the clause has this shape. The test generates `<n>` with fast-check at run time, so no house number plus street is written in any file:

```
UPPER(PROPERTYADDRESS) LIKE '<n> ST JOHN''S%' AND (SERVICETYPE IS NULL OR SERVICETYPE <> 'Fire Line')
```

The trailing `%` sits inside the quotes, after the doubled apostrophe, and is the last character of the literal.

The prefix is verified live only for the Woodward fixture. The directional case is verified as a count (see the research table), and its join logic is covered by Property 21.

The `quoteLiteral` function does not know about `LIKE`. It never appends `%`, and has no flag or parameter that would let a caller ask for one. That keeps a single responsibility: "turn accepted text into a string literal". The builder owns the pattern.

### Why the allowed-character rule guarantees this

Requirement 5.3 limits accepted text to ASCII letters, ASCII digits, space, apostrophe, hyphen, period and slash. Argument:

1. `quoteLiteral` returns `null` unless every character is in that set. The set contains neither `%` nor `_`, so the accepted text contains neither.
2. The wrapped result adds only `'` characters (the pair of wrapping quotes and the doubling of existing apostrophes). It adds no `%` and no `_`.
3. The builder then adds exactly one `%`, as the last character before the closing quote of the key literal. It adds no `_`.
4. The exclusion literal passes through the same function, so it also has no `%` or `_`, and the builder adds no wildcard to it.
5. Therefore in every Where_Clause the builder returns: the count of `%` is exactly 1; that `%` is the final character inside the `LIKE` literal; the count of `_` inside any quoted literal is 0. (Field names from the spec may contain `_`; they are outside the literals and the spec rule limits them to identifier characters.)
6. The other LIKE metacharacters in some SQL dialects, `[`, `]` and `^`, are also outside the allowed set. `\` (an escape character in some dialects) is outside it too. So under any LIKE dialect the only special character in the pattern is the one `%` the builder wrote.
7. Characters that could end the literal or add a clause are `'` (doubled, so it cannot end the literal, and the literal stays balanced), `;` and `--` and `/* */`. `;` and `*` are refused. `--` is allowed because hyphens are allowed, and inside a quoted literal it is plain text, so it cannot start a comment (Requirement 5.5). `/` is allowed but `*` is not, so `/*` cannot be formed.

The order matters. If a future change upper-cased with `toUpperCase()` before quoting, a non-ASCII character could become an ASCII one and be accepted (see `asciiUpper`). Using `asciiUpper` means the characters the quoting function sees are the characters the visitor's geocoder-derived text actually has, with only `a-z` mapped.

The property test for this is Property 6 (the wildcard-provenance property), with the exact-string example tests in `quote.test.ts` and `where.property.test.ts`.

## How the Sample_Script picks random rows

### Constraint

The Feed has about 253,500 eligible rows (verified: 253509 with the exclusion filter). The layer's `maxRecordCount` is 2000 (verified). Two things rule out the obvious approaches:

- Downloading the full list of ids is out. 253,509 ids at roughly 20 bytes each in JSON is several MB, far over the 1 MB response cap, and the cap cannot be raised (Requirement 11.4). Even paging the id list would be thousands of pages.
- Picking random `OBJECTID` values is wrong. Object ids are sparse (verified: id 534004 sits at index 253500 of 253509), so a random id in `[min, max]` usually points at nothing, and rows after gaps would be over-sampled.

### Design: count, then one row per random index

1. **Count.** `queryCount(spec, buildExclusionClause(spec))` sends `where=<exclusion>`, `returnCountOnly=true`, `f=json`. The reply is `{"count": N}`. `N` must be a whole number of 0 or more; otherwise the script fails with `error: bad-count`.
2. **Choose indexes.** `selectIndices(N, k, randomInt)` returns `min(k, N)` distinct integers in `[0, N)`. It uses Floyd's algorithm (for `j` from `N-m` to `N-1`, draw `t` in `[0, j]`, take `t` if unused else `j`). It needs `m` draws and a `Set` of size `m` (at most 100), with no array of size `N` and no rejection loop. `randomInt` defaults to `node:crypto` `randomInt`, which is unbiased. It is injected in tests. Because indexes are distinct and the sort order is stable, the rows are distinct (Requirement 13.4). When `N < k` all `N` indexes are chosen and the summary states the number actually selected (Requirement 13.5). With `N = 0` nothing is selected.
3. **Fetch each sampled row.** For each index `i`, in sequence, `queryAddressAt(spec, i)` sends:

   ```
   GET <endpoint>/query
     f=json
     where=<exclusion clause>
     outFields=<addressField>            // PROPERTYADDRESS only
     returnGeometry=false
     orderByFields=OBJECTID              // stable total order
     resultOffset=<i>
     resultRecordCount=1
   ```

   Each reply is one row with one field, about 350 bytes (verified). That is far under the 1 MB cap, and it goes through `guardedFetch` like every other call.
4. **Look up.** The in-memory address `a` becomes the lookup input `` `${a}, Detroit, MI` `` (built as `` `${a}, ${spec.locality.city}, ${spec.locality.state}` `` from the spec so the text is not duplicated). `lookup(spec, input, deps)` runs once, sequentially, and the state and elapsed milliseconds are recorded. The address variable goes out of scope at the end of the loop iteration.
5. **Summarise.** Only `{ selected, counts per state (all six, zeros included), median ms }` is printed.

Total network calls for a count of 30 is about 1 count call, 30 row calls, and the lookups' own calls (each one geocode, one Feed query and up to 5 candidate geocodes). Sequential rows keep the load on the city's server modest (C38 spirit).

### What was verified and what was assumed

| Point | Status |
|---|---|
| `supportsPagination`, `supportsOrderBy` are `true`; `objectIdField` is `OBJECTID`; `maxRecordCount` is 2000 | Verified from the layer metadata |
| `returnCountOnly` with the exclusion filter works and returns `{"count":N}` | Verified (253509) |
| `resultOffset` + `resultRecordCount=1` + `orderByFields=OBJECTID` returns exactly one row | Verified at offsets 253500 and 100000 |
| `orderByFields` may name a field that `outFields` does not return | Verified (ordered by `OBJECTID` while returning `SERVICETYPE` only) |
| Same combination with `outFields=PROPERTYADDRESS` | Verified at offsets 0, 126000 and 253000: one row of about 350 bytes each, in 1.1 to 1.4 seconds. |
| Offsets are deep-page friendly (no cap such as 10,000 or a slowdown) | Verified up to offset 253000 for address rows. Timing at offsets deeper than 253000, and under 30 sequential lookups, is assumed. Requirement 16.6 exercises it live with 30 rows. |
| The row at a given index is stable between the count call and the row calls | Assumed. The layer is archived and versioned, but it can be edited. If the count shrinks between calls, an offset past the end returns zero features. |
| `exceededTransferLimit` is true on a one-row page when more rows exist | Verified. The sample code ignores this flag for the one-row pages. |

### Edge cases in the sample path

- **Offset past the end** (rows deleted after the count): `features` is empty. That index is skipped, no lookup runs for it, and the summary's `selected` is the number of rows actually fetched.
- **A row whose address is null or empty**: the lookup input is built as `` `${a ?? ''}, Detroit, MI` `` and the lookup runs. The lookup will most likely return `address-not-found`, and that is counted. This stays within Requirement 13.4, which only excludes rows by `excludeField`.
- **A Feed or guard failure while sampling** (count call, row call): the script prints `error: <FailReason or 'feed-error'>` and exits non-zero (Requirement 13.10). No partial summary is printed.
- **Count argument**: `parseCount(arg)` accepts only strings matching `/^[1-9][0-9]*$/` whose value is at most 100. Everything else prints `usage: npm run sample -w @aavi/sources -- <count 1-100>` and exits non-zero before any call (Requirement 13.9).

### Privacy rules for sampled addresses (Requirement 13.8, C40)

- `outFields` names only `addressField`. No other column is requested for the sample.
- The address exists only in a local variable inside the loop and in the lookup input string. It is not stored in an array, a map, a result object or the summary.
- `lookup` returns an Answer or Non_Answer that is reduced immediately to its `state` string. The Answer's `matchedAddress` is not read by the sample code.
- The script writes only the summary through one function, `formatSummary(selected, counts, medianMs)`, whose parameters cannot hold an address. There is no `console.log` of any row, no file write, no address in a URL path (addresses only travel as a query parameter inside `guardedFetch`, never printed).
- Error output is built from `FailReason` codes and fixed text. `guardedFetch` never returns a URL, so a thrown error cannot embed one. The script's top-level catch prints only `error: <kind>`. It does not print `error.message` or `error.stack`, because a lower layer might include a URL.
- Tests assert this with a capture of stdout, stderr and every call to a stubbed `fs` write function over generated addresses, including runs with injected failures.

## Data Models

### SourceSpec (`sources/detroit.json`)

```json
{
  "key": "detroit",
  "name": "Detroit Water and Sewerage Department",
  "publisherPage": "https://detroitmi.gov/LSLR",
  "dialect": "arcgis",
  "endpoint": "https://utility.arcgis.com/usrsvcs/servers/785ae3fe403c46e48434c9f3108f9c10/rest/services/Service_Lines_Public/FeatureServer/0",
  "locality": { "city": "Detroit", "state": "MI" },
  "addressField": "PROPERTYADDRESS",
  "wholeLineField": "FEDERALCLASSIFICATION",
  "utilitySideField": "PUBLICMATERIAL",
  "homeSideField": "PRIVATEMATERIAL",
  "excludeField": "SERVICETYPE",
  "excludeValue": "Fire Line",
  "classMap": {
    "Lead": "lead",
    "Galvanized": "galvanized-requiring-replacement",
    "Lead Status Unknown": "unknown",
    "Non-Lead": "non-lead"
  }
}
```

### Lookup results

Answer (exactly ten fields) and Non_Answer (exactly one field):

```json
{
  "state": "answer",
  "matchedAddress": "2 WOODWARD AVE, DETROIT, MI, 48226",
  "class": "unknown",
  "wholeLineRaw": "Lead Status Unknown",
  "utilitySideRaw": null,
  "homeSideRaw": null,
  "recordCount": 3,
  "sourceName": "Detroit Water and Sewerage Department",
  "sourceUrl": "https://detroitmi.gov/LSLR",
  "asOf": "date not published"
}
```

(The `utilitySideRaw` and `homeSideRaw` values are illustrative. They come from the Feed row.)

```json
{ "state": "no-exact-match" }
```

### Candidate row (from the Feed)

`attributes` object keyed by the spec's four fields. Values are `string | number | null` as the Feed sent them. Rows are kept as `Record<string, unknown>` and passed on unmodified.

### Census

```json
{
  "source": "detroit",
  "takenAt": "2026-01-01T12:00:00.000Z",
  "version": "0.1.0",
  "total": 253950,
  "counts": { "lead": 17146, "galvanized-requiring-replacement": 1775, "unknown": 203781, "non-lead": 31248 },
  "rawCounts": { "Non-Lead": 31248, "Galvanized": 1775, "": 8, "Lead Status Unknown": 203773, "Lead": 17146 }
}
```

(Counts shown are the observed live values during design; `takenAt` is an example. Live values will drift.)

### Fixtures (Requirement 14)

Fixtures are recorded by `scripts/record-fixtures.ts`, which a maintainer runs. It takes no address argument, fetches only for the two Fixture_Addresses and the Feed count queries, and writes the raw response text to `test/fixtures/`. No fixture is written by hand. Each fixture file name states the address it is for. Failure cases (timeout, 500, malformed JSON, empty body, oversize body) are built in `helpers/fakeFetch.ts` and never recorded.

Fixture set:

| File | Recorded from | Used for |
|---|---|---|
| `geocode-2-woodward.json` | Geocoder, `2 Woodward Ave, Detroit, MI 48226` | the happy path match |
| `feed-candidates-2-woodward.json` | Feed candidate query for that match | candidate query |
| `geocode-candidate-<n>-2-woodward.json` | Geocoder, one call per candidate row of the file above | local confirmation |
| `geocode-260-broadway.json` | Geocoder, `260 Broadway, New York, NY 10007` | `more-than-one-address` |
| `feed-census.json`, `feed-count.json` | Feed statistics and count | census tests |

The recorder runs candidate geocode calls using the addresses found in the recorded candidate file. Those addresses are all Woodward-prefix rows for the Fixture_Address (verified above: `2 WOODWARD` and `2 WOODWARD AVENUE` twice, since the fire line row is excluded by the query), and the recorder aborts without writing if any candidate address does not begin with `2 WOODWARD` ignoring case (so a Feed change cannot slip a private address into a fixture).

## Invariant Map

"Upheld in" is the file and function. "Proved by" is the test file and the test name (names are given here so tasks and the builder's report can cite them).

| Invariant | Meaning (docs/security/threat-model.md) | Upheld in | Proved by |
|---|---|---|---|
| C1 | Non-lead only from a positive record. Anything not positively listed is unknown. Whole-value comparison, never a substring. In this slice the record is the whole-line value, compared against the spec's `classMap`. | `src/classify.ts` `classify` (non-string, empty, unlisted all return `unknown`; `Object.hasOwn` exact lookup; ASCII-only trim). `answer.ts` `buildAnswer` takes the class only from `classify`. `confirm.ts` classifies unconfirmed rows with the same `classify`, so a worse unconfirmed record stops a Non-Lead answer. | `test/classify.property.test.ts` "Property 1: any string that is not a classMap key classifies as unknown"; `test/classify.test.ts` "malformed live values and key-plus-LEAD all give unknown"; `test/lookup.unconfirmed.property.test.ts` "Property 22: a more severe unconfirmed candidate gives could-not-confirm-unique-match" |
| C3 | Every non-answer is its own state and carries no class. Every error ends in a state. No default class. | `src/lookup.ts` `lookup` (single `try/catch` returning `nonAnswer('source-unavailable')`; helper `nonAnswer` builds `{ state }` only). `src/net.ts` `guardedFetch` (failures are values). | `test/lookup.failures.property.test.ts` "Property 8: injected failure at each lookup step gives a class-free non-answer"; `test/lookup.test.ts` "never rejects for null, undefined, numbers and objects"; `test/scan.test.ts` "no class literal outside classify and the spec" |
| C5 | The answer names its address, source and date: matched address from the Geocoder (not the typed text), source name, source URL and the source's own as-of date, or "date not published". The fetch time is never the record's date. | `src/lookup.ts` `buildAnswer` (`matchedAddress` from the visitor match, `sourceName`/`sourceUrl` from the spec, `asOf` is a string literal). | `test/lookup.answer.property.test.ts` "Property 9: the Answer carries the Geocoder address, spec source and the fixed date text"; `test/scan.test.ts` "lookup.ts contains no Date call" |
| C7 | One home, or no answer. A record is the answer only on an exact address match; two matches give the most severe class with a count; an incomplete candidate list is "could not confirm a unique match". | `src/lookup.ts` `lookup` (step b: 0 or 2+ Geocoder matches; step d: `incomplete`), `confirmCandidates` (keep only on one match with identical `matchedAddress`; unconfirmed rows tracked), `unconfirmedIsMoreSevere` (a worse unconfirmed row gives `could-not-confirm-unique-match`), `buildAnswer` (`overallClass`, `recordCount`). | `test/lookup.localmatch.property.test.ts` "Property 10: a candidate is kept only when its Geocoder match is exactly the visitor's matched address"; `test/lookup.unconfirmed.property.test.ts` "Property 22: a more severe unconfirmed candidate gives could-not-confirm-unique-match"; `test/lookup.test.ts` "a kept Non-Lead row and a Lead row with a two-match Geocoder reply give could-not-confirm-unique-match", "a kept Non-Lead row and a Lead row with an empty Geocoder reply give could-not-confirm-unique-match"; `test/lookup.test.ts` "2 Woodward Ave gives an answer with the recorded fixtures", "260 Broadway gives more-than-one-address", "row cap gives could-not-confirm-unique-match", "exceededTransferLimit gives could-not-confirm-unique-match" |
| C8 | One normalizer and one classifier, everywhere, versioned. | `src/address.ts` (`splitMatched`, `asciiUpper`), `src/classify.ts` (`classify`), `src/version.ts` `packageVersion` (from a JSON import of `package.json`), `src/spec.ts` (`detroitSpec` from a JSON import), `src/index.ts` (single entry). `census.ts` stamps `version`. | `test/address.property.test.ts` "Property 21: the street part is the non-empty directional, type and street components joined by single spaces"; `test/scan.test.ts` "exactly one definition of classify and of the normalizer"; `test/scan.test.ts` "scripts import from src/index"; `test/index.test.ts` "all five names are exported and defined"; `test/census.property.test.ts` "Property 14: census version equals the package.json version"; `test/census.test.ts` "missing or non-string version rejects the census"; `test/bundle.test.ts` "a single-file esbuild bundle exports detroitSpec and stamps the package.json version"; `test/scan.test.ts` "no file in src imports node:fs or node:path" |
| C9 | The city's filter only narrows, and we decide. The match is decided locally. | `src/lookup.ts` `confirmCandidates` (decision from Geocoder equality, never from the Feed's filter result). `src/feed.ts` `queryCandidates` (rows returned as-is). | `test/lookup.localmatch.property.test.ts` "Property 10" (the Feed returns extra and near-miss rows, and only exact ones are kept); `test/lookup.test.ts` "Feed returns neighbours and only the exact one is kept" |
| C20 | Visitor-influenced text reaches a query only as a value, through one quoting function. No visitor character can end a string, add a clause or act as a wildcard. | `src/quote.ts` `quoteLiteral`; `src/where.ts` `buildCandidateWhere` (builder owns the `%`); `src/address.ts` `asciiUpper`; `src/geocode.ts` `geocode` (typed text only as a `URLSearchParams` value). `src/spec.ts` `parseSpec` (field names restricted to identifiers). | `test/quote.property.test.ts` "Property 5" and "Property 7"; `test/where.property.test.ts` "Property 6: the only % is the builder's trailing wildcard"; `test/quote.test.ts` "apostrophe", "double hyphen", "refuses % _ [ ] ^ \\, control character, ' OR 1=1 and Unicode quotes"; `test/where.property.test.ts` "Property 6b: the clause depends only on the Geocoder components, not the typed text" |
| C21 | Every query and response is bounded: row limit, byte cap, timeout. Any limit ends in a non-answer. | `src/net.ts` `guardedFetch` (10 s total, 1,048,576 byte cap, 3 redirects). `src/feed.ts` `queryCandidates` (`resultRecordCount=6`, `incomplete` outcome). `src/lookup.ts` `confirmCandidates` (5 in flight). | `test/net.test.ts` "times out after 10 seconds including the body", "accepts exactly 1,048,576 bytes", "refuses 1,048,577 bytes"; `test/lookup.test.ts` "row cap and transfer limit give could-not-confirm-unique-match"; `test/lookup.localmatch.property.test.ts` "Property 11: never more than 5 candidate calls in flight" |
| C22 | Outbound calls go only to destinations in reviewed code. No request or response value is used as a URL. Cross-host redirects are not followed. | `src/geocode.ts` `GEOCODER_URL` (constant), `src/feed.ts` (base is `spec.endpoint` from the validated spec), `src/net.ts` `guardedFetch` (same-host redirects only). | `test/net.property.test.ts` "Property 12: a redirect to another host is always refused and never requested"; `test/scan.test.ts` "every fetch call is inside net.ts, and every URL base is GEOCODER_URL or spec.endpoint"; `test/lookup.test.ts` "every URL the fake transport saw begins with the Geocoder constant or the Detroit endpoint" |
| C23 | Every connection is encrypted and checked. Checks are never switched off. | `src/net.ts` `guardedFetch` (https scheme gate; no TLS option; certificate errors map to `tls`). | `test/net.property.test.ts` "Property 13: non-https URLs are refused with zero transport calls"; `test/net.test.ts` "a certificate error from the transport gives a failed call and no data"; `test/scan.test.ts` "no TLS-disable setting exists in source or scripts" |

Notes on the map:

- C1 here concerns the whole-line value only. The threat model's per-side rule (both sides must be non-lead) applies to later sources that publish sides. This slice reads `utilitySideField` and `homeSideField` only to return their raw values (Requirement 9.6) and never classifies them.
- C7's directional and fraction normalization in the threat model is not implemented as text normalization here. The Feed prefix uses the Geocoder's own directional and type components, because Detroit stores the directional. The slice reaches its safety by requiring the Geocoder to return the identical matched address for the candidate. A Feed row spelled in a way the prefix does not match therefore causes `no-exact-match`, not a wrong match.
- C21's "route total time budget" is not in this slice. It comes with the public lookup route later. Each call has its own 10 second limit, and the sequential worst case is bounded by the call count (1 + 1 + 5 calls, with candidate calls parallel up to 5).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Redundancy check done before writing the list below:

- 3.1, 3.2 and 3.12 (trimmed key classifies to its class) are one property. 3.3 to 3.7, 3.9 and 3.11 collapse into "non-key input gives unknown", including non-strings. 3.10 (output set) is implied by Properties 1 and 2 and by the type guard, so it is folded into Property 1's assertion that every result is a member of the four classes.
- 4.1 to 4.4 are one property (overall class is the maximum). 4.5 (raw triple from one candidate) is a different claim and stays separate.
- 5.2, 5.5 and 5.7's balanced-quote half are one property over accepted text. 5.3 is the refusal property. 5.7's wildcard half and 5.6, 7.1 and 7.2 become the where-builder property pair.
- 8.3, 8.4 and 7.8 merge into the local-match property. 8.2 (5 in flight) is separate.
- 9.1 to 9.7 merge into one answer-fidelity property.
- 10.1 to 10.4, 10.6, 10.7, 6.7, 6.8, 7.7, 8.6 and 9.8 all merge into the failure-injection property; the shape claims (10.1, 10.2) also hold on every success path, so the property checks the result shape for all runs.
- 12.2 to 12.8 and 12.10 merge into one census arithmetic property; 17.2 to 17.4 become a version property.
- 11.1 and 11.2 merge (non-https refused). 11.7 to 11.9 merge into the redirect property (same-host chains accepted up to 3, cross-host refused).
- 13.4 and 13.5 merge into one index-selection property. 13.8 stays separate (privacy).
- 2.7 stays its own property (spec mutation).
- 6.5, 6.7 and 15.10 (the street part join, and its refusal when `streetName` is empty) are one property, Property 21. It is a new property added at the end so that the numbers of Properties 1 to 20 do not change. Property 6 does not cover the join, because it starts from an already built street part.
- 8.9 and 8.10 (an unconfirmed candidate that is more severe than the kept ones, and one that is not) are one property, Property 22. It is added after Property 21 so that earlier numbers do not change. Property 10 does not cover it, because Property 10 checks which rows are kept and not how the unconfirmed rows affect the result.

### Property 1: Classifier returns unknown for anything that is not a listed key

*For any* value that is not a string (including null and undefined) or any string that, after trimming space, tab, carriage return and line feed from both ends, is not an exact case-sensitive key of the spec's `classMap` (including the empty string, whitespace-only strings, strings with embedded newlines, altered-case keys, `Err:508`, `#REF!`, `un?known`, `COPPER/LEAD`, and every key with ` LEAD` appended), `classify` returns `unknown`. For any input at all, the result is one of the four Class values, and for an empty `classMap` it is always `unknown`.

**Validates: Requirements 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10, 3.11, 15.1**

### Property 2: Whitespace around a listed key does not change its class

*For any* `classMap` key and any strings of leading and trailing spaces, tabs, carriage returns and line feeds, `classify(prefix + key + suffix)` returns the Class that the key maps to.

**Validates: Requirements 3.1, 3.2, 3.12, 15.8**

### Property 3: Overall class is the most severe member

*For any* list of 1 to 100 Classes, in any order and with any repeats, `overallClass` returns the member that ranks highest in `lead` > `galvanized-requiring-replacement` > `unknown` > `non-lead`. Permuting the list does not change the result.

**Validates: Requirements 4.1, 4.2, 4.3, 4.4, 15.2**

### Property 4: The raw triple comes from one candidate, the first with the overall class

*For any* non-empty list of kept Candidates with arbitrary raw values (strings, numbers, null), the Answer's `wholeLineRaw`, `utilitySideRaw` and `homeSideRaw` are the three values of one single Candidate, namely the first in Feed order (`OBJECTID` order, as the candidate query sends `orderByFields=OBJECTID`) whose class equals the overall class, with null kept as null. Running the same input twice picks the same Candidate.

**Validates: Requirements 4.5, 9.6**

### Property 5: Quoting accepted text produces a balanced, faithful literal

*For any* text made only of ASCII letters, digits, space, apostrophe, hyphen, period and slash (including text with `'` and `--`), `quoteLiteral` returns a string that starts and ends with a single quote; the inner part, read back with the SQL rule that `''` means one quote, equals the input; and no unpaired single quote remains inside the wrapping pair.

**Validates: Requirements 5.2, 5.5, 5.7, 15.4**

### Property 6: The only wildcard in a Where_Clause is the builder's trailing percent

*For any* house number and street part that `quoteLiteral` accepts, `buildCandidateWhere` returns a clause in which the `LIKE` literal equals the quoted, ASCII-upper-cased `"<number> <street part>"` with a single `%` as the last character before the closing quote; the whole clause contains exactly one `%`; and no quoted literal in it contains `_`. For any pair where either part is refused, the result is `null` and no partial clause exists.

**Validates: Requirements 5.4, 5.6, 5.7, 7.1, 7.2, 15.4**

### Property 7: Quoting refuses any text with a character outside the allowed set

*For any* text that contains at least one character outside ASCII letters, digits, space, apostrophe, hyphen, period and slash (including `%`, `_`, `[`, `]`, `^`, `\`, control characters, a trailing newline, `' OR 1=1` and Unicode quotation marks U+2018, U+2019, U+201C, U+201D), `quoteLiteral` returns `null`. For any text where `asciiUpper` is applied first, a refused text is still refused (no Unicode character becomes ASCII by upper-casing).

**Validates: Requirements 5.3, 15.5, 15.9**

### Property 8: Any injected failure at any lookup step gives a non-answer with no class

*For any* lookup step from a to f, any failure kind (transport error, timeout, size cap, malformed JSON, empty body, non-success status, thrown exception, Feed error object), and any position of the failure within that step (for example the n-th candidate Geocoder call), `lookup` resolves (never rejects, never throws) with an object whose only own enumerable property is `state`, whose value is one of the five named non-answer states, and which has no `class` field. Partial results from earlier steps do not appear in the result. After a failed candidate call, no further candidate calls start. The failures include a thrown exception injected inside each step that makes no Network_Call: b (reading the Geocoder reply and splitting the match), c (building the where clause), d (reading the Feed reply), e (comparing candidates) and f (building the Answer), as well as a failure at each Network_Call. The same assertions hold for these throws.

**Validates: Requirements 6.7, 6.8, 7.6, 7.7, 8.6, 9.8, 10.1, 10.2, 10.3, 10.4, 10.6, 10.7, 11.11, 15.3**

### Property 9: Answer shape and fidelity

*For any* set of kept Candidates and any Geocoder matched address, an Answer has exactly the ten fields `state`, `matchedAddress`, `class`, `wholeLineRaw`, `utilitySideRaw`, `homeSideRaw`, `recordCount`, `sourceName`, `sourceUrl`, `asOf`; `matchedAddress` equals the Geocoder's string character for character even when it differs from the typed text; `recordCount` equals the number of kept Candidates; `sourceName` and `sourceUrl` equal the spec's `name` and `publisherPage`; `asOf` is `date not published`; raw values are unchanged; and nothing from a Candidate that was not kept (identifiers, raw values, count) appears anywhere in the serialized Answer.

**Validates: Requirements 7.8, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7**

### Property 10: A candidate is kept only on an identical Geocoder match

*For any* list of Feed rows and any Geocoder reply per row (zero, one or several matches, with matched addresses that equal, differ in case, differ in whitespace or differ in content), the kept set is exactly the rows whose Geocoder reply has one match whose `matchedAddress` is strictly equal to the visitor's, regardless of how well the Feed's own filter matched. Rows with a null or empty address are never sent. If none are kept the state is `no-exact-match`.

**Validates: Requirements 8.1, 8.3, 8.4, 8.5, 8.7, 8.8**

### Property 11: At most five candidate calls are in flight

*For any* number of 1 to 5 Candidates and any per-call latencies, the maximum number of simultaneously outstanding candidate Geocoder calls observed by the fake transport is at most 5. (Because the Feed row cap is 6 and 6 rows give a non-answer, five is also the largest possible Candidate list, so the test additionally runs the pool function directly with up to 50 items to show the bound is enforced by the pool and not by the list length.)

**Validates: Requirements 8.2**

### Property 12: Redirects obey the host and hop rules

*For any* chain of redirects, a redirect to a different host (hostname or port) is refused without any request to the new host; a chain of same-host redirects of length n is followed and returns the body when n is 0 to 3, and fails with `redirect-limit` when n is 4 or more; a redirect to a non-https URL is refused.

**Validates: Requirements 11.7, 11.8, 11.9, 11.10**

### Property 13: Non-https URLs are refused before any transport call

*For any* URL string that does not parse or does not use the `https` scheme, `guardedFetch` returns a failed call with reason `scheme`, and the fake transport records zero calls.

**Validates: Requirements 11.1, 11.2**

### Property 14: Census arithmetic and classification are consistent

*For any* list of Feed groups (raw value string or null, count a whole number of 0 or more, including `null` and `""` both present, values with differing whitespace, values not in `classMap`, and values such as `__proto__`), `census` returns exactly the fields `source`, `takenAt`, `version`, `total`, `counts`, `rawCounts`; `rawCounts` keeps each raw string unchanged as its own key with null under `""` and the null and empty-text counts added; `total` equals the sum of `rawCounts` and equals the sum of `counts`; `counts` has exactly the four class keys; and each `counts[c]` equals the sum of `rawCounts` entries for which `classify` returns `c` (entries not in `classMap` land in `unknown`). `version` equals the `version` field of `package.json` and `takenAt` is an ISO 8601 UTC timestamp. For an empty group list, `total` is 0.

**Validates: Requirements 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 12.10, 17.2, 17.3**

### Property 15: A bad census response yields a named error and no census

*For any* Feed reply that is an error object, not valid JSON, over a transport limit, or contains a group count that is negative, fractional, non-numeric or missing, `census` rejects with an error whose `kind` names the condition and returns no census value. *For any* `package.json` version value that is missing, empty or not a string, the census rejects with `no-version` before any Network_Call.

**Validates: Requirements 12.9, 17.4**

### Property 16: Invalid specs are rejected and cause zero Network_Calls

*For any* valid spec mutated by one of: removing a field, adding an unknown field, changing a field to the wrong type or an empty string, a string over 2,048 characters, a `classMap` value outside the four Classes, or an `endpoint` or `publisherPage` that is not `https`, `parseSpec` throws an error that names the failing field or condition, and `lookup` and `census` called with the mutated spec make zero transport calls.

**Validates: Requirements 2.7**

### Property 17: Sample selection returns min(count, N) distinct in-range indexes

*For any* eligible-row count N from 0 to 1,000,000, any requested count k from 1 to 100 and any random source, `selectIndices` returns exactly `min(k, N)` integers, all distinct, all in `[0, N)`. The same call with the same random source returns the same result.

**Validates: Requirements 13.4, 13.5**

### Property 18: Sample output and errors never contain a sampled address

*For any* list of Feed addresses (including ones with commas, quotes, unicode, the empty string) and any injected failure position, the text written by `sample` to stdout and stderr, and every argument passed to a stubbed file-write function, contains none of the sampled addresses. The printed summary contains one line for each of the six states (zeros included) and a median in whole milliseconds.

**Validates: Requirements 13.7, 13.8, 13.10**

### Property 19: Sample count argument validation

*For any* string, `parseCount` accepts it if and only if it is a whole number from 1 to 100 written in decimal digits with no sign, decimal point, whitespace or leading zero; a rejected value produces a usage message that contains no address and no Network_Call is made.

**Validates: Requirements 13.9**

### Property 20: The typed address reaches the Geocoder only as an encoded parameter

*For any* typed address of 1 to 100 non-whitespace-only characters, the one Geocoder URL built for step a has the fixed Geocoder path, `benchmark` `Public_AR_Current` and `format` `json`, and its `address` parameter decodes to exactly the typed text; the typed text appears nowhere else in the URL, and does not appear in any Feed URL. *For any* typed address that is empty, whitespace-only, longer than 100 characters or not a string, `lookup` returns `address-not-found` and makes zero transport calls.

**Validates: Requirements 6.1, 6.2, 6.6**

### Property 21: The street part joins the non-empty directional, type and street components

*For any* `addressComponents` in which each of `preQualifier`, `preDirection`, `preType` and `streetName` is independently missing, empty or a non-empty string without leading, trailing or doubled spaces, and `zip` is a non-empty string: if `streetName` is non-empty, `splitMatched` returns a street part equal to the non-empty values among `preQualifier`, `preDirection`, `preType` and `streetName`, in that order, joined by single spaces, with no leading space, no trailing space and no doubled space; and the street part ends with `streetName`. If `streetName` is missing or empty, `splitMatched` returns `null`. The generated components and the house number are built by fast-check at run time. No address is stored in a file.

**Validates: Requirements 6.5, 6.7, 15.10**

### Property 22: A more severe unconfirmed candidate prevents an answer

*For any* list of kept Candidates and any list of unconfirmed Candidates (null or empty address, a Geocoder reply with zero matches, or a Geocoder reply with more than one match), each with any Class: when at least one Candidate is kept and the most severe Class among the unconfirmed Candidates ranks strictly more severe than the most severe Class among the kept Candidates, `lookup` returns `could-not-confirm-unique-match`, a Non_Answer with only a `state`. Otherwise `lookup` returns the same Answer as it returns when the unconfirmed Candidates are absent, with `recordCount` and the raw values taken only from kept Candidates and no marker from an unconfirmed Candidate anywhere in the serialized Answer. When no Candidate is kept the result is `no-exact-match` whatever the unconfirmed Classes are. The addresses are built at run time or taken from the recorded Woodward fixtures, so no new address is written to a file.

**Validates: Requirements 8.9, 8.10, 15.11**

## Error Handling

All failures are values or are converted to values at one place.

| Where | Condition | Result |
|---|---|---|
| `lookup` input | not a string, empty, whitespace only, over 100 characters | `address-not-found`, no network |
| `lookup` spec | spec fails `assertValidSpec` | `source-unavailable`, no network |
| step a | Geocoder guard failure (scheme, timeout, too-large, tls, redirect, http-status, network, bad-json, bad-shape) | `source-unavailable`, no further call |
| step b | zero matches / more than one match | `address-not-found` / `more-than-one-address` (no match is selected) |
| step b | missing first token, `streetName` or `zip` | `source-unavailable` |
| step c | `quoteLiteral` refuses the house number plus street, or the exclude value | `no-exact-match`, no Feed query |
| step c/d | Feed guard failure, invalid JSON, `error` object (even with rows) | `source-unavailable`, no retry |
| step d | `exceededTransferLimit === true`, or 6 rows | `could-not-confirm-unique-match`, no rows returned |
| step d | zero rows and no error | `no-exact-match` |
| step e | any candidate Geocoder call fails | stop starting calls, discard all results, `source-unavailable` |
| step e | candidate has 0 or 2+ matches, or a null/empty address | that candidate is not kept and is unconfirmed; others continue |
| step e | candidate has one match with a different matched address | that candidate is dropped and is not unconfirmed |
| step e | at least one candidate kept, and an unconfirmed candidate classifies more severe than the kept overall class | `could-not-confirm-unique-match`, no Answer |
| step e | no candidate kept | `no-exact-match` |
| step f | cannot determine `matchedAddress`, `class`, `sourceName` or `sourceUrl` | `source-unavailable`, no partial Answer |
| anywhere | thrown exception | caught at top of `lookup`, `source-unavailable` |

Other rules:

- A Non_Answer is created only by `nonAnswer(state)`, which returns `Object.freeze({ state })`. There is no object spread of earlier data into it, so partial results cannot leak (Requirement 10.6).
- `guardedFetch` failure values carry a `reason` code only. They never carry a URL, a header or a body, so error text cannot contain a visitor or sampled address.
- `census` rejects with `CensusError` and a `kind`. The `census` script prints `error: <kind>` and exits 1. No partial census is ever returned.
- Scripts exit codes: 0 success, 1 runtime failure or census mismatch, 2 usage error. A usage error and a runtime error print no address from the Feed.
- The Census_Script mismatch path prints both totals and the word `MISMATCH` and exits 1 (Requirement 16.3).
- Spec errors: `SpecError` carries the field name or condition, for example `endpoint: scheme must be https`.
- No retries anywhere (Requirement 7.7).

## Testing Strategy

### Dual approach

- **Property-based tests** use `fast-check` with `vitest`, for the pure cores and for the fake-transport behaviour. They are required tasks, not optional (Requirement 15.7).
- **Unit and example tests** cover recorded-fixture flows, exact expected strings, boundary values, static scans and script wiring.
- `fast-check` and `vitest` are devDependencies only. Nothing is implemented from scratch.

### Property test configuration

- Minimum runs: `numRuns: 100` for every property; `numRuns: 1000` for the quoting and where-builder properties (Properties 5, 6, 7). A shared `helpers/propertyConfig.ts` exports these so the numbers are in one place.
- Failure reporting (Requirement 15.6): fast-check prints the shrunk counterexample and the seed on failure by default. Tests do not set `verbose: false` or catch the error. A `README` line in the test helper explains rerunning with `{ seed, path }`.
- Each property test carries a tag comment of the form `// Feature: core-slice, Property <n>: <title>`, and each property is implemented by exactly one `fc.assert(fc.property(...))` (or `fc.asyncProperty`) call.
- Every test file starts with a 1 to 3 line comment stating at least one thing it does not cover (Requirement 14.7). Example: `// Covers the Classifier only. Does not cover how lookup uses the result, or any network behaviour.`

### Property to test mapping

| Property | File | Generators |
|---|---|---|
| 1 | `classify.property.test.ts` | `fc.oneof` of: `fc.string()`, `fc.stringOf` over whitespace chars, key with altered case, key plus ` LEAD`, the named malformed values, `fc.constantFrom(null, undefined)`, `fc.anything()` |
| 2 | `classify.property.test.ts` | key from `classMap`, prefix and suffix from `fc.stringOf(fc.constantFrom(' ', '\t', '\r', '\n'))` |
| 3, 4 | `overall.property.test.ts` | `fc.array(fc.constantFrom(...classes), { minLength: 1, maxLength: 100 })`; candidate lists with distinct raw triples |
| 5, 7 | `quote.property.test.ts` | allowed-alphabet strings with a bias to `'` and `-`; strings with at least one char from a "forbidden" generator (`fc.fullUnicodeString`, `%`, `_`, quotes, control chars) |
| 6 | `where.property.test.ts` | house number and street part from the allowed alphabet; separately pairs with one forbidden char |
| 21 | `address.property.test.ts` | each of `preQualifier`, `preDirection`, `preType`, `streetName` from `fc.option` of a word string with no leading, trailing or doubled space (including empty and missing); `zip` and the house number token generated |
| 8 | `lookup.failures.property.test.ts` | step from a to f, failure kind, call index within the step; fake transport scripted from the recorded fixtures with the fault injected. For steps b to f a second generator picks an injected throw: `vi.mock` or a spy replaces `splitMatched` (b), `buildCandidateWhere` (c), `readFeedReply` (d), `confirmCandidates` or its comparison (e) and `buildAnswer` (f) with a function that throws, and the transport serves the recorded fixtures |
| 22 | `lookup.unconfirmed.property.test.ts` | kept candidates with classes from the four values and unconfirmed candidates, each of kind null or empty address, zero-match reply or two-match reply, with any class. Addresses are built at run time or taken from the recorded Woodward fixtures. A unique marker string sits in each unconfirmed row. The fake transport serves the per-row Geocoder replies |
| 9 | `lookup.answer.property.test.ts` | candidate sets with raw values from `fc.oneof(fc.string(), fc.integer(), fc.constant(null))`, extra non-kept rows with unique marker strings |
| 10, 11 | `lookup.localmatch.property.test.ts` | per-row Geocoder replies (0, 1, 2 matches; equal, case-differing, whitespace-differing, different), per-call latency from `fc.integer(0, 20)` with fake timers |
| 12, 13 | `net.property.test.ts` | redirect chain length 0 to 6, same or different host, scheme; arbitrary non-https strings |
| 14, 15 | `census.property.test.ts` | group lists with `fc.option(fc.string())` raw values, nat counts, seeded `__proto__`, `""`, whitespace variants; bad-reply generators |
| 16 | `spec.test.ts` (property section) | one mutation chosen from a list, applied to the valid Detroit JSON |
| 17, 18, 19 | `sample.property.test.ts` | N, k, a seeded `randomInt`; address lists; arbitrary strings for `parseCount` |
| 20 | `lookup.test.ts` (property section) | typed text from `fc.string({ minLength: 1, maxLength: 100 })` filtered to non-whitespace-only |

### Example and scan tests

- `spec.test.ts`: `detroit.json` equals the 13 listed values exactly (Requirements 2.1 to 2.5).
- `lookup.test.ts`: the recorded `2 Woodward` flow yields an `answer` with the recorded candidates; the `260 Broadway` fixture yields `more-than-one-address`; zero matches; truncated reply (`exceededTransferLimit`); a 6-row reply; zero rows; an error object plus rows (error wins); the Feed candidate URL carries `orderByFields=OBJECTID`, `resultRecordCount=6` and the Woodward where clause, and two runs over the same fixtures pick the same row when two kept rows share a class; a Quoting refusal sends no Feed query; a null-address candidate sends no Geocoder call; every URL seen by the fake transport starts with the Geocoder constant or the Detroit endpoint.
- `quote.test.ts`: quoting examples use street text with no house number. The exact literal for an apostrophe is `quoteLiteral("ST JOHN'S")` giving `'ST JOHN''S'`, and the exact literal for `--` is checked the same way. The exact Where_Clause example is the Woodward fixture. For the apostrophe and `--` Where_Clause checks (Requirement 15.5), the test takes the house number from fast-check at run time and builds the expected clause from it, so the file holds street text only. Each of `%`, `_`, `[`, `]`, `^`, `\`, a control character, `' OR 1=1`, U+2018, U+2019, U+201C, U+201D returns `null`, and `buildCandidateWhere` returns `null` for them (Requirement 15.5).
- `lookup.test.ts` also holds two examples for the unconfirmed rule (Property 22). In both, the Feed returns two rows under the visitor's prefix: one row that the Geocoder confirms as the visitor's matched address and whose `wholeLineField` is `Non-Lead`, and one row whose `wholeLineField` is `Lead`. (a) The Lead row's Geocoder reply has two matches. (b) The Lead row's Geocoder reply is empty. Each gives `could-not-confirm-unique-match`. The addresses are built at run time or come from the recorded Woodward fixtures.
- `net.test.ts`: timeout including a slow body; body of exactly 1,048,576 bytes accepted and 1,048,577 refused; certificate error from the transport; a same-host redirect followed; a cross-host redirect refused.
- `census.test.ts`: the recorded statistics fixture gives the expected totals; an error object, invalid JSON and an oversize body reject; the `returnCountOnly` comparison prints match and mismatch lines.
- `sample.test.ts`: the request parameters sent for a row (only `outFields=PROPERTYADDRESS`, `orderByFields=OBJECTID`, `resultRecordCount=1`, the exclusion clause); the lookup input ends with `, Detroit, MI`; fewer rows than requested; offset past the end skipped; table has six state rows and a rounded median.
- `scan.test.ts` (reads source text): exactly one definition each of `quoteLiteral`, `classify` and the normalizer helpers; `fetch(` appears only in `net.ts`; no `rejectUnauthorized`, `NODE_TLS_REJECT_UNAUTHORIZED`, `dispatcher` or `Agent` text; no `Date` in `lookup.ts`; the string `non-lead` as a class literal appears only in `types.ts` and `classify.ts`; no third-party HTTP client import and `dependencies` empty; no website, database, other-city or agent code; none of "safe", "safer", "safest", "safely", "safety", "unsafe" in user-facing strings (Requirement 18.2, 18.3); no `toUpperCase` or `toLocaleUpperCase` in `src` or `scripts`, so no second upper-casing helper exists (the only one is `asciiUpper` in `src/address.ts`); no `Date` in `lookup.ts`, `confirm.ts` or `answer.ts`; and no file-writing call (`writeFile`, `appendFile`, `createWriteStream`, `writeSync`) in `src/sample.ts` or `scripts/sample.ts` (Requirement 13.12).
- `scan.test.ts` also asserts that no file in `src/` imports `node:fs` or `node:path`, as a static or dynamic import or a `require` (Requirement 17.9). Test name: "no file in src imports node:fs or node:path". Scripts and tests are not scanned for this, since neither is bundled.
- `bundle.test.ts`: the esbuild bundle test described in "Bundle test" above (Requirements 17.6 to 17.8).
- `index.test.ts`: the five names are exported and defined with the expected kinds.
- `privacy.test.ts`: scans fixtures, sources, tests and docs for address-shaped text. Text is address-shaped when a house number (one to six digits, with an optional trailing letter or a `/` fraction) is followed by one or more street words (letters, apostrophes, hyphens, periods), for example a number then `ST JOHN'S`. The scan allows only these, compared case-insensitively: the two Fixture_Addresses; the Geocoder's matched forms of them inside recorded fixture responses; inside recorded fixtures only, every matchedAddress the Geocoder returned for a Fixture_Address query, including the extra matches in the 260 Broadway reply; and, inside recorded fixtures only, Feed rows whose house number and first street word equal a Fixture_Address's (the Woodward prefix rows in the candidate fixture, such as `2 WOODWARD AVENUE`). Anything else fails and names the file. The scan has a known limit, stated in the opening comment of `privacy.test.ts`: it does not catch, for example, a lowercase address with no street-type word, or an address split over two lines. It is a net for accidents, not a proof. Test files may hold street text with no house number. Any house number plus street used by a test is generated by fast-check at run time and never written to a file. A test plants a temporary offending file and checks the failure names it (Requirement 14.8). It also checks that every fixture is listed in a recorder manifest, that there is a Broadway fixture and the three Woodward fixture kinds (Requirement 14.5, 14.6).
- Package checks in `index.test.ts` or a `package.test.ts`: name, version, `type`, `engines.node`, empty `dependencies`, devDependencies-only for `vitest` and `fast-check`, scripts `census`, `lookup`, `sample` (Requirements 1.3 to 1.7, 13.11).

### Zero live calls in tests

`test/setup.ts` replaces `globalThis.fetch` with a function that throws `live network call in test`. Tests that need a transport pass `deps.fetch`. This enforces Requirement 16.1.

### Not covered by automated tests

- Build, `npm pack`, `npm test` exit codes and workspace resolution (Requirements 1.1, 1.8 to 1.12, 16.7) are checked by running the commands, not by in-process tests.
- Live definition of done (Requirement 16.2, 16.4 to 16.6): `npm run census`, `npm run lookup -- "2 Woodward Ave, Detroit, MI 48226"` and `npm run sample -- 30`. These depend on the live Feed. The expected `class` of `unknown` and `recordCount` of 3 for `2 Woodward Ave` (Requirement 16.5) depend on the live records not having changed. The count of 3 is expected: four Feed rows share the `2 WOODWARD` prefix, the exclusion drops the fire line, and the other three all geocode to `2 WOODWARD AVE, DETROIT, MI, 48226`.
- A real bad-certificate host. The test simulates the certificate error from the transport. A manual check against `https://expired.badssl.com/` can be added to the maintainer notes, but it is not run in the suite because the suite makes no live calls.
- Sample row timing at offsets deeper than 253000 (assumed, see the sample section).

### PBT applicability

Property-based testing applies to this feature: the classifier, quoting function, where builder, overall-class selection, census arithmetic, sample index selection and the lookup state machine are pure or fake-transport-testable logic with large input spaces. Package configuration, build, pack, live-service runs and static scans are tested by example or by hand, not by property tests.
