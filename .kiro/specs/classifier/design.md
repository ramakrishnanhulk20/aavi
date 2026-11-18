# Design Document

## Overview

Today `@aavi/sources` gives a record its class from the whole-line field only. Detroit also publishes the material of each side of the line. This change makes the Package read all three parts and take the most severe class (C2), in one function used by every code path that classifies a row.

The change has seven pieces.

1. **Types.** A Source_Spec describes three Parts, `wholeLine`, `utilitySide` and `homeSide`, each `{ field, classMap }`. The two sides are optional.
2. **Classifier.** `classify(rawValue, classMap)` turns one raw value into a Class. `classifyRecord(row, spec)` turns one Feed_Row into a Record_Result. `overallClass` and `SEVERITY_ORDER` stay in `src/classify.ts`.
3. **Callers.** The answer builder and the confirm step call `classifyRecord`. The census keeps calling `classify` on the whole-line value only, so its output does not change.
4. **Feed queries.** `outFields` is built from the spec. A new `queryGroupedParts` sends one statistics query grouped by every declared Part field.
5. **Crosscheck.** `npm run crosscheck` compares our overall class with the city's whole-line class for every group of the live Feed.
6. **Detroit spec.** The JSON file gains the two side maps and moves to the new shape.
7. **Version.** The Package moves to `0.2.0`.

### Research summary

No outside research was needed. Every decision rests on code already in the repository:

- `src/classify.ts` already trims four ASCII characters only, uses `Object.hasOwn`, and rejects map values that are not a Class. The new `classify` keeps these rules and changes its second argument from a spec to a bare map.
- `src/feed.ts` already routes every call through `guardedJson`, which holds the timeout, size cap, redirect refusal and certificate checks (C21, C23). The new query reuses it.
- `src/lookup.ts` already has one `try/catch` that returns `source-unavailable`. A `TypeError` from `classifyRecord` ends there, so no new catch site is added.
- `src/version.ts` already reads the version through a JSON import, so `src/` imports neither `node:fs` nor `node:path` and the Package stays bundle-safe.
- `test/helpers/propertyConfig.ts` exports `RUNS = 100` and `RUNS_HEAVY = 1000`. New property tests use `RUNS_HEAVY` only.
- Detroit publishes the side values as short material codes. The map in Requirement 2 lists only the codes that name a material outright. Everything else is unknown by omission (C1).

### Design decisions and reasons

| Decision | Reason |
|---|---|
| `classify` takes a bare map, not a spec | Each Part has its own map. A spec argument would hide which map was used. |
| `classifyRecord` is the only reader of row values | One reader means two parts of the product cannot disagree about one home (C8). A scan test enforces it. |
| A missing field reads as `null` through `Object.hasOwn` | A row with a missing material field must read unknown, and an inherited property must never be read. |
| A non-object row throws `TypeError` | A null row has no class. The existing catch in `lookup` turns the throw into `source-unavailable` (C3). |
| No default class anywhere | There is no `?? 'non-lead'` and no fallback. A failure carries no class. |
| Crosscheck prints raw values as JSON text | `null`, `""` and padded text stay distinct, and control characters are escaped, so a hostile value cannot move the terminal cursor. |
| New grouped query is a separate function | `queryGroupedCounts` stays as it is for the census, so the census output and the recorded fixture are unchanged. |
| `classify` treats an array as "not a map" | An array has own keys such as `"0"`. Accepting it could turn an index into a class. |

## Architecture

```mermaid
flowchart TD
    A[lookup] --> B[queryCandidates<br/>outFields from spec]
    B --> C[confirmCandidates<br/>kept rows + unconfirmed rows]
    C --> D{unconfirmedIsMoreSevere<br/>classifyRecord overall}
    D -- yes --> N1[could-not-confirm-unique-match]
    D -- no --> E[buildAnswer<br/>classifyRecord per kept row]
    E --> F[Answer]
    A -. TypeError .-> N2[source-unavailable]

    G[crosscheck script] --> H[queryGroupedParts]
    H --> I[classifyRecord per group]
    I --> J[table and totals]

    K[census] --> L[queryGroupedCounts<br/>whole line only]
    L --> M[classify with wholeLine.classMap]
```

`classifyRecord` is the only function that reads a Part value from a row. `classify` is called from two places: inside `classifyRecord`, and in `census.ts` for the whole-line raw value of each group.

### Files that change

| File | Change |
|---|---|
| `src/types.ts` | New `Part`, `PartResult`, `SideResult`, `RecordResult`. `SourceSpec` and `Answer` move to the new shape. |
| `src/classify.ts` | `classify(rawValue, classMap)`, new `classifyRecord`, kept `overallClass` and `SEVERITY_ORDER`. |
| `src/spec.ts` | `assertValidSpec` checks Parts. The six removed field names fall into "is not a known field". |
| `sources/detroit.json` | Three Parts. Existing values unchanged. |
| `src/answer.ts` | `buildAnswer` uses `classifyRecord`. |
| `src/confirm.ts` | The unconfirmed list holds rows. Ranking uses `classifyRecord(row, spec).overall`. |
| `src/feed.ts` | `outFields` from the spec. New `queryGroupedParts`. `queryGroupedCounts` reads `spec.wholeLine.field`. |
| `src/census.ts` | Calls `classify(raw, spec.wholeLine.classMap)`. Nothing else changes. |
| `src/index.ts` | Exports `classifyRecord` and the new types. |
| `scripts/crosscheck.ts` | New. |
| `package.json` (Package and root) | `crosscheck` script. Package version `0.2.0`. |
| `package-lock.json` | The `packages/sources` entry moves to `0.2.0`. |

