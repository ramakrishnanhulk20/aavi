# Implementation Plan: source-shapes

## Overview

This plan makes `@aavi/sources` read four shapes of city data with one engine, adds the record date to the answer, adds a spec registry, and brings the census and crosscheck onto the same rule. Only Detroit moves to the new schema. The package version becomes 0.3.0. The language is TypeScript in strict mode, and every change stays inside `packages/sources`, except the steering amendment in task 7.5, the lockfile entry in task 8.3 and the packed file from task 10.1, which sit at the repository root.

The order follows the dependencies. Source code comes first: types and the validator, the classifier, the where builder, the feed and the date helper, then the answer, the census, the registry and Detroit's new spec. Then task 8.5 moves the test imports in a wave of its own. Every test task runs after that, each after the source task it tests. The crosscheck, the lookup wiring and the version bump follow.

Build state, in order:

- Changing the types in task 1.1 breaks every module that still uses the old shapes. `npm run build` runs `tsc` over `src` and `scripts`, so it stays red until `src/census.ts` (6.1), `src/index.ts` and `src/specs.ts` (7.1), `scripts/crosscheck.ts` (7.2) and the other moved modules compile. The build checkpoint (task 5) is scheduled after all of them and after 4.13 and 4.14, even though 6.1, 7.1, 7.2 and 8.1 are listed below it.
- `src/spec.ts` no longer exports `detroitSpec` after task 1.2. Seventeen test files still import it from `../src/spec.js`. The registry in task 7.1 and Detroit's new schema in task 8.1 run in the wave right after 1.2 and its wave-mates. Task 8.5 then moves those imports, alone in the next wave. No test file is written before 8.5, except `test/helpers/generators.ts` (1.3) and `test/specs.test.ts` (8.1), and neither imports from `src/spec.js`.
- From the wave after 8.5, every test file can run. Each test task runs its own files with `npx vitest run <file>` and is done only when they pass. The type-checked `npm test` runs at the checkpoints only. The test checkpoint (task 3) runs the classifier and spec test files by name. The final test checkpoint (task 9) runs everything.

Rules that apply to every task:

- Every test task is required. No task is optional.
- Every task has a `Files:` line that lists every file it writes. Paths are relative to `packages/sources`, except the three marked "(repo root)". No two tasks in the same wave write the same file, and the dependency graph at the end is built from these lines.
- No task writes a test file before task 8.5 has run, except 1.3 (`test/helpers/generators.ts`) and 8.1 (`test/specs.test.ts`). Neither imports from `src/spec.js`. Each test task also runs after the source task it tests.
- Every test task ends by running its own file or files with `npx vitest run <file>` from `packages/sources`, and is done only when that run passes. The type-checked `npm test` is left to the checkpoints. Tasks 1.3 (a helper with no tests of its own) and 8.5 (an import move that leaves files red until their own tasks) are the two exceptions.
- Every property test uses `numRuns: RUNS_HEAVY` from `test/helpers/propertyConfig.ts` and carries the comment `Feature: source-shapes, Property <n>: <text>`. Each property is one `fc.assert`.
- Every new test file opens with a comment of at most 3 lines that says what the file does not cover.
- Date work lives in `src/asof.ts` only. `lookup.ts`, `confirm.ts` and `answer.ts` contain no `Date`. `src/asof.ts` never reads the clock.
- No string literal in `src/` or `scripts/` contains the word "safe" in any form. Use "whole number" instead.
- Recorded fixtures in `test/fixtures` are not edited, and `record-fixtures.ts` is not run. No family home address is written to any file.
- No git command is run by any task.

## Tasks

