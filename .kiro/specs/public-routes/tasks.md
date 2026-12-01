# Implementation Plan: public-routes

## Overview

This plan builds milestone M7 in TypeScript (strict, ES modules, Node 22 or newer for `@aavi/sources`, Node 24.x for `apps/web`), as the design uses TypeScript. Tests use vitest and fast-check. Every property test and every example test is a required task, because the workspace rule says property tests are never optional. No task carries the `*` mark.

The plan has seven parts, matching the brief:

1. Census geography and locality codes: groups 1 and 2.
2. `lookupAddress` and the combiner: groups 3 and 8, with group 14 holding the tests that need recorded fixtures.
3. `checkSample`, EPA, `sourceAsOf`, `censusRow` and version 0.10.0: groups 4, 5, 6, 7 and 9.
4. The web app (guard, client identity, limits, routes, env, logs): groups 10, 15, 16, 17 and 18.
5. The store (`schema.sql`, `setup.mjs`, `attack.mjs`): groups 11 and 16.
6. `prove:live`: group 18.
7. Tests and `docs/deploy.md`: tests sit under each part, and group 19 holds the docs.

Rules for the whole plan:

- Every task has a `Files:` line that lists every file the task writes. A file named there is written by that task only inside its wave. See the shared file check in the Notes.
- Paths are relative to the repository root and are always spelled out in full.
- Tasks marked "Owner runs this task" need a live network, a terminal, or a hosted account. An agent does not run them. They are flagged and each lists the files it writes.
- Each test file opens with a short comment saying what the file does not cover. Fixtures hold public buildings and counts only. No fixture is typed by hand. Where a test needs a changed reply, it edits a recorded reply in memory.
- Every property test uses `numRuns: RUNS_HEAVY` from `test/helpers/propertyConfig.ts`, because `scan.test.ts` requires at least 1,000 runs in every `*.property.test.ts` file. This is stricter than the 100 runs in Requirement 29.1 and 29.4, and it matches the design.
- No new file may use an em-dash, a to-do marker, the word "safe" or a synonym in a string, or a banned word from the writing rules. `scan.test.ts` checks the first three.
- Decisions this plan makes that go past the design text:
  - `prove:live` lives in `apps/web/scripts/prove-live.ts`, not in `packages/sources/scripts`. The scan test bans `fetch(` and website code in `packages/sources`, so a script that calls our own deployed site must live in the web app. It reads the demo buildings from a new package export `@aavi/sources/buildings`.
  - `censusRow.ts` takes the four class names from `SEVERITY_ORDER` in `classify.ts` and writes no class literal itself, because `scan.test.ts` allows class literals only in `types.ts` and `classify.ts`.
  - `lookup.ts` gains `matchAtGeocoded`, a per-match entry point split out of `matchAddress`, so `lookupAtMatch` can reuse the one match path (C8) without a second Census call (Requirement 5.2). Behaviour of `matchAddress` and `lookup` does not change (Requirement 2.1, 2.2).
  - Counter_Store keys use a SHA-256 digest of the Client_Key, so no address text sits in a key (Requirement 17.9).
  - The recorder gains `--geocode-only` (task 2.2) so Detroit's geocoder fixtures can be re-recorded through the geographies endpoint. The full recorder still refuses Detroit. This lets the offline routing checks in task 14.1 cover all ten cities.
  - The `census` gate cap is 300 calls per 60 seconds across all clients, because one lookup can make up to 13 Census calls (Requirement 17.4).

## Tasks

- [x] 1. Spec locality codes and types
  - [x] 1.1 Add the M7 types to `src/types.ts`
    - Change `locality` to `{ city?: string; state: string; stateFips: string; placeGeoids?: readonly string[]; countyGeoids?: readonly string[] }`.
    - Add `GeoCodes`, `Point`, `WaterSystem` (`{ id, name }`), and add `geo: GeoCodes | null` and `point: Point | null` to `GeocoderMatch`.
    - Add `beforeRequest?(label: string): Promise<boolean>` to `Deps`.
    - Add the `not-covered` (with optional `waterSystems`) and `could-not-confirm-utility` (with `utilities`) members to the non-answer types, with no `class` field on either (C3). Add a `source` key to the answer type for the combined result.
    - This is the only task that writes `types.ts`. Later tasks import from it and never edit it.
    - Files: `packages/sources/src/types.ts`
    - _Requirements: 1.3, 3.1, 7.4, 8.1, 8.2, 8.3_

  - [x] 1.2 Add `stateFips` and a locality list to hand-built test specs
    - Each listed test builds a `SourceSpec` by hand. Give each a `stateFips` and, where it has neither `cityField` nor `zipField`, a `placeGeoids` list, so the files compile and still pass `assertValidSpec`.
    - Do not change what any test asserts.
    - Files: `packages/sources/test/accuracy.outcomes.test.ts`, `packages/sources/test/accuracy.wrongRecord.test.ts`, `packages/sources/test/confirm.rowPasses.test.ts`, `packages/sources/test/confirm.rowVerdict.test.ts`, `packages/sources/test/dialect.arcgis.property.test.ts`, `packages/sources/test/gate.notseen.property.test.ts`, `packages/sources/test/gate.test.ts`, `packages/sources/test/gate.totals.property.test.ts`, `packages/sources/test/gate.unlistedpass.property.test.ts`, `packages/sources/test/gate.verdict.property.test.ts`, `packages/sources/test/lookup.ckan.property.test.ts`, `packages/sources/test/lookup.diagnostics.test.ts`, `packages/sources/test/lookup.test.ts`, `packages/sources/test/lookup.timeout.property.test.ts`, `packages/sources/test/lookup.zip.property.test.ts`, `packages/sources/test/overall.exhaustive.test.ts`, `packages/sources/test/rowPasses.property.test.ts`, `packages/sources/test/sample.ckan.property.test.ts`, `packages/sources/test/sample.test.ts`, `packages/sources/test/spec.socrata.property.test.ts`, `packages/sources/test/specs.test.ts`, `packages/sources/test/where.property.test.ts`, `packages/sources/test/where.test.ts`
    - _Requirements: 2.1, 3.1, 3.2_

  - [x] 1.3 Extend the spec validator in `src/spec.ts`
    - Allow the keys `city`, `state`, `stateFips`, `placeGeoids`, `countyGeoids` in `locality`, and no others.
    - Require `stateFips` to be exactly 2 digits. Require a present `placeGeoids` to be a non-empty array of 7-digit codes that each start with `stateFips`. Require a present `countyGeoids` to be a non-empty array of 5-digit codes that each start with `stateFips`.
    - Refuse a locality that holds both lists. Refuse a locality with no `placeGeoids` when the spec declares neither `cityField` nor `zipField`.
    - Keep the existing city rule: `locality.city` is still required when the spec has no `zipField`.
    - Files: `packages/sources/src/spec.ts`
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5_

  - [x] 1.4 Write the Census codes into the ten spec files
    - Set `stateFips` and the list for each city exactly as Requirement 3.6 gives them: akron state 39, place 3901000; dallas state 48, place 4819000; dc state 11, place 1150000; denver state 08, place 0820000; detroit state 26, place 2622000; norfolk state 51, place 5157000; nys state 36, no list; philadelphia state 42, place 4260000; pittsburgh state 42, county 42003; stlouis state 29, place 2965000.
    - Add `zipField` to `nys.json` and `pittsburgh.json`. This needs a live network: find the ZIP column name with the existing field-list command (`npm run gate -- nys`, then `pittsburgh`), and use only a name the source publishes. If a source has no ZIP column, stop and ask the owner, because Requirement 3.5 would then refuse the spec.
    - Run `npm test -w @aavi/sources`. Fix any pinned expectation in the two spec tests listed here, and nothing else.
    - Files: `packages/sources/sources/akron.json`, `packages/sources/sources/dallas.json`, `packages/sources/sources/dc.json`, `packages/sources/sources/denver.json`, `packages/sources/sources/detroit.json`, `packages/sources/sources/norfolk.json`, `packages/sources/sources/nys.json`, `packages/sources/sources/philadelphia.json`, `packages/sources/sources/pittsburgh.json`, `packages/sources/sources/stlouis.json`, `packages/sources/test/specs.test.ts`, `packages/sources/test/specs.knownNine.test.ts` (only if its pinned expectations fail)
    - _Requirements: 3.6, 3.7_

  - [x] 1.5 Write unit tests for the locality rules
    - Cover each refusal in Requirement 3.1 to 3.5, including a wide locality with neither `cityField` nor `zipField` (Requirement 29.15).
    - Check that the ten registered specs carry the codes in Requirement 3.6, that nys and pittsburgh declare `zipField`, and that each registered spec passes the validator.
    - Files: `packages/sources/test/spec.locality.test.ts`
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 29.15, 29.17_

