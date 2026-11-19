# Design Document

## Overview

This design makes `@aavi/sources` read four shapes of city data with one engine: a whole-line class, side statuses only, side materials only, and side materials with point-of-entry fields. It adds the record date to the answer, a spec registry, and a census and crosscheck that follow the same rule as a lookup. Only Detroit moves to the new schema. The package version becomes 0.3.0.

The design follows what exists in `packages/sources` today. The pieces that change:

| File | Change |
|---|---|
| `src/types.ts` | New `SourceSpec`, `Side`, `AsOfSpec`, `ClassifiedRecord`, `AsOf`. `Answer` and `Census` grow. |
| `src/spec.ts` | Validator rewritten for the new schema. No longer imports JSON. |
| `src/specs.ts` (new) | Registry: `specs`, `specFor`, `detroitSpec`. |
| `src/parts.ts` (new) | `declaredParts(spec)`: every declared field, in one fixed order. |
| `src/classify.ts` | Private `readValue`, new `classifyRecord`, `recordDateValue`. |
| `src/asof.ts` (new) | Turns an epoch value into an `AsOf`. The only place a `Date` is made. |
| `src/answer.ts` | Picks the row, builds the answer with `base`, sides and `asOf`. |
| `src/where.ts` | `addressPattern`, optional `exclude`. |
| `src/feed.ts` | New `outFields`, shared grouped query, layer read. |
| `src/lookup.ts` | Layer read after the answer is built. |
| `src/census.ts` | Side-only branch, `basis`, `too-many-groups`. |
| `scripts/crosscheck.ts` | Spec from `specFor`, side-only mode. |
| `sources/detroit.json` | Moved to the new schema, same maps. |
| `src/index.ts`, `package.json` | New exports, version 0.3.0. |

Nothing outside `packages/sources` changes. No network call is added except the one layer read for `layer-edit` sources and the grouped query for sources with no whole-line class.

### Design decisions

1. **One registry, static imports.** `src/specs.ts` imports each `sources/<key>.json` with a JSON import and validates it at load. There is no file read, so the package bundles cleanly (the esbuild bundle test keeps passing). Rationale: the package already imports `detroit.json` this way and `src/` may not import `node:fs` (scan test).
2. **One reader.** `readValue(raw, classMap)` is private to `src/classify.ts`. `classify` is a thin public wrapper. `classifyRecord` is the only code that reads a class value from a row.
3. **The rule runs once.** `classifyRecord` computes official classes, then `base`, then applies the raise rule once over every raise-only part, then each side's display class. The exhaustive test and the property tests share the same option lists.
4. **Record date.** A `layer-edit` or `row-field` value is a date only when it is a whole number from 946684800000 (2000-01-01 UTC) to 4102444800000 (2100-01-01 UTC), both ends included. Anything else gives `date unavailable`. The layer read runs after the answer is built, only when the lookup has an answer, through `guardedJson`, and reads `editingInfo.dataLastEditDate`. A failed layer read is caught inside the read and never reaches the lookup's outer `catch`.
5. **One grouped query rule.** Both census paths and the crosscheck read grouped replies through `feed.ts`. No grouped query sends `resultRecordCount`. Each returns `truncated` on `exceededTransferLimit` or more than 1,000 groups.
6. **Crosscheck source.** The crosscheck takes its spec from `specFor(argv[2] ?? "detroit")`.
7. **New census error kind.** `CensusErrorKind` gains `too-many-groups`.

### Notes for the owner

The owner has settled the three open questions. The settled answers are recorded here.

- **Registry: accepted.** Adding a city means its JSON file, its fixtures, and one import line plus one entry in `src/specs.ts`. The scan test fails if a file in `sources/` is missing from the registry, so a forgotten line cannot ship. `.kiro/steering/structure.md` is amended by a task, not by this design.
- **Whole-line census rejects a cut-short group list.** `queryGroupedCounts` returns `truncated` when `exceededTransferLimit` is true or more than `MAX_GROUPS` (1,000) groups come back. `census` maps `truncated` to `too-many-groups` and returns no counts. Reason: the package `census()` is what the Crew App runs every day and it has no `returnCountOnly` check, so an undercount would be stored silently (C21). Both census paths and the crosscheck now share this rule.
- **Detroit crosscheck expectation stays 0 and 0.** The owner measured the rule on Detroit's 18 November cross-tab (94 groups, 253,950 rows) and 0 rows differ from the city's class. The live run must print 0 rows more severe and 0 rows less severe. A live difference is reported with its rows and never tuned away. See the Detroit crosscheck risk under Error Handling.
- **Requirement 4.8 against 3.2.** Settled by the wording of 4.8: changing a raw value in a raise-only side never moves `base`, and moves `overall` only through the raise rule of Requirement 3. Property 6 states it that way.
- **Row reads.** `confirm.ts` reads the address field of a row to geocode it. That is address matching, not a class value, and stays as it is.

## Architecture

```mermaid
flowchart TD
  JSON["sources/detroit.json"] --> specs["specs.ts: specs, specFor, detroitSpec"]
  specs --> spec["spec.ts: assertValidSpec, parseSpec"]
  specs --> index["index.ts"]
  parts["parts.ts: declaredParts"] --> classify["classify.ts: readValue, classifyRecord, recordDateValue"]
  parts --> feed["feed.ts: queryCandidates, queryPartGroups, queryLayerEditDate"]
  lookup["lookup.ts"] --> where["where.ts"]
  lookup --> feed
  lookup --> confirm["confirm.ts"]
  lookup --> answer["answer.ts"]
  lookup --> asof["asof.ts"]
  answer --> classify
  answer --> asof
  asof --> feed
  confirm --> classify
  census["census.ts"] --> classify
  census --> feed
  crosscheck["scripts/crosscheck.ts"] --> classify
  crosscheck --> feed
  crosscheck --> specs
  feed --> net["net.ts: guardedJson"]
```

Dependency rules that already hold and stay:

- `net.ts` is the only file that calls `fetch`. `feed.ts` builds every URL from `spec.endpoint`.
- `classify.ts` imports only types. `spec.ts` imports `SEVERITY_ORDER` from it. `specs.ts` imports `spec.ts`. There is no cycle.
- `lookup.ts`, `confirm.ts` and `answer.ts` contain no `Date` (scan test). All date work lives in `asof.ts`, and the scan test also checks that `asof.ts` has no `Date.now`, no `new Date()` with empty parentheses and no read of `deps.now`.

