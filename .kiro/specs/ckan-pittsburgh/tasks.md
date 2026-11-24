# Implementation Plan: ckan-pittsburgh

## Overview

This plan adds a third dialect, CKAN, to `@aavi/sources` (TypeScript, strict, ES modules) and adds Pittsburgh's parcel lead data as the key `pittsburgh`. The package moves to 0.6.0. The order follows the build sequence in design.md:

1. The validator accepts `ckan`, `resource`, `addressTable`, the `split` pattern and `houseNumberField`.
2. `sources/pittsburgh.json` is written exactly as embedded in design.md, and registered. This is the first task after the validator change and comes before any test that imports the registry.
3. The engine changes: `rowAddress`, the where builder's `FilterStyle`, the dialect interface and the feed, the record-date rule, the confirm step, the CKAN dialect, the sample, the recorder, the scripts and the version.
4. A build checkpoint.
5. The tests.
6. One live `record-fixtures` run for `pittsburgh`.
7. The offline replay.
8. A full-suite checkpoint.
9. The live verification and report of Requirement 22.

Rules for every task:

- All paths are under `packages/sources` unless a path starts with `.kiro`, `package-lock.json` or `../../`.
- Every task has a Files line that lists every file it writes. No two tasks in one wave write the same file.
- Every test task runs after the source files it tests. It ends by running its own file with `npx vitest run <file>` from `packages/sources`, and it is done only when that file passes. The type-checked `npm test` runs only at the two checkpoints and in the last task.
- Every new test file opens with a comment of at most three lines that says what the file does not cover (Requirement 19.13).
- Every property test uses `RUNS_HEAVY` from `test/helpers/propertyConfig.ts` and carries the comment `Feature: ckan-pittsburgh, Property <n>: <title>`.
- Existing tests keep their run count or higher. No test is skipped.
- No class map and no rule is changed to match a reference number. A live difference is reported, not tuned away (Requirements 14.8, 15.6, 18.4, 22.6, 22.8).
- `sources/pittsburgh.json` holds exactly the JSON under "Pittsburgh file" in design.md. Nothing is added, renamed or reordered. No other `sources/*.json` file changes.
- Test fixtures come from live recording only. They hold the public building and counts only. No family home address is written to any file.
- No git command is run. The city gate hook, the M3 proof script, routing, the website, the Crew App, the other eight specs and the threat model are not touched.
- No new message, string or spec text uses the word "safe" (Requirement 20.4).

Test groups. The requirements do not letter their test groups, so this plan uses these seven and tags each test task with its group:

- Group a, validator and spec round trip: Properties 1 to 3.
- Group b, SQL text and the split filter: Properties 4 to 8 and 22.
- Group c, replies, counts, caps and failures: Properties 9 to 13 and 20.
- Group d, record date: Property 14.
- Group e, row address, confirm and lookup: Properties 15 and 16.
- Group f, sample: Properties 17 and 18.
- Group g, transport, token, timeouts, scripts, recorder and package: Properties 19, 21 and 23.

## Tasks

- [x] 1. Make the validator accept the CKAN dialect and the new spec fields
  - [x] 1.1 Add the dialect, the tables, the split pattern and `houseNumberField`
    - In `types.ts`: `dialect` is `'arcgis' | 'socrata' | 'ckan'`; `AddressPattern` is `'prefix' | 'spaced' | 'split'`; `SourceSpec` gains `resource?: string`, `addressTable?: { resource: string; key: string; leadKey: string }` and `houseNumberField?: string`.
    - In `spec.ts`: `dialect` must be one of the three, else `SpecError('dialect')`. Add `checkCkanEndpoint`, built from `URL` parts as the design says (no `https://` literal in `src/`), with the path `endpoint` on every failure. The ArcGIS and Socrata endpoint rules are unchanged.
    - `resource` is required for `ckan` and must match the lower-case UUID rule, else `SpecError('resource')`. A non-ckan spec that declares `resource` is `SpecError('resource')`.
    - `addressTable` is accepted only for `ckan`, and only as an object with exactly the keys `resource`, `key` and `leadKey`. `resource` follows the UUID rule, path `addressTable.resource`. `key` and `leadKey` use `checkIdentifier`, paths `addressTable.key` and `addressTable.leadKey`. A non-ckan spec that declares it is `SpecError('addressTable')`.
    - `addressPattern` accepts `prefix`, `spaced` and `split`, in every dialect. `houseNumberField` is required and must be a plain identifier when the pattern is `split`, and is `SpecError('houseNumberField')` when declared with `prefix` or `spaced`. It joins the duplicate field check after `zipField` and before the declared parts. `addressTable.key` and `addressTable.leadKey` are never noted in the duplicate check.
    - `KNOWN_FIELDS` gains `resource`, `addressTable` and `houseNumberField`. A declared field named `_id` stays refused by the identifier rule (it needs a first letter). Update the `RESERVED_NAMES` comment to say "in every dialect".
    - Files: `src/types.ts`, `src/spec.ts`
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.10, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7_

  - [x] 1.2 Write the property tests for the validator and the spec round trip
    - Test group a.
    - Add the `ckan` dialect, `resource`, `addressTable`, the `split` pattern and `houseNumberField` to the spec generator in `test/helpers/generators.ts`, so generated specs stay valid. A ckan generator is also exported for the token and timeout tests. UUIDs and endpoints are built at run time.
    - **Property 1: Only a reviewed CKAN endpoint is accepted**
    - **Property 2: Table and split declarations are accepted only in their allowed forms**
    - **Property 3: Spec round trip**
    - **Validates: Requirements 1.1, 1.2, 1.3, 1.4, 1.6, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 19.8**
    - Files: `test/helpers/generators.ts`, `test/spec.ckan.property.test.ts`
    - Run `npx vitest run test/spec.ckan.property.test.ts`. Done only when it passes.

  - [x] 1.3 Write the example tests for the validator
    - Test group a.
    - One example per rejected endpoint form for `ckan`: upper-case host letter, port, user name, query string, empty `?`, fragment, trailing slash, different path, extra path segment, dot segments, `http` scheme. Each gives path `endpoint`. The same texts are still judged by the 0.5.0 rules for `arcgis` and `socrata`.
    - `resource` examples: missing, upper-case UUID, wrong length, a UUID with a quote. Each gives path `resource`. A non-ckan spec with `resource` or `addressTable` gives that path.
    - `addressTable` examples: an extra key, a missing key, a bad `resource`, a `key` that is not an identifier. Each gives the path of the failing part.
    - `houseNumberField` examples: `split` without it gives path `houseNumberField`; `prefix` or `spaced` with it gives the same path; a repeat of `addressField` names the field and the paths of its first two uses; `addressTable.key` equal to a declared field is not a duplicate.
    - A declared field named `_id` is rejected, so a later loosening of the identifier pattern is caught.
    - Files: `test/spec.test.ts`
    - Run `npx vitest run test/spec.test.ts`. Done only when it passes.
    - _Requirements: 1.2, 1.3, 1.4, 1.5, 2.2, 2.3, 2.5, 2.6, 2.7, 2.10, 3.3, 3.4, 3.6_

