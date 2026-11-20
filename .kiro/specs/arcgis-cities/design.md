# Design Document

## Overview

This design adds six ArcGIS cities (Denver, Philadelphia, Dallas, St. Louis, Washington DC, Akron) to `@aavi/sources` and makes four small engine changes so they can run. The package version becomes 0.4.0. Detroit's spec, fixtures and commands do not change.

The four engine changes:

| Change | Why |
|---|---|
| Optional `cityField` in a spec | Denver Water, Philadelphia and Akron serve more than one town from one layer, so one street address can exist in two towns. C7 needs the town to match. Three specs declare it: denver (`PREM_CITY`), philadelphia (`City`) and akron (`City`). |
| Optional `timeoutMs` in a spec | New query texts took 9 to 25 seconds on Denver, St. Louis and Philadelphia. The 10 second timeout turned good answers into `source-unavailable`. |
| Record date as text | Denver's `Published_Date` arrives as `"2026-11-10"`, not as epoch milliseconds. |
| Scripts take a source key | The five scripts only know Detroit. |

Files that change, found by reading `packages/sources` as it is today:

| File | Change |
|---|---|
| `src/types.ts` | `SourceSpec` gains `cityField?` and `timeoutMs?`. `GeocoderAddressComponents` gains `city?`. |
| `src/address.ts` | `HomeKey` gains `town`. `splitMatched` fills it. New `trimEdges`. |
| `src/spec.ts` | Validator accepts and checks `cityField` and `timeoutMs`. |
| `src/where.ts` | `buildCandidateWhere` adds the town clause. New `buildSampleWhere`. |
| `src/confirm.ts` | New `checkTown`. `confirmCandidates` runs it before each row's Geocoder call. |
| `src/net.ts` | `guardedFetch` and `guardedJson` take an optional `timeoutMs`. |
| `src/feed.ts` | New `readJson` helper. `candidateFields` adds `cityField`. `queryAddressAt` uses `buildSampleWhere`. |
| `src/asof.ts` | `asOfFromEpoch` becomes `asOfFromValue` and also reads day text. |
| `src/answer.ts`, `src/sample.ts` | Follow the renames above. |
| `src/specs.ts` | Six new JSON imports and entries. |
| `src/index.ts` | No new export is needed. |
| `package.json`, root scripts | Version 0.4.0. The root `census` and `crosscheck` npm scripts pass `--` so a source key reaches the script (decided). |
| `scripts/resolveSource.ts` (new) | One function that turns a key into a spec or `unknown-source`. |
| `scripts/lookup.ts`, `census.ts`, `sample.ts`, `crosscheck.ts`, `record-fixtures.ts` | Use `resolveSource`. |
| `sources/<key>.json` (six new) | One data file per city. |
| `test/fixtures/<key>/` (six new) | Recorded fixtures and one `manifest.json` per city. |

Nothing outside `packages/sources` changes. No git command is run.

### Design decisions

1. **The town lives on the home key, and a missing town is not a failure.** `splitMatched` returns `town` as the Geocoder's `addressComponents.city` upper-cased with `asciiUpper`, or `""` when the Geocoder gives none. A spec without `cityField` never reads `town`, so it behaves exactly as in 0.3.0. Only `where.ts` and `confirm.ts` read it, and only when the spec declares `cityField`.
2. **The local town check sits in `confirm.ts`.** It is address matching, not a class value, so it belongs next to the address match. The check runs before the row's Geocoder call, so a dropped row costs no call.
3. **One helper picks the timeout.** `readJson` in `feed.ts` computes `spec.timeoutMs ?? TIMEOUT_MS` and is the only caller of `guardedJson` in that file. `geocode.ts` passes nothing, so the Geocoder keeps 10,000 ms for every spec.
4. **Day text is parsed strictly.** The text must match `/^\d{4}-\d{2}-\d{2}$/`, must survive a `Date.UTC` round trip, and must sit inside the existing `DATE_MIN` and `DATE_MAX`. The date returned is the input text itself.
5. **One script helper.** `scripts/resolveSource.ts` is the only place that turns a key into a spec. Every script calls it before any network call.
6. **Fixtures are per city.** `test/fixtures/<key>/` holds each city's files and its own `manifest.json`. The top-level `test/fixtures/manifest.json` and every Detroit fixture file are never written.
7. **No new limits.** There is no town length cap and no range for `timeoutMs` other than 1,000 to 30,000.
8. **The root npm scripts use `--`.** The root `census` and `crosscheck` scripts end with `--`, so `npm run census -- <key>` passes the key through. This is decided.
9. **Four tests carry the version.** `package.test.ts`, `census.test.ts`, `census.property.test.ts` and `bundle.test.ts` change from 0.3.0 to 0.4.0. This is decided.
10. **The recorder exports its output folder and runs from `dist`.** The recorder's output folder is an export, so tests can write into a temp folder. The builder runs it as `node dist/scripts/record-fixtures.js <key>`. This is decided.
11. **Detroit's crosscheck is part of the final verification.** The builder runs `npm run crosscheck -- detroit` with the six city checks. This is decided.

### Notes for the owner

- The six spec JSON files are in the appendix at the end of this document, copied exactly from the feature request. The appendix wins over every summary in this design. The builder must copy the files without edits, and `test/specs.test.ts` compares every class map to the appendix entry by entry.
- A city's class map is never changed to match a reference number. A live difference is reported, not tuned away (Requirements 10.6, 17.9).
- The live reference numbers from 18 November are for comparison only. The report states what is measured.

## Architecture

```mermaid
flowchart TD
  geo["geocode.ts: geocode (10,000 ms)"] --> addr["address.ts: splitMatched gives HomeKey with town"]
  addr --> where["where.ts: buildCandidateWhere"]
  addr --> confirm["confirm.ts: checkTown, confirmCandidates"]
  where --> lookup["lookup.ts: lookup"]
  lookup --> feed["feed.ts: queryCandidates via readJson"]
  feed --> net["net.ts: guardedJson(url, deps, timeoutMs)"]
  lookup --> confirm
  confirm --> geo
  lookup --> answer["answer.ts: buildAnswer"]
  answer --> asof["asof.ts: asOfFromValue"]
  lookup --> asof
  asof --> feed
  sample["sample.ts: runSample"] --> where2["where.ts: buildSampleWhere"]
  sample --> feed
  census["census.ts, crosscheck.ts"] --> feed
  scripts["scripts/*: resolveSource"] --> specs["specs.ts: specFor"]
```

