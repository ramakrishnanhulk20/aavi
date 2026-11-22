# Design Document

## Overview

This design adds a second source dialect, Socrata, to `@aavi/sources` and adds New York State's lead service line inventory (`j63k-4n92` on `health.data.ny.gov`, 5,863,097 rows) as its first Socrata source. The package version becomes 0.5.0. Detroit and the six ArcGIS cities keep their specs, fixtures, requests and commands.

The code reads from `packages/sources` as it is today: `feed.ts` builds every ArcGIS request and reads every reply, `where.ts` builds the filter text, `net.ts` is the only code that calls `fetch`, and `confirm.ts`, `asof.ts`, `sample.ts` and the scripts all assume one dialect and a required `locality.city`.

### Measured fact

On 22 November 2026, SoQL accepted the engine's where text unchanged. `UPPER(street_address) LIKE '65 NIAGARA%' AND zip_code = '14202'` returned HTTP 200 with count 1. The same text with `AND (sl_category IS NULL OR sl_category <> 'no service')` also returned 200 with count 1. `$select=street_address,zip_code` with `$limit=6` returned the one row. This is why one where builder can serve both dialects. Source: the measured facts in `requirements.md` (this spec). Background for the request names and the token header: [Socrata queries](https://dev.socrata.com/docs/queries/) and [Socrata app tokens](https://dev.socrata.com/docs/app-tokens.html).

### Design decisions

| # | Decision | Why |
|---|---|---|
| 1 | **One where builder.** `src/where.ts` builds the filter text for both dialects. A dialect file never writes where text. | C8 and C20. One quoting path, one place to review. The measured fact above shows SoQL reads the same text. |
| 2 | **Two dialect files, `src/dialects/arcgis.ts` and `src/dialects/socrata.ts`,** each exporting the same ten functions: five request builders and five reply readers. The ArcGIS file holds today's code moved from `feed.ts`, not changed. `feed.ts` picks the file by `spec.dialect` and stays the only caller of `guardedJson` except `geocode.ts`. | Keeps the 0.4.0 behavior provable by comparison. Keeps the existing scan rule "one `guardedJson(` call in `feed.ts`". |
| 3 | **One reply rule for Socrata rows and groups.** A declared key the row omits becomes `null`. One count reader, `readTextCount`, reads every Socrata count and every group count. | Socrata sends a blank value as a missing key and a count as text. The classifier already reads `null` as `unknown` (C1). |
| 4 | **One function each for the group cap and the timeouts,** `groupCap(spec)` and `timeoutFor(spec, kind)`, both in `feed.ts`. | No call site, and no script, picks its own value (C21). |
| 5 | **The app token travels as an explicit header argument.** `guardedJson` and `guardedFetch` gain an optional `headers` argument. Only `feed.ts` passes `X-App-Token`, and only when `spec.dialect` is `socrata` and the request URL's host equals the endpoint's host. `net.ts` never reads `Deps.appToken` and never copies a header into an error. | The token cannot reach the Geocoder or an ArcGIS host, because those code paths never build the header. The same-host redirect rule stops it leaving the Socrata host. |
| 6 | **The NYS file is copied with a command and its SHA-256 is checked in the first task after the validator change,** before any test that imports the registry. The registry line is added in the same task. | The scan, `specs` and `index` tests compare the files in `sources/` with the registry, so the file and its registry entry have to arrive together. The class maps contain curly quotes and a circled i that must not be retyped. |
| 7 | **Match-all means no `$where` on Socrata.** `where.ts` exports `MATCH_ALL = '1=1'`. The Socrata builders leave `$where` out when the text equals `MATCH_ALL`. | `1=1` was not among the measured texts. Leaving the parameter out needs no new measurement. See open point 1. |
| 8 | **`locality.city` becomes optional in the type,** and `where.ts`, `confirm.ts`, `sample.ts` and the recorder read it through one rule: absent city leaves the city out of the typed text. | NYS has no town column that can be trusted. The ZIP is the locality key. |

### Files that change

| File | Change |
|---|---|
| `src/types.ts` | `dialect` is `'arcgis' \| 'socrata'`. `locality.city` is optional. `SourceSpec` gains `zipField?` and `groupTimeoutMs?`. `Deps` gains `appToken?`. `AsOf` basis gains `'dataset last updated'`. |
| `src/spec.ts` | Dialect check, Socrata endpoint check, `zipField`, `groupTimeoutMs`, optional city, duplicate check includes `zipField`. |
| `src/specs.ts` | One import line and one entry for `nys`. |
| `src/where.ts` | `buildCandidateWhere` adds the ZIP clause. `buildSampleWhere` tolerates a missing city. New `MATCH_ALL`. |
| `src/net.ts` | `guardedFetch` and `guardedJson` take an optional `headers` argument. |
| `src/feed.ts` | Dispatches by dialect. New `groupCap`, `timeoutFor`, `candidateFields` with `zipField`. Keeps every exported name and outcome type. |
| `src/dialects/arcgis.ts` (new) | Today's ArcGIS request and reply code, moved. |
| `src/dialects/socrata.ts` (new) | The Socrata request builders, reply readers, `completeRow` and `readTextCount`. |
| `src/confirm.ts` | New `checkZip` and `rowQuery`. `confirmCandidates` runs both checks. |
| `src/asof.ts` | `layerEditAsOf` reads the dataset date for Socrata. |
| `src/sample.ts` | Types the row's ZIP when `zipField` is declared. Counts unresolved rows. |
| `src/lookup.ts` | No logic change. It keeps passing `readFeedReply`. |
| `src/census.ts`, `src/classify.ts`, `src/answer.ts`, `src/address.ts`, `src/geocode.ts`, `src/quote.ts` | No change. |
| `scripts/crosscheck.ts` | The local `MAX_GROUPS` is replaced by `groupCap(spec)`. |
| `scripts/appToken.ts` (new) | One function that reads `SOCRATA_APP_TOKEN` from the environment into `Deps`. |
| `scripts/lookup.ts`, `census.ts`, `sample.ts`, `crosscheck.ts`, `record-fixtures.ts` | Entry points pass `Deps` from `appToken.ts`. The recorder gains the `nys` building and the new typed text. |
| `sources/nys.json` (new) | Copied by command from the brief, never typed. |
| `test/fixtures/nys/` (new) | Recorded from live responses. Public building and counts only. |
| `package.json`, root `package.json` | Version 0.5.0. |
| `.env.example` (new, root) | `SOCRATA_APP_TOKEN=` and nothing else. |

Nothing outside `packages/sources`, `.env.example` and this spec changes. The threat model, the website and the Crew App are untouched. No git command is run.

### Notes for the owner

- The NYS reference numbers (census 5,863,097 with 889,385 blank, Crosscheck 1,150 groups, 135,274 more severe, 0 less severe) are for comparison only. A live difference is reported and never tuned away by editing a class map (Requirements 14.6, 17.4, 21.6).
- The Crew App must re-vendor the 0.5.0 package and accept the new `asOf` basis text `dataset last updated`. A `SourceSpec` may now omit `locality.city`.

