# Requirements Document

## Introduction

Milestone M7 puts the backend online. Four public routes run on Vercel: `POST /api/lookup`, `GET /api/count`, `GET /api/cities` and `GET /api/check`. A small hosted Postgres store holds the daily census history, which the Crew App writes and the site reads.

The work has two halves.

1. `packages/sources` learns to answer for any US address. It reads Census geography codes from the geocoder, picks the city sources whose reviewed locality contains the point, asks all of them, and combines the results so that a silent source can never hide a worse record (C42). It also gains an EPA name lookup, a "check our work" sampler, a shared census row parser and the store's shape.
2. `apps/web` (new) wraps that engine in four route handlers behind one guard, one client identity function and two layers of limits. `apps/web/db` holds the schema and two owner-run scripts. A `prove:live` command checks the deployed site.

The requirements below cite the invariants of `docs/security/threat-model.md` they uphold. Section C of that file is the definition of done. No invariant is reworded here.

Existing lookup behaviour does not change: `sameLine`, `confirm-address`, `more-than-one-address`, the choices cap and the C7 match stay as they are.

## Glossary

- **Sources_Package**: the workspace package `packages/sources`, published to both the site and the Crew App as `@aavi/sources`. It holds the one normalizer and the one classifier (C8).
- **Geocoder**: the Census geocoder call in `src/geocode.ts`.
- **Geocoder_Match**: one address match returned by the Geocoder. It keeps its matched address and address components, and gains `geo` and `point`.
- **Geo_Codes**: the object `{ stateFips, countyGeoid, placeGeoid }`. `stateFips` has 2 digits, `countyGeoid` has 5 digits, `placeGeoid` has 7 digits or is null.
- **Point**: the object `{ lon, lat }` of two finite numbers.
- **Source_Spec**: one city's data file in `packages/sources/sources/`, read by reviewed code.
- **Locality**: the `locality` object of a Source_Spec. It becomes `{ city?, state, stateFips, countyGeoids?, placeGeoids? }`.
- **Spec_Validator**: `assertValidSpec` in `src/spec.ts`.
- **Candidate_Finder**: the function `candidatesFor(geo, specs)` in `src/route.ts`.
- **Lookup_Engine**: the code in `Sources_Package` that exports `lookupAddress`, `lookupAtMatch` and `lookup`.
- **Candidate**: a Source_Spec chosen by the Candidate_Finder for one lookup.
- **Combiner**: the step of `lookupAddress` that turns the per-Candidate results into one result (C42).
- **Time_Budget**: the 25 second limit for one `lookupAddress` call.
- **Gate**: the optional dependency `beforeRequest(label)` that returns a Promise of boolean. The engine calls it before every upstream request.
- **Gate_Label**: one of `census`, `epa`, or a Source_Spec key.
- **Non_Answer**: a lookup result that has a state and no class (C3).
- **Utility_List**: the `utilities` array of `{ name, publisherPage }` carried by `could-not-confirm-utility`.
- **EPA_Reader**: the function `epaSystemsAt(point, deps)` in `src/epa.ts`.
- **Water_System**: `{ id, name }` from EPA, where `id` matches `^[A-Z]{2}[0-9]{7}$`.
- **Check_Sampler**: the function `checkSample(spec, deps)`.
- **Census_Row_Module**: `src/censusRow.ts`, shared by the site and the Crew App's census push (C48).
- **Census_Line**: one line of the Crew App's `data/census.jsonl`.
- **Fields_Line**: one line of the Crew App's `data/fields.jsonl`.
- **Row_Reason**: a fixed reason code returned when a line breaks a rule.
- **Stored_Row**: a row read back from the Store.
- **Store**: the hosted Postgres database holding `sources`, `census_days` and `field_days`.
- **Web_App**: the Next.js app in `apps/web`.
- **Guard**: the check that runs first in every route handler (C44).
- **Client_Key**: the one identity made by one function from the platform's reported address (C45).
- **Client_Limiter**: the per-client limit on a route.
- **Source_Limiter**: the per-label limit on upstream calls across all clients.
- **Counter_Store**: the Upstash Redis store reached through `Redis.fromEnv()`.
- **Fallback_Limiter**: the in-memory limiter used when the Counter_Store fails or is slow.
- **Reader_Role**: the database role `aavi_reader`.
- **Writer_Role**: the database role `aavi_writer`.
- **Setup_Script**: `apps/web/db/setup.mjs`.
- **Attack_Script**: `apps/web/db/attack.mjs`.
- **Owner**: the person who owns the project and runs the scripts from a terminal.
- **Prove_Live**: the command `npm run prove:live`.
- **Route_Set**: the four routes `/api/lookup`, `/api/count`, `/api/cities` and `/api/check`.
- **Fixture_Recorder**: the script behind `npm run record-fixtures -w @aavi/sources`, which records test fixtures from live responses.
- **Geocode_Fixtures**: the files `geocode.json` and `geocode-candidate-*.json` in one city's fixture folder.
- **Geocode_Only_Mode**: the Fixture_Recorder option `--geocode-only`.

## Requirements

### Requirement 1: Geocoder reads Census geography

**User Story:** As a maintainer, I want each geocoder match to carry state, county and place codes and a point, so that the engine can choose city sources by code and not by name.

#### Acceptance Criteria

1. THE Geocoder SHALL call `https://geocoding.geo.census.gov/geocoder/geographies/onelineaddress` with benchmark `Public_AR_Current`, vintage `Current_Current` and format `json`, all defined as constants in one place (C20).
2. THE Geocoder SHALL pass the typed text as the value of the one `address` parameter, encoded by `URLSearchParams`, and SHALL pass no other value from a request to Census (C20).
3. WHEN Census returns a match, THE Geocoder SHALL keep every field a Geocoder_Match holds today and add `geo` and `point`.
4. WHEN `geographies["States"]` and `geographies["Counties"]` each hold exactly one entry, THE Geocoder SHALL set `geo.stateFips` from `States[0].STATE` and `geo.countyGeoid` from `Counties[0].GEOID`.
5. WHEN `geographies["Incorporated Places"][0].GEOID` exists, THE Geocoder SHALL set `geo.placeGeoid` to that value, and WHEN that layer is empty, THE Geocoder SHALL set `geo.placeGeoid` to null.
6. IF `States` or `Counties` is missing, empty or holds more than one entry, THEN THE Geocoder SHALL set `geo` to null.
7. IF `stateFips` is not exactly 2 digits, or `countyGeoid` is not exactly 5 digits, or a present `placeGeoid` is not exactly 7 digits, THEN THE Geocoder SHALL set `geo` to null.
8. WHEN the match coordinates `x` and `y` are both finite numbers, THE Geocoder SHALL set `point` to `{ lon: x, lat: y }`, and IF either is not a finite number, THEN THE Geocoder SHALL set `point` to null.
9. THE Geocoder SHALL return only values of its own type for `geo` and `point`, and SHALL NOT pass raw Census objects to the caller (C25, C27).