Dependency rules that already hold and stay: `net.ts` is the only file that calls `fetch`. `lookup.ts`, `confirm.ts` and `answer.ts` contain no `Date`. `asof.ts` is the only file that makes a `Date` and never reads `deps.now`. `src/` does not import `node:fs`. `classify.ts` is the only reader of class values.

### Lookup flow with a town

```mermaid
sequenceDiagram
  participant L as lookup
  participant G as geocode
  participant W as where
  participant F as feed
  participant C as confirm
  L->>G: typed address
  G-->>L: one match with city
  L->>L: splitMatched gives houseNumber, streetPart, zip, town
  L->>W: buildCandidateWhere(spec, home)
  alt cityField declared and town empty or refused
    W-->>L: null
    L-->>L: no-exact-match, no request
  else
    W-->>L: where text
    L->>F: queryCandidates (timeout from spec)
    F-->>L: rows with the town field
    loop each row
      L->>C: checkTown(spec, row, home.town)
      alt town differs
        C-->>L: drop row, no Geocoder call
      else town unusable
        C-->>L: unconfirmed, no Geocoder call
      else same or not declared
        C->>G: row address
      end
    end
  end
```

## Components and Interfaces

### `src/types.ts`

```ts
export interface SourceSpec {
  // existing fields unchanged
  cityField?: string;     // plain identifier, the row's town field
  timeoutMs?: number;     // whole number, 1000 to 30000
}
export interface GeocoderAddressComponents {
  city?: unknown;         // added to the existing list
  // existing fields unchanged
}
```

### `src/address.ts`

```ts
export interface HomeKey {
  houseNumber: string;
  streetPart: string;
  zip: string;
  town: string;           // asciiUpper(components.city), or "" when the Geocoder gives none
}
export function trimEdges(text: string): string;   // removes only space, tab, CR and LF from both ends
```

`splitMatched` keeps every existing rule and returns `null` for the same inputs. It adds one line: `town` is `asciiUpper(components.city)` when `city` is a string, otherwise `""`. It does not trim, so `town` is the Geocoder's own text upper-cased. A missing town never makes `splitMatched` return `null`.

`trimEdges` is new because `classify.ts` keeps its own trim private, and `confirm.ts` must not import from the reader.

### `src/where.ts`

```ts
export function buildCandidateWhere(spec: SourceSpec, key: HomeKey): string | null;
export function buildExclusionClause(spec: SourceSpec): string | null;   // unchanged
export function buildSampleWhere(spec: SourceSpec): string | null;       // new
```

`buildCandidateWhere` builds the 0.3.0 text first (address pattern, then the exclusion). When `spec.cityField` is declared it then appends:

```text
town = key.town
if town is "" -> return null
quoted = quoteLiteral(town)
if quoted is null -> return null
return  <0.3.0 text> + " AND UPPER(" + spec.cityField + ") = " + quoted
```

The town is checked before any text is built, so a refused or missing town returns `null` and `lookup` already maps `null` to `no-exact-match` with no request (C20, C21). When `cityField` is absent, no line above runs and the output is byte for byte the 0.3.0 text. Quoting is by `quoteLiteral` only, which refuses `%` and `_` and doubles quotes.

`buildSampleWhere` returns `buildExclusionClause(spec)` when `cityField` is absent. When it is declared, it quotes `asciiUpper(spec.locality.city)` with `quoteLiteral` and returns `<exclusion> AND UPPER(<cityField>) = <quoted>`. It returns `null` when quoting refuses either value.

### `src/confirm.ts`

```ts
export type TownCheck = 'not-declared' | 'same' | 'differs' | 'unusable';
export function checkTown(spec: SourceSpec, row: FeedRow, town: string): TownCheck;
```

```text
checkTown(spec, row, town):
  if spec.cityField is undefined          -> 'not-declared'
  raw = row[spec.cityField]
  if raw is not a string                  -> 'unusable'
  trimmed = trimEdges(raw)
  if trimmed is ""                        -> 'unusable'
  if asciiUpper(trimmed) === town         -> 'same'
  otherwise                               -> 'differs'
```

`confirmCandidates` calls `checkTown(spec, rows[index], home.town)` first in each task:

| Result | What happens to the row |
|---|---|
| `differs` | Dropped. It is neither kept nor unconfirmed, and no Geocoder call is made. |
| `unusable` | Marked unconfirmed, with no Geocoder call. The existing `unconfirmedIsMoreSevere` rule then applies, as for an unconfirmed address. |
| `same` or `not-declared` | The existing address check runs: the row's address goes to the Geocoder and must give exactly one match equal to the visitor's matched address. |

An empty `town` can never equal a trimmed non-empty value, so a row is never kept on an empty town. In practice `buildCandidateWhere` has already returned `null` in that case. The city's filter only narrows (C9). This check decides locally on our own normalization.

### `src/net.ts`

```ts
export async function guardedFetch(url: string, deps?: Pick<Deps, 'fetch'>, timeoutMs?: number): Promise<GuardResult>;
export async function guardedJson(url: string, deps?: Pick<Deps, 'fetch'>, timeoutMs?: number): Promise<GuardJsonResult>;
```

`timeoutMs` defaults to `TIMEOUT_MS` (10,000). It is the delay of the existing `setTimeout`. The size cap, the redirect limit and the same-host rule do not depend on it. `net.ts` adds no range check of its own, because the validator already limits `timeoutMs` and `geocode.ts` passes nothing.

### `src/feed.ts`

```ts
function readJson(spec: SourceSpec, url: string, deps: Deps): Promise<GuardJsonResult>;
// = guardedJson(url, deps, spec.timeoutMs ?? TIMEOUT_MS)
```

`queryCandidates`, `groupedStatistics`, `queryCount`, `queryLayerEditDate` and `queryAddressAt` all call `readJson` and never `guardedJson`. A scan test checks that `feed.ts` has exactly one `guardedJson(` call, inside `readJson`, so no call site can forget the timeout.

`candidateFields` changes by one line: after the address field, the part fields and the `row-field` date field, it adds `spec.cityField` when declared. The existing `Set` removes repeats. Without `cityField` the string is exactly the 0.3.0 string. `partFields` is untouched, so `queryPartGroups` and `queryGroupedCounts` never request `cityField` and never add a town condition (Requirement 4.3 to 4.5). `queryAddressAt` replaces `buildExclusionClause` with `buildSampleWhere`.