## Architecture

```mermaid
flowchart TD
  geo["geocode.ts (10,000 ms, no token)"] --> addr["address.ts: splitMatched gives HomeKey with zip"]
  addr --> where["where.ts: buildCandidateWhere (one builder)"]
  where --> lookup["lookup.ts"]
  lookup --> feed["feed.ts: queryCandidates, groupCap, timeoutFor, readJson"]
  feed --> pick{"spec.dialect"}
  pick -->|arcgis| arc["dialects/arcgis.ts"]
  pick -->|socrata| soc["dialects/socrata.ts"]
  feed --> net["net.ts: guardedJson(url, deps, timeoutMs, headers)"]
  lookup --> confirm["confirm.ts: checkTown, checkZip, confirmCandidates"]
  confirm --> geo
  lookup --> answer["answer.ts"]
  lookup --> asof["asof.ts: layerEditAsOf"]
  asof --> feed
  census["census.ts, scripts/crosscheck.ts"] --> feed
  sample["sample.ts"] --> where
  sample --> feed
```

Rules that already hold and stay: `net.ts` is the only file that calls `fetch`. `feed.ts` and `geocode.ts` are the only files that call `guardedJson`. `lookup.ts`, `confirm.ts` and `answer.ts` contain no `Date`. `asof.ts` is the only file that makes a `Date` and never reads `deps.now`. `src/` does not import `node:fs`. `classify.ts` is the only reader of class values. New rules: the dialect files never import `net.ts` and never call `guardedJson`. Only `feed.ts` mentions the token header.

### Socrata lookup flow

```mermaid
sequenceDiagram
  participant L as lookup
  participant G as geocode
  participant W as where
  participant F as feed
  participant S as dialects/socrata
  participant N as net
  L->>G: typed address
  G-->>L: one match with ZIP
  L->>W: buildCandidateWhere(spec, home)
  alt quoteLiteral refuses street, number or ZIP
    W-->>L: null, no request, no-exact-match
  else
    W-->>L: where text with ZIP clause
    L->>F: queryCandidates
    F->>S: candidateUrl(spec, where, fields, 6)
    F->>N: guardedJson(url, deps, timeoutFor, token header if same host)
    N-->>F: JSON array
    F->>S: readCandidates(body, fields, 6)
    S-->>F: rows with missing keys as null, or incomplete, or failed
    F-->>L: outcome
  end
  L->>L: confirmCandidates: checkTown, checkZip, Geocoder call per kept row
  L->>F: layerEditAsOf (only after an answer, own catch)
```

### Build sequence

The order matters in two places: the NYS copy must be verified before any test touches the registry, and the ArcGIS move must pass the whole existing suite before any Socrata code exists.

1. **Types and validator.** `types.ts`, `spec.ts` and their tests. After this step the validator accepts `socrata`, `zipField`, `groupTimeoutMs` and a missing city.
2. **NYS file and registry (first task after the validator change).** Copy the file with one command, compute its SHA-256, compare it to `735220aa949dbc6137f3eec84e20de9e54d2465a2eadb28553ea033c91496fe4` and stop if it differs (the copy is deleted, nothing else runs). Only then add the import line and the registry entry, and update the tests that count registry keys from seven to eight (`index.test.ts`, `specs.test.ts`). No test that imports `specs.ts` runs before the hash check has passed.
3. **`where.ts`** with the ZIP clause and the optional city.
4. **`net.ts` headers argument.**
5. **ArcGIS move.** Create `dialects/arcgis.ts`, rewire `feed.ts`, add `groupCap` and `timeoutFor`, point `crosscheck.ts` at `groupCap`. Gate: the full existing suite passes with no ArcGIS test edited except imports. Nothing Socrata exists yet.
6. **`dialects/socrata.ts`** and the feed branch for it.
7. **`confirm.ts`** ZIP check and Geocoder text.
8. **`asof.ts`** dataset date.
9. **`sample.ts`**, scripts and `appToken.ts`.
10. **Recorder, fixtures and replay** for `nys`.
11. **Scan test edits, version 0.5.0, `.env.example`,** then the live verification of Requirement 21.

## Components and Interfaces

### `src/types.ts`

```ts
export interface SourceSpec {
  dialect: 'arcgis' | 'socrata';
  locality: { city?: string; state: string };
  zipField?: string;          // plain identifier, the row's ZIP column
  groupTimeoutMs?: number;    // whole number, 1000 to 120000, grouped queries only
  // every other field unchanged
}
export interface Deps {
  appToken?: string;          // read by feed.ts only
  // fetch, now, randomInt unchanged
}
export type AsOf =
  | { date: string; basis: 'record date' | 'layer last edited' | 'dataset last updated' }
  | 'date not published'
  | 'date unavailable';
```

### `src/spec.ts`

```text
dialect:  must be 'arcgis' or 'socrata', else SpecError('dialect')
endpoint: checkHttps as today for both dialects. Then, for socrata only, checkSocrataEndpoint.
locality: only keys city and state. state is required text. city is required text
          unless the spec declares zipField, and when present it must still be non-empty text.
          A missing city without zipField is SpecError('locality.city').
zipField (when present): checkIdentifier(value, 'zipField'). Added to the duplicate check
          after cityField and before the declared parts.
groupTimeoutMs (when present): whole number, 1000 to 120000 inclusive, else SpecError('groupTimeoutMs').
          Never noted in the duplicate check. Not compared with timeoutMs.
declared field names: the validator rejects any declared field name equal to "n" or "N", in both
          dialects, because both dialects name the grouped count n (Requirement 8.9). No existing spec is affected.
```

`checkSocrataEndpoint(value)` accepts the text only when all of these hold. `new URL(value)` parses. `username`, `password`, `port`, `search` and `hash` are empty. `pathname` matches `^/resource/[a-z0-9]{4}-[a-z0-9]{4}\.json$`. The input text equals `${url.protocol}//${url.host}${url.pathname}`. That last comparison refuses what `URL` would quietly normalize: an upper-case host, an explicit `:443`, a trailing `?` or `#`, and dot segments. The check builds the comparison text from URL parts, because the scan test allows no `https://` literal in `src/` other than the Geocoder constant. The ArcGIS endpoint rule is untouched.

`KNOWN_FIELDS` gains `zipField` and `groupTimeoutMs`. Error text still holds a path and a fixed condition, and never the word "safe".

### `src/where.ts`

```ts
export const MATCH_ALL = '1=1';
export function buildCandidateWhere(spec: SourceSpec, key: HomeKey): string | null;
export function buildSampleWhere(spec: SourceSpec): string | null;
export function buildExclusionClause(spec: SourceSpec): string | null;   // returns MATCH_ALL when no exclude
```

`buildCandidateWhere` builds the 0.4.0 text (address pattern, exclusion, town) and then, when `spec.zipField` is declared:

```text
zip = quoteLiteral(key.zip)
if zip is null -> return null
return <0.4.0 text> + " AND " + spec.zipField + " = " + zip
```

The ZIP clause comes last, so a spec without `zipField` gets byte for byte the 0.4.0 text. A refused ZIP returns `null`, which `lookup` already maps to `no-exact-match` with no request (C20, C21). The ZIP is compared with `=` and no `UPPER`, because the ZIP column holds five digits. `key.zip` is the Geocoder's text, never the typed text.

`buildSampleWhere` keeps its 0.4.0 rule. When `cityField` is declared it needs `locality.city`. If that city is absent it returns `null`, and `runSample` throws `SampleError('bad-spec')`. The fail-closed path needs no new validator rule.

### `src/net.ts`

```ts
export async function guardedFetch(url, deps?, timeoutMs?, headers?: Readonly<Record<string, string>>): Promise<GuardResult>;
export async function guardedJson(url, deps?, timeoutMs?, headers?: Readonly<Record<string, string>>): Promise<GuardJsonResult>;
```

The request headers become `{ ...headers, accept: 'application/json' }`, so a caller cannot replace `accept`. The same headers go on every hop of a redirect chain, and the existing rule already refuses any hop whose host differs from the current host, so the header can only ever reach the host of the first URL. A failure still returns `{ ok: false, reason }` with a fixed reason code. `net.ts` does not read `Deps.appToken`, does not log, and does not put a header or URL in an error. A token that `fetch` rejects as an invalid header value surfaces as the `network` reason, with no text from the thrown error.

### `src/feed.ts`

```ts
export type RequestKind = 'candidates' | 'group' | 'count' | 'address' | 'record-date';

export function groupCap(spec: SourceSpec): number;            // 1000 for arcgis, 5000 for socrata
export function timeoutFor(spec: SourceSpec, kind: RequestKind): number;
```

```text
timeoutFor(spec, kind):
  if kind is 'group': return spec.groupTimeoutMs ?? spec.timeoutMs ?? TIMEOUT_MS
  return spec.timeoutMs ?? TIMEOUT_MS
```

`groupTimeoutMs` is read in this function and in `spec.ts` only. `MAX_GROUPS` stays exported with the value 1000 so existing imports keep working. It is now the ArcGIS cap, and nothing but `groupCap` reads it.

```text
readJson(spec, kind, url, deps):
  headers = undefined
  if spec.dialect is 'socrata' and deps.appToken is a non-empty string
     and new URL(url).host equals new URL(spec.endpoint).host:
       headers = { 'X-App-Token': deps.appToken }
  return guardedJson(url, deps, timeoutFor(spec, kind), headers)
```

`readJson` holds the one `guardedJson(` call in `feed.ts`. Every query function passes its `RequestKind`, so no call site chooses a timeout.

The shared field list stays in `feed.ts`, so no dialect picks its own columns (C27):

```text
candidateFields(spec) -> string[]    // in this order, each name once:
  addressField, the part fields in declaredParts order, the row-field date field,
  cityField, zipField
```

Without `zipField` the list equals the 0.4.0 list. The dialect request builders take the list as an argument.

The dialect contract, written once in `feed.ts` and satisfied by both files (`import type`, no runtime cycle):

```ts
export interface Dialect {
  candidateUrl(spec: SourceSpec, where: string, fields: readonly string[], limit: number): string;
  readCandidates(body: unknown, fields: readonly string[], limit: number): FeedOutcome;
  groupedUrl(spec: SourceSpec, fields: readonly string[], cap: number): string;
  readGroups(body: unknown, fields: readonly string[]): GroupedRead;
  countUrl(spec: SourceSpec, where: string | undefined): string;
  readCount(body: unknown): CountOutcome;
  addressAtUrl(spec: SourceSpec, index: number, where: string): string;
  readAddressAt(spec: SourceSpec, body: unknown): AddressOutcome;
  recordDateUrl(spec: SourceSpec): string;
  readRecordDate(body: unknown): LayerDateOutcome;
}

export type GroupedRead =
  | { kind: 'rows'; rows: Record<string, unknown>[]; serverCut: boolean }
  | { kind: 'error' }
  | { kind: 'failed'; reason: FeedFailReason };
```

`serverCut` is ArcGIS's `exceededTransferLimit === true`. It is always `false` for Socrata. `feed.ts` decides truncation in one place: `serverCut || rows.length > groupCap(spec)`. The grouped, count and address functions keep their exported names and outcome shapes. `AddressOutcome` gains `zip: string | null` on its `address` kind, which is `null` for ArcGIS.

`readFeedReply(body, spec?)` keeps its name and gains an optional second argument. With no spec it reads as ArcGIS, so every existing caller and test is unchanged. `queryCandidates` calls `read(body, spec)`, and the default `read` picks the dialect's reader. `lookup.ts` keeps passing `readFeedReply`.

`feed.ts` re-exports `OBJECT_ID_FIELD` from `dialects/arcgis.ts`.

### `src/dialects/arcgis.ts`

Today's code, moved: `queryUrl`, `hasErrorObject`, `attributesOf`, `OBJECT_ID_FIELD`, the `f=json` requests, `outStatistics`, `returnCountOnly`, `resultOffset` and the `editingInfo.dataLastEditDate` read. The only edits are the function signatures above and `MATCH_ALL` in place of the literal `'1=1'`. The request text is the same string byte for byte, and a metamorphic test (Property 15) holds a copy of the 0.4.0 builders as the reference.

### `src/dialects/socrata.ts`

Every request is `GET <endpoint>?<params>`, built with `URLSearchParams`, so visitor-influenced text is always encoded and cannot add a parameter (C20, C40).

| Request | Parameters (nothing else is sent) |
|---|---|
| Candidates | `$select` = the field list joined by commas, `$where` = the where text, `$limit` = 6 |
| Grouped | `$select` = `<fields>,count(*) as n`, `$group` = fields, `$order` = fields, `$limit` = `cap + 1`. `$where` is never sent. |
| Count | `$select` = `count(*) as n`, and `$where` only when the text is not `MATCH_ALL` |
| Address at | `$select` = address field then ZIP field when declared, `$where` when not `MATCH_ALL`, `$order` = `:id`, `$offset` = index, `$limit` = 1 |
| Record date | `GET` of `new URL('/api/views/<id>.json', spec.endpoint)`, no parameters. `<id>` is the dataset id from the endpoint path. |

Socrata returns 1,000 rows when `$limit` is absent, so no row-returning request leaves without `$limit`. The grouped `$limit` is one above the cap, so a list that is exactly cap long is complete and a longer list is visibly too long.

