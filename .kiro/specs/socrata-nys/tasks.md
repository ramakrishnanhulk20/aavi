# Implementation Plan: socrata-nys

## Overview

This plan adds a second dialect, Socrata, to `@aavi/sources` (TypeScript, strict, ES modules) and adds New York State's lead service line inventory as the key `nys`. The package moves to 0.5.0. The order follows the build sequence in design.md:

1. The validator accepts `socrata`, `zipField`, `groupTimeoutMs` and a missing city.
2. The NYS file is copied by command, its SHA-256 is checked, and it is registered. This is the first task after the validator change and comes before any test that imports the registry.
3. The engine changes: the where builder, the transport headers, the ArcGIS move, the Socrata dialect, the ZIP check, the record date, the sample, the scripts and the recorder.
4. A build checkpoint.
5. The tests.
6. One live `record-fixtures` run for `nys`.
7. The offline replay.
8. A full-suite checkpoint.
9. The live verification and report of Requirement 21.

Rules for every task:

- All paths are under `packages/sources` unless a path starts with `.kiro`, `package-lock.json`, `.env.example` or `D:/`.
- Every test task ends by running its own file with `npx vitest run <file>` from `packages/sources`. It is done only when that file passes. The type-checked `npm test` runs only at the two checkpoints and in the last task.
- Every new test file opens with a comment of at most three lines that says what the file does not cover (Requirement 18.14).
- Every property test uses `RUNS_HEAVY` from `test/helpers/propertyConfig.ts` and carries the comment `Feature: socrata-nys, Property <n>: <title>`.
- Existing tests keep their run count or higher. No test is skipped.
- No class map and no rule is changed to match a reference number. A live difference is reported, not tuned away (Requirements 14.6, 17.4, 21.6, 21.8).
- `sources/nys.json` is copied with a command from the reviewed NYS spec file supplied with the feature request, never typed or edited. No other `sources/*.json` file changes.
- Test fixtures come from live recording only. They hold the public building and counts only. No family home address is written to any file.
- No git command is run. The threat model, the website and the Crew App are not touched.

## Tasks

- [x] 1. Make the validator accept the Socrata dialect and the new spec fields
  - [x] 1.1 Add the dialect, the endpoint check and the two spec fields
    - In `types.ts`: `dialect` is `'arcgis' | 'socrata'`; `locality.city` is optional; `SourceSpec` gains `zipField?: string` and `groupTimeoutMs?: number`; `Deps` gains `appToken?: string`; the `AsOf` basis gains `'dataset last updated'`.
    - In `spec.ts`: `dialect` must be `arcgis` or `socrata`, else `SpecError('dialect')`. For `socrata` only, add `checkSocrataEndpoint`, built from `URL` parts as the design says (no `https://` literal in `src/`), with the path `endpoint` on every failure. The ArcGIS endpoint rule is unchanged.
    - `zipField` uses the same identifier check as `addressField`, and joins the duplicate field check after `cityField` and before the declared parts. `groupTimeoutMs` is accepted only as a whole number from 1000 to 120000 and is not noted in the duplicate check or compared with `timeoutMs`.
    - `locality.city` is required unless the spec declares `zipField`. Without both, the error path is `locality.city`. A present city must still be non-empty text.
    - The validator rejects any declared field name equal to "n" or "N", in both dialects (Requirement 8.9).
    - Files: `src/types.ts`, `src/spec.ts`
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.9, 11.1, 11.2, 11.3, 11.8_

  - [x] 1.2 Write the property tests for the validator and the spec round trip
    - Add the `socrata` dialect, optional `zipField`, optional `groupTimeoutMs` and an optional missing city to the spec generator in `test/helpers/generators.ts`, so generated specs stay valid. Generated Socrata endpoints are built from a four-and-four id at run time.
    - **Property 1: Only a reviewed Socrata endpoint is accepted**
    - **Property 2: Dialect, `zipField` and `locality.city` rules**
    - **Property 3: `groupTimeoutMs` is a whole number from 1,000 to 120,000**
    - **Property 4: Spec round trip**
    - **Validates: Requirements 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 11.1, 11.2, 11.3, 11.8, 11.10**
    - Files: `test/helpers/generators.ts`, `test/spec.socrata.property.test.ts`
    - Run `npx vitest run test/spec.socrata.property.test.ts`. Done only when it passes.

  - [x] 1.3 Write the example tests for the validator
    - One example per rejected `groupTimeoutMs` value: 999, 120001, 1.5, "120000", a negative number, `NaN`, `Infinity`, `null`, `true`. Both bounds 1000 and 120000 are accepted. A `groupTimeoutMs` smaller than `timeoutMs` is accepted. The error path is `groupTimeoutMs`.
    - One example per endpoint rule: upper-case id letter, wrong id length, missing hyphen, query string, fragment, port, user name, extra path segment, `http` scheme. Each gives path `endpoint` for `socrata`, and the same text is still judged by the 0.4.0 rule for `arcgis`.
    - `zipField` examples: not an identifier gives path `zipField`; a repeat of `addressField` names the field and the paths of its first two uses; a spec with `zipField` and no `locality.city` is valid; a spec with neither gives path `locality.city`; an unknown dialect gives path `dialect`.
    - Files: `test/spec.test.ts`
    - Run `npx vitest run test/spec.test.ts`. Done only when it passes.
    - _Requirements: 1.2, 1.3, 1.4, 1.5, 1.6, 8.2, 8.4, 8.5, 8.7, 11.2, 11.3, 11.8_

  - [x] 1.4 Write the example tests for the reserved field name "n"
    - One example per dialect, `arcgis` and `socrata`, for each of the names "n" and "N": a spec that declares the name in a field is rejected. Check at least `addressField`, `cityField` and `zipField`, and a declared part. Each gives the path of the field that holds the name.
    - A name that only contains the letter, such as "nn", "n1" or "street_n", is still accepted.
    - Add these to the existing validator example test file, after the examples of 1.3.
    - Files: `test/spec.test.ts`
    - Run `npx vitest run test/spec.test.ts`. Done only when it passes.
    - _Requirements: 8.9_