### `src/asof.ts`

```ts
export const DATE_MIN = 946684800000;
export const DATE_MAX = 4102444800000;
export function asOfFromValue(value: unknown, basis: 'record date' | 'layer last edited'): AsOf;
```

```text
asOfFromValue(value, basis):
  try:
    if value is a string:
      if basis is not 'record date'          -> 'date unavailable'   (layer reads are numbers only)
      if not /^\d{4}-\d{2}-\d{2}$/.test(value) -> 'date unavailable'
      y, m, d = Number of the three parts
      t = Date.UTC(y, m - 1, d)
      date = new Date(t)
      if getUTCFullYear != y or getUTCMonth != m - 1 or getUTCDate != d -> 'date unavailable'
      if t < DATE_MIN or t > DATE_MAX                                   -> 'date unavailable'
      return { date: value, basis }
    existing epoch rule, unchanged
  catch -> 'date unavailable'
```

The round trip rejects "2026-02-30" and month 13. The range check rejects "1999-12-31" and "2100-01-02". The regex rejects "2026-1-5", a leading space, a time suffix and the empty string. `Date.UTC` is used so the local time zone never matters. The function never reads `deps.now` or the clock (C5). `asOfFromEpoch` is renamed `asOfFromValue` by a rename tool, so `answer.ts`, `asof.ts` and the tests follow. The name no longer says "epoch" because the function now reads two value kinds.

`answer.ts` already calls it with `recordDateValue(row, spec)` for a `row-field` spec, so Denver's text value reaches it with no change to `classify.ts`.

### `src/spec.ts`

```text
KNOWN_FIELDS adds "cityField" and "timeoutMs" to the optional list.
cityField (when present): checkIdentifier(value, "cityField")
timeoutMs (when present): typeof value === "number" and Number.isInteger(value)
                          and value >= 1000 and value <= 30000, else SpecError("timeoutMs")
checkDuplicateFields: note(spec.cityField, "cityField") after asOf.field and before the declared parts
```

`Number.isInteger` is false for `NaN`, `Infinity`, `1.5`, the text "30000", `null` and booleans, so each is rejected with the path `timeoutMs`. `timeoutMs` is not a field name, so it is not noted in the duplicate check. Any other range is not added.

### `src/sample.ts`

`runSample` calls `buildSampleWhere(spec)` in place of `buildExclusionClause(spec)`, passes the result to `queryCount`, and throws `SampleError('bad-spec')` when it is `null`. The lookup input stays `${address}, ${spec.locality.city}, ${spec.locality.state}`. For Denver, Philadelphia and Akron the sample therefore draws rows from the spec's own city only.

### `src/specs.ts`

Six new lines of the form `import denver from '../sources/denver.json' with { type: 'json' };` and six entries in the `register([...])` list, so the registry holds `detroit`, `denver`, `philadelphia`, `dallas`, `stlouis`, `dc` and `akron`. `register` already checks that `spec.key` equals the registered name and validates every spec at load. `detroitSpec` and `sources/detroit.json` do not change. The scan test already compares the files in `sources/` with the registry and fails on a missing entry.

### `scripts/resolveSource.ts` (new)

```ts
export function resolveSource(key: string | undefined): SourceSpec | 'unknown-source';
```

It calls `specFor(key)` and returns `'unknown-source'` for `undefined`, an empty string, an unknown key, `constructor`, `__proto__` or a non-string. `specFor` uses `Map.get`, so matching is exact and case-sensitive and inherited names never resolve. Each script prints exactly `error: unknown-source` (never the key), returns 1, and makes no network call.

| Script | Arguments |
|---|---|
| `lookup` | 1 argument: address for `detroit`. 2 arguments: key then address. 0 or 3 or more, or a blank address: the existing usage error, exit 2. |
| `census` | 0 arguments: `detroit`. 1 argument: that key. |
| `sample` | 1 argument: a count for `detroit`. 2 arguments: key then count. The count keeps `parseCount` (1 to 100). Any other shape: the existing usage error, exit 2. |
| `crosscheck` | 0 arguments: `detroit`. 1 argument: that key. It already calls `specFor`, and moves onto `resolveSource`. |
| `record-fixtures` | Exactly one argument, a key. Zero or more than one: the usage error, exit 2. |

No script prints a typed address or an unknown key. Crosscheck keeps printing only its ASCII-escaped group lines (C40).

### `scripts/record-fixtures.ts`

The recorder keeps today's pattern. Each building is a table entry whose house number and street word are stored apart and joined at run time, so no full address literal sits in the repo:

```ts
interface Building {
  number: string;        // e.g. "10"
  typedStreet: string;   // the street text as typed, e.g. "W 14th Ave Pkwy"
  word: string;          // upper-case street word that must follow the number, e.g. "14TH"
  tail: string;          // the rest of the typed address, e.g. "Denver, CO 80204"
}
const BUILDINGS: Readonly<Record<string, Building>>;   // the six new keys only
```

The typed query is `${number} ${typedStreet}, ${tail}`, joined at run time. The address check for every Geocoder reply and every candidate row is a regular expression built at run time from `number`, an optional one-letter direction and `word`, ending at a word edge: `^number (?:[NSEW] )?WORD` followed by a non-alphanumeric or the end. The values for each city are the six Public_Building addresses in Requirement 11. A key with no `BUILDINGS` entry, including `detroit`, gives `unknown-source`, so the recorder cannot write a Detroit file (Requirement 9.6).

```text
main(argv):
  if argv.length is not 1: usage error, exit 2
  spec = resolveSource(argv[0]); building = BUILDINGS[key]   (own key only)
  if spec or building is missing: "error: unknown-source", exit 1, no call
  collect everything in memory:
    1 geocode the building           -> must be one match that passes the address check
    2 splitMatched, buildCandidateWhere, queryCandidates
    3 every candidate row address must pass the address check, or Abort (nothing written)
    4 for each row that checkTown does not drop or mark unusable: geocode the row's address
         with the spec locality and the building's zip; every match must pass the address check
    5 census reply: queryGroupedCounts when the spec has wholeLine, else queryPartGroups
    6 count reply: queryCount
    7 layer reply: only when spec.asOf.kind is 'layer-edit'
  only after every check passes:
    write files into test/fixtures/<key>/ and write test/fixtures/<key>/manifest.json
```