- [x] 2. Add the Pittsburgh file and register it
  - [x] 2.1 Write `sources/pittsburgh.json` and add the registry line
    - Write `sources/pittsburgh.json` with exactly the JSON under "Pittsburgh file" in design.md Data Models. Do not add, rename or reorder any entry, and do not touch any other `sources/*.json` file.
    - Add one import line and one `register` entry for `pittsburgh` in `src/specs.ts`, so the registry holds nine keys. Do this only after task 1.1 is done.
    - Files: `sources/pittsburgh.json`, `src/specs.ts`
    - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.7, 14.9_

  - [x] 2.2 Write the registry and class map tests
    - Test group a.
    - `specs.test.ts`: the registry holds exactly nine keys (change "eight" to nine) and `specFor` returns the spec whose `key` equals the lookup key. One test parses `sources/pittsburgh.json` and requires it to be deeply equal to the object embedded in design.md, so a missing, extra or changed entry fails. No hash is used. Both class maps list exactly `LEAD`, `NOT LEAD` and `UNKNOWN`. The spec declares no `wholeLine`, no `cityField`, no `exclude` and no `groupTimeoutMs`.
    - Classifier examples against the Pittsburgh maps: `NOT LEAD` on both sides reads non-lead; `NO LINE`, a blank, `null`, a lower-case `not lead`, any other unlisted text and a non-text value read unknown; `UNKNOWN` on one side and `null` on the other reads overall `unknown`; `LEAD` on one side and `NOT LEAD` on the other reads `lead`. The keys are read as they stand, with no normalization.
    - `index.test.ts`: the package exports `specs` and `specFor` with all nine keys (add `pittsburgh`).
    - Files: `test/specs.test.ts`, `test/index.test.ts`
    - Run `npx vitest run test/specs.test.ts test/index.test.ts`. Done only when both files pass.
    - _Requirements: 14.3, 14.4, 14.5, 14.9, 15.1, 15.2, 15.3, 15.4, 15.5, 15.6, 21.4_

