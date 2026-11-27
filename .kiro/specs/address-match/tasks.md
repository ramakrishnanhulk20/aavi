# Implementation Plan: Address Match

## Overview

This plan adds `matchAddress`, row ids on kept rows, the visitor's pick, the accuracy command, Detroit's six material codes and two Detroit demo buildings to `@aavi/sources`, and moves the package to 0.8.0. All file paths below are relative to the repository root. Test commands run with `packages/sources` as the working directory, so `<file>` in `npx vitest run <file>` is the path under `packages/sources`. Every test task is done only when its own file passes. The type-checked `npm test` runs at the checkpoints. No task runs a git command.

The language is TypeScript in strict mode, as in every earlier spec. The design uses TypeScript, so no language question is needed.

Order of the work: the 0.7.0 `lookup` and `confirmCandidates` are copied into frozen test helpers first, because the comparison properties need the old code and no git command may be used to get it back. Then `rowPasses` and the row ids, then `matchAddress`, then the accuracy code that calls both. The Detroit spec change comes after every other test passes, because the city gate hook runs `npm test` and must see a green suite.

Tasks 14 to 21 add the address confirmation rule (Requirements 1.8 and 18 to 22). They change `sameLine`, the `confirm-address` state, the matcher, the accuracy command, the proof command, the threat model text and the tests that typed a building's address and expected an answer. Property numbers in tasks 14 to 21 follow the updated `design.md`. The property labels inside task 10 were written against the earlier numbering and are left as they are.

Tasks 22 to 29 add the draw failure count and the wrong-record explanation (Requirements 23 to 26). Task 2.2 gave `rowPasses` a three-word result. Task 23.1 changes it to the eight Row_Verdict words, and `confirmCandidates` maps them back to keep, unconfirmed and drop with the same results as before. Task 30 is the final verification and stays last.

## Tasks

- [x] 1. Freeze the 0.7.0 code for comparison tests
  - [x] 1.1 Copy the 0.7.0 `lookup` and `confirmCandidates` into frozen test helpers
    - Do this before any task edits `src/lookup.ts` or `src/confirm.ts`. Copy the current `lookup` function body and the current `confirmCandidates` body into two test helper files, changing only import paths, so Properties 1 and 8 can compare new code with 0.7.0. Name the exported functions `frozenLookup` and `frozenConfirmCandidates`.
    - Each file opens with a comment that says it is a byte-for-byte copy of the 0.7.0 logic, kept only for comparison tests, and never imported from `src/`.
    - Files: `packages/sources/test/helpers/frozenLookup.ts`, `packages/sources/test/helpers/frozenConfirm.ts`
    - _Requirements: 1.8, 6.1, 16.2_

- [x] 2. Types, row test and row ids
  - [x] 2.1 Describe the Choices_Result in the `NonAnswer` type
    - Change `NonAnswer` to the union in design.md: `more-than-one-address` carries `choices: readonly string[]` and an optional `choicesCut?: true`, and every other state carries `state` alone. Keep `NonAnswerState` as it is.
    - Files: `packages/sources/src/types.ts`
    - _Requirements: 3.5, 3.6, 3.7, 3.12_

  - [x] 2.2 Move the per-row test of `confirmCandidates` into `rowPasses`
    - Add the exported `rowPasses(spec, row, home, targetMatchedAddress, deps)` returning `'keep' | 'unconfirmed' | 'drop'`, holding the town check, the ZIP check, the Geocoder call on `rowQuery(spec, rowAddress, zip)` and the exactly-one-match-equal-to-target rule. A failed Geocoder call throws, and `confirmCandidates` maps it to its existing `failed` outcome.
    - `confirmCandidates` calls `rowPasses` through the existing `runPool` with the same concurrency and the same stop-on-failure rule. Its results are the same as in 0.7.0. No other file holds a row-against-address comparison.
    - Files: `packages/sources/src/confirm.ts`
    - _Requirements: 6.1, 6.9_

  - [x] 2.3 Request and write the Row_Id on every candidate row
    - In `feed.ts` add `ROW_ID_PROPERTY` (`__rowId`) and `rowIdOf(row)`. In each dialect, the candidate request also asks for the id: `OBJECTID` for ArcGIS (added to `outFields` for the candidate query only), `:id` for Socrata, and `l."_id" AS _id` for CKAN, always the lead table's `_id` as design.md explains.
    - Each `readCandidates` writes the id as text on every row. A row with no id, or an id that is not a non-negative whole number (ArcGIS, CKAN) or not a non-empty text (Socrata), makes the whole reply `bad-shape`. The declared field list, the row limit, the timeout and the size cap do not change.
    - `classifyRecord`, `rowAddress` and `buildAnswer` never read the new property, and no Spec may declare a field named `_id` (the validator already refuses it).
    - Files: `packages/sources/src/feed.ts`, `packages/sources/src/dialects/arcgis.ts`, `packages/sources/src/dialects/socrata.ts`, `packages/sources/src/dialects/ckan.ts`
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 2.10_

- [x] 3. The matcher, the row read and the exports
  - [x] 3.1 Add `matchAddress` and make `lookup` call it
    - Export `MatchResult` and `matchAddress(spec, typedAddress, deps)` from `src/lookup.ts` as in design.md. It runs the Spec check, the typed text check, the Geocoder call, the Candidate_Filter, the candidate query, `confirmCandidates` and `unconfirmedIsMoreSevere`, and returns `{ state: 'matched', matchedAddress, kept }` or a Non_Answer. Any throw inside gives `source-unavailable`. It never reads the layer date.
    - Two or more Geocoder matches give the Choices_Result: the `matchedAddress` strings in order, exact duplicates removed, at most 10, `choicesCut: true` only when more than 10 remained, no candidate request. A match with no usable `matchedAddress` gives `source-unavailable`. A Choices_Result holds only `state`, `choices` and, when cut, `choicesCut`.
    - `lookup` calls `matchAddress`, then `buildAnswer`, then adds the layer date for a `layer-edit` Spec as it does today. It holds no Geocoder, Feed or `confirmCandidates` call of its own. The Answer keeps its shape.
    - Files: `packages/sources/src/lookup.ts`
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.9, 2.6, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10, 3.11_

  - [x] 3.2 Add `queryRowAt` for the accuracy draw
    - Add `queryRowAt(spec, index, deps, space?)` and `RowAtOutcome` to `feed.ts`, as in design.md. It reuses the sample's position math and `buildSampleWhere`, and reads every field `classifyRecord` reads, the row's own address, its ZIP when declared, and the Row_Id, in one request per row. `queryAddressAt` and its outcome type do not change. Each dialect gains only the URL piece it needs. Row limit, timeout and size cap stay.
    - Files: `packages/sources/src/feed.ts`, `packages/sources/src/dialects/arcgis.ts`, `packages/sources/src/dialects/socrata.ts`, `packages/sources/src/dialects/ckan.ts`
    - _Requirements: 4.8, 4.9, 2.10_

  - [x] 3.3 Export the new names
    - Export `matchAddress`, `rowIdOf`, `rowPasses` and the type `MatchResult` from `src/index.ts`. No other export changes.
    - Files: `packages/sources/src/index.ts`
    - _Requirements: 1.1, 2.4, 6.1_

- [x] 4. Package wiring and the demo buildings
  - [x] 4.1 Bump the version to 0.8.0 and add the accuracy script
    - Package `package.json`: version `0.8.0`, script `accuracy` set to `node --dns-result-order=ipv4first dist/scripts/accuracy.js`. Root `package.json`: script `accuracy` set to `npm run accuracy -w @aavi/sources --`. `package-lock.json`: the `packages/sources` entry becomes version `0.8.0`.
    - Files: `packages/sources/package.json`, `package.json`, `package-lock.json`
    - _Requirements: 4.2, 17.1_

  - [x] 4.2 Add the Demo_Table
    - In `scripts/buildings.ts` add `DemoEntry` (a `Building` plus `expectedClass`) and `DEMO` with the two Detroit entries of Requirement 14, split into number, typed street, check word and tail. No full street address is held as one text literal. `buildingAddress` joins the parts. `record-fixtures.ts` does not import `DEMO`.
    - Files: `packages/sources/scripts/buildings.ts`
    - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.6_

  - [x] 4.3 Add the demo block to the proof command
    - After the nine source blocks, run one demo block: for each `DEMO` entry run a live `lookup`, print its state, and for an answer print the class, base class, each declared part's raw value and class, the record count and the matched address. Print `demo: pass` when every entry answers with its expected class, otherwise `demo: fail`.
    - The block runs even when a source block failed, never throws, and prints only fixed failure kinds. The last line is `m3: fail` with exit code 1 when any source block or the demo block failed, otherwise `m3: pass`.
    - Files: `packages/sources/scripts/prove.ts`
    - _Requirements: 15.1, 15.2, 15.3, 15.4, 15.5, 15.6, 15.7, 15.8, 15.9, 15.10_

- [x] 5. The accuracy command
  - [x] 5.1 Write the pure parts of the accuracy command
    - Create `scripts/accuracy.ts` with the exported types `Outcome`, `ClassComparison`, `AddressShape`, `CityCounts`, `Io`, and the functions `buildNearMissForms(address)`, `classifyShape(address)`, `choicesDifferOnlyByLocality(choices)`, the verdict function (priority: wrong-record, less-severe, near-miss-matched, more-severe-one-record), the per-city report lines in the exact order of design.md, the total line, and the text of `docs/accuracy.md` and `docs/accuracy.json` from a list of `CityCounts` and a timestamp passed in.
    - Class order comes from `SEVERITY_ORDER`. Output holds only counts, state names, shape names, verdicts, error kinds and times. No address, Row_Id or raw value reaches any line. The file holds no clock read for lookup code: the timestamp is a parameter.
    - Files: `packages/sources/scripts/accuracy.ts`
    - _Requirements: 5.10, 7.2, 7.3, 7.4, 8.2, 8.3, 8.4, 8.5, 8.6, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9, 9.10, 9.11, 10.3, 10.6, 10.7, 10.8, 10.9, 10.10, 11.1, 11.2, 11.4_

  - [x] 5.2 Write the per-city run and the visitor's pick
    - In `scripts/accuracy.ts` add `runAccuracy(spec, count, deps, onProgress?)`. It draws with `querySampleSpace`, `selectIndices` and `queryRowAt`, one row and one lookup at a time, computes the Own_Class with `classifyRecord` on that row alone, types the row with `sampleInput`, and calls `matchAddress`.
    - Add the outcome step: Same_Record or Wrong_Record by the Row_Id, the class comparison through `buildAnswer`, the multi-record count, and the Visitor_Pick. The pick geocodes each Choice alone, reads its town and ZIP with `splitMatched`, and keeps a Choice only when `rowPasses` returns `keep`. Exactly one kept Choice is typed back once. A spec with neither a ZIP field nor a locality city gives `visitor-could-not-pick` with no extra call. No Choice is taken by position.
    - Add the near-miss check for the first 10 Same_Record rows, one form at a time, outside the median, and the refusal breakdown. Time is measured from the first matcher call to the last for the row. Progress lines go to standard error every 10 drawn rows. A draw failure throws a named error that the caller reports as `error: <reason>`.
    - Files: `packages/sources/scripts/accuracy.ts`
    - _Requirements: 4.8, 4.9, 4.10, 4.11, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 5.11, 5.12, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 7.1, 7.5, 7.6, 7.7, 7.8, 7.9, 8.1, 9.13, 9.14, 9.15, 11.3, 11.5_

  - [x] 5.3 Write `main` and the file writing
    - In `scripts/accuracy.ts` add `main(argv, io, deps?)` with the two accepted forms, `parseCount` from `src/sample.ts`, `resolveSource` and `depsFromEnv`. Any other argument shape, including `--write` without `--all`, prints one usage line and exits 2 with no network call. An unknown key prints `error: unknown-source` and exits 1 with no network call.
    - `--all` runs the nine sources in registry order, continues after a city that did not finish, prints the total line, and exits 0 only when every city passes. With `--write`, and only when every city finished, write `docs/accuracy.md` and `docs/accuracy.json` through a temporary file and a rename. If any city did not finish, write neither and leave earlier files alone. A failed write prints `error: write-failed` and exits 1. The timestamp comes from this script. The script runs `main` when started as a program, as `scripts/sample.ts` does.
    - Files: `packages/sources/scripts/accuracy.ts`
    - _Requirements: 4.1, 4.3, 4.4, 4.5, 4.6, 4.7, 9.12, 10.1, 10.2, 10.4, 10.5, 10.10, 10.11, 10.12, 11.6_