File names inside `test/fixtures/<key>/`: `geocode.json`, `feed-candidates.json`, `geocode-candidate-<n>.json`, `feed-census.json`, `feed-count.json`, and `layer.json` for `layer-edit` specs. The manifest is `{ key, source, recorded, files }`, where `source` is `spec.name` and `recorded` is the day from `deps.now` (the script is outside `src/`, so it may read it). The top-level `test/fixtures/manifest.json` is never opened. The Broadway multi-match fixture is Detroit only, so it is not recorded for the new cities. Output lines are file names and failure kinds only (C40).

The existing Detroit fixtures stay in place and are never rewritten. `scripts.test.ts` and `recorder.test.ts` change to match the new recorder shape, and add a check that the Detroit fixture files and the top-level manifest are byte for byte unchanged after a recorder run into a temp folder.

## Data Models

### Spec additions

```json
{
  "cityField": "City",
  "timeoutMs": 30000
}
```

These are example shapes. The real values for each city come from the feature request. Both fields are optional. A spec with neither is valid and behaves as in 0.3.0.

### Home key

```ts
interface HomeKey { houseNumber: string; streetPart: string; zip: string; town: string }
```

### Fixture folder

```text
test/fixtures/<key>/
  manifest.json
  geocode.json
  feed-candidates.json
  geocode-candidate-1.json ...
  feed-census.json
  feed-count.json
  layer.json            (layer-edit specs only)
```

Fixtures are recorded from live responses, never typed by hand. They hold public buildings and counts only (Requirement 12.5).

The candidate row counts were measured as denver 2, philadelphia 5, dallas 2, stlouis 1, dc 1 and akron 2. If a live recording finds a different number, the recorder's own rules decide, and the report says so.

### City summary

| Key | Census basis | Date | Town field | Notes |
|---|---|---|---|---|
| denver | city class | row-field `Published_Date`, text | declared (`PREM_CITY`) | slow, `timeoutMs` set |
| philadelphia | city class | layer-edit | declared (`City`) | slow, `timeoutMs` set |
| dallas | city class | layer-edit | not declared | numeric status codes |
| stlouis | combined sides | layer-edit | not declared | slow, numeric status codes |
| dc | combined sides | none | not declared | raise-only point-of-entry field |
| akron | combined sides | layer-edit | declared (`City`) | utility side official, home side official |

The table is a summary. The appendix at the end of this document wins over it. Dallas, St. Louis and DC declare no town field.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Reflection after the prework: the 1.5 and 2.6 criteria both say "no `cityField` means 0.3.0", so they are one property (Property 2). The 5.5 round trip joins the 1.6 round trip (Property 9). The 5.4 and 6.3 default timeout joins the timeout property (Property 10). The date criteria 7.3 and 7.4 join the malformed-value property (Property 13). Classifier rules in Requirement 11 reuse the existing reader and overall properties, so they are examples against the new specs and add no property. Criteria on replay, registry, version and live runs are examples, smoke or integration checks and are in the Testing Strategy.

### Property 1: The town reaches the filter only as a quoted value

For any `HomeKey` and any spec that declares `cityField`, `buildCandidateWhere` returns the 0.3.0 text followed by exactly ` AND UPPER(<cityField>) = ` and the `quoteLiteral` form of `town` when `town` is non-empty and accepted by `quoteLiteral`. For any `town` that is empty or refused (including texts with `%`, `_`, `--`, `' OR 1=1` and Unicode quotes), it returns `null`, and `lookup` then makes no candidate request and returns `no-exact-match`.

**Validates: Requirements 2.1, 2.2, 2.4, 2.5, 2.7, 13.2**

### Property 2: Without `cityField` the query is the 0.3.0 query

For any `HomeKey` (with any `town`, empty or not) and any spec with no `cityField`, `buildCandidateWhere` returns the same text as the 0.3.0 builder, the candidate `outFields` equals the 0.3.0 string, and `confirmCandidates` makes the same Geocoder calls as in 0.3.0.

**Validates: Requirements 1.5, 2.6**

### Property 3: The town field is requested after the 0.3.0 fields

For any valid spec that declares `cityField`, the candidate `outFields` is the 0.3.0 list in its order, followed by `cityField` when it is not already in that list, each name once.

**Validates: Requirements 2.3**

### Property 4: A row is kept only when its town equals the visitor's town

For any spec that declares `cityField`, any row town value and any visitor town, `checkTown` returns `same` exactly when the value is text that, trimmed of space, tab, CR and LF and upper-cased with `asciiUpper`, equals the visitor's town. It returns `unusable` when the value is not text or is empty after trimming. It returns `differs` otherwise. Padding by space, tab, CR or LF never changes the result.

**Validates: Requirements 3.2, 3.3, 3.4, 3.6, 13.1**

### Property 5: A row from another town never reaches a class

For any set of candidate rows with mixed towns returned by the city's server, `lookup` calls the Geocoder only for rows whose town is `same`, never counts a `differs` row in `recordCount`, and never takes its class. A `differs` row is neither kept nor unconfirmed. An `unusable` row is unconfirmed and costs no Geocoder call.

**Validates: Requirements 3.1, 3.3, 3.5, 3.6, 3.7, 13.1**

### Property 6: The sample filter is quoted and narrows to the spec's city

For any spec that declares `cityField` and any `locality.city`, `buildSampleWhere` ends with ` AND UPPER(<cityField>) = ` and the `quoteLiteral` form of `asciiUpper(locality.city)`. When `quoteLiteral` refuses the text, it returns `null` and the sample sends no request. Without `cityField` it equals `buildExclusionClause`.

**Validates: Requirements 4.1, 4.2**

### Property 7: Census and crosscheck ignore the town field

For any valid spec, the grouped queries sent by the census and the crosscheck are identical with and without `cityField`: the same `groupByFieldsForStatistics`, the same `where` of `1=1`, and no `cityField` in any request.

**Validates: Requirements 4.3, 4.4, 4.5**

### Property 8: The validator accepts `cityField` and `timeoutMs` only in their allowed forms

For any value, a spec is accepted with that `cityField` only when it is a string matching the plain identifier rule, and rejected with the path `cityField` otherwise. A `cityField` that repeats another declared field name is rejected with an error naming the field and the paths of its first two uses. For any value, a spec is accepted with that `timeoutMs` only when it is a whole number from 1,000 to 30,000 inclusive, and rejected with the path `timeoutMs` otherwise (including 999, 30001, 1.5, "30000", negatives, `NaN`, `Infinity`, `null` and booleans).