```text
completeRow(raw, fields):                 // the one reply rule for rows and groups
  out = {}
  for f in fields: out[f] = Object.hasOwn(raw, f) ? raw[f] : null
  return out                              // undeclared keys are dropped (C27)

readTextCount(value) -> number | null     // the one count reader
  if typeof value is not 'string'                   -> null
  if not /^(0|[1-9][0-9]*)$/.test(value)            -> null
  n = Number(value)
  return Number.isSafeInteger(n) ? n : null

readCandidates(body, fields, limit):
  if body is not an array                           -> failed bad-shape
  if any element is not a plain object              -> failed bad-shape
  if body.length >= limit                           -> incomplete
  return rows: body.map(row => completeRow(row, fields))

readGroups(body, fields):
  if body is not an array of plain objects          -> failed bad-shape
  rows = body.map(row => ({ ...completeRow(row, fields), n: readTextCount(row.n) }))
  return { kind: 'rows', rows, serverCut: false }

readCount(body):
  if body is not an array of exactly one plain object -> failed bad-shape
  if that object has no own key 'n'                   -> failed bad-shape
  n = readTextCount(object.n)
  return n === null ? bad-count : count n

readAddressAt(spec, body):
  if body is not an array of plain objects            -> failed bad-shape
  if empty                                            -> none
  first = body[0]
  return address: text or null, zip: text or null (zip only when spec.zipField is declared)

readRecordDate(body):
  return value: isObject(body) ? body.rowsUpdatedAt : undefined
```

A group whose `n` is not a valid text count carries `n: null`. The census (`checkCount`) and the Crosscheck (`summarizeGroups`) already refuse a non-number `n` as `bad-count`, so a malformed count never becomes a total and no new consumer code is needed. A Socrata reply is never an "error object", so `readCandidates`, `readGroups` and `readCount` never return `error`. A failing status is already `http-status` from the transport, which `lookup` maps to `source-unavailable`.

### `src/confirm.ts`

```ts
export type ZipCheck = 'not-declared' | 'same' | 'differs' | 'unusable';
export function checkZip(spec: SourceSpec, row: FeedRow, zip: string): ZipCheck;
export function rowQuery(spec: SourceSpec, address: string, zip: string): string;
```

```text
checkZip(spec, row, zip):
  if spec.zipField is undefined     -> 'not-declared'
  raw = row[spec.zipField]
  if raw is not a string            -> 'unusable'
  trimmed = trimEdges(raw)
  if trimmed is ""                  -> 'unusable'
  trimmed === zip ? 'same' : 'differs'

rowQuery(spec, address, zip):
  parts = [address]
  if spec.locality.city is defined: parts.push(spec.locality.city)
  parts.push(spec.locality.state + " " + zip)
  return parts.join(", ")
```

With a city, `rowQuery` returns exactly the 0.4.0 text `address, city, state zip`. Without one it returns `address, state zip` (Requirement 10.7).

`confirmCandidates` runs `checkTown` and `checkZip` before the row's Geocoder call:

| Town result | ZIP result | What happens to the row |
|---|---|---|
| `differs` | any | Dropped. No Geocoder call. |
| any | `differs` | Dropped. No Geocoder call. |
| `unusable` | any other | Unconfirmed. No Geocoder call. |
| any other | `unusable` | Unconfirmed. No Geocoder call. |
| `same` or `not-declared` | `same` or `not-declared` | The existing address check: one Geocoder match equal to the visitor's matched address. |

A proven difference wins over an unusable value, because a row from another ZIP is not the home. An unconfirmed row still feeds `unconfirmedIsMoreSevere`, as an unconfirmed address does today. A spec with neither field behaves as in 0.4.0, because both checks return `not-declared`. The source's filter only narrows. The match is decided here, on our own normalization (C9). The Geocoder call uses `rowQuery`, and the recorder calls the same function.

### `src/asof.ts`

```ts
export function asOfFromValue(value: unknown, basis: 'record date' | 'layer last edited' | 'dataset last updated'): AsOf;
export async function layerEditAsOf(spec: SourceSpec, deps: Deps): Promise<AsOf>;
```

```text
layerEditAsOf(spec, deps):                        // never throws
  try:
    outcome = queryLayerEditDate(spec, deps)
    if outcome.kind is not 'value'                -> 'date unavailable'
    if spec.dialect is 'arcgis'                   -> asOfFromValue(outcome.value, 'layer last edited')
    seconds = outcome.value
    if seconds is not a whole number              -> 'date unavailable'
    if seconds < DATE_MIN / 1000 or > DATE_MAX / 1000 -> 'date unavailable'
    return asOfFromValue(seconds * 1000, 'dataset last updated')
  catch -> 'date unavailable'
```

`DATE_MIN` and `DATE_MAX` are the existing millisecond bounds, 2000-01-01 and 2100-01-01 UTC, so the seconds range is 946,684,800 to 4,102,444,800 with both ends included. A value in milliseconds is far above the upper bound and reads as unavailable. Text, a fraction, `NaN`, `null` and a missing value are not whole numbers. The `Date` is made in `asof.ts` only, with `toISOString`, so the local time zone never matters, and nothing reads `deps.now` (C5). `asOfFromValue` already refuses day text unless the basis is `record date`. `lookup.ts` is unchanged, so the read still runs only after an answer exists and inside `layerEditAsOf`'s own `catch`. A failed or slow read keeps the answer with `date unavailable`.

### `src/sample.ts`

```ts
export function sampleInput(spec: SourceSpec, row: { address: string | null; zip: string | null }): string | null;
```

```text
sampleInput(spec, row):
  address = row.address ?? ""
  if spec.zipField is declared:
    if row.zip is not text or is empty after trimEdges -> null     // unresolved
    return address + ", " + spec.locality.state + " " + row.zip
  if spec.locality.city is undefined -> null
  return address + ", " + spec.locality.city + ", " + spec.locality.state       // the 0.4.0 text
```

When `sampleInput` returns `null`, `runSample` counts the row in a new `unresolved` total and does not call `lookup`. `SampleSummary` gains `unresolved: number`. `formatSummary` gains an optional fourth number and prints an `unresolved: <n>` line only when it is above 0, so the output for every existing city is unchanged. The typed text lives in a local variable and is never printed or stored (C40).

### `scripts/appToken.ts` (new)

```ts
export function depsFromEnv(env: Readonly<Record<string, string | undefined>>): Deps;
```

Returns `{ appToken }` when `SOCRATA_APP_TOKEN` is a non-empty string, and `{}` otherwise. It never prints. Each script's entry point calls `main(argv, io, depsFromEnv(process.env))`. `main` signatures are unchanged, so tests keep passing their own `Deps`.

### `scripts/crosscheck.ts`

`summarizeGroups` replaces `groups.length > MAX_GROUPS` with `groups.length > groupCap(spec)` and deletes its local constant. Nothing else changes. `queryPartGroups` already returns `truncated` above the cap, so the live path and the summary agree.

### `scripts/record-fixtures.ts`

The `BUILDINGS` table gains `nys` with the same stored-apart pieces as the other keys: house number `65`, street `Niagara`, the typed street text and the tail `Buffalo, NY 14202`. The step that confirms each kept candidate row calls `rowQuery(spec, address, home.zip)`, so a spec with no city gets `address, NY 14202`. The layer file for `nys` holds only `id`, `name` and `rowsUpdatedAt` from the dataset's view metadata, never its columns or column samples. The abort rule, the one-key output folder and the no-top-level-manifest rule are unchanged (Requirement 15.4 to 15.7).