No change to `src/net.ts`, `src/where.ts`, `src/quote.ts`, `src/address.ts`, `src/geocode.ts`, `src/sample.ts` and `src/version.ts`. `scripts/record-fixtures.ts` keeps calling `queryGroupedCounts`. Fixtures are not re-recorded.

## Components and Interfaces

### `src/types.ts`

```ts
export type Class = 'lead' | 'galvanized-requiring-replacement' | 'unknown' | 'non-lead';

export interface Part {
  field: string;
  classMap: Readonly<Record<string, Class>>;
}

export interface SourceSpec {
  key: string;
  name: string;
  publisherPage: string;
  dialect: 'arcgis';
  endpoint: string;
  locality: { city: string; state: string };
  addressField: string;
  excludeField: string;
  excludeValue: string;
  wholeLine: Part;
  utilitySide?: Part;
  homeSide?: Part;
}

export interface PartResult {
  raw: unknown;
  class: Class;
}

export type SideResult = PartResult | 'not-published';

export interface RecordResult {
  overall: Class;
  wholeLine: PartResult;
  utilitySide: SideResult;
  homeSide: SideResult;
}

export interface Answer {
  state: 'answer';
  matchedAddress: string;
  class: Class;
  wholeLine: PartResult;
  utilitySide: SideResult;
  homeSide: SideResult;
  recordCount: number;
  sourceName: string;
  sourceUrl: string;
  asOf: 'date not published';
}
```

`wholeLineField`, `utilitySideField`, `homeSideField`, the top-level `classMap`, `wholeLineRaw`, `utilitySideRaw` and `homeSideRaw` are removed. `NonAnswer` stays with the single property `state`. `Census` is unchanged.

`Answer.class` equals `Answer.wholeLine.class` only when no side is more severe. A reader of the Answer who wants the overall class reads `class`.

### `src/classify.ts`

```ts
export const SEVERITY_ORDER: readonly Class[];

export function classify(rawValue: unknown, classMap: unknown): Class;
export function classifyRecord(row: unknown, spec: Pick<SourceSpec, 'wholeLine' | 'utilitySide' | 'homeSide'>): RecordResult;
export function overallClass(classes: readonly Class[]): Class;
```

**`classify`** has exactly two parameters.

1. If `classMap` is not a non-null, non-array object, return `unknown`.
2. If `rawValue` is not a string, return `unknown`.
3. Trim only U+0020, U+0009, U+000D and U+000A from both ends (existing `trimAscii`).
4. If the trimmed text is empty, return `unknown`.
5. If the trimmed text is not an own key of the map (`Object.hasOwn`), return `unknown`.
6. Return the mapped value if it is one of the four Classes, else `unknown`.

It never throws, and it never searches inside the text. The second parameter is typed `unknown` so that tests can pass `null` and strings without a cast. Callers in `src/` pass a `Part.classMap`.

**`classifyRecord`** works as follows.

1. If `row` is not a non-null, non-array object, throw `TypeError`. The message is fixed text. It holds no value from the row (C40).
2. Read the whole-line value with the helper `readField(row, part.field)`.
3. `wholeLine = { raw, class: classify(raw, spec.wholeLine.classMap) }`.
4. For each of `utilitySide` and `homeSide`: if the spec does not declare the Part, the result is the string `'not-published'`. Otherwise build a Part_Result the same way as the whole line.
5. `overall = overallClass([wholeLine.class, ...declaredSideClasses])`.
6. Return the Record_Result.

`readField(row, field)` is private to `classify.ts`. It returns `Object.hasOwn(row, field) ? row[field] : null`. It is the only place a row value is read. A row with an own `__proto__` or `constructor` property does not matter, because only the declared field names are read, and field names cannot start with an underscore (validator rule `^[A-Za-z]`). A field named `constructor` is allowed by the validator, and `Object.hasOwn` keeps it from reading the prototype.

**`overallClass`** is unchanged. It throws on an empty list. `classifyRecord` always passes at least the whole-line class, so it never throws.

The ranking is `SEVERITY_ORDER.indexOf(class)`: a lower index is more severe. `unknown` sits at index 2 and `non-lead` at index 3, so unknown always ranks above non-lead (C2).

### `src/spec.ts`

`assertValidSpec` changes as follows.