**Validates: Requirements 1.1, 1.2, 1.3, 1.4, 5.1, 5.2, 13.5**

### Property 9: Spec round trip

For any valid spec, including specs that declare `cityField` or `timeoutMs`, parsing it from JSON text, serializing it and parsing again gives a spec deeply equal to the first parse.

**Validates: Requirements 1.6, 5.5, 13.10**

### Property 10: Each call times out at its own limit

For any valid spec and any transport that never settles, each feed call (candidate query, layer read, grouped queries, count, sample read) sets its timer to `spec.timeoutMs`, or to 10,000 when the spec declares none. Each Geocoder call sets its timer to 10,000 for every spec. The tests run on fake timers, so none waits for a real timeout.

**Validates: Requirements 5.4, 6.1, 6.2, 6.3, 13.4**

### Property 11: A timeout ends in a non-answer with no class

For any spec and any single call that times out in a lookup, the result is a non-answer whose only property is `state`. A timeout of the layer read on a `layer-edit` spec keeps the answer and sets `asOf` to `date unavailable`. A timeout in the census gives a named error and no counts.

**Validates: Requirements 6.4, 6.6, 14.1**

### Property 12: Valid day text returns itself

For any real calendar day from 2000-01-01 to 2100-01-01, both ends included, `asOfFromValue` of its `YYYY-MM-DD` text with basis `record date` returns `{ date: <that text>, basis: 'record date' }`, whatever the local time zone.

**Validates: Requirements 7.1, 7.6, 7.7, 13.6**

### Property 13: Every other value is an epoch day or unavailable

For any value that is not valid day text, `asOfFromValue` returns the UTC day only when the value is a whole number inside `DATE_MIN` and `DATE_MAX`, and `date unavailable` otherwise. This includes "2026-02-30", "2026-1-5", " 2026-11-10", "2026-11-10T00:00:00Z", "1999-12-31", "2100-01-02", the empty string, `null`, missing values, fractions and `NaN`. The result never depends on `deps.now`.

**Validates: Requirements 7.2, 7.3, 7.4, 7.5**

### Property 14: Only a registered key names a source

For any string, `resolveSource` returns a spec only when the string is exactly an own key of the registry. For any other string, including the empty string, a different case of a real key, `constructor` and `__proto__`, it returns `unknown-source`, and a script that gets it prints `error: unknown-source` and makes zero requests.

**Validates: Requirements 8.6, 8.8, 8.9, 9.5, 13.8**

### Property 15: The recorder writes only public-building addresses

For any list of candidate row addresses and Geocoder matches from a scripted transport, the recorder writes a file only when every address passes the building check. When any one does not, it aborts and writes no file, including no manifest.

**Validates: Requirements 9.4, 9.8**

### Property 16: Safe-integer group values are accepted and classified by their decimal key

For any list of grouped replies in which every group field holds a safe integer, the crosscheck accepts the list, classifies each group as if the value were its decimal text, and counts it. The class totals add up to the grand total, and each printed line holds the decimal key, the overall class and the count, in ASCII only.

**Validates: Requirements 10.3, 10.4**

### Property 17: Any other number, a boolean, an object or an array in a group is bad-json

For any grouped reply in which one group field holds a non-integer, `NaN`, an infinity, a number outside the safe-integer range, `-0`, a boolean, an object or an array, the crosscheck gives `bad-json` and prints nothing. `-0` is refused because its decimal key would read as `0` and merge with a real zero. The side-only census applies the same rule to a raw value of `-0`.

**Validates: Requirements 10.9, 10.10**

## Invariant Table

| Invariant | Upheld by | Proved by |
|---|---|---|
| C1. Non-lead only from a listed whole value | `src/classify.ts`: `readValue` (private), `classifyRecord`. The six class maps are data in `sources/<key>.json`. | `test/reader.property.test.ts`; `test/classify.property.test.ts`; `test/specs.test.ts` (class maps compared entry by entry, DC `"LEAD\n"` and numeric Dallas and St. Louis codes as examples) |
| C2. Never milder than the city's class | `src/classify.ts`: `classifyRecord` and its raise rule | `test/overall.property.test.ts`; `test/overall.exhaustive.test.ts`; live `npm run crosscheck -- <key>` (less severe must be 0 for denver, philadelphia and dallas) |
| C3. Every failure is a non-answer with no class | `src/lookup.ts`: `nonAnswer` and the outer `catch`; `src/asof.ts`: `layerEditAsOf` own `catch`; `src/census.ts`: `CensusError` | `test/lookup.failures.property.test.ts`; `test/lookup.timeout.property.test.ts` (new, Properties 10 and 11); `test/asof.test.ts` |
| C5. The record's own date, never our fetch time | `src/asof.ts`: `asOfFromValue`, `layerEditAsOf`. The only file that makes a `Date`. | `test/asof.property.test.ts` (Properties 12 and 13, sentinel `deps.now`); `test/asof.test.ts` (malformed text examples); `test/scan.test.ts` (no `Date` in `lookup.ts`, `confirm.ts`, `answer.ts`; none of `Date.now`, `new Date()`, `deps.now` in `asof.ts`) |
| C7. One home or no answer | `src/confirm.ts`: `checkTown`, `confirmCandidates`, `unconfirmedIsMoreSevere`; `src/feed.ts`: `readFeedReply` | `test/lookup.town.property.test.ts` (new, Properties 4 and 5); `test/lookup.localmatch.property.test.ts`; `test/lookup.unconfirmed.property.test.ts`; a same-street-two-towns example in `test/lookup.test.ts` |
| C9. The city's filter only narrows | `src/confirm.ts`: `checkTown` decides locally on our own normalization, then the address check | `test/lookup.town.property.test.ts` (extra and near-miss candidates, only the visitor's town is kept); `test/lookup.localmatch.property.test.ts` |
| C20. Visitor text reaches a query only as a quoted value | `src/quote.ts`: `quoteLiteral`; `src/where.ts`: `buildCandidateWhere`, `buildSampleWhere`; `src/spec.ts`: identifier checks for `cityField` | `test/where.property.test.ts` (Properties 1, 2, 6); `test/quote.property.test.ts`; `test/spec.property.test.ts` (Property 8) |
| C21. Every query and response is bounded | `src/net.ts`: `guardedJson` timeout, size cap, redirect rule; `src/feed.ts`: `readJson`, `CANDIDATE_LIMIT`, `MAX_GROUPS`; `src/spec.ts`: `timeoutMs` range | `test/net.property.test.ts`; `test/feed.test.ts` (one `guardedJson` call in `feed.ts`); `test/lookup.timeout.property.test.ts`; `test/census.property.test.ts` |
| C27. A response carries the one matched record only | `src/feed.ts`: `candidateFields` requests only declared fields plus `cityField`; `src/answer.ts`: `buildAnswer` returns one chosen row | `test/feed.property.test.ts` (Property 3); `test/answer.property.test.ts`; `test/lookup.answer.property.test.ts` (the answer holds no town and no other row) |
| C40. No address in a log, a file or a URL | `scripts/*`: print fixed kinds only; `scripts/record-fixtures.ts`: building table and pre-write check; `src/census.ts`: `CensusError` message is the kind | `test/privacy.test.ts`; `test/scripts.test.ts` (unknown key never echoed); `test/recorder.property.test.ts` (Property 15); `test/scan.test.ts` (no full address literal in `scripts/record-fixtures.ts`) |

