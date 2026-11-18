# Implementation Plan: Classifier

## Overview

The Package gives a record its class from three parts: the whole line, the utility side and the home side. The work goes in this order: types, spec validator and Detroit spec; the classifier and `classifyRecord`; the confirm step, answer builder and feed queries; the crosscheck script and its scripts; the version bump and the scan tests; and a last task that runs the six Done_Commands and reports. All code is TypeScript in strict mode. Every test task is required. Paths are relative to `packages/sources` unless a path starts with the repository root files named in the task.

Every new property test uses `RUNS_HEAVY` from `test/helpers/propertyConfig.ts` and sets no run number in the test file. Every updated existing property test keeps its current run count or goes higher. Every new test file opens with a comment of at most 3 lines that says what the file does not cover.

## Tasks

- [x] 1. Types, spec validator and Detroit spec
  - [x] 1.1 Update `src/types.ts` to the new shapes
    - Add `Part`, `PartResult`, `SideResult` and `RecordResult`
    - Move `SourceSpec` to a required `wholeLine` Part and optional `utilitySide` and `homeSide` Parts
    - Remove `wholeLineField`, `utilitySideField`, `homeSideField` and the top-level `classMap`
    - Move `Answer` to carry `wholeLine`, `utilitySide` and `homeSide`, and remove `wholeLineRaw`, `utilitySideRaw` and `homeSideRaw`
    - Keep `NonAnswer` and `Census` unchanged
    - _Requirements: 1.1, 1.2, 7.1_

  - [x] 1.2 Add a type-checking test config and make the test script use it
    - Create `tsconfig.test.json` that extends `tsconfig.json`, includes `src`, `scripts` and `test`, and sets `noEmit` to true
    - Change the `test` script in `package.json` to `tsc --noEmit -p tsconfig.test.json && vitest --run`
    - Reason: `tsconfig.json` excludes `test` and vitest does not check types. A test that still reads a removed field such as `spec.wholeLineField` would get `undefined`, read unknown, and pass while proving nothing. With this script, every checkpoint and the final run type-check the tests
    - Tests will not all type-check until later tasks migrate them. This task fixes the type errors that show up in the existing tests at this point, which is only what compiles after task 1.1. Each later task that edits or migrates a test file must leave that file type-clean
    - _Requirements: 11.10_

  - [x] 1.3 Update `assertValidSpec` in `src/spec.ts`
    - Drop the three removed names from `TEXT_FIELDS` and `IDENTIFIER_FIELDS`
    - Require `wholeLine`, allow `utilitySide` and `homeSide`, and reject every other key as "is not a known field" (this covers the four removed names)
    - Add a private `checkPart(label, value)` that checks plain object, only the keys `field` and `classMap`, the `field` pattern and 2,048 bound, a plain-object `classMap`, and each `classMap` value being one of the four Classes
    - Test presence of a side with `Object.hasOwn`, so a side set to `undefined` or `null` is checked and rejected
    - Make every `SpecError.field` start with the Part name, and add the offending key where it applies
    - Keep the https checks, the locality checks and the 2,048 bound unchanged
    - _Requirements: 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10, 1.11_

  - [x] 1.4 Move `sources/detroit.json` to the three-Part shape
    - Edit in place so `key`, `name`, `publisherPage`, `dialect`, `endpoint`, `locality`, `addressField`, `excludeField` and `excludeValue` stay byte-for-byte equal
    - `wholeLine`: field `FEDERALCLASSIFICATION` with exactly four entries
    - `utilitySide` (`PUBLICMATERIAL`) and `homeSide` (`PRIVATEMATERIAL`): each with the same 11 entries, `PB` as lead, `GI` as galvanized-requiring-replacement, and `COP`, `Copper`, `CI`, `DI`, `PVC`, `PE`, `HDPE`, `AC`, `BS` as non-lead
    - Do not add `UNK`, `NA`, `STL`, `SC`, `EP`, `PU`, `PO`, `CP`, `PCCP`, `RCP` or `BR`
    - _Requirements: 2.1, 2.2, 2.3, 2.5, 2.8_

  - [x] 1.5 Update the test helpers to the new spec shape
    - Update `test/helpers/generators.ts` (`FieldNames` and any spec builder) so generated specs carry `wholeLine`, optional `utilitySide` and optional `homeSide`
    - Update `test/helpers/fakeFetch.ts` only if it names a removed field
    - Add a generator for a Feed_Row, a Part_Map and a Class
    - _Requirements: 1.1, 1.2, 11.10_

  - [x] 1.6 Write example tests for the spec validator and the Detroit spec in `test/spec.test.ts`
    - Detroit passes `assertValidSpec` and holds exactly the entries named in Requirement 2, none added and none missing
    - For each check in Requirements 1.3 to 1.10, one failing example that asserts the named SpecError (or acceptance for 1.10, all four side combinations) and one passing example that does not throw
    - The https and 2,048 checks still hold
    - _Requirements: 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10, 1.11, 2.1, 2.2, 2.3, 2.8, 12.1, 12.2, 12.7_

  - [x] 1.7 Write property test for the spec validator in `test/spec.property.test.ts`
    - **Property 15: The spec validator accepts every valid shape and rejects each broken Part**
    - Generate valid specs with none, one or both sides, and break one Part in one named way per run
    - **Validates: Requirements 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10**