## Data Models

### The `nys` spec

The file is copied, not written here. These are the values it must carry (Requirement 13.4), shown so a reviewer can see the shape:

```json
{
  "key": "nys",
  "dialect": "socrata",
  "endpoint": "https://health.data.ny.gov/resource/j63k-4n92.json",
  "locality": { "state": "NY" },
  "addressField": "street_address",
  "addressPattern": "prefix",
  "zipField": "zip_code",
  "timeoutMs": 30000,
  "groupTimeoutMs": 120000,
  "asOf": { "kind": "layer-edit" },
  "wholeLine": { "field": "sl_category", "classMap": { "...": "20 keys" } },
  "utilitySide": { "raiseOnly": [ { "field": "current_public_side_sl", "classMap": { "...": "160 keys" } } ] },
  "homeSide": { "raiseOnly": [ { "field": "customer_sl_material", "classMap": { "...": "243 keys" } } ] }
}
```

The copied file wins over this sketch. The spec declares no `cityField` and no `exclude`. The Socrata exclusion text measured on 22 November used a made-up exclusion to test the engine and is not part of the spec.

### Socrata fields by request

| Request | Columns named | Computed columns |
|---|---|---|
| Candidates | `street_address`, `sl_category`, `current_public_side_sl`, `customer_sl_material`, `zip_code` | none |
| Grouped (census) | `sl_category` | `count(*) as n` |
| Grouped (Crosscheck) | `sl_category`, `current_public_side_sl`, `customer_sl_material` | `count(*) as n` |
| Count | none | `count(*) as n` |
| Address at | `street_address`, `zip_code` | none |
| Record date | none | none |

`$order=:id` on the address read is the one system name used, to give a stable position for the sample. It is never selected, so no row data arrives under it.

### Outcome types

All existing outcome types keep their shape. The one addition is `zip: string | null` on `AddressOutcome`'s `address` kind. `NonAnswer` still has the single property `state`, so no class can ride along with a failure (C3).

### Timeouts and caps

| Value | arcgis | socrata (nys) |
|---|---|---|
| Candidate, count, address, record-date timeout | `timeoutMs` or 10,000 | 30,000 |
| Grouped timeout | `groupTimeoutMs`, else `timeoutMs`, else 10,000 | 120,000 |
| Geocoder timeout | 10,000 | 10,000 |
| Group cap | 1,000 | 5,000 |
| Candidate limit | 6 | 6 |

The transport's 1 MiB body cap does not change. A grouped reply near 5,000 groups could reach it, and the result is a `transport-limit` failure and no totals, never a partial total (C21). The NYS Crosscheck has 1,150 groups, well below that.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Reflection after the prework. The three round-trip criteria (1.7, 8.8, 11.10) are one property. The `zipField`, city and dialect validator rules are one property, and the `groupTimeoutMs` range is another because its input space is numbers, not identifiers. The Socrata request criteria for candidates (2.1 to 2.4, 7.1, 7.2, 9.3) share one parse-the-URL test. The "declared columns only" criterion 7.4 is checked inside each request property instead of as a separate one. Criteria 3.3, 3.5, 3.6 and 3.7 are one cap property. Criteria 3.8 and 4.2 to 4.6 are one text count property. Criterion 19.2 follows from 2.6, so it joins Property 7. Criteria for the registry, hash pin, recorder, replay, scripts, `.env.example`, version and live runs are examples, smoke or integration checks and are in the Testing Strategy.

### Property 1: Only a reviewed Socrata endpoint is accepted

For any text used as the `endpoint` of a Socrata spec, the validator accepts it exactly when it is `https://<host>/resource/<id>.json` with `<id>` four lower-case letters or digits, a hyphen and four more. For any valid endpoint changed by one of: an upper-case id letter, a wrong id length, a missing hyphen, a query string, a fragment, a port, a user name, an extra path segment, or a scheme other than `https`, the validator throws a `SpecError` naming the path `endpoint`. The same endpoint text is not held to this rule for an ArcGIS spec.

**Validates: Requirements 1.3, 1.4, 1.5, 1.6**

### Property 2: Dialect, `zipField` and `locality.city` rules

For any spec text, the validator accepts the `dialect` only when it is `arcgis` or `socrata`, and otherwise throws a `SpecError` naming `dialect`. For any `zipField` value, the spec is accepted only when the value is a plain identifier, and otherwise rejected with the path `zipField`. For any spec in which `zipField` repeats the name of another declared field, the validator throws an error that names the field and the paths of its first two uses. For any spec with `zipField`, a missing `locality.city` is accepted. For any spec without `zipField`, a missing `locality.city` is rejected with the path `locality.city`.

**Validates: Requirements 1.1, 1.2, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7**

### Property 3: `groupTimeoutMs` is a whole number from 1,000 to 120,000

For any value of any type, a spec that declares it as `groupTimeoutMs` is accepted exactly when it is a whole number from 1,000 to 120,000, both ends included. Any other value, including 999, 120,001, 1.5, text, a negative number, `NaN`, `Infinity`, `null` and a boolean, throws a `SpecError` naming `groupTimeoutMs`. A repeat of the field's name elsewhere never counts as a duplicate, and the value is never compared with `timeoutMs`.

**Validates: Requirements 11.1, 11.2, 11.3, 11.8**

### Property 4: Spec round trip

For any valid spec of either dialect, including specs with `zipField`, with `groupTimeoutMs`, and with no `locality.city`, parsing the JSON text, serializing the result and parsing it again produces a spec deeply equal to the first parse.

**Validates: Requirements 1.7, 8.8, 11.10**

### Property 5: One where builder, and the ZIP only as a quoted value

For any home key, any spec and any ZIP text, including texts with an apostrophe, `%`, `_`, `--`, `' OR 1=1` and Unicode quotes, `buildCandidateWhere` returns either `null`, or the text that the spec without `zipField` would give followed by exactly ` AND <zipField> = ` and the `quoteLiteral` form of the ZIP. It returns `null` whenever `quoteLiteral` refuses the ZIP, and then `lookup` sends no candidate request and returns `no-exact-match`. For a spec without `zipField` the text equals the 0.4.0 text. The same text is the `where` that both dialects receive: the where text in a Socrata `$where` equals the text in an ArcGIS `where` for the same inputs.

**Validates: Requirements 2.3, 2.10, 9.1, 9.2, 9.5, 9.6, 9.7**

### Property 6: Socrata candidate request carries only declared columns

For any valid Socrata spec and any where text, the candidate request is a `GET` to the spec's endpoint with exactly the parameters `$select`, `$where` and `$limit`. `$select` equals the shared field list, with `zipField` after `cityField` when `cityField` is declared. Decoding `$where` returns the input text unchanged. `$limit` is 6. Every column name in `$select` is a name the spec declares, and no location point or computed column appears.