## Error Handling

| Where | Failure | Result |
|---|---|---|
| `assertValidSpec` | Bad `cityField`, bad `timeoutMs`, repeated field | `SpecError` naming one path. The registry throws at load. `lookup` returns `source-unavailable`. |
| `splitMatched` | Missing town | Not a failure. `town` is `""`. Specs with `cityField` then get `null` from `buildCandidateWhere`. |
| `buildCandidateWhere` | `cityField` declared and `town` empty or refused | `null`, then `no-exact-match`, with no request. |
| `buildSampleWhere` | `quoteLiteral` refuses `locality.city` | `null`, then `SampleError('bad-spec')`, with no request. |
| `checkTown` | Row town differs | Row dropped, no Geocoder call. |
| `checkTown` | Row town missing, not text, or blank after trim | Row unconfirmed, no Geocoder call. |
| any feed call | Timeout, size cap, other host redirect | `source-unavailable`, or a named census error. No class. |
| layer read | Any failure, including a timeout | The answer stays and `asOf` is `date unavailable`. |
| `asOfFromValue` | Day text that is malformed, not a real day or out of range | `date unavailable`. |
| scripts | Unknown or empty key, `constructor`, `__proto__` | `error: unknown-source`, exit 1, no request. |
| `record-fixtures` | Any address that fails the building check, or a failed call | `error: <kind>`, exit 1, nothing written. |

Messages avoid the word "safe" and its forms, and no new text names an address, a town or a key.

### Detroit stays unchanged

Detroit declares neither `cityField` nor `timeoutMs`. Its candidate query, `outFields`, answer, census and crosscheck match 0.3.0, except for the version stamp. The live Detroit crosscheck must still print 0 rows more severe and 0 rows less severe. A non-zero value is reported with its rows. No map or rule is tuned to make it 0.

### Live verification

The builder runs `npm run build` and `npm test` (0 failed, 0 skipped), then for each of the six keys `npm run lookup -- <key> "<building address>"`, `npm run census -- <key>`, `npm run crosscheck -- <key>` and `npm run sample -- <key> 20`. It also runs `npm run crosscheck -- detroit`, which must print 0 and 0. The report gives each exit code and output, each city's answer, census basis and total next to the `returnCountOnly` total, crosscheck totals, sample state counts and median time, the property tests with run counts, and credits used. The 18 November numbers in Requirement 17 are reference numbers only. A command that cannot finish is reported by its named failure and never as a zero.

## Testing Strategy

Property-based testing applies. The town clause, the town check, the validator, the date reader, the key resolver and the timeout choice are pure or near-pure functions with large input spaces. Network behavior uses the scripted fake `fetch` in `test/helpers/fakeFetch.ts`. Live behavior is checked by the builder's final commands, not by the suite.

### Tools and configuration

- vitest 5.1.0 and fast-check 4.10.2, already in `devDependencies`.
- Every property test uses `numRuns: RUNS_HEAVY` (1000) from `test/helpers/propertyConfig.ts`. Existing property tests keep their run count or higher. `scan.test.ts` already fails any other `numRuns` value.
- Each property test is one `fc.assert` with a comment: `Feature: arcgis-cities, Property <n>: <text>`.
- Timeout tests use `vi.useFakeTimers()` and a transport that never settles. They read the delay given to `setTimeout`. No test waits for a real timeout.
- Each test file opens with a comment of at most three lines that says what the file does not cover.
- `test/setup.ts` still blocks any real `fetch`.

### New and changed tests

| Test file | Content |
|---|---|
| `test/where.property.test.ts`, `test/where.test.ts` | Properties 1, 2, 6. The 0.3.0 oracle stays as the reference builder. |
| `test/feed.property.test.ts`, `test/feed.test.ts` | Property 3, Property 7 (grouped query URLs), the exact Detroit `outFields`, and a scan that `feed.ts` has one `guardedJson(` call. |
| `test/lookup.town.property.test.ts` (new) | Properties 4 and 5, with the generator for town text including padding by space, tab, CR, LF, case changes and non-text values. |
| `test/lookup.test.ts` | Same street address in two towns served by one layer, with the city's server returning both rows: the answer comes from the visitor's town and `recordCount` is 1. A request count of zero when the Geocoder gives no town. |
| `test/lookup.timeout.property.test.ts` (new) | Properties 10 and 11 on fake timers, including a `layer-edit` timeout that keeps the answer. |
| `test/spec.property.test.ts`, `test/spec.test.ts` | Properties 8 and 9. One example per rejected `timeoutMs` value and per `cityField` rule. `test/helpers/generators.ts` gains optional `cityField` and `timeoutMs`. |
| `test/asof.property.test.ts`, `test/asof.test.ts` | Properties 12 and 13, every malformed text in Requirement 7.2, a run under a non-UTC `TZ`, and the scan for no clock. |
| `test/scripts.test.ts` | Argument shapes for each script, usage errors kept, Property 14 through `resolveSource`, zero requests for an unknown key, and no echo of the key. |
| `test/recorder.test.ts`, `test/recorder.property.test.ts` | Property 15. A recorder run into a temp folder writes the listed files and a per-city manifest. The repo's Detroit fixture files and top-level manifest are unchanged. |
| `test/crosscheck.property.test.ts`, `test/crosscheck.test.ts` | Properties 16 and 17. Safe-integer codes are classified by their decimal key and counted. Other numbers, `-0`, booleans, objects and arrays give `bad-json` and print nothing. |
| `test/census.sides.test.ts` | One example: a raw value of `-0` in a side-only group gives `bad-json`. |
| `test/specs.test.ts` | Seven registry keys, `specFor` returns the spec whose `key` equals the lookup key, each of the six class maps equals the appendix entry by entry, a failure on any missing, extra or changed entry, and the `sources/` listing matches the registry. |
| `test/cities.replay.test.ts` (new) | For each of the six keys, the recorded lookup and census replay from `test/fixtures/<key>/` through the fake `fetch`. Each lookup gives the Requirement 11 answer and `asOf` basis. Each census checks its basis and total. A missing fixture file fails with the key and the file kind. |
| `test/package.test.ts`, `test/bundle.test.ts` | Version 0.4.0 in `package.json` and the census stamp, seven keys exported, no runtime dependency, bundle still builds with the new JSON imports. |
| `test/scan.test.ts` | Updated for `asOfFromValue`, the single `guardedJson` call in `feed.ts`, no `Date` in `lookup.ts`, `confirm.ts`, `answer.ts`, and no full building address literal in `scripts/record-fixtures.ts`. |