- [x] 1. Types and the spec validator
  - Files: none of its own. Its sub-tasks list their files.

  - [x] 1.1 Add the new types and `src/parts.ts`
    - In `src/types.ts`, add `Part`, `Side`, `AsOfSpec`, `AddressPattern`, `AsOf`, `PartResult`, `SideRecord`, `SideResult` and `ClassifiedRecord`, and rewrite `SourceSpec` as in the design (`addressPattern`, optional `exclude`, `asOf`, optional `wholeLine`, optional `utilitySide` and `homeSide`). Remove `excludeField` and `excludeValue`.
    - Rename `RecordResult` to `ClassifiedRecord`. Grow `Answer` with `base`, the new side shapes and `asOf: AsOf`. Grow `Census` with `basis` and `CensusErrorKind` with `too-many-groups`.
    - Create `src/parts.ts` with `declaredParts(spec)`: every declared field in the one fixed order (wholeLine, utility official, utility raise-only, home official, home raise-only).
    - Files: `src/types.ts`, `src/parts.ts`
    - _Requirements: 1.1, 1.5, 1.6, 4.1, 4.2, 4.4, 4.9, 6.1, 7.4, 8.3, 9.5_

  - [x] 1.2 Rewrite the validator in `src/spec.ts`
    - Implement `assertValidSpec`, `parseSpec` and `SpecError` with the field path, using the fixed validation order in the design. Report the first failure only, with a path in dot and bracket notation.
    - Enforce required fields, `addressPattern` of exactly `prefix` or `spaced`, the `exclude` shape, the three `asOf` shapes with no extra field, the side rules (1 to 20 raise-only Parts), the missing `official` rule when there is no `wholeLine`, case-sensitive duplicate field names across all paths, class map values, unknown fields, and rejection of `excludeField` and `excludeValue`.
    - Keep the `https` checks, the 2048-character cap and no network call. Remove the JSON import and `detroitSpec` from this file. Error text holds paths and fixed conditions only, and never the word "safe".
    - After this task, seventeen test files that import `detroitSpec` from `../src/spec.js` cannot compile. Task 7.1 adds the registry and task 8.1 moves Detroit's JSON, both in the wave after this one. Task 8.5 then moves the imports, alone in the wave after that. This task does not touch those test files.
    - Files: `src/spec.ts`
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10, 1.11, 1.12, 1.13_

  - [x] 1.3 Rebuild the `sourceSpec` generator in `test/helpers/generators.ts`
    - Generate specs for the new schema: `addressPattern`, optional `exclude`, `asOf`, optional `wholeLine`, sides with `official` and `raiseOnly`, and distinct field names.
    - Export the shared option lists (the five whole-line options, the official options, the raise-only options) that the exhaustive test and the overall properties both use. No other task writes this file.
    - This file imports types only and nothing from `src/spec.js`, so it may be written before task 8.5. It has no tests of its own to run.
    - Files: `test/helpers/generators.ts`
    - _Requirements: 1.1, 12.1, 12.6, 12.12_

  - [x] 1.4 Write validator example tests in `test/spec.test.ts`
    - One test per rejection rule in Requirement 1, each spec broken only in that rule. Assert the spec is rejected and the error text contains the offending path.
    - Cover `excludeField` and `excludeValue`, a missing `homeSide.official`, a repeated field, a bad class map value such as `utilitySide.raiseOnly[1].classMap.PB`, an extra `asOf` field, and an empty or 21-item `raiseOnly`.
    - Files: `test/spec.test.ts`
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10, 1.11, 1.12, 1.13, 12.11, 12.15_
    - Run `npx vitest run test/spec.test.ts` from `packages/sources`. The task is done only when that file passes.

  - [x] 1.5 Write property test for the spec round trip
    - **Property 16: Spec round trip**
    - Put it in `test/spec.property.test.ts`. Parse, serialize and parse again gives a deeply equal spec.
    - Files: `test/spec.property.test.ts`
    - **Validates: Requirements 12.12**
    - Run `npx vitest run test/spec.property.test.ts` from `packages/sources`. The task is done only when that file passes.

  - [x] 1.6 Write property test for spec consistency
    - **Property 17: An accepted spec is internally consistent**
    - Same file as 1.5, so it runs in a later wave. Accepted specs have distinct field names and valid class map values. A spec with one repeated field is rejected with an error naming the field and the paths of its first two uses.
    - Files: `test/spec.property.test.ts`
    - **Validates: Requirements 1.8, 1.9, 1.11**
    - Run `npx vitest run test/spec.property.test.ts` from `packages/sources`. The task is done only when that file passes.