### Lookup flow

```mermaid
sequenceDiagram
  participant L as lookup
  participant G as geocode
  participant F as feed
  participant C as confirm
  participant A as buildAnswer
  participant O as asof
  L->>G: typed address
  G-->>L: one match
  L->>F: candidates (where by addressPattern, outFields = declared fields)
  F-->>L: rows, or incomplete
  L->>C: confirm each row locally
  C-->>L: kept, unconfirmed
  L->>A: kept rows
  A-->>L: answer (row-field date already read)
  alt asOf.kind is layer-edit
    L->>O: layer read, own try/catch
    O->>F: GET endpoint?f=json
    F-->>O: dataLastEditDate or failure
    O-->>L: AsOf, never throws
  end
  L-->>L: return answer
```

Every non-answer exit stays where it is today. The layer read sits after `buildAnswer` and before the return, so a non-answer never triggers it (Requirement 7.11). It adds at most one `TIMEOUT_MS` (10 seconds) of waiting in the worst case. That wait only happens on a layer-edit source whose layer is slow, and the class is already decided.

## Components and Interfaces

### `src/parts.ts`

```ts
export interface DeclaredPart {
  path: string;                 // e.g. "utilitySide.raiseOnly[1]"
  slot: 'wholeLine' | 'utilitySide' | 'homeSide';
  role: 'official' | 'raise-only';
  part: Part;
}

// Order: wholeLine, utilitySide.official, utilitySide.raiseOnly..., homeSide.official, homeSide.raiseOnly...
export function declaredParts(spec: SourceSpec): DeclaredPart[];
```

This one order feeds `outFields`, the grouped query, the census key, the crosscheck line and the validator's duplicate check. It is the only place the order is written down. The existing `candidateFields` and `queryGroupedParts` each build their own list today. Both move onto this function.

### `src/spec.ts`

```ts
export class SpecError extends Error { readonly field: string }   // field is the path, e.g. "utilitySide.raiseOnly[1].classMap.PB"
export function assertValidSpec(spec: unknown): asserts spec is SourceSpec;
export function parseSpec(text: string): SourceSpec;
```

Validation order, so the "first failure" is the same every run:

1. `spec` is a plain object.
2. Required fields in this order: `key`, `name`, `publisherPage`, `dialect`, `endpoint`, `locality`, `addressField`, `addressPattern`, `asOf`. The first one missing is named.
3. `excludeField` or `excludeValue` present: rejected by name (Requirement 1.13).
4. Any other unknown field: rejected by name.
5. Text rules: strings 1 to 2048 characters, `dialect` is `arcgis`, `https` on `endpoint` and `publisherPage`, `addressField` is a plain identifier.
6. `addressPattern` is exactly `prefix` or `spaced`.
7. `exclude`: only `field` and `value`, `field` a plain identifier, `value` 1 to 2048 characters.
8. `asOf`: exactly one of the three shapes, no extra field.
9. `wholeLine`, `utilitySide`, `homeSide`: shape rules. A side needs `official`, `raiseOnly` (1 to 20 Parts), or both. With no `wholeLine`, both sides need `official`; the first missing path is named (`utilitySide.official` before `homeSide.official`).
10. Every class map value is one of the four classes. The path names the key.
11. Duplicate field names, compared case-sensitively, walking `addressField`, `exclude.field`, `asOf.field`, then `declaredParts` order. The error names the field and the paths of its first two uses.

The validator throws on the first failure only (Requirement 1.11). Error text carries paths and a fixed condition, never a value from the spec beyond a class map key. Messages must not contain the word "safe" in any form, because the scan test reads string literals for it. "whole number" is used where "safe integer" would be.

### `src/specs.ts`

```ts
import detroit from '../sources/detroit.json' with { type: 'json' };

export const specs: ReadonlyMap<string, SourceSpec>;
export function specFor(key: string): SourceSpec | undefined;   // undefined for any non-registered or non-string key
export const detroitSpec: SourceSpec;
```

Each imported JSON goes through `assertValidSpec`, and the registry also checks that `spec.key` equals the name it was registered under. A `Map` is used so `specFor("constructor")` and `specFor("__proto__")` return `undefined`. A broken bundled spec throws at import, so a bad file can never be served. `detroitSpec` moves from `spec.ts` to `specs.ts`. Existing tests that import it from `../src/spec.js` change to `../src/specs.js`. `index.ts` keeps exporting `detroitSpec` and adds `specs` and `specFor`.

### `src/classify.ts`

```ts
export const SEVERITY_ORDER: readonly Class[];
export function classify(raw: unknown, classMap: unknown): Class;        // = readValue
export function overallClass(classes: readonly Class[]): Class;          // most severe, kept for the answer builder
export function classifyRecord(row: unknown, spec: ClassifyShape): ClassifiedRecord;
export function recordDateValue(row: unknown, spec: Pick<SourceSpec, 'asOf'>): unknown;

function readValue(raw: unknown, classMap: unknown): Class;              // private
```

`ClassifyShape` is `Pick<SourceSpec, 'wholeLine' | 'utilitySide' | 'homeSide'>`.

`readValue` (Requirement 2):

```text
readValue(raw, classMap):
  try:
    if classMap is not a plain object            -> unknown
    if any value of classMap is not a Class      -> unknown   (every input, Requirement 2.7)
    if raw is a string                           key = trim only space, tab, CR, LF from both ends
    else if raw is a whole number                key = decimal text of raw
         (Number.isSafeInteger and not negative zero)
    else                                         -> unknown   (2.5, NaN, Infinity, -0, bigint, boolean, null, object, ...)
    if key is "" or not an own key of classMap   -> unknown
    return classMap[key]
  catch                                          -> unknown
```

Negative zero needs its own test because `Number.isSafeInteger(-0)` is true and `String(-0)` is `"0"`. The string `"2.0"` is trimmed and looked up as `"2.0"`, so it only matches a map that lists `"2.0"`. `hasOwn` keeps `constructor` and `__proto__` from resolving through the prototype. The `try` covers a class map with a throwing getter (Requirement 2.10).