- [x] 2. Copy the NYS file and register it
  - [x] 2.1 Copy the file, check its SHA-256 and add the registry entry
    - Copy the reviewed NYS spec file supplied with the feature request to `sources/nys.json` with one command (`Copy-Item`), so the bytes are identical. Do not open the file in an editor and do not retype any key.
    - Compute the SHA-256 of `sources/nys.json` (`Get-FileHash -Algorithm SHA256`) and compare it with `735220aa949dbc6137f3eec84e20de9e54d2465a2eadb28553ea033c91496fe4`. Report both values. If they differ, delete the copy, add nothing to the registry, stop, and report the mismatch.
    - Only after the hash matches: add one import line and one `register` entry for `nys` in `src/specs.ts`, so the registry holds eight keys. Do not edit any other `sources/*.json` file.
    - Files: `sources/nys.json`, `src/specs.ts`
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.9_

  - [x] 2.2 Write the registry and class map tests
    - `specs.test.ts`: the registry holds exactly eight keys and `specFor` returns the spec whose `key` equals the lookup key (change "seven" to eight). The SHA-256 of `sources/nys.json` equals `735220aa949dbc6137f3eec84e20de9e54d2465a2eadb28553ea033c91496fe4`. The `wholeLine` map holds 20 keys, the `utilitySide` raise-only part 160 keys and the `homeSide` raise-only part 243 keys. The spec declares the fields listed in Requirement 13.4.
    - Classifier examples against the copied maps: a key with a curly quote and the key with the circled i read as they stand in the file, with no normalization; a value that differs only by a straight quote reads `unknown`; a missing class field reads `unknown` with the side blank; non-lead reads only from a whole listed key.
    - `index.test.ts`: the package exports `specs` and `specFor` with all eight keys (add `nys`).
    - Files: `test/specs.test.ts`, `test/index.test.ts`
    - Run `npx vitest run test/specs.test.ts test/index.test.ts`. Done only when both files pass.
    - _Requirements: 13.6, 13.7, 13.10, 13.11, 14.3, 14.4, 14.5, 14.6, 20.4_