- `TEXT_FIELDS` loses `wholeLineField`, `utilitySideField` and `homeSideField`. `IDENTIFIER_FIELDS` loses the same three. `addressField` and `excludeField` stay.
- Required top-level fields: the text fields, `locality`, `wholeLine`. Allowed optional fields: `utilitySide`, `homeSide`. Any other key throws "is not a known field". That covers the four removed names with no extra code (Requirement 1.8).
- A new private `checkPart(label, value)`:
  1. If the value is not a plain object (null and arrays rejected), throw `SpecError(label, 'must be an object')`.
  2. For each key other than `field` and `classMap`, throw `SpecError(`${label}.${key}`, 'is not a known field')`.
  3. `field` must be a string of 1 to 2,048 characters matching `^[A-Za-z][A-Za-z0-9_]*$`, else `SpecError(`${label}.field`, ...)`.
  4. `classMap` must be a plain object, else `SpecError(`${label}.classMap`, ...)`.
  5. Each `classMap` value must be one of the four Classes, else `SpecError(`${label}.classMap.${key}`, ...)`.
- `wholeLine` is checked whether or not it is present: a missing one throws `SpecError('wholeLine', 'is required')`. A side that is present with any value, including `undefined` or `null`, goes through `checkPart`. Presence is tested with `Object.hasOwn`.
- The https checks on `endpoint` and `publisherPage`, the locality checks and the 2,048 bound are unchanged.

Every `SpecError.field` begins with the Part name, so "names that Part" holds.

### `sources/detroit.json`

```json
{
  "key": "detroit",
  "name": "Detroit Water and Sewerage Department",
  "publisherPage": "https://detroitmi.gov/LSLR",
  "dialect": "arcgis",
  "endpoint": "(unchanged)",
  "locality": { "city": "Detroit", "state": "MI" },
  "addressField": "PROPERTYADDRESS",
  "excludeField": "SERVICETYPE",
  "excludeValue": "Fire Line",
  "wholeLine": {
    "field": "FEDERALCLASSIFICATION",
    "classMap": {
      "Lead": "lead",
      "Galvanized": "galvanized-requiring-replacement",
      "Lead Status Unknown": "unknown",
      "Non-Lead": "non-lead"
    }
  },
  "utilitySide": { "field": "PUBLICMATERIAL", "classMap": "(side map)" },
  "homeSide": { "field": "PRIVATEMATERIAL", "classMap": "(side map)" }
}
```

The side map has 11 entries: `PB` is `lead`, `GI` is `galvanized-requiring-replacement`, and `COP`, `Copper`, `CI`, `DI`, `PVC`, `PE`, `HDPE`, `AC`, `BS` are `non-lead`. The two sides use equal maps written out twice, because the file is data and has no references. The file is edited in place so the `endpoint` and every other kept value stay byte-for-byte equal.

The values `UNK`, `NA`, `STL`, `SC`, `EP`, `PU`, `PO`, `CP`, `PCCP`, `RCP`, `BR` are not keys. They read unknown by omission. `spec.test.ts` holds a table of these eleven values with the reason for each omission from Requirement 2.7, and asserts each reads unknown with both side maps.

### `src/answer.ts`

```ts
export function buildAnswer(spec: SourceSpec, matchedAddress: string, kept: readonly FeedRow[]): Answer
```

1. If `kept` is empty, throw.
2. `records = kept.map((row) => classifyRecord(row, spec))`.
3. `overall = overallClass(records.map((r) => r.overall))`.
4. `pick = records.find((r) => r.overall === overall)`. This is the first kept row in Feed order that has the overall class. If it is `undefined`, throw.
5. Throw if `matchedAddress`, `spec.name` or `spec.publisherPage` is empty or only whitespace. The existing check uses `length > 0`. Requirement 7.6 says "only whitespace" too, so the check becomes `value.trim().length > 0`.
6. Return `{ state: 'answer', matchedAddress, class: overall, wholeLine: pick.wholeLine, utilitySide: pick.utilitySide, homeSide: pick.homeSide, recordCount: kept.length, sourceName, sourceUrl, asOf: 'date not published' }`.

All three Part values come from the one picked Record_Result, so they cannot come from different rows. `raw` is the Feed value unchanged. A null stays null. The Answer holds no other Feed column (C27).

### `src/confirm.ts`

```ts
export interface Confirmed {
  kept: FeedRow[];
  unconfirmed: FeedRow[];
}
```

- `confirmCandidates` fills `unconfirmed` with the rows themselves: `rows.filter((_, i) => unsure[i])`. The `.map((row) => row[spec.wholeLineField])` line is removed.
- `unconfirmedIsMoreSevere(spec, result)`:
  1. If `unconfirmed` or `kept` is empty, return `false`.
  2. `rank = (row) => SEVERITY_ORDER.indexOf(classifyRecord(row, spec).overall)`.
  3. `worstKept = Math.min(...kept.map(rank))`, `worstUnconfirmed = Math.min(...unconfirmed.map(rank))`.
  4. Return `worstUnconfirmed < worstKept`.
- It imports `classifyRecord` and `SEVERITY_ORDER`, and no longer imports `classify`.