`recordDateValue` returns the row's value for `spec.asOf.field` when `asOf.kind` is `row-field`, and `null` for any other kind or a missing property. It lives here so that all field reads from a row stay in one file.

### `src/asof.ts`

```ts
export const DATE_MIN = 946684800000;     // 2000-01-01 UTC
export const DATE_MAX = 4102444800000;    // 2100-01-01 UTC

export function asOfFromEpoch(value: unknown, basis: 'record date' | 'layer last edited'): AsOf;
export async function layerEditAsOf(spec: SourceSpec, deps: Deps): Promise<AsOf>;   // never throws
```

`asOfFromEpoch` returns `{ date, basis }` when `value` is a whole number in range, with `date` from `new Date(value).toISOString().slice(0, 10)` (UTC, so the UTC day is kept near midnight). Otherwise it returns `'date unavailable'`. `layerEditAsOf` wraps `queryLayerEditDate` in its own `try/catch` and maps every failure, wrong shape, missing field and out-of-range value to `'date unavailable'`. Neither function reads `deps.now` or the clock (C5).

### `src/feed.ts`

```ts
export const MAX_GROUPS = 1000;
export const CANDIDATE_LIMIT = 6;                       // unchanged

export async function queryCandidates(spec, where, deps, read): Promise<FeedOutcome>;
export async function queryPartGroups(spec, deps): Promise<PartGroupOutcome>;       // shared by census and crosscheck
export async function queryGroupedCounts(spec, deps): Promise<GroupOutcome>;        // whole-line census, now returns `truncated` too
export async function queryLayerEditDate(spec, deps): Promise<LayerDateOutcome>;
```

- `outFields` for candidates: `addressField`, then every `declaredParts` field, then the `row-field` date field when declared, each once. For Detroit this is `PROPERTYADDRESS,FEDERALCLASSIFICATION,PUBLICMATERIAL,PRIVATEMATERIAL`. The exclusion field is not requested. No field outside the spec is asked for (C27).
- `queryPartGroups` groups by every `declaredParts` field, with `outStatistics` count of `OBJECTID`, and no `resultRecordCount`. Setting one would cap the groups quietly. It returns `truncated` when `exceededTransferLimit` is true or the reply holds more than `MAX_GROUPS` groups. `queryGroupedCounts` applies the same two checks and the same constant. The census maps `truncated` from either function to `too-many-groups`, and the crosscheck maps it to `error: too-many-groups`. The crosscheck's own group cap constant moves here.
- `queryLayerEditDate` calls `guardedJson` with `${spec.endpoint}?f=json` and reads `editingInfo.dataLastEditDate`. A missing or wrong-shape body gives a `value` of `undefined`, which `asOfFromEpoch` turns into `date unavailable`.

All three go through `guardedJson`, so each keeps the timeout, the 1 MiB cap and the same-host redirect rule (C21, C22).

### `src/where.ts`

```ts
export function buildCandidateWhere(spec: SourceSpec, key: HomeKey): string | null;
export function buildExclusionClause(spec: SourceSpec): string | null;
```

```text
number = quoteLiteral(asciiUpper(houseNumber))      // null means refused
street = quoteLiteral(asciiUpper(streetPart))
if number or street is null, or exclude declared and quoteLiteral(exclude.value) is null: return null
inner(q) = q without its outer quotes
prefix:  UPPER(addressField) LIKE '<inner(number)> <inner(street)>%'
spaced:  UPPER(addressField) LIKE '<inner(number)> %<inner(street)>%'
exclude declared:  append  AND (field IS NULL OR field <> <quoted value>)
```

Quoting is character by character, so for `prefix` the result is the same string the current code builds, and the existing where tests keep passing. Every `%` is written by this function after `quoteLiteral` accepted the text, and `quoteLiteral` refuses `%` and `_` (C20). `buildExclusionClause` returns `'1=1'` when no `exclude` is declared and `null` only when quoting refuses. `sample.ts` uses it as a count filter and keeps working. The `spaced` pattern admits more candidates than `prefix`, so it can reach the six-row limit more often. That gives `could-not-confirm-unique-match`, which is the correct fail-closed answer.

### `src/answer.ts`

```ts
export function buildAnswer(spec: SourceSpec, matchedAddress: string, kept: readonly FeedRow[]): Answer;
```

```text
records = kept.map(row => classifyRecord(row, spec))            // throws -> source-unavailable
worst   = overallClass(records.map(r => r.overall))
index   = records.findIndex(r => r.overall === worst)           // first in Feed order
if index is -1: throw
pick = records[index];  row = kept[index]
asOf = spec.asOf.kind === 'row-field'  ? asOfFromEpoch(recordDateValue(row, spec), 'record date')
     : spec.asOf.kind === 'none'       ? 'date not published'
     :                                   'date unavailable'      // layer-edit: replaced by lookup after the layer read
return { state:'answer', matchedAddress, class: worst, base: pick.base, wholeLine, utilitySide, homeSide,
         recordCount: kept.length, sourceName, sourceUrl, asOf }
```

For `layer-edit`, `buildAnswer` returns the placeholder `'date unavailable'` and `lookup` replaces `asOf` with the layer read result. The placeholder is a date state, never a class, so it cannot become a wrong class. The date and the class come from the same `pick`, so they describe one record (Requirement 7.8).

### `src/lookup.ts`

The existing sequence is kept. The last lines become:

```ts
const answer = buildAnswer(spec, visitor.matchedAddress, confirmed.kept);
if (spec.asOf.kind !== 'layer-edit') return answer;
return { ...answer, asOf: await layerEditAsOf(spec, deps) };
```

`layerEditAsOf` never throws, so the outer `catch` (which gives `source-unavailable`) cannot be reached by a layer failure.

### `src/census.ts`

```ts
export type CensusErrorKind =
  | 'feed-error' | 'bad-json' | 'transport-limit' | 'bad-count' | 'no-version' | 'bad-spec'
  | 'too-many-groups';
export async function census(spec: SourceSpec, deps?: Deps): Promise<Census>;
```