- [x] 6. Checkpoint: the build compiles
  - Run `npm run build` from the repository root. It must compile with no error. Ask the user if questions arise.

- [x] 7. Fixtures and test helpers
  - [x] 7.1 Add row ids to the nine saved candidate fixtures
    - Do not re-record. Use one one-off script kept outside the repository, for example in a scratch folder under the user's temp directory. It is not part of the package and no npm script runs it. `scripts/record-fixtures.ts` is not changed and keeps refusing `detroit` by name.
    - Before any write, copy the nine old files to a scratch folder outside the repository.
    - For each saved candidate reply, read the Row_Id live and read-only from that city's layer, using the dialect's own id column. Ask for the id column plus every field the saved rows hold, filtered to the same rows: the same where clause the saved request used, or the address field equal to each saved row's address. Every call has a timeout, a size cap and a row limit, and certificates are checked.
    - Match each saved row to exactly one live row whose every saved field is equal. Write that live row's id into the saved row, in the place and form the dialect's real reply carries it: ArcGIS in `attributes.OBJECTID`, Socrata as `:id`, CKAN as the lead table's `_id` under the name the joined query returns.
    - Change nothing else in any fixture file. Every `manifest.json` stays as it is. Do not edit any fixture by hand.
    - If any saved row matches zero live rows or more than one, stop and tell the owner which city and the counts. Do not re-record and do not write that city's file.
    - Proof: after the write, run a check that loads each old and new file, deletes the added id from the new one, and finds the two deep-equal. Show its output in the chat.
    - Files: `packages/sources/test/fixtures/denver/feed-candidates.json`, `packages/sources/test/fixtures/philadelphia/feed-candidates.json`, `packages/sources/test/fixtures/dallas/feed-candidates.json`, `packages/sources/test/fixtures/stlouis/feed-candidates.json`, `packages/sources/test/fixtures/dc/feed-candidates.json`, `packages/sources/test/fixtures/akron/feed-candidates.json`, `packages/sources/test/fixtures/nys/feed-candidates.json`, `packages/sources/test/fixtures/pittsburgh/feed-candidates.json`, `packages/sources/test/fixtures/feed-candidates-2-woodward.json`
    - _Requirements: 16.15, 2.1_

  - [x] 7.2 Add the shared test helpers for candidate replies
    - Add `test/helpers/candidateReplies.ts` with builders that make a scripted candidate reply for each dialect with a well-formed id column, and builders for a missing id, a negative id, a fractional id and an empty text id. Extend `test/helpers/generators.ts` with a Row_Id generator, a Choice list generator (0 to 25 matches with duplicates), an address text generator (with and without directional, fraction, letter suffix, unit word, range, zero number) and a `CityCounts` generator. Keep every existing generator unchanged.
    - Files: `packages/sources/test/helpers/candidateReplies.ts`, `packages/sources/test/helpers/generators.ts`
    - _Requirements: 16.1, 16.3_

- [x] 8. Update existing tests for the new code
  - [x] 8.1 Expect version 0.8.0 in the tests that carry it
    - Change the `0.7.0` expectations to `0.8.0`, including the packed tarball name check. Keep every run count the same or higher and skip nothing. Finish by running `npx vitest run test/package.test.ts test/census.test.ts test/census.property.test.ts test/bundle.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/package.test.ts`, `packages/sources/test/census.test.ts`, `packages/sources/test/census.property.test.ts`, `packages/sources/test/bundle.test.ts`
    - _Requirements: 17.1, 16.14_

  - [x] 8.2 Update the lookup example tests
    - Give scripted candidate replies their id column, and change the exact-shape expectation for two Geocoder matches to the Choices_Result, which is the only added shape. Start with the not-covered comment. Finish by running `npx vitest run test/lookup.test.ts test/lookup.failures.property.test.ts test/asof.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/lookup.test.ts`, `packages/sources/test/lookup.failures.property.test.ts`, `packages/sources/test/asof.test.ts`
    - _Requirements: 16.13, 16.14, 2.5, 3.6_

  - [x] 8.3 Update the lookup property tests
    - Give scripted candidate replies their id column and keep each run count the same or higher. Finish by running `npx vitest run test/lookup.answer.property.test.ts test/lookup.ckan.property.test.ts test/lookup.localmatch.property.test.ts test/lookup.missing.property.test.ts test/lookup.timeout.property.test.ts test/lookup.town.property.test.ts test/lookup.unconfirmed.property.test.ts test/lookup.zip.property.test.ts test/token.property.test.ts test/where.split.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/lookup.answer.property.test.ts`, `packages/sources/test/lookup.ckan.property.test.ts`, `packages/sources/test/lookup.localmatch.property.test.ts`, `packages/sources/test/lookup.missing.property.test.ts`, `packages/sources/test/lookup.timeout.property.test.ts`, `packages/sources/test/lookup.town.property.test.ts`, `packages/sources/test/lookup.unconfirmed.property.test.ts`, `packages/sources/test/lookup.zip.property.test.ts`, `packages/sources/test/token.property.test.ts`, `packages/sources/test/where.split.property.test.ts`
    - _Requirements: 16.3, 16.14_

  - [x] 8.4 Update the dialect tests
    - Expect the id column in each candidate request and the id on each returned row. Replies with a missing or malformed id give a failed outcome. Keep every run count the same or higher. Finish by running `npx vitest run test/dialect.arcgis.property.test.ts test/dialect.ckan.property.test.ts test/dialect.ckan.reply.property.test.ts test/dialect.ckan.test.ts test/dialect.socrata.property.test.ts test/dialect.unchanged.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/dialect.arcgis.property.test.ts`, `packages/sources/test/dialect.ckan.property.test.ts`, `packages/sources/test/dialect.ckan.reply.property.test.ts`, `packages/sources/test/dialect.ckan.test.ts`, `packages/sources/test/dialect.socrata.property.test.ts`, `packages/sources/test/dialect.unchanged.property.test.ts`
    - _Requirements: 2.1, 2.2, 2.5, 16.3, 16.14_

  - [x] 8.5 Update the feed tests
    - Expect the id in candidate requests and replies, and keep the grouped, count, address and range requests unchanged. Finish by running `npx vitest run test/feed.test.ts test/feed.property.test.ts test/feed.timeout.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/feed.test.ts`, `packages/sources/test/feed.property.test.ts`, `packages/sources/test/feed.timeout.property.test.ts`
    - _Requirements: 2.1, 2.10, 16.14_

  - [x] 8.6 Update the sample tests
    - Give scripted lookups their id column and name the Choices_Result where a test lists the shape of a non-answer. The sample's state list is unchanged. Finish by running `npx vitest run test/sample.test.ts test/sample.property.test.ts test/sample.zip.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/sample.test.ts`, `packages/sources/test/sample.property.test.ts`, `packages/sources/test/sample.zip.property.test.ts`
    - _Requirements: 3.12, 16.13, 16.14_

  - [x] 8.7 Update the recorder, replay and script tests
    - The recorded replies now carry ids, so the replay tests answer from the fixtures that now carry ids from task 7.1. The recorder tests expect the id column in the candidate request. Finish by running `npx vitest run test/recorder.test.ts test/recorder.property.test.ts test/cities.replay.test.ts test/scripts.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/recorder.test.ts`, `packages/sources/test/recorder.property.test.ts`, `packages/sources/test/cities.replay.test.ts`, `packages/sources/test/scripts.test.ts`
    - _Requirements: 16.14, 16.15_

  - [x] 8.8 Update the proof tests for the demo block
    - The proof now ends with a demo block, so scripted runs answer the two demo lookups too. Update the expected output and the `m3` expectations. Finish by running `npx vitest run test/prove.test.ts test/prove.verdict.property.test.ts test/prove.nobuilding.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/prove.test.ts`, `packages/sources/test/prove.verdict.property.test.ts`, `packages/sources/test/prove.nobuilding.property.test.ts`
    - _Requirements: 15.1, 15.8, 16.14_

  - [x] 8.9 Update the scan, privacy, export and buildings tests
    - `scan.test.ts`: assert that `scripts/accuracy.ts` calls `classify(` and `classifyRecord(` only for the drawn row, that no file in `src/` that holds lookup, confirm or answer code reads a clock, and that `rowPasses` is the only row-against-address comparison. `privacy.test.ts` and `privacy.buildings.property.test.ts`: allow the two demo addresses where the nine public buildings are allowed, and nowhere else, and expect the Choices_Result where the non-answer shape is listed. `index.test.ts`: expect the new exports. `buildings.test.ts`: still checks the nine buildings. Finish by running `npx vitest run test/scan.test.ts test/privacy.test.ts test/privacy.buildings.property.test.ts test/index.test.ts test/buildings.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/scan.test.ts`, `packages/sources/test/privacy.test.ts`, `packages/sources/test/privacy.buildings.property.test.ts`, `packages/sources/test/index.test.ts`, `packages/sources/test/buildings.test.ts`
    - _Requirements: 14.5, 14.7, 5.10, 6.9, 10.10, 16.13, 16.14_

