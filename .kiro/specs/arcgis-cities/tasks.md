# Implementation Plan: arcgis-cities

## Overview

This plan adds Denver, Philadelphia, Dallas, St. Louis, Washington DC and Akron to `@aavi/sources` (TypeScript, strict, ES modules) and moves the package to 0.4.0. The order is:

1. The validator accepts `cityField` and `timeoutMs`.
2. The six spec files and their registry lines, so every later test can import them.
3. The engine changes.
4. The scripts.
5. A build checkpoint.
6. The tests.
7. One live `record-fixtures` run per city.
8. The offline replay.
9. A full-suite checkpoint.
10. The live verification and report.

Rules for every task:

- All paths are under `packages/sources` unless a path starts with `.kiro`, `package-lock.json` or the root `package.json`.
- Every test task ends by running its own file with `npx vitest run <file>` from `packages/sources`. It is done only when that file passes. The type-checked `npm test` runs only at the checkpoints.
- Every test file opens with a comment of at most three lines that says what the file does not cover (Requirement 13.11).
- Every property test uses `RUNS_HEAVY` from `test/helpers/propertyConfig.ts` and carries the comment `Feature: arcgis-cities, Property <n>: <text>`.
- Existing tests keep their run count or higher. No test is skipped.
- No class map and no rule is changed to match a reference number. A live difference is reported, not tuned away (Requirements 10.6, 17.9).
- The six spec files are copied character for character from the design.md section "Appendix: the six spec files", with no edits.
- No git command is run.

## Tasks

- [x] 1. Make the validator accept cityField and timeoutMs
  - [x] 1.1 Add the two spec fields and their checks
    - In `SourceSpec` add `cityField?: string` and `timeoutMs?: number`. In `GeocoderAddressComponents` add `city?: unknown`.
    - In the validator add `cityField` and `timeoutMs` to the known optional fields. `cityField` uses the same identifier check as `addressField` and is noted in the duplicate field check after `asOf.field` and before the declared parts.
    - `timeoutMs` is accepted only when `Number.isInteger` is true and the value is from 1000 to 30000. It is not noted in the duplicate check.
    - Files: `src/types.ts`, `src/spec.ts`
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 5.1, 5.2, 5.3_

  - [x] 1.2 Write the property tests for the validator and the spec round trip
    - Add optional `cityField` and `timeoutMs` to the spec generator in `test/helpers/generators.ts`, so the generated specs stay valid.
    - **Property 8: The validator accepts `cityField` and `timeoutMs` only in their allowed forms**
    - **Property 9: Spec round trip**
    - **Validates: Requirements 1.1, 1.2, 1.3, 1.4, 1.6, 5.1, 5.2, 5.5, 13.5, 13.10**
    - Files: `test/helpers/generators.ts`, `test/spec.property.test.ts`
    - Run `npx vitest run test/spec.property.test.ts`. Done only when it passes.

  - [x] 1.3 Write the example tests for the validator
    - One example per rejected `timeoutMs` value: 999, 30001, 1.5, "30000", a negative number, `NaN`, `Infinity`, `null`, `true`. Both bounds 1000 and 30000 are accepted. The error path is `timeoutMs`.
    - One example per `cityField` rule: not an identifier gives path `cityField`; a repeat of `addressField` names the field and the paths of its first two uses; a spec with neither field is valid.
    - Files: `test/spec.test.ts`
    - Run `npx vitest run test/spec.test.ts`. Done only when it passes.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 5.1, 5.2, 5.3, 13.5_