### Requirement 2: Existing lookup behaviour is preserved

**User Story:** As an owner, I want the new engine to leave today's answers unchanged, so that no family's answer moves because of the refactor.

#### Acceptance Criteria

1. THE Lookup_Engine SHALL keep the behaviour of `sameLine`, `confirm-address`, `more-than-one-address`, the 10-entry choices cap and the C7 match exactly as they are before M7 (C7, C11).
2. THE Lookup_Engine SHALL keep `lookup(spec, typed, deps)` returning what it returns before M7 for the command line tools, by geocoding and then calling `lookupAtMatch`.
3. WHEN the package build finishes, THE Sources_Package SHALL pass `npm run prove`.
4. WHEN the package build finishes, `npm run accuracy -- --all 20` SHALL report 0 wrong-record and 0 less severe (C2, C7).

### Requirement 3: Spec locality carries Census codes

**User Story:** As a reviewer, I want each city's locality written as Census codes, so that the question "does this source apply here" is a string comparison and not a guess from names.

#### Acceptance Criteria

1. THE Spec_Validator SHALL require `locality.stateFips` to be exactly 2 digits (C42).
2. WHERE `locality.placeGeoids` is present, THE Spec_Validator SHALL require a non-empty array of 7-digit codes, each starting with `stateFips`.
3. WHERE `locality.countyGeoids` is present, THE Spec_Validator SHALL require a non-empty array of 5-digit codes, each starting with `stateFips`.
4. IF a Locality holds both `placeGeoids` and `countyGeoids`, THEN THE Spec_Validator SHALL refuse the spec.
5. IF a Locality holds no `placeGeoids` and the spec declares neither `cityField` nor `zipField`, THEN THE Spec_Validator SHALL refuse the spec (C42).
6. THE Source_Spec files SHALL carry these codes, each read live from that source's test building: akron state 39, place 3901000; dallas state 48, place 4819000; dc state 11, place 1150000; denver state 08, place 0820000; detroit state 26, place 2622000; norfolk state 51, place 5157000; nys state 36, no list and `zipField`; philadelphia state 42, place 4260000; pittsburgh state 42, county 42003 and `zipField`; stlouis state 29, place 2965000.
7. THE Source_Spec for nys SHALL declare `zipField`, and THE Source_Spec for pittsburgh SHALL declare `zipField`, so that a record's own ZIP confirms the locality (C42).

### Requirement 4: Candidate finder

**User Story:** As a family member typing an address, I want only the sources that could serve my address to be asked, so that a same-named street in another town never answers for mine.

#### Acceptance Criteria

1. THE Candidate_Finder SHALL be exported as `candidatesFor(geo, specs)` from `src/route.ts`.
2. WHEN `candidatesFor` is called, THE Candidate_Finder SHALL return, in registry order, each spec whose `stateFips` equals `geo.stateFips` and that meets one of the next three conditions: its `placeGeoids` include `geo.placeGeoid`; its `countyGeoids` include `geo.countyGeoid`; it has neither list (C42).
3. THE Candidate_Finder SHALL compare codes as exact strings and SHALL NOT compare names (C42).
4. WHEN `geo.placeGeoid` is null, THE Candidate_Finder SHALL NOT match a spec on `placeGeoids`.
5. THE Candidate_Finder SHALL NOT return a spec from another state.

### Requirement 5: One lookup for any address, with confirm

**User Story:** As a family member, I want to type any US address and confirm the one Census found, so that the answer is for the home I named and for no other (C11).

#### Acceptance Criteria

1. THE Lookup_Engine SHALL export `lookupAddress(input, deps)`, where `input` is `{ address: unknown, confirm?: unknown }`.
2. THE Lookup_Engine SHALL call Census once per `lookupAddress` call for the visitor's address, and SHALL NOT call it once per Candidate.
3. IF `address` is not a string, or is empty after trimming, or is longer than 100 characters, THEN THE Lookup_Engine SHALL return `address-not-found`.
4. IF `confirm` is present and is not a string of at most 200 characters, THEN THE Lookup_Engine SHALL return `address-not-found`.
5. WHEN `confirm` is absent, THE Lookup_Engine SHALL choose the match by the rules in force before M7 (C11).
6. WHEN `confirm` is present, THE Lookup_Engine SHALL answer only if exactly one match returned by Census in this same call has a matched address equal to `confirm` after one canonical form applied to both, being Unicode NFC, trimmed, runs of spaces collapsed to one space, and upper case (C11).
7. IF `confirm` is present and no single match equals it under the canonical form, THEN THE Lookup_Engine SHALL return `confirm-address` when Census returned one match and `more-than-one-address` when Census returned several.
8. THE Lookup_Engine SHALL NOT send `confirm` to a city, return it, or log it (C11, C40).
9. WHEN the chosen match has `geo` null, THE Lookup_Engine SHALL return `could-not-confirm-utility` and make no source call (C42).
10. WHEN the Candidate_Finder returns no Candidate, THE Lookup_Engine SHALL return `not-covered`.
11. THE Lookup_Engine SHALL use the coordinates and Geo_Codes of the matched Geocoder_Match itself (C11).

### Requirement 6: Candidates run in parallel and combine safely

**User Story:** As a family member, I want a silent or uncertain source to stop the answer, so that a more severe record for my home is never hidden (C42).

#### Acceptance Criteria