- [x] 3. Make the engine changes
  - [x] 3.1 Add `rowAddress`
    - Add `rowAddress(spec, row)` to `address.ts`. For `split` it returns `<number> <street>`, each part trimmed with `trimEdges`, and `null` when either is not text or is empty after trimming. For `prefix` and `spaced` it returns the address field's text when that is non-empty text, not trimmed, and `null` otherwise, exactly as `confirm.ts` accepted it in 0.5.0.
    - Files: `src/address.ts`
    - _Requirements: 8.1, 8.2, 8.8_

  - [x] 3.2 Add `FilterStyle` and the split branch to the where builder
    - In `where.ts` add `ColumnWriter`, `FilterStyle` (`column` and `accepts`) and `BARE_STYLE` (identity column, `accepts` always true). `buildCandidateWhere`, `buildSampleWhere` and `buildExclusionClause` take an optional `style`, defaulting to `BARE_STYLE`, so every existing call is unchanged.
    - Every value goes through one `quote(style, text)` helper, which calls `quoteLiteral` and then `style.accepts`. A refusal by either returns `null`. No other direct `quoteLiteral(` call stays in the file. Every field name is written through `style.column`, including `exclude.field` and `cityField`.
    - Add the `split` branch: `<column(houseNumberField)> = <quoted NUMBER> AND UPPER(<column(addressField)>) LIKE '<STREET>%'`, with `<NUMBER>` and `<STREET>` upper-cased by `asciiUpper`, and `null` when `houseNumberField` is missing. The exclusion, town and ZIP clauses follow in the 0.5.0 order. The `prefix` and `spaced` text is unchanged byte for byte.
    - Files: `src/where.ts`
    - _Requirements: 4.7, 4.8, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6_

  - [x] 3.3 Extend the dialect interface and the feed
    - In `feed.ts`: `RequestKind` gains `'range'`. Add `SampleSpace`, `SampleSpaceOutcome` and `RangeOutcome`. The `Dialect` interface gains `filterStyle(spec)` and the optional `rangeUrl` and `readRange`.
    - Add `filterStyleFor(spec)`. `groupCap` returns 1,000 for `arcgis` and 5,000 for `socrata` and `ckan`. `timeoutFor` keeps its rule, and `range` uses `timeoutMs`, then 10,000. `readJson` is unchanged: the token header is built only for `socrata`, so a CKAN request never carries one.
    - `candidateFields` appends `houseNumberField` after `zipField`, each name once. Without it the list is the 0.5.0 list.
    - Add `querySampleSpace(spec, deps)`: a dialect without `rangeUrl` takes the 0.5.0 `queryCount` path and returns `{ size: count, first: 0 }`. A dialect with `rangeUrl` reads the range once, refuses a bad range, and returns `size = hi - lo + 1` and `first = lo`, with `bad-range` when the size is not a safe integer or is above 2^48 - 1.
    - `queryAddressAt` takes an optional fourth argument `space`. For a dialect with `rangeUrl` it requires `space`, computes `position = space.first + index`, and returns `error` with no request when `index` or `position` is not a whole number or is outside `space.first` to `space.first + space.size - 1`. A dialect without `rangeUrl` takes the 0.5.0 path byte for byte. Both functions pass `filterStyleFor(spec)` to `buildSampleWhere`.
    - In `dialects/arcgis.ts` and `dialects/socrata.ts` add one export each, `filterStyle`, which returns `BARE_STYLE`. Nothing else in those two files changes. The dialect table does not hold `ckan` yet. `feed.ts` keeps exactly one `guardedJson(` call.
    - Files: `src/feed.ts`, `src/dialects/arcgis.ts`, `src/dialects/socrata.ts`
    - _Requirements: 4.6, 9.4, 9.10, 10.9, 11.1, 11.2, 11.3, 11.4, 11.10, 12.1, 12.3, 21.7_

  - [x] 3.4 Add the CKAN record-date rule
    - In `asof.ts` add `lastModifiedAsOf(value)`: the value must be text matching `^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?$`, and its first ten characters go through the existing day check with the basis `record date`. A pass returns `{ date: <ten characters>, basis: 'dataset last updated' }`. Anything else is `date unavailable`. The regex has no time zone part and no `m` flag.
    - `layerEditAsOf` gains one branch before the Socrata one: for `ckan` it returns `lastModifiedAsOf(outcome.value)`. The ArcGIS and Socrata branches and their bases are unchanged. The `Date` is made in `asof.ts` only, and `deps.now` is never read.
    - Files: `src/asof.ts`
    - _Requirements: 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.10, 10.11, 20.5_

  - [x] 3.5 Use the row address and the filter style in confirm and lookup
    - In `confirm.ts`, `confirmCandidates` builds each row's address with `rowAddress(spec, row)` and marks the row unconfirmed, with no Geocoder call, when it returns `null`. The town check, the ZIP check, their order and `rowQuery` are unchanged.
    - In `lookup.ts` pass `filterStyleFor(spec)` to `buildCandidateWhere`. A `null` filter still gives `no-exact-match` with no request. The record-date read still runs only after an answer exists and inside its own `catch`.
    - Files: `src/confirm.ts`, `src/lookup.ts`
    - _Requirements: 5.8, 7.4, 7.7, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 10.6, 10.7_

  - [x] 3.6 Add the CKAN dialect
    - Create `src/dialects/ckan.ts` with the same ten functions as the other two dialect files, plus `filterStyle`, `rangeUrl` and `readRange`. The file never imports `net.ts` or another dialect file, never calls `guardedJson`, holds no `https://` literal, and builds every URL from `URL` parts and `URLSearchParams`.
    - Identifier rules: `leadColumn` writes `l."<f>"`, `addressColumn` writes `a."<f>"`, and `column(spec, f)` writes the address alias for the address, house number, ZIP and town fields when `addressTable` is declared, and the lead alias for everything else. `from(spec, joined)` writes `FROM "<addressTable.resource>" a JOIN "<resource>" l ON l."<leadKey>" = a."<key>"` when joined and `addressTable` is declared, and `FROM "<resource>" l` otherwise.
    - Requests, each sent as the single `sql` parameter: candidates (`SELECT <fields> <joined from> WHERE <where> LIMIT 6`), grouped (lead table only, `count(*) AS n`, `GROUP BY` and `ORDER BY` the class columns, `LIMIT <cap + 1>`), count (`SELECT count(*) AS n FROM "<resource>" l`, with the join and ` WHERE <filter>` only when a filter other than `MATCH_ALL` is given), range (`min(l."_id") AS lo, max(l."_id") AS hi`), sample row (`WHERE l."_id" = <Sample_Id> [AND <filter>] LIMIT 1`) and record date (`<host>/api/3/action/resource_show?id=<resource>`).
    - Readers: `recordsOf` (envelope check, `bad-shape` otherwise), `completeRow` (declared keys only, an omitted key is `null`), `readWholeNumber` (a safe, non-negative, non-`-0` JSON number, else `null`), `readCandidates` (`incomplete` at 6 rows or more), `readGroups` (`n` from `readWholeNumber`, `serverCut` false), `readCount` (one record with an own `n` key, else a named failure or `bad-count`), `readRange` (one record, whole numbers, `lo` not above `hi`, else `bad-range`), `readAddressAt` (`rowAddress`, a missing record or unusable address is `unresolved`, ZIP only when text) and `readRecordDate`.
    - `filterStyle(spec)` returns `column` from `column(spec, f)` and `accepts` as `!quoted.includes('--')`. No SQL template holds `;`, `/*` or `--`, apart from that one refusal test.
    - In `feed.ts` add the `ckan` entry to the dialect table. This is the only edit to `feed.ts` in this task.
    - Files: `src/dialects/ckan.ts`, `src/feed.ts`
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9, 4.10, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 6.1, 6.2, 6.3, 6.7, 6.8, 9.1, 9.2, 9.3, 9.7, 9.8, 10.1, 10.2, 10.3, 11.1, 11.2, 11.5, 12.1, 12.3, 12.4_

  - [x] 3.7 Read the sample space and `_id` rows in the sample
    - In `sample.ts`, `runSample` keeps its `bad-spec` check, now with `buildSampleWhere(spec, filterStyleFor(spec))`, and calls `querySampleSpace` in place of `queryCount`. It maps the outcome to the fixed kinds: `failed` gives its reason, `error` gives `feed-error`, `bad-count` gives `bad-count` and `bad-range` gives `bad-range`, with no lookup in any of them.
    - The draw is `selectIndices(space.size, count, deps.randomInt)`, so each Sample_Id is distinct and inside the range. Each row read is `queryAddressAt(spec, index, deps, space)`. `sampleInput` types `<Row_Address>, <state> <row ZIP>` from the row's own ZIP and returns `null` for a missing or blank ZIP. An `unresolved` read and a `null` input are counted in `unresolved`, with no lookup call. The count range 1 to 100 and the usage errors are kept. The typed text stays in a local variable.
    - Files: `src/sample.ts`
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.6, 11.7, 11.8, 11.9, 11.10_

  - [x] 3.8 Add the Pittsburgh building to the recorder
    - Add `pittsburgh` to the `BUILDINGS` table, with the stored-apart pieces: house number 414, typed street text, upper-case street word GRANT and the tail `Pittsburgh, PA 15219`. No full address literal sits in the file.
    - Build each row address with `rowAddress(spec, row)` in the building check and in the step that sends each kept row to the Geocoder, so the check sees "414 GRANT" at the start. For a ckan spec write `layer.json` from the `resource_show` reply reduced to the three keys `id`, `name` and `last_modified` of its `result`, flat. The abort rule, the one-key output folder and the no-top-level-manifest rule are unchanged. Output lines are file names and failure kinds only.
    - Files: `scripts/record-fixtures.ts`
    - _Requirements: 16.4, 16.5, 16.6, 16.7, 16.9, 18.6, 20.7_

  - [x] 3.9 Set the version to 0.6.0 and add the IPv4 option to the scripts
    - In `packages/sources/package.json` change the version to 0.6.0 and set every script that runs a file under `dist/scripts/` to start with `node --dns-result-order=ipv4first`. Add the script `record-fixtures` with the same option, running `dist/scripts/record-fixtures.js`. The `files` entry that excludes the recorder from the package stays. Add no runtime dependency, and refresh the workspace entry in the root `package-lock.json`.
    - `src/version.ts` reads `package.json`, so it needs no edit. The root scripts delegate to the package scripts and inherit the option.
    - Files: `package.json`, `../../package-lock.json`
    - _Requirements: 13.1, 13.2, 13.3, 13.5, 21.1, 21.2, 21.5_

  - [x] 3.10 Add the CKAN test helpers
    - Add `test/helpers/ckanServer.ts`: a scripted CKAN server for the fake `fetch`. It answers the candidate, grouped, count, range, sample-row and `resource_show` requests from rows and tables a test supplies, understands the join and the `a."..."` and `l."..."` columns, can return HTTP 409, 404 and 500, a bad body, and rows that the filter should have removed.
    - Add `test/helpers/sqlReader.ts`: a small reader that splits one decoded SQL text into its tables, aliases, columns, numbers and quoted literals, so tests can check identifiers, the join and the numbers. It also exposes the text with the quoted literals removed.
    - Each file opens with a comment of at most three lines that says what it does not cover.
    - Files: `test/helpers/ckanServer.ts`, `test/helpers/sqlReader.ts`
    - _Requirements: 19.1, 19.2, 19.4, 19.13_