- [x] 3. Make the engine changes
  - [x] 3.1 Add the ZIP clause to the where builder
    - Export `MATCH_ALL = '1=1'`. `buildExclusionClause` returns `MATCH_ALL` when the spec has no `exclude`.
    - `buildCandidateWhere` builds the 0.4.0 text and, when `zipField` is declared, appends ` AND <zipField> = <quoteLiteral(key.zip)>` last. It returns `null` when `quoteLiteral` refuses the ZIP. Without `zipField` the text is the 0.4.0 text byte for byte.
    - `buildSampleWhere` keeps its 0.4.0 rule and returns `null` when `cityField` is declared and `locality.city` is absent.
    - Files: `src/where.ts`
    - _Requirements: 5.5, 9.1, 9.2, 9.5, 9.6, 9.7_

  - [x] 3.2 Add the optional headers argument to the transport
    - `guardedFetch` and `guardedJson` take an optional `headers` argument. The request headers become `{ ...headers, accept: 'application/json' }`, so a caller cannot replace `accept`. The same headers go on every hop of a redirect chain, and the existing same-host rule still refuses a hop to another host.
    - `net.ts` never reads `Deps.appToken`, never logs, and never copies a header or a URL into an error. A header value that `fetch` rejects surfaces as the `network` reason with no text from the thrown error.
    - Files: `src/net.ts`
    - _Requirements: 12.4, 12.9, 19.7_

  - [x] 3.3 Capture request headers in the fake fetch
    - `createFakeFetch` records the header set of each request next to its URL, and exposes it to tests. Existing calls and the existing recorded fields keep their shape.
    - Files: `test/helpers/fakeFetch.ts`
    - _Requirements: 18.9, 18.10_

  - [x] 3.4 Move the ArcGIS code into its dialect file and rewire the feed
    - Create `src/dialects/arcgis.ts` from today's ArcGIS request builders and reply readers (`queryUrl`, `hasErrorObject`, `attributesOf`, `OBJECT_ID_FIELD` and the `f=json`, `outStatistics`, `returnCountOnly`, `resultOffset` and `editingInfo.dataLastEditDate` code). The request text stays the same string byte for byte. The only edits are the function signatures of the `Dialect` contract and `MATCH_ALL` in place of the literal `'1=1'`. The file never imports `net.ts` and never calls `guardedJson`.
    - In `feed.ts`: add the `Dialect` interface, `GroupedRead`, `RequestKind`, `groupCap(spec)` (1000 for `arcgis`, 5000 for `socrata`) and `timeoutFor(spec, kind)` (grouped kind uses `groupTimeoutMs`, then `timeoutMs`, then 10,000; every other kind uses `timeoutMs`, then 10,000, and never `groupTimeoutMs`). `MAX_GROUPS` stays exported at 1000 and only `groupCap` reads it.
    - Add `readJson(spec, kind, url, deps)`: it sends `X-App-Token` only when the spec is `socrata`, `deps.appToken` is a non-empty string, and the URL host equals the spec endpoint host. It holds the one `guardedJson(` call in the file, and every query function passes its `RequestKind`.
    - `candidateFields(spec)` appends `zipField` after `cityField`. Truncation is decided in one place: `serverCut || rows.length > groupCap(spec)`. `AddressOutcome`'s `address` kind gains `zip: string | null` (null for ArcGIS). `readFeedReply(body, spec?)` gains an optional second argument and reads as ArcGIS without it. `feed.ts` re-exports `OBJECT_ID_FIELD`.
    - The dialect table has the ArcGIS entry only at this step. `feed.ts` does not mention the token header outside `readJson`.
    - Files: `src/dialects/arcgis.ts`, `src/feed.ts`
    - _Requirements: 3.3, 3.6, 4.5, 5.7, 9.3, 9.6, 11.4, 11.5, 11.6, 11.7, 12.2, 12.3, 12.4, 20.7_

  - [x] 3.5 Add the Socrata dialect and its feed branch
    - Create `src/dialects/socrata.ts` with the same ten functions as the ArcGIS file. Every request is `GET <endpoint>?<params>` built with `URLSearchParams`. Candidates send `$select`, `$where`, `$limit=6`. Grouped sends `$select=<fields>,count(*) as n`, `$group`, `$order` and `$limit=<cap + 1>`, with no `$where`. Count sends `$select=count(*) as n` and `$where` only when the text is not `MATCH_ALL`. Address-at sends the address field then the ZIP field when declared, `$where` when not `MATCH_ALL`, `$order=:id`, `$offset` and `$limit=1`. The record date request is `https://<host>/api/views/<id>.json`, built with `URL` parts.
    - `completeRow` turns every declared key a row omits into `null` and drops undeclared keys. `readTextCount` accepts only `^(0|[1-9][0-9]*)$` text whose number passes `Number.isSafeInteger`. `readCandidates` gives `incomplete` at 6 rows or more and `bad-shape` for a non-array or a non-object element. `readGroups` gives each row `n` from `readTextCount` (null when invalid) and `serverCut` false. `readCount` needs an array of exactly one object with its own `n` key, else a named failure, and `bad-count` for a bad text.
    - Add the Socrata entry to the dialect table in `feed.ts`. Without a Socrata spec nothing in the 0.4.0 path changes.
    - Files: `src/dialects/socrata.ts`, `src/feed.ts`
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 2.10, 3.1, 3.2, 3.4, 3.5, 3.7, 3.8, 3.9, 4.1, 4.2, 4.3, 4.4, 5.1, 5.2, 5.3, 6.1, 7.1, 7.2, 7.3, 19.1, 19.2_

  - [x] 3.6 Add the ZIP check and the Geocoder text for a kept row
    - Add `checkZip(spec, row, zip)` returning `not-declared`, `same`, `differs` or `unusable`, using `trimEdges` and exact equality, never a substring match. Add `rowQuery(spec, address, zip)`: `address, city, state zip` when `locality.city` is declared (the 0.4.0 text), else `address, state zip`.
    - `confirmCandidates` runs `checkTown` and `checkZip` before the row's Geocoder call, with the table in design.md: a proven `differs` on either check drops the row with no Geocoder call and wins over `unusable`; otherwise an `unusable` result leaves the row unconfirmed with no Geocoder call; otherwise the existing address check runs, using `rowQuery`. A spec with neither field behaves as in 0.4.0.
    - Files: `src/confirm.ts`
    - _Requirements: 9.4, 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9, 10.10_

  - [x] 3.7 Read the dataset date for a Socrata source
    - `layerEditAsOf` keeps the ArcGIS path and basis `layer last edited`. For `socrata` it accepts `rowsUpdatedAt` only as a whole number of epoch seconds from 946,684,800 to 4,102,444,800, both ends included, and returns `asOfFromValue(seconds * 1000, 'dataset last updated')`. Milliseconds, text, a fraction, `NaN`, `null`, a missing value and an out-of-range value give `date unavailable`. The whole function stays inside its own `catch`. The `Date` is made in `asof.ts` only and `deps.now` is never read.
    - Files: `src/asof.ts`
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8_

  - [x] 3.8 Type the row's ZIP in the sample
    - Add `sampleInput(spec, row)`: with `zipField` it returns `<address>, <state> <ZIP>` from the row's own ZIP, or `null` when the ZIP is not text or is empty after `trimEdges`. Without `zipField` it returns the 0.4.0 text, or `null` when `locality.city` is absent.
    - `runSample` reads the row's ZIP from the address outcome, counts a `null` input in a new `unresolved` total, and does not call `lookup` for it. `SampleSummary` gains `unresolved`. `formatSummary` prints an `unresolved: <n>` line only when it is above 0, so every existing output is unchanged. The typed text stays in a local variable and is never printed or stored.
    - Files: `src/sample.ts`
    - _Requirements: 5.4, 5.5, 5.6, 5.7, 17.6_

  - [x] 3.9 Pass the app token and the group cap through the scripts
    - Create `scripts/appToken.ts` with `depsFromEnv(env)`. It returns `{ appToken }` when `SOCRATA_APP_TOKEN` is a non-empty string and `{}` otherwise, and never prints.
    - `lookup`, `census`, `sample` and `crosscheck` entry points call `main(argv, io, depsFromEnv(process.env))`. The `main` signatures stay, so tests keep passing their own `Deps`. No script prints the token, a typed address, a matched address of a sampled home, or an unknown key.
    - In `crosscheck.ts` replace the local `MAX_GROUPS` with `groupCap(spec)`. A grouped timeout gives a named error and no totals. A measured value above 0 for rows less severe exits with code 1.
    - Files: `scripts/appToken.ts`, `scripts/lookup.ts`, `scripts/census.ts`, `scripts/sample.ts`, `scripts/crosscheck.ts`
    - _Requirements: 3.3, 3.4, 11.9, 12.6, 12.7, 17.1, 17.2, 17.3, 17.4, 17.5, 17.6, 17.7_

  - [x] 3.10 Add the nys building to the recorder
    - Add `nys` to the `BUILDINGS` table with the stored-apart pieces: house number 65, street word Niagara, typed street text, and the tail `Buffalo, NY 14202`. No full address literal sits in the file.
    - The step that confirms each kept candidate row calls `rowQuery(spec, address, home.zip)`. The layer file for `nys` holds only `id`, `name` and `rowsUpdatedAt` from the dataset view metadata, never its columns or column samples. The recorder reads `depsFromEnv(process.env)` and never prints the token.
    - The abort rule stays: if any candidate address does not start with the building's house number and street, nothing is written. The recorder writes only the folder of its one key, never the top-level `manifest.json` and never another key's files.
    - Files: `scripts/record-fixtures.ts`
    - _Requirements: 10.7, 12.6, 15.4, 15.5, 15.6, 15.7, 15.9_

  - [x] 3.11 Set the version to 0.5.0 and add the env example
    - Change the version in `packages/sources/package.json` and refresh the workspace entry in the root `package-lock.json`. `src/version.ts` reads `package.json`, so it needs no edit. Add no runtime dependency.
    - Create the root `.env.example` with the single line `SOCRATA_APP_TOKEN=` and an empty value, and no other value.
    - Files: `package.json`, `../../package-lock.json`, `../../.env.example`
    - _Requirements: 12.8, 20.1, 20.2, 20.3, 20.5_