### Fixtures and data rules

- City fixtures are recorded by `record-fixtures` from live responses. None is typed by hand. They hold public buildings and counts only.
- Detroit's fixtures, `test/fixtures/manifest.json` and Detroit's spec are not edited.
- The Public_Test_Address strings for the six buildings appear only as joined-at-run-time parts in the recorder and in the replay test's inputs built the same way.
- Tests for cities with no recorded fixture yet cannot pass. The recorder runs against the live servers once per key during the build.

### Version and package

`package.json` and the version read by `src/version.ts` become 0.4.0. `npm pack -w @aavi/sources` must give a 0.4.0 package. The packed copy replaces `aavi-sources-0.3.0.tgz` for the Crew App. The Crew App's allowlists are not part of this spec. The four tests that carry the version are `package.test.ts`, `census.test.ts`, `census.property.test.ts` and `bundle.test.ts`.

## Appendix: the six spec files

The appendix wins over any summary table; task 2.1 copies the files from this appendix; test/specs.test.ts compares each class map with it.

### sources/denver.json

```json
{
  "key": "denver",
  "name": "Denver Water",
  "publisherPage": "https://www.denverwater.org/your-water/water-quality/lead/lead-service-lines/investigative-process",
  "dialect": "arcgis",
  "endpoint": "https://services.arcgis.com/czCXlxn6hYtK4vdg/arcgis/rest/services/LRP_Inventory_LCRR_DEMO/FeatureServer/0",
  "locality": {"city":"Denver","state":"CO"},
  "addressField": "prem_full_addr",
  "addressPattern": "prefix",
  "cityField": "PREM_CITY",
  "timeoutMs": 30000,
  "asOf": {"kind":"row-field","field":"Published_Date"},
  "wholeLine": {"field":"lsli_final_lead_cat","classMap":{"No lead service line. Not included in Lead Reduction Program.":"non-lead","Confirmed lead service line; included in the Lead Reduction Program.":"lead","Unknown; likely to have lead service line. Included in the Lead Reduction Program.":"unknown","Unknown; unlikely to have lead service line. Not included in the Lead Reduction Program.":"unknown"}}
}
```

### sources/philadelphia.json

```json
{
  "key": "philadelphia",
  "name": "Philadelphia Water Department",
  "publisherPage": "https://water.phila.gov/service-line/",
  "dialect": "arcgis",
  "endpoint": "https://services2.arcgis.com/POWz8dBwmjnei8fu/arcgis/rest/services/vwPublicFacingInventory/FeatureServer/0",
  "locality": {"city":"Philadelphia","state":"PA"},
  "addressField": "FullAddr",
  "addressPattern": "prefix",
  "cityField": "City",
  "timeoutMs": 30000,
  "asOf": {"kind":"layer-edit"},
  "wholeLine": {"field":"SLClass","classMap":{"Lead":"lead","Galvanized":"galvanized-requiring-replacement","Unknown":"unknown","Non-Lead":"non-lead"}},
  "utilitySide": {"raiseOnly":[{"field":"MainToCurb_Material","classMap":{"Lead":"lead","Galvanized":"galvanized-requiring-replacement","Non-Lead":"non-lead","No Record":"unknown"}}]},
  "homeSide": {"raiseOnly":[{"field":"CurbToMeter_Material","classMap":{"Lead":"lead","Galvanized":"galvanized-requiring-replacement","Non-Lead":"non-lead","No Record":"unknown"}}]}
}
```

### sources/dallas.json

```json
{
  "key": "dallas",
  "name": "Dallas Water Utilities",
  "publisherPage": "https://dallascityhall.com/departments/waterutilities/Pages/Lead-and-Copper-.aspx",
  "dialect": "arcgis",
  "endpoint": "https://services2.arcgis.com/rwnOSbfKSwyTBcwN/arcgis/rest/services/ServiceLine_viewing_270d198a2a4f44cdbc63b617e6c52ff2/FeatureServer/0",
  "locality": {"city":"Dallas","state":"TX"},
  "addressField": "address",
  "addressPattern": "prefix",
  "timeoutMs": 30000,
  "asOf": {"kind":"layer-edit"},
  "wholeLine": {"field":"bothsidesstatus","classMap":{"Unknown":"unknown","Lead":"lead","Non-Lead":"non-lead","Galvanized Requiring Replacement":"galvanized-requiring-replacement"}},
  "utilitySide": {"official":{"field":"utilstatus","classMap":{"0":"unknown","1":"lead","2":"non-lead","3":"galvanized-requiring-replacement"}},"raiseOnly":[{"field":"utilmaterial","classMap":{"Non-Lead - Copper":"non-lead","Non-Lead - Plastic":"non-lead","Non-Lead - Other":"non-lead","Ductile":"non-lead","Galvanized":"galvanized-requiring-replacement","Lead":"lead","Lead-lined galvanized":"lead","Unknown - Material Unknown":"unknown","Unknown - Likely Lead":"unknown","Unknown - Unlikely Lead":"unknown"}}]},
  "homeSide": {"official":{"field":"custstatus","classMap":{"0":"unknown","1":"lead","2":"non-lead","3":"galvanized-requiring-replacement"}},"raiseOnly":[{"field":"custmaterial","classMap":{"Non-Lead - Copper":"non-lead","Non-Lead - Plastic":"non-lead","Non-Lead - Other":"non-lead","Ductile":"non-lead","Galvanized":"galvanized-requiring-replacement","Lead":"lead","Lead-lined galvanized":"lead","Unknown - Material Unknown":"unknown","Unknown - Likely Lead":"unknown","Unknown - Unlikely Lead":"unknown"}}]}
}
```