- [x] 4. Checkpoint - Build compiles
  - Run `npm run build` from the repo root. It must compile with no error. Fix any type error in the files above. Ask the user if questions arise.
  - Files: none
  - _Requirements: 22.1_

- [x] 5. Write the tests
  - [x] 5.1 Write the property tests for the where builder
    - Test group b.
    - **Property 4: Every ckan column is written with its table alias, quoted**
    - **Property 5: The split filter has one fixed shape, and the older patterns keep theirs**
    - **Property 6: Visitor text reaches the SQL only as a quoted value**
    - House numbers, streets, ZIPs and towns include an apostrophe, a double quote, a semicolon, `--`, `/*`, `*/`, `%`, `_`, `' OR 1=1` and Unicode quotes. A copy of the 0.5.0 builder is the reference for `prefix` and `spaced`. A refused text gives `null`, and `lookup` sends no request.
    - **Validates: Requirements 2.8, 2.9, 4.1, 4.2, 4.7, 4.8, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 19.2, 19.3**
    - Files: `test/where.split.property.test.ts`
    - Run `npx vitest run test/where.split.property.test.ts`. Done only when it passes.

  - [x] 5.2 Write the example tests for the where builder
    - Test group b.
    - The measured filter for the City-County Building: `a."PROPERTYHOUSENUM" = '414' AND UPPER(a."PROPERTYADDRESS") LIKE 'GRANT%' AND a."PROPERTYZIP" = '15219'`. A street such as "A--B" is refused by the CKAN style and accepted by the bare style. A split spec with no `houseNumberField` gives `null`. `buildSampleWhere` and `buildExclusionClause` give `MATCH_ALL` for Pittsburgh. The 0.5.0 filter text for Detroit, Denver, NYS and the other existing specs is unchanged.
    - Files: `test/where.test.ts`
    - Run `npx vitest run test/where.test.ts`. Done only when it passes.
    - _Requirements: 4.8, 7.1, 7.2, 7.3, 7.4, 7.6, 19.3_

  - [x] 5.3 Write the property tests for the CKAN SQL text
    - Test group b.
    - **Property 7: Every CKAN request is one bounded SELECT over declared columns**
    - **Property 8: The candidate field list**
    - Use `sqlReader`. For each request kind and for ckan specs with and without `addressTable`, check the single `sql` parameter, one `SELECT`, double-quoted UUID tables or the aliases `l` and `a`, every column declared (or `_id`, `n`, `lo`, `hi`) with its alias, the inner join only for candidate and sample-row requests, the numbers allowed, and a `LIMIT` on every row-returning request that is at most 32,001.
    - **Validates: Requirements 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.9, 4.10, 5.1, 5.2, 5.3, 9.1, 9.2, 9.3, 10.1, 11.1, 11.5, 12.3, 12.4, 19.1**
    - Files: `test/dialect.ckan.property.test.ts`
    - Run `npx vitest run test/dialect.ckan.property.test.ts`. Done only when it passes.

  - [x] 5.4 Write the property tests for the CKAN replies
    - Test group c.
    - **Property 9: The reply envelope decides complete rows or a named failure**
    - **Property 10: One row reader, declared keys only**
    - **Property 11: A cut-short candidate list is never an answer**
    - **Property 12: A count is accepted only as an exact whole number**
    - **Property 13: The group cap decides complete or truncated**
    - Bodies are generated JSON of every shape, including `success` of `false`, `"true"` and `1`, a missing `result`, a `records` value that is not an array, and elements that are `null`, text, numbers or arrays. Property 13 covers all three dialects with group lengths from 0 to cap plus 2, and checks the `too-many-groups` result in the census, the side-only census and the Crosscheck.
    - **Validates: Requirements 5.4, 5.5, 5.6, 5.7, 6.1, 6.2, 6.3, 9.4, 9.5, 9.6, 9.7, 9.8, 10.2, 20.2**
    - Files: `test/dialect.ckan.reply.property.test.ts`
    - Run `npx vitest run test/dialect.ckan.reply.property.test.ts`. Done only when it passes.

  - [x] 5.5 Write the example tests for the CKAN dialect
    - Test groups b and c.
    - Golden text: the exact candidate, grouped, count (with and without a filter), range and sample-row SQL for the Pittsburgh spec, and the candidate text for a ckan spec with no `addressTable`.
    - Reply examples: `success` false, a missing `result`, `records` that is not an array and an element that is not an object each give a named failure with no class. A group row with no `public_status` carries `null` and counts as unknown. A count reply with no `n`, two rows, or `n` as text gives a named failure or `bad-count`. A range reply with two rows, `lo` above `hi` or a fractional `hi` gives `bad-range`.
    - Files: `test/dialect.ckan.test.ts`
    - Run `npx vitest run test/dialect.ckan.test.ts`. Done only when it passes.
    - _Requirements: 4.1, 4.3, 4.4, 4.5, 5.1, 5.2, 6.1, 6.2, 6.3, 6.8, 9.1, 9.7, 9.8, 10.1, 10.2, 11.1, 11.2, 19.1, 19.4_

  - [x] 5.6 Write the property test that the earlier dialects are unchanged
    - Test group b.
    - **Property 22: The earlier dialects behave as in 0.5.0**
    - Hold a copy of the 0.5.0 request builders, readers and candidate field lists in the test as the reference. Every URL and outcome for any ArcGIS or Socrata spec, home key, index and body equals the reference. The ArcGIS and Socrata endpoint rules accept and reject the same texts.
    - **Validates: Requirements 1.5, 7.6, 10.11, 11.10, 21.7**
    - Files: `test/dialect.unchanged.property.test.ts`
    - Run `npx vitest run test/dialect.unchanged.property.test.ts`. Done only when it passes.

  - [x] 5.7 Write the property test for the record date
    - Test group d.
    - **Property 14: The record date is the first ten characters of `last_modified`**
    - Real calendar days from 2000-01-01 to 2100-01-01, any hour, minute and second, with and without a fraction. A sentinel `deps.now` proves the clock is never read, and several `TZ` values prove the local zone does not matter. A zone suffix, a missing time part, a bad or out-of-range day, a trailing newline, a non-text value and a missing value give `date unavailable`.
    - **Validates: Requirements 10.4, 10.5, 10.8, 10.10, 19.5, 20.5**
    - Files: `test/asof.ckan.property.test.ts`
    - Run `npx vitest run test/asof.ckan.property.test.ts`. Done only when it passes.

  - [x] 5.8 Write the example tests for the record date
    - Test group d.
    - The live form `2025-09-23T...` gives `{ date: "2025-09-23", basis: "dataset last updated" }`. A `Z` and a `+00:00` suffix give `date unavailable`, as do "2026-02-30T00:00:00", "1999-12-31T00:00:00" and "2100-01-02T00:00:00". Both bounds are accepted. A failed or timed-out `resource_show` read keeps the answer with `date unavailable`. The request goes to `/api/3/action/resource_show?id=<resource>` on the spec's own host. The ArcGIS and Socrata bases are unchanged.
    - Files: `test/asof.test.ts`
    - Run `npx vitest run test/asof.test.ts`. Done only when it passes.
    - _Requirements: 10.3, 10.4, 10.5, 10.6, 10.11, 19.5_

  - [x] 5.9 Write the property test for the row address
    - Test group e.
    - **Property 15: The row address joins the trimmed number and street**
    - Padding either part with space, tab, CR and LF never changes the result. An empty or non-text part gives `null`. `prefix` and `spaced` return the address field's text as in 0.5.0.
    - **Validates: Requirements 8.1, 8.2, 8.8**
    - Files: `test/address.rowaddress.property.test.ts`
    - Run `npx vitest run test/address.rowaddress.property.test.ts`. Done only when it passes.

  - [x] 5.10 Write the property tests for the CKAN lookup
    - Test groups c and e.
    - **Property 16: A CKAN row is kept only for the visitor's ZIP, one Geocoder match, and its own address**
    - **Property 20: Every failure is a named non-answer with no class**
    - Use `ckanServer` and a ckan spec built in the test. Rows with mixed ZIPs and house numbers come back, including rows the filter should have removed. Faults: HTTP 409, 404, 500, invalid JSON, an oversize body, a timeout, `success` not true, a missing `records`, an element that is not an object. A record-date fault keeps the answer. No error value holds a body, a SQL text, a header or an address.
    - **Validates: Requirements 5.8, 6.4, 6.5, 6.7, 6.8, 7.7, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 10.6, 20.1, 20.3, 20.6**
    - Files: `test/lookup.ckan.property.test.ts`
    - Run `npx vitest run test/lookup.ckan.property.test.ts`. Done only when it passes.

  - [x] 5.11 Write the example tests for the lookup
    - Test group e.
    - The same house number and street in two ZIPs, both rows returned: the answer comes from the visitor's ZIP only. Two parcels at one home give the most severe class and `recordCount` 2. A row with a blank or non-text ZIP, house number or street is unconfirmed, with no Geocoder call. Six rows give `could-not-confirm-unique-match`. A refused house number or street sends no request and gives `no-exact-match`. The Geocoder text for a kept row is `<Row_Address>, PA <ZIP>`. A Geocoder match with no ZIP gives `source-unavailable` with no candidate request.
    - Files: `test/lookup.test.ts`
    - Run `npx vitest run test/lookup.test.ts`. Done only when it passes.
    - _Requirements: 5.5, 5.8, 7.4, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 19.10, 20.2_

  - [x] 5.12 Write the property tests for the CKAN sample
    - Test group f.
    - **Property 17: Sample ids are distinct whole numbers inside the measured range**
    - **Property 18: A sampled row that cannot be typed is unresolved and never looked up**
    - Any `lo` and `hi`, any count from 1 to 100 and any `deps.randomInt`. A bad range reply stops the sample with a named failure and no lookup. An index outside the range sends no request. A missing row, or a house number, street or ZIP that is not text or is blank, is counted unresolved with no lookup.
    - **Validates: Requirements 11.2, 11.3, 11.4, 11.6, 11.7, 19.7**
    - Files: `test/sample.ckan.property.test.ts`
    - Run `npx vitest run test/sample.ckan.property.test.ts`. Done only when it passes.

  - [x] 5.13 Write the example tests for the sample
    - Test group f.
    - A `pittsburgh` sample reads the range once, reads rows by `_id`, types `<Row_Address>, PA <ZIP>` into the lookup and counts a row with no record, a blank house number, a blank street and a blank ZIP as unresolved with no lookup. The sample-row SQL is the golden text. `formatSummary` prints `unresolved` only above 0. Detroit's, NYS's and the ArcGIS cities' sample requests are unchanged. The count range 1 to 100 is kept.
    - Files: `test/sample.test.ts`
    - Run `npx vitest run test/sample.test.ts`. Done only when it passes.
    - _Requirements: 11.1, 11.5, 11.6, 11.7, 11.8, 11.10, 19.7_

  - [x] 5.14 Write the property test for the token and retry rules
    - Test group g.
    - **Property 19: A CKAN request carries no token, is made once, and stays on its own host**
    - Plant generated token texts in `deps.appToken` and run lookup, census, count, range, sample read, record-date read and Crosscheck on a ckan spec. No captured request carries `X-App-Token` or another credential, and every URL has the spec's host. Each failure kind (409, 404, 500, a timeout, a reset, a bad body) sends the failing request exactly once. A redirect to another host is refused with no second request. Add the ckan generator to the existing cases.
    - **Validates: Requirements 6.6, 12.1, 12.3, 12.5, 13.3, 19.9**
    - Files: `test/token.property.test.ts`
    - Run `npx vitest run test/token.property.test.ts`. Done only when it passes.

  - [x] 5.15 Write the property test for per-request timeouts
    - Test group g.
    - **Property 21: Each CKAN request uses its own timeout**
    - Fake timers and a transport that never settles. A grouped request uses `groupTimeoutMs`, else `timeoutMs`, else 10,000. Every other request, `range` included, uses `timeoutMs`, else 10,000, and never `groupTimeoutMs`. Each Geocoder call sets 10,000. Add the ckan generator to the existing cases. The existing run counts are kept. No test waits for a real timeout.
    - **Validates: Requirements 9.10, 10.9, 19.11**
    - Files: `test/feed.timeout.property.test.ts`
    - Run `npx vitest run test/feed.timeout.property.test.ts`. Done only when it passes.

  - [x] 5.16 Write the example tests for the feed
    - Test groups b, c and g.
    - `groupCap` is 1,000 for `arcgis` and 5,000 for `socrata` and `ckan`. `timeoutFor` examples for the ckan kinds, with and without `timeoutMs`. Pittsburgh's grouped request gets 30,000. `candidateFields` for Pittsburgh ends with `houseNumberField`, and Detroit's `outFields` equals the 0.5.0 string. `queryAddressAt` with an index outside the range, a fractional index or no `space` returns `error` with no request. `querySampleSpace` gives `size` and `first` from `lo` and `hi`, and `bad-range` for a size above 2^48 - 1. A ckan request carries no `X-App-Token` even when `deps.appToken` is set. `feed.ts` has exactly one `guardedJson(` call.
    - Files: `test/feed.test.ts`
    - Run `npx vitest run test/feed.test.ts`. Done only when it passes.
    - _Requirements: 4.6, 9.4, 9.10, 10.9, 11.2, 11.3, 11.4, 12.1_

  - [x] 5.17 Write the ckan fault cases for the lookup timeout test
    - Test group c.
    - Add ckan faults to `test/lookup.timeout.property.test.ts`: a never-settling transport on the candidate query, a grouped query, a count, a range read, a sample read and the record-date read; HTTP 409 and 404; and a bad reply shape. Candidate, grouped, count, range and sample faults end in a non-answer or a named error with no class. A failed record-date read keeps the answer with `date unavailable`. Fake timers only. The existing run counts are kept.
    - Files: `test/lookup.timeout.property.test.ts`
    - Run `npx vitest run test/lookup.timeout.property.test.ts`. Done only when it passes.
    - _Requirements: 6.4, 6.5, 10.6, 19.4, 19.11, 20.1_

  - [x] 5.18 Update the census example test
    - Test group c.
    - The stamp equals the on-disk version, now 0.6.0. A ckan census with 5,000 groups passes and 5,001 throws `too-many-groups` with no counts. A group `n` that is not a valid count throws `bad-count`. A grouped timeout throws a named error with no counts. A Pittsburgh-shaped census has the basis `combined sides`.
    - Files: `test/census.test.ts`
    - Run `npx vitest run test/census.test.ts`. Done only when it passes.
    - _Requirements: 9.5, 9.6, 9.7, 9.9, 19.6, 21.2_

  - [x] 5.19 Update the side-only census test
    - Test group c.
    - Same examples for the side-only census: 5,000 ckan groups pass and 5,001 throw `too-many-groups`. A missing group key reads as `null` and classifies as `unknown`.
    - Files: `test/census.sides.test.ts`
    - Run `npx vitest run test/census.sides.test.ts`. Done only when it passes.
    - _Requirements: 9.5, 9.6, 9.8, 19.6_

  - [x] 5.20 Update the census property test
    - Test group c.
    - The stamp equals the on-disk version, now 0.6.0. The run count is kept or higher.
    - Files: `test/census.property.test.ts`
    - Run `npx vitest run test/census.property.test.ts`. Done only when it passes.
    - _Requirements: 19.12, 21.2_

  - [x] 5.21 Update the Crosscheck example test
    - Test group c.
    - 5,000 ckan groups give totals and 5,001 print `error: too-many-groups` and no totals. A grouped timeout prints `error: transport-limit` and no totals. A measured value above 0 for rows less severe exits with code 1.
    - Files: `test/crosscheck.test.ts`
    - Run `npx vitest run test/crosscheck.test.ts`. Done only when it passes.
    - _Requirements: 9.5, 9.6, 18.4, 19.6_

  - [x] 5.22 Update the Crosscheck property test
    - Test group c.
    - `summarizeGroups` takes its cap from `groupCap(spec)`: over any group count from 0 to cap plus 2, for each of the three dialects, the result is `too-many-groups` exactly above the cap. The registry now holds `pittsburgh`, so the test still passes with nine specs. The run count is kept or higher.
    - Files: `test/crosscheck.property.test.ts`
    - Run `npx vitest run test/crosscheck.property.test.ts`. Done only when it passes.
    - _Requirements: 9.4, 9.5, 9.6, 19.12_

  - [x] 5.23 Update the scan test
    - Test group g.
    - Dialect files: `arcgis.ts`, `ckan.ts` and `socrata.ts` each export the ten function names and `filterStyle`. The dialect files do not import `net.ts` and do not call `guardedJson`. `ckan.ts` imports no other dialect file, holds no `https://` literal and no `fetch`.
    - `x-app-token` in any case appears only in `src/feed.ts`, and `appToken` is not read in `src/net.ts` or in any dialect file. `groupCap(` and `timeoutFor(` are each defined once, in `feed.ts`. `groupTimeoutMs` is read only in `feed.ts` and `spec.ts`. `feed.ts` has one `guardedJson(` call. `where.ts` holds no direct `quoteLiteral(` call outside the `quote` helper. No SQL template in a dialect file holds `;`, `/*` or `--`, apart from the one refusal test in `ckan.ts`.
    - New: every script in `package.json` that runs a file under `dist/scripts/` contains `--dns-result-order=ipv4first` directly after `node`. A file in `sources/` that is missing from the registry fails the test. No `Date` outside `asof.ts`, and no clock read in it. No new message or spec text uses "safe". Every `numRuns` is `RUNS_HEAVY` or higher.
    - Files: `test/scan.test.ts`
    - Run `npx vitest run test/scan.test.ts`. Done only when it passes.
    - _Requirements: 4.8, 12.1, 12.3, 13.1, 13.2, 13.4, 14.6, 19.12, 20.4_

  - [x] 5.24 Update the privacy scan
    - Test group g.
    - The fixed list gains the words "414" and "grant st" for the `pittsburgh` folder, so the Public_Building's words are allowed only there and in the specs folder. A family address in any other file still fails the scan.
    - Files: `test/privacy.test.ts`
    - Run `npx vitest run test/privacy.test.ts`. Done only when it passes.
    - _Requirements: 16.8, 16.9_

  - [x] 5.25 Update the script tests
    - Test group g.
    - Add `pittsburgh` to the key lists. `lookup`, `census`, `crosscheck` and `sample` accept the key `pittsburgh`. No output holds a typed address, a matched address of a sampled home, an unknown key or an SQL text. The argument shapes and output of the eight earlier sources are unchanged. Every script command in `package.json` carries `--dns-result-order=ipv4first`.
    - Files: `test/scripts.test.ts`
    - Run `npx vitest run test/scripts.test.ts`. Done only when it passes.
    - _Requirements: 13.1, 13.2, 13.4, 13.5, 18.1, 18.2, 18.3, 18.5, 18.6, 18.7_

  - [x] 5.26 Update the package test
    - Test group g.
    - Version 0.6.0, no runtime dependency, and `npm pack -w @aavi/sources` gives a 0.6.0 package.
    - Files: `test/package.test.ts`
    - Run `npx vitest run test/package.test.ts`. Done only when it passes.
    - _Requirements: 21.1, 21.3, 21.5_

  - [x] 5.27 Update the bundle test
    - Test group g.
    - The on-disk version is 0.6.0 and the bundle still builds with the new JSON import.
    - Files: `test/bundle.test.ts`
    - Run `npx vitest run test/bundle.test.ts`. Done only when it passes.
    - _Requirements: 21.1, 21.6_

  - [x] 5.28 Update the recorder property test
    - Test group g.
    - **Property 23: The recorder writes only public-building rows**
    - Extend to `pittsburgh`. Run the exported recorder into a temp folder with a scripted transport. When any row address, built as `<house number> <street>`, does not start with "414" followed by "GRANT" at a word edge in upper case, no file is written, including no manifest.
    - **Validates: Requirements 16.6**
    - Files: `test/recorder.property.test.ts`
    - Run `npx vitest run test/recorder.property.test.ts`. Done only when it passes.

  - [x] 5.29 Update the recorder example test
    - Test group g.
    - A `pittsburgh` run into a temp folder writes `geocode.json`, `feed-candidates.json`, `geocode-candidate-<n>.json` for each kept row, `feed-census.json`, `feed-count.json`, `layer.json` and the key's own `manifest.json`. `layer.json` holds only `id`, `name` and `last_modified`, flat. The Geocoder text for each kept row is `<Row_Address>, PA 15219`. The top-level `manifest.json` and every other key's files are byte for byte unchanged.
    - Files: `test/recorder.test.ts`
    - Run `npx vitest run test/recorder.test.ts`. Done only when it passes.
    - _Requirements: 16.4, 16.5, 16.6, 16.7_