- [x] 2. The reader and `classifyRecord`
  - Files: none of its own. Its sub-tasks list their files.

  - [x] 2.1 Rewrite `src/classify.ts`
    - Add the private `readValue(raw, classMap)` exactly as in the design: trim only space, tab, CR and LF, own keys only, whole numbers by decimal text, negative zero and every other type give `unknown`, a bad class map gives `unknown` for every input, everything wrapped in `try`. `classify` becomes a thin public wrapper.
    - Add `classifyRecord(row, spec)` returning `overall`, `base`, `wholeLine`, `utilitySide` and `homeSide` with the raise rule applied once, the display class for each side, and `not-published` for undeclared parts. Throw a fixed-text error for a non-object row, and throw when no official part exists or a side official is missing without a `wholeLine`.
    - Add `recordDateValue(row, spec)` and keep `overallClass` and `SEVERITY_ORDER`. Keep `classify.ts` free of any import other than types.
    - Files: `src/classify.ts`
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 2.10, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10, 3.11, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9, 4.10, 4.11_

  - [x] 2.2 Write property test for whole-value reading
    - **Property 7: A value reads a class only as a whole value**
    - Put it in `test/reader.property.test.ts`. Include the fixed examples `2.5`, `NaN`, `Infinity`, `-0`, `true` and `"2.0"` against a map with only `"2"`, and the `constructor` and `__proto__` own-key rule.
    - Files: `test/reader.property.test.ts`
    - **Validates: Requirements 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.9, 12.7**
    - Run `npx vitest run test/reader.property.test.ts` from `packages/sources`. The task is done only when that file passes.

  - [x] 2.3 Write property test for non-lead from a listed value
    - **Property 8: Non-lead only from a listed value**
    - Same file as 2.2, so it runs in a later wave. Include `Err:508`, `#REF!`, `un?known`, a value ending in a newline, and every listed non-lead value with `LEAD` added before, after or inside it.
    - Files: `test/reader.property.test.ts`
    - **Validates: Requirements 2.1, 2.6, 12.7**
    - Run `npx vitest run test/reader.property.test.ts` from `packages/sources`. The task is done only when that file passes.

  - [x] 2.4 Write property test for reading that fails closed
    - **Property 9: Reading fails closed**
    - Same file as 2.2, so it runs after 2.3. Cover a class map that is not a plain object, a class map with a non-Class value, a throwing getter, and inputs left unchanged.
    - Files: `test/reader.property.test.ts`
    - **Validates: Requirements 2.7, 2.8, 2.10**
    - Run `npx vitest run test/reader.property.test.ts` from `packages/sources`. The task is done only when that file passes.

  - [x] 2.5 Write property test for the base and the never-milder rule
    - **Property 1: Base is the most severe official class and the answer is never milder**
    - Put it in `test/overall.property.test.ts`, rewritten for the new shapes, using the shared option lists. Tasks 2.5 to 2.10 all write this file, so each runs in its own wave.
    - Files: `test/overall.property.test.ts`
    - **Validates: Requirements 3.1, 3.6, 12.1**
    - Run `npx vitest run test/overall.property.test.ts` from `packages/sources`. The task is done only when that file passes.

  - [x] 2.6 Write property test for raise-only lead
    - **Property 2: A raise-only lead makes the answer lead**
    - Same file as 2.5, runs after it.
    - Files: `test/overall.property.test.ts`
    - **Validates: Requirements 3.2, 12.2**
    - Run `npx vitest run test/overall.property.test.ts` from `packages/sources`. The task is done only when that file passes.

  - [x] 2.7 Write property test for raise-only galvanized
    - **Property 3: A raise-only galvanized value raises only an unknown base**
    - Same file as 2.5, runs after 2.6.
    - Files: `test/overall.property.test.ts`
    - **Validates: Requirements 3.3, 3.4, 12.3**
    - Run `npx vitest run test/overall.property.test.ts` from `packages/sources`. The task is done only when that file passes.

  - [x] 2.8 Write property test for other raise-only values
    - **Property 4: Other raise-only values change nothing**
    - Same file as 2.5, runs after 2.7. Generate non-lead values, unknown values, blanks, unlisted text, malformed text, null and numbers that are not keys.
    - Files: `test/overall.property.test.ts`
    - **Validates: Requirements 3.5, 12.4**
    - Run `npx vitest run test/overall.property.test.ts` from `packages/sources`. The task is done only when that file passes.

  - [x] 2.9 Write property test for specs without a whole-line class
    - **Property 5: Without a whole-line class, non-lead needs both side officials non-lead**
    - Same file as 2.5, runs after 2.8.
    - Files: `test/overall.property.test.ts`
    - **Validates: Requirements 3.7, 12.5**
    - Run `npx vitest run test/overall.property.test.ts` from `packages/sources`. The task is done only when that file passes.

  - [x] 2.10 Write property test for side display classes and undeclared sides
    - **Property 6: Side display classes never feed the base, and an undeclared side is not counted**
    - Same file as 2.5, runs after 2.9. `base` never moves when a raise-only side changes. `overall` moves only by the raise rule.
    - Files: `test/overall.property.test.ts`
    - **Validates: Requirements 3.8, 4.7, 4.8**
    - Run `npx vitest run test/overall.property.test.ts` from `packages/sources`. The task is done only when that file passes.

  - [x] 2.11 Write the exhaustive combination test
    - Create `test/overall.exhaustive.test.ts`. Run every combination of whole-line option, each side's official option and each side's raise-only option from the shared lists in `test/helpers/generators.ts` (read only). Use an independent oracle written from the requirement text. Assert the number of combinations run equals the product of the option counts.
    - A combination with no `wholeLine` and a missing side official must be refused by both the validator and `classifyRecord`. A side with neither official nor raise-only is undeclared.
    - Files: `test/overall.exhaustive.test.ts`
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 12.6, 12.15_
    - Run `npx vitest run test/overall.exhaustive.test.ts` from `packages/sources`. The task is done only when that file passes.

  - [x] 2.12 Update `test/classify.property.test.ts` and `test/classify.test.ts`
    - Move both files to `readValue` behavior and the `ClassifiedRecord` shape, at the run counts they have now or higher.
    - **Property 10: The classified record has one shape and keeps the city's words**
    - Assert exactly the five fields, raw values untouched with `null` for a missing property, parts in spec order with the official part first, repeatable results, unmodified inputs, and one fixed error text for any non-object row.
    - Files: `test/classify.property.test.ts`, `test/classify.test.ts`
    - **Validates: Requirements 3.9, 3.10, 4.1, 4.2, 4.3, 4.4, 4.5, 4.9, 4.10, 4.11, 12.13**
    - Run `npx vitest run test/classify.property.test.ts test/classify.test.ts` from `packages/sources`. The task is done only when both files pass.

- [x] 3. Checkpoint - Ensure the classifier tests pass
  - Run `npx vitest run test/reader.property.test.ts test/overall.property.test.ts test/overall.exhaustive.test.ts test/classify.property.test.ts test/classify.test.ts test/spec.test.ts test/spec.property.test.ts` from `packages/sources`. No file in this list is blocked by the `detroitSpec` import any more, because task 8.5 has run. All seven files must pass. Ask the user if questions arise.
  - Files: none.