1. THE Lookup_Engine SHALL run `lookupAtMatch(spec, match, deps)` for every Candidate in parallel.
2. THE Lookup_Engine SHALL export `lookupAtMatch` so that `lookup` and `lookupAddress` share one per-source code path (C8).
3. IF any Candidate result is `source-unavailable`, over its cap, or unfinished at the Time_Budget, THEN THE Combiner SHALL return `source-unavailable` (C42, C21).
4. IF no Candidate is unavailable and any Candidate result is `could-not-confirm-unique-match`, THEN THE Combiner SHALL return `could-not-confirm-unique-match` (C7).
5. IF no Candidate is unavailable or unconfirmed and two or more Candidates return an answer, THEN THE Combiner SHALL return `could-not-confirm-utility` with a Utility_List for those sources (C12, C42).
6. IF exactly one Candidate returns an answer and every other Candidate returned a definite result, THEN THE Combiner SHALL return that answer plus `source`, set to the Source_Spec key.
7. IF no Candidate returns an answer, no Candidate is unavailable and none is unconfirmed, THEN THE Combiner SHALL return `no-exact-match`.
8. THE Combiner SHALL apply these rules in the order listed in 6.3 to 6.7.
9. THE Combiner SHALL return no class in any Non_Answer (C3).

### Requirement 7: Time budget and upstream gate

**User Story:** As an owner, I want every lookup bounded in time and every upstream call counted, so that no request can hang or spend a city's allowance unseen.

#### Acceptance Criteria

1. THE Lookup_Engine SHALL apply one Time_Budget of 25 seconds to each `lookupAddress` call (C21).
2. WHEN the Time_Budget ends while a Candidate is still running, THE Lookup_Engine SHALL treat that Candidate as `source-unavailable`.
3. THE Lookup_Engine SHALL hold the Time_Budget timer in a file other than `lookup.ts`, `confirm.ts` and `answer.ts`, so that the existing scans for clock reads in those files still pass.
4. THE Deps type SHALL gain `beforeRequest?(label: string): Promise<boolean>`.
5. WHEN `beforeRequest` is supplied, THE Lookup_Engine SHALL call it before every upstream request, using label `census` for Census, `epa` for EPA, and the Source_Spec key for a city source (C38, C45).
6. IF `beforeRequest` returns false, THEN THE Lookup_Engine SHALL NOT make that request and SHALL treat that Census call, EPA call or source as unavailable.
7. THE Lookup_Engine SHALL make no upstream call outside the code paths that call the Gate (C22).
8. WHEN a row confirmation in `confirmCandidates` calls the Geocoder, THE Lookup_Engine SHALL call the Gate with label `census` before that call.

### Requirement 8: New non-answer states

**User Story:** As a family member, I want a clear message when my address is not covered or when two utilities could serve it, so that I am never shown a guess.

#### Acceptance Criteria

1. THE Sources_Package SHALL add the states `not-covered` and `could-not-confirm-utility` to the Non_Answer type, and neither SHALL carry a class (C3).
2. WHERE EPA returned systems, THE `not-covered` result SHALL carry `waterSystems`.
3. THE `could-not-confirm-utility` result SHALL carry `utilities`, a list of `{ name, publisherPage }` (C12).
4. THE Lookup_Engine SHALL parse each `publisherPage` with the WHATWG URL parser, require the https scheme, and return the parsed `href` (C26).
5. IF a `publisherPage` fails the parse or the scheme check, THEN THE Lookup_Engine SHALL return `source-unavailable`.
6. THE Lookup_Engine SHALL give every Non_Answer exactly its state, plus only the data listed for that state (C3, C27).

### Requirement 9: Check our work sampler

**User Story:** As a visitor, I want to see a few real records with their classes, so that I can judge whether the classifier reads the city's data fairly.

#### Acceptance Criteria

1. THE Check_Sampler SHALL be exported as `checkSample(spec, deps)` and SHALL draw `CHECK_COUNT` rows, a constant of 5 that the caller cannot change (C38).
2. THE Check_Sampler SHALL draw the rows with the existing row-id draw and read each row by id (C38).
3. THE Check_Sampler SHALL ask each read for the row id and the fields the classifier reads only, and SHALL NOT ask for an address, house number, street or town field (C27, C40).
4. THE Check_Sampler SHALL return `{ source, asOf, rows }`, where each row is `{ rowId, parts, class }` and `parts` holds `wholeLine`, `utilitySide` and `homeSide` as `{ raw, class }` where present.
5. THE Check_Sampler SHALL return each raw value as plain text cut at 120 characters (C25).
6. IF a row id fails the dialect's id rule, THEN THE Check_Sampler SHALL drop that row and SHALL NOT return it (C27).
7. THE Check_Sampler SHALL classify each row with the one classifier (C8).
8. WHEN any read fails, THE Check_Sampler SHALL return a non-answer result with no class (C3).

### Requirement 10: EPA water system names

**User Story:** As a visitor outside every covered city, I want to see which water system EPA lists for my point, so that I know whom to ask, without that name ever choosing a source.

#### Acceptance Criteria

1. THE EPA_Reader SHALL be exported as `epaSystemsAt(point, deps)` from `src/epa.ts`.
2. WHEN called, THE EPA_Reader SHALL make one query to `https://services.arcgis.com/cJ9YHowT8TU7DUyn/arcgis/rest/services/Water_System_Boundaries/FeatureServer/0/query` (C22).
3. THE EPA_Reader SHALL build the geometry from two finite numbers formatted by the Sources_Package, send `inSR=4326`, `spatialRel=intersects`, `outFields=PWSID,PWS_Name`, `returnGeometry=false` and `f=json`, and use its own timeout of 8 seconds (C10, C43).
4. THE EPA_Reader SHALL return at most 3 Water_System entries.
5. THE EPA_Reader SHALL accept an `id` only when it matches `^[A-Z]{2}[0-9]{7}$`, and SHALL remove control characters from `name` and cut it at 80 characters (C25, C43).
6. IF the call fails, times out, returns a reply of the wrong shape, or holds an invalid entry, THEN THE EPA_Reader SHALL return null.
7. THE EPA_Reader SHALL NOT choose a source, and SHALL NOT carry a class or a link (C43).
8. WHEN the result is `not-covered`, THE Lookup_Engine SHALL call the EPA_Reader once, at the chosen match's point, and WHERE it returns systems THE Lookup_Engine SHALL add `waterSystems` (C43).
9. IF the chosen match has `point` null, THEN THE Lookup_Engine SHALL return `not-covered` without an EPA call.
10. THE `test/scan.test.ts` file SHALL allow the EPA name, the EPA endpoint and the water system boundary words in `src/epa.ts` only, and SHALL keep the rule that the package holds no website or database code.
11. THE `test/scan.test.ts` file SHALL keep its check that every `guardedJson` call takes its URL from the geocoder constant, `spec.endpoint`, or the one EPA constant, and its check that the only absolute URLs in code are the geocoder constant and the EPA constant.