**Validates: Requirements 2.1, 2.2, 2.3, 2.4, 7.1, 7.2, 7.4, 9.3**

### Property 7: Socrata candidate replies are complete, incomplete or a named failure

For any JSON body, the Socrata candidate reader returns the rows when the body is an array of objects with fewer than 6 elements. It returns `incomplete` when the array has 6 or more elements. It returns a `bad-shape` failure when the body is not an array or any element is not an object. Where it returns rows, every declared field is present in every row, a field the reply omitted is `null`, and no undeclared key is present. When the result is `incomplete`, `lookup` returns `could-not-confirm-unique-match` and no class.

**Validates: Requirements 2.5, 2.6, 2.7, 2.9, 19.2**

### Property 8: A missing class field never reads milder than unknown

For any NYS-shaped row and any subset of its declared class fields omitted from the reply, the completed row holds `null` for each omitted field, the classifier reads each of those fields as `unknown`, and when `sl_category` is omitted the overall class is `unknown` or more severe and never `non-lead`. The side shows the omitted field as blank.

**Validates: Requirements 3.9, 14.3**

### Property 9: Socrata grouped request always carries a limit

For any valid Socrata spec and any list of its declared part fields, the grouped request has exactly the parameters `$select`, `$group`, `$order` and `$limit`. `$select` equals the fields in declared order followed by `,count(*) as n`. `$group` and `$order` equal the fields in the same order. `$limit` equals the group cap plus one. There is no `$where`. Every column name is a name the spec declares.

**Validates: Requirements 3.1, 3.2, 7.4**

### Property 10: The group cap decides complete or truncated

For any spec and any list of group rows of length 0 to cap plus 2, the grouped outcome is `truncated` exactly when the list is longer than `groupCap(spec)`, which is 1,000 for ArcGIS and 5,000 for Socrata, and otherwise `groups`. For ArcGIS a reply with `exceededTransferLimit` set is also `truncated`. For any Socrata group row, every declared group key the row omits is `null` in the result.

**Validates: Requirements 3.3, 3.5, 3.6, 3.7, 3.9**

### Property 11: A Socrata text count is accepted only in canonical form

For any whole number `n` from 0 to the largest safe integer, `readTextCount(String(n))` returns `n`. For any text that is not the decimal form of a non-negative safe integer, including the empty text, a sign, a leading zero, a decimal point, an exponent, padding, and a value above the safe integer range, it returns `null`. For any value that is not text, including a JSON number, `null`, a boolean, an object and an array, it returns `null`. A group whose `n` reads `null` is refused as `bad-count` by the census and the Crosscheck.

**Validates: Requirements 3.8, 4.2, 4.3, 4.6**

### Property 12: Socrata count request and reply

For any valid Socrata spec and any where text, the count request has `$select=count(*) as n` and no other parameter except `$where`, which is present exactly when the text is not match-all. For any reply body, the count reader returns a count only when the body is an array of exactly one object with an `n` key whose value is a valid text count. A reply with no `n` key, more than one row, or a body that is not an array is a named failure, and no count is returned.

**Validates: Requirements 4.1, 4.4**

### Property 13: Socrata sample read by position

For any valid Socrata spec and any index, the address read has `$select` equal to the address field, followed by the ZIP field when the spec declares one, and nothing else. It has `$order=:id`, `$offset` equal to the index and `$limit=1`. `$where` is present exactly when the sample filter is not match-all.

**Validates: Requirements 5.1, 5.2, 5.3, 7.4**

### Property 14: The sample types the row's own ZIP

For any address text and any row ZIP value, `sampleInput` for a spec with `zipField` returns `<address>, <state> <ZIP>` when the ZIP is non-empty text, and `null` when the ZIP is not text or is empty after trimming, and then `lookup` is not called for that row. For a spec without `zipField` it returns the 0.4.0 text `<address>, <city>, <state>`.

**Validates: Requirements 5.4, 5.5, 5.6**

### Property 15: ArcGIS requests are unchanged

For any ArcGIS spec, where text, field list, index and group field list, every request URL built by `dialects/arcgis.ts` equals the URL built by a copy of the 0.4.0 builders held in the test, and every reply reader gives the same outcome as the 0.4.0 reader for any reply body. The candidate field list for a spec without `zipField` equals the 0.4.0 list.

**Validates: Requirements 4.5, 5.7, 9.6, 20.7**

### Property 16: The dataset date is the UTC day of its epoch seconds

For any whole number of epoch seconds from 946,684,800 to 4,102,444,800, both ends included, the Socrata date read returns `{ date, basis: 'dataset last updated' }` where `date` is the UTC day of that instant, whatever the local time zone and whatever `deps.now` returns. For any other value, including epoch milliseconds, text, a value outside the range, a fraction, `NaN`, `null` and a missing value, it returns `date unavailable`.

**Validates: Requirements 6.2, 6.3, 6.6, 6.8**

### Property 17: The ZIP check matches only the trimmed visitor ZIP

For any row value of any type and any visitor ZIP, `checkZip` returns `same` exactly when the value is text whose form trimmed of space, tab, CR and LF equals the visitor ZIP. It returns `unusable` when the value is not text or is empty after trimming, and `differs` otherwise. Padding the value with any of the four trim characters never changes the result. A spec without `zipField` returns `not-declared`.

**Validates: Requirements 10.1, 10.2, 10.3, 10.10**

### Property 18: A row from another ZIP never reaches a class

For any set of candidate rows with mixed ZIPs returned by the source, `lookup` calls the Geocoder only for rows whose ZIP is `same` (and whose town is `same` or not declared), never counts a `differs` row in `recordCount`, and never takes its class. A `differs` row is neither kept nor unconfirmed. An `unusable` row is unconfirmed and costs no Geocoder call. When the same street address exists in two ZIPs and both rows come back, the answer is built from the row with the visitor's ZIP only. When a spec declares both `zipField` and `cityField`, a row is kept only when both checks pass.

**Validates: Requirements 10.2, 10.3, 10.4, 10.5, 10.6, 10.9, 18.4, 18.5**

### Property 19: The Geocoder text for a kept row

For any address text, ZIP and spec, `rowQuery` returns `<address>, <city>, <state> <ZIP>` when the spec declares `locality.city`, and `<address>, <state> <ZIP>` when it does not.

**Validates: Requirements 10.7, 10.8**

### Property 20: Each request uses its own timeout

For any spec with or without `timeoutMs` and `groupTimeoutMs`, `timeoutFor(spec, 'group')` returns `groupTimeoutMs` when declared, otherwise `timeoutMs`, otherwise 10,000. For every other kind it returns `timeoutMs` when declared and 10,000 otherwise, and never `groupTimeoutMs`. For any spec and any transport that never settles, each feed call sets its timer to that value, and each Geocoder call sets 10,000. The tests run on fake timers, so none waits for a real timeout.

**Validates: Requirements 11.4, 11.5, 11.6, 11.7, 18.7, 18.8**