- [x] 4. Where builder, feed, answer and the record date
  - Files: none of its own. Its sub-tasks list their files.

  - [x] 4.1 Update `src/where.ts`
    - `buildCandidateWhere(spec, key)` builds the `prefix` and `spaced` patterns, adds every `%` itself after `quoteLiteral` accepts the text, and returns `null` when any quoting is refused. Add the `exclude` clause `AND (field IS NULL OR field <> 'value')` only when declared.
    - Add `buildExclusionClause(spec)`, which returns `'1=1'` without `exclude` and `null` when quoting refuses. Point `src/sample.ts` at it.
    - Files: `src/where.ts`, `src/sample.ts`
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7_

  - [x] 4.2 Write property test for address patterns
    - **Property 11: Address patterns have the stated shape**
    - Put it in `test/where.property.test.ts`. Cover both patterns, with and without `exclude`, and the rule that the only `%` characters are the ones the builder writes.
    - Files: `test/where.property.test.ts`
    - **Validates: Requirements 5.1, 5.2, 5.3, 5.5, 5.6**
    - Run `npx vitest run test/where.property.test.ts` from `packages/sources`. The task is done only when that file passes.

  - [x] 4.3 Write property test for refused text
    - **Property 12: Refused text builds no query**
    - Same file as 4.2, so it runs in a later wave. Cover a refused number, street part and exclusion value for both patterns.
    - Files: `test/where.property.test.ts`
    - **Validates: Requirements 5.4, 12.8**
    - Run `npx vitest run test/where.property.test.ts` from `packages/sources`. The task is done only when that file passes.

  - [x] 4.4 Write example tests in `test/where.test.ts`
    - Update the existing examples to the new spec shape. Add one example for `spaced`, one with `exclude` and one without, and one where `quoteLiteral` refuses `%` and `_`.
    - Files: `test/where.test.ts`
    - _Requirements: 5.1, 5.2, 5.4, 5.5, 5.6, 12.8_
    - Run `npx vitest run test/where.test.ts` from `packages/sources`. The task is done only when that file passes.

  - [x] 4.5 Update `src/feed.ts`
    - Build `outFields` from `declaredParts` plus the `row-field` date field, each field once and no field outside the spec. Detroit must send `PROPERTYADDRESS,FEDERALCLASSIFICATION,PUBLICMATERIAL,PRIVATEMATERIAL`.
    - Add `MAX_GROUPS` (1000) and `queryPartGroups` (grouped by every declared field, `outStatistics` count, no `resultRecordCount`, `truncated` when `exceededTransferLimit` is true or more than `MAX_GROUPS` groups come back).
    - Change `queryGroupedCounts` (the whole-line grouped query) to return `truncated` under the same two conditions, with the same constant. It keeps sending no `resultRecordCount`. This is what lets the whole-line census refuse a cut-short list (C21).
    - Add `queryLayerEditDate` reading `editingInfo.dataLastEditDate` from `${endpoint}?f=json`. Every call goes through `guardedJson`.
    - Files: `src/feed.ts`
    - _Requirements: 5.8, 5.9, 5.10, 5.11, 7.2, 7.3, 7.9, 8.9, 9.1, 9.5, 13.4, 13.5_

  - [x] 4.6 Write property test for candidate fields
    - **Property 13: Candidate fields are exactly the declared fields**
    - Put it in `test/feed.property.test.ts`.
    - Files: `test/feed.property.test.ts`
    - **Validates: Requirements 5.8, 5.9**
    - Run `npx vitest run test/feed.property.test.ts` from `packages/sources`. The task is done only when that file passes.

  - [x] 4.7 Write example tests in `test/feed.test.ts`
    - Keep the exact Detroit `outFields=PROPERTYADDRESS,FEDERALCLASSIFICATION,PUBLICMATERIAL,PRIVATEMATERIAL` test. Add: six rows is incomplete, `exceededTransferLimit` is incomplete, the grouped query URL has no `resultRecordCount`, and the layer read URL.
    - Add truncation examples for `queryGroupedCounts`: `exceededTransferLimit` true gives `truncated`, 1001 groups gives `truncated`, 1000 groups does not, and the URL has no `resultRecordCount`. Add the same two truncation cases for `queryPartGroups`.
    - Files: `test/feed.test.ts`
    - _Requirements: 5.10, 5.11, 8.9, 9.1, 9.5, 12.10, 12.14, 12.15_
    - Run `npx vitest run test/feed.test.ts` from `packages/sources`. The task is done only when that file passes.

  - [x] 4.8 Create `src/asof.ts`
    - Export `DATE_MIN` (946684800000), `DATE_MAX` (4102444800000), `asOfFromEpoch(value, basis)` and `layerEditAsOf(spec, deps)`. A whole number in range, both ends included, gives `{ date, basis }` with the UTC day from `toISOString().slice(0, 10)`. Anything else gives `date unavailable`.
    - `layerEditAsOf` has its own `try/catch`, never throws, and maps every failure, wrong shape, missing field and out-of-range value to `date unavailable`. Neither function reads `deps.now` or the clock.
    - Files: `src/asof.ts`
    - _Requirements: 7.1, 7.2, 7.3, 7.5, 7.6, 7.7, 7.10_

  - [x] 4.9 Write property test for dates
    - **Property 15: Dates are UTC days or unavailable**
    - Put it in `test/asof.property.test.ts`. Probe both bounds, one millisecond outside each, UTC midnight, fractions, text, null and `NaN`.
    - Files: `test/asof.property.test.ts`
    - **Validates: Requirements 7.1, 7.2, 7.5, 7.10**
    - Run `npx vitest run test/asof.property.test.ts` from `packages/sources`. The task is done only when that file passes.

  - [x] 4.10 Write example tests in `test/asof.test.ts`
    - Runs after 4.11 and 4.13, because it tests the layer read as the lookup makes it. For each As_Of_Kind with the fake transport: success, a failed layer read, a timeout, an oversize body, a malformed date and a missing field. The last five give `date unavailable` and no date value.
    - Assert one layer read per answer, no layer read on a non-answer, and that a sentinel `deps.now` never appears in the result.
    - Files: `test/asof.test.ts`
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.9, 7.11, 12.9, 12.15_
    - Run `npx vitest run test/asof.test.ts` from `packages/sources`. The task is done only when that file passes.

  - [x] 4.11 Update `src/answer.ts`
    - `buildAnswer` classifies every kept row with `classifyRecord`, takes the first row in Feed order with the worst `overall`, and returns `class`, `base`, `wholeLine`, `utilitySide`, `homeSide`, `recordCount`, the source name, the publisher page and `asOf`, all from the chosen row. `row-field` uses `asOfFromEpoch`, `none` gives `date not published`, and `layer-edit` gives the `date unavailable` placeholder for `lookup` to replace.
    - Throw when a row cannot be classified or no row carries the worst class. No `Date` appears in this file. The answer carries nothing about neighbours.
    - Files: `src/answer.ts`
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 7.1, 7.4, 7.5, 7.7, 7.8_

  - [x] 4.12 Write property test for the chosen row
    - **Property 14: The answer is one chosen row**
    - Put it in `test/answer.property.test.ts`. Assert the worst `overall`, first row in Feed order, `recordCount`, that `base`, the sides and the `row-field` date come from the chosen row, and that an unclassifiable row makes the builder throw.
    - Files: `test/answer.property.test.ts`
    - **Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.5, 7.8**
    - Run `npx vitest run test/answer.property.test.ts` from `packages/sources`. The task is done only when that file passes.

  - [x] 4.13 Wire the layer read into `src/lookup.ts` and adapt `src/confirm.ts`
    - After `buildAnswer`, return the answer unchanged unless `asOf.kind` is `layer-edit`. For `layer-edit`, replace `asOf` with `await layerEditAsOf(spec, deps)`. The layer read happens only when there is an answer, and its failure cannot reach the outer `catch`.
    - Keep every non-answer exit as it is. In `confirm.ts`, use `classifyRecord` for the unconfirmed-row severity check (6.7, 6.8), leave address matching alone, and add no `Date`. Use the new `outFields` and where builder.
    - Files: `src/lookup.ts`, `src/confirm.ts`
    - _Requirements: 6.7, 6.8, 7.3, 7.6, 7.11, 13.5_

  - [x] 4.14 Write property test for failures and update the lookup tests
    - **Property 22: A failure is a non-answer with no class**
    - Update `test/lookup.failures.property.test.ts`: a non-answer carries only `state`, and a failed layer read keeps the answer with `asOf` set to `date unavailable`. Update `test/lookup.test.ts`, `test/lookup.answer.property.test.ts`, `test/lookup.localmatch.property.test.ts` and `test/lookup.unconfirmed.property.test.ts` to the new `Answer`, at the run counts they have now or higher.
    - Files: `test/lookup.failures.property.test.ts`, `test/lookup.test.ts`, `test/lookup.answer.property.test.ts`, `test/lookup.localmatch.property.test.ts`, `test/lookup.unconfirmed.property.test.ts`
    - **Validates: Requirements 6.4, 6.5, 6.7, 6.8, 7.6, 12.13, 13.5**
    - Run `npx vitest run test/lookup.failures.property.test.ts test/lookup.test.ts test/lookup.answer.property.test.ts test/lookup.localmatch.property.test.ts test/lookup.unconfirmed.property.test.ts` from `packages/sources`. The task is done only when all five files pass.

  - [x] 4.15 Update `test/scan.test.ts` for the new files
    - Add `asof.ts`, `parts.ts` and `specs.ts` to the scanned set. Keep the rules: no `Date` in `lookup.ts`, `confirm.ts` and `answer.ts`, no "safe" in string literals, `classify(` called only in `classify.ts` and `census.ts`, and every `numRuns` equal to `RUNS_HEAVY`.
    - Add the clock rule for `src/asof.ts`, the one file allowed a `Date`: it must contain no `Date.now`, no `new Date()` with empty parentheses, and no read of `deps.now`, so it can never read the clock (C5).
    - Runs after every source task and after the last property test file is written (2.10), because the scan reads all of `src/`, `scripts/` and `test/`.
    - Files: `test/scan.test.ts`
    - _Requirements: 7.7, 3.11, 12.13, 13.4_
    - Run `npx vitest run test/scan.test.ts` from `packages/sources`. The task is done only when that file passes.

