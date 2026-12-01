# Design Document

## Overview

M7 adds a new workspace package, `apps/web`, and extends `@aavi/sources` so it can answer for any US address instead of one spec at a time. The package gains Census geography on each match, a candidate finder keyed on those codes, a combiner that runs every candidate in parallel and refuses to answer when any of them is silent, an EPA name lookup that never picks a source, a five-row sampler for Check our work, and a shared parser for the Crew App's census lines. `apps/web` wraps all of this in four route handlers behind one guard, one client identity function, and two layers of limits, backed by a small hosted Postgres store that the Crew App writes and the site only reads.

This design resolves the five open points the requirements author flagged, each as its own subsection below: the Census call cap given up to six per-row confirm calls per candidate source, where the 25 second timer lives given the scan test's ban on clocks in three files, whether `application/json` accepts a charset parameter, calling the gate once per logical request rather than per redirect hop, and the exact `scan.test.ts` changes this milestone needs. It also keeps every invariant's own id and wording from `docs/security/threat-model.md` unchanged, naming the file and function that upholds each one.

### Open point 1: sizing the Census call cap

Before M7, one `lookupAddress` call makes one Census call for the typed address, then up to `CANDIDATE_LIMIT` (6) confirm calls inside `confirmCandidates`, one per candidate row, for a single spec. After M7, `lookupAddress` still makes one Census call for the typed address, but `lookupAtMatch` now runs once per Candidate_Finder result, and each of those calls `confirmCandidates` independently against the one spec it was given. So one visitor request can cost:

```
1 (address) + candidates.length x up to 6 (per-row confirm)
```

The widest real case is a point where two state-wide sources both list it as a candidate (New York State and, if it is ever added, another state-wide source), each confirming up to 6 rows: `1 + 2 x 6 = 13`. No registered spec today returns more than one candidate for a point outside an overlap case, and C42 forbids overlap between a state source and a city source being decided at run time, so the practical worst case in the current registry is state-plus-city: `1 + 2 x 6 = 13`.

Decision: the `census` label cap is 300 calls per 60 seconds, counted across all clients (Requirement 17.4). Census publishes no rate limit, and ten parallel calls were clean in our measurements. At up to 13 Census calls per lookup, a cap of 120 allowed only about nine full lookups a minute for every visitor together. A cap of 300 allows about 23 full lookups a minute across all clients (300 / 13 is about 23). The per-client limit of 10 lookups per 60 seconds (Requirement 17.2) is unchanged and still bounds any one visitor. The `epa` cap stays at 30 and each Source_Spec key stays at 120. This design keeps `CANDIDATE_LIMIT` at 6 and records the 13-call worst case here so a future reviewer does not need to re-derive it.

### Open point 2: where the 25 second timer lives

`test/scan.test.ts` (`'lookup.ts, confirm.ts and answer.ts contain no Date call'` and `'no file holding lookup, confirm or answer code reads a clock'`) bars `Date`, `performance`, `now`, `hrtime`, `setTimeout` and `setInterval` from those three files. The Time_Budget cannot be started inside `lookupAddress` itself if `lookupAddress` stays in `lookup.ts`.

Decision: `lookupAddress`, `lookupAtMatch` and the Combiner move to a new file, `src/route.ts`, which already holds `candidatesFor` per Requirement 4.1. The Time_Budget timer (`AbortController` plus `setTimeout`) lives in `src/route.ts`, not in `lookup.ts`, `confirm.ts` or `answer.ts`. `lookup.ts` keeps `matchAddress` and the single-spec `lookup` function exactly as they are today (Requirement 2.1, 2.2), untouched by the Time_Budget. `src/route.ts` calls `matchAddress` and `buildAnswer` the same way `lookup.ts`'s own `lookup` does, so `lookupAtMatch` is a thin wrapper: `matchAddress` then `buildAnswer`, with the layer-edit date read folded in the same way `lookup` already does it. This satisfies Requirement 7.3 exactly as written and needs no change to the existing scan rule's file list.

### Open point 3: `application/json` and a charset parameter

Decision: the Guard accepts `application/json` with or without a trailing `charset=utf-8` (case-insensitive, optional whitespace around the semicolon), and refuses every other content type, including `application/json` with any other parameter or a different charset. The check parses the header as `type/subtype` plus an optional `; charset=value` pair rather than a plain string equality, because browsers and some tooling send `application/json; charset=UTF-8` for a `fetch` call with an explicit `Content-Type` header. A charset value other than `utf-8` (case-insensitive) is refused, since the Guard always reads the body as UTF-8 before parsing it as JSON (Requirement 15.6).

### Open point 4: the gate called once per logical request