```text
census(spec):
  version = packageVersion()            or CensusError('no-version') before any call
  assertValidSpec(spec)                 or CensusError('bad-spec')
  if spec.wholeLine declared:           // basis "city class"
     outcome = queryGroupedCounts(spec)        // groups by wholeLine.field only
     truncated -> CensusError('too-many-groups'), no counts
     classify(raw, wholeLine.classMap) per group
  else:                                 // basis "combined sides"
     outcome = queryPartGroups(spec)
     truncated -> CensusError('too-many-groups')
     for each group:
        n must be a whole number >= 0, else 'bad-count'
        each raw value must be string, whole number or null, else 'bad-json'
        key = JSON.stringify(declared fields in order, raw values, null as null)
        class = classifyRecord(group values as a row, spec).overall
  sums must be whole numbers, else 'bad-count'
  total = sum of group counts;  sum of counts over four classes = total
```

The `CensusError` message is the kind and nothing else (C40). The census also needs a version stamp that equals `package.json` (0.3.0).

### `scripts/crosscheck.ts`

`main(argv, io, deps)` receives `process.argv.slice(2)`, so `argv[0]` is `process.argv[2]`.

```text
key  = argv[0] ?? 'detroit'
spec = specFor(key)
if spec is undefined: print "error: unknown-source" (never the key), exit 1, no network call
outcome = queryPartGroups(spec)
truncated -> "error: too-many-groups", exit 1, no totals or lines
failed -> "error: <kind>" only, exit 1
summary = summarizeGroups(groups, spec)
print one line per group: field values (declared order, ASCII-escaped), count, overall
wholeLine declared:  print total, more, equal, less versus the whole-line class; exit 1 if less > 0
no wholeLine:        print total and one row total per overall class; exit 0
```

An empty argument (`""`) is not `undefined`, so it is looked up as an unknown key. Matching is exact and case-sensitive because `specFor` uses `Map.get`. The script imports from `../src/index.js` only, so `index.ts` exports `specFor`.

## Data Models

### Spec

```ts
export type Class = 'lead' | 'galvanized-requiring-replacement' | 'unknown' | 'non-lead';

export interface Part {
  field: string;                                   // plain identifier
  classMap: Readonly<Record<string, Class>>;
}

export interface Side {
  official?: Part;                                 // the city's own status for this side
  raiseOnly?: readonly Part[];                     // 1 to 20 Parts
}

export type AsOfSpec =
  | { kind: 'none' }
  | { kind: 'row-field'; field: string }
  | { kind: 'layer-edit' };

export type AddressPattern = 'prefix' | 'spaced';

export interface SourceSpec {
  key: string;
  name: string;
  publisherPage: string;
  dialect: 'arcgis';
  endpoint: string;
  locality: { city: string; state: string };
  addressField: string;
  addressPattern: AddressPattern;
  exclude?: { field: string; value: string };
  asOf: AsOfSpec;
  wholeLine?: Part;                                // always official
  utilitySide?: Side;
  homeSide?: Side;
}
```

`excludeField` and `excludeValue` are gone. Detroit becomes:

```json
{
  "addressPattern": "prefix",
  "exclude": { "field": "SERVICETYPE", "value": "Fire Line" },
  "asOf": { "kind": "none" },
  "wholeLine": { "field": "FEDERALCLASSIFICATION", "classMap": { "...": "unchanged" } },
  "utilitySide": { "raiseOnly": [ { "field": "PUBLICMATERIAL", "classMap": { "...": "unchanged" } } ] },
  "homeSide": { "raiseOnly": [ { "field": "PRIVATEMATERIAL", "classMap": { "...": "unchanged" } } ] }
}
```

The other fields (`key`, `name`, `publisherPage`, `dialect`, `endpoint`, `locality`, `addressField`) keep their current values. Every class map entry is copied unchanged. Fixtures are not touched.

### Classified record

```ts
export interface PartResult {
  field: string;
  role: 'official' | 'raise-only';
  raw: unknown;                                    // the row value as received, null when the row has no own property
  class: Class;
}

export interface SideRecord {
  class: Class;                                    // display class, see the rule below
  parts: readonly PartResult[];                    // spec order, official first
}
export type SideResult = SideRecord | 'not-published';

export interface ClassifiedRecord {
  overall: Class;
  base: Class;
  wholeLine: PartResult | 'not-published';
  utilitySide: SideResult;
  homeSide: SideResult;
}
```

`RecordResult` is renamed `ClassifiedRecord` (it was only used in `classify.ts` and its tests). The old `SideResult` (a `PartResult` or the text) is replaced by the shape above. `'not-published'` means the spec declares no such part, which is different from a part whose value reads `unknown`.

### The rule

```text
classifyRecord(row, spec):
  if row is not a plain object: throw TypeError("classifyRecord needs a row object")   // fixed text, C40

  read(part, role) = { field, role, raw: ownValueOrNull(row, part.field), class: readValue(raw, part.classMap) }

  whole    = spec.wholeLine ? read(spec.wholeLine, 'official') : none
  util     = spec.utilitySide ? { official: read(official)?, raise: read(each raiseOnly)... } : none
  home     = same

  officials = [whole, util.official, home.official] without the missing ones
  raise     = util.raise ++ home.raise                  // every raise-only part of both sides

  if whole is none and (util.official or home.official is missing): throw   // never count a missing side as non-lead
  if officials is empty: throw

  base = most severe class in officials                 // lead > galvanized > unknown > non-lead

  applyRaise(b, raiseClasses):
    if any raiseClasses is lead                          -> lead
    if b is unknown and any is galvanized                -> galvanized-requiring-replacement
    otherwise                                            -> b

  overall = applyRaise(base, classes of raise)

  displayClass(side):
    if side.official exists  -> applyRaise(side.official.class, classes of this side's raise parts)
    else                     -> most severe class among this side's raise parts   // display only
```

Why the raise rule works as written: `lead` is the most severe class, so a lead raise can only increase the answer. Galvanized outranks unknown, so turning an unknown base into galvanized increases it. When the base is `non-lead`, `galvanized-requiring-replacement` or `lead`, a galvanized raise changes nothing, so the result is never milder than any official class (Requirement 3.6). The display class of a side with only raise-only parts is never read by `base` or `overall`. The code computes `base` and `overall` from `officials` and `raise` only.