### Property 21: The token reaches only the spec's own Socrata host

For any token text and any run of requests (lookup, census, count, sample read, record-date read, Crosscheck, with redirects scripted to the same host and to another host), the captured requests satisfy all of these. The token appears only as the value of the `X-App-Token` header. That header is present only on requests to the Spec's own Socrata host. No Geocoder request and no ArcGIS request carries it. No captured URL, error value, log line or script output contains it. A redirect to another host is refused with no second request sent. Without a token no request carries the header.

**Validates: Requirements 12.2, 12.3, 12.4, 12.5, 12.9, 12.10, 18.9, 18.10**

## Invariant Table

| Invariant | Upheld by | Proved by |
|---|---|---|
| C1. Non-lead only from a listed whole value | `src/classify.ts`: `readValue` (private) and `classifyRecord`. `src/dialects/socrata.ts`: `completeRow` makes a missing key `null`, never a value. The NYS class maps are data in `sources/nys.json`, pinned by hash. | `test/reader.property.test.ts`; `test/classify.property.test.ts`; Property 8 in `test/lookup.missing.property.test.ts`; `test/specs.test.ts` (hash pin, 20, 160 and 243 keys, curly quote and circled i examples) |
| C3. Every failure is a non-answer with no class | `src/lookup.ts`: `nonAnswer` and the outer `catch`. `src/feed.ts`: outcome types carry no class. `src/asof.ts`: `layerEditAsOf` own `catch`. `src/census.ts`: `CensusError`. | `test/lookup.failures.property.test.ts`; `test/lookup.timeout.property.test.ts` (extended to Socrata faults: HTTP 400, timeout, bad shape); `test/asof.socrata.property.test.ts` (Property 16, failed read keeps the answer) |
| C5. The record's own date, never our fetch time | `src/asof.ts`: `layerEditAsOf` and `asOfFromValue`, the only place a `Date` is made. The basis text names the dataset's own update. | Property 16 in `test/asof.socrata.property.test.ts` (sentinel `deps.now`, several time zones); `test/asof.test.ts`; `test/scan.test.ts` (no `Date` outside `asof.ts`, no clock read in it) |
| C7. One home or no answer | `src/confirm.ts`: `checkZip`, `checkTown`, `confirmCandidates`, `unconfirmedIsMoreSevere`. `src/dialects/socrata.ts`: `readCandidates` returns `incomplete` at 6 rows. | Properties 7, 17 and 18 in `test/lookup.zip.property.test.ts` and `test/dialect.socrata.property.test.ts`; `test/lookup.localmatch.property.test.ts`; `test/lookup.unconfirmed.property.test.ts`; the two-ZIP example in `test/lookup.test.ts` |
| C9. The source's filter only narrows | `src/confirm.ts`: `checkZip` and `checkTown` decide locally on our own normalization, then the Geocoder match decides. | Property 18 (rows the source should have filtered are returned by the fake and dropped); `test/lookup.localmatch.property.test.ts` |
| C20. Visitor text reaches a query only as a quoted value | `src/quote.ts`: `quoteLiteral`. `src/where.ts`: `buildCandidateWhere` (street, number, town, ZIP). `src/dialects/socrata.ts` and `arcgis.ts`: `URLSearchParams` for every parameter. `src/spec.ts`: identifier and endpoint checks. | Property 5 in `test/where.zip.property.test.ts`; Property 6 (the `$where` decodes to the input unchanged); `test/quote.property.test.ts`; Properties 1 and 2 in `test/spec.socrata.property.test.ts` |
| C21. Every query and response is bounded | `src/net.ts`: `guardedJson` timeout, 1 MiB cap, same-host redirect rule, certificate checks. `src/feed.ts`: `timeoutFor`, `groupCap`, `CANDIDATE_LIMIT`. `src/dialects/socrata.ts`: `$limit` on every row-returning request (6, cap plus 1, 1). `src/spec.ts`: timeout ranges. | Properties 6, 9, 10, 12, 13 and 20; `test/net.property.test.ts`; `test/census.property.test.ts` (1,001, 5,001 and 1,150 group examples); the existing scan rule for one `guardedJson(` in `feed.ts` |
| C27. Only declared columns are requested and returned | `src/feed.ts`: `candidateFields`, the one field list. `src/dialects/socrata.ts`: `completeRow` drops undeclared keys. `src/answer.ts` is unchanged and returns the one matched record. | Properties 6, 9 and 13 (every named column is declared); Property 7 (no undeclared key in a row); `test/answer.property.test.ts` |
| C40. No address in a log, a file or a URL; no token anywhere it should not be | `src/net.ts`: errors hold a reason code only. `src/feed.ts`: the token goes in a header, never a URL. `scripts/*`: print failure kinds only. `src/sample.ts`: the typed text stays in one local variable. | Property 21 in `test/token.property.test.ts`; `test/privacy.test.ts` (fixed list gains "65" and "niagara" for the `nys` folder); `test/scripts.test.ts`; `test/scan.test.ts` |

## Error Handling

Every failure is a named non-answer or a named error with no class in it. Each row below is the behavior, and no row supplies a default class (C3).

| Situation | Result |
|---|---|
| Visitor ZIP missing from the Geocoder | `splitMatched` returns `null`, `lookup` returns `source-unavailable`, no candidate request |
| `quoteLiteral` refuses street, number, town or ZIP | `buildCandidateWhere` returns `null`, `no-exact-match`, no request |
| Socrata HTTP 400 or any failing status | `http-status` from the transport, `source-unavailable` |
| Socrata candidate reply not an array, or an element not an object | `bad-shape`, `source-unavailable` |
| Six or more candidate rows | `incomplete`, `could-not-confirm-unique-match` |
| A row ZIP of another value | Row dropped. If none remain, `no-exact-match` |
| A row ZIP missing, empty or not text | Row unconfirmed. If it reads more severe than the kept rows, `could-not-confirm-unique-match` |
| Socrata count text not canonical | `bad-count`. The census throws `bad-count`. The sample throws `SampleError('bad-count')`. |
| Count reply without `n`, with more than one row, or not an array | Named failure, no count |
| Grouped reply with more groups than `groupCap(spec)` | `truncated`. The census throws `too-many-groups`. The Crosscheck prints `error: too-many-groups` and no totals. |
| Grouped query times out | `timeout` reason. The census throws `transport-limit`. The Crosscheck prints `error: transport-limit` and no totals. |
| Grouped reply too large for the 1 MiB cap | `too-large` reason, same result as a timeout |
| Record-date read fails, times out or holds an unusable value | The answer is kept, `asOf` is `date unavailable` |
| Spec file fails validation | `register` throws at import, so a bad spec is never served |
| Sample row ZIP missing or empty | The row is counted as `unresolved`, with no lookup |
| `cityField` declared and no `locality.city` for the sample | `buildSampleWhere` returns `null`, `SampleError('bad-spec')` |
| Token that `fetch` rejects as a header value | `network` reason, no token text in any error |
| Redirect to another host | `redirect-host`, no second request, token not sent |

