# Design Document

## Overview

This design adds a third source dialect, CKAN, to `@aavi/sources` and adds Pittsburgh's parcel lead data (Western Pennsylvania Regional Data Center) as its first CKAN source. The package version becomes 0.6.0. Detroit, the six ArcGIS cities and New York State keep their specs, fixtures, requests and commands.

The code reads from `packages/sources` as it is today at 0.5.0. `feed.ts` picks `dialects/arcgis.ts` or `dialects/socrata.ts` by `spec.dialect` and holds the only `guardedJson(` call outside `geocode.ts`. `where.ts` writes every filter, with bare column names. `confirm.ts` builds a row's address from one field. `sample.ts` reads a row by position. Pittsburgh breaks three of those assumptions: the class columns and the address columns sit in two tables, the house number sits in its own column, and a join has no stable row position.

### Measured facts that shape the design

From the requirements, measured on 18 to 24 November 2026 (Node, IPv4 first, counts and the public building only):

- The query `FROM "<address>" a JOIN "<lead>" l ON l."parcel_id" = a."PARID" WHERE a."PROPERTYHOUSENUM" = '414' AND UPPER(a."PROPERTYADDRESS") LIKE 'GRANT%' AND a."PROPERTYZIP" = '15219' LIMIT 6` returned both government parcels. So quoted, aliased identifiers work, and the street part is the Geocoder's street words without the street type.
- Reply rows use bare column names. `PROPERTYZIP` and `PROPERTYHOUSENUM` arrive as JSON text. Counts are JSON numbers. Blanks are JSON `null`.
- A SQL error is HTTP 409 and a missing table is HTTP 404. The server wraps every query in its own `LIMIT 32001`.
- A grouped query took 0.48 s. The lead table's `_id` runs without gaps from 582,185 to 1,164,368. The file has not changed since 2025-09-23.
- Five of 60 calls reset over IPv6. None of 60 reset with IPv4 first.

### Design decisions

| # | Decision | Why |
|---|---|---|
| 1 | **One where builder.** `src/where.ts` stays the only filter builder. It takes a `FilterStyle` from the dialect. Its `column` function writes the bare name for ArcGIS and Socrata, and `a."NAME"` or `l."NAME"` for CKAN. The split pattern is a third branch of the same builder. Values reach the text only through `quoteLiteral`. | C8, C20. One quoting path, one place to review. |
| 2 | **A third dialect file, `src/dialects/ckan.ts`,** with the same functions as the other two. It builds the candidate, grouped, count, sample-range, sample-row and record-date requests and reads their replies. `feed.ts` picks it by `spec.dialect` and stays the only caller of `guardedJson` besides `geocode.ts`. | Keeps the existing scan rules. The 0.5.0 behavior stays provable by comparison. |
| 3 | **One row reader for CKAN,** `completeRow` in `ckan.ts`. Declared keys only. A declared key the row omits becomes `null`. Every other key is dropped. | C27, C1. The classifier already reads `null` as `unknown`. |
| 4 | **`groupCap` gains a CKAN case (5,000).** `timeoutFor` gains one request kind, `range`, and no new rule. No call site picks its own value. | C21. The existing `timeoutFor` rule already gives the CKAN result in Requirement 9.10. |
| 5 | **The record-date text rule lives in `src/asof.ts`** next to the day-text rule. The value must match `^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?$`, and its first ten characters go through the existing `dayTextAsOf` check. | C5. `asof.ts` stays the only file that makes a `Date`. |
| 6 | **The sample's range read and its `_id` check live in `feed.ts`.** The random choice stays in `sample.ts` through `deps.randomInt`. | The Feed owns every request. The sample owns randomness. |
| 7 | **Scripts run `node --dns-result-order=ipv4first dist/scripts/<name>.js`.** No retry anywhere. | A connection reset stays one named failure, never a second attempt. |
| 8 | **The house number and the street are joined by one function,** `rowAddress` in `src/address.ts`. `confirm.ts` and `ckan.ts` both call it. | C8. Lookup and sample build the same row address. |
| 9 | **The SQL goes in one `sql` query parameter, built with `URLSearchParams`.** | C20, C40. The text is always encoded and cannot add a parameter. |

### Files that change

| File | Change |
|---|---|
| `src/types.ts` | `dialect` gains `'ckan'`. `AddressPattern` gains `'split'`. `SourceSpec` gains `resource?`, `addressTable?` and `houseNumberField?`. |
| `src/spec.ts` | Dialect check, CKAN endpoint check, `resource`, `addressTable`, `houseNumberField`, the `split` pattern, duplicate check includes `houseNumberField`. |
| `src/address.ts` | New `rowAddress(spec, row)`. `trimEdges` is reused. |
| `src/where.ts` | New `FilterStyle`, `BARE_STYLE`. `buildCandidateWhere`, `buildSampleWhere` and `buildExclusionClause` take an optional style. The split branch. |
| `src/dialects/ckan.ts` (new) | The SQL builders, reply readers, `completeRow`, `readWholeNumber`, `filterStyle`. |
| `src/dialects/arcgis.ts`, `src/dialects/socrata.ts` | Each gains one export, `filterStyle`, which returns `BARE_STYLE`. Nothing else changes. |
| `src/feed.ts` | `Dialect` gains `filterStyle` and the optional `rangeUrl` and `readRange`. `DIALECTS` gains `ckan`. New `filterStyleFor`, `querySampleSpace`, `SampleSpace`. `queryAddressAt` takes an optional fourth argument. `groupCap` gains the CKAN case. `RequestKind` gains `'range'`. `candidateFields` adds `houseNumberField`. |
| `src/confirm.ts` | `confirmCandidates` builds the row address with `rowAddress`. |
| `src/lookup.ts` | One line: passes `filterStyleFor(spec)` to `buildCandidateWhere`. |
| `src/asof.ts` | New `lastModifiedAsOf`. `layerEditAsOf` gains the CKAN branch. |
| `src/sample.ts` | `runSample` calls `querySampleSpace` in place of `queryCount`, and passes the space to `queryAddressAt`. |
| `src/specs.ts` | One import line and one entry for `pittsburgh`. |
| `sources/pittsburgh.json` (new) | Written with exactly the content embedded under "Pittsburgh file" in Data Models. Nothing is added, renamed or reordered. |
| `scripts/record-fixtures.ts` | The `BUILDINGS` table gains `pittsburgh`. Row addresses come from `rowAddress`. The CKAN layer file is reduced. |
| `package.json` (package) | Version 0.6.0. Every script command gains `--dns-result-order=ipv4first`. A `record-fixtures` script is added with the same option. |
| `test/fixtures/pittsburgh/` (new) | Recorded from live responses. Public building and counts only. |

No change: `src/net.ts`, `src/quote.ts`, `src/classify.ts`, `src/answer.ts`, `src/census.ts`, `src/geocode.ts`, `src/index.ts`, `scripts/lookup.ts`, `census.ts`, `crosscheck.ts`, `sample.ts`. The root `package.json` scripts delegate to the package scripts, so they pick up the option. Nothing outside `packages/sources` and this spec changes. No git command is run.

### Notes for the owner

- The Pittsburgh reference numbers (lead 20,656, galvanized requiring replacement 0, unknown 457,603, non-lead 103,925, total 582,184) are for comparison only. A live difference is reported and never tuned away by editing a class map (Requirements 14.8, 15.6, 22.6).
- The Crew App must re-vendor the 0.6.0 package. The site's Vercel routes are not covered by the IPv4 option, because it applies only to the scripts. That is a separate decision.
- The Pittsburgh file content is settled and embedded in Data Models. The design notes at the end of this document record decisions the owner has accepted. No open point blocks the build.

## Architecture

```mermaid
flowchart TD
  geo["geocode.ts: geocode (10,000 ms, no token)"] --> addr["address.ts: splitMatched gives HomeKey"]
  addr --> where["where.ts: buildCandidateWhere(spec, key, style)"]
  where --> lookup["lookup.ts: lookup"]
  lookup --> feed["feed.ts: queryCandidates via readJson"]
  feed --> pick{"spec.dialect"}
  pick -->|arcgis| arc["dialects/arcgis.ts"]
  pick -->|socrata| soc["dialects/socrata.ts"]
  pick -->|ckan| ckan["dialects/ckan.ts"]
  feed --> net["net.ts: guardedJson(url, deps, timeoutMs)"]
  lookup --> confirm["confirm.ts: rowAddress, checkZip, confirmCandidates"]
  confirm --> geo
  lookup --> answer["answer.ts: buildAnswer"]
  lookup --> asof["asof.ts: layerEditAsOf, lastModifiedAsOf"]
  asof --> feed
  sample["sample.ts: runSample"] --> space["feed.ts: querySampleSpace"]
  sample --> at["feed.ts: queryAddressAt with the checked Sample_Id"]
  census["census.ts, scripts/crosscheck.ts"] --> feed
  style_["filterStyleFor(spec)"] --> where
  feed --> style_
```