- [x] 2. Classifier and `classifyRecord`
  - [x] 2.1 Rewrite `classify` and add `classifyRecord` in `src/classify.ts`
    - `classify(rawValue, classMap)` takes exactly two arguments: non-string gives unknown, a map that is null, undefined, not an object or an array gives unknown, trim only U+0020, U+0009, U+000D and U+000A, empty gives unknown, `Object.hasOwn` on the trimmed text, a mapped value that is not one of the four Classes gives unknown, and it never throws
    - `classifyRecord(row, spec)` throws a `TypeError` with fixed text for a null, array or non-object row, reads values only through a private `readField` that uses `Object.hasOwn` and returns null when the property is absent, returns `not-published` for an undeclared side, and sets `overall` from `overallClass` over the whole-line class and each declared side class
    - Keep `SEVERITY_ORDER` and `overallClass` unchanged, with unknown ranked above non-lead
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9, 4.10, 4.11, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.9_

  - [x] 2.2 Export the new names from `src/index.ts`
    - Add `classifyRecord` to the value exports
    - Add `Part`, `PartResult`, `SideResult` and `RecordResult` to the type exports
    - Update `test/index.test.ts` so it expects the new export list
    - _Requirements: 4.1, 7.1_

  - [x] 2.3 Move `src/census.ts` and `queryGroupedCounts` to the whole-line Part
    - In `src/census.ts`, count with `classify(raw, spec.wholeLine.classMap)` and change nothing else in the output fields
    - In `src/feed.ts`, make `queryGroupedCounts` read `spec.wholeLine.field`, with the request and result shape unchanged
    - _Requirements: 6.8_

  - [x] 2.4 Update the example tests in `test/classify.test.ts`
    - Pass a bare map as the second argument (`{}` where a test passed `{ classMap: {} }`)
    - Cover trimming of the four characters, a non-breaking space, `constructor`, `__proto__`, `toString`, `hasOwnProperty`, null map, undefined map, array map and a map value that is not a Class
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9_

  - [x] 2.5 Write property test for text outside the map in `test/classify.property.test.ts`
    - **Property 4: Text outside the map classifies as unknown**
    - Run with the whole-line map and with each side map, including names that exist only on the object prototype
    - **Validates: Requirements 2.5, 2.6, 3.5, 3.7, 11.3**

  - [x] 2.6 Write property test for poisoned non-lead values in `test/classify.property.test.ts`
    - **Property 5: A poisoned non-lead value is unknown**
    - `LEAD` before, `LEAD` after, and two listed keys joined by `/` or `,`, each with no separator and with one space
    - **Validates: Requirements 3.6, 11.4**

  - [x] 2.7 Write property test for malformed inputs in `test/classify.property.test.ts`
    - **Property 6: Malformed inputs are unknown and never throw**
    - Non-strings, whitespace-only text, `Err:508`, `#REF!`, `un?known`, `NA`, the empty text, and bad map arguments
    - **Validates: Requirements 3.3, 3.4, 3.8, 3.9, 11.5**

  - [x] 2.8 Write property test for trimming in `test/classify.property.test.ts`
    - **Property 7: Trimming removes only the four listed characters**
    - Padding of the four characters keeps the class. Padding with a non-breaking space or any other whitespace gives unknown
    - **Validates: Requirements 3.2, 3.6**

  - [x] 2.9 Write example tests for `classifyRecord` in `test/record.test.ts`
    - The exhaustive 100 combinations of a whole-line class (4) and two sides (5 each), asserting `overall` is the most severe declared part with unknown above non-lead
    - An undeclared side is the string `not-published`, and a declared side is a Part_Result
    - A row missing a declared side field gives `raw` null and class unknown, and an overall that would be non-lead becomes unknown
    - A null raw value stays null, and a non-object row throws `TypeError`
    - _Requirements: 4.4, 4.5, 4.6, 4.11, 5.8, 11.6, 12.4, 12.5, 12.6, 12.7_

  - [x] 2.10 Write property test for non-lead overall in `test/record.property.test.ts`
    - **Property 1: Overall is non-lead if and only if every part is non-lead**
    - **Validates: Requirements 5.2, 5.6, 5.7, 11.1**

  - [x] 2.11 Write property test for the most severe part in `test/record.property.test.ts`
    - **Property 2: Overall is the most severe declared part**
    - Also assert `overall` is never milder than the whole-line class
    - **Validates: Requirements 4.7, 4.8, 4.9, 5.1, 5.3, 5.4, 5.5, 5.9**

  - [x] 2.12 Write property test for lead on any side in `test/record.property.test.ts`
    - **Property 3: Lead on any side gives lead**
    - **Validates: Requirements 5.3, 11.2**

  - [x] 2.13 Write property test for the record shape in `test/record.property.test.ts`
    - **Property 8: A record result reports each part from its own map and the row**
    - Include rows that carry an own `__proto__` or `constructor` property
    - **Validates: Requirements 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.10**

  - [x] 2.14 Write property test for non-object rows in `test/record.property.test.ts`
    - **Property 9: A row that is not an object has no class**
    - **Validates: Requirements 4.11**

  - [x] 2.15 Add the omitted-value table to `test/spec.test.ts`
    - One example for each of `UNK`, `NA`, `STL`, `SC`, `EP`, `PU`, `PO`, `CP`, `PCCP`, `RCP` and `BR`, with the reason for the omission written beside it
    - Assert each reads unknown through `classifyRecord` with the Detroit side maps, for both sides
    - Assert the whole-line map and the side maps hold the right classes for the listed keys, and that a value that is in neither list reads unknown
    - _Requirements: 2.4, 2.5, 2.6, 2.7, 12.3_

  - [x] 2.16 Update census tests and add the census property in `test/census.test.ts` and `test/census.property.test.ts`
    - Move both files to the new spec shape
    - **Property 13: The census counts the whole-line value only**
    - Counts equal the sum of group counts under `classify(value, spec.wholeLine.classMap)`, the counts sum to `total`, and the output fields are as before
    - **Validates: Requirements 6.8, 13.6**

  - [x] 2.17 Move the remaining classifier-related tests to the new shape
    - Update `test/overall.property.test.ts` and any other test in `test/` that names a removed field and is not listed in tasks 4.4 to 4.10 (find them with a search and the compiler)
    - Keep each existing run count or higher
    - _Requirements: 11.10_