A throw from `classifyRecord` here leaves `lookup` through its existing `catch` as `source-unavailable`. A non-object row reaches this code only if `queryCandidates` is given a replacement `read` function that returns one, which is how the test for Requirement 6.7 injects it. The real `readFeedReply` accepts only objects.

### `src/lookup.ts`

No code change. It keeps its one `try/catch`. The comment above `nonAnswer` stays correct.

### `src/feed.ts`

`queryCandidates` builds `outFields` with a small private function:

```ts
function candidateFields(spec: SourceSpec): string {
  const names = [spec.addressField, spec.wholeLine.field];
  if (spec.utilitySide !== undefined) names.push(spec.utilitySide.field);
  if (spec.homeSide !== undefined) names.push(spec.homeSide.field);
  return [...new Set(names)].join(',');
}
```

`Set` keeps insertion order, so the order is address, whole line, utility side, home side, each once, joined by commas with no spaces. For Detroit the result is `PROPERTYADDRESS,FEDERALCLASSIFICATION,PUBLICMATERIAL,PRIVATEMATERIAL`. `f`, `returnGeometry`, `orderByFields`, `resultRecordCount` and everything in `net.ts` are unchanged.

`queryGroupedCounts(spec, deps)` is kept for the census. Its body moves into a private `groupedStatistics(spec, fields, deps)` that both exported functions call. For the census, `fields` is `[spec.wholeLine.field]`, and the request and the result are the same as today.

New:

```ts
export type PartGroupOutcome =
  | { kind: 'groups'; groups: { values: Record<string, unknown>; n: unknown }[] }
  | { kind: 'truncated' }
  | { kind: 'error' }
  | { kind: 'failed'; reason: FeedFailReason };

export async function queryGroupedParts(spec: SourceSpec, deps?: Deps): Promise<PartGroupOutcome>
```

- `fields` is the whole-line field then each declared side field, de-duplicated. `groupByFieldsForStatistics` is `fields.join(',')`. The statistic is `count` of `OBJECTID` as `n`, as in the census query.
- The request goes through `guardedJson` only. There is one call.
- An `error` object in the body gives `{ kind: 'error' }`. A wrong shape gives `{ kind: 'failed', reason: 'bad-shape' }`. A transport failure passes its reason through.
- If the body has `exceededTransferLimit === true`, the server cut the group list short. The function returns `{ kind: 'truncated' }`, because a partial group list would give wrong totals (C21). The census path keeps its current behaviour.
- Each group is `{ values, n }`. `values` is `Object.fromEntries(fields.map((f) => [f, attributes[f]]))`. A field missing from the reply stays `undefined`. The script rejects it.

### `src/census.ts`

One line changes: `counts[classify(raw, spec.wholeLine.classMap)] += n`. `queryGroupedCounts` returns the same shape as before. The `Census` output fields are the same. The version stamp reads `0.2.0` through `packageVersion()`.

### `src/index.ts`

Add `classifyRecord` to the value exports. Add `Part`, `PartResult`, `SideResult`, `RecordResult` to the type exports.

### `scripts/crosscheck.ts`

```ts
export type CrosscheckFailureKind =
  | 'feed-error'
  | 'bad-json'
  | 'transport-limit'
  | 'bad-count'
  | 'too-many-groups';

export interface Summary { lines: string[]; total: number; more: number; equal: number; less: number }

export function summarizeGroups(
  groups: readonly { values: Record<string, unknown>; n: unknown }[],
  spec: SourceSpec,
  classifier: typeof classifyRecord = classifyRecord,
): Summary | CrosscheckFailureKind;

export async function main(argv: readonly string[], io: Io, deps?: Deps): Promise<number>;
```

`main` follows `scripts/census.ts`: same `Io` shape, same `isEntryPoint` guard, `process.exitCode = await main(...)`. It uses `detroitSpec`.

Steps in `main`:

1. Call `queryGroupedParts(detroitSpec, deps)`. This is the only Network_Call.
2. Map the outcome to a failure kind:

| Outcome | Kind |
|---|---|
| `error` | `feed-error` |
| `failed` with reason `bad-json` or `bad-shape` | `bad-json` |
| `failed` with any other reason (timeout, size cap, redirect, network) | `transport-limit` |
| `truncated` | `too-many-groups` |

3. If there are more than 1,000 groups, the kind is `too-many-groups`.
4. Validate every group before anything is printed. Each `n` must be a number with `Number.isSafeInteger(n) && n >= 0`, else `bad-count`. Each value in `values` must be a string or `null`, else `bad-json`.
5. Sum the counts. If the sum is not a safe integer, the kind is `bad-count`.
6. On any failure kind, print one line `error: <kind>` through `io.err`, print nothing else, and return `1`. The line holds no value from the reply.
7. For each group, compute `record = classifier(values, spec)`. `values` is a plain object keyed by the declared field names, which is the shape `classifyRecord` reads. The City_Class is `record.wholeLine.class`. The script never calls `classify`.
8. Compare `SEVERITY_ORDER.indexOf(record.overall)` with `SEVERITY_ORDER.indexOf(cityClass)`. A lower index is more severe. Add `n` to `more`, `equal` or `less`.
9. Print one line per group through `io.out`:

   `group<TAB>wholeLine<TAB>utilitySide<TAB>homeSide<TAB>overall<TAB>n`

   Output is plain ASCII. Each of the three raw values is `JSON.stringify(raw)`, and then every character outside printable ASCII (U+0020 to U+007E) is written as a `\uXXXX` escape. A bidirectional control such as U+202E in a city value therefore cannot reorder a terminal line. So a null prints as `null`, an empty value as `""`, and padded text keeps its spaces inside the quotes. An undeclared side prints as the bare word `not-published`. A quoted raw value always starts with a quote mark, so the two cannot be confused. The lines come in the order the Feed returned the groups.