Rules that already hold and stay: `net.ts` is the only file that calls `fetch`. `feed.ts` and `geocode.ts` are the only files that call `guardedJson`. `lookup.ts`, `confirm.ts` and `answer.ts` contain no `Date`. `asof.ts` is the only file that makes a `Date` and never reads `deps.now`. `src/` does not import `node:fs`. `classify.ts` is the only reader of class values. The dialect files never import `net.ts` and never call `guardedJson`. Only `feed.ts` mentions the token header. The only absolute URL literal in `src/` is the Geocoder constant, so `ckan.ts` builds its URLs from `URL` parts.

### CKAN lookup flow

```mermaid
sequenceDiagram
  participant L as lookup
  participant G as geocode
  participant W as where
  participant F as feed
  participant K as dialects/ckan
  participant C as confirm
  L->>G: typed address
  G-->>L: one match with ZIP
  L->>W: buildCandidateWhere(spec, home, ckan style)
  alt quoteLiteral or the style refuses a value
    W-->>L: null, no request, no-exact-match
  else
    W-->>L: split filter with ZIP clause
    L->>F: queryCandidates
    F->>K: candidateUrl(spec, where, fields, 6)
    F->>F: guardedJson, no token, one attempt
    K-->>F: rows with declared keys only, or incomplete, or failed
    F-->>L: outcome
  end
  loop each row
    L->>C: checkZip, then rowAddress
    alt ZIP differs
      C-->>L: dropped, no Geocoder call
    else ZIP or address unusable
      C-->>L: unconfirmed, no Geocoder call
    else
      C->>G: row address, state and visitor ZIP
    end
  end
  L->>F: layerEditAsOf (only after an answer, own catch)
```

### Sample flow

```mermaid
sequenceDiagram
  participant S as sample.ts
  participant F as feed.ts
  participant K as dialects/ckan
  S->>F: querySampleSpace(spec)
  F->>K: rangeUrl, then readRange
  K-->>F: lo and hi, or a named failure
  F-->>S: size = hi - lo + 1, first = lo
  S->>S: selectIndices(size, count, deps.randomInt)
  loop each chosen index
    S->>F: queryAddressAt(spec, index, deps, space)
    F->>F: id = first + index, check whole number inside lo..hi
    F->>K: addressAtUrl(spec, id, where), then readAddressAt
    K-->>F: address, or unresolved
    F-->>S: outcome
    S->>S: sampleInput gives text or null, then lookup or unresolved
  end
```

### Build sequence

The order matters in three places. The Pittsburgh file must be verified before any test touches the registry. The existing suite must pass after the dialect interface change and before any CKAN code exists. The scan test edits land with the CKAN file.

1. **Types and validator.** `types.ts`, `spec.ts` and their tests. After this step the validator accepts `ckan`, `resource`, `addressTable`, `split` and `houseNumberField`.
2. **Pittsburgh file and registry (first task after the validator change).** Write `sources/pittsburgh.json` with exactly the JSON embedded in Data Models. Add the content test in `specs.test.ts` in the same step: it parses the file and checks it is deeply equal to that object, so a missing, extra or changed entry fails. Then add the import line and the registry entry, and change the tests that count registry keys from eight to nine (`index.test.ts`, `specs.test.ts`). The tests that need CKAN code stay unwritten until step 6.
3. **`address.ts` and `where.ts`.** `rowAddress`, `FilterStyle`, the split branch. Gate: the 0.5.0 filter text is unchanged for every existing spec.
4. **`feed.ts` and the two existing dialect files.** `filterStyle`, `querySampleSpace`, `groupCap`. Gate: the full existing suite passes with no ArcGIS or Socrata test edited except imports and the key count.
5. **`confirm.ts`, `lookup.ts`, `sample.ts`, `asof.ts`.**
6. **`dialects/ckan.ts`** and the scan test edits.
7. **Recorder, fixtures and replay** for `pittsburgh`.
8. **Scripts in `package.json`, version 0.6.0,** then the live verification of Requirement 22.

## Components and Interfaces

### `src/types.ts`

```ts
export type AddressPattern = 'prefix' | 'spaced' | 'split';

export interface SourceSpec {
  dialect: 'arcgis' | 'socrata' | 'ckan';
  resource?: string;          // ckan only: the lead table, a lower-case UUID
  addressTable?: { resource: string; key: string; leadKey: string };   // ckan only
  houseNumberField?: string;  // split pattern only: plain identifier
  // every other field unchanged
}
```

### `src/spec.ts`

```text
dialect:  must be 'arcgis', 'socrata' or 'ckan', else SpecError('dialect')
endpoint: checkHttps for every dialect. Then socrata: checkSocrataEndpoint (unchanged).
          ckan: checkCkanEndpoint.
resource: ckan: required, must match the UUID rule, else SpecError('resource').
          arcgis or socrata: declaring it is SpecError('resource').
addressTable: ckan only, else SpecError('addressTable') when declared by another dialect.
          Must be an object with exactly the keys resource, key and leadKey.
          resource: UUID rule, path 'addressTable.resource'.
          key and leadKey: checkIdentifier, paths 'addressTable.key' and 'addressTable.leadKey'.
addressPattern: 'prefix', 'spaced' or 'split'.
houseNumberField: required when addressPattern is 'split' (checkIdentifier), and
          SpecError('houseNumberField') when declared with 'prefix' or 'spaced'.
duplicate check: note(houseNumberField) after zipField and before the declared parts.
          addressTable.key and addressTable.leadKey are never noted: they join tables and are not requested fields.
KNOWN_FIELDS gains resource, addressTable and houseNumberField.
```

`checkCkanEndpoint(value)` follows `checkSocrataEndpoint`. It accepts the text only when `new URL(value)` parses, `username`, `password`, `port`, `search` and `hash` are empty, `pathname` equals `/api/3/action/datastore_search_sql`, and `value` equals `${url.protocol}//${url.host}${url.pathname}`. That last comparison refuses an upper-case host, an explicit `:443`, a trailing slash, an empty `?` or `#`, and dot segments. The pieces are joined from URL parts so no scheme literal appears in `src/`.

The UUID rule is `/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/`. The text is written between double quotes in SQL, so a UUID that matches this rule cannot hold a quote.

A declared field named `_id` is already refused: `IDENTIFIER` (`^[A-Za-z][A-Za-z0-9_]*$`) requires a first letter. No new code is needed. A test pins the refusal so a later loosening of the pattern is caught. `RESERVED_NAMES` keeps `n` and `N` and its comment now says "in every dialect".

### `src/address.ts`

```ts
export function rowAddress(spec: SourceSpec, row: Readonly<Record<string, unknown>>): string | null;
```

```text
rowAddress(spec, row):
  if spec.addressPattern is 'split':
    number = row[spec.houseNumberField]; street = row[spec.addressField]
    if either is not a string                       -> null
    number = trimEdges(number); street = trimEdges(street)
    if either is ""                                 -> null
    return number + " " + street
  address = row[spec.addressField]
  if address is not a string or is ""               -> null
  return address                                    // as in 0.5.0: not trimmed
```

For `prefix` and `spaced` the function returns exactly what `confirm.ts` accepted before, so every existing spec behaves as in 0.5.0. `trimEdges` removes only space, tab, CR and LF.

### `src/where.ts`

```ts
export type ColumnWriter = (field: string) => string;

export interface FilterStyle {
  column: ColumnWriter;                 // how a declared field is written in the filter text
  accepts(quotedValue: string): boolean; // false makes the builder return null
}
export const BARE_STYLE: FilterStyle;   // column is the identity, accepts always true

export function buildCandidateWhere(spec: SourceSpec, key: HomeKey, style?: FilterStyle): string | null;
export function buildSampleWhere(spec: SourceSpec, style?: FilterStyle): string | null;
export function buildExclusionClause(spec: SourceSpec, style?: FilterStyle): string | null;
```