- [x] 9. New example tests
  - [x] 9.1 Test `matchAddress` and the Choices_Result
    - A known-good scripted reply gives a Matched_Result with kept rows carrying ids. `lookup` delegates to it. A hand-built two-match reply gives the exact Choices_Result and no candidate request. Start with the not-covered comment. Finish by running `npx vitest run test/lookup.matchAddress.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/lookup.matchAddress.test.ts`
    - _Requirements: 1.1, 1.3, 1.5, 3.1, 3.2, 3.6, 16.2, 16.4_

  - [x] 9.2 Test the Row_Id in each dialect
    - For each dialect, show the exact candidate request text with its id column, the id written on a representative row, and that a reply with the id column missing gives `source-unavailable`, never a match without an id. Start with the not-covered comment. Finish by running `npx vitest run test/feed.rowId.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/feed.rowId.test.ts`
    - _Requirements: 2.1, 2.2, 2.4, 2.5, 2.6, 16.3_

  - [x] 9.3 Test `rowPasses`
    - One example for each branch: `drop` by town, `drop` by ZIP, `unconfirmed` by an unusable town, ZIP or address, `unconfirmed` by Geocoder count, `unconfirmed` by a different matched address, and `keep`. `confirmCandidates` gives the same kept rows as the frozen 0.7.0 copy on a fixed example. Start with the not-covered comment. Finish by running `npx vitest run test/confirm.rowPasses.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/confirm.rowPasses.test.ts`
    - _Requirements: 6.1, 6.9_

  - [x] 9.4 Test the command line of the accuracy command
    - Use the scripted fetch only. Cover both accepted forms, each usage error (no arguments, `--write` without `--all`, a count that is not a plain decimal, a count above 100, extra arguments) with exit 2 and zero fetch calls, `error: unknown-source` with exit 1 and zero fetch calls, and a draw failure printing `error: <reason>` for that city while `--all` still runs the rest. Start with the not-covered comment. Finish by running `npx vitest run test/accuracy.cli.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/accuracy.cli.test.ts`
    - _Requirements: 4.1, 4.4, 4.5, 4.6, 4.7, 4.10, 10.2_

  - [x] 9.5 Test the report text and the published files
    - Golden text for one hand-built `CityCounts`: every line in order, with zero values printed, and the verdict line. Golden `docs/accuracy.md` and `docs/accuracy.json` for one hand-built set of nine cities: the same numbers in both, the legend lines, no use of the word "safe", no address, Row_Id or raw value. `--write` writes both files only when every city finished, writes them when a city fails its verdict, leaves earlier files unchanged when a city did not finish, and prints `error: write-failed` when a write fails. Use a temporary folder. Start with the not-covered comment. Finish by running `npx vitest run test/accuracy.report.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/accuracy.report.test.ts`
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.11, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9, 10.11, 10.12, 11.4, 16.10_

  - [x] 9.6 Test the outcomes of one drawn row
    - From fake replies, show each Outcome: Same_Record, Wrong_Record, each of the three class comparisons, each non-answer state, `visitor-could-not-pick` and `unresolved`. Show that the Visitor_Pick takes only a Choice equal to the row's own address and locality, that a spec with no ZIP field and no locality city gives `visitor-could-not-pick` with no extra Geocoder call, and that a second Choices_Result gives `more-than-one-address` with no second pick. Start with the not-covered comment. Finish by running `npx vitest run test/accuracy.outcomes.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/accuracy.outcomes.test.ts`
    - _Requirements: 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 6.2, 6.4, 6.5, 6.6, 6.7, 6.8, 16.5, 16.6_

  - [x] 9.7 Test the near-miss forms and the refusal shapes
    - Show the five forms for addresses with and without a directional, a fraction and a letter suffix, that a form that cannot be built is skipped and not counted as tried, and that a lookup holding the sampled id counts one `near-miss-matched`. Show each Address_Shape on a fixed address and the first-match order on an address with two shapes. Start with the not-covered comment. Finish by running `npx vitest run test/accuracy.forms.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/accuracy.forms.test.ts`
    - _Requirements: 7.2, 7.4, 7.5, 8.2, 8.3, 16.8_

  - [x] 9.8 Test the Demo_Table
    - The two entries hold the exact values of Requirement 14, no full street address is held as one text literal, `record-fixtures.ts` does not import `DEMO`, and no demo address appears in any fixture file. Start with the not-covered comment. Finish by running `npx vitest run test/buildings.demo.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/buildings.demo.test.ts`
    - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.6, 14.7_

  - [x] 9.9 Test the demo block of the proof
    - With the scripted fetch, show the exact demo block lines for one passing run and one failing run, that `m3: fail` follows a failing demo block with exit code 1, that the demo block runs when a source block failed, and that nine source blocks still run before it. Start with the not-covered comment. Finish by running `npx vitest run test/prove.demo.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/prove.demo.test.ts`
    - _Requirements: 15.1, 15.5, 15.6, 15.7, 15.8, 15.9, 16.12_

- [x] 10. Property tests
  - [x] 10.1 Write property test for matcher and lookup agreement
    - **Property 1: matchAddress and lookup agree with 0.7.0 on every state, and the Answer is unchanged**
    - **Validates: Requirements 1.2, 1.3, 1.4, 1.5, 1.6, 1.8**
    - Compare against `frozenLookup` over scripted replies that never hold two or more Geocoder matches. Use `RUNS_HEAVY`. Finish by running `npx vitest run test/matchAddress.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/matchAddress.property.test.ts`

  - [x] 10.2 Write property test for the calls the matcher makes
    - **Property 2: The Matcher never calls the layer date read, and never calls the Geocoder, the Feed or confirmation outside itself**
    - **Validates: Requirements 1.6, 1.9**
    - Count scripted calls by kind. Use `RUNS_HEAVY`. Finish by running `npx vitest run test/matchAddress.calls.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/matchAddress.calls.property.test.ts`

  - [x] 10.3 Write property test for a throw inside a step
    - **Property 3: A thrown error inside any Matcher step becomes source-unavailable**
    - **Validates: Requirements 1.7**
    - Use `RUNS` (100) for this small domain. Finish by running `npx vitest run test/matchAddress.throws.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/matchAddress.throws.property.test.ts`

  - [x] 10.4 Write property test for the Row_Id in each dialect
    - **Property 4: Every dialect requests and writes a usable Row_Id, and a missing one fails closed**
    - **Validates: Requirements 2.1, 2.2, 2.5, 2.6**
    - Use `RUNS_HEAVY`. Finish by running `npx vitest run test/rowId.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/rowId.property.test.ts`

  - [x] 10.5 Write property test for the Row_Id staying out of class and Answer
    - **Property 5: The Row_Id never reaches a class, an Answer, or any response**
    - **Validates: Requirements 2.4, 2.7, 2.9**
    - Use `RUNS_HEAVY`. Finish by running `npx vitest run test/rowId.answer.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/rowId.answer.property.test.ts`

  - [x] 10.6 Write property test for the Choices_Result
    - **Property 6: Two or more Geocoder matches give a deduplicated, capped Choices_Result and no candidate request, and every other Non_Answer stays a bare state**
    - **Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.11**
    - Use `RUNS_HEAVY`. Finish by running `npx vitest run test/choices.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/choices.property.test.ts`

  - [x] 10.7 Write property test for a chosen Choice
    - **Property 7: A chosen Choice is looked up as any typed address would be**
    - **Validates: Requirements 3.9, 3.10**
    - Use `RUNS` (100). Finish by running `npx vitest run test/choices.pick.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/choices.pick.property.test.ts`

  - [x] 10.8 Write property test for `rowPasses`
    - **Property 8: rowPasses reproduces confirmCandidates's 0.7.0 per-row decision exactly**
    - **Validates: Requirements 6.1**
    - Compare against `frozenConfirmCandidates` for every combination of town check, ZIP check and Geocoder outcome. Use `RUNS` (100). Finish by running `npx vitest run test/rowPasses.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/rowPasses.property.test.ts`

  - [x] 10.9 Write property test for the visitor's pick
    - **Property 9: The Visitor_Pick keeps a Choice only when the Sampled_Row's own address and locality geocode back to that Choice**
    - **Validates: Requirements 6.2, 6.4, 6.5, 6.6, 6.7, 6.8**
    - Use `RUNS_HEAVY`. Finish by running `npx vitest run test/accuracy.visitorPick.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/accuracy.visitorPick.property.test.ts`

  - [x] 10.10 Write property test for the outcome of a drawn row
    - **Property 10: Every drawn row lands in exactly one Outcome, and the class comparison runs only for Same_Record**
    - **Validates: Requirements 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 5.11**
    - Use `RUNS_HEAVY`. Finish by running `npx vitest run test/accuracy.outcome.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/accuracy.outcome.property.test.ts`

  - [x] 10.11 Write property test for the near-miss check
    - **Property 11: Near-miss lookups are tried, capped, and counted only on a true re-match**
    - **Validates: Requirements 7.1, 7.2, 7.4, 7.5, 7.6, 7.7**
    - Use `RUNS_HEAVY`. Finish by running `npx vitest run test/accuracy.nearMiss.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/accuracy.nearMiss.property.test.ts`

  - [x] 10.12 Write property test for the address shapes
    - **Property 12: The Address_Shape classification is exhaustive, exclusive and first-match, and the Choices locality and street split is exact**
    - **Validates: Requirements 8.1, 8.2, 8.3, 8.5**
    - Use `RUNS_HEAVY`. Finish by running `npx vitest run test/accuracy.shape.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/accuracy.shape.property.test.ts`

  - [x] 10.13 Write property test for the verdict
    - **Property 13: The verdict is pass exactly when wrong-record, less-severe and near-miss-matched are all zero, and more-severe-one-record never occurs with one record**
    - **Validates: Requirements 9.6, 9.7, 9.8, 9.9, 9.10, 9.11**
    - Use `RUNS_HEAVY`. Finish by running `npx vitest run test/accuracy.verdict.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/accuracy.verdict.property.test.ts`

  - [x] 10.14 Write property test for nothing identifying in any output
    - **Property 14: Progress and per-city output never carries an address, a Row_Id or a raw value**
    - **Validates: Requirements 9.15, 11.1, 11.2, 11.3, 11.4, 11.5, 11.6**
    - Plant an address, a Row_Id and raw values, run the command with a temporary output folder, and scan every printed line and both files. Use `RUNS` (100). Finish by running `npx vitest run test/accuracy.privacy.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/accuracy.privacy.property.test.ts`

  - [x] 10.15 Write property test for the all-cities run
    - **Property 15: `--all` runs every city even after an earlier one fails, and totals sum correctly**
    - **Validates: Requirements 10.1, 10.2, 10.3**
    - Use `RUNS` (100). Finish by running `npx vitest run test/accuracy.all.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/accuracy.all.property.test.ts`

  - [x] 10.16 Write property test for the file gate
    - **Property 16: The Accuracy_Files are written only when every city finished, and never otherwise**
    - **Validates: Requirements 10.4, 10.5**
    - Use a temporary folder and `RUNS` (100). Finish by running `npx vitest run test/accuracy.write.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/accuracy.write.property.test.ts`

  - [x] 10.17 Write property test for the demo block verdict
    - **Property 18: The demo block passes and fails exactly as the lookup outcomes dictate, and never throws past it**
    - **Validates: Requirements 15.2, 15.3, 15.5, 15.6, 15.7, 15.8, 15.9, 15.10**
    - Use `RUNS` (100). Finish by running `npx vitest run test/prove.demo.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/prove.demo.property.test.ts`