10. Print four total lines: `rows total <n>`, `rows more-severe <n>`, `rows equal <n>`, `rows less-severe <n>`. They add up by construction: `total = more + equal + less`.
11. Return `1` if `less > 0`, else `0`. An empty reply gives zero groups, no group lines, all four totals `0`, and exit code `0`.

The output holds only raw field values, class names and counts. It holds no address, no URL and no matched address (C40). The `endpoint` is never printed.

`less` stays `0` while `classifyRecord` is correct, because `overall` is never milder than `wholeLine` (Requirement 5.9). The check is a live tripwire. The `classifier` parameter of `summarizeGroups` exists so one example test can supply a classifier that returns a milder `overall` and show the exit code is `1`. `main` always uses the real one.

The Package `scripts` gains `"crosscheck": "node dist/scripts/crosscheck.js"`. The root `package.json` gains `"crosscheck": "npm run crosscheck -w @aavi/sources"`. The Package `files` list is unchanged, so `dist/scripts/crosscheck.js` ships like the other scripts.

### Version

`packages/sources/package.json` and the `packages/sources` entry of `package-lock.json` both move to `0.2.0`. `src/version.ts` is not edited. `package.test.ts` is updated: it compares the two versions and fails with a message naming both when they differ, and the test that expects `0.1.0` expects `0.2.0`. A test that proves the stamp follows `package.json` may keep `0.1.0` as an input, and no other test or fixture names `0.1.0`.

### Crew App

The Crew App lives in its own repository, `aavi-watch`. It keeps its vendored `0.1.0` tarball until someone re-vendors on purpose. Census output fields do not change in this work, so a later re-vendor changes only the version stamp that the Crew App stores. Nothing in `aavi-watch` is touched here.

## Data Models

### Part and Record_Result

```
Part          { field: string, classMap: { [rawValue]: Class } }
PartResult    { raw: unknown, class: Class }
SideResult    PartResult | "not-published"
RecordResult  { overall, wholeLine: PartResult, utilitySide: SideResult, homeSide: SideResult }
```

Example for a Detroit row with `FEDERALCLASSIFICATION = "Non-Lead"`, `PUBLICMATERIAL = "PB"`, `PRIVATEMATERIAL = "COP"`:

```json
{
  "overall": "lead",
  "wholeLine": { "raw": "Non-Lead", "class": "non-lead" },
  "utilitySide": { "raw": "PB", "class": "lead" },
  "homeSide": { "raw": "COP", "class": "non-lead" }
}
```

### Class ranking

| Index | Class |
|---|---|
| 0 | `lead` |
| 1 | `galvanized-requiring-replacement` |
| 2 | `unknown` |
| 3 | `non-lead` |

Overall is the lowest index among the whole-line class and each declared side. A side that is `not-published` takes no part.

### Crosscheck group

`{ values: { FEDERALCLASSIFICATION: string | null, PUBLICMATERIAL: string | null, PRIVATEMATERIAL: string | null }, n: number }`. Counts are whole numbers from 0 to 9,007,199,254,740,991. At most 1,000 groups.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Reflection: the prework produced these candidates, and the merges are noted. Overall-is-lead-on-any-lead (5.3, 11.2), non-lead-only-if-all-non-lead (5.2, 11.1) and most-severe-part (4.7, 5.4, 5.5) all follow from "overall is the most severe declared part". They stay as three tests because Requirement 11 names the first two, and each is a quicker failure message. The exhaustive 100-combination check (5.8, 11.6) is an example test, not a property. The record-shape properties (4.1 to 4.6) merge into one. The Answer properties (7.1 to 7.4, 7.7, 11.7) merge into one. Spec validation (1.3 to 1.10) is split into one rejection property and one acceptance property.

### Property 1: Overall is non-lead if and only if every part is non-lead

*For any* whole-line class and any two sides, each being one of the four classes or `not-published`, `overall` is `non-lead` if and only if the whole-line class and every declared side class are `non-lead`. An absent side is not counted as non-lead.

**Validates: Requirements 5.2, 5.6, 5.7, 11.1**

### Property 2: Overall is the most severe declared part

*For any* whole-line class and any two sides, each being one of the four classes or `not-published`, `overall` equals the most severe class among the whole-line class and the declared sides, with `unknown` ranked above `non-lead`, and `overall` is never milder than the whole-line class.

**Validates: Requirements 4.7, 4.8, 4.9, 5.1, 5.3, 5.4, 5.5, 5.9**