- [x] 6. Record the pittsburgh fixtures live
  - [x] 6.1 Record the pittsburgh fixtures
    - From the repo root run `npm run build` so `dist` is current, then from `packages/sources` run `npm run record-fixtures -- pittsburgh`. The script carries `--dns-result-order=ipv4first`. The census query can take a few seconds, so allow a long command timeout.
    - Check that the folder holds only the City-County Building and counts. If the recorder aborts, report the named failure and write nothing by hand. The expected candidate row count is 2. If the live recording finds a different number, the recorder's own rules decide, and the final report says so.
    - Files: `test/fixtures/pittsburgh/manifest.json`, `test/fixtures/pittsburgh/geocode.json`, `test/fixtures/pittsburgh/feed-candidates.json`, `test/fixtures/pittsburgh/geocode-candidate-1.json`, `test/fixtures/pittsburgh/geocode-candidate-2.json`, `test/fixtures/pittsburgh/feed-census.json`, `test/fixtures/pittsburgh/feed-count.json`, `test/fixtures/pittsburgh/layer.json`
    - _Requirements: 16.2, 16.3, 16.4, 16.5, 16.9_

- [x] 7. Replay pittsburgh offline
  - [x] 7.1 Add pittsburgh to the replay test
    - Replay the recorded `pittsburgh` lookup from `test/fixtures/pittsburgh/` through the scripted fake `fetch`. Check `unknown`, `recordCount` 2 and `asOf` of `{ date: "2025-09-23", basis: "dataset last updated" }`. Serve `layer.json` back inside `{ "success": true, "result": <file> }`. Check that the filter text carries the ZIP and that the church row in another ZIP is never requested.
    - Replay the recorded census and check the basis `combined sides` and the total 582,184. If the recorded total differs, do not edit the fixture or the test: report the recorded value and stop.
    - A missing fixture file fails with the key and the file kind. The replay makes no network call. No file of another key's fixture folder is touched.
    - Files: `test/cities.replay.test.ts`
    - Run `npx vitest run test/cities.replay.test.ts`. Done only when it passes.
    - _Requirements: 16.1, 16.2, 16.3, 16.10, 17.1, 17.2, 17.3, 17.4_