- [x] 11. Change Detroit's material maps and prove the totals did not move
  - Run this task only after every test task above passes, because the city gate hook runs `npm test`. Run no git command. All commands run from the repository root.
  - Step one, before the edit: copy `packages/sources/sources/detroit.json` byte for byte to `packages/sources/test/helpers/frozenDetroit.json`, for Property 17. Then run `npm run census -- detroit` and `npm run crosscheck -- detroit`, and record the totals per class and every crosscheck line.
  - Step two, the edit: with the agent's own file-writing tool, add the keys `UNK`, `STL`, `EP`, `PU`, `CP` and `SC` to the class map of `PUBLICMATERIAL` and to the class map of `PRIVATEMATERIAL`. `UNK`, `STL`, `EP` and `PU` map to `unknown`. `CP` and `SC` map to `non-lead`. Do not list `NA`. Change no existing key, value, field or order. The hook fires only for the agent's own file-tool saves, not for a shell write.
  - Step three: read `.city-gate/report.txt` after the save and show the city gate hook's report in the chat. Run `npm run gate -- detroit` and show that the six keys are listed values and that `NA` is the only unlisted value for the two material fields. If the gate names another unlisted value, report it to the owner and add no key.
  - Step four, after the edit: run `npm run census -- detroit` and `npm run crosscheck -- detroit` again. Show both sets side by side. The totals per class must be equal and the crosscheck lines must be equal, with 0 rows less severe. If any total differs, report the difference with its rows and do not tune a map.
  - Files: `packages/sources/sources/detroit.json`, `packages/sources/test/helpers/frozenDetroit.json`, `.city-gate/report.txt` (written by the hook, ignored by git)
  - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.8_

- [x] 12. Tests for Detroit's material codes
  - [x] 12.1 Test the six new keys
    - The six keys read as stated on each side, `NA` still reads `unknown`, `CP` and `SC` show a side as `non-lead` as `DI` and `COP` do, and the two maps hold the same six additions. Start with the not-covered comment. Finish by running `npx vitest run test/detroit.materials.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/detroit.materials.test.ts`
    - _Requirements: 12.1, 12.2, 12.3, 12.6, 12.7, 12.9, 16.11_

  - [x] 12.2 Write property test for Detroit's unchanged classes
    - **Property 17: No Detroit record's class changes under the new material codes**
    - **Validates: Requirements 12.8**
    - Compare `classifyRecord` under the current `detroit.json` with `classifyRecord` under `test/helpers/frozenDetroit.json` over random records with every combination of the 0.7.0 codes, the six new codes, `NA` and other unlisted text. Use `RUNS_HEAVY`. Finish by running `npx vitest run test/detroit.materials.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/detroit.materials.property.test.ts`

- [x] 13. Checkpoint: all tests pass
  - Run `npm test` from the repository root. It must show 0 failed and 0 skipped, with every existing test at its run count or higher. Ask the user if questions arise.

- [x] 14. Same_Line, the confirm-address state and the matcher
  - [x] 14.1 Add `sameLine`
    - Add the exported `sameLine(typed, matched)` to `src/address.ts`. It applies `asciiUpper` to both texts, turns every comma into a space, collapses each run of white space into one space, trims both, and returns true only when the two results are equal. It holds no table of street types or directions and no other rewriting. Export it from `src/index.ts`.
    - Files: `packages/sources/src/address.ts`, `packages/sources/src/index.ts`
    - _Requirements: 18.1, 18.2, 18.3_

  - [x] 14.2 Add the Confirm_Result to the types and the sample's state list
    - In `src/types.ts` add `confirm-address` to `NonAnswerState`, and widen `NonAnswer` as in design.md: `confirm-address` carries `choices: readonly [string]` and nothing else, and every other state except `more-than-one-address` keeps `state` alone.
    - In `src/sample.ts` add `confirm-address` to the list of states that `lookup` can return, with its zero-filled count, so the sample counts and prints it like the other states.
    - Files: `packages/sources/src/types.ts`, `packages/sources/src/sample.ts`
    - _Requirements: 3.7, 3.12, 18.9_

  - [x] 14.3 Return the Confirm_Result from `matchAddress`
    - In `src/lookup.ts`, after the Choices_Result check and the check that the single match has usable `matchedAddress` text (otherwise `source-unavailable`), call `sameLine(typedAddress, matchedAddress)`. When it is false, return `{ state: 'confirm-address', choices: [matchedAddress] }` with no `where`, no candidate request and no confirmation call. When it is true, go on as in 0.7.0.
    - A Matched_Result occurs only when `sameLine` is true. A confirmed line typed back is checked the same way, so another single line gives a new Confirm_Result. `lookup` returns the Confirm_Result unchanged and still holds no Geocoder, Feed or `confirmCandidates` call of its own.
    - Files: `packages/sources/src/lookup.ts`
    - _Requirements: 1.2, 1.4, 1.8, 3.9, 18.4, 18.5, 18.7, 18.8, 18.9, 18.10, 18.11, 18.12, 18.13, 18.14_

- [x] 15. The accuracy command handles confirmation
  - [x] 15.1 Add the new counts, the report text and the docs files
    - In `scripts/accuracy.ts` add `startedAsConfirmAddress`, `startedAsMoreThanOneAddress` and `nearMissShownForConfirmation` to `CityCounts`, and `confirm-address` to its non-answer counts. Print the lines in the order of design.md, including `confirm-address`, both `started as` lines and `near-miss shown for confirmation`, with zero values printed.
    - The verdict function ignores the three new counts and `confirm-address`: only wrong-record, less-severe, near-miss-matched and more-severe-one-record fail a city. The total line sums the new counts.
    - `docs/accuracy.md` gains the new columns and a legend entry for each. Its legend holds this line exactly: "When a typed address does not exist, the geocoder may suggest the nearest real one. We show it and ask the visitor to confirm, and never answer for it on our own." The legend says that near-miss counts only an altered address that matched the drawn record, and that refusals are the correct outcome. `docs/accuracy.json` holds the same numbers, including the three new counts and `confirm-address`. Neither file uses the word "safe" or holds an address, Row_Id or raw value.
    - Files: `packages/sources/scripts/accuracy.ts`
    - _Requirements: 9.3, 9.10, 19.5, 19.6, 19.7, 19.8, 19.9, 19.10, 19.12_

  - [x] 15.2 Confirm in the visitor's pick and count the starts and near-miss forms shown for confirmation
    - In `resolveOutcome`, count `started as confirm-address` or `started as more-than-one-address` from the first Matcher result, before any pick. Treat a Confirm_Result as a list of one Choice: read its locality with `choiceLocality`, call `rowPasses`, and confirm only when the Sampled_Row passes. A pass types the Choice back and calls the Matcher once more. A fail gives `visitor-could-not-pick` with no further call. A second Confirm_Result or Choices_Result gives the Outcome of that state, with no second confirmation or pick. The no-ZIP, no-locality short cut applies to a Confirm_Result too.
    - In the near-miss step, a first lookup that gives a Confirm_Result or a Choices_Result counts one `near-miss shown for confirmation` and nothing against the city. A first lookup that answers with the drawn Row_Id still counts one `near-miss-matched`. Every form looked up still counts in `near-miss tried`, and no form is ever confirmed or picked.
    - The choices locality split of Requirement 8.4 applies to a Choices_Result only.
    - Files: `packages/sources/scripts/accuracy.ts`
    - _Requirements: 6.4, 7.5, 7.6, 7.7, 8.4, 19.1, 19.2, 19.3, 19.4, 19.5, 19.6, 19.8, 19.9, 19.12_

  - [x] 15.3 Print `error: <reason>` for a city that did not finish
    - In `main`, a single-source run prints `error: <reason>` for a draw failure. An `--all` run prints that city's line as `<key> error: <reason>` with the key and the fixed reason kind only, counts the city as not finished, runs the remaining cities, and writes neither Accuracy_File.
    - Files: `packages/sources/scripts/accuracy.ts`
    - _Requirements: 4.10, 10.2, 10.5, 19.11_

- [x] 16. The proof confirms the building's own line
  - [x] 16.1 Add `lookupWithConfirm` and use it in every block
    - In `scripts/prove.ts` export `lookupWithConfirm(spec, building, deps, out)`. It looks up `buildingAddress(building)`. A Choices_Result returns `confirm-failed` and nothing is picked. A Confirm_Result is confirmed only when `asciiUpper(choice)` contains `asciiUpper(building.word)`: it then prints `confirmed: <choice>`, types the choice back as the typed address and returns that lookup. A choice without the check word returns `confirm-failed` and is not typed back. Any other result is returned as it is.
    - The nine source blocks and the two demo entries call `lookupWithConfirm` instead of `lookup`. A `confirm-failed` result fails its block with the fixed kind `confirm-failed` and nothing else. A block that answers after a confirmation is judged by the same rules as any answer, and `demo: pass`, `demo: fail` and `m3` keep their rules. Nothing throws out of the confirmation step, and every failure line holds a fixed kind only. A `confirmed:` line is printed only for entries of `BUILDINGS` and `DEMO`.
    - Files: `packages/sources/scripts/prove.ts`
    - _Requirements: 15.5, 15.6, 15.7, 15.8, 15.9, 15.10, 20.1, 20.2, 20.3, 20.4, 20.5, 20.6, 20.7_

- [x] 17. The threat model and the steering text
  - [x] 17.1 Change rules C11 and C3 in the threat model
    - In `docs/security/threat-model.md` replace rule C11 with the text of Requirement 21.1, word for word. In rule C3 add "confirm the address" to the list of non-answer states. Change no other rule or sentence. Neither text uses "safe" as a claim about a pipe.
    - Files: `docs/security/threat-model.md`
    - _Requirements: 21.1, 21.2, 21.3, 21.6_

  - [x] 17.2 Update the steering safety file only if it has a C11 line
    - Read `.kiro/steering/safety.md`. If it holds a C11 line, change that line to one sentence that matches the new C11. If it holds no C11 line, leave the file unchanged and say so in the chat. Do not touch the C3 line.
    - Files: `.kiro/steering/safety.md`
    - _Requirements: 21.4, 21.5, 21.6_