### Property 3: Lead on any side gives lead

*For any* Feed_Row where at least one declared side value maps to `lead`, and any values for the other parts, including unknown, non-lead, missing and `not-published`, `overall` is `lead`.

**Validates: Requirements 5.3, 11.2**

### Property 4: Text outside the map classifies as unknown

*For any* string of 0 to 200 characters whose trimmed form is not an own key of a map, `classify` returns `unknown`. This is run with the whole-line map and with each side map. It includes the names that exist only on the object prototype, such as `constructor`, `__proto__`, `toString` and `hasOwnProperty`.

**Validates: Requirements 2.5, 2.6, 3.5, 3.7, 11.3**

### Property 5: A poisoned non-lead value is unknown

*For any* listed non-lead key of a map, `classify` returns `unknown` when the text `LEAD` is placed before the key, when `LEAD` is placed after the key, and when the key is joined to another listed key with `/` or `,`. Each placement is tried with no separator and with one space.

**Validates: Requirements 3.6, 11.4**

### Property 6: Malformed inputs are unknown and never throw

*For any* input that is not a string, any whitespace-only text, and the values `Err:508`, `#REF!`, `un?known`, `NA` and the empty text, `classify` returns `unknown` against each Part_Map and does not throw. The same holds for a map argument that is `null`, `undefined`, a string, a number or an array, and for a map whose entry holds a value that is not one of the four Classes.

**Validates: Requirements 3.3, 3.4, 3.8, 3.9, 11.5**

### Property 7: Trimming removes only the four listed characters

*For any* key of a map and any padding built from space, tab, carriage return and line feed, `classify(padding + key + padding, map)` equals `classify(key, map)`. *For any* padding that includes a non-breaking space or any other whitespace character, the result is `unknown`.

**Validates: Requirements 3.2, 3.6**

### Property 8: A record result reports each part from its own map and the row

*For any* Source_Spec that declares any subset of the two sides, and any Feed_Row object, `classifyRecord` returns a Record_Result in which each declared Part has `raw` equal to the row value (or `null` when the row has no own property for the field, with class `unknown`), and `class` equal to `classify(raw, part.classMap)`. Each undeclared side is the string `not-published`. A row that also carries an own `__proto__` or `constructor` property gives a result equal to the row without it.

**Validates: Requirements 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.10**

### Property 9: A row that is not an object has no class

*For any* value that is `null`, an array, or a primitive, `classifyRecord` throws a `TypeError` and returns nothing.

**Validates: Requirements 4.11**

### Property 10: The Answer carries the parts of one chosen row

*For any* list of 1 to 20 kept Feed_Rows, the Answer's `class` is the most severe `overall` among the rows. Its `wholeLine`, `utilitySide` and `homeSide` equal the Record_Result of the first row, in Feed order, whose `overall` equals that class. The `raw` values equal that row's published values byte for byte, with null kept as null. The Answer has no key other than `state`, `matchedAddress`, `class`, `wholeLine`, `utilitySide`, `homeSide`, `recordCount`, `sourceName`, `sourceUrl` and `asOf`.

**Validates: Requirements 6.1, 7.1, 7.2, 7.3, 7.4, 7.5, 7.7, 11.7**

### Property 11: An unconfirmed row that is more severe blocks the answer

*For any* list of confirmed rows and unconfirmed rows, `unconfirmedIsMoreSevere` is `true` if and only if both lists are non-empty and the most severe `overall` among the unconfirmed rows is strictly more severe than the most severe `overall` among the kept rows. In particular, *for any* pair of an unconfirmed row whose home side is `PB` and a confirmed row whose every part is non-lead, `lookup` returns `could-not-confirm-unique-match` and the result has no class.

**Validates: Requirements 6.2, 6.3, 6.4, 6.5, 6.6, 11.8**

### Property 12: A failure inside classification gives a named non-answer

*For any* lookup in which a kept or unconfirmed row cannot be classified, `lookup` returns a result with `state` equal to `source-unavailable` and no `class` key.

**Validates: Requirements 6.7**

### Property 13: The census counts the whole-line value only

*For any* generated groups of whole-line values and counts, the `counts` of the census equal the sum of each group's count under `classify(value, spec.wholeLine.classMap)`, the sum of `counts` equals `total`, and the output has the same fields as before this change.

**Validates: Requirements 6.8, 13.6**

### Property 14: The candidate query asks for exactly the classifier's fields

*For any* valid Source_Spec with any subset of the two sides, and any field names including names shared between the address field, the whole-line field and the sides, the `outFields` that `queryCandidates` sends is the address field, the whole-line field, then each declared side field, each name once, joined by commas with no spaces, in that order.

**Validates: Requirements 8.1, 8.2, 8.3**

### Property 15: The spec validator accepts every valid shape and rejects each broken Part