Error values carry a reason code and nothing else. Scripts print kinds only (C40).

## Testing Strategy

### Why property tests apply

The new work is mostly pure functions with a large input space: the validator, the where builder, the request builders, the reply readers, the text count reader, the ZIP check, `timeoutFor` and the date rule. These are the cases property tests suit. The registry, hash pin, recorder, replay, scripts, `.env.example`, version stamp and live runs are examples, smoke checks or integration checks.

### Library and configuration

The tests use `vitest` and `fast-check`, which the package already has. Nothing is written from scratch. Every property test uses `RUNS_HEAVY` (1,000 runs), and the scan test already fails any `numRuns` below 1,000. Each test carries a comment tag in the form `Feature: socrata-nys, Property <n>: <title>`. Each property is one property test. Every new test file opens with a comment of at most three lines that says what it does not cover.

### New and changed test files

| File | Covers |
|---|---|
| `test/spec.socrata.property.test.ts` (new) | Properties 1, 2, 3, 4 |
| `test/where.zip.property.test.ts` (new) | Property 5 |
| `test/dialect.socrata.property.test.ts` (new) | Properties 6, 7, 9, 10, 11, 12, 13 |
| `test/dialect.arcgis.property.test.ts` (new) | Property 15, with the 0.4.0 builders copied in as the reference |
| `test/lookup.missing.property.test.ts` (new) | Property 8 |
| `test/lookup.zip.property.test.ts` (new) | Properties 17, 18, 19 |
| `test/sample.zip.property.test.ts` (new) | Property 14 |
| `test/asof.socrata.property.test.ts` (new) | Property 16 and the failed-read example |
| `test/feed.timeout.property.test.ts` (new) | Property 20, on fake timers |
| `test/token.property.test.ts` (new) | Property 21. `test/helpers/fakeFetch.ts` gains a `headers` capture so the test can see each request's header set. |
| `test/specs.test.ts`, `test/index.test.ts` | Eight keys, NYS hash pin, 20, 160 and 243 class map keys |
| `test/cities.replay.test.ts`, `test/recorder.test.ts`, `test/recorder.property.test.ts`, `test/privacy.test.ts`, `test/scripts.test.ts` | `nys` added to each list |
| `test/census.test.ts`, `test/census.property.test.ts`, `test/crosscheck.test.ts` | Group count examples at 1,001 ArcGIS, 5,001 Socrata and 1,150 Socrata for the census, the side-only census and the Crosscheck |
| `test/package.test.ts`, `test/census.test.ts`, `test/census.property.test.ts`, `test/bundle.test.ts` | Version 0.4.0 becomes 0.5.0 |

### Edits to `test/scan.test.ts`

The scan test encodes 0.4.0 assumptions, and these edits are needed:

- Load `src/dialects` as well as `src`, so both new files are scanned.
- Remove `Socrata` from the forbidden word list. The words CKAN, Pittsburgh and the others stay. The acronym list stays.
- The check for `` `${spec.endpoint}/query?` `` moves to `src/dialects/arcgis.ts`.
- Add: the dialect files do not import `net.ts` and do not call `guardedJson`. Both export the same ten function names.
- Add: `groupCap(` and `timeoutFor(` are each defined once, in `feed.ts`. `groupTimeoutMs` is read only in `feed.ts` and `spec.ts`. `MAX_GROUPS` is not read in `scripts/`.
- Add: the string `x-app-token` (any case) appears only in `src/feed.ts`, and `appToken` is not read in `src/net.ts`.
- The rule that the only absolute URL literal in code is the Geocoder constant stays. The Socrata code builds its URLs with `URL` parts and not a `https://` literal, and `spec.ts` builds its comparison text from `url.protocol`.
- The rule of one `guardedJson(` call in `feed.ts` stays.

### Examples and edge cases

- **Measured text.** An example that the where text `UPPER(street_address) LIKE '65 NIAGARA%' AND zip_code = '14202'` is produced for Buffalo City Hall and appears unchanged in `$where`.
- **Text count.** `"0"` and `"5863097"` are accepted. `""`, `"-1"`, `"01"`, `"1.0"`, `"1e3"`, `" 5"`, `"9007199254740993"` and a JSON number are `bad-count`.
- **Group caps.** 1,001 ArcGIS groups and 5,001 Socrata groups are `too-many-groups` in the census, the side-only census and the Crosscheck. 1,150 Socrata groups pass.
- **Blank group.** A Socrata group row with no `sl_category` is counted under the `""` key, as the NYS census does with its 889,385 blank rows.
- **Two ZIPs.** The same street address in two ZIPs, both returned, answers from the visitor's ZIP only.
- **Record date.** Epoch seconds become the UTC day. Milliseconds, text, an out-of-range value and a missing value give `date unavailable`. A failed view read keeps the answer.
- **Public building replay.** The recorded `nys` lookup returns `unknown`, both sides `Unknown`, and `{ date: "2026-10-06", basis: "dataset last updated" }`. The replay makes no network call. The Niagara Falls Blvd row is never fetched, because the ZIP is in the filter.
- **Census replay.** The recorded `nys` census has basis `city class` and total 5,863,097.
- **Smoke.** `.env.example` holds `SOCRATA_APP_TOKEN=` and no other value. `npm pack -w @aavi/sources` makes version 0.5.0. The package has no runtime dependency.

### Integration (live, Requirement 21)

`npm run build`, `npm test`, the `nys` lookup, census, Crosscheck and a 20-row sample, then the Detroit and six ArcGIS commands, then `npm pack`. The report states what was measured. A Crosscheck result with rows less severe above 0 is treated as a code bug and reported with the count, and no class map is touched.

### Open points for the owner

1. **Count with no filter.** Requirement 4.1 says the count sends `$where=<filter>`. The census total count and the sample total for NYS have no filter, and `1=1` has not been measured in SoQL. This design leaves `$where` out when the text is match-all. If you want `$where=1=1` sent, say so and a measurement should come first.
2. **Sort by `:id`.** Requirement 7.4 says every `$order` name is declared. Requirement 5.1 orders the sample read by `:id`. The design keeps `:id` as the one system name, and Property 13 states it. Deep `$offset` values on a 5.8 million row dataset may be slow. The live 20-row sample measures this.
3. **Unresolved sample rows.** Requirement 5.6 says to count an unusable row "as unresolved" without naming a state in the fixed list. The design adds an `unresolved` total, printed only when above 0.
4. **A field named `n`.** Resolved. Both dialects use the alias `n` for the count, so the validator rejects any declared field name equal to "n" or "N" in both dialects (Requirement 8.9). No current spec has one.
5. **Reply size.** A grouped reply that nears 5,000 groups could pass the 1 MiB transport cap and fail closed with `transport-limit`. NYS has 1,150 groups, so it does not apply today.
6. **Existing tests that count keys.** `index.test.ts` and `specs.test.ts` say "seven" and change to eight in the same task that registers `nys`.