- [x] 2. Geocoder reads Census geography
  - [x] 2.1 Switch `src/geocode.ts` to the geographies endpoint
    - Change the URL constant to `https://geocoding.geo.census.gov/geocoder/geographies/onelineaddress`. Keep the constant name `GEOCODER_URL`. Define benchmark `Public_AR_Current`, vintage `Current_Current` and format `json` as constants beside it. The typed text stays the one `address` value in `URLSearchParams` (C20).
    - Add `geo` and `point` to each match as Requirement 1.4 to 1.8 say. Set `geo` to null when `States` or `Counties` is missing, empty or holds more than one entry, or when a code fails its digit check. Set `placeGeoid` from `Incorporated Places[0].GEOID`, or null when that layer is empty. Set `point` to null unless both `x` and `y` are finite.
    - Return only values of our own types. Never pass a raw Census object to the caller (C25, C27).
    - Needs a live network for one check: confirm the reply holds the `States`, `Counties` and `Incorporated Places` layers without a `layers` parameter. If it does not, add a `layers` constant, and no other new request parameter.
    - Run the existing tests. If one pins the old path, fix it. `privacy.buildings.property.test.ts` is the only test that names `locations`.
    - Files: `packages/sources/src/geocode.ts`, `packages/sources/test/privacy.buildings.property.test.ts` (only if it pins the old path)
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9_

  - [x] 2.2 Add `--geocode-only` mode to the fixture recorder
    - In `packages/sources/scripts/record-fixtures.ts`, accept the option `--geocode-only`: `npm run record-fixtures -w @aavi/sources -- <key> --geocode-only`. In this mode the recorder re-records only that key's `geocode.json` and `geocode-candidate-*.json`, through the geographies endpoint of the geocoder from task 2.1. It writes no other file.
    - Allow the key `detroit` in this mode and in no other. The full recorder keeps refusing Detroit and writes no file when it does.
    - Refuse an unknown key, and any option other than `--geocode-only`, before any request, in both modes. Write no file when refusing.
    - Put the recording step in an exported function that takes the fixtures folder and the fetch function as arguments, so a test can run it against a temporary copy with a stubbed fetch and no network.
    - Record from live responses only. Never type a fixture by hand, and record public buildings only.
    - This is the only task that writes `record-fixtures.ts`.
    - Files: `packages/sources/scripts/record-fixtures.ts`
    - _Requirements: 31.1, 31.2, 31.3, 31.4, 31.5, 31.6_

  - [x] 2.3 Write tests for `--geocode-only`
    - Copy a key's recorded fixture folder to a temporary folder, hash every file, run the exported recording function in this mode with a stubbed fetch, and hash again. Every file other than `geocode.json` and `geocode-candidate-*.json` must have the same hash before and after. Build the stubbed reply in memory from a recorded `geocode.json`, not by hand.
    - Check the mode accepts `detroit`, the full recorder still refuses `detroit` and writes no file, an unregistered key is refused in both modes with no file written, and an unknown option is refused before any request.
    - Open the file with a short comment saying it does not cover live Census calls.
    - Files: `packages/sources/test/record.geocodeOnly.test.ts`
    - _Requirements: 31.2, 31.3, 31.4, 31.5, 31.7, 29.17_

- [x] 3. Engine groundwork
  - [x] 3.1 Gate upstream calls in `src/feed.ts` and `src/confirm.ts`
    - Before the one `guardedJson` call in `feed.ts`, call `deps.beforeRequest(spec.key)` when it is supplied. When it returns false, do not make the request, and return the same failed-read result the feed already returns for an unavailable source.
    - In `confirm.ts`, call `deps.beforeRequest('census')` before the row confirmation geocode call. When it returns false, treat that row as the geocoder failing, which the code already maps to `source-unavailable`.
    - Call the gate once per logical request. `net.ts` stays unaware of the gate, and a redirect inside `guardedFetch` does not call it again.
    - Add no clock read to `confirm.ts`.
    - Files: `packages/sources/src/feed.ts`, `packages/sources/src/confirm.ts`
    - _Requirements: 7.4, 7.5, 7.6, 7.7, 7.8_

  - [x] 3.2 Split the per-match step out of `matchAddress` in `src/lookup.ts`
    - Export `matchAtGeocoded(spec, match, deps)`, which does everything `matchAddress` does after Census returns one match: split the address, read candidates, confirm rows, apply the C7 rule.
    - Export a small helper that picks the match from a list of Census matches by the rules in force before M7 (single match, `confirm-address`, `more-than-one-address`, the 10-entry choices cap), so `lookupAddress` reuses it.
    - `matchAddress` and `lookup` call these and return exactly what they return today.
    - Add no clock read to `lookup.ts`.
    - Files: `packages/sources/src/lookup.ts`
    - _Requirements: 2.1, 2.2, 5.5, 6.2_

  - [x] 3.3 Update `test/scan.test.ts` for M7
    - Skip `src/epa.ts` in the word and acronym check (`EPA`, water system boundary words), the way `pittsburghHomes` is allowed. Keep the rule that no other file holds those words, and keep the forbidden website and database imports.
    - Add `src/censusRow.ts` to the files allowed to use `Date`. Keep `lookup.ts`, `confirm.ts` and `answer.ts` free of any clock word. Do not add `route.ts` to those three.
    - Widen the `guardedJson` argument check so a call may take its URL from the geocoder constant, `spec.endpoint`, `url`, or the one EPA constant.
    - Change the absolute URL check from one entry to two: the geocoder constant in `src/geocode.ts` and the EPA constant in `src/epa.ts`. `src/epa.ts` sorts before `src/geocode.ts` in the scan order, so list them in that order.
    - Rename the affected test titles to match. Leave the `numRuns` rule as it is.
    - This is the only task that writes `scan.test.ts`.
    - Files: `packages/sources/test/scan.test.ts`
    - _Requirements: 7.3, 10.10, 10.11, 14.4, 14.5, 29.5_

- [x] 4. Source date for the routes
  - [x] 4.1 Add `sourceAsOf` to `src/asof.ts`
    - Export `sourceAsOf(spec, deps)`. It returns the source's own date, `date not published` or `date unavailable`, and never reads the clock (C5).
    - When `deps.beforeRequest` is supplied, call it with the spec key before the request. If the asof read already passes through the gated feed read, make sure the gate is called exactly once.
    - Files: `packages/sources/src/asof.ts`
    - _Requirements: 11.1, 11.2, 11.3_

  - [x] 4.2 Write unit tests for `sourceAsOf`
    - Check the three outputs, that the clock is never read, that the gate is called once with the spec key, and that a false gate gives `date unavailable`.
    - Use the recorded layer fixtures that already exist.
    - Files: `packages/sources/test/asof.source.test.ts`
    - _Requirements: 11.1, 11.2, 11.3, 29.17_