The style defaults to `BARE_STYLE`, so every existing call and test is unchanged. Every `quoteLiteral(text)` call in the file becomes `quote(style, text)`, which is `quoteLiteral(text)` followed by `style.accepts(quoted)`. A value is still made only by `quoteLiteral` (C20). A refusal by either returns `null`, and `lookup` maps `null` to `no-exact-match` with no request (C21).

The address clause is a three-way choice on `spec.addressPattern`:

```text
prefix:  UPPER(col(addressField)) LIKE '<NUMBER> <STREET>%'            (as in 0.5.0)
spaced:  UPPER(col(addressField)) LIKE '<NUMBER> %<STREET>%'           (as in 0.5.0)
split:   col(houseNumberField) = <quoted NUMBER>
         AND UPPER(col(addressField)) LIKE '<STREET>%'
         (null when houseNumberField is missing)
```

`<STREET>` is `asciiUpper(key.streetPart)`, the Geocoder's street words without the street type. `<NUMBER>` is `asciiUpper(key.houseNumber)`. Every `%` is written by this file after `quoteLiteral` accepted the text. After the address clause come the same three clauses as in 0.5.0, in the same order, each with `col()` applied to its field: the exclusion, the town clause when `cityField` is declared, and the ZIP clause when `zipField` is declared.

For Pittsburgh at the City-County Building this gives:

```text
a."PROPERTYHOUSENUM" = '414' AND UPPER(a."PROPERTYADDRESS") LIKE 'GRANT%' AND a."PROPERTYZIP" = '15219'
```

`buildSampleWhere` and `buildExclusionClause` apply `col()` to `exclude.field` and `cityField` the same way. For Pittsburgh both return `MATCH_ALL`.

The house number is compared with `=`, as measured. A county row with a lower-case letter suffix would not equal the upper-cased visitor number. That fails closed (`no-exact-match`), never to a wrong home.

### `src/dialects/ckan.ts` (new)

Every request is `GET <endpoint>?sql=<SQL>`, built with `URLSearchParams`. The dialect exports the same ten functions as the other two files, plus `filterStyle`, `rangeUrl` and `readRange`.

Identifier rules, all in this file:

```text
leadColumn(f)    = l."f"
addressColumn(f) = a."f"
column(spec, f)  = addressColumn(f) when spec.addressTable is declared and f is one of
                   addressField, houseNumberField, zipField, cityField;
                   otherwise leadColumn(f)
from(spec, joined) =
  joined and spec.addressTable declared:
      FROM "<addressTable.resource>" a JOIN "<resource>" l ON l."<leadKey>" = a."<key>"
  otherwise:
      FROM "<resource>" l
```

Field names are plain identifiers and resources are UUIDs, so no double quote can reach an identifier. Names are unique across the spec (the duplicate check), so one name maps to one table. `exclude.field`, an `asOf` row field and every class field are lead-table columns.

| Request | SQL text (nothing else is sent) |
|---|---|
| Candidates | `SELECT <fields> <from, joined> WHERE <where> LIMIT 6` |
| Grouped | `SELECT l."f1", l."f2", count(*) AS n FROM "<resource>" l GROUP BY l."f1", l."f2" ORDER BY l."f1", l."f2" LIMIT <cap + 1>` |
| Count | `SELECT count(*) AS n FROM "<resource>" l`, and when a filter is given: `... <from, joined> WHERE <filter>` |
| Sample range | `SELECT min(l."_id") AS lo, max(l."_id") AS hi FROM "<resource>" l` |
| Sample row | `SELECT <address, house number, ZIP columns> <from, joined> WHERE l."_id" = <Sample_Id> [AND <filter>] LIMIT 1` |
| Record date | `GET <endpoint host>/api/3/action/resource_show?id=<resource>`, built from `URL` parts |

The grouped query never joins, and never reads an address column, because the counts are the source table's own (Requirement 9.2). `<fields>` is the shared field list from `feed.ts`, each written with `column()`. `<filter>` is added only when it is not `MATCH_ALL`. The numbers written into any text are the candidate limit, the group cap plus one, the constant 1, and a Sample_Id that `feed.ts` has checked. The server's own `LIMIT 32001` wraps all of these and is above every limit we send.

Golden text for Pittsburgh (the examples in `ckan.test.ts`):

```text
SELECT a."PROPERTYADDRESS", l."public_status", l."private_status", a."PROPERTYZIP", a."PROPERTYHOUSENUM"
FROM "65855e14-549e-4992-b5be-d629afc676fa" a
JOIN "2ddfd798-b71a-4f78-bc17-8c54c6a30511" l ON l."parcel_id" = a."PARID"
WHERE a."PROPERTYHOUSENUM" = '414' AND UPPER(a."PROPERTYADDRESS") LIKE 'GRANT%' AND a."PROPERTYZIP" = '15219'
LIMIT 6
```

(One line in the test. The line breaks here are for reading.)

```text
SELECT l."public_status", l."private_status", count(*) AS n FROM "2ddfd798-b71a-4f78-bc17-8c54c6a30511" l GROUP BY l."public_status", l."private_status" ORDER BY l."public_status", l."private_status" LIMIT 5001
```

Reply rules, one reader for every reply:

```text
recordsOf(body):                          // the envelope check
  if body is not an object                              -> failed bad-shape
  if body.success !== true                              -> failed bad-shape
  if body.result is not an object                       -> failed bad-shape
  if body.result.records is not an array                -> failed bad-shape
  if any element is not a plain object                  -> failed bad-shape
  return records

completeRow(raw, fields):                 // the one row reader (C27, C1)
  out = {}
  for f in fields: out[f] = Object.hasOwn(raw, f) ? raw[f] : null
  return out

readWholeNumber(value) -> number | null   // the one count reader
  if typeof value is not 'number'                       -> null
  if not Number.isSafeInteger(value) or value < 0       -> null
  if Object.is(value, -0)                               -> null
  return value

readCandidates(body, fields, limit):
  records = recordsOf(body) or return failed
  if records.length >= limit                            -> incomplete
  return rows: records.map(r => completeRow(r, fields))

readGroups(body, fields):
  records = recordsOf(body) or return failed
  rows = records.map(r => ({ ...completeRow(r, fields), n: readWholeNumber(r.n) }))
  return { kind: 'rows', rows, serverCut: false }

readCount(body):
  records = recordsOf(body) or return failed
  if records.length !== 1 or no own key 'n'             -> failed bad-shape
  n = readWholeNumber(records[0].n)
  return n === null ? bad-count : count n

readRange(body):
  records = recordsOf(body) or return failed
  if records.length !== 1                               -> failed bad-shape
  lo = readWholeNumber(records[0].lo); hi = readWholeNumber(records[0].hi)
  if lo, hi is null or lo > hi                          -> bad-range
  return { kind: 'range', lo, hi }

readAddressAt(spec, body):
  records = recordsOf(body) or return failed
  row = records[0]
  if row is undefined                                   -> unresolved
  address = rowAddress(spec, row)
  if address is null                                    -> unresolved
  zip = row[spec.zipField]   (only when declared)
  return address: address, zip: zip when text, else null

readRecordDate(body):
  if body is not an object or body.success !== true or body.result is not an object -> failed bad-shape
  return { kind: 'value', value: body.result.last_modified }
```

A group whose `n` is not a valid count carries `n: null`, which `checkCount` in `census.ts` and `summarizeGroups` in `crosscheck.ts` already refuse as `bad-count`. The `-0` refusal matters because its decimal key would read as `0` and merge with a real zero. A missing record in `readAddressAt` is `unresolved`, not `none`, because a gap in `_id` is expected and Requirement 11.6 counts it as unresolved.

The dialect does not import `completeRow` from `socrata.ts`. Each dialect file stays free of the others.

`filterStyle(spec)` returns `{ column: (f) => column(spec, f), accepts: (quoted) => !quoted.includes('--') }`. `quoteLiteral` already refuses `;` and `*`, so a comment marker can only come from two hyphens. A street such as "A--B" is refused for CKAN only (Requirement 4.8), and the ArcGIS and Socrata styles accept it as in 0.5.0.

### `src/feed.ts`