- [x] 3. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 4. Confirm step, answer builder and feed queries
  - [x] 4.1 Update `src/confirm.ts`
    - `unconfirmed` holds the Feed_Rows themselves
    - `unconfirmedIsMoreSevere(spec, result)` returns false when either list is empty, otherwise compares the lowest `SEVERITY_ORDER` index of `classifyRecord(row, spec).overall` across each list and returns true only when the unconfirmed worst is strictly more severe
    - Stop importing `classify`
    - _Requirements: 6.2, 6.3, 6.4, 6.5, 6.6, 6.7_

  - [x] 4.2 Update `buildAnswer` in `src/answer.ts`
    - Throw on an empty kept list, and throw when the matched address, source name or publisher page is empty or only whitespace (`trim().length > 0`)
    - Classify each kept row with `classifyRecord`, set `class` to the most severe `overall`, choose the first row in Feed order with that class, and take `wholeLine`, `utilitySide` and `homeSide` from that one row only
    - Set `asOf` to the text `date not published`, and carry no other Feed column
    - _Requirements: 6.1, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7_

  - [x] 4.3 Update `src/feed.ts` for `outFields` and the grouped parts query
    - Add private `candidateFields(spec)`: address field, whole-line field, then each declared side field, each once, joined by commas with no spaces
    - Move the grouped request body into a private `groupedStatistics(spec, fields, deps)` used by `queryGroupedCounts` and the new `queryGroupedParts`
    - `queryGroupedParts` returns `groups`, `truncated` (when `exceededTransferLimit` is true), `error` or `failed`, through `guardedJson` only, with one call
    - Keep `f=json`, `returnGeometry=false`, ordering by OBJECTID, the row limit of 6, and the timeout, size cap and redirect refusal unchanged
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 10.2, 10.10_

  - [x] 4.4 Update and extend `test/lookup.test.ts`
    - Move to the new spec and Answer shape
    - Assert the Detroit candidate request sends exactly `outFields=PROPERTYADDRESS,FEDERALCLASSIFICATION,PUBLICMATERIAL,PRIVATEMATERIAL`
    - Assert a `classifyRecord` throw on a kept row or an unconfirmed row gives `source-unavailable` with no class
    - Assert an empty kept list and a blank matched address, source name or page give `source-unavailable` with no class and no partial Answer
    - Keep the recorded Fixtures as they are
    - _Requirements: 6.7, 7.6, 8.7, 12.8, 12.9_

  - [x] 4.5 Write property test for the Answer in `test/lookup.answer.property.test.ts`
    - Move the existing tests to the new shape and keep their run counts or higher
    - **Property 10: The Answer carries the parts of one chosen row**
    - Lists of 1 to 20 rows, exact key list, raw values byte-for-byte equal, null kept as null
    - **Validates: Requirements 6.1, 7.1, 7.2, 7.3, 7.4, 7.5, 7.7, 11.7**

  - [x] 4.6 Write property test for the confirm step in `test/lookup.unconfirmed.property.test.ts`
    - Move the existing tests to the new shape and keep their run counts or higher
    - **Property 11: An unconfirmed row that is more severe blocks the answer**
    - Include the pair of an unconfirmed row with home side `PB` and a confirmed row whose every part is non-lead, which returns `could-not-confirm-unique-match` with no class
    - **Validates: Requirements 6.2, 6.3, 6.4, 6.5, 6.6, 11.8**

  - [x] 4.7 Write property test for classification failures in `test/lookup.failures.property.test.ts`
    - Move the existing tests to the new shape and keep their run counts or higher
    - **Property 12: A failure inside classification gives a named non-answer**
    - **Validates: Requirements 6.7**

  - [x] 4.8 Write property test for the candidate fields in `test/feed.property.test.ts`
    - **Property 14: The candidate query asks for exactly the classifier's fields**
    - Include specs where field names are shared between the address field, the whole-line field and the sides
    - **Validates: Requirements 8.1, 8.2, 8.3**

  - [x] 4.9 Move the other lookup tests to the new shape
    - Update `test/lookup.localmatch.property.test.ts`, `test/privacy.test.ts`, `test/bundle.test.ts`, `test/sample.test.ts`, `test/sample.property.test.ts` and any other file that names a removed field, keeping each existing run count or higher
    - _Requirements: 11.10, 12.8, 12.9_

  - [x] 4.10 Write example tests for the feed queries in `test/feed.test.ts`
    - `queryGroupedParts` sends one request grouped by the three Detroit fields with a count per group
    - A reply with `exceededTransferLimit` true gives `truncated`, an error object gives `error`, and a wrong shape gives `failed` with `bad-shape`
    - A timeout, size cap hit, redirect to another host or the row limit of 6 on the candidate query gives a named non-answer with no class
    - Specs with no side send only the address field and the whole-line field
    - _Requirements: 8.2, 8.4, 8.5, 8.6, 10.2, 10.10_