- [x] 5. Census row module
  - [x] 5.1 Create `src/censusRow.ts`
    - Export `parseCensusLine`, `parseFieldsLine`, `dayRows`, `parseStoredRow`, `CENSUS_TABLE`, `FIELDS_TABLE` and `rowValues`, with the types and the fixed `RowReason` codes the design lists.
    - Follow Requirement 12 and 13 line by line: exact key sets, the 0.1.0 shape without `basis`, the seven census failure kinds, `field-list-failed`, registry check on `source`, whole-number counts that sum to `total`, version pattern, basis values, `takenAt` window (not before 2026-11-17, not more than 10 minutes ahead), hash and field-count limits using `MAX_FIELD_COUNT`, rejection of any extra key including `__proto__`, drop of `rawCounts`, a line cap, and refusals that carry no line content (C46).
    - Take the four count keys from `SEVERITY_ORDER` in `classify.ts`. Write no class name as a string here.
    - No database client and no file access (C17).
    - Files: `packages/sources/src/censusRow.ts`
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 12.9, 12.10, 12.11, 12.12, 12.13, 12.14, 12.15, 12.16, 12.17, 13.1, 13.2, 13.4, 13.5, 13.6, 13.7, 13.9_

  - [x] 5.2 Write property test for the census line parser
    - **Property 4: The census line parser accepts only well-formed lines**
    - Generate lines that break one rule at a time (unregistered source, counts not summing, bad version, bad basis, `takenAt` out of range, bad hash, extra key, oversized line) and check `parseCensusLine`, `parseFieldsLine` and `parseStoredRow` refuse each one with a `RowReason` that holds no line content.
    - Tag with a comment `Feature: public-routes, Property 4`. Use `numRuns: RUNS_HEAVY`.
    - Files: `packages/sources/test/censusRow.property.test.ts`
    - **Validates: Requirements 12.7, 12.8, 12.9, 12.10, 12.11, 12.12, 12.13, 13.2, 29.4**

  - [x] 5.3 Write unit tests for the census row module
    - Cover accepted success and failure lines for both parsers, the 0.1.0 shape, `rawCounts` dropped, `dayRows` keeping the earliest success per source and UTC day (or the earliest failure), the column order of `CENSUS_TABLE` and `FIELDS_TABLE`, and `rowValues`.
    - Files: `packages/sources/test/censusRow.test.ts`
    - _Requirements: 12.2, 12.4, 12.5, 12.6, 12.14, 12.15, 13.1, 13.4, 13.5, 13.6, 13.7, 29.17_

- [x] 6. EPA water system names
  - [x] 6.1 Create `src/epa.ts`
    - Export `EPA_WATER_BOUNDARY_URL` and `epaSystemsAt(point, deps)`. Send `inSR=4326`, `spatialRel=intersects`, `outFields=PWSID,PWS_Name`, `returnGeometry=false` and `f=json`, build the geometry from two finite numbers, and use an 8 second timeout.
    - Return at most 3 systems. Accept an `id` only when it matches `^[A-Z]{2}[0-9]{7}$`. Strip control characters from `name` and cut it at 80 characters. Return null on any failure, timeout, wrong shape or invalid entry.
    - Carry no class and no link, and never choose a source (C43). Re-export `WaterSystem` from `types.ts`.
    - Files: `packages/sources/src/epa.ts`
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7_

  - [x] 6.2 Write unit tests for `epaSystemsAt`
    - Check the exact query string, the 3-entry cap, id and name rules, and null for a timeout, a failed call, a wrong shape and an invalid entry. Build replies inside the test from the field names the code reads. Add no fixture file.
    - Files: `packages/sources/test/epa.test.ts`
    - _Requirements: 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 29.17_

- [x] 7. Check our work sampler
  - [x] 7.1 Add `checkSample` to `src/sample.ts`
    - Export `CHECK_COUNT = 5` and `checkSample(spec, deps)`. Use the existing row-id draw and read each row by id, asking only for the row id and the fields the classifier reads, never an address, house number, street or town field.
    - Return `{ source, asOf, rows }`, where each row is `{ rowId, parts, class }` and each present part is `{ raw, class }` with `raw` as plain text cut at 120 characters. Drop a row whose id fails the dialect's id rule. Classify with `classifyRecord` (C8). Any failed read returns a non-answer with no class (C3).
    - Write no class name as a string literal.
    - Files: `packages/sources/src/sample.ts`
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8_

  - [x] 7.2 Write unit tests for `checkSample`
    - Check exactly 5 rows, the exact keys, the field list asked for (no address fields), the 120 character cut, a bad row id dropped, and a failed read giving a non-answer. Use the recorded fixtures already in `test/fixtures`.
    - Files: `packages/sources/test/sample.check.test.ts`
    - _Requirements: 9.1, 9.3, 9.4, 9.5, 9.6, 9.8, 29.17_

- [x] 8. Candidate finder, combiner and `lookupAddress`
  - [x] 8.1 Create `src/route.ts` with the candidate finder, `lookupAtMatch` and the combiner
    - Export `candidatesFor(geo, specs)`: registry order, exact string comparison of codes, same state only, no `placeGeoids` match when `placeGeoid` is null, specs with neither list match on state alone (C42).
    - Export `lookupAtMatch(spec, match, deps)` as a wrapper over `matchAtGeocoded` from task 3.2 and `buildAnswer`, with the same error mapping to `source-unavailable`.
    - Export a pure `combine(results, specs)` that applies Requirement 6.3 to 6.7 in that order and never attaches a class to a non-answer. Export the canonical-form helper for confirm strings (NFC, trim, collapse spaces, upper case).
    - Add no `Date`. Add no `ckan` word. Add no class name as a string literal.
    - Files: `packages/sources/src/route.ts`
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 5.6, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9_

  - [x] 8.2 Write property test for the candidate finder
    - **Property 1: Candidates never cross a state or locality boundary**
    - Generate geo codes and spec lists. Check `candidatesFor` returns no spec from another state, no spec outside its lists, and keeps registry order.
    - Tag with `Feature: public-routes, Property 1`. Use `numRuns: RUNS_HEAVY`.
    - Files: `packages/sources/test/route.candidatesFor.property.test.ts`
    - **Validates: Requirements 4.2, 4.3, 4.4, 4.5, 29.1**

  - [x] 8.3 Write property test for the combiner
    - **Property 2: The combiner never answers while a candidate is unresolved**
    - Generate sets of candidate outcomes. Check `combine` never answers while any is unavailable, never answers when two answer, follows the order 6.3 to 6.7, and never puts a class on a non-answer.
    - Tag with `Feature: public-routes, Property 2`. Use `numRuns: RUNS_HEAVY`.
    - Files: `packages/sources/test/route.combiner.property.test.ts`
    - **Validates: Requirements 6.3, 6.4, 6.5, 6.8, 6.9, 29.2**

  - [x] 8.4 Add `lookupAddress`, the time budget and EPA to `src/route.ts`
    - Export `lookupAddress(input, deps)`. Validate `address` (string, trimmed non-empty, at most 100 characters) and `confirm` (string of at most 200 characters when present), else `address-not-found`.
    - Call `deps.beforeRequest('census')`, then the geocoder once. When the gate returns false, return `source-unavailable`. Choose the match by the pre-M7 rule when `confirm` is absent. When `confirm` is present, answer only if exactly one match from this same call equals it under the canonical form, else return `confirm-address` (one match) or `more-than-one-address` (several). Never send, return or log `confirm`.
    - With a null `geo`, return `could-not-confirm-utility` with no source call. With no candidate, return `not-covered`, and call the EPA reader once at the match's point when the point is not null, behind `beforeRequest('epa')`, adding `waterSystems` only when it returns systems.
    - Run all candidates in parallel with `lookupAtMatch`. Hold one 25 second timer in this file (a `Promise.race` with a timer that is always cleared). A candidate still running at the end counts as `source-unavailable`.
    - Parse each `publisherPage` with the WHATWG URL parser, require https, and return the parsed `href`. A failing page makes the whole lookup `source-unavailable`. Return `source` on a single answer.
    - Any throw becomes `source-unavailable` (C3).
    - Files: `packages/sources/src/route.ts`
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 5.10, 5.11, 6.1, 6.6, 7.1, 7.2, 7.3, 7.5, 7.6, 8.3, 8.4, 8.5, 8.6, 10.8, 10.9_

  - [x] 8.5 Write property test for the confirm string
    - **Property 3: A confirm string selects only an exact, returned match**
    - Generate lists of Census matches and confirm strings, including strings that differ by case, spacing and Unicode form. Check `lookupAddress` answers only when exactly one match equals the confirm string under the canonical form, and otherwise returns `confirm-address` or `more-than-one-address`.
    - Tag with `Feature: public-routes, Property 3`. Use `numRuns: RUNS_HEAVY`.
    - Files: `packages/sources/test/route.confirm.property.test.ts`
    - **Validates: Requirements 5.6, 5.7, 29.3**