```ts
export type RequestKind = 'candidates' | 'group' | 'count' | 'address' | 'record-date' | 'range';

export interface SampleSpace { size: number; first: number }
export type SampleSpaceOutcome =
  | { kind: 'space'; size: number; first: number }
  | { kind: 'bad-count' }
  | { kind: 'bad-range' }
  | { kind: 'error' }
  | { kind: 'failed'; reason: FeedFailReason };

export type RangeOutcome =
  | { kind: 'range'; lo: number; hi: number }
  | { kind: 'bad-range' }
  | { kind: 'failed'; reason: FeedFailReason };

export interface Dialect {
  // the ten functions as in 0.5.0, plus:
  filterStyle(spec: SourceSpec): FilterStyle;
  rangeUrl?(spec: SourceSpec): string;
  readRange?(body: unknown): RangeOutcome;
}

export function filterStyleFor(spec: SourceSpec): FilterStyle;   // dialectFor(spec).filterStyle(spec)
export function groupCap(spec: SourceSpec): number;
export function querySampleSpace(spec: SourceSpec, deps?: Deps): Promise<SampleSpaceOutcome>;
export function queryAddressAt(spec: SourceSpec, index: number, deps?: Deps, space?: SampleSpace): Promise<AddressOutcome>;
```

`groupCap` returns 1,000 for `arcgis` and 5,000 for `socrata` and `ckan`. `timeoutFor` keeps its rule: a `group` request uses `groupTimeoutMs`, then `timeoutMs`, then 10,000, and every other kind (the new `range` included) uses `timeoutMs`, then 10,000. Pittsburgh declares `timeoutMs` 30,000 and no `groupTimeoutMs`, so its grouped query gets 30,000. `readJson` is unchanged: the token header is built only when `spec.dialect === 'socrata'`, so a CKAN request never carries one, whatever `deps.appToken` holds. `feed.ts` adds no retry.

`candidateFields(spec)` keeps its order and adds `houseNumberField` last: address field, part fields, the `row-field` date field, `cityField`, `zipField`, `houseNumberField`, each once. Without `houseNumberField` the list is the 0.5.0 list.

```text
querySampleSpace(spec, deps):
  where = buildSampleWhere(spec, filterStyleFor(spec)); null -> error
  dialect = dialectFor(spec)
  if dialect has no rangeUrl:                       // arcgis and socrata
    total = queryCount(spec, where, deps)           // the 0.5.0 call, the same request
    count   -> { kind: 'space', size: total.count, first: 0 }
    other   -> that outcome (bad-count, error, failed)
  result = readJson(spec, 'range', dialect.rangeUrl(spec), deps)
  not ok -> failed
  read = dialect.readRange(result.value)
  not a range -> that outcome
  size = hi - lo + 1
  if not Number.isSafeInteger(size) or size > 2^48 - 1 -> bad-range   // the limit of crypto randomInt
  return { kind: 'space', size, first: lo }

queryAddressAt(spec, index, deps, space):
  where = buildSampleWhere(spec, filterStyleFor(spec)); null -> error
  position = index
  if dialect has rangeUrl:
    if space is undefined -> error
    position = space.first + index
    last = space.first + space.size - 1
    if index is not a whole number, or index < 0, or position is not a whole number,
       or position < space.first, or position > last   -> error, and no request is sent
  then as in 0.5.0 with position in place of index
```

The Sample_Id is checked here, in the one place that writes it into SQL (Requirement 11.3). It comes only from `lo`, `hi` and the index that `sample.ts` drew. No visitor text and no other reply field reaches it (Requirement 11.4). A dialect without `rangeUrl` takes the 0.5.0 path byte for byte.

### `src/confirm.ts`

`confirmCandidates` replaces

```ts
const address = row[spec.addressField];
if (typeof address !== 'string' || address.length === 0) { unsure[index] = true; return; }
```

with `const address = rowAddress(spec, row); if (address === null) { unsure[index] = true; return; }`. The ZIP and town checks, their order, and the Geocoder text `rowQuery(spec, address, home.zip)` do not change. With no `locality.city`, `rowQuery` gives `<Row_Address>, PA <ZIP>`. A row from another ZIP is dropped before any Geocoder call, and a row with an unusable house number or street is unconfirmed with no Geocoder call (Requirements 8.2 to 8.4). The Geocoder match decides each kept row (C9, C7).

### `src/asof.ts`

```ts
const LAST_MODIFIED = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?$/;

function lastModifiedAsOf(value: unknown): AsOf {
  if (typeof value !== 'string' || !LAST_MODIFIED.test(value)) return 'date unavailable';
  const day = dayTextAsOf(value.slice(0, 10), 'record date');
  if (day === 'date unavailable' || typeof day === 'string') return 'date unavailable';
  return { date: day.date, basis: 'dataset last updated' };
}
```

`layerEditAsOf` gains one branch before the Socrata one: `if (spec.dialect === 'ckan') return lastModifiedAsOf(outcome.value)`. `dayTextAsOf` is the existing day check: the `YYYY-MM-DD` shape, a `Date.UTC` round trip, and the `DATE_MIN` and `DATE_MAX` range. It wants the basis `record date`, so the call uses that and the result is relabelled. The regex has no `Z` or offset, so a value with a time zone suffix does not match. Without the `m` flag `$` matches only at the true end, so a trailing newline fails. The hour, minute and second are checked for shape only, because the answer shows the day only (Requirement 10.4). The date comes from the text itself, never from `deps.now` (C5). `lookup.ts` already runs the read only after an answer exists and inside `layerEditAsOf`'s own `catch`, so a failed or slow read keeps the answer with `date unavailable`.

### `src/sample.ts`

`runSample` keeps its `bad-spec` check, now with `buildSampleWhere(spec, filterStyleFor(spec))`. It then calls `querySampleSpace` and maps the outcome to the same fixed kinds: `failed` gives its reason, `error` gives `feed-error`, `bad-count` gives `bad-count`, and `bad-range` gives `bad-range`. The draw is `selectIndices(space.size, count, draw)`, so each Sample_Id is distinct and inside the range. Each row read is `queryAddressAt(spec, index, deps, space)`. `sampleInput` is unchanged: it types `<Row_Address>, PA <row ZIP>` when `zipField` is declared and returns `null` for a missing or blank ZIP. An `unresolved` read is counted and no lookup is made. The typed text stays in a local variable (C40).

### `scripts/record-fixtures.ts`

`BUILDINGS` gains `pittsburgh: { number: '414', typedStreet: 'Grant St', word: 'GRANT', tail: 'Pittsburgh, PA 15219' }`, with the same stored-apart pieces as the other keys. Two changes serve the new dialect:

- The address read from a candidate row is `rowAddress(spec, row)` in place of `row[spec.addressField]`, in the building check and in the step that sends each kept row to the Geocoder. For CKAN the check runs on `<house number> <street>`, so `addressCheck('pittsburgh')` must see "414 GRANT" at the start.
- The layer file for `ckan` is the `resource_show` reply reduced to the three keys `id`, `name` and `last_modified` from its `result`, written flat. The replay test serves it back inside `{ "success": true, "result": <file> }`. The reduction exists because a `resource_show` reply can carry far more than the date.

The abort rule, the one-key output folder and the no-top-level-manifest rule are unchanged. Output lines are file names and failure kinds only (C40).

### Scripts and `package.json`

```json
"census":         "node --dns-result-order=ipv4first dist/scripts/census.js",
"crosscheck":     "node --dns-result-order=ipv4first dist/scripts/crosscheck.js",
"lookup":         "node --dns-result-order=ipv4first dist/scripts/lookup.js",
"sample":         "node --dns-result-order=ipv4first dist/scripts/sample.js",
"record-fixtures":"node --dns-result-order=ipv4first dist/scripts/record-fixtures.js"
```

The `record-fixtures` entry is new, so the recorder gets the option without anyone remembering it (Requirement 13.1). The root scripts already call `npm run <name> -w @aavi/sources --`, so they inherit the option. A scan test fails when any package script that runs a file under `dist/scripts/` lacks the option.

## Data Models

### Pittsburgh file

`packages/sources/sources/pittsburgh.json` is written with exactly this content, as the owner gave it:

```json
{
  "key": "pittsburgh",
  "name": "Western Pennsylvania Regional Data Center, Parcel-level Lead Hazard Data",
  "publisherPage": "https://data.wprdc.org/dataset/lead-risk",
  "dialect": "ckan",
  "endpoint": "https://data.wprdc.org/api/3/action/datastore_search_sql",
  "resource": "2ddfd798-b71a-4f78-bc17-8c54c6a30511",
  "addressTable": {"resource": "65855e14-549e-4992-b5be-d629afc676fa", "key": "PARID", "leadKey": "parcel_id"},
  "locality": {"state": "PA"},
  "addressField": "PROPERTYADDRESS",
  "houseNumberField": "PROPERTYHOUSENUM",
  "addressPattern": "split",
  "zipField": "PROPERTYZIP",
  "timeoutMs": 30000,
  "asOf": {"kind": "layer-edit"},
  "utilitySide": {"official": {"field": "public_status", "classMap": {"LEAD": "lead", "NOT LEAD": "non-lead", "UNKNOWN": "unknown"}}},
  "homeSide": {"official": {"field": "private_status", "classMap": {"LEAD": "lead", "NOT LEAD": "non-lead", "UNKNOWN": "unknown"}}}
}
```

Both class maps list three keys: `LEAD`, `NOT LEAD` and `UNKNOWN`. `NO LINE` (31 home-side parcels) is left unlisted on purpose, so it reads unknown. The same goes for a blank, `null` and any other unlisted text.

The spec declares no `wholeLine`, no `cityField`, no `exclude` and no `groupTimeoutMs`. So the census counts by the side classes and its basis is `combined sides`, and grouped queries use the 30,000 ms `timeoutMs`. The values match Requirement 14.4.

The file's content is checked by one test in `specs.test.ts`. It parses the file and requires it to be deeply equal to the object above, entry by entry, so a missing, extra or changed entry fails. No hash is used.

### Tables and columns

| Table | Alias | Columns the spec names | Other columns the code uses |
|---|---|---|---|
| Lead table (`spec.resource`) | `l` | `public_status`, `private_status`, `parcel_id` (leadKey) | `_id` (range and sample row only) |
| Address table (`addressTable.resource`) | `a` | `PROPERTYADDRESS`, `PROPERTYHOUSENUM`, `PROPERTYZIP`, `PARID` (key) | none |

### CKAN fields by request

| Request | Columns named | Computed columns |
|---|---|---|
| Candidates | `a."PROPERTYADDRESS"`, `l."public_status"`, `l."private_status"`, `a."PROPERTYZIP"`, `a."PROPERTYHOUSENUM"` | none |
| Grouped (census, Crosscheck) | `l."public_status"`, `l."private_status"` | `count(*) AS n` |
| Count | none | `count(*) AS n` |
| Sample range | `l."_id"` | `min(...) AS lo`, `max(...) AS hi` |
| Sample row | `a."PROPERTYADDRESS"`, `a."PROPERTYHOUSENUM"`, `a."PROPERTYZIP"`, filter on `l."_id"` | none |
| Record date | none | none |

### Outcome types

Every existing outcome type keeps its shape. The additions are `RangeOutcome`, `SampleSpaceOutcome` and `SampleSpace` in `feed.ts`, and `'range'` in `RequestKind`. `NonAnswer` still has the single property `state`, so no class can ride along with a failure (C3). `AddressOutcome` is unchanged: a CKAN row reads as `address` with its `zip`, or as `unresolved`.

### Timeouts and caps

| Value | arcgis | socrata (nys) | ckan (pittsburgh) |
|---|---|---|---|
| Candidate, count, range, address, record-date timeout | `timeoutMs` or 10,000 | 30,000 | 30,000 |
| Grouped timeout | `groupTimeoutMs`, else `timeoutMs`, else 10,000 | 120,000 | 30,000 |
| Geocoder timeout | 10,000 | 10,000 | 10,000 |
| Group cap | 1,000 | 5,000 | 5,000 |
| Candidate limit | 6 | 6 | 6 |

The transport's 1 MiB body cap does not change. A reply past it is a `too-large` failure and no class (C21).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Reflection after the prework. The dialect, endpoint and table rules of Requirements 1 to 3 fall into three properties: the endpoint form, the table and split declarations, and the round trip. The SQL shape criteria (4.1 to 4.6, 4.9, 4.10, 5.1, 5.2, 9.1 to 9.3, 10.1, 11.1, 11.5, 12.4) share one parse-the-SQL test, so they are one property. The hostile-text criteria (4.7, 4.8, 7.4, 7.5) are one property. The reply criteria 6.1 to 6.3 are one envelope property. The group reader criteria 5.6, 5.7 and 9.8 are one row-reader property. Criteria 6.6, 12.1, 12.3, 12.5 and 13.3 are one property about what the transport sees. The criteria that repeat "unchanged since 0.5.0" (1.5, 7.6, 10.11, 11.10, 21.7) are one metamorphic property. Criteria for the registry, the Pittsburgh file, the recorder output, the replay, the scripts, the version and the live runs are examples, smoke or integration checks and are in the Testing Strategy. Requirement 19 describes the suite itself and needs no property.

### Property 1: Only a reviewed CKAN endpoint is accepted

For any text used as the `endpoint` of a ckan spec, the validator accepts it exactly when it is `https://<lower-case host>/api/3/action/datastore_search_sql`. For any valid endpoint changed by one of: an upper-case letter in the host, a port, a user name, a query string, a fragment, a trailing slash, a different path, an extra path segment, or a scheme other than `https`, the validator throws a `SpecError` naming the path `endpoint`. For any `dialect` value other than `arcgis`, `socrata` and `ckan`, it throws a `SpecError` naming `dialect`.

**Validates: Requirements 1.1, 1.2, 1.3, 1.4**

### Property 2: Table and split declarations are accepted only in their allowed forms

For any ckan spec and any `resource` value, the spec is accepted only when the value is a lower-case UUID, and otherwise rejected with the path `resource`. For any spec of another dialect that declares `resource` or `addressTable`, the validator throws a `SpecError` naming that path. For any `addressTable` value, the spec is accepted only when it has exactly the keys `resource`, `key` and `leadKey`, `resource` is a lower-case UUID and the other two are plain identifiers, and otherwise rejected with the path of the failing part. For any `addressPattern` value, the spec is accepted only when it is `prefix`, `spaced` or `split`. For any spec, `houseNumberField` is required and must be a plain identifier when the pattern is `split`, and is rejected with the path `houseNumberField` when the pattern is `prefix` or `spaced`. A `houseNumberField` that repeats another declared field name is rejected with an error naming the field and the paths of its first two uses, while `addressTable.key` and `addressTable.leadKey` never count as duplicates. The `split` pattern is accepted for every dialect.

**Validates: Requirements 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7**

### Property 3: Spec round trip

For any valid spec of any dialect, including ckan specs with `addressTable` and specs with `houseNumberField`, parsing the JSON text, serializing the result and parsing it again produces a spec deeply equal to the first parse.

**Validates: Requirements 1.6, 3.8**

### Property 4: Every ckan column is written with its table alias, quoted

For any valid ckan spec and any field the spec declares, the CKAN `column` function returns `a."<field>"` when the spec declares `addressTable` and the field is the address field, the house number field, the ZIP field or the town field, and `l."<field>"` for every other field and for every field of a spec with no `addressTable`. For the ArcGIS and Socrata styles it returns the bare name.

**Validates: Requirements 2.8, 2.9, 4.1, 4.2, 7.2**

### Property 5: The split filter has one fixed shape, and the older patterns keep theirs

For any home key whose number and street `quoteLiteral` accepts, and any spec with the `split` pattern, `buildCandidateWhere` returns `<column(houseNumberField)> = <quoted NUMBER> AND UPPER(<column(addressField)>) LIKE '<STREET>%'`, followed by the exclusion, town and ZIP clauses in the 0.5.0 order for each one the spec declares, with `<NUMBER>` and `<STREET>` upper-cased by `asciiUpper` and the street without the street type. For any spec with `prefix` or `spaced` and the bare style, the text equals the text that a copy of the 0.5.0 builder returns.

**Validates: Requirements 7.1, 7.3, 7.6**

### Property 6: Visitor text reaches the SQL only as a quoted value

For any house number, street, ZIP and town text, including texts with an apostrophe, a double quote, a semicolon, two hyphens, `/*`, `*/`, `%`, `_`, `' OR 1=1` and Unicode quotes, the CKAN candidate request either is not built (`buildCandidateWhere` returns `null`, `lookup` sends no request and returns `no-exact-match`), or its SQL has the same skeleton as the SQL built from fixed placeholder values, once the quoted literals are removed. No SQL text the Feed builds holds a semicolon, `--`, `/*` or `*/` anywhere, not even inside a literal.