- [x] 8. Checkpoint - All tests pass
  - Run `npm test` from the repo root. It type-checks and runs the whole suite with 0 failed and 0 skipped. Confirm the run counts of existing property tests are kept or higher. Ask the user if questions arise.
  - Files: none
  - _Requirements: 19.12, 22.1_

- [x] 9. Run the live verification and write the report
  - Run these from the repo root and do not run any git command: `npm run build`, then `npm test` (0 failed, 0 skipped).
  - Run the four `pittsburgh` commands: `npm run lookup -- pittsburgh "414 Grant St, Pittsburgh, PA 15219"`, `npm run census -- pittsburgh`, `npm run crosscheck -- pittsburgh` and `npm run sample -- pittsburgh 20`.
  - Run the commands of the eight earlier sources from the earlier specs, and each must pass unchanged: Detroit with `npm run lookup -- "2 Woodward Ave, Detroit, MI 48226"`, `npm run census`, `npm run crosscheck` and `npm run sample -- 20`; then, for each of the six ArcGIS keys and `nys`, `npm run lookup -- <key> "<address>"`, `npm run census -- <key>`, `npm run crosscheck -- <key>` and `npm run sample -- <key> 20`. The addresses are: denver "10 W 14th Ave Pkwy, Denver, CO 80204", philadelphia "1400 John F Kennedy Blvd, Philadelphia, PA 19107", dallas "1500 Marilla St, Dallas, TX 75201", stlouis "1200 Market St, St. Louis, MO 63103", dc "2000 14th St NW, Washington, DC 20009", akron "166 S High St, Akron, OH 44308", nys "65 Niagara Sq, Buffalo, NY 14202".
  - Run `npm pack -w @aavi/sources`, report that the package version is 0.6.0, then delete the tarball it wrote.
  - The report gives: each command's exit code and output; the answer for `pittsburgh`; the census basis and total next to the count; the Crosscheck totals; the sample's state counts, unresolved count and median time; the property tests with their run counts; the credits used; and that the eight earlier sources' commands pass unchanged.
  - Treat the Requirement 22.7 numbers as reference numbers only: census and Crosscheck by overall class lead 20,656, galvanized requiring replacement 0, unknown 457,603, non-lead 103,925, total 582,184. Report what is measured and each difference. Do not tune any class map or rule to match.
  - If the live Crosscheck for `pittsburgh` measures rows less severe above 0, treat it as a code bug, report the count and the rows, and change nothing to make it 0. A command that cannot finish is reported by its named failure, never as a zero.
  - Leave the threat model, the website, the Crew App and the city gate unchanged.
  - Files: none
  - _Requirements: 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.7, 21.2, 21.3, 21.7, 22.1, 22.2, 22.3, 22.4, 22.5, 22.6, 22.7, 22.8, 22.9, 22.10_