- [x] 2. Add the six city specs and register them
  - [x] 2.1 Add the six spec files and the registry lines
    - Copy `denver.json`, `philadelphia.json`, `dallas.json`, `stlouis.json`, `dc.json` and `akron.json` character for character from the design.md section "Appendix: the six spec files". Do not edit them after copying. `test/specs.test.ts` (task 2.2) compares each class map with the same appendix. Do not edit `sources/detroit.json`.
    - Add one import line and one `register` entry for each, so the registry holds `detroit`, `denver`, `philadelphia`, `dallas`, `stlouis`, `dc` and `akron`.
    - Files: `sources/denver.json`, `sources/philadelphia.json`, `sources/dallas.json`, `sources/stlouis.json`, `sources/dc.json`, `sources/akron.json`, `src/specs.ts`
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.6, 15.4_

  - [x] 2.2 Write the registry and class map tests
    - Seven keys are registered, and `specFor` returns the spec whose `key` equals the lookup key. The `sources/` listing matches the registry.
    - Each of the six class maps equals the entry in the design.md section "Appendix: the six spec files", entry by entry. The test fails on a missing, extra or changed entry.
    - Classifier examples against the new specs: DC "LEAD AND COPPER" never reads as copper (Requirement 11.9); DC "LEAD" followed by a newline reads `lead`; an empty `POEServiceMaterialType` reads `unknown` for that raise-only part; Dallas and St. Louis numeric codes read by their decimal text; an unlisted value reads `unknown`; a spec with no `wholeLine` reads non-lead only when both official parts read non-lead.
    - Files: `test/specs.test.ts`
    - Run `npx vitest run test/specs.test.ts`. Done only when it passes.
    - _Requirements: 10.2, 10.4, 10.5, 10.7, 10.8, 11.8, 11.9, 11.10, 11.11, 11.12, 11.13_

- [x] 3. Make the engine changes
  - [x] 3.1 Add the per-call timeout to the transport and the feed
    - `guardedFetch` and `guardedJson` take an optional `timeoutMs` that defaults to 10,000 and sets the existing timer. The size cap, the redirect limit and the same-host rule do not depend on it.
    - In `feed.ts` add `readJson(spec, url, deps)` that calls `guardedJson(url, deps, spec.timeoutMs ?? TIMEOUT_MS)`. Every feed call (`queryCandidates`, `groupedStatistics`, `queryCount`, `queryLayerEditDate`, `queryAddressAt`) uses `readJson`. `readJson` holds the only `guardedJson(` call in the file. `geocode.ts` is not changed.
    - `candidateFields` adds `spec.cityField` after the 0.3.0 fields when declared, each name once. `partFields` is not changed.
    - Files: `src/net.ts`, `src/feed.ts`
    - _Requirements: 2.3, 4.5, 5.4, 6.1, 6.2, 6.3, 6.5_

  - [x] 3.2 Add the town to the home key and the filters
    - `HomeKey` gains `town`. `splitMatched` sets it to `asciiUpper(components.city)` when `city` is a string, otherwise `""`. It never returns `null` for a missing town. Add `trimEdges`, which removes only space, tab, CR and LF from both ends.
    - `buildCandidateWhere` returns `null` when `cityField` is declared and `town` is empty or refused by `quoteLiteral`. Otherwise it appends ` AND UPPER(<cityField>) = <quoted town>`. Without `cityField` the text is the 0.3.0 text.
    - Add `buildSampleWhere`: the exclusion clause alone without `cityField`, and with it the exclusion clause plus the quoted, upper-cased `locality.city`. It returns `null` when quoting refuses.
    - Files: `src/address.ts`, `src/where.ts`
    - _Requirements: 1.5, 2.1, 2.2, 2.4, 2.5, 2.6, 2.7, 4.1, 4.2_

  - [x] 3.3 Add the local town check
    - Add `checkTown(spec, row, town)` returning `not-declared`, `same`, `differs` or `unusable` as in the design. It uses `trimEdges` and `asciiUpper`, and never a substring match.
    - `confirmCandidates` calls it first for each row: `differs` drops the row with no Geocoder call, `unusable` marks it unconfirmed with no Geocoder call, and `same` or `not-declared` runs the existing address check. Without `cityField` the Geocoder calls are those of 0.3.0.
    - Files: `src/confirm.ts`
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7_

  - [x] 3.4 Rename the date reader and accept day text
    - Use the rename tool to turn `asOfFromEpoch` into `asOfFromValue`. It updates `answer.ts` and the three tests that import it.
    - Add the day text rule for basis `record date`: the text must match `/^\d{4}-\d{2}-\d{2}$/`, survive a `Date.UTC` round trip and sit between `DATE_MIN` and `DATE_MAX`. The result is the input text itself. Text with basis `layer last edited` is `date unavailable`. The epoch rule is unchanged. No clock and no `deps.now`.
    - Files: `src/asof.ts`, `src/answer.ts`, `test/asof.property.test.ts`, `test/answer.property.test.ts`, `test/lookup.answer.property.test.ts`
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6_

  - [x] 3.5 Use the sample filter in the feed and the sample
    - `queryAddressAt` and `runSample` call `buildSampleWhere` in place of `buildExclusionClause`. `runSample` throws `SampleError('bad-spec')` and sends no request when it returns `null`.
    - Files: `src/feed.ts`, `src/sample.ts`
    - _Requirements: 4.1, 4.2, 4.3, 4.4_

  - [x] 3.6 Wire the town and the timeout through the lookup
    - `lookup` passes `home.town` to `confirmCandidates`, maps a `null` candidate filter to `no-exact-match` with no request, and keeps the layer read on the spec's timeout so a failed read still gives the answer with `asOf` of `date unavailable`.
    - Files: `src/lookup.ts`
    - _Requirements: 2.4, 2.5, 3.1, 3.5, 6.4, 6.6, 14.1, 14.3, 14.4_

  - [x] 3.7 Set the version to 0.4.0
    - Change the version in `packages/sources/package.json` and in the stamp that `src/version.ts` reads, and refresh the workspace entry in `package-lock.json`. Add no runtime dependency.
    - Files: `package.json`, `src/version.ts`, `../../package-lock.json`
    - _Requirements: 15.1, 15.2, 15.5_