Requirement 7.5 says the Lookup_Engine calls `beforeRequest` before every upstream request. `guardedFetch` (`src/net.ts`) already follows redirects internally inside one call, up to `MAX_REDIRECTS`, and a redirect to a different host is refused before any gate check would matter (C22). The gate call happens once, in the function that decides to make the call at all (`src/route.ts` for Census and EPA, `src/feed.ts`'s `readJson` for a city source), before that function invokes `guardedFetch` or `guardedJson`. A redirect followed inside `guardedFetch` is part of the one logical request that was already gated once; it does not re-enter the gate, because `guardedFetch` has no reference to `deps.beforeRequest` and no knowledge of the Gate_Label. This matches the existing shape, where `net.ts` is the only file that calls `fetch` and knows nothing about rate limiting.

### Open point 5: `scan.test.ts` changes for M7

Four changes, each additive to an existing check rather than a new rule:

1. **EPA name, EPA endpoint and water system boundary words.** The existing scan (`'contains no website, database, other-city, EPA boundary or agent code'`) refuses the acronym `EPA`, the phrase "water system boundar(y/ies)" and several city names anywhere in `src` or `scripts`. This check gains one allowance, `src/epa.ts`, the same way it already allows `pittsburghHomes` for the Pittsburgh name. The new file is added to the set of files the word and acronym scan skips entirely, since `src/epa.ts` is the one place this code is meant to live (Requirement 10.10).
2. **Two absolute URLs.** The check `'every fetch call is inside net.ts, and every URL base is GEOCODER_URL or spec.endpoint'` asserts exactly one absolute URL literal in all of `src` and `scripts`, matching the Geocoder constant. It becomes exactly two: the existing Geocoder constant in `src/geocode.ts`, and the new EPA constant in `src/epa.ts`. The assertion changes from a single-element array to a two-element array, one entry per file, matched by the same anchored regex style already used (Requirement 10.2, 10.11).
3. **`Date` allowed in `censusRow.ts`.** The check `'no Date in src outside asof.ts and the census stamp, and no clock read in asof.ts'` allows `src/asof.ts`, `src/census.ts` and `src/types.ts`. It gains `src/censusRow.ts`, because `parseCensusLine` and `parseStoredRow` both validate a `takenAt` timestamp against the current time (Requirement 12.11, 13.9), which needs `Date` for comparison, not for stamping a new value. `Census_Row_Module` holds no database client and no file access (Requirement 13.9), so this allowance does not widen what the module can reach, only what it can read.
4. **Property test run counts.** The existing check `'every numRuns in a property test is RUNS_HEAVY'` already requires every `numRuns` in a `*.property.test.ts` file to be `RUNS_HEAVY` (1,000) or a literal number of at least 1,000. Every new property test this spec adds (Requirement 29.1 to 29.4) follows that existing rule with no change to the scan itself: `numRuns: RUNS_HEAVY` imported from `test/helpers/propertyConfig.ts`, the same helper the existing property tests use.

## Architecture

```mermaid
flowchart TD
  subgraph sources["@aavi/sources (0.10.0)"]
    geocode["geocode.ts: geocode() + Geo_Codes, Point"]
    route["route.ts: candidatesFor, lookupAtMatch, lookupAddress, Combiner, Time_Budget"]
    epa["epa.ts: epaSystemsAt()"]
    sampler["sample.ts area: checkSample()"]
    censusRow["censusRow.ts: parseCensusLine, parseFieldsLine, dayRows, parseStoredRow, CENSUS_TABLE, FIELDS_TABLE, rowValues"]
    lookupOld["lookup.ts: matchAddress, lookup (unchanged)"]
    confirmOld["confirm.ts: confirmCandidates, rowPasses (unchanged)"]
  end

  subgraph web["apps/web"]
    guardMw["guard: method, Sec-Fetch-Site, Origin, content type, body shape"]
    clientKey["clientKey.ts: one identity from ipAddress()"]
    limiters["limits.ts: Client_Limiter, Source_Limiter via Gate, Fallback_Limiter"]
    lookupRoute["/api/lookup"]
    countRoute["/api/count"]
    citiesRoute["/api/cities"]
    checkRoute["/api/check"]
    db["db: Reader_Role pool, attachDatabasePool"]
  end

  store["Hosted Postgres: sources, census_days, field_days"]
  crew["Crew App (separate repo): census push, Writer_Role"]

  route --> geocode
  route --> lookupOld
  lookupOld --> confirmOld
  lookupRoute --> guardMw --> clientKey --> limiters --> route
  countRoute --> guardMw
  citiesRoute --> guardMw --> db --> store
  checkRoute --> guardMw --> sampler
  countRoute --> route
  route --> epa
  crew --> censusRow
  crew -- "Writer_Role, insert only" --> store
  web -- "Reader_Role, select only" --> store
```

### Request flow for `/api/lookup`

```mermaid
sequenceDiagram
  participant V as Visitor
  participant G as Guard
  participant CL as Client_Limiter
  participant LR as /api/lookup handler
  participant RT as route.ts lookupAddress
  participant C as Census
  participant S1 as Candidate source 1
  participant S2 as Candidate source 2
  V->>G: POST address, confirm
  G->>G: method, Sec-Fetch-Site, Origin, content type, body shape (C44)
  alt refused
    G-->>V: 400/403/405/413/415, no upstream call
  else passed
    G->>CL: Client_Key check
    alt over limit
      CL-->>V: 429, no upstream call
    else under limit
      CL->>LR: continue
      LR->>RT: lookupAddress({address, confirm}, deps with Gate)
      RT->>C: geocode (Gate label census)
      C-->>RT: Geocoder_Match with geo, point
      RT->>RT: candidatesFor(geo, specs)
      par candidates run in parallel, each under Time_Budget
        RT->>S1: lookupAtMatch(spec1, match, deps)
        RT->>S2: lookupAtMatch(spec2, match, deps)
      end
      RT->>RT: Combiner applies rules in order (6.3 to 6.7)
      RT-->>LR: Answer or Non_Answer
      LR-->>V: exact response shape, Cache-Control: no-store
    end
  end
```

## Components and Interfaces

### `src/geocode.ts`

`geocode()` keeps its signature. `GeocoderMatch` gains `geo: GeoCodes | null` and `point: Point | null`. The call now also requests the `Geographies` layers so a second code path does not need a second Census call; this is done by calling the existing locations endpoint for the match plus the one additional request defined by Requirement 1.1, both inside `geocode()`, so callers still see one function call and the Gate records one `census` label use per Requirement 2.2's "once per `lookupAddress` call" rule, satisfied by `route.ts` calling `geocode` exactly once.

```ts
export interface GeoCodes { stateFips: string; countyGeoid: string; placeGeoid: string | null }
export interface Point { lon: number; lat: number }
```

`geo` is set to `null` whenever `States` or `Counties` is missing, empty, or holds more than one entry, or when any code fails its digit-length check (Requirement 1.6, 1.7). `point` is set to `null` whenever `x` or `y` is not a finite number (Requirement 1.8). Neither raw Census object is ever returned to the caller (Requirement 1.9, C25, C27).

### `src/route.ts` (new file)

Holds the Candidate_Finder, the Combiner, the Time_Budget, and `lookupAddress`/`lookupAtMatch`. This is the one new file that may read a clock (`AbortController`, `setTimeout`), keeping `lookup.ts`, `confirm.ts` and `answer.ts` exactly as the scan test requires.

```ts
export function candidatesFor(geo: GeoCodes | null, specs: readonly SourceSpec[]): SourceSpec[];

export async function lookupAtMatch(spec: SourceSpec, match: GeocoderMatch, deps: Deps): Promise<LookupResult>;

export interface LookupAddressInput { address: unknown; confirm?: unknown }

export async function lookupAddress(input: LookupAddressInput, deps: Deps): Promise<LookupResult | NotCoveredResult | CouldNotConfirmUtilityResult>;
```

`candidatesFor` returns specs in registry order (Requirement 4.2), comparing `geo.stateFips` and either `placeGeoids`, `countyGeoids`, or neither, as exact string equality only (C42, Requirement 4.3). A spec is never matched on `placeGeoids` when `geo.placeGeoid` is `null` (Requirement 4.4), and a spec from a different state is never returned (Requirement 4.5).

`lookupAddress` calls `geocode` once (Requirement 5.2), applies the length and confirm checks (Requirement 5.3, 5.4), and resolves the match either by the pre-M7 rule when `confirm` is absent (Requirement 5.5, reusing `matchAddress`'s existing choice logic through a shared helper) or by the canonical-form comparison when `confirm` is present (Requirement 5.6, 5.7). It never sends, returns, or logs `confirm` (Requirement 5.8, C11, C40). When the chosen match's `geo` is `null`, it returns `could-not-confirm-utility` with no source call (Requirement 5.9, C42). When `candidatesFor` returns no candidate, it returns `not-covered` (Requirement 5.10).

The Combiner runs every Candidate's `lookupAtMatch` in parallel (Requirement 6.1) under one Time_Budget of 25 seconds (Requirement 7.1); a Candidate still running when the budget ends is treated as `source-unavailable` (Requirement 7.2). It applies these rules in order (Requirement 6.8):

1. Any Candidate `source-unavailable`, over its Source_Limiter cap, or unfinished at the Time_Budget -> `source-unavailable` (Requirement 6.3, C42, C21).
2. No Candidate unavailable, and any Candidate `could-not-confirm-unique-match` -> `could-not-confirm-unique-match` (Requirement 6.4, C7).
3. No Candidate unavailable or unconfirmed, and two or more Candidates return an answer -> `could-not-confirm-utility` with a Utility_List (Requirement 6.5, C12, C42).
4. Exactly one Candidate returns an answer and every other is a definite non-answer -> that answer, plus `source` set to the spec key (Requirement 6.6).
5. No Candidate answers, none unavailable, none unconfirmed -> `no-exact-match` (Requirement 6.7).

No branch of the Combiner ever attaches a class to a Non_Answer (Requirement 6.9, C3).

### `src/types.ts`

`Deps` gains `beforeRequest?(label: string): Promise<boolean>`. `NonAnswerState` gains `'not-covered'` and `'could-not-confirm-utility'`, neither carrying a class (Requirement 8.1, C3). The `NonAnswer` union gains:

```ts
| { readonly state: 'not-covered'; readonly waterSystems?: readonly WaterSystem[] }
| { readonly state: 'could-not-confirm-utility'; readonly utilities: readonly { name: string; publisherPage: string }[] }
```

`publisherPage` on a `could-not-confirm-utility` result is always a parsed `https` `href` (Requirement 8.4); a spec whose `publisherPage` fails the parse or scheme check makes that whole lookup `source-unavailable` instead (Requirement 8.5), so a visitor is never shown a malformed link (C26).

### `src/epa.ts` (new file)

```ts
export const EPA_WATER_BOUNDARY_URL = 'https://services.arcgis.com/cJ9YHowT8TU7DUyn/arcgis/rest/services/Water_System_Boundaries/FeatureServer/0/query';
export interface WaterSystem { id: string; name: string }
export async function epaSystemsAt(point: Point, deps: Deps): Promise<WaterSystem[] | null>;
```

Builds the geometry from the two finite numbers of `point`, sends `inSR=4326`, `spatialRel=intersects`, `outFields=PWSID,PWS_Name`, `returnGeometry=false`, `f=json` (Requirement 10.3, C10, C43), with its own 8 second timeout. Returns at most 3 entries (Requirement 10.4). Accepts an `id` only matching `^[A-Z]{2}[0-9]{7}$`, strips control characters from `name`, and cuts it at 80 characters (Requirement 10.5, C25, C43). Returns `null` on any failure, timeout, wrong shape, or invalid entry (Requirement 10.6). Never selects a source and never carries a class or a link (Requirement 10.7, C43). `src/route.ts` calls it once, only when the result is `not-covered` and the chosen match's `point` is not `null` (Requirement 10.8, 10.9), and adds `waterSystems` only when it returns entries.

### `src/censusRow.ts` (new file)

```ts
export type RowReason = 'unknown-source' | 'bad-count' | 'bad-version' | 'bad-basis' | 'bad-time' | 'bad-hash' | 'bad-shape' | 'too-long' | 'extra-key';
export function parseCensusLine(text: string): CensusDayRow | RowReason;
export function parseFieldsLine(text: string): FieldsDayRow | RowReason;
export function dayRows(lines: readonly string[]): { census: CensusDayRow[]; fields: FieldsDayRow[] };
export function parseStoredRow(row: unknown): CensusDayRow | FieldsDayRow | RowReason;
export const CENSUS_TABLE: { name: 'census_days'; columns: readonly string[] };
export const FIELDS_TABLE: { name: 'field_days'; columns: readonly string[] };
export function rowValues(row: CensusDayRow | FieldsDayRow): readonly unknown[];
```

One parser used by both the Crew App's census push and this package's own store reader (C8, C48). `parseCensusLine` accepts a success line with exactly `source`, `takenAt`, `version`, `basis`, `total`, `counts`, `rawCounts`, or the 0.1.0 shape without `basis` (Requirement 12.2), and a failure line with exactly `source`, `takenAt`, `failure` (Requirement 12.4). It refuses a line with any key beyond those listed, including `__proto__` (Requirement 12.13), a source key not in the registry (Requirement 12.7, C16), counts that are not whole numbers summing to `total` (Requirement 12.8, C16), a `version` not matching `^[0-9]+\.[0-9]+\.[0-9]+$` (Requirement 12.9, C8, C16), and a `takenAt` more than 10 minutes in the future or before 2026-11-17 (Requirement 12.11, C48). Refusals are fixed `RowReason` codes that never carry line content (Requirement 12.16, C46). `dayRows` keeps, per source and UTC day, the earliest successful line, or the earliest failure line when the day has no success (Requirement 13.1). `parseStoredRow` applies the same rules to a row read back from the Store (Requirement 13.2, C16, C48). The module holds no database client and no file access (Requirement 13.9, C17).

### `scripts/record-fixtures.ts`: `--geocode-only` mode (Requirement 31)

The geocoder now reads the geographies endpoint, so every city's recorded Census fixtures must be re-recorded in the new shape. Detroit is the hard case: the full recorder refuses Detroit, and that refusal stays.

```
npm run record-fixtures -w @aavi/sources -- <key> --geocode-only
```

- The mode re-records only that key's `geocode.json` and its `geocode-candidate-*.json` files, through the geographies endpoint. It writes no other file.
- Detroit is allowed in this mode and in no other. The full recorder still refuses Detroit.
- The fixtures hold public buildings and counts only. No family home's address is recorded.
- An unknown key, or any option other than `--geocode-only`, is refused before any request.

### `apps/web` layout

```
apps/web/
  app/api/lookup/route.ts
  app/api/count/route.ts
  app/api/cities/route.ts
  app/api/check/route.ts
  src/guard.ts
  src/clientKey.ts
  src/limits.ts
  src/response.ts
  db/schema.sql
  db/setup.mjs
  db/attack.mjs
  package.json
```

**`src/guard.ts`**: `runGuard(request): GuardResult`, called first in every handler (Requirement 15.2, C44). Refuses with a fixed `{ state: 'refused', reason }` body and the matching status before any upstream call or Store read (Requirement 15.13). Content-type check accepts `application/json` with an optional `; charset=utf-8` parameter (case-insensitive) as decided in the open points above, and refuses anything else.

**`src/clientKey.ts`**: `clientKey(request): string | null`, built only from `ipAddress(request)` of `@vercel/functions`, parsed with `ipaddr.js` (Requirement 16.1, 16.5, C45). IPv4 stays as is; IPv4-mapped IPv6 folds to IPv4; other IPv6 groups to its `/64` (Requirement 16.2 to 16.4). A missing or unparseable address returns `null`, and the caller refuses with status 400 (Requirement 16.6).

**`src/limits.ts`**: `Client_Limiter` (Upstash `Ratelimit`, sliding window 60 seconds, per-route counts from Requirement 17.2) and the Gate function passed as `deps.beforeRequest`, which checks the `Source_Limiter` (per-label cap, Requirement 17.4) before returning `true`/`false`. Both read from `Redis.fromEnv()` with a 1 second timeout (Requirement 17.6); on timeout or failure, both fall back to the in-memory `Fallback_Limiter` (Requirement 17.7, 17.8), so no route or label is ever left without a limit while the Counter_Store is down.

**`db/schema.sql`**: idempotent (Requirement 25.1), creates `sources`, `census_days`, `field_days` with the constraints of Requirement 25.4 to 25.10, matching `CENSUS_TABLE` and `FIELDS_TABLE` column order exactly (Requirement 25.11, 13.8).

## Data Models

### Geo_Codes and Point (Requirement 1)

```
Geo_Codes = { stateFips: string (2 digits), countyGeoid: string (5 digits), placeGeoid: string (7 digits) | null }
Point = { lon: number (finite), lat: number (finite) }
```

### Non_Answer additions (Requirement 8)

```
not-covered                    -> { state, waterSystems?: WaterSystem[] }
could-not-confirm-utility      -> { state, utilities: { name: string, publisherPage: string (https href) }[] }
```

Neither carries a class (C3).

### Check_Sampler row shape (Requirement 9)

```
{ source: string, asOf: AsOf, rows: { rowId: string, parts: { wholeLine?, utilitySide?, homeSide? }, class: Class }[] }
```

Each present part is `{ raw: text cut at 120 chars, class: Class }`. No address, house number, street, or town field is ever requested or returned (C27, C40).

### Census_Row_Module tables (Requirement 13)

```
CENSUS_TABLE.columns = [source, day, taken_at, status, version, basis, total, lead, grr, unknown, non_lead]
FIELDS_TABLE.columns = [source, day, taken_at, status, field_count, fields_hash]
```

### Store schema (Requirement 25)

`sources(key text primary key)`, seeded with the ten registry keys. `census_days` and `field_days` key on `(source, day)`, referencing `sources`, with `status` constrained to the fixed set and every numeric and hash field checked at the database level (C48).

## File and function responsibility map

Each invariant this spec touches, with the file and function that upholds it.

| Invariant | File | Function | How |
|---|---|---|---|
| C3 (every non-answer is its own state, no class) | `src/types.ts`, `src/route.ts` | `NonAnswer` union, `lookupAddress`, Combiner rules 6.3-6.7 | Every non-answer variant has no `class` field; the Combiner's five ordered rules never attach one. |
| C5 (answer names its own source and date, never our fetch time) | `src/asof.ts`, `src/answer.ts`, `apps/web/app/api/count/route.ts` | `sourceAsOf`, `buildAnswer`, the count handler | `sourceAsOf` reads only the source's own date and never the clock; `/api/count` returns `askedAt` (our call time) and `asOf` (the source's date) as separate fields (Requirement 11, 20.3). |
| C7 (one home, or no answer) | `src/confirm.ts`, `src/route.ts` | `confirmCandidates`, `unconfirmedIsMoreSevere`, Combiner rule for `could-not-confirm-unique-match` | Unchanged pre-M7 row confirmation, now also gating rule 6.4 of the Combiner across every Candidate. |
| C11 (the visitor names the home; confirm matches a returned match) | `src/route.ts` | `lookupAddress` | Canonical-form comparison (NFC, trim, collapse spaces, upper case) against Census's own matches from the same call; a confirm Census did not return in that call gets `confirm-address` or `more-than-one-address` again (Requirement 5.6, 5.7). |
| C12 (overlap or missing coverage fails closed) | `src/route.ts` | Combiner rule 6.5, `candidatesFor` | Two or more exact matches return `could-not-confirm-utility`, never a guess; a point no spec's locality contains returns `not-covered`. |
| C20 (visitor text reaches a query only as a value) | `src/geocode.ts`, `src/where.ts`, `src/quote.ts`, `apps/web/db/schema.sql` via `pg` parameterized calls | `geocode` (URLSearchParams), `buildCandidateWhere`, `quoteLiteral`, the `/api/cities` route's parameterized query | Typed text never becomes a query clause; it is always a parameter value or a quoted literal. |
| C21 (every query and response is bounded) | `src/feed.ts`, `src/net.ts`, `src/route.ts` | `groupCap`, `timeoutFor`, `guardedFetch`'s `MAX_BODY_BYTES`, the Time_Budget timer | Row caps, byte caps, per-call timeouts, and the 25 second Time_Budget all end in a non-answer, never a partial class. |
| C22 (only destinations named in reviewed code; no fetched value becomes a URL) | `src/net.ts`, `src/geocode.ts`, `src/epa.ts`, `src/feed.ts` | `guardedFetch`'s host-match redirect check, `GEOCODER_URL`, `EPA_WATER_BOUNDARY_URL`, `spec.endpoint` | `guardedFetch` refuses a redirect to a different host; every base URL is a constant or a spec field, never a value taken from a request or a reply. |
| C23 (every connection encrypted and checked) | `src/net.ts`, `apps/web/db/setup.mjs`, `apps/web/app/api/cities/route.ts` | `guardedFetch`'s `parseHttps`, the Setup_Script's connection strings, the Reader_Role pool | Every outbound call requires `https:`; both stored connection strings carry `sslmode=verify-full`. |
| C25 (outside text shown as text, never HTML) | `src/epa.ts`, `apps/web/app/api/lookup/route.ts`, `apps/web/app/api/check/route.ts` | `epaSystemsAt`'s control-character strip, the response builders | Every outside string is returned as a capped plain string; nothing is ever rendered as markup by the route layer. |
| C26 (every link shown is a checked https link) | `src/route.ts` | `lookupAddress`'s `publisherPage` handling (Requirement 8.4, 8.5) | The WHATWG URL parser plus an `https:` scheme check runs on every `publisherPage` before it reaches a Utility_List; a failing one makes the whole lookup `source-unavailable`. |
| C27 (responses carry only what the visitor needs) | `apps/web/app/api/lookup/route.ts`, `apps/web/app/api/check/route.ts`, `src/sample.ts` area `checkSample` | the lookup handler's response builder, `checkSample` | Exact, documented keys only; `checkSample` never asks for or returns an address, house number, street, or town field. |
| C37 (secrets stay server-side; web role reads only) | `apps/web/src/env.ts` (read-at-first-use checks), `apps/web/db/setup.mjs` | the environment validators, the Setup_Script's `GRANT` statements | Only `DATABASE_URL`, `KV_REST_API_URL`, `KV_REST_API_TOKEN`, `SOCRATA_APP_TOKEN` are read; the Reader_Role is granted `SELECT` only. |
| C38 (our server cannot be turned against a city) | `apps/web/src/limits.ts`, `src/sample.ts` area `checkSample` | the Source_Limiter via the Gate, `CHECK_COUNT` constant | Per-label caps across all clients; `checkSample` always draws exactly 5 rows the caller cannot change. |
| C39 (no cache serves one home's answer for another) | `apps/web/app/api/lookup/route.ts`, `apps/web/app/api/check/route.ts` | `Cache-Control: no-store` headers | Both routes that can answer for one address never let the platform cache a response under any key. |
| C40 (visitor addresses and photos are not kept) | `src/route.ts`, `apps/web/src/guard.ts`, logging call sites | `lookupAddress` (confirm never logged), the Guard (body read, never logged), the per-request log line | The address and confirm string travel in the body only, are never written to a log, and the one log line per request carries route, state, source keys, and elapsed time only. |
| C42 (every candidate answers; only one may match) | `src/route.ts` | `candidatesFor`, Combiner rules 6.3-6.5 | Candidates are chosen by Census code equality, never by name; any silent or ambiguous candidate blocks an answer rather than letting the others decide alone. |
| C43 (EPA names a system and never routes a lookup) | `src/epa.ts`, `src/route.ts` | `epaSystemsAt`, the `not-covered` branch that calls it | EPA is called only after the Combiner already reached `not-covered`; its reply can only add names to that same state. |
| C44 (work only for the expected shape) | `apps/web/src/guard.ts` | `runGuard` | Method, `Sec-Fetch-Site`, `Origin`, content type, and body shape are all checked before any upstream call or Store read. |
| C45 (one client identity, counted where the work happens) | `apps/web/src/clientKey.ts`, `apps/web/src/limits.ts` | `clientKey`, the Gate call inside each route handler | The identity function never reads a client-set header; the Source_Limiter check runs in the function making the upstream call, not only in middleware. |
| C46 (the census push holds nothing it does not need) | `src/censusRow.ts` | `parseCensusLine`'s fixed `RowReason` codes | The module that the push imports returns reason codes with no line content, and holds no file or database access itself. |
| C47 (the agent cannot touch what the census measures with) | `src/censusRow.ts` | `CENSUS_TABLE`, `FIELDS_TABLE`, `rowValues` | This module ships from `@aavi/sources`, built from a commit on main, and is the only place the table shape is defined; nothing in `apps/web` or the Crew App redefines it. |
| C48 (the store enforces its own rules) | `apps/web/db/schema.sql`, `src/censusRow.ts` | the table constraints, `parseStoredRow` | The database refuses a forged or malformed row itself; `parseStoredRow` applies the identical rule set when reading a row back. |
| C49 (production has no door for tests) | `apps/web/app/api/*/route.ts`, `apps/web/src/env.ts` | the four route handlers, the environment validator | Exactly four routes, no bypass header or mock mode, and only four named environment variables. |
| C50 (live answers, from shared caches only) | `apps/web/app/api/count/route.ts`, `apps/web/app/api/cities/route.ts` | the `Cache-Control` headers and dynamic route export | Both GET routes are marked dynamic; their cache headers name the platform's shared cache, never a value frozen at build time. |

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system, essentially a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

These properties match the property tests already named in Requirement 29 (Part 7 of the requirements document), so each test below cites the same requirement that test cites.

### Property 1: Candidates never cross a state or locality boundary

For any `Geo_Codes` and any list of registered specs, `candidatesFor` never returns a spec whose `stateFips` differs from the input's `stateFips`, and never returns a spec on a `placeGeoids` or `countyGeoids` match the input's codes do not contain.

**Validates: Requirements 4.2, 4.3, 4.4, 4.5**

This property also upholds threat model invariant C42.

### Property 2: The Combiner never answers while a candidate is unresolved

For any set of Candidate outcomes (a mix of answers, non-answers, and unavailable results), the Combiner never returns an answer when any Candidate is unavailable, and never returns an answer when two or more Candidates independently answer.

**Validates: Requirements 6.3, 6.4, 6.5, 6.9**

This property also upholds threat model invariants C42, C7 and C12.

### Property 3: A confirm string selects only an exact, returned match

For any set of Geocoder matches returned in one call and any confirm string, `lookupAddress` answers only when exactly one of those matches equals the confirm string under the canonical form (NFC, trim, collapse spaces, upper case); otherwise it returns `confirm-address` or `more-than-one-address` again.

**Validates: Requirements 5.6, 5.7**

This property also upholds threat model invariant C11.

### Property 4: The census line parser accepts only well-formed lines

For any generated line text, `parseCensusLine` and `parseStoredRow` never accept a line that breaks any rule of Requirements 12 and 13: an unregistered source, counts that are not whole numbers summing to the total, a malformed version or basis, an out-of-range `takenAt`, an oversized or malformed hash, or any key beyond those listed.

**Validates: Requirements 12.7, 12.8, 12.9, 12.10, 12.11, 12.12, 12.13, 13.2**

This property also upholds threat model invariants C16 and C48.

No other correctness property is added beyond these four, matching the property tests Requirement 29 already specifies. The Guard's refusal rules (Requirement 15, 16.6) and the Candidate_Finder's registry-order guarantee are covered by unit tests, since each is a fixed set of concrete cases rather than a property that benefits from randomized input beyond what Property 1 and Property 2 already cover.

## Error Handling

Every failure on the lookup path ends in one of the `NonAnswerState` values, never a default class (C3). `matchAddress` and `lookup` already wrap their body in a single `try`/`catch` that maps any thrown error to `source-unavailable`; `lookupAtMatch` and `lookupAddress` in `src/route.ts` follow the same shape, so a throw from `geocode`, `confirmCandidates`, or a Candidate's own call never escapes as an unhandled rejection.

Route handlers in `apps/web` never return an upstream error body, a stack trace, or a library message (C27). Each handler's `catch` maps to the matching non-answer state or a fixed refusal body:

- `/api/lookup`: any throw from `lookupAddress` becomes `source-unavailable` (Requirement 19.8).
- `/api/count`: any throw or Gate refusal becomes HTTP 503 with `{ "state": "source-unavailable" }` (Requirement 20.4).
- `/api/cities`: a Store failure or timeout becomes HTTP 503 with `{ "state": "store-unavailable" }` (Requirement 21.9); a row that fails `parseStoredRow` is dropped and its source flagged, never thrown (Requirement 21.4).
- `/api/check`: any `checkSample` failure becomes a state with no class (Requirement 22.4).

The Guard's own refusals (Requirement 15.13) happen before any of the above: a fixed `{ state: 'refused', reason }` body with status 400, 403, 405, 413, or 415, and no upstream call or Store read is made first.

## Testing Strategy

**Unit tests** cover concrete examples and edge cases that are not meaningfully randomized: every Guard refusal case (Requirement 15, each with no upstream call recorded), the Client_Key folding rules for a specific IPv4-mapped and IPv6 address, the exact response shape of each route, the EPA timeout and malformed-reply cases, the Buffalo-versus-Albany and overlap scenarios named in Requirement 29.13, and the store's own constraint checks run through `apps/web/db/attack.mjs` against a real database.

**Property tests** use `fast-check`, the library already used throughout `@aavi/sources`, with `numRuns: RUNS_HEAVY` (1,000) imported from `test/helpers/propertyConfig.ts`, matching the existing `scan.test.ts` rule. Each property test is tagged with a comment naming its design property:

- `test/route.candidatesFor.property.test.ts`: **Feature: public-routes, Property 1: candidates never cross a state or locality boundary**
- `test/route.combiner.property.test.ts`: **Feature: public-routes, Property 2: the Combiner never answers while a candidate is unresolved**
- `test/route.confirm.property.test.ts`: **Feature: public-routes, Property 3: a confirm string selects only an exact, returned match**
- `test/censusRow.property.test.ts`: **Feature: public-routes, Property 4: the census line parser accepts only well-formed lines**

**Recorder and routing tests (Requirement 31.7 to 31.9).** A test proves `--geocode-only` leaves every other fixture file of the key byte-identical: it hashes each file in the key's fixture folder except `geocode.json` and `geocode-candidate-*.json` before the run and again after, and the two sets of hashes must match. A second test shows the full recorder still refuses Detroit and that `--geocode-only` accepts it. Offline routing tests cover all ten cities: for each registered key, the recorded geocode fixture of its test building goes through `candidatesFor`, and the key's own spec must be among the candidates. These tests read recorded files and make no upstream call. Their file opens with a comment saying what it does not cover.

Each property test generates synthetic `Geo_Codes`, synthetic spec lists, synthetic Candidate outcomes, synthetic Geocoder match lists, or synthetic line text, respectively, so none of them makes a real upstream call. Integration-style checks (the real Census, EPA, and city endpoints) stay in `scripts/prove.ts` and the new `scripts/prove-live.ts`, run as 1 to 3 concrete examples each, per Requirement 28, since upstream service behavior is deterministic for a given input and not a target for randomized iteration.

`apps/web`'s own test suite uses `vitest` with mocked `fetch`, a mocked Redis client, and a mocked `pg` pool for the Guard, Client_Key, and limiter unit tests (Requirement 29.6 to 29.11), and the real `attack.mjs` script against a live database only when `WRITER_URL` and `READER_URL` are set, matching Requirement 27's own scope.