- [x] 5. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 6. Crosscheck script and scripts
  - [x] 6.1 Create `scripts/crosscheck.ts`
    - Export `summarizeGroups(groups, spec, classifier = classifyRecord)` and `main(argv, io, deps)`, with the same `Io` shape and `isEntryPoint` guard as `scripts/census.ts`, using the Detroit spec
    - One call to `queryGroupedParts`; map outcomes to the fixed failure kinds `feed-error`, `bad-json`, `transport-limit`, `bad-count` and `too-many-groups`
    - Reject more than 1,000 groups, a count that is not a safe integer from 0, a value that is neither text nor null, and a total that is not a safe integer, all before anything is printed
    - On failure print exactly one line `error: <kind>` and return 1, with no value from the reply
    - Take the City_Class from `classifyRecord(values, spec).wholeLine.class` and never call `classify`
    - Print one tab-separated line per group with `JSON.stringify` of each raw value (undeclared side as the bare word `not-published`), our overall class and the count, then the four totals `rows total`, `rows more-severe`, `rows equal`, `rows less-severe`
    - Output is plain ASCII. After `JSON.stringify`, write every character outside printable ASCII (U+0020 to U+007E) as a `\uXXXX` escape, so a bidirectional control such as U+202E in a city value cannot reorder a terminal line
    - Return 1 when the less-severe total is above 0, otherwise 0, and print no address, URL or matched address
    - _Requirements: 6.10, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9, 10.10, 10.11, 10.12, 10.13_

  - [x] 6.2 Add the `crosscheck` scripts
    - In `packages/sources/package.json` add `"crosscheck": "node dist/scripts/crosscheck.js"` and keep the `files` list as it is
    - In the root `package.json` add `"crosscheck": "npm run crosscheck -w @aavi/sources"`
    - _Requirements: 10.1_

  - [x] 6.3 Write property test for crosscheck totals in `test/crosscheck.property.test.ts`
    - **Property 16: Crosscheck totals add up and every group has one line**
    - Lists of up to 1,000 groups, one line per group in order, `more + equal + less` equals `total`, `less` is 0, and an empty list gives four totals of 0 and no group lines
    - **Validates: Requirements 10.3, 10.4, 10.5, 10.12, 10.13**

  - [x] 6.4 Write property test for bad replies in `test/crosscheck.property.test.ts`
    - **Property 17: A bad reply prints one failure line and nothing else**
    - Transport faults, error objects, wrong shapes, bad counts, bad values, truncated replies and more than 1,000 groups, each giving one `error: <kind>` line from the fixed set of five, no value from the reply, and a non-zero code
    - **Validates: Requirements 10.9, 10.10, 10.11**

  - [x] 6.5 Write property test for crosscheck privacy in `test/crosscheck.property.test.ts`
    - **Property 18: Crosscheck output never holds an address or a URL**
    - Include raw values with control characters, and assert they print escaped
    - A generated value holding U+202E, U+2028 or a non-ASCII letter prints only as `\uXXXX` escapes
    - **Validates: Requirements 10.4, 10.8**

  - [x] 6.6 Write example tests in `test/crosscheck.test.ts`
    - One statistics request, grouped by the three Detroit fields
    - A classifier that returns a milder `overall` than the City_Class (through the `classifier` parameter) gives exit code 1 with the table and totals printed
    - Exit code 0 for a normal reply and for an empty reply
    - A null raw value prints the same marker on every line
    - _Requirements: 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.13, 12.7_

  - [x] 6.7 Update `test/scripts.test.ts`
    - Assert both `package.json` files define `crosscheck` with the values from task 6.2
    - Keep the existing checks for the other scripts
    - _Requirements: 10.1_