- [x] 4. Make the scripts take a source key
  - [x] 4.1 Add `resolveSource` and use it in four scripts
    - `scripts/resolveSource.ts` returns the spec for an exact, case-sensitive own key of the registry, and `'unknown-source'` for undefined, empty, unknown, `constructor`, `__proto__` or non-string input.
    - `lookup`: one argument is an address for `detroit`, two are key then address. `census` and `crosscheck`: no argument is `detroit`, one is the key. `sample`: one argument is a count for `detroit`, two are key then count (1 to 100 kept). An unknown key prints exactly `error: unknown-source`, exits 1 and makes no network call. Existing usage errors stay. No script prints the key or an address.
    - Add `--` to the root `census` and `crosscheck` scripts, as `lookup` and `sample` already have, so `npm run census -- <key>` passes the key through.
    - Files: `scripts/resolveSource.ts`, `scripts/lookup.ts`, `scripts/census.ts`, `scripts/sample.ts`, `scripts/crosscheck.ts`, `../../package.json`
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9, 8.10_

  - [x] 4.2 Rewrite the recorder to take one key
    - Add a `BUILDINGS` table with the six Public_Buildings, each stored as number, typed street, upper-case street word and tail, joined at run time. No full address literal sits in the file. A key with no entry, including `detroit`, gives `error: unknown-source`, exit 1 and no call. Zero or two or more arguments give the usage error, exit 2.
    - Export a function that takes the key, the transport and an output folder, so tests can run it into a temp folder. The `main` entry calls it with the real transport and `test/fixtures/<key>/`.
    - Collect everything in memory and write only after every address check passes. Files: `geocode.json`, `feed-candidates.json`, `geocode-candidate-<n>.json`, `feed-census.json`, `feed-count.json`, and `layer.json` for `layer-edit` specs, plus the city's own `manifest.json` with key, source and recording date. Never open the top-level manifest or any Detroit fixture. Output lines are file names and failure kinds only.
    - Files: `scripts/record-fixtures.ts`
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 14.5_

- [x] 5. Checkpoint - Build compiles
  - Run `npm run build` from the repo root. It must compile with no error. Fix any type error in the files above. Ask the user if questions arise.
  - _Requirements: 17.1_