*For any* valid spec and any choice of declared sides (none, one or both), `assertValidSpec` does not throw. *For any* valid spec in which one Part is broken in one named way (a field that is not a plain name of 1 to 2,048 characters, a `classMap` that is not a plain object, a `classMap` value outside the four Classes, an extra key, a side that is present but not an object, a missing `wholeLine`, or one of the four removed field names added at the top level), `assertValidSpec` throws a `SpecError` whose `field` names that Part, and where it applies the offending key.

**Validates: Requirements 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10**

### Property 16: Crosscheck totals add up and every group has one line

*For any* list of up to 1,000 valid groups, `summarizeGroups` returns exactly one line per group, in the order given. `more + equal + less` equals `total`, and `total` equals the sum of the group counts. *For any* list, each group's `overall` is equal to or more severe than its City_Class, so `less` is `0`. An empty list gives four totals of `0` and no group lines.

**Validates: Requirements 10.3, 10.4, 10.5, 10.12, 10.13**

### Property 17: A bad reply prints one failure line and nothing else

*For any* reply that is a transport fault, an error object, the wrong shape, a count that is not a whole number from 0 to 9,007,199,254,740,991, a group value that is neither text nor null, a truncated reply, or more than 1,000 groups, `main` prints exactly one line of the form `error: <kind>` with the kind taken from the fixed set of five, prints no group line and no total, includes no value from the reply, and returns a non-zero code.

**Validates: Requirements 10.9, 10.10, 10.11**

### Property 18: Crosscheck output is plain ASCII and never holds an address or a URL

*For any* valid reply, no line printed by `main` contains the endpoint, a URL scheme or the typed text of a street address. Every character of every printed line is a tab or in U+0020 to U+007E. *For any* generated raw value that holds U+202E, U+2028, a control character or a non-ASCII letter, the value prints only as `\uXXXX` escapes for those characters.

**Validates: Requirements 10.4, 10.8**

### Properties kept from the existing suite

The existing property tests stay and move to the new spec shape and Answer shape. Each keeps its current run count or goes higher: `address`, `census`, `classify`, `lookup.answer`, `lookup.failures`, `lookup.localmatch`, `lookup.unconfirmed`, `net`, `overall`, `quote`, `sample` and `where`. The census version-stamp property (Requirements 9.2 and 9.3) stays in `census.property.test.ts`.

## Invariant table

| Invariant | Upheld in | Proved by |
|---|---|---|
| C1. Non-lead only from a positive record | `classify` in `src/classify.ts`: whole trimmed text, own key, mapped value checked. `classifyRecord` reads each declared Part with its own map. | Properties 4, 5, 6, 7 in `classify.property.test.ts`. Example per omitted Detroit value in `spec.test.ts`. |
| C2. Overall is the most severe part, unknown above non-lead | `overallClass` and `classifyRecord` in `src/classify.ts`. | Properties 1, 2, 3 in `record.property.test.ts`. The 100-combination example in `record.test.ts`. |
| C3. Every failure is a named non-answer with no class | `lookup` in `src/lookup.ts` (the one `catch`), `nonAnswer`. `classifyRecord` throws `TypeError` for a non-object row. `buildAnswer` throws on unusable input. | Properties 9 and 12. Existing `lookup.failures.property.test.ts`. |
| C7. One home, or no answer. An unconfirmed worse row blocks the answer | `unconfirmedIsMoreSevere` in `src/confirm.ts`, ranking by `classifyRecord(row, spec).overall`. `buildAnswer` takes the most severe kept row. | Properties 10 and 11. Existing `lookup.localmatch` and `lookup.unconfirmed` property tests. |
| C8. One classifier everywhere, stamped with a version | `classifyRecord` is the only reader of a row. `classify` is called only from `classify.ts` and `census.ts`. Version from `src/version.ts` via JSON import. | `scan.test.ts` (Requirements 6.9 and 6.10). `package.test.ts` (version equality). Property 13 and the census version property. |
| C21. Every query and response is bounded | `queryGroupedParts` and `queryCandidates` use `guardedJson` (timeout, size cap, redirect refusal). Candidate limit of 6. A truncated grouped reply and more than 1,000 groups are failures. | Property 17. Existing `net.test.ts`, `net.property.test.ts` and `lookup.failures.property.test.ts`. |
| C40. Addresses are never logged, stored or sent in a URL | `crosscheck.ts` prints raw field values, classes and counts only. `classifyRecord` throws a fixed message. `SpecError` and `CensusError` carry no row value. | Property 18. Existing `privacy.test.ts`. |

## Error Handling

| Situation | Result |
|---|---|
| `classify` gets a non-string, an empty or unlisted text, or a bad map | `unknown`. No throw. |
| Row has no own property for a declared field | `raw` is `null`, class `unknown`. |
| Side not declared | The string `not-published`. It takes no part in `overall`. |
| `classifyRecord` gets a row that is null, an array or a primitive | `TypeError` with fixed text. In `lookup` this becomes `source-unavailable`. |
| `buildAnswer` gets an empty kept list or a blank matched address, source name or page | Throws. `lookup` returns `source-unavailable`. |
| Candidate query hits its timeout, size cap or row limit | A named non-answer with no class (existing behaviour, C21). |
| Invalid spec | `SpecError` naming the Part. In `lookup` this is `source-unavailable`. In the census it is `bad-spec`. |
| Crosscheck query fails, wrong shape, bad count, bad value, truncated, more than 1,000 groups | One line `error: <kind>`, exit code `1`, nothing else printed. |
| Crosscheck finds `less` above 0 | Table and totals are printed, exit code `1`. |
| Version missing or blank | The census throws `no-version` before any call (unchanged). |