- [x] 7. Version bump and scan tests
  - [x] 7.1 Move the Package to `0.2.0`
    - Set the version in `packages/sources/package.json` and in the `packages/sources` entry of the root `package-lock.json`, and leave no other version string for that package in either place
    - _Requirements: 9.1_

  - [x] 7.2 Check the version import and update the census stamp tests
    - Confirm `src/version.ts` takes the version from `package.json` through a JSON import, with no file read at run time, and edit it only if it does not
    - Update `test/census.test.ts` and `test/census.property.test.ts` so the stamp equals `0.2.0` and follows `package.json`
    - Assert a missing, empty or whitespace version throws `no-version` before any Network_Call, with zero calls and no output
    - _Requirements: 9.2, 9.3, 13.6_

  - [x] 7.3 Update `test/package.test.ts`
    - The test that expected `0.1.0` expects `0.2.0`
    - Fail with a message naming both versions when `packages/sources/package.json` and the lockfile entry differ
    - _Requirements: 9.1, 9.5_

  - [x] 7.4 Remove `0.1.0` from tests and fixtures
    - Search `test/` and `test/fixtures` for `0.1.0` and change each hit to `0.2.0`, except one test that supplies `0.1.0` as input to show the stamp follows `package.json`
    - Do not re-record any Fixture
    - _Requirements: 9.4, 8.7_

  - [x] 7.5 Extend `test/scan.test.ts`
    - Fail and name each offending file if any file in `src` other than `classify.ts` and `census.ts` contains a call to `classify(`
    - Fail and name each offending file if any file in `scripts` contains a call to `classify(`
    - Fail if any file in `src` imports `node:fs` or `node:path`
    - Fail if a property test file contains a `numRuns:` literal that is not `RUNS` or `RUNS_HEAVY`
    - Fail if any file in `src`, `scripts`, `test` or the Package and root `package.json` holds an em-dash character or a `TODO` comment (build the em-dash from its code point so the test file does not contain it)
    - _Requirements: 6.9, 6.10, 9.2, 11.9, 13.10_