The two sides' official classes feed the same `base`. A no-whole-line spec therefore reads non-lead only when both side officials are non-lead (Requirement 3.7), because any other official class is more severe than non-lead. A side missing from a whole-line spec is not counted at all (Requirement 3.8).

### Answer additions

```ts
export type AsOf =
  | { date: string; basis: 'record date' | 'layer last edited' }     // date is YYYY-MM-DD in UTC
  | 'date not published'
  | 'date unavailable';

export interface Answer {
  state: 'answer';
  matchedAddress: string;
  class: Class;                                    // overall
  base: Class;                                     // new
  wholeLine: PartResult | 'not-published';         // changed shape
  utilitySide: SideResult;                         // changed shape
  homeSide: SideResult;                            // changed shape
  recordCount: number;
  sourceName: string;
  sourceUrl: string;
  asOf: AsOf;                                      // was the fixed text 'date not published'
}
```

All six values (`class`, `base`, `wholeLine`, `utilitySide`, `homeSide`, `asOf`) come from the one chosen row. The answer carries no neighbour data (C27). `NonAnswer` is unchanged and has no class field (C3).

### Census

```ts
export type CensusBasis = 'city class' | 'combined sides';

export interface Census {
  source: string;
  takenAt: string;
  version: string;                                 // "0.3.0"
  basis: CensusBasis;                              // new
  total: number;
  counts: Record<Class, number>;
  rawCounts: Record<string, number>;               // whole-line: raw text. side-only: JSON array text.
}
```

`rawCounts` keys for a side-only census look like `["PB",null,"Copper"]`: the raw values in `declaredParts` order. A null value is written as JSON `null`.

### Crew App note

The Crew App keeps an allowlist of six census error kinds. When it re-vendors this package (the packed copy at the new version), it must add `too-many-groups` to that allowlist, or the new kind will be treated as unknown there. It must also accept the new `basis` field on a census, and the changed `Answer` and `PartResult` shapes. The root `aavi-sources-0.2.0.tgz` is the old packed copy and is replaced by the 0.3.0 pack.

### Public exports (`src/index.ts`)

Values: `classify`, `classifyRecord`, `overallClass`, `SEVERITY_ORDER`, `census`, `CensusError`, `lookup`, `quoteLiteral`, `detroitSpec`, `specs`, `specFor`, `parseSpec`, `SpecError`.
Types: `Class`, `SourceSpec`, `Part`, `Side`, `AsOfSpec`, `AddressPattern`, `AsOf`, `Answer`, `NonAnswer`, `LookupResult`, `Census`, `CensusBasis`, `CensusErrorKind`, `PartResult`, `SideRecord`, `SideResult`, `ClassifiedRecord`.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Reflection: the prework found these redundancies, which are merged. The "never milder than official" check is one property with the base check (Property 1). The three raise-only behaviors (lead, galvanized, everything else) are three properties because each has its own generator. Census whole-line counts and totals are one property. Requirements 12.13 to 12.17 describe the suite itself and are covered by the Testing Strategy, not by properties. Requirements 11, 13 and 14 are data, smoke and live checks.

The tests for Properties 1 to 6 build their inputs from one shared set of option lists in `test/helpers/generators.ts` (the five whole-line options, the official options and the raise-only options). The exhaustive test uses the same lists.

### Property 1: Base is the most severe official class and the answer is never milder

For any valid spec and any row, `base` equals the most severe class among the official parts the record reads, and `overall` is at least as severe as every official part's class, with unknown ranked above non-lead.

**Validates: Requirements 3.1, 3.6, 12.1**

### Property 2: A raise-only lead makes the answer lead

For any valid spec and any row where at least one raise-only part reads `lead`, `overall` is `lead`, whatever `base` is.

**Validates: Requirements 3.2, 12.2**

### Property 3: A raise-only galvanized value raises only an unknown base

For any valid spec and any row where no raise-only part reads `lead` and at least one reads `galvanized-requiring-replacement`, `overall` is `galvanized-requiring-replacement` when `base` is `unknown`, and equals `base` when `base` is `non-lead`, `galvanized-requiring-replacement` or `lead`.

**Validates: Requirements 3.3, 3.4, 12.3**

### Property 4: Other raise-only values change nothing

For any valid spec and any row, replacing the raw value of a raise-only part with a value that does not read `lead` or `galvanized-requiring-replacement` (non-lead values, `unknown` values, blanks, unlisted text, malformed text, null, and numbers that are not keys) leaves `overall` equal to the value computed from the other parts.

**Validates: Requirements 3.5, 12.4**

### Property 5: Without a whole-line class, non-lead needs both side officials non-lead

For any valid spec with no `wholeLine` and any row, `overall` is `non-lead` only when both side official parts read `non-lead`, and no raise-only value can make it `non-lead`.

**Validates: Requirements 3.7, 12.5**

### Property 6: Side display classes never feed the base, and an undeclared side is not counted

For any valid spec and any row, changing the raw value of any part of a side that has only raise-only parts leaves `base` unchanged, and `overall` equals the rule applied to `base` and the raise-only classes. For any whole-line spec with a side left out, that side is `not-published` and its absence never makes `overall` `non-lead`.

**Validates: Requirements 3.8, 4.7, 4.8**

### Property 7: A value reads a class only as a whole value

For any class map and any raw value, `readValue` trims only space, tab, carriage return and line feed, matches the result against the map's own keys as an exact, case-sensitive whole value, and returns `unknown` for an empty result. For any whole number in the safe range, it matches the key that is its decimal text. For `2.5`, `NaN`, `Infinity`, `-Infinity`, `-0`, booleans, null, undefined, bigint, symbols, functions, objects, arrays and the string `"2.0"` (against a map with only `"2"`), it returns `unknown`. Names such as `constructor` and `__proto__` resolve only when they are own keys.

**Validates: Requirements 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.9, 12.7**

### Property 8: Non-lead only from a listed value

For any class map and any string, including the live malformed values (`Err:508`, `#REF!`, `un?known`, a value ending in a newline) and every listed non-lead value with `LEAD` added before, after or inside it, `readValue` returns `non-lead` only when the trimmed string is a key of the map whose class is `non-lead`.