### Requirement 11: Source date for the routes

**User Story:** As a visitor, I want every count and answer to show the source's own date, so that our fetch time is never mistaken for the record's date.

#### Acceptance Criteria

1. THE Sources_Package SHALL export `sourceAsOf(spec, deps)` from the existing as-of reader.
2. THE `sourceAsOf` function SHALL return the source's own date, `date not published` or `date unavailable`, and SHALL NOT read the clock (C5).
3. THE `sourceAsOf` function SHALL call the Gate with the Source_Spec key before its request when `beforeRequest` is supplied.

### Requirement 12: Census line parser

**User Story:** As the Crew App's push job and as the site, I want one parser for census files, so that both apply the same rules to a line (C8, C16, C48).

#### Acceptance Criteria

1. THE Census_Row_Module SHALL export `parseCensusLine(text)` and `parseFieldsLine(text)`, each taking one line and returning a typed row or a Row_Reason.
2. THE `parseCensusLine` function SHALL accept a success line with exactly the keys `source`, `takenAt`, `version`, `basis`, `total`, `counts` and `rawCounts`, and a 0.1.0 success line with the same keys without `basis`.
3. THE `parseCensusLine` function SHALL require `counts` to hold exactly the keys `lead`, `galvanized-requiring-replacement`, `unknown` and `non-lead`.
4. THE `parseCensusLine` function SHALL accept a failure line with exactly the keys `source`, `takenAt` and `failure`, where `failure` is one of `feed-error`, `bad-json`, `transport-limit`, `bad-count`, `no-version`, `bad-spec` or `too-many-groups`.
5. THE `parseFieldsLine` function SHALL accept a success line with exactly the keys `source`, `takenAt`, `fields` and `hash`, where `fields` is a list of `{ name, type }`.
6. THE `parseFieldsLine` function SHALL accept a failure line with exactly the keys `source`, `takenAt` and `failure`, where `failure` is `field-list-failed`.
7. IF the source key is not in the registry, THEN THE parser SHALL refuse the line (C16).
8. IF any count is not a whole number of zero or above, or the four counts do not sum to `total`, THEN THE parser SHALL refuse the line (C16).
9. IF `version` does not match `^[0-9]+\.[0-9]+\.[0-9]+$`, THEN THE parser SHALL refuse the line (C8, C16).
10. IF `basis` is present and is not `city class` or `combined sides`, THEN THE parser SHALL refuse the line.
11. IF `takenAt` does not parse, is more than 10 minutes in the future, or is before 2026-11-17, THEN THE parser SHALL refuse the line (C48).
12. IF a Fields_Line `hash` is not 64 lowercase hexadecimal characters, or its field count is not from 1 to `MAX_FIELD_COUNT`, THEN THE parser SHALL refuse the line (C14, C16).
13. IF a line holds any key beyond those listed, including `__proto__`, THEN THE parser SHALL refuse the line.
14. WHEN a line is accepted, THE parser SHALL accept `rawCounts` and drop it from the returned row.
15. WHEN a failure line is valid, THE parser SHALL return it as a row whose status is the failure kind and whose counts are null, and SHALL refuse only a line that breaks a rule.
16. THE parser SHALL return refusals as fixed Row_Reason codes and SHALL NOT include line content in them (C46).
17. IF a line is not valid JSON, is not an object, or is longer than the module's line cap, THEN THE parser SHALL refuse the line.

### Requirement 13: Daily rows, stored rows and the store's shape

**User Story:** As the site and the push job, I want one definition of the store's rows and tables, so that the schema, the writer and the reader cannot drift apart (C48).

#### Acceptance Criteria

1. THE Census_Row_Module SHALL export `dayRows(lines)`, which keeps, per source and UTC day, the earliest successful line, or the earliest failure line when that day has no success.
2. THE Census_Row_Module SHALL export `parseStoredRow(row)`, which applies the same rules as Requirement 12 to a Stored_Row (C16, C48).
3. WHEN a Stored_Row day arrives as text `YYYY-MM-DD`, THE Web_App and the push job SHALL set the pg DATE type parser (OID 1082) to return the text unchanged.
4. THE Census_Row_Module SHALL export `CENSUS_TABLE` and `FIELDS_TABLE`, each `{ name, columns }`, with columns in a fixed order.
5. THE `CENSUS_TABLE` columns SHALL be `source`, `day`, `taken_at`, `status`, `version`, `basis`, `total`, `lead`, `grr`, `unknown`, `non_lead`, in that order.
6. THE `FIELDS_TABLE` columns SHALL be `source`, `day`, `taken_at`, `status`, `field_count`, `fields_hash`, in that order.
7. THE Census_Row_Module SHALL export `rowValues(row)`, which returns a row's values in the column order of its table.
8. THE test suite SHALL check that `db/schema.sql` declares exactly these tables and columns.
9. THE Census_Row_Module SHALL hold no database client and no file access (C17).

### Requirement 14: Package version and bundle safety

**User Story:** As a maintainer, I want the package version and bundling to stay exact, so that the site and the Crew App always run the same code (C8).

#### Acceptance Criteria

1. THE Sources_Package SHALL carry version 0.10.0.
2. THE Sources_Package SHALL use static imports only, so that the Next.js bundler can trace every module.
3. THE Sources_Package SHALL add no runtime dependency.
4. THE `scan.test.ts` file SHALL keep its allowance for `Date` limited to `asof.ts`, `census.ts`, `types.ts` and `censusRow.ts`, and SHALL keep `lookup.ts`, `confirm.ts` and `answer.ts` free of any clock read.
5. THE Sources_Package SHALL add no website, database or Redis import.