- [x] 18. Update existing tests for the confirmation rule
  - These tasks never change a rule to make a test pass. A test that typed a building's address and expected an answer now types the Geocoder's line, or goes through the Confirm_Result. The privacy scan rejects address-shaped literals, so every address in a test is built from parts (number, street word, tail) and never written as one string. Each test file opens with a short comment saying what it does not cover. Property tests keep their run count or higher and use `RUNS_HEAVY` where the rule has many inputs.
  - [x] 18.1 Add shared helpers for the confirmation tests
    - Extend `test/helpers/generators.ts` with a generator for pairs of address texts (one a folded copy of the other by case, commas and white space, one an unrelated or word-changed copy), a single-match Geocoder reply whose `matchedAddress` either equals the typed text under `sameLine` or does not, and a Confirm_Result generator. Extend `test/helpers/candidateReplies.ts` with a builder for a scripted lookup whose typed text and Geocoder line are `sameLine` equal. Keep every existing generator unchanged.
    - Files: `packages/sources/test/helpers/generators.ts`, `packages/sources/test/helpers/candidateReplies.ts`
    - _Requirements: 22.1, 22.2, 22.9_

  - [x] 18.2 Update the lookup, matcher and sample tests
    - Where a scripted lookup types an address and expects an answer or a later non-answer, make the typed text `sameLine` equal to the scripted `matchedAddress`. Add `confirm-address` to every exact-shape list of non-answers. `matchAddress.property.test.ts` (old Property 1) compares with `frozenLookup` only when `sameLine` holds for the single match, and asserts the Confirm_Result, with no candidate request, when it does not. `choices.pick.property.test.ts` scripts the picked Choice so that `sameLine` holds. The frozen helpers are not edited. Finish by running `npx vitest run test/lookup.test.ts test/lookup.failures.property.test.ts test/asof.test.ts test/lookup.answer.property.test.ts test/lookup.ckan.property.test.ts test/lookup.localmatch.property.test.ts test/lookup.missing.property.test.ts test/lookup.timeout.property.test.ts test/lookup.town.property.test.ts test/lookup.unconfirmed.property.test.ts test/lookup.zip.property.test.ts test/token.property.test.ts test/where.split.property.test.ts test/lookup.matchAddress.test.ts test/matchAddress.property.test.ts test/matchAddress.calls.property.test.ts test/matchAddress.throws.property.test.ts test/choices.property.test.ts test/choices.pick.property.test.ts test/sample.test.ts test/sample.property.test.ts test/sample.zip.property.test.ts test/cities.replay.test.ts test/recorder.test.ts test/recorder.property.test.ts`. Done only when it passes.
    - Files: the test files named in that command, under `packages/sources/test/`
    - _Requirements: 1.8, 3.9, 3.12, 16.2, 18.4, 22.9, 22.10_

  - [x] 18.3 Update the exact-shape, export, scan and privacy tests
    - `index.test.ts` expects the `sameLine` export. `privacy.test.ts` and `privacy.buildings.property.test.ts` expect the Confirm_Result where the non-answer shape is listed, and still allow the two demo addresses only where the nine public buildings are allowed. `scan.test.ts` also asserts that `sameLine` holds no table of street types or directions and that `src/` reads no clock in lookup, confirm or answer code. Finish by running `npx vitest run test/index.test.ts test/privacy.test.ts test/privacy.buildings.property.test.ts test/scan.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/index.test.ts`, `packages/sources/test/privacy.test.ts`, `packages/sources/test/privacy.buildings.property.test.ts`, `packages/sources/test/scan.test.ts`
    - _Requirements: 3.12, 16.13, 18.3, 22.9_

  - [x] 18.4 Update the proof tests for the confirm path
    - Scripted proof runs now answer through `lookupWithConfirm`. Update the expected output so a block that is confirmed shows its `confirmed:` line, and update the `m3` and `demo` expectations. Finish by running `npx vitest run test/prove.test.ts test/prove.verdict.property.test.ts test/prove.nobuilding.property.test.ts test/prove.demo.test.ts test/prove.demo.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/prove.test.ts`, `packages/sources/test/prove.verdict.property.test.ts`, `packages/sources/test/prove.nobuilding.property.test.ts`, `packages/sources/test/prove.demo.test.ts`, `packages/sources/test/prove.demo.property.test.ts`
    - _Requirements: 15.5, 15.6, 15.7, 15.8, 20.5, 22.9_

  - [x] 18.5 Update the accuracy tests for the new counts and text
    - Add the three new counts and `confirm-address` to every `CityCounts` builder, golden report text, golden `docs/accuracy.md` and `docs/accuracy.json`. Golden files include the legend line of Requirement 19.10. Outcome and visitor-pick tests add a Confirm_Result case. Near-miss tests add the shown-for-confirmation count. The verdict test shows the new counts never change a verdict. Finish by running `npx vitest run test/accuracy.cli.test.ts test/accuracy.report.test.ts test/accuracy.outcomes.test.ts test/accuracy.forms.test.ts test/accuracy.visitorPick.property.test.ts test/accuracy.outcome.property.test.ts test/accuracy.nearMiss.property.test.ts test/accuracy.shape.property.test.ts test/accuracy.verdict.property.test.ts test/accuracy.privacy.property.test.ts test/accuracy.all.property.test.ts test/accuracy.write.property.test.ts`. Done only when it passes.
    - Files: the accuracy test files named in that command, under `packages/sources/test/`
    - _Requirements: 7.6, 9.10, 19.5, 19.6, 19.8, 19.9, 19.10, 19.11, 19.12, 22.6, 22.7_

- [x] 19. New example tests
  - Every test file starts with a comment that says what it does not cover. Addresses are built from parts, because the privacy scan rejects address-shaped literals.
  - [x] 19.1 Test `sameLine` on the worked examples
    - Show the three examples of Requirement 22.1, built from parts: Marilla with its commas and case folded is the same line, a version with a direction added is not, and a house number with a letter after it is not the same as the number alone. Show that `address.ts` holds no street type table. Finish by running `npx vitest run test/address.sameLine.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/address.sameLine.test.ts`
    - _Requirements: 18.1, 18.2, 18.3, 22.1_

  - [x] 19.2 Test the Confirm_Result in `matchAddress` and `lookup`
    - One corrected Geocoder match gives the Confirm_Result with exactly the properties `state` and `choices`, one string, no `choicesCut`, and a fetch-call counter that shows no candidate request. Typing that line back answers. A confirmed line whose Geocoder match is another single line gives a new Confirm_Result. A single match with no `matchedAddress` text gives `source-unavailable`. Finish by running `npx vitest run test/lookup.confirm.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/lookup.confirm.test.ts`
    - _Requirements: 18.4, 18.7, 18.8, 18.9, 18.10, 18.12, 22.3, 22.4, 22.5_

  - [x] 19.3 Test the accuracy outcomes and counts for confirmation
    - From scripted replies show: a Confirm_Result confirmed only when the Sampled_Row passes, `visitor-could-not-pick` when it does not, no second confirmation or pick, both `started as` counts, `near-miss-matched` counting only a first lookup that answers with the drawn record, `near-miss shown for confirmation` counting a first Confirm_Result or Choices_Result, only the first failing the city, and `<key> error: <reason>` printed for an unfinished city inside `--all` while the other cities still run. Finish by running `npx vitest run test/accuracy.confirm.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/accuracy.confirm.test.ts`
    - _Requirements: 19.1, 19.2, 19.3, 19.4, 19.5, 19.6, 19.8, 19.9, 19.11, 19.12, 22.6, 22.7_

  - [x] 19.4 Test the proof's confirm path
    - Show that a Confirm_Result whose line holds the check word is confirmed, prints `confirmed: <line>` and is typed back, that a line without the check word fails its block and is not typed back, that a Choices_Result fails its block with nothing picked, and that the `confirmed:` line appears only for `BUILDINGS` and `DEMO` entries. Finish by running `npx vitest run test/prove.confirm.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/prove.confirm.test.ts`
    - _Requirements: 20.1, 20.2, 20.3, 20.4, 20.6, 22.8_

- [x] 20. New property tests for the confirmation rule
  - [x] 20.1 Write property test for Same_Line
    - **Property 8: sameLine is true exactly when the four steps make the two texts equal**
    - **Validates: Requirements 18.1, 18.2, 18.3, 22.2**
    - Use `RUNS_HEAVY`. Run it over pairs from the new generator: folded copies stay true, word, letter or digit changes are false. Start with the not-covered comment. Finish by running `npx vitest run test/sameLine.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/sameLine.property.test.ts`

  - [x] 20.2 Write property test for the single-match branch
    - **Property 9: A single Geocoder match answers only when sameLine is true, and confirms otherwise, including on a confirmed line typed back**
    - **Validates: Requirements 18.4, 18.7, 18.8**
    - Use `RUNS_HEAVY`. A false `sameLine` sends no candidate request. Start with the not-covered comment. Finish by running `npx vitest run test/confirmAddress.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/confirmAddress.property.test.ts`

  - [x] 20.3 Write property test for the Confirm_Result shape
    - **Property 10: The Confirm_Result holds exactly one Geocoder string, and a single match yields exactly one of three outcomes**
    - **Validates: Requirements 18.9, 18.10, 18.11, 18.12, 18.13, 18.14**
    - Use `RUNS`. Start with the not-covered comment. Finish by running `npx vitest run test/confirmAddress.shape.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/confirmAddress.shape.property.test.ts`

  - [x] 20.4 Write property test for confirming in the visitor's pick
    - **Property 11: The Visitor_Pick confirms a Confirm_Result's one choice only when the Sampled_Row passes it, with no second confirmation**
    - **Validates: Requirements 19.1, 19.2, 19.3, 19.4**
    - Use `RUNS`. Start with the not-covered comment. Finish by running `npx vitest run test/accuracy.visitorPickConfirm.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/accuracy.visitorPickConfirm.property.test.ts`

  - [x] 20.5 Write property test for the started-as counts
    - **Property 12: Every row's first Matcher result is counted as started-as-confirm-address or started-as-more-than-one-address, whatever its final Outcome**
    - **Validates: Requirements 19.5, 19.6**
    - Use `RUNS`. Start with the not-covered comment. Finish by running `npx vitest run test/accuracy.startedAs.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/accuracy.startedAs.property.test.ts`

  - [x] 20.6 Write property test for the proof's confirmation
    - **Property 24: The proof confirms a Choice only when it holds the building's check word, and never throws past the confirmation step**
    - **Validates: Requirements 20.1, 20.2, 20.3, 20.4, 20.7**
    - Use `RUNS`. Scripted Confirm_Results and Choices_Results use check words and lines built from parts. A step replaced by a throwing function ends in a fixed failure kind. Start with the not-covered comment. Finish by running `npx vitest run test/prove.confirm.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/prove.confirm.property.test.ts`

- [x] 21. Checkpoint: build and tests pass after the confirmation change
  - Run `npm run build` and `npm test` from the repository root. Both must pass with 0 failed and 0 skipped, and every existing test must keep its run count or higher. If a test file not listed in tasks 18 to 20 fails, fix it as a test-only edit and never change a rule to pass it. Ask the user if questions arise.
  - _Requirements: 16.14, 22.9, 22.10_

- [x] 22. The feed reads a row by id and names why a draw failed
  - [x] 22.1 Extend `RowAtOutcome` with named failure reasons
    - In `feed.ts` change `RowAtOutcome` as in design.md: `row`, `none`, `unresolved`, `error`, and `failed` with a `DrawFailureReason` of `timeout`, `transport-limit`, `feed-error` or `bad-shape`. Export `DrawFailureReason`. `queryRowAt` maps each failure of the one row read to one reason, and a thrown or unnamed failure becomes `error`. `queryAddressAt` and its outcome type do not change. Row limit, timeout and size cap stay.
    - Files: `packages/sources/src/feed.ts`
    - _Requirements: 23.1, 23.2, 23.12, 4.11_

  - [x] 22.2 Add `queryRowById`
    - In `feed.ts` add `queryRowById(spec, rowId, deps)` returning `RowAtOutcome`. It asks for the one row whose own id column equals `rowId` (`OBJECTID`, `:id` or `l."_id"`), with the same declared field list, timeout, size cap and row limit as `queryRowAt`. The id reaches the query only as a quoted value (C20). Add the small URL piece each dialect needs.
    - Files: `packages/sources/src/feed.ts`, `packages/sources/src/dialects/arcgis.ts`, `packages/sources/src/dialects/socrata.ts`, `packages/sources/src/dialects/ckan.ts`
    - _Requirements: 25.9, 25.10, 25.11_