**Validates: Requirements 2.1, 2.6, 12.7**

### Property 9: Reading fails closed

For any input and any class map, `readValue` returns one of the four classes and never throws. When the class map is not a plain object, or any of its values is not one of the four classes, `readValue` returns `unknown` for every input, including inputs whose own key maps to a valid class. `readValue` never changes its inputs.

**Validates: Requirements 2.7, 2.8, 2.10**

### Property 10: The classified record has one shape and keeps the city's words

For any valid spec and any row, `classifyRecord` returns exactly the fields `overall`, `base`, `wholeLine`, `utilitySide` and `homeSide`. Each declared part is `{ field, role, raw, class }` where `raw` is the row's own value untouched (`null` when the row has no own property of that name). A side lists its parts in spec order with the official part first. Two calls on deeply equal inputs return deeply equal results and leave the row and the spec unmodified. A row that is not a plain object throws an error whose text is the same for every input.

**Validates: Requirements 3.9, 3.10, 4.1, 4.2, 4.3, 4.4, 4.5, 4.9, 4.10, 4.11**

### Property 11: Address patterns have the stated shape

For any accepted house number and street part, `prefix` builds `UPPER(<addressField>) LIKE '<number> <street part>%'` and `spaced` builds `UPPER(<addressField>) LIKE '<number> %<street part>%'`. The only `%` characters are the ones the builder writes. The exclusion clause is present exactly when the spec declares `exclude`, and its value is quoted.

**Validates: Requirements 5.1, 5.2, 5.3, 5.5, 5.6**

### Property 12: Refused text builds no query

For any house number, street part or exclusion value that `quoteLiteral` refuses, both patterns return no filter, and the feed sends no request.

**Validates: Requirements 5.4, 12.8**

### Property 13: Candidate fields are exactly the declared fields

For any valid spec, the `outFields` of the candidate query holds the address field, every declared part field and the `row-field` date field when declared, each exactly once, and no other field.

**Validates: Requirements 5.8, 5.9**

### Property 14: The answer is one chosen row

For any non-empty list of kept rows, `class` equals the most severe `overall` across the rows, the chosen row is the first row in Feed order with that `overall`, `recordCount` equals the number of kept rows, and `base`, `wholeLine`, `utilitySide`, `homeSide` and the `row-field` date all come from that chosen row. A row that cannot be classified makes the builder throw.

**Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.5, 7.8**

### Property 15: Dates are UTC days or unavailable

For any value, `asOfFromEpoch` returns `{ date, basis }` with `date` equal to the UTC calendar day only when the value is a whole number from 946684800000 to 4102444800000 inclusive. For every other value (missing, null, text, fractional, out of range, `NaN`), it returns `date unavailable`. The date never depends on the local time zone or the clock.

**Validates: Requirements 7.1, 7.2, 7.5, 7.10**

### Property 16: Spec round trip

For any valid spec, parsing it from JSON text, serializing it and parsing again gives a spec deeply equal to the first parse.

**Validates: Requirements 12.12**

### Property 17: An accepted spec is internally consistent

For any spec the validator accepts, every field name across `addressField`, `exclude`, `asOf`, `wholeLine` and every side part is distinct, and every class map value is one of the four classes. For any valid spec in which one field name is repeated anywhere, the validator rejects it with an error that names the field and the paths of the first two uses.

**Validates: Requirements 1.8, 1.9, 1.11**

### Property 18: Whole-line census counts add up

For any list of whole-line groups that is complete (no `exceededTransferLimit`, at most 1,000 groups), `counts` per class equals the sum of the group counts whose raw value reads that class, the four counts add up to `total`, the values of `rawCounts` add up to `total`, null and empty text count under the empty-string key, `basis` is `city class`, and `version` equals the package version.

**Validates: Requirements 8.1, 8.2, 8.3, 8.4, 8.5, 8.8**

### Property 19: Side-only census follows the lookup rule

For any list of groups from a spec with no `wholeLine`, each group's count is added to the `overall` that `classifyRecord` gives its raw values, `total` equals the sum of the group counts, the four counts add up to `total`, `basis` is `combined sides`, and each `rawCounts` key is the JSON array of the raw values in declared order with null as `null`.

**Validates: Requirements 9.2, 9.3, 9.4, 9.8**

### Property 20: A bad grouped reply gives a named error and no counts

For any grouped reply, on the whole-line path or the side-only path, with `exceededTransferLimit` true or more than 1,000 groups, the census throws `too-many-groups`. For any group count that is not a whole number of zero or more, or any sum that is not a whole number, it throws `bad-count`. For any raw value that is not a string, a whole number or null, it throws `bad-json`. In every case it returns no counts, and the error message equals the kind.

**Validates: Requirements 9.5, 9.6, 9.7, 9.9**

### Property 21: Crosscheck totals add up and the rule is never milder

For any groups and any spec with a `wholeLine`, the more-severe, equal and less-severe row totals add up to the total, and the less-severe total is 0. For any groups and any spec without `wholeLine`, the per-class row totals add up to the total. Every printed raw value contains only printable ASCII.

**Validates: Requirements 10.3, 10.4, 10.5, 10.9**

### Property 22: A failure is a non-answer with no class

For any injected failure on the lookup path (timeout, server error, malformed JSON, empty body, oversize body, an exception inside the classifier, an unclassifiable kept row), the lookup returns a non-answer whose only property is `state`. A failed layer read is the exception: it keeps the answer and sets `asOf` to `date unavailable`.

**Validates: Requirements 6.4, 6.5, 7.6, 13.5**

## Invariant Table

Each row names the file and function that upholds the invariant, and the test that proves it. Test files marked (new) are added by this spec. The others exist today and are updated to the new shapes at the run count they have now or higher.