### Requirement 15: Guard on every route

**User Story:** As an owner, I want one guard that refuses forged and malformed requests before any upstream call, so that other sites and scripts cannot use our server as a proxy (C44).

#### Acceptance Criteria

1. THE Web_App SHALL expose exactly four routes, `POST /api/lookup`, `GET /api/count`, `GET /api/cities` and `GET /api/check`, as route handlers with no pages (C49).
2. THE Guard SHALL run first in every handler, before the Client_Limiter, any upstream call and any Store read (C44).
3. IF the request method is not the route's method, THEN THE Guard SHALL refuse with status 405.
4. IF `Sec-Fetch-Site` is present and is not `same-origin` or `none`, THEN THE Guard SHALL refuse with status 403.
5. IF a POST has an `Origin` header that differs from `new URL(request.url).origin`, THEN THE Guard SHALL refuse with status 403, using one URL parser for both sides.
6. IF a POST content type is not `application/json`, THEN THE Guard SHALL refuse with status 415.
7. IF a POST body is larger than 2 KB, THEN THE Guard SHALL stop reading at the cap and refuse with status 413.
8. IF a POST body is not a JSON object with only the keys `address` and `confirm`, each a string where present, THEN THE Guard SHALL refuse with status 400.
9. WHEN the route is `/api/count`, THE Guard SHALL refuse any query parameter with status 400.
10. WHEN the route is `/api/cities` or `/api/check`, THE Guard SHALL accept only the parameter `source` and SHALL refuse any other with status 400.
11. IF `source` is present and is not a registered key, THEN THE Guard SHALL refuse with status 400.
12. WHEN the route is `/api/check`, THE Guard SHALL require `source`.
13. THE Guard SHALL return refusals as `{ "state": "refused", "reason": "<fixed word>" }` with status 400, 403, 405, 413 or 415 and SHALL make no upstream call and no Store read before refusing (C44, C27).
14. WHEN the request carries no browser markers, as from the Kiro power or a script, THE Guard SHALL let it continue to the limits (C44).
15. THE Web_App SHALL grant no cross-origin read, and SHALL NOT send `Access-Control-Allow-Origin` (C44).

### Requirement 16: One client identity

**User Story:** As an owner, I want every limit keyed on one identity that a visitor cannot choose, so that header tricks and IPv6 rotation inside one block do not reset a limit (C45).

#### Acceptance Criteria

1. THE Web_App SHALL make the Client_Key with one function from `ipAddress(request)` of `@vercel/functions`, and SHALL NOT read `X-Forwarded-For`, `X-Real-IP` or any other header itself (C45).
2. WHEN the address is IPv4, THE Client_Key function SHALL keep it as is.
3. WHEN the address is IPv4-mapped IPv6, THE Client_Key function SHALL fold it to IPv4.
4. WHEN the address is any other IPv6, THE Client_Key function SHALL group it to its /64.
5. THE Client_Key function SHALL parse addresses with `ipaddr.js`.
6. IF the platform reports no address or an address that does not parse, THEN THE Web_App SHALL refuse with status 400.
7. THE Client_Key SHALL be used in the function that serves the request, and SHALL NOT be checked in middleware only (C45).

### Requirement 17: Limits

**User Story:** As an owner, I want a limit per client and a cap per upstream source, so that one visitor cannot take a city offline for everyone, and a counter outage does not remove the limits (C29, C38, C45).

#### Acceptance Criteria

1. THE Client_Limiter SHALL use an Upstash Ratelimit sliding window of 60 seconds with `Redis.fromEnv()`.
2. THE Client_Limiter SHALL allow per client in 60 seconds: 10 lookups, 5 checks, 60 counts and 60 cities requests.
3. IF a client exceeds its limit, THEN THE Web_App SHALL answer status 429 with a fixed body and SHALL make no upstream call.
4. THE Source_Limiter SHALL count in the Gate, across all clients, per upstream label in 60 seconds: `census` 300, `epa` 30, and each Source_Spec key 120 (C38, C45). The `census` cap is 300 because Census publishes no limit, ten parallel calls were clean in measurements, and one lookup can make up to 13 Census calls, so a cap of 120 allowed only about nine full lookups a minute for all visitors together.
5. IF a Source_Limiter cap is reached, THEN THE Gate SHALL return false and the engine SHALL treat that upstream as unavailable (C21, C42).
6. THE Web_App SHALL give the Counter_Store a timeout of 1 second.
7. IF the Counter_Store fails or answers after the timeout, THEN THE Web_App SHALL apply the Fallback_Limiter, which allows 20 calls per label in 60 seconds per instance and the client numbers of 17.2 per client (C45).
8. THE Web_App SHALL NOT leave any route or label without a limit while the Counter_Store is down.
9. THE Counter_Store keys SHALL carry no address, matched address, coordinates or confirm string (C40).
10. THE Counter_Store entries SHALL expire with their window (C45).

### Requirement 18: Response format and caching

**User Story:** As an owner, I want every response to have an exact shape and the right cache rules, so that no answer is cached under the wrong key and no route is fixed at build time (C27, C39, C50).

#### Acceptance Criteria

1. THE Web_App SHALL return each route's response with exact JSON keys and no extra keys (C27).
2. THE Web_App SHALL send `Content-Type: application/json; charset=utf-8` and `X-Content-Type-Options: nosniff` on every response.
3. THE Web_App SHALL send `Cache-Control: no-store` on every `/api/lookup` and `/api/check` response (C39).
4. WHEN `/api/count` succeeds, THE Web_App SHALL send `Cache-Control: public, s-maxage=600, stale-while-revalidate=60`.
5. WHEN `/api/cities` succeeds, THE Web_App SHALL send `Cache-Control: public, s-maxage=300, stale-while-revalidate=60`.
6. IF `/api/count` or `/api/cities` fails, THEN THE Web_App SHALL send `Cache-Control: no-store` (C50).
7. THE Web_App build output SHALL mark all four routes dynamic (C50).
8. THE Web_App SHALL return upstream error bodies, stack traces and library messages to no client, and SHALL map every failure to a state of C3 or a fixed refusal body (C27).