- [x] 5. Checkpoint - Ensure the build compiles
  - Run `npm run build` from the repository root. It must exit 0 with 0 TypeScript errors over `src` and `scripts`. This follows 4.13 and 4.14, and also needs the modules moved by 6.1 (`src/census.ts`), 7.1 (`src/specs.ts`, `src/index.ts`), 7.2 (`scripts/crosscheck.ts`) and 8.1 (`sources/detroit.json`), which run in earlier waves even though they are listed below. Do not run `npm test` here. The type-checked suite runs at checkpoint 9. Ask the user if questions arise.
  - Files: none.

- [x] 6. Census
  - Files: none of its own. Its sub-tasks list their files.

  - [x] 6.1 Update `src/census.ts`
    - Whole-line branch: group by the whole-line field only through `queryGroupedCounts`, `basis` is `city class`. When it returns `truncated` (`exceededTransferLimit` true or more than 1000 groups), throw `too-many-groups` and return no counts.
    - Side-only branch: use `queryPartGroups`, throw `too-many-groups` on truncation, `bad-count` for a bad count or sum, `bad-json` for a raw value that is not a string, a whole number or null. Classify each group with `classifyRecord`, `basis` is `combined sides`, and `rawCounts` keys are the JSON array of raw values in declared order.
    - Keep `no-version` before any call and `bad-spec` through `assertValidSpec`. The `CensusError` message is the kind only. The Census carries the package version.
    - Files: `src/census.ts`
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9_

  - [x] 6.2 Write property test for whole-line census counts
    - **Property 18: Whole-line census counts add up**
    - Update `test/census.property.test.ts` and `test/census.test.ts`. Compare `version` with the version read from `package.json` here. The literal `0.3.0` is asserted in task 8.3.
    - Assert both `too-many-groups` triggers on the whole-line path in `test/census.test.ts`: `exceededTransferLimit` true, and more than 1000 groups. Each gives no counts and an error whose message equals the kind.
    - Files: `test/census.property.test.ts`, `test/census.test.ts`
    - **Validates: Requirements 8.1, 8.2, 8.3, 8.4, 8.5, 8.7, 8.8, 8.9, 12.10**
    - Run `npx vitest run test/census.property.test.ts test/census.test.ts` from `packages/sources`. The task is done only when both files pass.

  - [x] 6.3 Write property test for side-only census counts
    - **Property 19: Side-only census follows the lookup rule**
    - Put it in `test/census.sides.test.ts`. Derive the no-whole-line spec in the test folder from Detroit's endpoint and fields with the sides declared as `official`. Generate reply bodies at run time. Type no fixture by hand. Compare `version` with the version read from `package.json`, so task 8.3 has nothing to change in this file.
    - Files: `test/census.sides.test.ts`
    - **Validates: Requirements 9.2, 9.3, 9.4, 9.8**
    - Run `npx vitest run test/census.sides.test.ts` from `packages/sources`. The task is done only when that file passes.

  - [x] 6.4 Write property test for bad grouped replies
    - **Property 20: A bad grouped reply gives a named error and no counts**
    - Same file as 6.3, so it runs in a later wave. The property covers both paths: the whole-line spec and the derived side-only spec. Error message equals the kind.
    - Files: `test/census.sides.test.ts`
    - **Validates: Requirements 8.7, 8.9, 9.5, 9.6, 9.7, 9.9**
    - Run `npx vitest run test/census.sides.test.ts` from `packages/sources`. The task is done only when that file passes.

  - [x] 6.5 Write example tests for the side-only census
    - Same file as 6.3, runs after 6.4. Assert the exact grouped query sent, the `basis` value, the exact set of `rawCounts` keys, one query per run, and a `too-many-groups` result for each of two triggers (`exceededTransferLimit` true, and more than 1000 groups) on the side-only path. Repeat both triggers on the whole-line path, with the same result and no counts.
    - Files: `test/census.sides.test.ts`
    - _Requirements: 8.9, 9.1, 9.3, 9.4, 9.5, 12.10, 12.15_
    - Run `npx vitest run test/census.sides.test.ts` from `packages/sources`. The task is done only when that file passes.