- [x] 4. Checkpoint - Build compiles
  - Run `npm run build` from the repo root. It must compile with no error. Fix any type error in the files above. Ask the user if questions arise.
  - Files: none
  - _Requirements: 21.1_

- [x] 5. Write the tests
  - [x] 5.1 Write the property test for the ZIP in the where text
    - **Property 5: One where builder, and the ZIP only as a quoted value**
    - ZIP texts include apostrophes, `%`, `_`, `--`, `' OR 1=1` and Unicode quotes. The 0.4.0 builder text is the oracle for specs without `zipField`. A refused ZIP gives `null`.
    - **Validates: Requirements 2.3, 2.10, 9.1, 9.2, 9.5, 9.6, 9.7**
    - Files: `test/where.zip.property.test.ts`
    - Run `npx vitest run test/where.zip.property.test.ts`. Done only when it passes.

  - [x] 5.2 Write the example tests for the where builders
    - The measured text: for Buffalo City Hall the filter is `UPPER(street_address) LIKE '65 NIAGARA%' AND zip_code = '14202'`. A refused ZIP gives `null`. `MATCH_ALL` is `1=1`. `buildSampleWhere` with `cityField` and no city gives `null`.
    - Files: `test/where.test.ts`
    - Run `npx vitest run test/where.test.ts`. Done only when it passes.
    - _Requirements: 9.1, 9.5, 9.6, 5.5_

  - [x] 5.3 Write the property tests for the Socrata dialect
    - **Property 6: Socrata candidate request carries only declared columns**
    - **Property 7: Socrata candidate replies are complete, incomplete or a named failure**
    - **Property 9: Socrata grouped request always carries a limit**
    - **Property 10: The group cap decides complete or truncated**
    - **Property 11: A Socrata text count is accepted only in canonical form**
    - **Property 12: Socrata count request and reply**
    - **Property 13: Socrata sample read by position**
    - Parse the built URLs with `URL` and `URLSearchParams`. Reply bodies are generated JSON of every shape. Property 10 covers both dialects, including `exceededTransferLimit` for ArcGIS and group lengths from 0 to cap plus 2.
    - **Validates: Requirements 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.9, 3.1, 3.2, 3.3, 3.5, 3.6, 3.7, 3.8, 3.9, 4.1, 4.2, 4.3, 4.4, 4.6, 5.1, 5.2, 5.3, 7.1, 7.2, 7.4, 9.3, 19.2**
    - Files: `test/dialect.socrata.property.test.ts`
    - Run `npx vitest run test/dialect.socrata.property.test.ts`. Done only when it passes.

  - [x] 5.4 Write the property test that ArcGIS requests are unchanged
    - **Property 15: ArcGIS requests are unchanged**
    - Hold a copy of the 0.4.0 builders and readers in the test as the reference. Every URL from `dialects/arcgis.ts` equals the reference URL, and every reader gives the reference outcome for any body. The candidate field list for a spec without `zipField` equals the 0.4.0 list.
    - **Validates: Requirements 4.5, 5.7, 9.6, 20.7**
    - Files: `test/dialect.arcgis.property.test.ts`
    - Run `npx vitest run test/dialect.arcgis.property.test.ts`. Done only when it passes.

  - [x] 5.5 Write the property test for missing class fields
    - **Property 8: A missing class field never reads milder than unknown**
    - Use NYS-shaped rows from the copied spec with any subset of the three class fields omitted. The completed row holds `null` for each, the classifier reads each as `unknown`, and an omitted `sl_category` never gives `non-lead`.
    - **Validates: Requirements 3.9, 14.3**
    - Files: `test/lookup.missing.property.test.ts`
    - Run `npx vitest run test/lookup.missing.property.test.ts`. Done only when it passes.

  - [x] 5.6 Write the example tests for the feed
    - `groupCap` is 1000 for `arcgis` and 5000 for `socrata`. `timeoutFor` examples for each kind with and without `timeoutMs` and `groupTimeoutMs`. Text counts: "0" and "5863097" are accepted; "", "-1", "01", "1.0", "1e3", " 5", "9007199254740993" and a JSON number give `bad-count`. A count reply with no `n`, two rows, or a non-array is a named failure.
    - Group examples through the feed: 1,001 ArcGIS groups and 5,001 Socrata groups are `truncated`; 1,150 Socrata groups are `groups`. A Socrata group row with no `sl_category` carries `null` for it. Every Socrata grouped request carries `$limit`. The sample read for `nys` sends `$order=:id`, `$offset` and `$limit=1`. `feed.ts` has exactly one `guardedJson(` call. Detroit's candidate `outFields` equals the 0.4.0 string.
    - Files: `test/feed.test.ts`
    - Run `npx vitest run test/feed.test.ts`. Done only when it passes.
    - _Requirements: 3.1, 3.2, 3.5, 3.6, 3.7, 3.9, 4.2, 4.3, 4.4, 11.4, 11.5, 11.6, 18.1, 18.2, 18.3_

  - [x] 5.7 Write the property test for per-request timeouts
    - **Property 20: Each request uses its own timeout**
    - Fake timers and a transport that never settles. Check that grouped queries use `groupTimeoutMs` when declared and that lookups, counts, sample reads and the record date read never do. Each Geocoder call sets 10,000. No test waits for a real timeout.
    - **Validates: Requirements 11.4, 11.5, 11.6, 11.7, 18.7, 18.8**
    - Files: `test/feed.timeout.property.test.ts`
    - Run `npx vitest run test/feed.timeout.property.test.ts`. Done only when it passes.

  - [x] 5.8 Write the property tests for the ZIP check and the lookup
    - **Property 17: The ZIP check matches only the trimmed visitor ZIP**
    - **Property 18: A row from another ZIP never reaches a class**
    - **Property 19: The Geocoder text for a kept row**
    - ZIP generator: padding by space, tab, CR and LF, mixed values, empty text and non-text values. Rows with mixed ZIPs come back from the scripted Socrata server, including rows the filter should have removed. Include a spec with both `zipField` and `cityField`.
    - **Validates: Requirements 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9, 10.10, 18.4, 18.5**
    - Files: `test/lookup.zip.property.test.ts`
    - Run `npx vitest run test/lookup.zip.property.test.ts`. Done only when it passes.

  - [x] 5.9 Write the example tests for the lookup
    - The same street address in two ZIPs, both rows returned: the answer comes from the visitor's ZIP and `recordCount` is 1. A Geocoder match with no ZIP gives `source-unavailable` and sends no candidate request. A refused ZIP sends no request and gives `no-exact-match`. A blank or non-text row ZIP is unconfirmed. HTTP 400 gives `source-unavailable`. Six rows give `could-not-confirm-unique-match`. A reply that is not an array gives `source-unavailable`.
    - Files: `test/lookup.test.ts`
    - Run `npx vitest run test/lookup.test.ts`. Done only when it passes.
    - _Requirements: 2.6, 2.7, 2.8, 9.4, 9.5, 10.3, 10.4, 10.5, 18.5, 19.2_

  - [x] 5.10 Extend the timeout property test to Socrata faults
    - Add Socrata faults to `test/lookup.timeout.property.test.ts`: a never-settling transport on the candidate query, a grouped query, a count, a sample read and the record date read; HTTP 400; and a bad reply shape. Candidate, grouped, count and sample faults end in a non-answer or a named error with no class. A failed record date read keeps the answer with `date unavailable`. Fake timers only. The existing run counts are kept.
    - Files: `test/lookup.timeout.property.test.ts`
    - Run `npx vitest run test/lookup.timeout.property.test.ts`. Done only when it passes.
    - _Requirements: 2.8, 11.9, 18.8, 19.1, 19.3_

  - [x] 5.11 Write the property test for the dataset date
    - **Property 16: The dataset date is the UTC day of its epoch seconds**
    - Whole epoch seconds from 946,684,800 to 4,102,444,800, a sentinel `deps.now` that proves the clock is never read, and several `TZ` values. Every other value gives `date unavailable`.
    - **Validates: Requirements 6.2, 6.3, 6.6, 6.8, 18.12**
    - Files: `test/asof.socrata.property.test.ts`
    - Run `npx vitest run test/asof.socrata.property.test.ts`. Done only when it passes.

  - [x] 5.12 Write the example tests for the record date
    - Epoch seconds become the UTC day with basis `dataset last updated`. Milliseconds, text, "1.5e9", a fraction, `NaN`, `null`, an out-of-range value and a missing value give `date unavailable`. Both bounds are accepted. A failed or timed-out view read keeps the answer with `date unavailable`. The ArcGIS basis `layer last edited` is unchanged. The view request goes to `/api/views/<id>.json` on the spec's own host.
    - Files: `test/asof.test.ts`
    - Run `npx vitest run test/asof.test.ts`. Done only when it passes.
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.7, 18.11_

  - [x] 5.13 Write the property test for the sample's typed text
    - **Property 14: The sample types the row's own ZIP**
    - Address texts are built at run time. ZIP values include non-text, empty and padded text. A `null` input never reaches `lookup`.
    - **Validates: Requirements 5.4, 5.5, 5.6**
    - Files: `test/sample.zip.property.test.ts`
    - Run `npx vitest run test/sample.zip.property.test.ts`. Done only when it passes.

  - [x] 5.14 Write the example tests for the sample
    - A `nys` sample reads rows by position, types `<address>, NY <ZIP>` into the lookup and counts a row with a blank ZIP as unresolved with no lookup. `formatSummary` prints `unresolved` only above 0. Detroit's sample request and output are unchanged. The count range 1 to 100 is kept.
    - Files: `test/sample.test.ts`
    - Run `npx vitest run test/sample.test.ts`. Done only when it passes.
    - _Requirements: 5.1, 5.2, 5.4, 5.6, 5.7, 17.5_

  - [x] 5.15 Write the example tests for the transport headers
    - Given headers are sent and `accept` cannot be replaced. The same headers go on each hop of a same-host redirect. A redirect to another host is refused with no second request. Size cap, timeout and certificate behavior still hold. A failure on a request that carried the header names the reason only.
    - Files: `test/net.test.ts`
    - Run `npx vitest run test/net.test.ts`. Done only when it passes.
    - _Requirements: 12.4, 12.9, 19.7_

  - [x] 5.16 Write the property test for the app token
    - **Property 21: The token reaches only the spec's own Socrata host**
    - Plant generated token texts and run lookup, census, count, sample read, record date read and Crosscheck, with redirects scripted to the same host and to another host. The token appears only as the `X-App-Token` value on requests to the spec's own host. No Geocoder request, no ArcGIS request, no URL, no error value, no log line and no script output holds it. Without a token no request carries the header.
    - **Validates: Requirements 12.2, 12.3, 12.4, 12.5, 12.9, 12.10, 18.9, 18.10**
    - Files: `test/token.property.test.ts`
    - Run `npx vitest run test/token.property.test.ts`. Done only when it passes.

  - [x] 5.17 Update the census example test
    - The stamp equals the on-disk version, now 0.5.0. A Socrata whole-line census with 1,150 groups passes, with a blank group counted under the `""` key. 5,001 Socrata groups and 1,001 ArcGIS groups throw `too-many-groups` and return no counts. A group `n` that is not a valid text count throws `bad-count`. A grouped timeout throws a named error and returns no counts.
    - Files: `test/census.test.ts`
    - Run `npx vitest run test/census.test.ts`. Done only when it passes.
    - _Requirements: 3.4, 3.5, 3.7, 3.9, 11.9, 18.3, 20.2_

  - [x] 5.18 Update the side-only census test
    - Same group-count examples for the side-only census: 1,001 ArcGIS and 5,001 Socrata groups throw `too-many-groups`; 1,150 Socrata groups pass. A missing group key reads as `null` and classifies as `unknown`.
    - Files: `test/census.sides.test.ts`
    - Run `npx vitest run test/census.sides.test.ts`. Done only when it passes.
    - _Requirements: 3.4, 3.5, 3.7, 3.9, 18.3_

  - [x] 5.19 Update the census property test
    - The stamp equals the on-disk version, now 0.5.0. The run count is kept or higher.
    - Files: `test/census.property.test.ts`
    - Run `npx vitest run test/census.property.test.ts`. Done only when it passes.
    - _Requirements: 18.13, 20.2_

  - [x] 5.20 Update the Crosscheck example test
    - 1,001 ArcGIS groups and 5,001 Socrata groups print `error: too-many-groups` and no totals; 1,150 Socrata groups give totals. A grouped timeout prints a named error and no totals. A measured value above 0 for rows less severe exits with code 1.
    - Files: `test/crosscheck.test.ts`
    - Run `npx vitest run test/crosscheck.test.ts`. Done only when it passes.
    - _Requirements: 3.4, 11.9, 17.3, 17.4, 18.3_

  - [x] 5.21 Update the Crosscheck property test
    - `summarizeGroups` takes its cap from `groupCap(spec)`: over any group count from 0 to cap plus 2, for each dialect, the result is `too-many-groups` exactly above the cap. The run count is kept or higher. The registry now holds `nys`, so the test still passes with eight specs.
    - Files: `test/crosscheck.property.test.ts`
    - Run `npx vitest run test/crosscheck.property.test.ts`. Done only when it passes.
    - _Requirements: 3.3, 3.4, 3.5, 3.6, 3.7, 18.13_

  - [x] 5.22 Update the script tests
    - Add `nys` to the key lists. `lookup`, `census`, `crosscheck` and `sample` accept the key `nys`. `depsFromEnv` returns the token when `SOCRATA_APP_TOKEN` is non-empty and `{}` when it is unset or empty. A planted token never appears in any script output. No output holds a typed address, an unknown key or a sampled home's address. The Detroit and ArcGIS argument shapes and output are unchanged.
    - Files: `test/scripts.test.ts`
    - Run `npx vitest run test/scripts.test.ts`. Done only when it passes.
    - _Requirements: 12.6, 12.7, 12.10, 17.1, 17.2, 17.3, 17.5, 17.6, 17.7_

  - [x] 5.23 Update the privacy scan
    - The fixed list gains the words "65" and "niagara" for the `nys` folder, so the Public_Building's words are allowed only there and in the specs folder. A family address in any other file still fails the scan.
    - Files: `test/privacy.test.ts`
    - Run `npx vitest run test/privacy.test.ts`. Done only when it passes.
    - _Requirements: 15.8, 15.9_

  - [x] 5.24 Update the scan test
    - Load `src/dialects` as well as `src`. Remove `Socrata` from the forbidden word list; keep CKAN, Pittsburgh and the others. The `${spec.endpoint}/query?` check moves to `src/dialects/arcgis.ts`.
    - Add: the dialect files do not import `net.ts`, do not call `guardedJson`, and export the same ten function names. `groupCap(` and `timeoutFor(` are each defined once, in `feed.ts`. `groupTimeoutMs` is read only in `feed.ts` and `spec.ts`. `MAX_GROUPS` is not read in `scripts/`. The string `x-app-token` in any case appears only in `src/feed.ts`, and `appToken` is not read in `src/net.ts`. `feed.ts` keeps one `guardedJson(` call. No `https://` literal in `src/` other than the Geocoder constant. No `Date` outside `asof.ts`, and no clock read in it. No new message or spec text uses "safe". Every `numRuns` is `RUNS_HEAVY` or higher. A file in `sources/` that is missing from the registry fails the test.
    - Files: `test/scan.test.ts`
    - Run `npx vitest run test/scan.test.ts`. Done only when it passes.
    - _Requirements: 12.5, 13.8, 18.13, 19.4, 19.5, 20.5_

  - [x] 5.25 Update the package test
    - Version 0.5.0, no runtime dependency, and `npm pack -w @aavi/sources` gives a 0.5.0 package. The root `.env.example` holds `SOCRATA_APP_TOKEN=` with an empty value and no other value.
    - Files: `test/package.test.ts`
    - Run `npx vitest run test/package.test.ts`. Done only when it passes.
    - _Requirements: 12.8, 20.1, 20.3, 20.5_

  - [x] 5.26 Update the bundle test
    - The on-disk version is 0.5.0 and the bundle still builds with the new JSON import.
    - Files: `test/bundle.test.ts`
    - Run `npx vitest run test/bundle.test.ts`. Done only when it passes.
    - _Requirements: 20.1, 20.6_

  - [x] 5.27 Update the recorder property test
    - **Property 15 (recorder): The recorder writes only public-building addresses**, extended to `nys`. When any candidate address does not start with house number 65 and the word Niagara, no file is written, including no manifest. The run uses a scripted transport and a temp folder.
    - **Validates: Requirements 15.6, 15.7**
    - Files: `test/recorder.property.test.ts`
    - Run `npx vitest run test/recorder.property.test.ts`. Done only when it passes.

  - [x] 5.28 Update the recorder example test
    - A `nys` run into a temp folder writes `geocode.json`, `feed-candidates.json`, `geocode-candidate-<n>.json` for each kept row, `feed-census.json`, `feed-count.json`, `layer.json` (only `id`, `name` and `rowsUpdatedAt` from the view metadata) and the key's own `manifest.json`. The Geocoder text for each kept row is `<address>, NY 14202`. The top-level `manifest.json` and every other key's files are byte for byte unchanged.
    - Files: `test/recorder.test.ts`
    - Run `npx vitest run test/recorder.test.ts`. Done only when it passes.
    - _Requirements: 15.4, 15.5, 15.6, 15.7_