| Invariant | Upheld by | Proved by |
|---|---|---|
| C1. Non-lead only from a listed whole value | `src/classify.ts`: `readValue` (private), called by `classify` and `classifyRecord` | `test/reader.property.test.ts` (new, Properties 7 to 9); `test/classify.property.test.ts` |
| C2. Never milder than the city's class, raised by lead | `src/classify.ts`: `classifyRecord`, its `applyRaise` step | `test/overall.property.test.ts` (Properties 1 to 6); `test/overall.exhaustive.test.ts` (new, 5 to the power 5 combinations); live `npm run crosscheck` |
| C3. Every failure is a non-answer with no class | `src/lookup.ts`: `nonAnswer` and the outer `catch`; `src/asof.ts`: `layerEditAsOf` own `catch`; `src/census.ts`: `CensusError` | `test/lookup.failures.property.test.ts` (Property 22); `test/asof.test.ts` (new); `test/census.property.test.ts` |
| C5. Matched address, source and the source's own date | `src/answer.ts`: `buildAnswer`; `src/asof.ts`: `asOfFromEpoch`, `layerEditAsOf`; `src/feed.ts`: `queryLayerEditDate` | `test/asof.property.test.ts` (new, Property 15); `test/asof.test.ts` with a sentinel `deps.now` that must never appear; `test/scan.test.ts` (no `Date` in `lookup.ts`, `confirm.ts`, `answer.ts`; and `asof.ts`, the one file allowed a `Date`, has no `Date.now`, no `new Date()` with empty parentheses and no read of `deps.now`) |
| C7. One home, or no answer | `src/confirm.ts`: `confirmCandidates`, `unconfirmedIsMoreSevere`; `src/feed.ts`: `readFeedReply` (six rows is incomplete); `src/answer.ts`: first row with the worst `overall` | `test/lookup.localmatch.property.test.ts`; `test/lookup.unconfirmed.property.test.ts`; `test/answer.property.test.ts` (new, Property 14) |
| C8. One normalizer, one classifier | `src/classify.ts` is the only reader of row values; `src/census.ts` and `scripts/crosscheck.ts` call `classifyRecord`; `src/version.ts` stamps the version | `test/scan.test.ts` (one definition, only `classify.ts` and `census.ts` call `classify(`, no script calls it); `test/package.test.ts`; `test/census.property.test.ts` (version equals 0.3.0) |
| C20. Visitor text reaches a query only as a quoted value | `src/quote.ts`: `quoteLiteral`; `src/where.ts`: `buildCandidateWhere`; `src/spec.ts`: identifier checks | `test/quote.property.test.ts`; `test/where.property.test.ts` (Properties 11, 12); `test/spec.test.ts` |
| C21. Every query and response is bounded | `src/net.ts`: `guardedJson`; `src/feed.ts`: `CANDIDATE_LIMIT`, `MAX_GROUPS`, `queryGroupedCounts`, `queryPartGroups`, `queryLayerEditDate`; `src/census.ts`: maps `truncated` to `too-many-groups` on both paths | `test/net.property.test.ts`; `test/feed.test.ts`; `test/census.property.test.ts` (whole-line path, two `too-many-groups` triggers); `test/census.sides.test.ts` (new, side-only path, two `too-many-groups` triggers); `test/asof.test.ts` (layer read timeout and size cap) |
| C40. Addresses and raw values are not logged | `src/classify.ts`: fixed error text; `src/census.ts`: `CensusError` message is the kind; `scripts/crosscheck.ts`: prints kinds only, never the source key, ASCII-escapes values; `src/spec.ts`: error text is a path and a fixed condition | `test/privacy.test.ts`; `test/crosscheck.test.ts`; `test/census.property.test.ts` (Property 20) |

## Error Handling

| Where | Failure | Result |
|---|---|---|
| `assertValidSpec` | Any rule in Requirement 1 | `SpecError` naming one path. Registry load throws, so a bad bundled spec stops the import. `lookup` returns `source-unavailable`, `census` throws `bad-spec`. |
| `specFor` | Unknown, non-string or inherited key | `undefined`. |
| `readValue` | Any odd input, bad class map, thrown getter | `unknown`. |
| `classifyRecord` | Row not a plain object | `TypeError` with fixed text. |
| `classifyRecord` | Spec with no `wholeLine` and a missing side official, or no official part at all | Throws. Lookup gives `source-unavailable`. No class is invented. |
| `buildCandidateWhere` | `quoteLiteral` refuses a value | `null`. `lookup` returns `no-exact-match`. No request is sent. |
| `queryCandidates` | Timeout, size cap, redirect to another host, HTTP error, bad JSON, error object | `source-unavailable`. |
| `queryCandidates` | Six rows, or `exceededTransferLimit` | `could-not-confirm-unique-match`. |
| `buildAnswer` | A kept row cannot be classified, or no row carries the worst class | Throws. `lookup` returns `source-unavailable`. |
| `layerEditAsOf` | Layer read fails, body has the wrong shape, field missing, date out of range | `asOf` is `date unavailable`. The answer and its class stay. Nothing reaches the outer `catch`. |
| `asOfFromEpoch` | Row-field value missing, null, fractional, out of range | `asOf` is `date unavailable`. |
| `census` | Missing version | `CensusError('no-version')` before any call. |
| `census` (both paths) | `exceededTransferLimit` or more than 1,000 groups, from `queryGroupedCounts` or `queryPartGroups` | `CensusError('too-many-groups')`, no counts. |
| `census` | Bad count, bad raw type, feed error, transport limit | `bad-count`, `bad-json`, `feed-error`, `transport-limit`. No partial counts. |
| `crosscheck` | Unknown key | `error: unknown-source`, exit 1, no network call. |
| `crosscheck` | Failure kinds | `error: <kind>` only, exit 1, no totals. |

Spec error text avoids the word "safe" and its forms, because `scan.test.ts` rejects them in string literals.

### Detroit crosscheck risk

Detroit's `PUBLICMATERIAL` and `PRIVATEMATERIAL` become raise-only. The whole-line class stays official. The owner measured the rule on Detroit's 18 November cross-tab (94 groups, 253,950 rows) and 0 rows differ from the city's class, so the expected live result is 0 more severe and 0 less severe. Two other outcomes are possible in the live run, and each is reported, never tuned away:

- **Less severe above 0.** By construction this cannot happen, because `overall` is never milder than `base`, and `base` is the whole-line class for Detroit. A non-zero count means a code bug. Fix the code and report it.
- **More severe above 0.** This means the city's whole-line class is milder than what a side material says (for example a side reads `PB` while the whole-line class says non-lead). That is the case the rule exists to catch. Do not change the rule or the Detroit maps to make the count 0. Report the count and the raw field values of each such row, state that the live result differs from the 0 that Requirements 11.6 and 14.3 expect (and from the owner's 18 November measurement), and do not report the crosscheck as passed.