- [x] 9. Package version and exports
  - [x] 9.1 Set version 0.10.0 and add the buildings export
    - Set `0.10.0` in `packages/sources/package.json` and in the four tests that pin `0.9.0`.
    - Add an `exports` entry `"./buildings"` that points at `dist/scripts/buildings.js` and its types, so the web app's `prove:live` can read `BUILDINGS`, `DEMO` and `buildingAddress`. Add no runtime dependency. The lockfile is updated in task 10.3, not here.
    - Files: `packages/sources/package.json`, `packages/sources/test/bundle.test.ts`, `packages/sources/test/census.property.test.ts`, `packages/sources/test/census.test.ts`, `packages/sources/test/package.test.ts`
    - _Requirements: 14.1, 14.3, 23.8_

  - [x] 9.2 Export the new package surface from `src/index.ts`
    - Export `lookupAddress`, `lookupAtMatch`, `candidatesFor`, `combine`, `epaSystemsAt`, `checkSample`, `CHECK_COUNT`, `sourceAsOf`, the `censusRow` functions and table constants, and the new types (`GeoCodes`, `Point`, `WaterSystem`, the new non-answer types, the row types). Keep every existing export.
    - Update the export list the index test pins. Use static imports only (Requirement 14.2).
    - This is the only task that writes `index.ts`.
    - Files: `packages/sources/src/index.ts`, `packages/sources/test/index.test.ts`
    - _Requirements: 6.2, 9.1, 10.1, 11.1, 12.1, 13.1, 13.4, 14.2_

- [x] 10. Web workspace
  - [x] 10.1 Add `apps/*` to the root `package.json`
    - Add `apps/*` to `workspaces`. Make `build` run the sources build first and then the web build. Add `test` so it runs both workspaces, and add `"prove:live": "npm run prove:live -w @aavi/web --"`, in the same style as the existing `prove` script.
    - Files: `package.json`
    - _Requirements: 23.7, 23.9, 28.1_

  - [x] 10.2 Create the `apps/web` scaffold
    - Create `apps/web/package.json` named `@aavi/web`, private, ES module, `engines.node` `24.x`, Next.js 16.4.6, and exact pins for `@aavi/sources` (0.10.0 from the workspace), `@upstash/ratelimit`, `@upstash/redis`, `@vercel/functions`, `ipaddr.js`, `pg` 8.23.1, `@types/pg`, `typescript`, `vitest`, `fast-check` and `@types/node`. Find the latest stable version of each with `npm view <name> version` and pin it with no range and no pre-release.
    - Add scripts: `build` (`next build`), `test` (`vitest --run`), and `prove:live` (`node --dns-result-order=ipv4first scripts/prove-live.ts`).
    - Create a strict `tsconfig.json`, a `next.config.ts` with no custom headers and no CORS settings, and a `vitest.config.ts`.
    - Files: `apps/web/package.json`, `apps/web/tsconfig.json`, `apps/web/next.config.ts`, `apps/web/vitest.config.ts`
    - _Requirements: 15.1, 15.15, 23.8_

  - [x] 10.3 Refresh the lockfile
    - Run `npm install` at the repository root so `package-lock.json` holds the `apps/web` workspace, its exact pins, and the 0.10.0 entry for `@aavi/sources`. Do not edit the lockfile by hand.
    - This is the only task that writes `package-lock.json`.
    - Files: `package-lock.json`
    - _Requirements: 14.1, 23.8, 23.9_

- [x] 11. Store files
  - [x] 11.1 Write `apps/web/db/schema.sql`
    - Make it idempotent. Create `sources` and seed the ten registry keys. Create `census_days` and `field_days` with the columns, order and primary keys in Requirement 25 and the check constraints for status, counts, sum, version pattern, basis, `day` equal to the UTC date of `taken_at`, hash pattern and field count. Use a trigger for the `taken_at` window (not before 2026-11-17, not more than 10 minutes ahead at insert).
    - Files: `apps/web/db/schema.sql`
    - _Requirements: 25.1, 25.2, 25.3, 25.4, 25.5, 25.6, 25.7, 25.8, 25.9, 25.10, 25.11_

  - [x] 11.2 Write `apps/web/db/setup.mjs`
    - Read `DATABASE_OWNER_URL` only. Apply `schema.sql`. Create `aavi_reader` and `aavi_writer` with passwords from `crypto.randomBytes(24)` encoded base64url. Grant the reader `CONNECT`, `USAGE` on `public` and `SELECT` on the three tables. Grant the writer `CONNECT`, `USAGE` on `public`, and `INSERT` and `SELECT` on `census_days` and `field_days` only. Set a 5 second `statement_timeout` on both roles, and grant `CREATE` to neither.
    - Write the two connection strings, each with `sslmode=verify-full`, to two paths given as arguments, mode 0600. Refuse to overwrite an existing file and print `exists`. Print only `created` or `exists`. Support `--rotate`. Connect with certificate checks on.
    - Files: `apps/web/db/setup.mjs`
    - _Requirements: 26.1, 26.2, 26.3, 26.4, 26.5, 26.6, 26.7, 26.8, 26.9, 26.10, 26.11_

  - [x] 11.3 Write `apps/web/db/attack.mjs`
    - Read `WRITER_URL` and `READER_URL`. As the writer, try an update, a delete, a same-day duplicate, a row dated tomorrow, an unknown source, a negative count, counts that do not sum, an unknown status and an insert into `sources`. As the reader, try an insert.
    - Print one line per attempt, `refused` or `ACCEPTED`, with no connection string and no row content. Exit 1 if any attempt is accepted. Clean up nothing. Connect with certificate checks on.
    - Files: `apps/web/db/attack.mjs`
    - _Requirements: 27.1, 27.2, 27.3, 27.4, 27.5, 27.6, 27.7_

- [x] 12. Checkpoint A: package and workspace
  - Run `npm install`, `npm run build -w @aavi/sources` and `npm test -w @aavi/sources`. The package test script also runs `npm run gen`, which rewrites the git-ignored `src/registry.generated.ts`. This checkpoint writes no tracked file.
  - Ensure all tests pass, ask the user if questions arise.
  - Files: none
  - _Requirements: 2.1, 2.2, 14.4, 14.5_