- [x] 6. Record the nys fixtures live
  - [x] 6.1 Record the nys fixtures
    - From the repo root run `npm run build` so `dist` is current, then from `packages/sources` run `node dist/scripts/record-fixtures.js nys`. The group query can take up to 35 seconds, so allow a long command timeout. If `SOCRATA_APP_TOKEN` is set the recorder uses it and prints nothing about it.
    - Check that the folder holds only Buffalo City Hall and counts. If the recorder aborts, report the named failure and write nothing by hand. The expected candidate row count is 1. If the live recording finds a different number, the recorder's own rules decide, and the final report says so.
    - Files: `test/fixtures/nys/manifest.json`, `test/fixtures/nys/geocode.json`, `test/fixtures/nys/feed-candidates.json`, `test/fixtures/nys/geocode-candidate-1.json`, `test/fixtures/nys/feed-census.json`, `test/fixtures/nys/feed-count.json`, `test/fixtures/nys/layer.json`
    - _Requirements: 15.1, 15.2, 15.3, 15.4, 15.5, 15.9_

- [x] 7. Replay nys offline
  - [x] 7.1 Add nys to the replay test
    - Replay the recorded `nys` lookup from `test/fixtures/nys/` through the scripted fake `fetch`. Check `unknown`, `utilitySide` and `homeSide` both reading `Unknown` as the source wrote them, and `asOf` of `{ date: "2026-10-06", basis: "dataset last updated" }`. Check that the filter text carries the ZIP and that the request for the Niagara Falls Blvd row is never made.
    - Replay the recorded census and check basis `city class` and total 5,863,097. If the recorded total differs from that number, do not edit the fixture or the test: report the recorded value and stop.
    - A missing fixture file fails with the key and the file kind. The replay makes no network call. No file of another key's fixture folder is touched.
    - Files: `test/cities.replay.test.ts`
    - Run `npx vitest run test/cities.replay.test.ts`. Done only when it passes.
    - _Requirements: 15.1, 15.2, 15.3, 15.10, 16.1, 16.2, 16.3, 16.4_