### Requirement 19: Lookup route

**User Story:** As a family member, I want to send an address and get the city's record or a clear reason there is no answer, so that I can act on a true statement (C3, C4, C5).

#### Acceptance Criteria

1. WHEN a POST passes the Guard and the Client_Limiter, THE `/api/lookup` route SHALL call `lookupAddress` with `{ address, confirm }` and the Gate.
2. THE `/api/lookup` route SHALL pass `SOCRATA_APP_TOKEN` as `deps.appToken` WHERE it is set.
3. WHEN `lookupAddress` returns an answer, THE `/api/lookup` route SHALL return the matched address, the class, the one matched record's material fields, the source name and URL, the source key, the record count and the source's own date, and nothing about other records (C5, C27).
4. WHEN `lookupAddress` returns a Non_Answer, THE `/api/lookup` route SHALL return its state and only the data listed for that state, with no class (C3).
5. THE `/api/lookup` route SHALL carry the typed address and confirm string in the request body only (C40).
6. THE `/api/lookup` route SHALL render no outside text as HTML and SHALL return outside text as plain strings with length caps (C25).
7. THE `/api/lookup` route SHALL NOT use the word "safe" or a synonym in any state, field or message (C4).
8. IF `lookupAddress` throws, THEN THE `/api/lookup` route SHALL return `source-unavailable` (C3).

### Requirement 20: Count route

**User Story:** As a visitor, I want to see Detroit's current record count, so that I can see the product reads a live city source.

#### Acceptance Criteria

1. WHEN a GET passes the Guard and the Client_Limiter, THE `/api/count` route SHALL call `census` for the Detroit spec and `sourceAsOf`, both through the Gate.
2. WHEN both succeed, THE `/api/count` route SHALL return `{ source, name, askedAt, asOf, total, counts, basis, version }` (C5, C27).
3. THE `/api/count` route SHALL return `askedAt` as the time of the upstream call and `asOf` as the source's own date, and SHALL NOT present `askedAt` as the record's date (C5).
4. IF the census call or the Gate fails, THEN THE `/api/count` route SHALL return status 503 with `{ "state": "source-unavailable" }` (C3).
5. THE `/api/count` route SHALL make no Store read (C17).

### Requirement 21: Cities route

**User Story:** As a visitor and a judge, I want to see each city's daily history and whether its data changed shape, so that I can see the product is watched.

#### Acceptance Criteria

1. WHEN a GET passes the Guard and the Client_Limiter, THE `/api/cities` route SHALL read the Store with the Reader_Role through `pg` 8.23.1 and a Pool attached with `attachDatabasePool`.
2. THE `/api/cities` route SHALL set `sslmode=verify-full` in code and a 5 second statement timeout (C23).
3. THE `/api/cities` route SHALL read the last 90 days per source, and WHERE `source` is present SHALL read that source only, using a parameterized query with the validated key as the one value (C20, C50).
4. THE `/api/cities` route SHALL pass every row through `parseStoredRow`, and SHALL drop a row that fails and flag its source (C16, C48).
5. THE `/api/cities` route SHALL return, per source: `key`, `name`, `publisherPage`, `city`, `state`, the latest status and `takenAt`, `stale`, `days` as `[{ day, status, total, counts }]`, and `fieldsChangedOn`.
6. THE `stale` value SHALL be true WHEN the latest successful day is older than 36 hours.
7. THE `fieldsChangedOn` value SHALL list the days whose fields hash differs from the day before.
8. THE `/api/cities` route SHALL return `name`, `publisherPage`, `city` and `state` from the reviewed specs and SHALL NOT read them from the Store (C17, C26).
9. IF the Store call fails or times out, THEN THE `/api/cities` route SHALL return status 503 with `{ "state": "store-unavailable" }`.
10. THE `/api/cities` route SHALL return a capped number of days and SHALL make no Store query when the Guard refuses the request (C50).

### Requirement 22: Check route

**User Story:** As a visitor, I want to see five real records and how we classified them, so that I can check our work without seeing anyone's address.

#### Acceptance Criteria

1. WHEN a GET with a registered `source` passes the Guard and the Client_Limiter, THE `/api/check` route SHALL call `checkSample` through the Gate.
2. THE `/api/check` route SHALL return the `checkSample` result, with exactly the documented keys and no house number or address text (C27, C40).
3. THE `/api/check` route SHALL NOT let the client choose the row ids or the count (C38).
4. IF `checkSample` fails, THEN THE `/api/check` route SHALL return a state with no class (C3).

### Requirement 23: Environment and no test doors

**User Story:** As an owner, I want the app to read only four named variables and to have no special caller, so that no door exists in production for tests (C37, C49).

#### Acceptance Criteria

1. THE Web_App SHALL read only `DATABASE_URL` (the Reader_Role), `KV_REST_API_URL`, `KV_REST_API_TOKEN` and `SOCRATA_APP_TOKEN` (optional) from the environment (C49).
2. THE Web_App SHALL validate each required variable at first use, and IF one is missing or malformed, THEN THE Web_App SHALL fail loudly with the variable's name only and never its value (C37, C40).
3. THE Web_App SHALL use no variable whose name starts with `NEXT_PUBLIC_` for any secret (C37).
4. THE Web_App SHALL hold no bypass header, token, parameter, environment switch, mock mode, fixture mode or debug output (C49).
5. WHEN the module loads, THE Web_App SHALL call `setDefaultResultOrder("ipv4first")` from `node:dns`.
6. THE Web_App SHALL list every variable name in `.env.example`.
7. THE `npm run build` command at the repository root SHALL build the Sources_Package first and then the Web_App.
8. THE Web_App SHALL pin every dependency version exactly, declare Next.js 16.4.6 and `engines.node` 24.x, and import `@aavi/sources` from the workspace.
9. THE root `package.json` SHALL add `apps/*` to `workspaces`.
10. THE Web_App SHALL make every outbound call through the Sources_Package and send no call to a URL taken from a request or an upstream reply (C22).

### Requirement 24: Logs