- [x] 6. Write the tests
  - [x] 6.1 Write the property tests for the where builders
    - **Property 1: The town reaches the filter only as a quoted value**
    - **Property 2: Without `cityField` the query is the 0.3.0 query**
    - **Property 6: The sample filter is quoted and narrows to the spec's city**
    - Town texts include apostrophes, `%`, `_`, `--`, `' OR 1=1` and Unicode quotes. The 0.3.0 builder stays as the oracle.
    - **Validates: Requirements 1.5, 2.1, 2.2, 2.4, 2.5, 2.6, 2.7, 4.1, 4.2, 13.2**
    - Files: `test/where.property.test.ts`
    - Run `npx vitest run test/where.property.test.ts`. Done only when it passes.

  - [x] 6.2 Write the example tests for the where builders
    - Exact filter text with and without `cityField`; a missing and a refused town give `null`; `buildSampleWhere` for Denver and Akron shaped specs.
    - Files: `test/where.test.ts`
    - Run `npx vitest run test/where.test.ts`. Done only when it passes.
    - _Requirements: 2.1, 2.4, 2.5, 2.6, 4.1, 4.2_

  - [x] 6.3 Write the property tests for the feed fields and grouped queries
    - **Property 3: The town field is requested after the 0.3.0 fields**
    - **Property 7: Census and crosscheck ignore the town field**
    - **Validates: Requirements 2.3, 4.3, 4.4, 4.5**
    - Files: `test/feed.property.test.ts`
    - Run `npx vitest run test/feed.property.test.ts`. Done only when it passes.

  - [x] 6.4 Write the example tests for the feed
    - Detroit's `outFields` equals the 0.3.0 string. `feed.ts` has exactly one `guardedJson(` call, inside `readJson`.
    - Files: `test/feed.test.ts`
    - Run `npx vitest run test/feed.test.ts`. Done only when it passes.
    - _Requirements: 2.6, 6.1, 16.1_

  - [x] 6.5 Write the property tests for the town check and the lookup
    - **Property 4: A row is kept only when its town equals the visitor's town**
    - **Property 5: A row from another town never reaches a class**
    - Town generator: padding by space, tab, CR and LF, case changes, empty text and non-text values. Rows with mixed towns come back from the scripted city server.
    - **Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 13.1**
    - Files: `test/lookup.town.property.test.ts`
    - Run `npx vitest run test/lookup.town.property.test.ts`. Done only when it passes.

  - [x] 6.6 Write the example tests for the lookup
    - The same street address in two towns on one layer, with the server returning both rows: the answer comes from the visitor's town and `recordCount` is 1. When the Geocoder gives no town, zero candidate requests are sent and the result is `no-exact-match`. A row with a blank or non-text town is unconfirmed.
    - Files: `test/lookup.test.ts`
    - Run `npx vitest run test/lookup.test.ts`. Done only when it passes.
    - _Requirements: 2.4, 3.4, 3.5, 3.6, 13.3_

  - [x] 6.7 Write the property tests for timeouts
    - Fake timers and a transport that never settles. No test waits for a real timeout.
    - **Property 10: Each call times out at its own limit**
    - **Property 11: A timeout ends in a non-answer with no class**
    - Includes a `layer-edit` timeout that keeps the answer with `date unavailable`, and a census timeout that gives a named error and no counts.
    - **Validates: Requirements 5.4, 6.1, 6.2, 6.3, 6.4, 6.6, 13.4, 14.1**
    - Files: `test/lookup.timeout.property.test.ts`
    - Run `npx vitest run test/lookup.timeout.property.test.ts`. Done only when it passes.

  - [x] 6.8 Write the example tests for the transport timeout
    - The given `timeoutMs` sets the timer, the default is 10,000, and the size cap and same-host redirect rule still hold with a long timeout.
    - Files: `test/net.test.ts`
    - Run `npx vitest run test/net.test.ts`. Done only when it passes.
    - _Requirements: 6.2, 6.5_

  - [x] 6.9 Write the property tests for the record date
    - **Property 12: Valid day text returns itself**
    - **Property 13: Every other value is an epoch day or unavailable**
    - Keep the existing epoch property and its run count. Use a sentinel `deps.now` to prove the clock is never read.
    - **Validates: Requirements 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 13.6**
    - Files: `test/asof.property.test.ts`
    - Run `npx vitest run test/asof.property.test.ts`. Done only when it passes.

  - [x] 6.10 Write the example tests for the record date
    - One example for each malformed form: "2026-02-30", "2026-1-5", " 2026-11-10", "2026-11-10T00:00:00Z", "1999-12-31", "2100-01-02", the empty string. Both bounds "2000-01-01" and "2100-01-01" are accepted. A run under a non-UTC `TZ` gives the same text.
    - Files: `test/asof.test.ts`
    - Run `npx vitest run test/asof.test.ts`. Done only when it passes.
    - _Requirements: 7.1, 7.2, 7.4, 7.6, 13.7_

  - [x] 6.11 Write the tests for the script keys
    - **Property 14: Only a registered key names a source**
    - Cover the argument shapes of the four scripts, the kept usage errors, zero requests for an unknown or empty key (`constructor`, `__proto__`, a different case of a real key), and no echo of the key or an address.
    - **Validates: Requirements 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9, 8.10, 13.8**
    - Files: `test/scripts.test.ts`
    - Run `npx vitest run test/scripts.test.ts`. Done only when it passes.

  - [x] 6.12 Write the tests for the sample with a town
    - A spec with `cityField` draws only rows of the spec's city. A refused `locality.city` sends no request and gives `bad-spec`. The count range of 1 to 100 is kept. Detroit's sample request is unchanged.
    - Files: `test/sample.test.ts`
    - Run `npx vitest run test/sample.test.ts`. Done only when it passes.
    - _Requirements: 4.1, 4.2, 8.10, 16.1_

  - [x] 6.13 Write the property test for the recorder abort
    - **Property 15: The recorder writes only public-building addresses**
    - Run the exported recorder into a temp folder with a scripted transport. When any candidate address or Geocoder match fails the building check, no file is written, including no manifest.
    - **Validates: Requirements 9.4, 9.8**
    - Files: `test/recorder.property.test.ts`
    - Run `npx vitest run test/recorder.property.test.ts`. Done only when it passes.

  - [x] 6.14 Write the example tests for the recorder
    - A run into a temp folder writes the listed files and the city's own manifest, and `layer.json` only for `layer-edit` specs. The repo's Detroit fixture files and the top-level `manifest.json` are byte for byte unchanged. An unknown or empty key, and `detroit`, make zero requests.
    - Files: `test/recorder.test.ts`
    - Run `npx vitest run test/recorder.test.ts`. Done only when it passes.
    - _Requirements: 9.1, 9.2, 9.3, 9.5, 9.6, 9.7, 12.4_

  - [x] 6.15 Update the scan test
    - Follow the rename to `asOfFromValue`. Check for no `Date` in `lookup.ts`, `confirm.ts` and `answer.ts`, and none of `Date.now`, `new Date()` or `deps.now` in `asof.ts`. Check that `feed.ts` has one `guardedJson(` call, that no full building address literal sits in `scripts/record-fixtures.ts`, that no new message or spec text uses "safe", and that every `numRuns` is `RUNS_HEAVY` or higher.
    - Files: `test/scan.test.ts`
    - Run `npx vitest run test/scan.test.ts`. Done only when it passes.
    - _Requirements: 7.5, 9.8, 13.9, 14.5, 14.6_

  - [x] 6.16 Update the package test
    - Version 0.4.0, no runtime dependency, and `npm pack -w @aavi/sources` gives a 0.4.0 package.
    - Files: `test/package.test.ts`
    - Run `npx vitest run test/package.test.ts`. Done only when it passes.
    - _Requirements: 15.1, 15.3, 15.5_

  - [x] 6.17 Update the census example test
    - The stamp equals the on-disk version, now 0.4.0. Detroit's census is otherwise unchanged.
    - Files: `test/census.test.ts`
    - Run `npx vitest run test/census.test.ts`. Done only when it passes.
    - _Requirements: 15.2, 16.1_

  - [x] 6.18 Update the census property test
    - The stamp equals the on-disk version, now 0.4.0. The run count is kept or higher.
    - Files: `test/census.property.test.ts`
    - Run `npx vitest run test/census.property.test.ts`. Done only when it passes.
    - _Requirements: 14.2, 15.2, 13.9_

  - [x] 6.19 Update the bundle test
    - The on-disk version is 0.4.0 and the bundle still builds with the six new JSON imports.
    - Files: `test/bundle.test.ts`
    - Run `npx vitest run test/bundle.test.ts`. Done only when it passes.
    - _Requirements: 15.2, 15.6_

  - [x] 6.20 Update the index test
    - The package exports `specs` and `specFor` with all seven keys.
    - Files: `test/index.test.ts`
    - Run `npx vitest run test/index.test.ts`. Done only when it passes.
    - _Requirements: 15.4_