### sources/stlouis.json

```json
{
  "key": "stlouis",
  "name": "St. Louis Water Division",
  "publisherPage": "https://www.arcgis.com/home/item.html?id=80c69343cc2d418fb1796a342a863aac",
  "dialect": "arcgis",
  "endpoint": "https://services6.arcgis.com/HZXbCkpCSqbGd0vK/arcgis/rest/services/STLWD_LSLI__Read_Only_View/FeatureServer/0",
  "locality": {"city":"St. Louis","state":"MO"},
  "addressField": "address",
  "addressPattern": "spaced",
  "timeoutMs": 30000,
  "asOf": {"kind":"layer-edit"},
  "utilitySide": {"official":{"field":"utilstatus","classMap":{"0":"unknown","1":"lead","2":"non-lead","3":"galvanized-requiring-replacement"}},"raiseOnly":[{"field":"utilmaterial","classMap":{"0":"unknown","81":"non-lead","83":"non-lead","84":"non-lead","88":"non-lead","89":"galvanized-requiring-replacement","93":"non-lead","94":"non-lead","109":"lead","110":"non-lead"}}]},
  "homeSide": {"official":{"field":"custstatus","classMap":{"0":"unknown","1":"lead","2":"non-lead","3":"galvanized-requiring-replacement"}},"raiseOnly":[{"field":"custmaterial","classMap":{"0":"unknown","81":"non-lead","83":"non-lead","84":"non-lead","88":"non-lead","89":"galvanized-requiring-replacement","93":"non-lead","94":"non-lead","109":"lead","110":"non-lead"}}]}
}
```

### sources/dc.json

```json
{
  "key": "dc",
  "name": "DC Water",
  "publisherPage": "https://www.dcwater.com/resources/lead/do-you-have-lead-pipes/let-us-help-you-find-out",
  "dialect": "arcgis",
  "endpoint": "https://geo.dcwater.com/arcgis/rest/services/Public/WaterServiceInfo/MapServer/0",
  "locality": {"city":"Washington","state":"DC"},
  "addressField": "PremiseAddress",
  "addressPattern": "prefix",
  "timeoutMs": 30000,
  "asOf": {"kind":"none"},
  "utilitySide": {"official":{"field":"PublicServiceMaterial","classMap":{"COPPER":"non-lead","NON-LEAD":"non-lead","BRASS":"non-lead","BRASS AND COPPER":"non-lead","BRASS_CU":"non-lead","DUCTILE":"non-lead","DUCTILE IRON":"non-lead","CASTIRON":"non-lead","CAST IRON":"non-lead","PLASTIC OR PVC TYPE":"non-lead","PLAST_CU":"non-lead","GALVANIZED IRON":"galvanized-requiring-replacement","GALVANIZED IRON AND COPPER":"galvanized-requiring-replacement","GALVANIZED IRON AND BRASS":"galvanized-requiring-replacement","LEAD":"lead","LEAD AND COPPER":"lead","LEAD AND BRASS":"lead","LEAD_BRASS":"lead","LEAD_CU":"lead","LEAD_GALV":"lead","IRON WITH LEAD":"lead","IRON AND LEAD":"lead","GALVANIZED IRON WITH LEAD":"lead","NO INFORMATION":"unknown","IRON AND COPPER":"unknown","BRASS AND IRON":"unknown","IRON AND BRASS":"unknown"}}},
  "homeSide": {"official":{"field":"PrivateServiceMaterial","classMap":{"COPPER":"non-lead","NON-LEAD":"non-lead","BRASS":"non-lead","BRASS AND COPPER":"non-lead","BRASS_CU":"non-lead","DUCTILE":"non-lead","DUCTILE IRON":"non-lead","CASTIRON":"non-lead","CAST IRON":"non-lead","PLASTIC OR PVC TYPE":"non-lead","PLAST_CU":"non-lead","GALVANIZED IRON":"galvanized-requiring-replacement","GALVANIZED IRON AND COPPER":"galvanized-requiring-replacement","GALVANIZED IRON AND BRASS":"galvanized-requiring-replacement","LEAD":"lead","LEAD AND COPPER":"lead","LEAD AND BRASS":"lead","LEAD_BRASS":"lead","LEAD_CU":"lead","LEAD_GALV":"lead","IRON WITH LEAD":"lead","IRON AND LEAD":"lead","GALVANIZED IRON WITH LEAD":"lead","NO INFORMATION":"unknown","IRON AND COPPER":"unknown","BRASS AND IRON":"unknown","IRON AND BRASS":"unknown"}},"raiseOnly":[{"field":"POEServiceMaterialType","classMap":{"Copper":"non-lead","Brass":"non-lead","Plastic":"non-lead","Galvanized":"galvanized-requiring-replacement","Lead":"lead"}}]}
}
```

### sources/akron.json

```json
{
  "key": "akron",
  "name": "City of Akron",
  "publisherPage": "https://www.arcgis.com/home/item.html?id=1a24f272cd504e13a9943f1a8bd98493",
  "dialect": "arcgis",
  "endpoint": "https://services1.arcgis.com/8roChjXOF0iBhNoB/arcgis/rest/services/City_of_Akron_2024_Ohio_EPA_Service_Line_Inventory/FeatureServer/0",
  "locality": {"city":"Akron","state":"OH"},
  "addressField": "Address",
  "addressPattern": "prefix",
  "cityField": "City",
  "timeoutMs": 30000,
  "asOf": {"kind":"layer-edit"},
  "utilitySide": {"official":{"field":"Material_S","classMap":{"PB":"lead","PBG":"lead","GAL":"galvanized-requiring-replacement","OT":"non-lead","CU":"non-lead","PL":"non-lead","LPB":"unknown","UPB":"unknown","MU":"unknown"}}},
  "homeSide": {"official":{"field":"Material_HL","classMap":{"PB":"lead","PBG":"lead","GAL":"galvanized-requiring-replacement","OT":"non-lead","CU":"non-lead","PL":"non-lead","LPB":"unknown","UPB":"unknown","MU":"unknown"}}}
}
```