**Validates: Requirements 4.7, 4.8, 7.4, 7.5**

### Property 7: Every CKAN request is one bounded SELECT over declared columns

For any valid ckan spec, with or without `addressTable`, and for each request kind (candidates, grouped, count, sample range, sample row), the request is a `GET` to the spec's endpoint with exactly one query parameter, `sql`, whose decoded value is a single `SELECT` statement. Every table is a double-quoted UUID or the alias `l` or `a`. Every column is a column the spec declares, or `_id`, or the computed name `n`, `lo` or `hi`, and every column carries its alias and is double-quoted. The two tables are joined by an inner join `a JOIN l ON l."<leadKey>" = a."<key>"` exactly when the spec declares `addressTable` and the request is a candidate or sample-row request. The grouped, count-without-filter and range requests never join. Every number in the text is the candidate limit 6, the group cap plus one, the constant 1, or a Sample_Id that passed the range check. Every request that returns rows has a `LIMIT`, and no limit is above the server's 32,001.

**Validates: Requirements 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.9, 4.10, 5.1, 5.2, 9.1, 9.2, 9.3, 10.1, 11.1, 11.5, 12.3, 12.4**

### Property 8: The candidate field list

For any valid spec, `candidateFields` is the address field, the part fields in declared order, the `row-field` date field when declared, `cityField` when declared, `zipField` when declared and `houseNumberField` when declared, each name once. For a spec with no `houseNumberField` the list equals the 0.5.0 list.

**Validates: Requirements 5.3**

### Property 9: The reply envelope decides complete rows or a named failure

For any JSON body, the CKAN readers return rows only when `success` is the JSON `true`, `result` is an object, and `result.records` is an array whose elements are all plain objects. For any other body, including `success` of `false`, `"true"` or `1`, a missing `result`, a `records` value that is not an array, and an element that is `null`, text, a number or an array, they return a `bad-shape` failure with no rows. For an array of 0 to 5 records the candidate reader returns the rows as a complete list.

**Validates: Requirements 5.4, 6.1, 6.2, 6.3**

### Property 10: One row reader, declared keys only

For any record and any declared field list, the completed row has exactly the declared keys. A declared key the record has keeps its value untouched, a declared key the record omits is `null`, and every other key is dropped. This holds for candidate rows and for group rows. The classifier reads each omitted class field as `unknown`, and when every class field is omitted the overall class is `unknown` and never `non-lead`.

**Validates: Requirements 5.6, 5.7, 9.8**

### Property 11: A cut-short candidate list is never an answer

For any reply with 6 or more records, the candidate reader returns `incomplete`, and `lookup` returns `could-not-confirm-unique-match` with no class, whatever the rows say.

**Validates: Requirements 5.5, 20.2**

### Property 12: A count is accepted only as an exact whole number

For any value of any type, `readWholeNumber` returns it exactly when it is a JSON number that is a whole number from 0 up to the largest whole number a JSON number holds exactly, and returns `null` for text, a fraction, a negative number, `-0`, `NaN`, `null`, a boolean, an object and an array. For any count reply, the reader returns a count only when the reply is one record with an `n` key holding such a number, and otherwise returns `bad-count` or a named failure. A group whose `n` reads `null` is refused as `bad-count` by the census and the Crosscheck.

**Validates: Requirements 9.7, 10.2**

### Property 13: The group cap decides complete or truncated

For any spec of any dialect and any list of group rows of length 0 to the cap plus 2, `groupCap(spec)` is 1,000 for ArcGIS and 5,000 for Socrata and CKAN, and the grouped outcome is `truncated` exactly when the list is longer than the cap. A truncated list gives `too-many-groups` in the census and in the side-only census, and the Crosscheck prints `error: too-many-groups` and no totals.

**Validates: Requirements 9.4, 9.5, 9.6**

### Property 14: The record date is the first ten characters of `last_modified`

For any real calendar day from 2000-01-01 to 2100-01-01, both ends included, any hour, minute and second text of the right shape, and any fraction of one or more digits or none, `lastModifiedAsOf` of `<day>T<hh>:<mm>:<ss>[.<digits>]` returns `{ date: <day>, basis: 'dataset last updated' }`, whatever the local time zone and whatever `deps.now` returns. For any value with a time zone suffix, a missing time part, a malformed or impossible day, a day out of range, a trailing newline, a value that is not text, or no value, it returns `date unavailable`.

**Validates: Requirements 10.4, 10.5, 10.10, 20.5**

### Property 15: The row address joins the trimmed number and street

For any spec with the `split` pattern and any row, `rowAddress` returns `<number> <street>`, each part trimmed of space, tab, CR and LF, when both are text and neither is empty after trimming, and returns `null` otherwise. Padding either part with those four characters never changes the result. For any spec with `prefix` or `spaced`, it returns the address field's text when that is non-empty text, as in 0.5.0, and `null` otherwise.

**Validates: Requirements 8.1, 8.2, 8.8**

### Property 16: A CKAN row is kept only for the visitor's ZIP, one Geocoder match, and its own address

For any set of CKAN candidate rows with mixed ZIPs and house numbers returned by the source, `lookup` calls the Geocoder only for rows whose ZIP equals the visitor's ZIP and whose row address is usable. It drops a row of another ZIP without a call, marks a row with an unusable ZIP, house number or street as unconfirmed without a call, and keeps a row only when the Geocoder returns exactly one match equal to the visitor's matched address. When the same house number and street exist in two ZIPs and both rows come back, the answer is built from the visitor's ZIP only. When two kept rows match one home, the class is the most severe of the two and `recordCount` is 2. An unconfirmed row that reads more severe than every kept row gives `could-not-confirm-unique-match`. When the spec declares no `locality.city`, the Geocoder text is `<Row_Address>, <state> <ZIP>`.

**Validates: Requirements 5.8, 7.7, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7**

### Property 17: Sample ids are distinct whole numbers inside the measured range

For any range reply with whole numbers `lo` and `hi` where `lo` is at most `hi`, any count of 1 to 100 and any `deps.randomInt`, the sample draws distinct positions, and every Sample_Id written into SQL is a whole number from `lo` to `hi`, both ends included. For any range reply that has more or fewer than one record, a `lo` or `hi` that is not a whole number, or `lo` above `hi`, the sample stops with a named failure and makes no lookup call. For any index that puts the id outside the range, `queryAddressAt` sends no request.

**Validates: Requirements 11.2, 11.3, 11.4**

### Property 18: A sampled row that cannot be typed is unresolved and never looked up

For any sample-row reply, the sample counts the row as unresolved and does not call `lookup` when the reply has no record, or the house number, the street or the ZIP is not text or is empty after trimming. For any other reply, `sampleInput` returns `<Row_Address>, <state> <row ZIP>` built from the row's own ZIP text.

**Validates: Requirements 11.6, 11.7**

### Property 19: A CKAN request carries no token, is made once, and stays on its own host

For any token text in `deps.appToken` and any run of CKAN requests (lookup, census, count, range, sample read, record-date read, Crosscheck), no captured request carries an `X-App-Token` header or any credential. Every captured URL has the host of the spec's endpoint. For any failure kind (HTTP 409, 404, 500, a timeout, a reset, a bad body), the failing request is sent exactly once. A redirect to another host is refused with no second request.

**Validates: Requirements 6.6, 12.1, 12.3, 12.5, 13.3**

### Property 20: Every failure is a named non-answer with no class

For any single fault in a CKAN lookup, namely HTTP 409, HTTP 404, another failing status, invalid JSON, an oversize body, a timeout, `success` not true, a missing `records`, or an element that is not an object, the result of `lookup` has the single property `state`, whose value is `source-unavailable`. A fault in the record-date read keeps the answer and sets `asOf` to `date unavailable`. A fault in a grouped query, a count, a range read or a sample read gives a named census or sample error and no totals. No error value holds an upstream body, a SQL text, a header or an address.

**Validates: Requirements 6.4, 6.5, 6.7, 6.8, 10.6, 20.1, 20.3**

### Property 21: Each CKAN request uses its own timeout