- [x] 13. Owner runs this task: re-record fixtures from live responses
  - Needs a live network. Owner runs this from a terminal after checkpoint A, with `SOCRATA_APP_TOKEN` set if you have one.
  - For each of the nine non-Detroit keys, run `npm run record-fixtures -w @aavi/sources -- <key>`. The recorder now calls the geographies endpoint, so each `geocode.json` and `geocode-candidate-*.json` carries the Census geography layers.
  - For Detroit, run `npm run record-fixtures -w @aavi/sources -- detroit --geocode-only`. The full recorder refuses Detroit by design, so this mode is the only way to record it, and it writes only Detroit's `geocode.json` and `geocode-candidate-*.json`. Detroit's other fixtures stay as they are.
  - Then run `npm test -w @aavi/sources`. If a replay test fails because a city's live data moved, do not edit a spec or a test. Report it to the owner.
  - Fixtures hold public buildings and counts only.
  - Files: `packages/sources/test/fixtures/akron/*.json`, `packages/sources/test/fixtures/dallas/*.json`, `packages/sources/test/fixtures/dc/*.json`, `packages/sources/test/fixtures/denver/*.json`, `packages/sources/test/fixtures/detroit/geocode.json`, `packages/sources/test/fixtures/detroit/geocode-candidate-*.json`, `packages/sources/test/fixtures/norfolk/*.json`, `packages/sources/test/fixtures/nys/*.json`, `packages/sources/test/fixtures/philadelphia/*.json`, `packages/sources/test/fixtures/pittsburgh/*.json`, `packages/sources/test/fixtures/stlouis/*.json`
  - _Requirements: 1.3, 31.3, 31.6, 31.8, 29.17_