- [x] 23. The row test names its reason and the matcher carries diagnostics
  - [x] 23.1 Make `rowPasses` return the eight Row_Verdict words
    - In `confirm.ts` export the type `RowVerdict` and change `rowPasses` to return exactly one of `keep`, `drop-town-differs`, `drop-zip-differs`, `drop-geocodes-elsewhere`, `unconfirmed-town-unusable`, `unconfirmed-zip-unusable`, `unconfirmed-address-unusable` and `unconfirmed-geocoder-matches-not-one`, in the branch order of design.md. A failed Geocoder call still throws.
    - Add `toConfirmResult(verdict)`: `keep` gives keep, each `unconfirmed-` word gives unconfirmed, each `drop-` word gives drop. `confirmCandidates` calls `rowPasses` through the existing `runPool` and maps with `toConfirmResult`. It gives the same keep, unconfirmed and drop results as in 0.7.0 for every input, and also returns the per-row verdict list so no row is tested twice. The Visitor_Pick keeps a Choice only when the verdict is `keep`. No other file holds a row-against-address comparison.
    - Files: `packages/sources/src/confirm.ts`, `packages/sources/scripts/accuracy.ts`
    - _Requirements: 6.1, 6.9, 24.1, 24.2, 24.3, 24.4, 24.5, 24.6, 24.7, 24.8, 24.9, 24.10, 24.11, 24.12, 24.13_

  - [x] 23.2 Add the diagnostics block to the Matched_Result
    - In `lookup.ts` export `CandidateDiagnostic` and `MatchDiagnostics` and add `diagnostics` to the matched `MatchResult`: the candidate count, the kept count, the unconfirmed count, and for each candidate its Row_Id, its Row_Verdict and its address text from `rowAddress`. Build it from the verdict list that `confirmCandidates` already holds, with no second `rowPasses` call.
    - `lookup` builds its Answer from `matchedAddress` and `kept` only. The block never reaches the Answer, which keeps its shape (C27).
    - Files: `packages/sources/src/lookup.ts`
    - _Requirements: 2.7, 24.14_

  - [x] 23.3 Export the new types
    - Export the types `RowVerdict`, `MatchDiagnostics` and `CandidateDiagnostic` from `src/index.ts`. `DrawFailureReason`, `RowAtOutcome`, `queryRowAt` and `queryRowById` stay internal to the package.
    - Files: `packages/sources/src/index.ts`
    - _Requirements: 24.1, 24.14_

- [x] 24. The accuracy command counts failed draws and goes on
  - [x] 24.1 Add the draws-failed counts, lines and legend
    - In `scripts/accuracy.ts` add `drawFailures` (a count per reason) and `drawFailuresTotal` to `CityCounts`. Print `draws failed timeout`, `draws failed transport-limit`, `draws failed feed-error`, `draws failed bad-shape` and `draws failed <n>` in each city's lines in the order of design.md, with 0 printed when none occurred, and sum them in the total line.
    - `docs/accuracy.md` gains a `Draws failed` column with the total for each city and for the total row, and its legend holds this line exactly: "A draw the city's server did not return in time is skipped and counted; it says nothing about matching." `docs/accuracy.json` holds `drawFailures` and `drawFailuresTotal` for each city and for the total. The verdict function ignores the draw counts. Output holds only counts and fixed reason names.
    - Files: `packages/sources/scripts/accuracy.ts`
    - _Requirements: 23.9, 23.10, 23.11, 23.12, 10.6, 10.9, 9.10_

  - [x] 24.2 Count a failed draw instead of ending the city
    - In `runAccuracy` make exactly as many draws as the count. A draw of `failed` or `error` adds one to its reason (`error` counts as `feed-error`) and the loop goes on. `none` is still skipped and is not a failure. A Draw_Failure is never counted in `drawn`, in an Outcome or in the median, and `drawn` plus the Draw_Failures equals the count when the city finishes.
    - The Failed_Draw_Cap is the larger of 3 and 10 percent of the count, rounded up. When the total exceeds the cap, stop drawing, print `error: too-many-failed-draws`, and return the city as not finished and failed. A failed `querySampleSpace` still ends the city at once with `error: <reason>`, with nothing drawn. A lookup that fails is a Non_Answer state, never a Draw_Failure.
    - Files: `packages/sources/scripts/accuracy.ts`
    - _Requirements: 4.10, 4.11, 23.1, 23.2, 23.3, 23.4, 23.5, 23.6, 23.7, 23.8_

- [x] 25. Every wrong record explains itself
  - [x] 25.1 Add the wrong-record line, the route and the JSON counts
    - In `scripts/accuracy.ts` export `Route`, `WrongRecordFields` and `formatWrongRecordLine(fields)`, which prints the line of Requirement 25.2 with fixed words only. Add `wrongRecordByRoute` and `wrongRecordByDrawnVerdict` (every Row_Verdict word plus `not-a-candidate`) to `CityCounts`, sum them in the total, and write them to `docs/accuracy.json` for each city and for the total. The Markdown file gains no new column for them. The verdict is unchanged: a Wrong_Record still gives `accuracy: fail wrong-record`.
    - Files: `packages/sources/scripts/accuracy.ts`
    - _Requirements: 25.1, 25.2, 25.13, 25.14, 25.15, 10.9_

  - [x] 25.2 Build and print the line for each Wrong_Record
    - In `scripts/accuracy.ts` let `resolveOutcome` also return the Route (`direct`, `confirmed` or `picked`) and the whole Matched_Result. For a Wrong_Record add `buildWrongRecordLine`: read the counts, `drawn-in-candidates` and `drawn-verdict` from the diagnostics, count the kept rows whose address text equals the drawn row's address text after trimming and upper-casing only, set `drawn-city-field` to `present`, `blank` or `none` from the Spec and the drawn row, and set `class` by comparing `buildAnswer` and `SEVERITY_ORDER` with the Own_Class.
    - Make one extra read with `queryRowById`, with the same timeout, size cap and row limit. `drawn-row-still-readable` is `yes` when it returns the row and `no` otherwise, including any failure, which counts no Draw_Failure and does not end the city. The read runs only for a Wrong_Record and is outside the median. Print exactly one line per Wrong_Record, and add the route and verdict word to the JSON counts. No address, Row_Id or raw value reaches the line (C40).
    - Files: `packages/sources/scripts/accuracy.ts`
    - _Requirements: 25.1, 25.3, 25.4, 25.5, 25.6, 25.7, 25.8, 25.9, 25.10, 25.11, 25.12, 25.13, 25.14, 25.15, 5.12_

- [x] 26. Update existing tests for the new code
  - These tasks never change a rule to make a test pass. A test that expected a thrown error for a failed row read now expects a counted Draw_Failure. Every address in a test is built from parts, because the privacy scan rejects address-shaped literals. Each test file opens with a short comment saying what it does not cover. Every `numRuns` uses `RUNS_HEAVY`, and no run count goes down.
  - [x] 26.1 Keep the row test and confirm tests at their meaning
    - `confirm.rowPasses.test.ts` expects the eight words where it expected three. The results of `confirmCandidates` and of the Visitor_Pick stay the same for every case. The Visitor_Pick tests keep a Choice only on `keep`. Finish by running `npx vitest run test/confirm.rowPasses.test.ts test/lookup.unconfirmed.property.test.ts test/accuracy.visitorPick.property.test.ts test/accuracy.visitorPickConfirm.property.test.ts test/lookup.matchAddress.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/confirm.rowPasses.test.ts`, `packages/sources/test/lookup.unconfirmed.property.test.ts`, `packages/sources/test/accuracy.visitorPick.property.test.ts`, `packages/sources/test/accuracy.visitorPickConfirm.property.test.ts`, `packages/sources/test/lookup.matchAddress.test.ts`
    - _Requirements: 24.10, 24.11, 26.4, 26.8_

  - [x] 26.2 Update the report, file and verdict goldens
    - Add the draw counts and the wrong-record route and verdict counts to every `CityCounts` builder, golden report text, golden `docs/accuracy.md` and golden `docs/accuracy.json`. Golden Markdown holds the `Draws failed` column and the new legend line. Verdict, all-cities and write-gate tests show the new counts never change a verdict or a write. Finish by running `npx vitest run test/accuracy.report.test.ts test/accuracy.write.property.test.ts test/accuracy.all.property.test.ts test/accuracy.verdict.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/accuracy.report.test.ts`, `packages/sources/test/accuracy.write.property.test.ts`, `packages/sources/test/accuracy.all.property.test.ts`, `packages/sources/test/accuracy.verdict.property.test.ts`
    - _Requirements: 23.9, 23.10, 23.11, 25.14, 26.2, 26.7, 26.8_

  - [x] 26.3 Update the outcome and draw expectations
    - Where a test expected a failed row read to end the city, expect one counted Draw_Failure and a city that goes on. A failed space read still ends the city at once. Outcome, near-miss and started-as tests give their scripted draws the new `RowAtOutcome` shape and print the `wrong-record:` line for any Wrong_Record. Finish by running `npx vitest run test/accuracy.cli.test.ts test/accuracy.outcomes.test.ts test/accuracy.outcome.property.test.ts test/accuracy.nearMiss.property.test.ts test/accuracy.confirm.test.ts test/accuracy.startedAs.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/accuracy.cli.test.ts`, `packages/sources/test/accuracy.outcomes.test.ts`, `packages/sources/test/accuracy.outcome.property.test.ts`, `packages/sources/test/accuracy.nearMiss.property.test.ts`, `packages/sources/test/accuracy.confirm.test.ts`, `packages/sources/test/accuracy.startedAs.property.test.ts`
    - _Requirements: 23.2, 23.7, 23.8, 26.1, 26.2, 26.8_

  - [x] 26.4 Extend the privacy and scan tests
    - `accuracy.privacy.property.test.ts` also scans the draw failure lines and the `wrong-record:` line, and plants a Row_Verdict word, an address, a Row_Id and raw values. `scan.test.ts` asserts that `rowPasses` is still the only row-against-address comparison, that `queryRowById` is called only from the wrong-record step of `scripts/accuracy.ts`, and that no Row_Verdict word appears in an Answer or a Non_Answer. `privacy.test.ts` and `index.test.ts` expect the new type exports and no other change. Finish by running `npx vitest run test/accuracy.privacy.property.test.ts test/scan.test.ts test/privacy.test.ts test/index.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/accuracy.privacy.property.test.ts`, `packages/sources/test/scan.test.ts`, `packages/sources/test/privacy.test.ts`, `packages/sources/test/index.test.ts`
    - _Requirements: 11.5, 23.12, 24.12, 24.13, 25.13, 26.6_

  - [x] 26.5 Add shared generators for the new tests
    - Extend `test/helpers/generators.ts` with a generator for a sequence of draw outcomes (a row read, each `DrawFailureReason`, `none`), a generator for `MatchDiagnostics` with candidates carrying every Row_Verdict word, and a generator for a Wrong_Record (route, diagnostics, extra read outcome). Extend `test/helpers/candidateReplies.ts` with a builder for a scripted reply to a read by Row_Id, with the row present, absent and failing. Keep every existing generator unchanged.
    - Files: `packages/sources/test/helpers/generators.ts`, `packages/sources/test/helpers/candidateReplies.ts`
    - _Requirements: 26.1, 26.3, 26.5_