The failure kinds for crosscheck are fixed: `feed-error`, `bad-json`, `transport-limit`, `bad-count`, `too-many-groups`. No other text follows `error:`.

## Testing Strategy

Property-based testing applies here. The classifier, the validator, the answer builder, the confirm ranking, the field list and the crosscheck summary are all pure or run against a fake fetch. The live Feed is not used in tests.

**Library and runs.** fast-check 4.10.2 with vitest, both already installed. The new property tests use `RUNS_HEAVY` (1,000) from `test/helpers/propertyConfig.ts` and set no number in the test file. A scan check fails if a new property test file contains a `numRuns:` literal that is not `RUNS` or `RUNS_HEAVY`. Existing property tests keep their current count or higher. A failing run prints the seed and path that fast-check reports, so it can be repeated.

**Type checking.** `tsconfig.json` excludes `test` and vitest does not check types, so a test that still reads a removed field such as `spec.wholeLineField` would get `null`, read `unknown`, and pass while proving nothing. The Package `test` script therefore runs `tsc --noEmit -p tsconfig.test.json && vitest --run`. `tsconfig.test.json` extends `tsconfig.json`, includes `src`, `scripts` and `test`, and sets `noEmit` to `true`.

**Tags.** Each property test carries a comment: `Feature: classifier, Property <n>: <title>`, and each property is one test.

**New test files** (each opens with a comment of at most 3 lines saying what it does not cover):

| File | Holds |
|---|---|
| `test/record.property.test.ts` | Properties 1, 2, 3, 8, 9 |
| `test/record.test.ts` | Exhaustive 100 combinations. Examples for `not-published`, a missing side field, and an overall of `non-lead` with a missing side giving `unknown`. |
| `test/classify.property.test.ts` (updated) | Properties 4, 5, 6, 7 |
| `test/lookup.answer.property.test.ts` (updated) | Property 10 |
| `test/lookup.unconfirmed.property.test.ts` (updated) | Property 11 |
| `test/lookup.failures.property.test.ts` (updated) | Property 12 |
| `test/census.property.test.ts` (updated) | Property 13 |
| `test/feed.property.test.ts` | Property 14 |
| `test/spec.property.test.ts` | Property 15 |
| `test/crosscheck.property.test.ts` | Properties 16, 17, 18 |
| `test/crosscheck.test.ts` | One statistics call grouped by the three Detroit fields. A less-severe total above 0 gives exit code 1 (using the `classifier` parameter). Both exit-0 cases. |

**Example tests.**
- `spec.test.ts`: Detroit passes the validator and holds exactly the named entries. One failing and one passing example for each check in Requirements 1.3 to 1.10. A table of the eleven omitted values with the reason for each, each asserted `unknown` with both side maps.
- `lookup.test.ts` or `feed.test.ts`: the Detroit request carries exactly `outFields=PROPERTYADDRESS,FEDERALCLASSIFICATION,PUBLICMATERIAL,PRIVATEMATERIAL`.
- `scan.test.ts`: no file in `src` other than `classify.ts` and `census.ts`, and no file in `scripts`, contains a call to `classify(`. Each offending file is named. `src/` imports neither `node:fs` nor `node:path`.
- `package.test.ts`: the two versions are equal and read `0.2.0`, with a message naming both on failure. No test or fixture names `0.1.0` except a test that supplies it as input.
- `scripts.test.ts`: both `package.json` files define `crosscheck`.

**Existing tests to update.** Every test and helper that names `wholeLineField`, `utilitySideField`, `homeSideField`, `spec.classMap`, `wholeLineRaw`, `utilitySideRaw` or `homeSideRaw` moves to the new shape. A search for those names, plus compiler errors, finds them: `test/helpers/generators.ts` (`FieldNames`), `census.property.test.ts`, `classify.property.test.ts`, `classify.test.ts`, `lookup.answer.property.test.ts`, `lookup.localmatch.property.test.ts`, `lookup.unconfirmed.property.test.ts`, `lookup.test.ts`, `overall.property.test.ts`, `spec.test.ts`, `package.test.ts`, and any others the search finds. Tests that pass `{ classMap: {} }` to `classify` pass `{}`.

**Fixtures.** Fixtures are not re-recorded. The recorded candidate replies already carry all four fields, because the old `outFields` listed them. The grouped census fixture stays valid because `queryGroupedCounts` sends the same request. No new fixture is typed by hand. Fixtures hold public building records and counts only (Requirement 12.8 and 12.9).

**Completion.** The six Done_Commands are run once against the live services at the end. They are integration checks, not part of `npm test`. The final report carries their full output, the property test count with each name and run count, and the credit count or "not available".