## Notes

- No task is optional. Every property test and example test is required.
- Each test task is done when its own file passes with `npx vitest run <file>`. The full type-checked suite runs at the second checkpoint and in the last task.
- Wave rule: no two tasks in one wave write the same file. The graph below was checked against the Files lines.
- Files written by more than one task sit in different waves, in order: `src/feed.ts` (3.3 in wave 3, then 3.6 in wave 4), `test/spec.test.ts` (1.3 only), `test/lookup.timeout.property.test.ts` (5.17 only), `test/recorder.test.ts` and `test/recorder.property.test.ts` (5.28 and 5.29 only), `test/helpers/generators.ts` (1.2 only).
- Task 2.1 is the first task after the validator change (1.1). No test that imports the registry runs before it. Tests 1.2 and 1.3 do not import the registry.
- Task 3.3 is the gate for the earlier dialects: nothing CKAN exists in the dialect table until 3.6, and the existing ArcGIS and Socrata tests, run at the checkpoints, must pass with no edit except imports and the key count. Property 22 in 5.6 compares the changed code with the 0.5.0 builders.
- The recorder change (3.8) and its tests (5.28, 5.29) come before the pittsburgh recording (6.1), and the recording comes before the offline replay (7.1).
- Task 6.1 needs the network and the built `dist` from the checkpoint in task 4.
- The two helper files in 3.10 are written once and only read by the test tasks in wave 7.
- Properties 1 to 23 each have one property test task. Property 13 is checked for the census and Crosscheck in 5.4, and the example and property updates in 5.18 to 5.22 keep the existing run counts.
- No task changes `src/net.ts`, `src/quote.ts`, `src/classify.ts`, `src/answer.ts`, `src/census.ts`, `src/geocode.ts`, `src/index.ts`, `scripts/lookup.ts`, `scripts/census.ts`, `scripts/crosscheck.ts` or `scripts/sample.ts`.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["2.1"] },
    { "id": 2, "tasks": ["1.2", "1.3", "2.2", "3.1", "3.2", "3.4", "3.9"] },
    { "id": 3, "tasks": ["3.3"] },
    { "id": 4, "tasks": ["3.5", "3.6", "3.7"] },
    { "id": 5, "tasks": ["3.8", "3.10"] },
    { "id": 6, "tasks": ["4"] },
    { "id": 7, "tasks": ["5.1", "5.2", "5.3", "5.4", "5.5", "5.6", "5.7", "5.8", "5.9", "5.10", "5.11", "5.12", "5.13", "5.14", "5.15", "5.16", "5.17", "5.18", "5.19", "5.20", "5.21", "5.22", "5.23", "5.24", "5.25", "5.26", "5.27", "5.28", "5.29"] },
    { "id": 8, "tasks": ["6.1"] },
    { "id": 9, "tasks": ["7.1"] },
    { "id": 10, "tasks": ["8"] },
    { "id": 11, "tasks": ["9"] }
  ]
}
```