**User Story:** As a visitor, I want no log to hold my address, so that a typed address stays between me and the services that must read it (C40).

#### Acceptance Criteria

1. WHEN a request ends, THE Web_App SHALL write one log line with the route, the state, the source keys and the elapsed milliseconds.
2. THE Web_App SHALL NOT write the address, the confirm string, the matched address, coordinates or the Client_Key to any log, trace, store, counter or analytics (C40).
3. THE Web_App SHALL NOT trace an outbound call with its query string (C40).
4. WHEN a log line holds upstream text, THE Web_App SHALL escape it so it cannot forge a log line (C40).

### Requirement 25: Store schema

**User Story:** As an owner, I want the database to enforce the rules itself, so that a forged line or a leaked insert credential can add at most one well-formed row per source per day and can change nothing (C48).

#### Acceptance Criteria

1. THE `schema.sql` file SHALL be idempotent, so that a second run changes nothing.
2. THE `schema.sql` file SHALL create `sources(key text primary key)` and seed it with the ten registry keys.
3. THE `schema.sql` file SHALL create `census_days` with `source` referencing `sources`, `day`, `taken_at`, `status`, `version`, `basis`, `total`, `lead`, `grr`, `unknown`, `non_lead`, with primary key `(source, day)`.
4. THE `census_days` table SHALL require `status` to be `ok` or one of the seven census failure kinds.
5. WHEN `status` is `ok`, THE `census_days` table SHALL require `version` and every count to be present, whole, zero or above, and the four counts to sum to `total`.
6. WHEN `status` is not `ok`, THE `census_days` table SHALL require every count to be null.
7. THE `census_days` table SHALL require `version` to match the version pattern, and `basis` to be null or one of the two basis values.
8. THE `census_days` table SHALL require `day` to equal the UTC date of `taken_at`.
9. THE `census_days` table SHALL require `taken_at` to be not before 2026-11-17 and not more than 10 minutes in the future at insert time, by a trigger if a constraint cannot express it.
10. THE `schema.sql` file SHALL create `field_days` with `source` referencing `sources`, `day`, `taken_at`, `status` as `ok` or `field-list-failed`, `field_count`, `fields_hash`, with primary key `(source, day)`, the same day and time rules, and a `fields_hash` of 64 lowercase hexadecimal characters when `status` is `ok`.
11. THE `schema.sql` file SHALL give both tables the same columns as `CENSUS_TABLE` and `FIELDS_TABLE`.

### Requirement 26: Store setup script

**User Story:** As an owner, I want one terminal script that creates the roles with least privilege and writes the connection strings to files, so that no password passes through a console or a log (C37, C46, C48).

#### Acceptance Criteria

1. THE Setup_Script SHALL read the owner connection string from `DATABASE_OWNER_URL` only.
2. THE Setup_Script SHALL apply `schema.sql`.
3. THE Setup_Script SHALL create the Reader_Role and the Writer_Role in SQL, and SHALL generate each password with `crypto.randomBytes(24)` encoded base64url.
4. THE Setup_Script SHALL grant the Reader_Role `CONNECT`, `USAGE` on `public` and `SELECT` on the three tables.
5. THE Setup_Script SHALL grant the Writer_Role `CONNECT`, `USAGE` on `public`, and `INSERT` and `SELECT` on `census_days` and `field_days` only.
6. THE Setup_Script SHALL set `statement_timeout` to 5 seconds on both roles and SHALL give neither role `CREATE` on any schema.
7. THE Setup_Script SHALL write the two connection strings, each with `sslmode=verify-full`, to two file paths given as arguments, with file mode 0600.
8. IF a target file already exists, THEN THE Setup_Script SHALL refuse to overwrite it and print `exists`.
9. THE Setup_Script SHALL print only `created` or `exists` lines and SHALL NOT print a password or a connection string.
10. WHERE the `--rotate` option is given, THE Setup_Script SHALL set new passwords generated the same way.
11. THE Setup_Script SHALL connect with certificate checks on (C23).

### Requirement 27: Store attack script

**User Story:** As an owner, I want a script that tries to break the database's rules and tells me if anything lands, so that C48 is shown against a real database.

#### Acceptance Criteria

1. THE Attack_Script SHALL read `WRITER_URL` and `READER_URL` from the environment and run against a real database.
2. THE Attack_Script SHALL try, as the Writer_Role: an update, a delete, a same-day duplicate, a row dated tomorrow, an unknown source, a negative count, counts that do not sum, an unknown status and an insert into `sources`.
3. THE Attack_Script SHALL try, as the Reader_Role, an insert.
4. THE Attack_Script SHALL print one line per attempt, `refused` or `ACCEPTED`, with no connection string and no row content.
5. IF any attempt is accepted, THEN THE Attack_Script SHALL exit with status 1.
6. THE Attack_Script SHALL clean up nothing, because no attempt may land.
7. THE Attack_Script SHALL connect with certificate checks on (C23).

### Requirement 28: Prove against the live site

**User Story:** As an owner, I want one command that checks the deployed site end to end, so that a pass means the real routes answer correctly and not that a status code was 200.

#### Acceptance Criteria

1. THE Prove_Live command SHALL run as `npm run prove:live -- --base https://<domain>`.
2. IF the base is not an https URL, THEN THE Prove_Live command SHALL refuse and exit non-zero (C49).
3. THE Prove_Live command SHALL send no secret, use only what any visitor can use, and stay inside one client's limits (C49, C45).
4. THE Prove_Live command SHALL pass a step only on the exact shape and the expected content, and SHALL NOT pass on status 200 alone (C49).
5. THE Prove_Live command SHALL print upstream text with control characters escaped (C49).
6. WHEN step 1 runs, THE Prove_Live command SHALL call `/api/count` and require `total` above 200,000, the four counts to sum to `total`, and `asOf` present.
7. WHEN step 2 runs, THE Prove_Live command SHALL look up through `/api/lookup`, with the confirm step, choosing only a choice that contains the building's check word, as `scripts/prove.ts` does.
8. THE step 2 lookups SHALL expect: the Detroit demo lead building from `scripts/buildings.ts` `DEMO` answers `lead` from `detroit`; St. Louis City Hall answers from `stlouis`; Buffalo City Hall answers from `nys`; and San Francisco City Hall (San Francisco, CA 94102) answers `not-covered` with no class.
9. WHEN step 3 runs, THE Prove_Live command SHALL call `/api/cities` and require all ten keys, each with a name and an https `publisherPage`, and at least one `ok` day for `detroit`.
10. WHEN step 4 runs, THE Prove_Live command SHALL call `/api/check?source=detroit` and require 5 rows, each with exactly the documented keys, and no row value that looks like a home address (C27).
11. WHEN step 5 runs, THE Prove_Live command SHALL check the classifier locally with at least 1,000 generated cases: unknown is never shown as non-lead, lead on either side shows lead, and malformed values read unknown (C1, C2).
12. THE Prove_Live command SHALL print one plain line per step and end with `m7: pass` or `m7: fail`.
13. THE Prove_Live command SHALL exit 0 only on pass.
14. THE Prove_Live command SHALL use only the building addresses of public or commercial buildings and no family home (C40).