- [x] 14. Tests that read the recorded fixtures
  - [x] 14.1 Write unit tests for the geocoder's geography reading
    - Using the recorded `geocode.json` of each of the ten cities (Detroit's recorded with `--geocode-only`, the other nine with the full recorder), check `geo` and `point` and that the codes equal the spec's locality (this is the live read behind Requirement 3.6). Also check, for each of the ten, that `candidatesFor` on the recorded match includes the city's own spec. Make no network call.
    - Edit a recorded reply in memory to check: `States` or `Counties` missing, empty or doubled gives `geo` null; a code of the wrong length gives `geo` null; an empty `Incorporated Places` gives `placeGeoid` null; a non-finite `x` or `y` gives `point` null; no raw Census object is returned. Check the request carries only the `address` value from the visitor.
    - Files: `packages/sources/test/geocode.geo.test.ts`
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 3.6, 31.8, 31.9, 29.17_

  - [x] 14.2 Write unit tests for overlap and cross-town cases
    - A Buffalo address against an Albany record in the nys source with the same number and street gives no match. A state source and a city source both matching gives `could-not-confirm-utility`. A state source timing out while a city source matches gives `source-unavailable`.
    - Files: `packages/sources/test/route.overlap.test.ts`
    - _Requirements: 6.3, 6.5, 29.13, 29.17_

  - [x] 14.3 Write unit tests for `not-covered` and EPA
    - EPA returning a covered utility's name leaves the state `not-covered` and makes no source call. An EPA timeout leaves the state `not-covered`. A null `point` makes no EPA call. A null `geo` gives `could-not-confirm-utility` with no source call.
    - Files: `packages/sources/test/route.notCovered.test.ts`
    - _Requirements: 5.9, 5.10, 10.8, 10.9, 29.14, 29.17_

  - [x] 14.4 Write unit tests for confirm handling
    - A confirm string Census did not return, one offered for a different typed address, and one that differs only in a directional each give `confirm-address` again. Check the argument limits (non-string address, over 100 characters, confirm over 200 characters give `address-not-found`), that Census is called once, and that `confirm` is never sent to a city.
    - Files: `packages/sources/test/route.confirm.test.ts`
    - _Requirements: 5.2, 5.3, 5.4, 5.6, 5.7, 5.8, 29.16, 29.17_

  - [x] 14.5 Write unit tests for the gate
    - Check the labels (`census`, `epa`, the spec key), that a false gate stops that request and counts that upstream as unavailable, that the row confirmation geocode call is gated with `census`, and that no upstream call happens outside the gated paths.
    - Files: `packages/sources/test/route.gate.test.ts`
    - _Requirements: 7.4, 7.5, 7.6, 7.7, 7.8, 29.17_

  - [x] 14.6 Write unit tests for the time budget
    - Use fake timers. A candidate still running at 25 seconds counts as `source-unavailable`, the timer is cleared when the work ends, and `lookup.ts`, `confirm.ts` and `answer.ts` stay free of timer words.
    - Files: `packages/sources/test/route.budget.test.ts`
    - _Requirements: 7.1, 7.2, 7.3, 29.17_

  - [x] 14.7 Write unit tests for the utility list and non-answer shapes
    - A `publisherPage` that is not https, or does not parse, makes the lookup `source-unavailable`. Check the parsed `href` is returned. Check every non-answer has exactly its state plus only its listed data, with no class.
    - Files: `packages/sources/test/route.utilities.test.ts`
    - _Requirements: 8.1, 8.3, 8.4, 8.5, 8.6, 29.17_

- [x] 15. Web foundations: env, identity, guard, limits, response, logs
  - [x] 15.1 Write `apps/web/src/env.ts`
    - Read only `DATABASE_URL`, `KV_REST_API_URL`, `KV_REST_API_TOKEN` and `SOCRATA_APP_TOKEN` (optional). Validate each required value at first use, and fail with the variable name only, never the value. Call `setDefaultResultOrder('ipv4first')` from `node:dns` when the module loads. No `NEXT_PUBLIC_` variable, no mock mode, no bypass.
    - Files: `apps/web/src/env.ts`
    - _Requirements: 23.1, 23.2, 23.3, 23.4, 23.5_

  - [x] 15.2 Write unit tests for `env.ts`
    - A missing or malformed variable fails with its name and never its value. The optional token may be absent. No other variable is read.
    - Files: `apps/web/test/env.test.ts`
    - _Requirements: 23.1, 23.2, 23.4, 23.5, 29.17_

  - [x] 15.3 Write `apps/web/src/clientKey.ts`
    - `clientKey(request)` takes the address only from `ipAddress(request)` of `@vercel/functions` and parses it with `ipaddr.js`. IPv4 stays as is. IPv4-mapped IPv6 folds to IPv4. Other IPv6 groups to its /64. A missing or unparseable address returns null. Read no header.
    - Files: `apps/web/src/clientKey.ts`
    - _Requirements: 16.1, 16.2, 16.3, 16.4, 16.5, 16.6_

  - [x] 15.4 Write unit tests for `clientKey.ts`
    - Check each folding rule, that 1,000 addresses inside one /64 give one key, that a forged `X-Forwarded-For` or `X-Real-IP` has no effect, and that a missing or bad address gives null.
    - Files: `apps/web/test/clientKey.test.ts`
    - _Requirements: 16.1, 16.2, 16.3, 16.4, 16.5, 16.6, 29.7, 29.17_

  - [x] 15.5 Write `apps/web/src/fallbackLimiter.ts`
    - An in-memory sliding window per key. It allows 20 calls per label in 60 seconds per instance, and the per-client numbers of Requirement 17.2. It drops expired entries so memory stays bounded.
    - Files: `apps/web/src/fallbackLimiter.ts`
    - _Requirements: 17.2, 17.7, 17.8_

  - [x] 15.6 Write `apps/web/src/response.ts`
    - Build every response with `Content-Type: application/json; charset=utf-8` and `X-Content-Type-Options: nosniff`. Provide the fixed refusal body `{ "state": "refused", "reason": "<word>" }`, the fixed 429 body, and the cache header sets: `no-store` for lookup and check, `public, s-maxage=600, stale-while-revalidate=60` for count, `public, s-maxage=300, stale-while-revalidate=60` for cities, and `no-store` for a failed count or cities response. Send no `Access-Control-Allow-Origin`.
    - Files: `apps/web/src/response.ts`
    - _Requirements: 15.13, 15.15, 17.3, 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.8_

  - [x] 15.7 Write `apps/web/src/log.ts`
    - Write one log line per request with the route, the state, the source keys and the elapsed milliseconds. Escape upstream text so it cannot forge a line. Accept no address, confirm string, matched address, coordinates or Client_Key.
    - Files: `apps/web/src/log.ts`
    - _Requirements: 24.1, 24.2, 24.3, 24.4_

  - [x] 15.8 Write unit tests for `log.ts`
    - Check the line holds only the four fields, a newline or control character in upstream text is escaped, and a planted address, confirm string and Client_Key never appear.
    - Files: `apps/web/test/log.test.ts`
    - _Requirements: 24.1, 24.2, 24.4, 29.17_

  - [x] 15.9 Write `apps/web/src/guard.ts`
    - `runGuard(request, route)` runs first in every handler. Check, in order: method (405), `Sec-Fetch-Site` when present must be `same-origin` or `none` (403), POST `Origin` equal to `new URL(request.url).origin` (403), content type `application/json` with an optional `; charset=utf-8` and nothing else (415), body read capped at 2 KB (413), body a JSON object with only `address` and `confirm`, each a string when present (400).
    - For GET routes: `/api/count` takes no query parameter, `/api/cities` and `/api/check` take only `source`, `source` must be a registered key, and `/api/check` requires it (400). A request with no browser markers continues to the limits.
    - Return fixed refusal bodies. Make no upstream call and no Store read.
    - Files: `apps/web/src/guard.ts`
    - _Requirements: 15.2, 15.3, 15.4, 15.5, 15.6, 15.7, 15.8, 15.9, 15.10, 15.11, 15.12, 15.13, 15.14_

  - [x] 15.10 Write unit tests for `guard.ts`
    - One test for every refusal in Requirement 15, each showing no upstream call and no Store read was recorded. Include the 2 KB cap stopping the read, a wrong origin, a wrong charset, a stray key, `__proto__` in the body, a request with no browser markers passing, and an unregistered `source`.
    - Files: `apps/web/test/guard.test.ts`
    - _Requirements: 15.2, 15.3, 15.4, 15.5, 15.6, 15.7, 15.8, 15.9, 15.10, 15.11, 15.12, 15.13, 15.14, 29.6, 29.17_

  - [x] 15.11 Write `apps/web/src/limits.ts`
    - The Client_Limiter uses an Upstash `Ratelimit` sliding window of 60 seconds with `Redis.fromEnv()`: 10 lookups, 5 checks, 60 counts, 60 cities. Export the Gate (`beforeRequest`) with per-label caps in 60 seconds, counted across all clients: `census` 300, `epa` 30, each spec key 120. The `census` cap is 300 because one lookup can make up to 13 Census calls.
    - Give the Counter_Store a 1 second timeout. On failure or timeout, use the fallback limiter, so no route and no label is ever without a limit. Counter keys carry only the route or label and a SHA-256 digest of the Client_Key, never an address, coordinates or confirm string. Entries expire with their window.
    - Files: `apps/web/src/limits.ts`
    - _Requirements: 17.1, 17.2, 17.3, 17.4, 17.5, 17.6, 17.7, 17.8, 17.9, 17.10_

  - [x] 15.12 Write unit tests for `limits.ts`
    - With a mocked Counter_Store: the per-route client limits, a 429 with no upstream call, the per-label gate caps returning false (`census` at 300, `epa` at 30, each spec key at 120, with the 301st `census` call in a window refused and the 121st call for one spec key refused), the 1 second timeout, and an outage still limiting both clients and upstream labels through the fallback. Check keys hold no address text.
    - Files: `apps/web/test/limits.test.ts`
    - _Requirements: 17.1, 17.2, 17.3, 17.4, 17.5, 17.6, 17.7, 17.8, 17.9, 29.8, 29.17_

- [x] 16. Store reading
  - [x] 16.1 Write `apps/web/src/db.ts`
    - A `pg` 8.23.1 Pool for the Reader_Role from `DATABASE_URL`, attached with `attachDatabasePool`, with `sslmode=verify-full` set in code and a 5 second statement timeout. Set the DATE type parser (OID 1082) to return the text unchanged. Export one function that reads the last 90 days per source, with an optional `source`, as a parameterized query (C20).
    - Files: `apps/web/src/db.ts`
    - _Requirements: 13.3, 21.1, 21.2, 21.3_

  - [x] 16.2 Write `apps/web/src/cities.ts`
    - A pure function that shapes Store rows into the `/api/cities` body. Pass every row through `parseStoredRow` and drop a failing row, flagging its source. Return per source `key`, `name`, `publisherPage`, `city`, `state`, the latest status and `takenAt`, `stale`, `days` and `fieldsChangedOn`. Take `name`, `publisherPage`, `city` and `state` from the reviewed specs. `stale` is true when the latest successful day is older than 36 hours. `fieldsChangedOn` lists days whose hash differs from the day before. Cap the days returned.
    - Files: `apps/web/src/cities.ts`
    - _Requirements: 21.4, 21.5, 21.6, 21.7, 21.8, 21.10_

  - [x] 16.3 Write unit tests for `cities.ts`
    - Check the exact keys, the stale rule at 36 hours, `fieldsChangedOn`, a failing row dropped and flagged, text fields taken from the specs and not the Store, and the day cap.
    - Files: `apps/web/test/cities.test.ts`
    - _Requirements: 21.4, 21.5, 21.6, 21.7, 21.8, 21.10, 29.17_

  - [x] 16.4 Write a test that `schema.sql` matches the table constants
    - Parse `db/schema.sql` and check it declares exactly `sources`, `census_days` and `field_days` with the columns of `CENSUS_TABLE` and `FIELDS_TABLE` in order, the ten registry keys, and that a second run is idempotent in form (every create uses `if not exists` or an equivalent guard).
    - Files: `apps/web/test/schema.test.ts`
    - _Requirements: 13.8, 25.1, 25.2, 25.3, 25.10, 25.11, 29.17_

- [x] 17. Routes
  - [x] 17.1 Write `apps/web/src/pipeline.ts`
    - One function that every handler uses: run the Guard, make the Client_Key (400 when null), run the Client_Limiter (429), call the handler body, map any throw to the route's fixed failure body, write the log line, and attach the response headers. The Client_Key is made in the function that serves the request, not in middleware.
    - Files: `apps/web/src/pipeline.ts`
    - _Requirements: 15.2, 16.6, 16.7, 17.3, 18.8, 24.1_

  - [x] 17.2 Write unit tests for `pipeline.ts`
    - The Guard runs before the limiter and before the handler body. A missing client address gives 400. A throw becomes the fixed failure body with no stack text.
    - Files: `apps/web/test/pipeline.test.ts`
    - _Requirements: 15.2, 16.6, 16.7, 18.8, 29.6, 29.17_

  - [x] 17.3 Write `apps/web/app/api/lookup/route.ts`
    - `POST` only. Call `lookupAddress` with `{ address, confirm }` and the Gate, and `SOCRATA_APP_TOKEN` as `deps.appToken` when set. On an answer, return the matched address, the class, the one matched record's material fields, the source name and URL, the source key, the record count and the source's own date, and nothing about other records. On a non-answer, return its state and only its listed data, with no class. A throw returns `source-unavailable`. Outside text is plain, length-capped strings. Export `dynamic = 'force-dynamic'`. Use no word for "safe".
    - Files: `apps/web/app/api/lookup/route.ts`
    - _Requirements: 15.1, 18.3, 18.7, 19.1, 19.2, 19.3, 19.4, 19.5, 19.6, 19.7, 19.8_

  - [x] 17.4 Write `apps/web/app/api/count/route.ts`
    - `GET` only. Call `census` for the Detroit spec and `sourceAsOf`, both through the Gate. Return `{ source, name, askedAt, asOf, total, counts, basis, version }`, where `askedAt` is the time of the upstream call and `asOf` is the source's own date. On any failure return 503 with `{ "state": "source-unavailable" }` and `no-store`. Make no Store read. Export `dynamic = 'force-dynamic'`.
    - Files: `apps/web/app/api/count/route.ts`
    - _Requirements: 15.1, 18.4, 18.6, 18.7, 20.1, 20.2, 20.3, 20.4, 20.5_

  - [x] 17.5 Write `apps/web/app/api/cities/route.ts`
    - `GET` only. Read the Store through `db.ts`, shape the rows with `cities.ts`, and return the result. A failed or slow Store returns 503 with `{ "state": "store-unavailable" }` and `no-store`. A refused request makes no Store query. Export `dynamic = 'force-dynamic'`.
    - Files: `apps/web/app/api/cities/route.ts`
    - _Requirements: 15.1, 18.5, 18.6, 18.7, 21.1, 21.3, 21.9, 21.10_

  - [x] 17.6 Write `apps/web/app/api/check/route.ts`
    - `GET` only, with a registered `source`. Call `checkSample` through the Gate and return its result with exactly the documented keys. The client cannot choose row ids or the count. A failure returns a state with no class. Export `dynamic = 'force-dynamic'`.
    - Files: `apps/web/app/api/check/route.ts`
    - _Requirements: 15.1, 18.3, 18.7, 22.1, 22.2, 22.3, 22.4_

  - [x] 17.7 Write tests for the lookup route
    - Check the exact response keys for an answer and for each non-answer state, `no-store`, a throw giving `source-unavailable`, no class on any non-answer, and that a lookup leaves no address, confirm string or matched address in the function logs (spy on the log output).
    - Files: `apps/web/test/routes.lookup.test.ts`
    - _Requirements: 18.1, 18.3, 19.3, 19.4, 19.7, 19.8, 24.2, 29.9, 29.10, 29.17_

  - [x] 17.8 Write tests for the count route
    - Check the exact keys, `askedAt` apart from `asOf`, the cache header on success and `no-store` on failure, and 503 on a census failure or a false gate with no Store read.
    - Files: `apps/web/test/routes.count.test.ts`
    - _Requirements: 18.4, 18.6, 20.2, 20.3, 20.4, 20.5, 29.9, 29.17_

  - [x] 17.9 Write tests for the cities route
    - Check the exact keys, the cache header, 503 `store-unavailable` with `no-store`, a parameterized query with the validated key as its one value, and that a Guard refusal makes no Store query.
    - Files: `apps/web/test/routes.cities.test.ts`
    - _Requirements: 18.5, 18.6, 21.3, 21.9, 21.10, 29.6, 29.9, 29.17_

  - [x] 17.10 Write tests for the check route
    - Check the exact keys, 5 rows, no address text, `no-store`, that a query parameter other than `source` is refused, and a failure giving a state with no class.
    - Files: `apps/web/test/routes.check.test.ts`
    - _Requirements: 18.3, 22.1, 22.2, 22.3, 22.4, 29.9, 29.17_

  - [x] 17.11 Write a test that the route list is exactly four routes
    - Walk `apps/web/app` and check it holds exactly the four route handler files, no page, no layout that serves a page, no middleware that holds a limit, and that each route file exports `dynamic = 'force-dynamic'`.
    - Files: `apps/web/test/routes.list.test.ts`
    - _Requirements: 15.1, 18.7, 29.11, 29.17_

- [x] 18. Prove against the live site
  - [x] 18.1 Write `apps/web/scripts/prove-live.ts`
    - Run as `npm run prove:live -- --base https://<domain>`. Refuse a base that is not https, and exit non-zero. Send no secret and stay inside one client's limits. Pass a step only on the exact shape and content, never on status 200 alone. Print upstream text with control characters escaped.
    - Step 1: `/api/count`, with `total` above 200,000, the four counts summing to `total`, and `asOf` present. Step 2: `/api/lookup` with the confirm step, choosing only a choice that holds the building's check word, as `scripts/prove.ts` does: the Detroit lead demo building from `DEMO` answers `lead` from `detroit`, St. Louis City Hall answers from `stlouis`, Buffalo City Hall answers from `nys`, and San Francisco City Hall (San Francisco, CA 94102) answers `not-covered` with no class. Read the demo buildings from `@aavi/sources/buildings`.
    - Step 3: `/api/cities` with all ten keys, each with a name and an https `publisherPage`, and at least one `ok` day for `detroit`. Step 4: `/api/check?source=detroit` with exactly 5 rows, the documented keys, and no value that looks like a street address. Step 5: run the one classifier locally on at least 1,000 generated cases (unknown is never non-lead, lead on either side shows lead, malformed values read unknown).
    - Print one plain line per step and end with `m7: pass` or `m7: fail`. Exit 0 only on pass. Use public or commercial buildings only (C40). Export a `main` function the test can call.
    - Files: `apps/web/scripts/prove-live.ts`
    - _Requirements: 28.1, 28.2, 28.3, 28.4, 28.5, 28.6, 28.7, 28.8, 28.9, 28.10, 28.11, 28.12, 28.13, 28.14_

  - [x] 18.2 Write tests for `prove-live`
    - It prints an ANSI escape literally, exits non-zero on a 200 response with an empty body, refuses a non-https base, passes only on exact shape, and ends with the right final line. Use a stubbed fetch and no network.
    - Files: `apps/web/test/proveLive.test.ts`
    - _Requirements: 28.2, 28.4, 28.5, 28.12, 28.13, 29.12, 29.17_

- [x] 19. Docs and env names
  - [x] 19.1 Update `.env.example`
    - Keep `SOCRATA_APP_TOKEN=`. Add `DATABASE_URL=`, `KV_REST_API_URL=` and `KV_REST_API_TOKEN=` for the web app, and `DATABASE_OWNER_URL=`, `WRITER_URL=` and `READER_URL=` with a comment that they are for the owner's terminal scripts and never go in the Vercel project. All values stay empty. No name starts with `NEXT_PUBLIC_`.
    - Files: `.env.example`
    - _Requirements: 23.1, 23.3, 23.6_

  - [x] 19.2 Write `docs/deploy.md`
    - List the Vercel settings: Root Directory `apps/web`, Node 24.x, the install command and the build command. List the four variable names, each scoped to Production only. State that the Ignored Build Step is set so that only the production branch builds, and that it lives in Vercel's project settings, not in a file. Explain how to run `setup.mjs` and `attack.mjs` from a terminal, and `npm run prove:live`. State that no owner-role or integration-created database credential belongs in the Vercel project.
    - Hold no real value and no local path. Follow the writing rules: plain English, no em-dashes, no banned words.
    - Files: `docs/deploy.md`
    - _Requirements: 30.1, 30.2, 30.3, 30.4, 30.5, 30.6, 30.7_

  - [x] 19.3 Update the "Shown by" lines in the threat model
    - Change a "Shown by" line only where a test name changed or a new test now shows the invariant (C11, C27, C42, C43, C44, C45, C48 and C49 are the ones M7 tests touch). Reword no invariant.
    - This is the only task that writes `threat-model.md`.
    - Files: `docs/security/threat-model.md`
    - _Requirements: 29.18_

- [x] 20. Final checkpoint
  - Run `npm run build` at the root, which builds `@aavi/sources` first and then `apps/web`. Check the build output lists all four routes as dynamic (Requirement 18.7). Run `npm test` for both workspaces. The sources test script rewrites the git-ignored `src/registry.generated.ts`, and the builds write only git-ignored folders.
  - Ensure all tests pass, ask the user if questions arise.
  - Files: none
  - _Requirements: 14.4, 14.5, 18.7, 23.7, 29.5_

- [ ] 21. Owner runs these tasks: live proofs
  - [~] 21.1 Owner runs `npm run prove`
    - Needs a live network. Run `npm run build` and then `npm run prove` at the root. It must pass for every registered city, with the geographies endpoint and the new locality data in place. Writes no file.
    - Files: none
    - _Requirements: 2.3_

  - [~] 21.2 Owner runs the accuracy check
    - Needs a live network. Run `npm run accuracy -- --all 20`. It must report 0 wrong-record and 0 less severe. If either is above 0, stop and report it. Do not change a spec or the classifier to make it pass. The run rewrites the two report files.
    - Files: `docs/accuracy.json`, `docs/accuracy.md`
    - _Requirements: 2.4_

  - [~] 21.3 Owner runs the store scripts
    - Needs a hosted Postgres database. Set `DATABASE_OWNER_URL` in your terminal, run `node apps/web/db/setup.mjs <readerFile> <writerFile>` with two paths outside the repository, then set `WRITER_URL` and `READER_URL` from those files and run `node apps/web/db/attack.mjs`. Every line must read `refused`, and the exit code must be 0. Put the reader string in the Vercel project as `DATABASE_URL`. Never commit the two files.
    - Files: two credential files outside the repository, at paths the owner chooses
    - _Requirements: 26.1, 26.7, 26.9, 27.1, 27.4, 27.5_

  - [~] 21.4 Owner deploys and runs `prove:live`
    - Follow `docs/deploy.md` to deploy, then run `npm run prove:live -- --base https://<your domain>`. It must end with `m7: pass`. Writes no file.
    - Files: none
    - _Requirements: 28.1, 28.12, 28.13_

## Notes

- Every task above is required. The workspace rule says property tests are never optional, and the example tests are required in the same way as in earlier plans.
- Each task references specific requirements for traceability. Checkpoints give a test run between the parts.
- Property tests validate the four properties in the design. Unit tests cover the concrete cases in Requirement 29.
- Groups 13 and 21 need a live network or a hosted account. An agent does not run them.
- Shared file check. Each shared file has exactly one writer, or its writers sit in different waves:
  - `packages/sources/src/types.ts`: task 1.1 only (wave 0).
  - `packages/sources/src/index.ts` and `packages/sources/test/index.test.ts`: task 9.2 only (wave 4).
  - `packages/sources/src/specs.ts`: no task writes it. The registry is generated from the `sources/` folder, and the scan test already checks every file there is registered.
  - `packages/sources/test/scan.test.ts`: task 3.3 only (wave 1).
  - `packages/sources/package.json`: task 9.1 only (wave 2).
  - `package.json` (root): task 10.1 only (wave 0).
  - `package-lock.json`: task 10.3 only (wave 4), after 9.1 (wave 2), 10.1 (wave 0) and 10.2 (wave 1).
  - `apps/web/package.json`: task 10.2 only (wave 1). The `prove:live` script is already in it, so task 18.1 does not touch it.
  - `packages/sources/src/route.ts`: tasks 8.1 (wave 2) and 8.4 (wave 3).
  - `packages/sources/test/specs.test.ts`: tasks 1.2 (wave 1) and 1.4 (wave 2).
  - `docs/security/threat-model.md`: task 19.3 only (wave 11).
  - `.env.example`: task 19.1 only (wave 7).
  - `docs/accuracy.json` and `docs/accuracy.md`: task 21.2 only (wave 13).
  - Fixture folders: task 13 only (wave 6). Later tests only read them. Task 13 writes only Detroit's two geocode fixture patterns in the Detroit folder.
  - `packages/sources/scripts/record-fixtures.ts`: task 2.2 only (wave 2).
- Wave contents, for the check that no two tasks in a wave write the same file:
  - Wave 0: 1.1 and 10.1 write different files in different packages.
  - Wave 1: 1.2 (test files), 1.3 (`spec.ts`), 2.1 (`geocode.ts`, one conditional test), 3.1 (`feed.ts`, `confirm.ts`), 3.2 (`lookup.ts`), 3.3 (`scan.test.ts`), 4.1 (`asof.ts`), 5.1 (`censusRow.ts`), 6.1 (`epa.ts`), 10.2 (`apps/web` scaffold), 11.1 (`schema.sql`). The conditional test in 2.1 is `privacy.buildings.property.test.ts`, which no other wave 1 task lists.
  - Wave 2: 1.4 (ten specs, two spec tests), 2.2 (`record-fixtures.ts`), 4.2, 5.2, 5.3, 6.2 (new test files), 7.1 (`sample.ts`), 8.1 (`route.ts`), 9.1 (`package.json` and four tests), 11.2, 11.3. The two spec tests in 1.4 are not in 9.1's four.
  - Wave 3: 1.5, 2.3 (new test file), 7.2, 8.2, 8.3 (new test files) and 8.4 (`route.ts`).
  - Wave 4: 8.5 (new test file), 9.2 (`index.ts`, `index.test.ts`) and 10.3 (lockfile).
  - Wave 5: checkpoint A alone.
  - Wave 6: 13 (fixture folders) and web files `env.ts`, `clientKey.ts`, `fallbackLimiter.ts`, `response.ts`, `log.ts`, `cities.ts`.
  - Wave 7: new test files in `packages/sources/test` and `apps/web/test`, plus `guard.ts`, `limits.ts`, `db.ts`, `.env.example` and `docs/deploy.md`.
  - Wave 8: `guard.test.ts`, `limits.test.ts`, `pipeline.ts`.
  - Wave 9: `pipeline.test.ts`, the four route files, `prove-live.ts`.
  - Wave 10: five route tests and `proveLive.test.ts`.
  - Waves 11 to 15: one file group each.
- The design's open point 2 holds: `route.ts` holds the timer, and `lookup.ts`, `confirm.ts` and `answer.ts` stay clock free, so the scan list for those three does not change.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "10.1"] },
    { "id": 1, "tasks": ["1.2", "1.3", "2.1", "3.1", "3.2", "3.3", "4.1", "5.1", "6.1", "10.2", "11.1"] },
    { "id": 2, "tasks": ["1.4", "2.2", "4.2", "5.2", "5.3", "6.2", "7.1", "8.1", "9.1", "11.2", "11.3"] },
    { "id": 3, "tasks": ["1.5", "2.3", "7.2", "8.2", "8.3", "8.4"] },
    { "id": 4, "tasks": ["8.5", "9.2", "10.3"] },
    { "id": 5, "tasks": ["12"] },
    { "id": 6, "tasks": ["13", "15.1", "15.3", "15.5", "15.6", "15.7", "16.2"] },
    { "id": 7, "tasks": ["14.1", "14.2", "14.3", "14.4", "14.5", "14.6", "14.7", "15.2", "15.4", "15.8", "15.9", "15.11", "16.1", "16.3", "16.4", "19.1", "19.2"] },
    { "id": 8, "tasks": ["15.10", "15.12", "17.1"] },
    { "id": 9, "tasks": ["17.2", "17.3", "17.4", "17.5", "17.6", "18.1"] },
    { "id": 10, "tasks": ["17.7", "17.8", "17.9", "17.10", "17.11", "18.2"] },
    { "id": 11, "tasks": ["19.3"] },
    { "id": 12, "tasks": ["20"] },
    { "id": 13, "tasks": ["21.1", "21.2"] },
    { "id": 14, "tasks": ["21.3"] },
    { "id": 15, "tasks": ["21.4"] }
  ]
}
```