- [x] 8. Checkpoint - All tests pass
  - Run `npm test` from the repo root. It type-checks and runs the whole suite with 0 failed and 0 skipped. Confirm the run counts of existing property tests are kept or higher. Ask the user if questions arise.
  - Files: none
  - _Requirements: 18.13, 21.1_

- [x] 9. Run the live verification and write the report
  - Run these from the repo root and do not run any git command: `npm run build`, then `npm test` (0 failed, 0 skipped).
  - Run the four `nys` commands: `npm run lookup -- nys "65 Niagara Sq, Buffalo, NY 14202"`, `npm run census -- nys`, `npm run crosscheck -- nys` and `npm run sample -- nys 20`.
  - Run the Detroit commands: `npm run lookup -- "2 Woodward Ave, Detroit, MI 48226"`, `npm run census`, `npm run crosscheck` and `npm run sample -- 20`. Run the four commands for each of the six ArcGIS keys: `npm run lookup -- <key> "<address>"`, `npm run census -- <key>`, `npm run crosscheck -- <key>` and `npm run sample -- <key> 20`. The addresses are: denver "10 W 14th Ave Pkwy, Denver, CO 80204", philadelphia "1400 John F Kennedy Blvd, Philadelphia, PA 19107", dallas "1500 Marilla St, Dallas, TX 75201", stlouis "1200 Market St, St. Louis, MO 63103", dc "2000 14th St NW, Washington, DC 20009", akron "166 S High St, Akron, OH 44308". Each must pass unchanged from the earlier specs.
  - Run `npm pack -w @aavi/sources`, report that the package version is 0.5.0, then delete the tarball it wrote.
  - The report gives: each command's exit code and output; the answer for `nys`; the census basis and total next to the count; the Crosscheck totals; the sample's state counts and median time; the property tests with their run counts; and the credits used.
  - Treat the 18 November numbers in Requirement 21.7 as reference numbers only: census lead 418,101, galvanized requiring replacement 48,066, unknown 2,013,403, non-lead 3,383,527, total 5,863,097, `rawCounts` with `""` at 889,385; Crosscheck 1,150 groups, 135,274 rows more severe, 0 less severe. Report what is measured and each difference. Do not tune any class map or rule to match.
  - If the live Crosscheck for `nys` measures rows less severe above 0, treat it as a code bug, report the count and the rows, and change nothing to make it 0. A command that cannot finish is reported by its named failure, never as a zero.
  - Leave the threat model, the website and the Crew App unchanged.
  - Files: none
  - _Requirements: 17.1, 17.2, 17.3, 17.4, 17.5, 17.6, 17.7, 21.1, 21.2, 21.3, 21.4, 21.5, 21.6, 21.7, 21.8, 21.9_