- [x] 27. New example tests
  - Every test file starts with a comment that says what it does not cover. Addresses are built from parts, because the privacy scan rejects address-shaped literals. Use the Scripted_Fetch.
  - [x] 27.1 Test the read by Row_Id and the draw failure reasons
    - For each dialect show the exact request of `queryRowById` with the id as a quoted value, a present row, an absent row and a failed read, and show that `queryRowAt` gives each of `timeout`, `transport-limit`, `feed-error` and `bad-shape` from a scripted failure. Finish by running `npx vitest run test/feed.rowById.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/feed.rowById.test.ts`
    - _Requirements: 23.2, 25.9, 25.10, 26.1, 26.3_

  - [x] 27.2 Test every Row_Verdict word and the diagnostics block
    - Show each of the eight Row_Verdict words from fake replies, that `confirmCandidates` and the Visitor_Pick give the same keep, unconfirmed and drop results as before, and that a Matched_Result carries the counts and each candidate's Row_Id, verdict and address text while the Answer from `lookup` has no new property. Finish by running `npx vitest run test/confirm.rowVerdict.test.ts test/lookup.diagnostics.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/confirm.rowVerdict.test.ts`, `packages/sources/test/lookup.diagnostics.test.ts`
    - _Requirements: 24.1, 24.2, 24.3, 24.4, 24.5, 24.6, 24.7, 24.8, 24.9, 24.10, 24.14, 26.3, 26.4_

  - [x] 27.3 Test the draw failure counting
    - Show that each Draw_Failure is counted under its reason, that the city goes on while the total is at or below the cap, that the city prints `error: too-many-failed-draws` and is not finished above the cap, that a failed space read ends the city at once, that `drawn` plus the failures equals the count, that a failed lookup is a Non_Answer state and not a Draw_Failure, and that the draws failed values and the legend line appear in both Accuracy_Files. Finish by running `npx vitest run test/accuracy.drawFailure.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/accuracy.drawFailure.test.ts`
    - _Requirements: 23.1, 23.2, 23.3, 23.4, 23.5, 23.6, 23.7, 23.8, 23.9, 23.10, 23.11, 26.1, 26.2_

  - [x] 27.4 Test the wrong-record line
    - Show each field of the line from fake replies: each Route, a drawn row missing from the candidates, a drawn row no longer readable, a failed extra read, each `drawn-city-field` value, each `class` value and each `drawn-verdict` word. Show that a Wrong_Record still fails the city and that the per-route and per-verdict counts appear in `docs/accuracy.json`. Finish by running `npx vitest run test/accuracy.wrongRecord.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/accuracy.wrongRecord.test.ts`
    - _Requirements: 25.1, 25.2, 25.3, 25.4, 25.5, 25.6, 25.7, 25.8, 25.9, 25.10, 25.12, 25.14, 25.15, 26.5, 26.7_

- [x] 28. Property tests for draw failures and wrong records
  - [x] 28.1 Extend the property test for `rowPasses`
    - **Property 13: rowPasses names one of eight Row_Verdict words, and maps down to confirmCandidates's 0.7.0 per-row decision exactly**
    - **Validates: Requirements 6.1, 24.1, 24.2, 24.3, 24.4, 24.5, 24.6, 24.7, 24.8, 24.9, 24.10**
    - Extend the existing file: for every combination of town check, ZIP check and Geocoder outcome, the word comes from the one branch that applies, and `toConfirmResult` of that word equals the decision of `frozenConfirmCandidates`. Use `RUNS_HEAVY`. Finish by running `npx vitest run test/rowPasses.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/rowPasses.property.test.ts`

  - [x] 28.2 Write property test for failed draws
    - **Property 25: A failed draw is counted by its reason, the city keeps going up to the cap, and drawn plus failures equals the requested count**
    - **Validates: Requirements 23.1, 23.2, 23.3, 23.4, 23.5, 23.6, 23.8, 23.9**
    - Use `RUNS_HEAVY` over the draw outcome sequence generator. Start with the not-covered comment. Finish by running `npx vitest run test/accuracy.drawFailure.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/accuracy.drawFailure.property.test.ts`

  - [x] 28.3 Write property test for a failed space read
    - **Property 26: A failed space read ends the city at once, with no draw and no Draw_Failure counted**
    - **Validates: Requirements 23.7**
    - Use `RUNS_HEAVY`. Start with the not-covered comment. Finish by running `npx vitest run test/accuracy.spaceFailure.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/accuracy.spaceFailure.property.test.ts`

  - [x] 28.4 Write property test for the wrong-record line
    - **Property 27: The wrong-record line's fields come only from the Matched_Result's diagnostics and one bounded extra read, and never carry an address, a Row_Id or a raw value**
    - **Validates: Requirements 25.2, 25.3, 25.4, 25.5, 25.6, 25.7, 25.8, 25.9, 25.10, 25.11, 25.12, 25.13, 25.15**
    - Use `RUNS_HEAVY` over the Wrong_Record generator. Plant an address, a Row_Id and raw values and scan the line. Show that a failed extra read gives `no` and counts no Draw_Failure. Start with the not-covered comment. Finish by running `npx vitest run test/accuracy.wrongRecordLine.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/accuracy.wrongRecordLine.property.test.ts`

  - [x] 28.5 Write property test for the wrong-record totals
    - **Property 28: Wrong-record counts per Route and per drawn-verdict word in the published files equal the sum of the printed lines**
    - **Validates: Requirements 25.14**
    - Use `RUNS_HEAVY` over sequences of Wrong_Records. Compare the printed lines with the counts in `docs/accuracy.json` for each city and for the total, using a temporary folder. Start with the not-covered comment. Finish by running `npx vitest run test/accuracy.wrongRecordTotals.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/accuracy.wrongRecordTotals.property.test.ts`

- [x] 29. Checkpoint: build and tests pass after the draw failure and wrong-record change
  - Run `npm run build` and `npm test` from the repository root. Both must pass with 0 failed and 0 skipped. Report the test counts, and confirm every existing test keeps its run count or higher. If a test file not listed in tasks 26 to 28 fails, fix it as a test-only edit and never change a rule to pass it. Ask the user if questions arise.
  - _Requirements: 16.14, 26.8_

- [x] 30. The accuracy draw reads a Socrata row in two steps
  - Tasks 30 to 36 cover Requirements 27 to 30 and Properties 29 and 30. Task 30.1 and task 30.2 write different files, so they sit in separate waves. No task runs a git command.
  - [x] 30.1 Check the dialect files and add only what the two-step draw needs
    - Read `src/dialects/socrata.ts`, `src/dialects/arcgis.ts` and `src/dialects/ckan.ts`. Socrata already has `addressAtUrl`, `readAddressAt`, `rowByIdUrl` and `readRowAt` from earlier tasks. Add or change a dialect function only when the two-step draw cannot be built from them. If nothing is missing, change no dialect file and say so in the chat.
    - ArcGIS and CKAN keep `rowAtUrl` and `readRowAt` unchanged, so their draw stays one request. Row limit, timeout and size cap stay.
    - Files: `packages/sources/src/dialects/socrata.ts`, `packages/sources/src/dialects/arcgis.ts`, `packages/sources/src/dialects/ckan.ts` (only if needed)
    - _Requirements: 27.1, 27.2, 27.4, 27.5_

  - [x] 30.2 Make `queryRowAt` read a Socrata row in two steps
    - In `src/feed.ts` change `queryRowAt` as in design.md. For a dialect with a second step (Socrata), send the Id_Step first, built by `addressAtUrl` and read by `readAddressAt` exactly as `queryAddressAt` does. Then send the Row_Step through the same request that `queryRowById` makes, with every accuracy field, filtered to the id from the first step.
    - No request of this draw selects every accuracy field at an offset. ArcGIS and CKAN keep their single `rowAtUrl` request, with no second request.
    - A failure of either step is one Draw_Failure with its own named reason from the existing mapping (`timeout`, `transport-limit`, `feed-error`, `bad-shape`). An Id_Step row with no usable id gives `bad-shape` and sends no Row_Step. A Row_Step with no row for the id gives `bad-shape`. Both steps use the draw's timeout, size cap and row limit. The returned `RowAtOutcome` keeps its shape for every dialect. `queryAddressAt`, `queryRowById` and the sample command do not change.
    - Files: `packages/sources/src/feed.ts`
    - _Requirements: 4.9, 4.11, 23.2, 27.1, 27.2, 27.3, 27.4, 27.5, 27.6, 27.7, 27.8, 27.9, 27.10_

- [x] 31. An unfinished city prints its draws-failed lines
  - [x] 31.1 Print the draws-failed lines before the `error:` line
    - In `scripts/accuracy.ts`, when a city does not finish, either because the Draw_Failures exceeded the Failed_Draw_Cap or because the Space_Call failed, print `draws failed: <total>` and one `draws failed <reason>: <n>` line for each of the four reasons, with 0 for a reason that did not occur, in the words a finished city uses. Then print the `error: <reason>` line, and print no other line for that city after it. In an `--all` run the error line is `<key> error: <reason>`.
    - The runner must carry the Draw_Failure counts out of an unfinished run so `runCityOrError` can print them. Output holds only counts and fixed reason names, never an address, Row_Id or raw value.
    - Files: `packages/sources/scripts/accuracy.ts`
    - _Requirements: 19.11, 23.5, 23.7, 23.12, 28.1, 28.2, 28.3, 28.5, 28.6_

  - [x] 31.2 Keep the unfinished city counted as not finished
    - In `scripts/accuracy.ts`, make sure the `--all` total line still counts an unfinished city as not finished, that the city's draw counts do not change any verdict, and that neither Accuracy_File is written when any city did not finish. Change this file only if 31.1 left a gap.
    - Files: `packages/sources/scripts/accuracy.ts`
    - _Requirements: 10.2, 10.5, 28.4, 28.7_

- [x] 32. Update existing tests that assumed a one-request Socrata draw
  - These tasks never change a rule to make a test pass. Every address in a test is built from parts. Each test file opens with a short comment saying what it does not cover. Every `numRuns` uses `RUNS_HEAVY`, and no run count goes down.
  - [x] 32.1 Update the feed tests
    - Where a feed test scripted one request for a Socrata draw, script the Id_Step reply and then the by-id reply. ArcGIS and CKAN draw tests still script one request. The sample requests and `queryRowById` tests do not change. Finish by running `npx vitest run test/feed.test.ts test/feed.property.test.ts test/feed.timeout.property.test.ts test/feed.rowById.test.ts test/dialect.socrata.property.test.ts`. Done only when it passes.
    - Files: the test files named in that command, under `packages/sources/test/`
    - _Requirements: 27.1, 27.2, 27.4, 27.9, 27.10, 29.5, 29.8_

  - [x] 32.2 Update the accuracy and draw tests
    - Where an accuracy test scripted a Socrata draw as one reply, script both steps. A failed step is still one counted Draw_Failure. The unfinished-city expectations now list the draws-failed lines before the `error:` line. Finish by running `npx vitest run test/accuracy.cli.test.ts test/accuracy.drawFailure.test.ts test/accuracy.drawFailure.property.test.ts test/accuracy.spaceFailure.property.test.ts test/accuracy.privacy.property.test.ts test/accuracy.outcomes.test.ts test/accuracy.confirm.test.ts test/accuracy.wrongRecord.test.ts`. Done only when it passes.
    - Files: the test files named in that command, under `packages/sources/test/`
    - _Requirements: 23.5, 23.7, 27.6, 28.1, 28.3, 28.6, 29.4, 29.7, 29.8_

  - [x] 32.3 Update the sample and script tests
    - Show that the sample command makes the same requests as before. Update any script test that scripted the old Socrata draw. Finish by running `npx vitest run test/sample.test.ts test/sample.property.test.ts test/sample.zip.property.test.ts test/scripts.test.ts test/scan.test.ts`. Done only when it passes.
    - Files: the test files named in that command, under `packages/sources/test/`
    - _Requirements: 27.10, 29.5, 29.8_