- [x] 7. Record the city fixtures live
  - [x] 7.1 Record the Denver fixtures
    - From `packages/sources`, run `node dist/scripts/record-fixtures.js denver`. Check that the folder holds only the public building and counts. If the recorder aborts, report the named failure and write nothing by hand.
    - The measured candidate row count is 2. If the live recording finds a different number, the recorder's own rules decide, and the final report says so.
    - Files: `test/fixtures/denver/manifest.json`, `test/fixtures/denver/geocode.json`, `test/fixtures/denver/feed-candidates.json`, `test/fixtures/denver/geocode-candidate-1.json`, `test/fixtures/denver/geocode-candidate-2.json`, `test/fixtures/denver/feed-census.json`, `test/fixtures/denver/feed-count.json`
    - _Requirements: 9.1, 9.2, 9.7, 12.5_

  - [x] 7.2 Record the Philadelphia fixtures
    - From `packages/sources`, run `node dist/scripts/record-fixtures.js philadelphia`. This spec is `layer-edit`, so `layer.json` is also written. The first call can take up to 25 seconds.
    - The measured candidate row count is 5. If the live recording finds a different number, the recorder's own rules decide, and the final report says so.
    - Files: `test/fixtures/philadelphia/manifest.json`, `test/fixtures/philadelphia/geocode.json`, `test/fixtures/philadelphia/feed-candidates.json`, `test/fixtures/philadelphia/geocode-candidate-1.json`, `test/fixtures/philadelphia/geocode-candidate-2.json`, `test/fixtures/philadelphia/geocode-candidate-3.json`, `test/fixtures/philadelphia/geocode-candidate-4.json`, `test/fixtures/philadelphia/geocode-candidate-5.json`, `test/fixtures/philadelphia/feed-census.json`, `test/fixtures/philadelphia/feed-count.json`, `test/fixtures/philadelphia/layer.json`
    - _Requirements: 9.1, 9.2, 9.3, 9.7, 12.5_

  - [x] 7.3 Record the Dallas fixtures
    - From `packages/sources`, run `node dist/scripts/record-fixtures.js dallas`. This spec is `layer-edit`, so `layer.json` is also written.
    - The measured candidate row count is 2. If the live recording finds a different number, the recorder's own rules decide, and the final report says so.
    - Files: `test/fixtures/dallas/manifest.json`, `test/fixtures/dallas/geocode.json`, `test/fixtures/dallas/feed-candidates.json`, `test/fixtures/dallas/geocode-candidate-1.json`, `test/fixtures/dallas/geocode-candidate-2.json`, `test/fixtures/dallas/feed-census.json`, `test/fixtures/dallas/feed-count.json`, `test/fixtures/dallas/layer.json`
    - _Requirements: 9.1, 9.2, 9.3, 9.7, 12.5_

  - [x] 7.4 Record the St. Louis fixtures
    - From `packages/sources`, run `node dist/scripts/record-fixtures.js stlouis`. This spec is `layer-edit`, so `layer.json` is also written.
    - The measured candidate row count is 1. If the live recording finds a different number, the recorder's own rules decide, and the final report says so.
    - Files: `test/fixtures/stlouis/manifest.json`, `test/fixtures/stlouis/geocode.json`, `test/fixtures/stlouis/feed-candidates.json`, `test/fixtures/stlouis/geocode-candidate-1.json`, `test/fixtures/stlouis/feed-census.json`, `test/fixtures/stlouis/feed-count.json`, `test/fixtures/stlouis/layer.json`
    - _Requirements: 9.1, 9.2, 9.3, 9.7, 12.5_

  - [x] 7.5 Record the Washington DC fixtures
    - From `packages/sources`, run `node dist/scripts/record-fixtures.js dc`. The DC spec has no date, so no `layer.json` is written.
    - The measured candidate row count is 1. If the live recording finds a different number, the recorder's own rules decide, and the final report says so.
    - Files: `test/fixtures/dc/manifest.json`, `test/fixtures/dc/geocode.json`, `test/fixtures/dc/feed-candidates.json`, `test/fixtures/dc/geocode-candidate-1.json`, `test/fixtures/dc/feed-census.json`, `test/fixtures/dc/feed-count.json`
    - _Requirements: 9.1, 9.2, 9.7, 12.5_

  - [x] 7.6 Record the Akron fixtures
    - From `packages/sources`, run `node dist/scripts/record-fixtures.js akron`. This spec is `layer-edit`, so `layer.json` is also written.
    - The measured candidate row count is 2. If the live recording finds a different number, the recorder's own rules decide, and the final report says so.
    - Files: `test/fixtures/akron/manifest.json`, `test/fixtures/akron/geocode.json`, `test/fixtures/akron/feed-candidates.json`, `test/fixtures/akron/geocode-candidate-1.json`, `test/fixtures/akron/geocode-candidate-2.json`, `test/fixtures/akron/feed-census.json`, `test/fixtures/akron/feed-count.json`, `test/fixtures/akron/layer.json`
    - _Requirements: 9.1, 9.2, 9.3, 9.7, 12.5_