## Notes

- No task is optional. Every property test and example test is required.
- Each test task is done when its own file passes with `npx vitest run <file>`. The full type-checked suite runs at the second checkpoint and in the last task.
- Wave rule: no two tasks in one wave write the same file. The graph below was checked against the Files lines.
- Files written by more than one task sit in different waves, in order: `src/feed.ts` (3.4 then 3.5), `scripts/crosscheck.ts` and `scripts/sample.ts` (3.9 only), `test/lookup.timeout.property.test.ts` (5.10 only), `test/recorder.test.ts` and `test/recorder.property.test.ts` (5.27 and 5.28 only), `test/spec.test.ts` (1.3 in wave 2, then 1.4 in wave 3).
- Task 2.1 is the first task after the validator change (1.1). No test that imports the registry runs before its hash check passes. Tests 1.2 and 1.3 do not import the registry.
- Task 3.4 is the ArcGIS gate: nothing Socrata exists until 3.5, and the existing ArcGIS tests, run at the checkpoints, must pass with no ArcGIS test edited except imports. Property 15 in 5.4 compares the moved code with the 0.4.0 builders.
- The recorder change (3.10) and its tests (5.27, 5.28) come before the nys recording (6.1), and the recording comes before the offline replay (7.1).
- Task 6.1 needs the network and the built `dist` from the checkpoint in task 4.
- No task changes `src/lookup.ts`, `src/census.ts`, `src/classify.ts`, `src/answer.ts`, `src/address.ts`, `src/geocode.ts` or `src/quote.ts`.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["2.1"] },
    { "id": 2, "tasks": ["1.2", "1.3", "2.2", "3.1", "3.2", "3.3", "3.11"] },
    { "id": 3, "tasks": ["3.4", "1.4"] },
    { "id": 4, "tasks": ["3.5", "3.6"] },
    { "id": 5, "tasks": ["3.7", "3.8"] },
    { "id": 6, "tasks": ["3.9"] },
    { "id": 7, "tasks": ["3.10"] },
    { "id": 8, "tasks": ["4"] },
    { "id": 9, "tasks": ["5.1", "5.2", "5.3", "5.4", "5.5", "5.6", "5.7", "5.8", "5.9", "5.10", "5.11", "5.12", "5.13", "5.14", "5.15", "5.16", "5.17", "5.18", "5.19", "5.20", "5.21", "5.22", "5.23", "5.24", "5.25", "5.26", "5.27", "5.28"] },
    { "id": 10, "tasks": ["6.1"] },
    { "id": 11, "tasks": ["7.1"] },
    { "id": 12, "tasks": ["8"] },
    { "id": 13, "tasks": ["9"] }
  ]
}
```