- [x] 7. Registry and crosscheck
  - Files: none of its own. Its sub-tasks list their files.

  - [x] 7.1 Create `src/specs.ts` and update `src/index.ts`
    - Import `sources/detroit.json` with a static JSON import, validate it with `assertValidSpec`, check `spec.key` equals the registered name, and expose `specs` as a `Map`, `specFor(key)` (undefined for unknown, non-string or inherited keys) and `detroitSpec`. A broken bundled spec throws at import.
    - Update `src/index.ts` to export the values and types listed in the design, including `classifyRecord`, `specs`, `specFor`, `parseSpec`, `SpecError` and `CensusBasis`. This task does not touch any test file. The test import move is task 8.5.
    - Runs in the wave right after 1.2, together with 8.1. Both are source-side work and neither needs the other.
    - Files: `src/specs.ts`, `src/index.ts`
    - _Requirements: 10.1, 10.2, 13.2, 13.3_

  - [x] 7.2 Update `scripts/crosscheck.ts`
    - Take the spec from `specFor(argv[0] ?? "detroit")`. An unknown key prints `error: unknown-source`, exits 1 and makes no network call. Use `queryPartGroups`, print `error: too-many-groups` on truncation with no totals, and print `error: <kind>` for any other failure.
    - With a `wholeLine`: three row totals (more, equal, less severe), exit 1 when less severe is above 0. Without it: one total per overall class, exit 0. Print one line per group with ASCII-escaped raw values. Import from `../src/index.js` only.
    - Files: `scripts/crosscheck.ts`
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9_

  - [x] 7.3 Write property test for crosscheck totals
    - **Property 21: Crosscheck totals add up and the rule is never milder**
    - Put it in `test/crosscheck.property.test.ts`, updated to the new spec shape. Also assert printable ASCII only in printed raw values.
    - Files: `test/crosscheck.property.test.ts`
    - **Validates: Requirements 10.3, 10.4, 10.5, 10.9**
    - Run `npx vitest run test/crosscheck.property.test.ts` from `packages/sources`. The task is done only when that file passes.

  - [x] 7.4 Write example tests in `test/crosscheck.test.ts`
    - An unknown key (including an empty one) makes zero requests and prints `error: unknown-source`. Truncation prints `error: too-many-groups` and no totals. Failure kinds print the kind only. A side-only spec prints per-class totals and exits 0.
    - Files: `test/crosscheck.test.ts`
    - _Requirements: 10.1, 10.2, 10.5, 10.7, 10.8, 12.15_
    - Run `npx vitest run test/crosscheck.test.ts` from `packages/sources`. The task is done only when that file passes.

  - [x] 7.5 Amend the structure steering file
    - Amend `.kiro/steering/structure.md` so it says that adding a city means its JSON file, its fixtures, and one import line plus one entry in `src/specs.ts`, and that the scan test fails if a file in `sources/` is missing from the registry. Replace the older line that says adding a city touches nothing else. Follow the writing rules: plain English, short sentences, no em-dashes.
    - Files: `.kiro/steering/structure.md` (repo root)
    - _Requirements: 10.2, 13.2_