If the crosscheck cannot finish (timeout, size cap, row limit, unreachable), report the named failure and do not print a zero.

## Testing Strategy

Property-based testing applies. The classifier, the reader, the where builder, the date conversion, the answer builder and the census arithmetic are pure functions with large input spaces. Network behavior is tested with the scripted fake `fetch` in `test/helpers/fakeFetch.ts`. Live behavior is checked by the builder's final commands, not by the suite.

### Tools and configuration

- vitest 5 and fast-check 4 (already in `devDependencies`).
- Every property test uses `numRuns: RUNS_HEAVY` (1000) from `test/helpers/propertyConfig.ts`. The existing property tests keep the run count they have now or higher. `scan.test.ts` already fails any other `numRuns` value.
- Each property test carries a comment: `Feature: source-shapes, Property <n>: <text>`. Each property is one `fc.assert`.
- fast-check prints the seed and path of a failure. A counterexample fails the test and gives a non-zero exit.
- A test file opens with a comment of at most three lines that says what the file does not cover.

### New and changed tests

| Test file | Content |
|---|---|
| `test/reader.property.test.ts` (new) | Properties 7, 8, 9, with the fixed examples `2.5`, `NaN`, `Infinity`, `-0`, `true`, `"2.0"` |
| `test/overall.property.test.ts` | Properties 1 to 6, rewritten for the new shapes |
| `test/overall.exhaustive.test.ts` (new) | 5 whole-line options, and for each side 5 official options and 5 raise-only options, built from the same lists as the properties. The test asserts the combinations run equals the product of the list lengths. An independent oracle written from the requirement text gives the expected class. A combination that is not a valid spec (no `wholeLine` and a missing side official) must be refused by the validator and by `classifyRecord`. A side with neither official nor raise-only is undeclared. |
| `test/classify.property.test.ts`, `test/classify.test.ts` | Updated to `readValue` behavior and `ClassifiedRecord`; Property 10 |
| `test/where.property.test.ts`, `test/where.test.ts` | Properties 11, 12 for both patterns, with and without `exclude` |
| `test/feed.test.ts`, `test/feed.property.test.ts` | Property 13, the exact Detroit `outFields` string (Requirement 12.14), six rows, grouped query URL has no `resultRecordCount` |
| `test/answer.property.test.ts` (new) | Property 14 |
| `test/asof.property.test.ts` (new) | Property 15 around both bounds and UTC midnight |
| `test/asof.test.ts` (new) | For each As_Of_Kind with the fake transport: success, a failed layer read, a timeout, an oversize body, a malformed date, a missing field; one layer read per answer, none on a non-answer; `deps.now` never used (Requirements 12.9, 7.3, 7.9, 7.11) |
| `test/spec.test.ts` | One example per rejection rule in Requirement 1, each broken in that rule only, asserting the offending path in the error (Requirement 12.11) |
| `test/spec.property.test.ts` | Properties 16, 17 |
| `test/specs.test.ts` (new) | Registry holds `detroit`; `specFor` returns `undefined` for `constructor`, `__proto__`, empty and non-string keys; the files in `sources/` match the registry keys; each key matches its filename |
| `test/census.property.test.ts` | Property 18, `basis`, version `0.3.0`; whole-line path: both `too-many-groups` triggers return no counts (Requirement 12.10) |
| `test/census.sides.test.ts` (new) | Property 19, Property 20, the exact grouped query sent, `basis`, the exact set of `rawCounts` keys, two `too-many-groups` triggers on the side-only path (Requirement 12.10) |
| `test/crosscheck.property.test.ts`, `test/crosscheck.test.ts` | Property 21; unknown key makes zero requests; failure kinds only |
| `test/lookup.failures.property.test.ts` and the other lookup tests | Property 22, updated to the new `Answer` |
| `test/scan.test.ts` | Updated for the new files; still forbids `Date` in `lookup.ts`, `confirm.ts`, `answer.ts`, still allows `classify(` only in `classify.ts` and `census.ts`; the `sources` folder listing is compared with the registry and fails when a file in `sources/` is missing from it. It also checks `src/asof.ts`, the one file allowed a `Date`, for no `Date.now`, no `new Date()` with empty parentheses, and no read of `deps.now`, so it can never read the clock (C5) |
| `test/helpers/generators.ts` | `sourceSpec` rebuilt for the new schema: `addressPattern`, optional `exclude`, `asOf`, optional `wholeLine`, sides with `official` and `raiseOnly`, distinct field names |

### Specs with no whole-line class

Detroit has a whole-line class, so the side-only path needs another spec. The tests derive one in the test folder: Detroit's endpoint and fields with the sides declared as `official` and no `wholeLine`. Reply bodies for the fake transport are generated at run time by fast-check, as the existing census property tests do. Nothing typed by hand enters a fixture. The derived spec can also be pointed at the live Detroit layer for one manual crosscheck run, which exercises the grouped query against a real server.

### Fixtures and data rules

- Recorded fixtures in `test/fixtures` and `manifest.json` are not edited, renamed or re-recorded. `record-fixtures.ts` is not run. The new tests need no new fixture.
- Fixtures hold public buildings and counts only. The lookup check uses the public test address `2 Woodward Ave, Detroit, MI 48226`. No family home address is written to any file.
- The Detroit spec test compares the new class maps against the maps captured from the 0.2.0 file, entry by entry (Requirements 11.1, 11.2).
- The existing `bundle.test.ts` keeps checking that the single-file bundle exports `detroitSpec` and stamps the `package.json` version, which now covers `specs.ts` and the JSON import.

### Final verification

The builder runs, from the repository root, `npm run build`, `npm test` (0 failed, 0 skipped), `npm run crosscheck`, `npm run lookup -- "2 Woodward Ave, Detroit, MI 48226"`, `npm run census` (`basis` is `city class`, `version` is `0.3.0`) and `npm pack -w @aavi/sources`. The report lists each command, exit code and output, each property test file with its run count, and the credits used. No git command is run.