- [x] 8. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 9. Final run and report
  - [x] 9.1 Run the six Done_Commands from the repository root and write the report
    - Run, in order: `npm run build`, `npm test`, `npm run crosscheck`, `npm run lookup -- "2 Woodward Ave, Detroit, MI 48226"`, `npm run census`, `npm pack -w @aavi/sources`
    - Expect `npm run build`, `npm test` and `npm pack -w @aavi/sources` to exit 0, with `npm test` showing 0 failed and 0 skipped tests
    - Expect `npm run crosscheck` to exit 0 with a less-severe total of 0
    - Expect the lookup to print exactly one Answer or one named Non_Answer and exit 0. For an Answer, check it carries both side values, the matched address, the source and `asOf` as `date not published`. For a Non_Answer, check it prints the name and no class, and name it in the report
    - Expect `npm run census` to exit 0 with per-class counts that sum to the total, stamped `0.2.0`
    - Fix any failure at its cause and run the whole list again
    - The final report must hold: the full printed output of each of the six commands (the lookup output showing no street address other than the public building in the command), the number of property tests with each test's name and run count, and the number of credits used as a single number, or "not available" if it cannot be read
    - Confirm no scaffold leftovers, no em-dash and no `TODO` remain
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.8, 13.9, 13.10_

## Notes

- Every task is required, including every property test and example test
- Each task references the requirements it covers
- Each property is its own sub-task and carries its property number and the clauses it checks
- Tasks that edit the same file sit in different waves of the graph below
- Checkpoints ensure incremental validation. From task 1.2 on, `npm test` also type-checks the tests

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.3", "1.4", "1.5", "2.1"] },
    { "id": 3, "tasks": ["1.6", "1.7", "2.2", "2.3", "2.4", "2.5", "2.9", "2.10"] },
    { "id": 4, "tasks": ["2.6", "2.11", "2.15", "2.16", "2.17", "4.1", "4.2", "4.3"] },
    { "id": 5, "tasks": ["2.7", "2.12", "4.4", "4.5", "4.6", "4.7", "4.8", "4.9", "4.10", "6.1"] },
    { "id": 6, "tasks": ["2.8", "2.13", "6.2", "6.3", "6.6"] },
    { "id": 7, "tasks": ["2.14", "6.4", "6.7", "7.1"] },
    { "id": 8, "tasks": ["6.5", "7.2", "7.3"] },
    { "id": 9, "tasks": ["7.4", "7.5"] },
    { "id": 10, "tasks": ["9.1"] }
  ]
}
```