For any spec with or without `timeoutMs` and `groupTimeoutMs`, and for any transport that never settles, a grouped request sets its timer to `groupTimeoutMs`, else `timeoutMs`, else 10,000. Every other request (candidates, count, range, address, record date) sets its timer to `timeoutMs`, else 10,000, and never to `groupTimeoutMs`. Each Geocoder call sets 10,000. The tests run on fake timers, so none waits for a real timeout.

**Validates: Requirements 9.10, 10.9**

### Property 22: The earlier dialects behave as in 0.5.0

For any ArcGIS or Socrata spec, home key, field list, index and group field list, every request URL, every candidate field list, every reply outcome, every record-date outcome and every sample request equals what a copy of the 0.5.0 code gives. The ArcGIS and Socrata endpoint rules accept and reject the same texts as in 0.5.0.

**Validates: Requirements 1.5, 7.6, 10.11, 11.10, 21.7**

### Property 23: The recorder writes only public-building rows

For any list of candidate row addresses and Geocoder matches from a scripted transport, the recorder writes a file only when every row address, built as `<house number> <street>`, starts with the building's house number followed by its street word at a word edge, compared in upper case. When any one does not, it aborts and writes no file, including no manifest.

**Validates: Requirements 16.6**

## Invariant Table

| Invariant | Upheld by | Proved by |
|---|---|---|
| C1. Non-lead only from a listed whole value | `src/classify.ts`: `readValue` (private) and `classifyRecord`. `src/dialects/ckan.ts`: `completeRow` makes a missing key `null`, never a value. The two Pittsburgh class maps are data in `sources/pittsburgh.json`, checked entry by entry against the embedded object. | `test/reader.property.test.ts`; `test/classify.property.test.ts`; Property 10 in `test/dialect.ckan.property.test.ts`; `test/specs.test.ts` (exact content test, `NOT LEAD` listed, `NO LINE`, blank, `null` and unlisted text read unknown) |
| C3. Every failure is a non-answer with no class | `src/lookup.ts`: `nonAnswer` and the outer `catch`. `src/feed.ts`: outcome types carry no class. `src/asof.ts`: `layerEditAsOf` own `catch`. `src/census.ts`: `CensusError`. `src/sample.ts`: `SampleError`. | Property 20 in `test/lookup.ckan.property.test.ts`; `test/lookup.failures.property.test.ts`; `test/lookup.timeout.property.test.ts` |
| C5. The record's own date, never our fetch time | `src/asof.ts`: `lastModifiedAsOf`, `dayTextAsOf`, `layerEditAsOf`. The only file that makes a `Date`. | Property 14 in `test/asof.ckan.property.test.ts` (sentinel `deps.now`, several time zones); `test/asof.test.ts`; `test/scan.test.ts` (no `Date` outside `asof.ts`, no clock read in it) |
| C7. One home or no answer | `src/confirm.ts`: `checkZip`, `rowAddress` use, `confirmCandidates`, `unconfirmedIsMoreSevere`. `src/dialects/ckan.ts`: `readCandidates` returns `incomplete` at 6 records. | Properties 11, 15 and 16 in `test/lookup.ckan.property.test.ts` and `test/address.rowaddress.property.test.ts`; `test/lookup.localmatch.property.test.ts`; `test/lookup.unconfirmed.property.test.ts`; the two-ZIP example in `test/lookup.test.ts` |
| C9. The source's filter only narrows | `src/confirm.ts`: `checkZip` and `rowAddress` decide locally, then the Geocoder match decides. | Property 16 (rows the source should have filtered come back from the fake and are dropped); `test/lookup.localmatch.property.test.ts` |
| C20. Visitor text reaches a query only as a quoted value | `src/quote.ts`: `quoteLiteral`. `src/where.ts`: `buildCandidateWhere` and its `quote` helper. `src/dialects/ckan.ts`: `filterStyle.accepts`, `URLSearchParams`. `src/spec.ts`: identifier, UUID and endpoint checks. | Properties 5, 6 and 7 in `test/where.split.property.test.ts` and `test/dialect.ckan.property.test.ts`; `test/quote.property.test.ts`; Properties 1 and 2 in `test/spec.ckan.property.test.ts` |
| C21. Every query and response is bounded | `src/net.ts`: `guardedJson` timeout, 1 MiB cap, same-host redirect rule, certificate checks. `src/feed.ts`: `timeoutFor`, `groupCap`, `CANDIDATE_LIMIT`, the range size check. `src/dialects/ckan.ts`: `LIMIT` on every row-returning request. `src/spec.ts`: timeout ranges. | Properties 7, 13, 17, 19 and 21; `test/net.property.test.ts`; `test/census.property.test.ts` (5,000 and 5,001 group examples) |
| C27. Only declared columns are requested and returned | `src/feed.ts`: `candidateFields`. `src/dialects/ckan.ts`: `column`, `completeRow`. `src/answer.ts` is unchanged and returns the one matched record. | Properties 7, 8 and 10; `test/answer.property.test.ts`; `test/lookup.answer.property.test.ts` |
| C40. No address in a log, a file or a URL of ours | `src/net.ts`: errors hold a reason code only. `scripts/*`: print failure kinds only. `src/sample.ts`: the typed text stays in one local variable. `scripts/record-fixtures.ts`: building table and pre-write check. | Property 20 (no address in any error value); Property 23; `test/privacy.test.ts` (fixed list gains "414" and "grant st" for the `pittsburgh` folder); `test/scripts.test.ts`; `test/scan.test.ts` |

For C40 the street words and the house number do appear in the query string of the request to `data.wprdc.org`. That is the source's own host and the same exposure as an ArcGIS `where` parameter. It is the visitor's lookup going to the publisher, covered by the non-goals in the threat model. The address is never in our logs, files or URLs.

## Error Handling

Every failure is a named non-answer or a named error with no class in it. No row below supplies a default class (C3).

| Situation | Result |
|---|---|
| Visitor ZIP missing from the Geocoder | `splitMatched` returns `null`, `lookup` returns `source-unavailable`, no candidate request |
| `quoteLiteral` or the CKAN style refuses the number, street or ZIP | `buildCandidateWhere` returns `null`, `no-exact-match`, no request |
| `houseNumberField` missing on a split spec at run time | `buildCandidateWhere` returns `null`, `no-exact-match` (the validator already refuses such a spec) |
| HTTP 409, 404 or any failing status | `http-status` from the transport, `source-unavailable` |
| Invalid JSON, oversize body, timeout, TLS failure, redirect to another host | A transport reason, `source-unavailable`. One attempt, no retry. |
| `success` not true, no `result`, `records` not an array, an element not an object | `bad-shape`, `source-unavailable` |
| Six or more candidate records | `incomplete`, `could-not-confirm-unique-match` |
| A row ZIP of another value | Row dropped, no Geocoder call. If none remain, `no-exact-match`. |
| A row ZIP, house number or street missing, empty or not text | Row unconfirmed, no Geocoder call. If it reads more severe than the kept rows, `could-not-confirm-unique-match`. |
| Count reply without `n`, with more than one record, or `n` not a whole number | `bad-count` or a named failure, no count. The sample throws `SampleError('bad-count')`. |
| Grouped reply with more groups than 5,000 | `truncated`. The census throws `too-many-groups`. The Crosscheck prints `error: too-many-groups` and no totals. |
| Grouped query slower than its timeout | `timeout` reason. The census throws `transport-limit`. The Crosscheck prints `error: transport-limit` and no totals. |
| Range reply wrong in shape, `lo` or `hi` not whole numbers, `lo` above `hi`, or size above 2^48 - 1 | `bad-range`. `SampleError('bad-range')`, and no lookup. |
| Sample index outside the range | `queryAddressAt` returns `error`, no request. `SampleError('feed-error')`. |
| Sample row missing or its parts unusable | The row counts as `unresolved`, with no lookup |
| `last_modified` with a time zone, a bad day, out of range, not text or missing | `date unavailable`, the answer is kept |
| Record-date read fails or times out | The answer is kept, `asOf` is `date unavailable` |
| Spec file fails validation | `register` throws at import, so a bad spec is never served |
| Unknown or empty key in a script | `error: unknown-source`, exit 1, no request (unchanged) |

Messages avoid the word "safe" and its forms, and no new text names an address, a key or a SQL text.

### Detroit and the other sources stay unchanged