- [x] 8. Detroit's spec, the test import move and the version bump
  - Files: none of its own. Its sub-tasks list their files.

  - [x] 8.1 Move `sources/detroit.json` to the new schema
    - Before editing the JSON, create `test/specs.test.ts` holding the class maps of the 0.2.0 file as expected values, copied entry by entry. Task 8.2 adds the rest of that file's tests.
    - Then set `addressPattern` to `prefix`, `exclude` to `{ "field": "SERVICETYPE", "value": "Fire Line" }`, `asOf` to `{ "kind": "none" }`, `wholeLine` on `FEDERALCLASSIFICATION`, `utilitySide` as `raiseOnly` of `PUBLICMATERIAL`, and `homeSide` as `raiseOnly` of `PRIVATEMATERIAL`. Copy every class map entry unchanged and keep the other fields as they are. Touch no fixture.
    - Runs in the same wave as 7.1, so `test/specs.test.ts` must not import `src/specs.ts` or `src/spec.ts`. In this task the file reads `sources/detroit.json` on its own, with `readFileSync` and `PACKAGE_FOLDER` from `test/helpers/packageFolder.ts`, and compares each class map in it with the recorded 0.2.0 maps. The file must pass when run alone.
    - Files: `sources/detroit.json`, `test/specs.test.ts`
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5_
    - Run `npx vitest run test/specs.test.ts` from `packages/sources`. The task is done only when that file passes.

  - [x] 8.2 Write tests for the registry and the Detroit spec in `test/specs.test.ts`
    - The registry holds `detroit`. `specFor` returns `undefined` for `constructor`, `__proto__`, the empty string and non-string keys. The files in `sources/` match the registry keys, and each key matches its filename.
    - Compare Detroit's class maps entry by entry with the 0.2.0 maps that 8.1 recorded in this file. Assert the `exclude`, `addressPattern` and `asOf` values, and that the candidate query still sends exactly `PROPERTYADDRESS,FEDERALCLASSIFICATION,PUBLICMATERIAL,PRIVATEMATERIAL`. Import from `../src/specs.js` directly.
    - Files: `test/specs.test.ts`
    - _Requirements: 10.2, 11.1, 11.2, 11.3, 11.4, 11.5, 12.14, 12.15_
    - Run `npx vitest run test/specs.test.ts` from `packages/sources`. The task is done only when that file passes.

  - [x] 8.3 Bump the version to 0.3.0
    - Set `version` to `0.3.0` in `packages/sources/package.json`, update the root lockfile entry for the workspace, and keep `dependencies` empty. Confirm `src/version.ts` still throws on a missing or blank version and never returns a default (read only, no edit expected).
    - Update `test/package.test.ts`, `test/bundle.test.ts`, `test/census.test.ts` and `test/census.property.test.ts` to expect `0.3.0` as a literal. The bundle test must still export `detroitSpec` and stamp the `package.json` version. This task runs after 8.5 and after 6.2 has written the two census test files, in a wave that no other writer of those four test files shares.
    - Files: `package.json`, `package-lock.json` (repo root), `test/package.test.ts`, `test/bundle.test.ts`, `test/census.test.ts`, `test/census.property.test.ts`
    - _Requirements: 8.5, 8.6, 13.1, 13.3, 13.6_
    - Run `npx vitest run test/package.test.ts test/bundle.test.ts test/census.test.ts test/census.property.test.ts` from `packages/sources`. The task is done only when all four files pass.

  - [x] 8.4 Add the registry check to `test/scan.test.ts`
    - Compare the listing of `sources/` with the registry keys, so a spec file missing from `src/specs.ts` fails the suite. Keep every existing scan rule, including the `src/asof.ts` clock rule from 4.15.
    - Files: `test/scan.test.ts`
    - _Requirements: 13.2, 13.4_
    - Run `npx vitest run test/scan.test.ts` from `packages/sources`. The task is done only when that file passes.

  - [x] 8.5 Move the `detroitSpec` imports in the tests to `../src/specs.js`
    - Runs after 7.1 (the registry) and 8.1 (Detroit's new schema), alone in the next wave, so no other task writes any file at the same time. Every task that writes a test file runs after this one, except 1.3 and 8.1. Change every test import of `detroitSpec` from `../src/spec.js` to `../src/specs.js`. Where an import line also names `SpecError`, `assertValidSpec` or `parseSpec` (`test/spec.test.ts`), keep those names on `../src/spec.js` and move only `detroitSpec`. Make no other change.
    - This task runs no test. Several of these files still use old shapes and turn green only when their own task rewrites them in a later wave.
    - Files: `test/where.property.test.ts`, `test/census.test.ts`, `test/crosscheck.test.ts`, `test/quote.test.ts`, `test/census.property.test.ts`, `test/crosscheck.property.test.ts`, `test/spec.test.ts`, `test/overall.property.test.ts`, `test/lookup.failures.property.test.ts`, `test/classify.test.ts`, `test/package.test.ts`, `test/classify.property.test.ts`, `test/feed.test.ts`, `test/scripts.test.ts`, `test/lookup.answer.property.test.ts`, `test/record.test.ts`, `test/sample.test.ts`
    - _Requirements: 10.2, 13.2_

- [x] 9. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise. Run `npm test` from the repository root. This is the type-checked run of every test file. It compiles because task 8.5 has moved the `detroitSpec` imports.
  - Files: none.

- [x] 10. Final verification
  - Files: none of its own. Its sub-task lists its files.

  - [x] 10.1 Run the Done commands and write the report
    - From the repository root run, in this order: `npm run build`, `npm test`, `npm run crosscheck`, `npm run lookup -- "2 Woodward Ave, Detroit, MI 48226"`, `npm run census`, `npm pack -w @aavi/sources`. Do not run any git command.
    - Build must exit 0 with 0 TypeScript errors. Tests must exit 0 with 0 failed and 0 skipped, including property tests. Crosscheck must print 0 rows more severe, 0 rows less severe and a compared row count above 0. Lookup must return an answer with the matched address, the source, the source's own `asOf` and each field added by this change. Census must show `basis` `city class` and `version` `0.3.0`. Pack must exit 0 and produce one package file at version 0.3.0.
    - If crosscheck shows rows more severe or less severe, report the count and the raw field values of each such row, and do not change the rule or Detroit's maps. If crosscheck cannot finish, or the lookup returns a non-answer, report the named failure and do not report that step as passed.
    - The final report gives, for each command, the command line, the exit code and the printed output, with no street address other than the public test address. It lists each property test file with the number of runs it executed, and states the credits used.
    - Files: `dist/` (build output), `aavi-sources-0.3.0.tgz` (repo root, written by `npm pack`)
    - _Requirements: 11.6, 11.7, 11.8, 11.9, 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.7, 14.8, 14.9, 14.10, 14.11, 14.12, 12.17_

## Notes

- No task is optional. Every property test and example test is required.
- Each property test names its design property, validates the listed requirements, and runs at `RUNS_HEAVY`.
- Order of work: source tasks first (1.1, 1.2, 2.1, 4.1, 4.5, 4.8, then 4.11, 6.1, 7.1, 8.1), then 8.5 alone, then the tests and the remaining source tasks (4.13, 7.2). Each test task runs after the source task it tests and ends with `npx vitest run` on its own files.
- Every task lists its files. Tasks that write the same file sit in different waves: `test/overall.property.test.ts` (2.5 to 2.10), `test/reader.property.test.ts` (2.2 to 2.4), `test/spec.property.test.ts` (1.5, 1.6), `test/where.property.test.ts` (4.2, 4.3), `test/census.sides.test.ts` (6.3 to 6.5), `test/scan.test.ts` (4.15, 8.4), `test/specs.test.ts` (8.1, 8.2), `test/census.test.ts` and `test/census.property.test.ts` (6.2, 8.3). `test/helpers/generators.ts` is written only by 1.3 and `src/index.ts` only by 7.1. The 17 files in 8.5 are also written by later test tasks, which run in later waves.
- Task 8.5 is alone in its wave, in the wave right after 7.1 and 8.1. No other task writes any file in that wave. Task 8.3 runs in a wave with no other writer of the census, package or bundle test files.
- Checkpoints 3, 5 and 9 are entries in the graph, each in a wave of its own. They write no files. Checkpoint 3 waits for 2.2 to 2.12 and the spec tests 1.4 to 1.6. Checkpoint 5 waits for 4.13, 4.14, 6.1, 7.1, 7.2 and 8.1, because `tsc` compiles all of `src` and `scripts`.
- Task 4.15 runs after the last property test file (2.10), because the scan reads every test file.
- The whole-line census refuses a cut-short group list in the same way as the side-only census: 4.5 makes `queryGroupedCounts` return `truncated`, 6.1 maps it to `too-many-groups`, and tests 4.7 and 6.2 to 6.5 assert both triggers on both paths.
- If the live Detroit crosscheck shows rows more severe than the whole-line class, that is a finding for the owner. The design records it as a risk, and the builder must not tune the rule or the maps to hide it.
- Each task references specific requirements for traceability.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "7.5"] },
    { "id": 1, "tasks": ["1.2", "1.3", "2.1", "4.1", "4.5", "4.8"] },
    { "id": 2, "tasks": ["4.11", "6.1", "7.1", "8.1"] },
    { "id": 3, "tasks": ["8.5"] },
    { "id": 4, "tasks": ["1.4", "1.5", "2.2", "2.5", "2.11", "2.12", "4.2", "4.4", "4.6", "4.7", "4.9", "4.12", "4.13", "6.2", "6.3", "7.2", "8.2"] },
    { "id": 5, "tasks": ["1.6", "2.3", "2.6", "4.3", "4.10", "4.14", "6.4", "7.3", "7.4", "8.3"] },
    { "id": 6, "tasks": ["2.4", "2.7", "6.5"] },
    { "id": 7, "tasks": ["2.8"] },
    { "id": 8, "tasks": ["2.9"] },
    { "id": 9, "tasks": ["2.10"] },
    { "id": 10, "tasks": ["3"] },
    { "id": 11, "tasks": ["5"] },
    { "id": 12, "tasks": ["4.15"] },
    { "id": 13, "tasks": ["8.4"] },
    { "id": 14, "tasks": ["9"] },
    { "id": 15, "tasks": ["10.1"] }
  ]
}
```