- [x] 8. Replay the recorded cities offline
  - [x] 8.1 Write the replay test for the six cities
    - For each key, replay the recorded lookup from `test/fixtures/<key>/` through the scripted fake `fetch` and check the Requirement 11 answer and `asOf` basis: Denver `non-lead` with `record date`, Philadelphia `non-lead` with `layer last edited`, Dallas `unknown` with `layer last edited`, St. Louis `lead` with `layer last edited`, DC `non-lead` with `date not published`, Akron `unknown` (utility side `non-lead`, home side `unknown`) with `layer last edited`.
    - Replay each recorded census and check its basis (`city class` for denver, philadelphia and dallas; `combined sides` for stlouis, dc and akron) and its total. A missing fixture file fails with the key and the file kind. Detroit's fixture folder is not touched.
    - Files: `test/cities.replay.test.ts`
    - Run `npx vitest run test/cities.replay.test.ts`. Done only when it passes.
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 12.1, 12.2, 12.3, 12.4, 12.5, 12.6_

- [x] 9. Checkpoint - All tests pass
  - Run `npm test` from the repo root. It type-checks and runs the whole suite with 0 failed and 0 skipped. Confirm the run counts of existing property tests are kept or higher. Ask the user if questions arise.
  - _Requirements: 13.9, 17.1_