Detroit, the six ArcGIS cities and New York State declare no CKAN field, no `split` pattern and no `houseNumberField`. Their candidate text, field lists, requests, answers, census and Crosscheck match 0.5.0, except for the version stamp. `queryAddressAt` and `querySampleSpace` take the 0.5.0 path for any dialect without `rangeUrl`. The live commands for all earlier sources still run in the final verification.

## Testing Strategy

### Why property tests apply

The new work is mostly pure functions with a large input space: the validator, the where builder and its style, the SQL builders, the reply readers, the row reader, the whole-number reader, the row address, the last-modified rule and the sample range check. These are the cases property tests suit. The registry, the file hash, the recorder output, the replay, the scripts, the version stamp and the live runs are examples, smoke checks or integration checks. The transport and the live source are not under property tests: the scripted fake `fetch` stands in for them.

### Library and configuration

The tests use `vitest` and `fast-check`, which the package already has. Nothing is written from scratch. Every property test uses `RUNS_HEAVY` (1,000 runs) from `test/helpers/propertyConfig.ts`, and the scan test already fails any lower `numRuns`. Each property is one property test with a comment tag in the form `Feature: ckan-pittsburgh, Property <n>: <title>`. Every new test file opens with a comment of at most three lines that says what it does not cover. Timeout tests use `vi.useFakeTimers()` and a transport that never settles, and read the delay given to `setTimeout`. No test waits for a real timeout. `test/setup.ts` still blocks any real `fetch`.

### New and changed test files

| File | Covers |
|---|---|
| `test/spec.ckan.property.test.ts` (new) | Properties 1, 2, 3, plus one example per rejected form and the `_id` refusal |
| `test/where.split.property.test.ts` (new) | Properties 4, 5, 6. The 0.5.0 builder is copied in as the reference. |
| `test/dialect.ckan.property.test.ts` (new) | Properties 7, 8, 9, 10, 11, 12, 13. A small SQL reader in `test/helpers/` checks the identifiers, the join and the numbers. |
| `test/dialect.unchanged.property.test.ts` (new) | Property 22, with copies of the 0.5.0 request builders and readers as the reference |
| `test/asof.ckan.property.test.ts` (new) | Property 14 and the failed-read example |
| `test/address.rowaddress.property.test.ts` (new) | Property 15 |
| `test/lookup.ckan.property.test.ts` (new) | Properties 16 and 20, with a ckan spec built in the test and the scripted `fetch` |
| `test/sample.ckan.property.test.ts` (new) | Properties 17 and 18 |
| `test/token.property.test.ts` | Property 19. The capture in `test/helpers/fakeFetch.ts` already records headers. A ckan generator is added. |
| `test/feed.timeout.property.test.ts` | Property 21, with the ckan generator |
| `test/recorder.property.test.ts`, `test/recorder.test.ts` | Property 23. A recorder run into a temp folder writes the listed files and a per-key manifest, and leaves every other key's files and the top-level manifest byte for byte unchanged. |
| `test/specs.test.ts`, `test/index.test.ts` | Nine keys. The Pittsburgh file compared with the embedded JSON object by deep equality, which covers every field and both class maps entry by entry. Examples for `NOT LEAD`, `NO LINE`, blank, `null`, `UNKNOWN` with `null`. |
| `test/cities.replay.test.ts` | `pittsburgh` added: the recorded lookup and census replay from `test/fixtures/pittsburgh/`. A missing fixture file fails with the key and the file kind. |
| `test/privacy.test.ts`, `test/scripts.test.ts` | `pittsburgh` added to each list. The fixed list gains "414" and "grant st". |
| `test/census.test.ts`, `test/census.property.test.ts`, `test/crosscheck.test.ts` | 5,000 CKAN groups pass and 5,001 give `too-many-groups`, in the census, the side-only census and the Crosscheck |
| `test/package.test.ts`, `test/census.test.ts`, `test/census.property.test.ts`, `test/bundle.test.ts` | Version 0.5.0 becomes 0.6.0 |

### Edits to `test/scan.test.ts`

- The dialect folder list becomes `arcgis.ts`, `ckan.ts`, `socrata.ts`. Each exports the ten function names and `filterStyle`.
- The dialect files do not import `net.ts` and do not call `guardedJson`. `ckan.ts` imports no other dialect file.
- `ckan.ts` holds no `https://` literal and no `fetch`. Its URLs come from `URL` parts.
- `x-app-token` (any case) appears only in `src/feed.ts`, and `appToken` is not read in `src/net.ts` or in any dialect file.
- `groupCap(` and `timeoutFor(` are each defined once, in `feed.ts`. `groupTimeoutMs` is read only in `feed.ts` and `spec.ts`.
- `feed.ts` keeps exactly one `guardedJson(` call, inside `readJson`.
- `where.ts` holds no direct `quoteLiteral(` call outside the `quote` helper.
- New: every script in the package `package.json` that runs a file under `dist/scripts/` contains `--dns-result-order=ipv4first` directly after `node`. The root scripts delegate to those.
- New: no SQL template in a dialect file holds `;`, `/*` or `--`. The one `--` in `ckan.ts` is the refusal test inside `filterStyle.accepts`.
- The rule that no source file uses the word "safe" stays.

### Examples and edge cases

- **Golden SQL.** The exact candidate, grouped, count, range and sample-row text for the Pittsburgh spec, and the candidate text for a ckan spec with no `addressTable`.
- **Measured text.** The filter `a."PROPERTYHOUSENUM" = '414' AND UPPER(a."PROPERTYADDRESS") LIKE 'GRANT%' AND a."PROPERTYZIP" = '15219'` for the City-County Building.
- **Reply shapes.** Each of `success` false, a missing `result`, `records` that is not an array, an element that is not an object, HTTP 409 and HTTP 404 gives a named failure with no class.
- **Group caps.** 5,000 CKAN groups pass and 5,001 give `too-many-groups`. A group row with no `public_status` counts under the blank key.
- **Last modified.** The live form `2025-09-23T...` gives `2025-09-23`. A `Z` or `+00:00` suffix gives `date unavailable`.
- **Two parcels.** The recorded `pittsburgh` lookup returns `unknown`, `recordCount` 2 and `{ date: "2025-09-23", basis: "dataset last updated" }`. The church row in another ZIP is never fetched, because the ZIP is in the filter.
- **Census replay.** The recorded census has basis `combined sides` and total 582,184.
- **Smoke.** `npm pack -w @aavi/sources` makes version 0.6.0. The package has no runtime dependency. The bundle test passes with the new JSON import.

### Integration (live, Requirement 22)

`npm run build`, `npm test`, the `pittsburgh` lookup, census, Crosscheck and a 20-row sample, then the commands of the eight earlier sources, then `npm pack`. The report states what was measured. A Crosscheck result with rows less severe above 0 is treated as a code bug and reported with the count, and no class map is touched. A command that cannot finish is reported by its named failure and never as a zero.

## Design notes

The owner has accepted these decisions. None blocks the build.

1. **`FilterStyle` has a second member.** Decision 1 asks for a column-writing function. Requirement 4.8 also bans comment markers in any SQL text, and `quoteLiteral` allows hyphens, so a street such as "A--B" would put `--` inside a literal. The CKAN style therefore also refuses a quoted value that holds two hyphens (`accepts`). The alternatives are to change `quoteLiteral` for every dialect, which breaks the "same as 0.5.0" rule, or to ignore Requirement 4.8.
2. **A filtered count reads from the join.** Requirement 10.1 writes the count against the lead table alone. That is right for the census count with no filter. A filter can name address-table columns, so a count with a filter reads from the join when `addressTable` is declared. Pittsburgh has no filter, so its count is the lead table's own 582,184.
3. **The layer fixture is written flat.** Requirement 16.5 says the file holds `id`, `name` and `last_modified` and no other key, so the recorder writes those three keys flat, and the replay test wraps them in `{ "success": true, "result": ... }` before serving them.
4. **An apostrophe in a street name is not measured.** `'ST JOHN''S%'` is valid SQL and `quoteLiteral` doubles the quote, but `datastore_search_sql` has not been measured with one. If the server rejects it, the answer is HTTP 409, which ends in `source-unavailable` with no class.
5. **A direction in the street gives no match.** The street part is the Geocoder's `preDirection`, `preType` and street name. If the county stores a direction in another column or after the name, a lookup for such a street gives `no-exact-match`, never a wrong home. The live sample shows how often.