- [x] 33. New example tests for the draw read and the unfinished city
  - Every test file starts with a comment that says what it does not cover. Addresses are built from parts, because the privacy scan rejects address-shaped literals. Use the Scripted_Fetch.
  - [x] 33.1 Test the draw read for each dialect
    - For Socrata show that the first request is the id request and the second is the by-id request with the accuracy fields, that neither selects every accuracy field at an offset, and that the order never changes. For ArcGIS and CKAN show exactly one request. Show one example for each named failure of the Id_Step and of the Row_Step, an Id_Step row with no usable id sending no second request, and a by-id reply with no row giving `bad-shape`. Finish by running `npx vitest run test/feed.queryRowAt.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/feed.queryRowAt.test.ts`
    - _Requirements: 27.1, 27.2, 27.3, 27.4, 27.6, 27.7, 27.8, 29.1, 29.2, 29.3, 29.4_

  - [x] 33.2 Test the lines of an unfinished city
    - Show the exact draws-failed lines and then the `error:` line, in that order, for a city stopped by the cap and for a city stopped by a failed Space_Call, including a run with zero Draw_Failures that prints `draws failed: 0`. Show that no line for that city follows the `error:` line, that the lines hold no address, Row_Id or raw value, and that an `--all` run still runs the other cities and writes no file. Finish by running `npx vitest run test/accuracy.unfinished.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/accuracy.unfinished.test.ts`
    - _Requirements: 28.1, 28.2, 28.3, 28.4, 28.5, 28.6, 28.7, 29.6, 29.7_

- [x] 34. Property tests for the draw read and the unfinished city
  - [x] 34.1 Write property test for the draw read
    - **Property 29: The draw read sends one request for ArcGIS and CKAN, and the Id_Step then the Row_Step for Socrata, with no request reading every field at an offset**
    - **Validates: Requirements 4.9, 27.1, 27.2, 27.3, 27.4, 27.6, 27.7, 27.8, 27.9, 27.10**
    - Use `RUNS_HEAVY` over scripted Id_Step and Row_Step outcomes: success, each named failure, a row with no usable id and no row for the id. Check the request sequence and the resulting `RowAtOutcome`. Start with the not-covered comment. Finish by running `npx vitest run test/feed.queryRowAt.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/feed.queryRowAt.property.test.ts`

  - [x] 34.2 Write property test for the unfinished city
    - **Property 30: An unfinished city prints its Draws_Failed_Lines, then its error line, and nothing after**
    - **Validates: Requirements 28.1, 28.2, 28.3, 28.5, 28.6**
    - Use `RUNS_HEAVY` over Draw_Failure counts per reason, including zero, for a city stopped by the cap and for one stopped by a failed Space_Call. Plant an address, a Row_Id and raw values and scan every line. Start with the not-covered comment. Finish by running `npx vitest run test/accuracy.unfinished.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/accuracy.unfinished.property.test.ts`

- [x] 35. Checkpoint: build and tests pass after the two-step draw
  - Run `npm run build` and `npm test` from the repository root. Both must pass with 0 failed and 0 skipped. Report the test counts, and confirm every existing test keeps its run count or higher. If a test file not listed in tasks 32 to 34 fails, fix it as a test-only edit and never change a rule to pass it. Ask the user if questions arise.
  - _Requirements: 29.8, 30.1_

- [x] 36. Final automated verification
  - Run no git command at all, not even `git status`. The package version stays 0.8.0. Run everything from the repository root.
  - Run `npm run build`, then `npm test`. Report the build result and the test counts, with 0 failed and 0 skipped.
  - Run `npm run accuracy -- nys 20` and show its lines. The New York city must finish.
  - Run `npm run accuracy -- --all 20 --write` as a background process with `control_pwsh_process`, because it takes about 20 to 30 minutes. Write its full output to a file outside the repository, for example under the user's temp folder. Do not wait on it in a normal shell call. When the run finishes, read that file with `get_process_output` or the file tool.
  - If every city passes, show `docs/accuracy.md` in full. If any city fails or does not finish, show every city's lines, including any `wrong-record:` lines and any draws-failed lines, report the reason to the owner and stop. Tune no spec and no rule. If a live command cannot finish, name the failure kind and do not report a zero.
  - Files: `docs/accuracy.md`, `docs/accuracy.json` (written by the accuracy command)
  - _Requirements: 17.1, 17.2, 17.3, 17.4, 17.5, 17.9, 17.10, 30.1, 30.2, 30.3, 30.4, 30.5, 30.6_
## Notes

- Every test and property task is required. No task is optional.
- Task 1.1 copies the 0.7.0 code before tasks 2.2 and 3.1 edit it, because no git command may be used to recover it.
- `rowPasses` (2.2) and `matchAddress` (3.1) come before the accuracy code (5.1 to 5.3), which uses both.
- Tasks 5.1, 5.2 and 5.3 all write `scripts/accuracy.ts`, so they sit in three separate waves. Tasks 2.3 and 3.2 both write `feed.ts` and the three dialect files, and sit in separate waves too.
- Checkpoint 6 proves the build compiles. Checkpoint 13 proves all tests pass right before the final task.
- Task 7.1 needs the network. It adds ids to the nine saved candidate fixtures from live reads and changes nothing else in them. It stops and reports to the owner if any saved row matches zero or more than one live row.
- Task 11 is the Detroit spec change on its own. It runs after every other test passes, because the city gate hook runs `npm test`. If an existing test of Detroit's exact maps fails in the hook's report, report it to the owner before editing that test.
- If checkpoint 13 names a test file not listed in tasks 8.1 to 8.9, fix it as a test-only edit and add the file to the Files line of the task that owns its family.
- Each test task runs its own file with `npx vitest run <file>` from `packages/sources` and is done only when that file passes.
- Test fixtures stay in test folders, come from live responses and hold public buildings and counts only. No demo address enters a fixture.
- Tasks 14 to 21 add the confirmation rule. The frozen 0.7.0 oracle is compared only when `sameLine` holds. A corrected single match is meant to differ from 0.7.0, so it is tested against the Confirm_Result.
- Tasks 14.1, 14.2 and 14.3 are in separate waves from `accuracy.ts` and `prove.ts` work only where they write the same file. Tasks 15.1, 15.2 and 15.3 all write `scripts/accuracy.ts`, so they sit in three separate waves.
- Test tasks in tasks 18 to 20 build addresses from parts, because the privacy scan rejects address-shaped literals. Property tests use `RUNS_HEAVY` where a rule has many inputs, and every test file opens with a comment saying what it does not cover.
- Tasks 22 to 29 add the draw failure count and the wrong-record line. Tasks 22.1 and 22.2 both write `feed.ts`, and tasks 24.1, 24.2, 25.1 and 25.2 all write `scripts/accuracy.ts`, so each sits in its own wave. Task 23.1 also edits `scripts/accuracy.ts` only to keep the Visitor_Pick on the `keep` word, so it shares no wave with the other tasks that write that file.
- Tasks 30 to 35 add the two-step Socrata draw and the unfinished-city lines. Tasks 31.1 and 31.2 both write `scripts/accuracy.ts`, so each sits in its own wave. Task 30.1 edits dialect files only if the two-step draw needs it, and task 30.2 writes `feed.ts`, so they sit in separate waves.
- Task 36 is the final verification and stays last. It runs no git command.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "2.1", "4.1", "4.2"] },
    { "id": 1, "tasks": ["2.2", "2.3"] },
    { "id": 2, "tasks": ["3.1", "3.2", "4.3"] },
    { "id": 3, "tasks": ["3.3", "5.1"] },
    { "id": 4, "tasks": ["5.2"] },
    { "id": 5, "tasks": ["5.3"] },
    { "id": 6, "tasks": ["6"] },
    { "id": 7, "tasks": ["7.1", "7.2"] },
    { "id": 8, "tasks": ["8.1", "8.2", "8.3", "8.4", "8.5", "8.6", "8.7", "8.8", "8.9", "9.1", "9.2", "9.3", "9.4", "9.5", "9.6", "9.7", "9.8", "9.9", "10.1", "10.2", "10.3", "10.4", "10.5", "10.6", "10.7", "10.8", "10.9", "10.10", "10.11", "10.12", "10.13", "10.14", "10.15", "10.16", "10.17"] },
    { "id": 9, "tasks": ["11"] },
    { "id": 10, "tasks": ["12.1", "12.2"] },
    { "id": 11, "tasks": ["13"] },
    { "id": 12, "tasks": ["14.1", "14.2", "17.1", "17.2"] },
    { "id": 13, "tasks": ["14.3", "15.1", "16.1"] },
    { "id": 14, "tasks": ["15.2"] },
    { "id": 15, "tasks": ["15.3", "18.1"] },
    { "id": 16, "tasks": ["18.2", "18.3", "18.4", "18.5", "19.1", "19.2", "19.3", "19.4", "20.1", "20.2", "20.3", "20.4", "20.5", "20.6"] },
    { "id": 17, "tasks": ["21"] },
    { "id": 18, "tasks": ["22.1", "23.1"] },
    { "id": 19, "tasks": ["22.2", "23.2"] },
    { "id": 20, "tasks": ["23.3", "24.1"] },
    { "id": 21, "tasks": ["24.2"] },
    { "id": 22, "tasks": ["25.1"] },
    { "id": 23, "tasks": ["25.2"] },
    { "id": 24, "tasks": ["26.1", "26.2", "26.3", "26.4", "26.5"] },
    { "id": 25, "tasks": ["27.1", "27.2", "27.3", "27.4", "28.1", "28.2", "28.3", "28.4", "28.5"] },
    { "id": 26, "tasks": ["29"] },
    { "id": 27, "tasks": ["30.1"] },
    { "id": 28, "tasks": ["30.2"] },
    { "id": 29, "tasks": ["31.1"] },
    { "id": 30, "tasks": ["31.2"] },
    { "id": 31, "tasks": ["32.1", "32.2", "32.3", "33.1", "33.2", "34.1", "34.2"] },
    { "id": 32, "tasks": ["35"] },
    { "id": 33, "tasks": ["36"] }
  ]
}
```