- [x] 10. Run the live verification and write the report
  - Run these from the repo root and do not run any git command: `npm run build`, then `npm test` (0 failed, 0 skipped).
  - For each of the six keys, run `npm run lookup -- <key> "<Public_Test_Address>"`, `npm run census -- <key>`, `npm run crosscheck -- <key>` and `npm run sample -- <key> 20`. The six addresses are the Requirement 11 buildings: Denver "10 W 14th Ave Pkwy, Denver, CO 80204", Philadelphia "1400 John F Kennedy Blvd, Philadelphia, PA 19107", Dallas "1500 Marilla St, Dallas, TX 75201", St. Louis "1200 Market St, St. Louis, MO 63103", DC "2000 14th St NW, Washington, DC 20009", Akron "166 S High St, Akron, OH 44308".
  - Also run `npm run crosscheck -- detroit` and report its two totals. Both must be 0. If either is not, report the count and the rows and change nothing to make it 0.
  - The report gives: each command's exit code and output; each city's answer; each census basis and total next to the `returnCountOnly` total; each crosscheck's more severe and less severe totals; the sample's state counts and median time; the property tests with their run counts; and the credits used.
  - Report denver, philadelphia and dallas "less severe than the city's class" as measured. Any value other than 0 is a code bug.
  - Treat the 18 November numbers in Requirement 17.6, 17.7 and 17.8 as reference numbers only. Report what is measured and each difference. Do not tune any class map or rule to match. A command that cannot finish is reported by its named failure, never as a zero.
  - Files: none
  - _Requirements: 16.2, 16.3, 16.4, 17.1, 17.2, 17.3, 17.4, 17.5, 17.6, 17.7, 17.8, 17.9, 17.10, 17.11_

## Notes

- No task is optional. Every property test and example test is required.
- Each test task is done when its own file passes with `npx vitest run <file>`. The full type-checked suite runs at the two checkpoints.
- Wave rule: no two tasks in one wave write the same file. The graph below was checked against the Files lines.
- Tasks 3.4 and 6.9 both write `test/asof.property.test.ts`, and 3.1 and 3.5 both write `src/feed.ts`. Each pair sits in different waves, in order.
- The recorder tasks in section 7 need the network and the built `dist` from the checkpoint in task 5.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "1.3", "2.1"] },
    { "id": 2, "tasks": ["2.2", "3.1", "3.2", "3.4", "3.7"] },
    { "id": 3, "tasks": ["3.3"] },
    { "id": 4, "tasks": ["3.5", "3.6"] },
    { "id": 5, "tasks": ["4.1", "4.2"] },
    { "id": 6, "tasks": ["5"] },
    { "id": 7, "tasks": ["6.1", "6.2", "6.3", "6.4", "6.5", "6.6", "6.7", "6.8", "6.9", "6.10", "6.11", "6.12", "6.13", "6.14", "6.15", "6.16", "6.17", "6.18", "6.19", "6.20"] },
    { "id": 8, "tasks": ["7.1", "7.2", "7.3", "7.4", "7.5", "7.6"] },
    { "id": 9, "tasks": ["8.1"] },
    { "id": 10, "tasks": ["9"] },
    { "id": 11, "tasks": ["10"] }
  ]
}
```