### Requirement 29: Tests

**User Story:** As a maintainer, I want property and unit tests that show each invariant, so that a change that breaks one fails the build (C1 to C50).

#### Acceptance Criteria

1. THE test suite SHALL include a property test that `candidatesFor` never returns a spec from another state or outside its lists, with at least 100 runs (C42).
2. THE test suite SHALL include a property test that the Combiner never answers while any Candidate is unavailable, and never answers when two Candidates answer, with 1,000 runs (C42).
3. THE test suite SHALL include a property test that a confirm string selects only when it equals a returned match under the canonical form, with 1,000 runs (C11).
4. THE test suite SHALL include property tests that `parseCensusLine` and `parseStoredRow` never accept a line that breaks any rule in Requirements 12 and 13, with at least 100 runs.
5. THE property tests in the Sources_Package SHALL use `RUNS_HEAVY` or at least 1,000 runs, as the existing scan test requires.
6. THE test suite SHALL include a unit test for every refusal in Requirement 15 and Requirement 16.6, each showing that no upstream call and no Store read was recorded (C44).
7. THE test suite SHALL show that 1,000 requests from one IPv6 /64 count as one client, and that a forged `X-Forwarded-For` has no effect (C45).
8. THE test suite SHALL show that a Counter_Store outage still limits requests and upstream calls (C45).
9. THE test suite SHALL check the exact response keys of every route (C27).
10. THE test suite SHALL show that a lookup leaves no address in the function logs (C40).
11. THE test suite SHALL show that the app's route list equals the four routes (C49).
12. THE test suite SHALL show that Prove_Live prints an ANSI escape literally and exits non-zero on a 200 response with an empty body (C49).
13. THE test suite SHALL show a Buffalo address against an Albany record in the nys source with the same number and street giving no match, a state source and a city source both matching giving `could-not-confirm-utility`, and a state source timing out while a city source matches giving `source-unavailable` (C42).
14. THE test suite SHALL show EPA returning a covered utility's name with the state still `not-covered` and no source call made, and an EPA timeout leaving the state `not-covered` (C43).
15. THE test suite SHALL show that a spec with a wide locality and neither `cityField` nor `zipField` fails validation (C42).
16. THE test suite SHALL show that a confirm string Census did not return, one offered for a different typed address, and one differing only in a directional each give `confirm-address` again (C11).
17. THE test files SHALL each open with a short comment saying what the file does not cover, and any fixture SHALL hold public buildings and counts only.
18. THE threat model's "Shown by" lines SHALL change only WHERE a test name changes, and no invariant SHALL be reworded.

### Requirement 30: Deployment guide

**User Story:** As an owner, I want exact steps for the Vercel project and the database scripts, so that I can deploy without guessing and without exposing a secret (C37).

#### Acceptance Criteria

1. THE `docs/deploy.md` file SHALL list the Vercel project settings a person enters: Root Directory `apps/web`, Node 24.x, the install command and the build command.
2. THE `docs/deploy.md` file SHALL list the four environment variable names, each scoped to Production only (C37).
3. THE `docs/deploy.md` file SHALL state that the Ignored Build Step is set so that only the production branch builds, and that the setting lives in Vercel's project settings and not in a file (C37).
4. THE `docs/deploy.md` file SHALL explain how to run the Setup_Script and the Attack_Script from a terminal.
5. THE `docs/deploy.md` file SHALL state that no owner-role or integration-created database credential belongs in the Vercel project (C37).
6. THE `docs/deploy.md` file SHALL hold no real value and no local path.
7. THE `docs/deploy.md` file SHALL follow the workspace writing rules: plain English, no em-dashes and no banned words.

### Requirement 31: Geocode fixtures for all ten cities

**User Story:** As a maintainer, I want to re-record only a city's geocoder fixtures through the geographies endpoint, so that the offline routing tests cover all ten cities, Detroit included, without touching any other recorded file.

#### Acceptance Criteria

1. WHEN the Fixture_Recorder runs as `npm run record-fixtures -w @aavi/sources -- <key> --geocode-only`, THE Fixture_Recorder SHALL re-record only that key's Geocode_Fixtures, through the geographies endpoint of the Geocoder (C20).
2. THE Fixture_Recorder SHALL write no file other than the key's Geocode_Fixtures in Geocode_Only_Mode.
3. WHERE Geocode_Only_Mode is used, THE Fixture_Recorder SHALL accept the key `detroit`.
4. IF the Fixture_Recorder runs without Geocode_Only_Mode and the key is `detroit`, THEN THE Fixture_Recorder SHALL refuse and write no file.
5. IF the key is not a registered key, THEN THE Fixture_Recorder SHALL refuse in both modes and write no file.
6. THE Geocode_Fixtures SHALL hold public buildings and counts only, recorded from live responses and never typed by hand.
7. THE test suite SHALL show that a Geocode_Only_Mode run for a key leaves every other fixture file of that key byte-identical, by comparing a hash of each file before and after the run.
8. THE offline routing tests SHALL cover all ten cities, with the Geocode_Fixtures of Detroit recorded through Geocode_Only_Mode and the Geocode_Fixtures of the other nine recorded through the full Fixture_Recorder.
9. THE offline routing tests SHALL make no network call.
