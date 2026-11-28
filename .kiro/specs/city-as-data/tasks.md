# Implementation Plan: city-as-data

## Overview

This plan makes a city pure data, adds the check that proves an agent pull request touched one city and nothing else, and adds the field list the Crew App's daily check needs. The language is TypeScript in strict mode (ES modules, Node 22), as the design uses TypeScript. Tests are vitest and fast-check. Every property test and every example test is a required task.

The order is: report and path check, spec fields and validator, generator, registry, field list, scope check, a build checkpoint, buildings table, privacy scan, code owners and workflow, registry-driven tests, version 0.9.0, a test checkpoint, local verification, a final checkpoint, and the delivery report.

Rules for the whole plan:
- Every task has a `- Files:` line that lists every file it writes. No two tasks in the same wave write the same file. The dependency graph at the end is the source of truth for waves.
- Every test task ends by running its own file with `npx vitest run <file>` from `packages/sources`. The task is done only when that file passes. The type-checked `npm test` runs only at the checkpoints.
- Do not run `git push`. Do not run any git command that changes `main`.
- Every branch made for a local scope run is deleted afterwards. Every `testcity` file is removed from the working tree.
- Test fixtures stay in test folders and hold public or commercial buildings only. No family home is written to any file.
- Every path written in a file this plan creates, including the delivery report, is a repository-relative path with forward slashes. No drive letter, no user folder name.
- No em-dashes in code comments, docs, messages or the delivery report.
- Each property test file opens with a short comment saying what it does not cover, and tags each test with its design property number and requirements.

## Tasks

- [x] 1. Record the test count and guard the report's paths
  - [x] 1.1 Record the test count before any change
    - Run `npm test` from the repo root before editing any other file and write down the number of tests passed, failed and skipped.
    - Create `.kiro/specs/city-as-data/delivery-report.md` holding only a heading "Test count before" and the three numbers.
    - Files: `.kiro/specs/city-as-data/delivery-report.md`
    - _Requirements: 10.8, 21.1_

  - [x] 1.2 Write the path check test for the delivery report
    - Create `packages/sources/test/deliveryReport.paths.test.ts`. It reads `.kiro/specs/city-as-data/delivery-report.md` and fails on a drive letter (`[A-Za-z]:\\`), a `/home/`, `/Users/` or a Windows user folder (a drive letter followed by the Users folder) segment, any backslash path, or a leading-slash path that is not a repository folder name.
    - Add a case that feeds the same check a quoted `git check-ignore -v` line and a scope check working directory in absolute form, and asserts the check rejects them, so a report that quotes absolute output cannot pass.
    - Open the file with a comment saying it does not cover the report's wording or numbers.
    - Run `npx vitest run test/deliveryReport.paths.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/deliveryReport.paths.test.ts`
    - _Requirements: 21.9, 21.10, 23.4, 23.8_

- [x] 2. Add `order` and `testBuilding` to the spec shape
  - [x] 2.1 Extend the spec type and the validator
    - In `packages/sources/src/types.ts`, add required `order: number` and `testBuilding: { number; typedStreet; word; tail }` to `SourceSpec`.
    - In `packages/sources/src/spec.ts`, add the `order` check: whole number from 1 to 9999, SpecError path `order`.
    - Add the `testBuilding` checks: plain object with exactly the four fields, each non-empty text of at most 64 printable ASCII characters, none holding a control character, double quote, backslash, angle bracket, brace or line break, and `number` is one to six ASCII digits. Paths are `testBuilding`, `testBuilding.<field>` and `testBuilding.number`.
    - Leave `declaredParts`, the duplicate-field check and the class-map checks untouched.
    - Files: `packages/sources/src/types.ts`, `packages/sources/src/spec.ts`
    - _Requirements: 1.1, 1.2, 1.3, 5.1, 5.2, 5.3, 5.4, 5.5_

  - [x] 2.2 Add the two fields to the nine existing spec files
    - In each file in `packages/sources/sources/`, add `order` (detroit 1, denver 2, philadelphia 3, dallas 4, stlouis 5, dc 6, akron 7, nys 8, pittsburgh 9) and `testBuilding`.
    - Copy each `testBuilding` value from the table in `packages/sources/scripts/buildings.ts` without change. Change no other field.
    - Files: `packages/sources/sources/detroit.json`, `packages/sources/sources/denver.json`, `packages/sources/sources/philadelphia.json`, `packages/sources/sources/dallas.json`, `packages/sources/sources/stlouis.json`, `packages/sources/sources/dc.json`, `packages/sources/sources/akron.json`, `packages/sources/sources/nys.json`, `packages/sources/sources/pittsburgh.json`
    - _Requirements: 1.4, 5.6, 6.4_

  - [x] 2.3 Give the existing tests' complete specs the two new fields
    - In the test generator helper and in each existing test that builds a complete spec object (it names `publisherPage`), add a valid `order` and `testBuilding`. Where a helper builds the spec, change the helper only. Change no assertion.
    - Make the spec generator in `packages/sources/test/helpers/generators.ts` produce a valid `order` (1 to 9999) and a valid `testBuilding`, so the later property tests can reuse it.
    - Run `npx vitest run` on each file listed here. Done only when every one passes.
    - Files: `packages/sources/test/helpers/generators.ts`, `packages/sources/test/answer.property.test.ts`, `packages/sources/test/census.sides.test.ts`, `packages/sources/test/cities.replay.test.ts`, `packages/sources/test/confirm.rowPasses.test.ts`, `packages/sources/test/confirm.rowVerdict.test.ts`, `packages/sources/test/dialect.arcgis.property.test.ts`, `packages/sources/test/gate.notseen.property.test.ts`, `packages/sources/test/gate.test.ts`, `packages/sources/test/gate.totals.property.test.ts`, `packages/sources/test/gate.unlistedpass.property.test.ts`, `packages/sources/test/gate.verdict.property.test.ts`, `packages/sources/test/lookup.answer.property.test.ts`, `packages/sources/test/lookup.ckan.property.test.ts`, `packages/sources/test/lookup.diagnostics.test.ts`, `packages/sources/test/lookup.test.ts`, `packages/sources/test/lookup.timeout.property.test.ts`, `packages/sources/test/overall.exhaustive.test.ts`, `packages/sources/test/rowPasses.property.test.ts`, `packages/sources/test/sample.ckan.property.test.ts`, `packages/sources/test/spec.socrata.property.test.ts`, `packages/sources/test/spec.test.ts`, `packages/sources/test/specs.test.ts`
    - _Requirements: 1.1, 5.1, 10.8_

  - [x] 2.4 Write property test for the `order` field
    - **Property 1: Order field validation is total and correct**
    - Create `packages/sources/test/spec.order.property.test.ts`. Generate non-whole and out-of-range values (negatives, fractions, zero, text, null, NaN, infinity) and whole numbers from 1 to 9999 on an otherwise valid spec.
    - Run `npx vitest run test/spec.order.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/spec.order.property.test.ts`
    - **Validates: Requirements 1.2, 1.3, 1.6**

  - [x] 2.5 Write property test for the `testBuilding` field
    - **Property 10: Test building field validation is total and correct**
    - Create `packages/sources/test/spec.testBuilding.property.test.ts`. Cover a missing object, a non-object, a missing field, an extra field, non-text, empty, over 64 characters, non-printable, forbidden characters, and a bad `number`.
    - Run `npx vitest run test/spec.testBuilding.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/spec.testBuilding.property.test.ts`
    - **Validates: Requirements 5.1, 5.2, 5.3, 5.4, 5.5, 5.7, 10.6**

  - [x] 2.6 Write unit tests for the validator fields
    - Create `packages/sources/test/spec.fields.test.ts`. Pin the nine orders and nine `testBuilding` values by reading the spec files. Cover the bounds (1, 9999, 0, 10000) and one example per rejection path.
    - Run `npx vitest run test/spec.fields.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/spec.fields.test.ts`
    - _Requirements: 1.4, 5.6, 10.6_

- [x] 3. Build the registry generator and wire the build
  - [x] 3.1 Write `packages/sources/scripts/gen-registry.ts`
    - Export `GeneratedEntry`, `GenError`, `checkFileName`, `checkKeyMatches`, `sortEntries`, `renderRegistry` and `main(sourcesDir, outPath)` as the design lists them.
    - Check the file name against `^[a-z][a-z0-9]{0,31}$`, the spec `key` against the file name, and a duplicate `order` (the message names both files). Fail with a message naming the file for invalid JSON or a missing `key` or `order`.
    - Render static JSON imports and one sorted list only, with no dynamic import and no file system call, identical text on every run.
    - Write to a temporary path then rename over the target. On any `GenError`, print to stderr, exit non-zero and leave an earlier output unchanged.
    - Files: `packages/sources/scripts/gen-registry.ts`
    - _Requirements: 1.5, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8_

  - [x] 3.2 Wire the generator into the build and ignore its output
    - In `packages/sources/package.json`, run the generator before `tsc` in `build` and before the type check in `test`, and add the script that runs `node --dns-result-order=ipv4first dist/scripts/agent-scope.js`.
    - Keep packing `dist` and `sources` and leave the recorder out, as today. Do not change the version here.
    - Add `packages/sources/src/registry.generated.ts` to `.gitignore`.
    - Files: `packages/sources/package.json`, `.gitignore`
    - _Requirements: 2.9, 2.10, 20.1, 20.2, 20.5, 20.6_

  - [x] 3.3 Write property test for duplicate orders
    - **Property 2: Duplicate order values fail the generator and name both files**
    - Create `packages/sources/test/gen.duplicateOrder.property.test.ts`.
    - Run `npx vitest run test/gen.duplicateOrder.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/gen.duplicateOrder.property.test.ts`
    - **Validates: Requirements 1.5**

  - [x] 3.4 Write property test for generator output order
    - **Property 3: Generator output order is a pure function of the order field**
    - Create `packages/sources/test/gen.sortOrder.property.test.ts`. Shuffle the input list and assert the output key order equals the entries sorted by `order`.
    - Run `npx vitest run test/gen.sortOrder.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/gen.sortOrder.property.test.ts`
    - **Validates: Requirements 2.2, 2.4, 2.11, 2.12, 10.4**

  - [x] 3.5 Write property test for file name and key checks
    - **Property 4: A bad file name or key mismatch fails the generator, naming the file**
    - Create `packages/sources/test/gen.names.property.test.ts`.
    - Run `npx vitest run test/gen.names.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/gen.names.property.test.ts`
    - **Validates: Requirements 2.5, 2.6, 10.5**

  - [x] 3.6 Write property test for a failed run
    - **Property 5: A failed generator run leaves any earlier output unchanged**
    - Create `packages/sources/test/gen.failedRun.property.test.ts`. Use a temporary folder and compare bytes before and after the failing run. Remove the folder afterwards.
    - Run `npx vitest run test/gen.failedRun.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/gen.failedRun.property.test.ts`
    - **Validates: Requirements 2.8**

  - [x] 3.7 Write unit tests for the generator
    - Create `packages/sources/test/gen.registry.test.ts`. Copy the sources folder to a temporary folder, add one extra valid spec with an unused order, run the generator, and assert it is included and placed by its `order`. Remove the temporary folder afterwards.
    - Cover a bad file name, a key that differs from its file name, a duplicate order and invalid JSON, each failing with a message that names the file.
    - Add a smoke test that runs the generator into a temporary output path (never the real `src/registry.generated.ts`, so parallel tests are not disturbed) and asserts the file is written and holds only static imports.
    - Run `npx vitest run test/gen.registry.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/gen.registry.test.ts`
    - _Requirements: 2.5, 2.6, 2.7, 2.11, 10.4, 10.5_

- [x] 4. Make the registry module build from the generated file
  - [x] 4.1 Rewrite `packages/sources/src/specs.ts` to read the generated list
    - Run the generator once so `packages/sources/src/registry.generated.ts` exists.
    - Import `REGISTERED` from `./registry.generated.js` in place of the nine hand-written imports.
    - Keep the body of `register`, `specFor` and `detroitSpec` as they are: validate each spec, throw on a key mismatch, build a Map in list order, keep `Map` lookup so `constructor` and `__proto__` return undefined. Export `register` from the module so a test can reach it, and leave `src/index.ts` exports unchanged.
    - Files: `packages/sources/src/specs.ts`
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5_

  - [x] 4.2 Write property test for the file-to-registry round trip
    - **Property 6: The registered spec equals the parsed file (round trip)**
    - Create `packages/sources/test/specs.roundtrip.property.test.ts`.
    - Run `npx vitest run test/specs.roundtrip.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/specs.roundtrip.property.test.ts`
    - **Validates: Requirements 3.6**

  - [x] 4.3 Write property test for key mismatch
    - **Property 7: A key mismatch between registered name and spec key always throws**
    - Create `packages/sources/test/specs.keyMismatch.property.test.ts`.
    - Run `npx vitest run test/specs.keyMismatch.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/specs.keyMismatch.property.test.ts`
    - **Validates: Requirements 3.3**

  - [x] 4.4 Write property test for inherited names
    - **Property 8: specFor never resolves an inherited name**
    - Create `packages/sources/test/specs.inherited.property.test.ts`.
    - Run `npx vitest run test/specs.inherited.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/specs.inherited.property.test.ts`
    - **Validates: Requirements 3.4**

- [x] 5. Add the field list
  - [x] 5.1 Add the ArcGIS field list functions
    - In `packages/sources/src/dialects/arcgis.ts`, add `fieldListUrl(spec)` returning `${spec.endpoint}?f=json`, built the way `recordDateUrl` builds its URL, and `readFieldList(spec, bodies)` reading `name` and `type` from each entry of `fields`.
    - Return the common `{ kind: 'fields', fields }` or `{ kind: 'failed', reason: 'bad-shape' }` shape the design defines for the shared checks. Change no existing function in the file.
    - Files: `packages/sources/src/dialects/arcgis.ts`
    - _Requirements: 22.3, 22.4, 22.16_

  - [x] 5.2 Add the Socrata field list functions
    - In `packages/sources/src/dialects/socrata.ts`, add `fieldListUrl(spec)` returning `/api/views/<id>.json` on the spec's own host, with `<id>` derived as `recordDateUrl` derives it (last path segment of `spec.endpoint`, `.json` removed), and `readFieldList(spec, bodies)` reading `fieldName` as `name` and `dataTypeName` as `type` from each entry of `columns`.
    - Change no existing function in the file.
    - Files: `packages/sources/src/dialects/socrata.ts`
    - _Requirements: 22.3, 22.5, 22.15, 22.16_

  - [x] 5.3 Add the CKAN field list functions
    - In `packages/sources/src/dialects/ckan.ts`, add `fieldListUrl(spec)` returning one `datastore_search` URL for `spec.resource` with `limit=0`, or two (lead table then address table) when the spec has an `addressTable`. Add `readFieldList(spec, bodies)` reading `id` as `name` and `type` from each entry of `result.fields`.
    - With an `addressTable`, prefix lead names with `l.` and address names with `a.`, the aliases the file already uses, then merge before the duplicate check.
    - Change no existing function in the file.
    - Files: `packages/sources/src/dialects/ckan.ts`
    - _Requirements: 22.3, 22.6, 22.7, 22.16_

  - [x] 5.4 Add `queryFieldList` to `feed.ts` and export it
    - In `packages/sources/src/feed.ts`, add `'fields'` to `RequestKind`, add `FieldInfo`, `FieldListOutcome` and `MAX_FIELD_COUNT = 2000`, add `fieldListUrl` and `readFieldList` to the `Dialect` interface, and add `queryFieldList(spec, deps)`.
    - Read every URL the dialect returns through the existing `readJson` (same guarded read, `timeoutFor(spec, 'fields')`, size cap, redirect rule, app token only to the spec's own host). Pass a guarded read failure through unchanged. Fail the whole call, with no partial list, when any URL fails.
    - Enforce once, for all dialects: entry shape, text `name` and `type`, a list over `MAX_FIELD_COUNT` is `bad-shape` before any sort, a duplicate final name is `bad-shape`, success is sorted by `name` in code-point order.
    - In `packages/sources/src/index.ts`, export `queryFieldList` and the new types. Change no behavior of lookup, census or the gate.
    - Files: `packages/sources/src/feed.ts`, `packages/sources/src/index.ts`
    - _Requirements: 22.1, 22.2, 22.8, 22.9, 22.10, 22.11, 22.12, 22.13, 22.14, 22.15, 22.16_

  - [x] 5.5 Write unit tests for the field list with the scripted fake fetch
    - Create `packages/sources/test/feed.fieldList.test.ts` using the Fake_Fetch. Pin the exact request URL and the exact `name` and `type` translation for one good reply per dialect.
    - Cover: a CKAN spec with an `addressTable` (two reads, aliases `l.` and `a.`, merged and sorted), a reply missing `fields` or `columns`, a list that is not an array, an entry with no `name`, an entry with a non-text `type`, a reply over 2000 entries, a duplicate name, a failure of one of the two CKAN reads giving no partial list, and a transport failure passed through unchanged.
    - Assert the Socrata app token goes only to the spec's own host, and that no request holds an address or a row id.
    - Run `npx vitest run test/feed.fieldList.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/feed.fieldList.test.ts`
    - _Requirements: 22.4, 22.5, 22.6, 22.7, 22.8, 22.10, 22.11, 22.12, 22.13, 22.14, 22.15, 22.17_

  - [x] 5.6 Write property test for sorting and repeatability
    - **Property 31: The field list, when it succeeds, is always sorted by name and repeatable**
    - Create `packages/sources/test/feed.fieldList.sorted.property.test.ts`. Use the scripted fake fetch with a generated valid list in any order, for all three dialects.
    - Run `npx vitest run test/feed.fieldList.sorted.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/feed.fieldList.sorted.property.test.ts`
    - **Validates: Requirements 22.2, 22.18**

  - [x] 5.7 Write property test for invalid replies
    - **Property 32: An invalid reply never produces a fields outcome**
    - Create `packages/sources/test/feed.fieldList.invalid.property.test.ts`. Generate a missing list, a non-array, a non-object entry, an entry with no text `name`, and an entry with a non-text `type`, for all three dialects.
    - Run `npx vitest run test/feed.fieldList.invalid.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/feed.fieldList.invalid.property.test.ts`
    - **Validates: Requirements 22.11, 22.19**

  - [x] 5.8 Write property test for duplicates and oversized lists
    - **Property 33: A duplicate name or an oversized list always fails as bad-shape**
    - Create `packages/sources/test/feed.fieldList.bounds.property.test.ts`. Cover a single-resource list and each resource of a CKAN spec with an `addressTable`.
    - Run `npx vitest run test/feed.fieldList.bounds.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/feed.fieldList.bounds.property.test.ts`
    - **Validates: Requirements 22.12, 22.13**

  - [x] 5.9 Write property test for transport failures
    - **Property 34: A transport failure always passes its own reason through unchanged**
    - Create `packages/sources/test/feed.fieldList.transport.property.test.ts`. Generate each `FailReason` a guarded read can produce, for all three dialects.
    - Run `npx vitest run test/feed.fieldList.transport.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/feed.fieldList.transport.property.test.ts`
    - **Validates: Requirements 22.10**

- [x] 6. Build the scope check in `scripts/agent-scope.ts`
  - [x] 6.1 Write printing, path scoping and git listing
    - Export `printableLine` (JSON-quoted, ASCII-escaped, cut at 200 characters).
    - Export `checkScope(files, isRegularFile)`: one key only, key pattern check, spec deletion fails, non-regular file fails, no files fails. Offending paths are all paths not under the first key in sorted order.
    - Export `listChangedFiles(mergeCheckout, run)`: `git diff --name-status --no-renames` between `main` and the merge commit, with a 60 second timeout and a 1 MiB output cap. Raise `ScopeFault` of kind `git-timeout`, `git-output-cap` or `git-failed`. Never print raw git output.
    - Take the git runner as an injected argument.
    - Files: `packages/sources/scripts/agent-scope.ts`
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.8, 13.9, 17.5, 17.6_

  - [x] 6.2 Write `diffClassMaps`
    - Compare class maps of every part from `declaredParts` in `src/parts.ts`, matching by part path. Handle a city new to `main` (`'none'`) and a part present in only one version.
    - Mark a line `towardNonLead` when the new class is less severe by `SEVERITY_ORDER` or a key is added as non-lead. Order lines by part order then raw key in code-point order. Never throw: treat a malformed entry as absent.
    - Import `SEVERITY_ORDER` and `declaredParts` from the package. Hold no second copy.
    - Files: `packages/sources/scripts/agent-scope.ts`
    - _Requirements: 15.2, 15.3, 15.4, 15.5, 15.6, 15.7, 15.8, 15.9, 15.11, 15.12, 15.13_

  - [x] 6.3 Write `main` and wire it to the other pieces
    - Read exactly four arguments (author, bot login, base checkout, merge checkout). Fewer, more or an empty one prints usage, runs no git and exits 2.
    - Compare author and bot login as exact case-sensitive text. If they differ, print `agent-scope: not an agent pull request`, run no git and exit 0.
    - Otherwise run the scope step, read `packages/sources/sources/K.json` as text from the merge checkout, and validate it with `parseSpec` from the base build (injected through a deps argument so tests can drive it). Print only the SpecError path on failure, never the spec text. A key different from K fails with path `key`. When only fixtures change, validate the `K.json` already in the merge checkout.
    - On success print the class change list (or `class changes: none`) with the `TOWARD NON-LEAD: the owner must confirm this from the city's own documentation` suffix, then the test building line and the publisher page line with the owner confirmation text from Requirement 16. These two lines never cause a failure.
    - Print `agent-scope: pass` and exit 0, or a final line starting `agent-scope: fail` and exit 1. Print only the values Requirement 17.3 allows. Make no network call and import nothing from the merge checkout.
    - Files: `packages/sources/scripts/agent-scope.ts`
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 13.1, 14.1, 14.2, 14.3, 14.4, 14.5, 15.1, 15.10, 16.1, 16.2, 16.3, 17.1, 17.2, 17.3, 17.4_

  - [x] 6.4 Write property test for path scoping
    - **Property 18: The scope check accepts only a single key's files and rejects everything else**
    - Create `packages/sources/test/agentScope.paths.property.test.ts`.
    - Run `npx vitest run test/agentScope.paths.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/agentScope.paths.property.test.ts`
    - **Validates: Requirements 13.2, 13.3, 13.4, 13.10**

  - [x] 6.5 Write property test for spec deletion
    - **Property 19: Deleting the spec file always fails, regardless of what else changed**
    - Create `packages/sources/test/agentScope.deleteSpec.property.test.ts`.
    - Run `npx vitest run test/agentScope.deleteSpec.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/agentScope.deleteSpec.property.test.ts`
    - **Validates: Requirements 13.5**

  - [x] 6.6 Write property test for printing
    - **Property 20: Printed paths and raw keys are always quoted, escaped and bounded**
    - Create `packages/sources/test/agentScope.printable.property.test.ts`.
    - Run `npx vitest run test/agentScope.printable.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/agentScope.printable.property.test.ts`
    - **Validates: Requirements 13.9, 15.8, 17.5**

  - [x] 6.7 Write property test for parse failures
    - **Property 21: parseSpec failure never leaks the spec text**
    - Create `packages/sources/test/agentScope.parseFail.property.test.ts`.
    - Run `npx vitest run test/agentScope.parseFail.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/agentScope.parseFail.property.test.ts`
    - **Validates: Requirements 14.2**

  - [x] 6.8 Write property test for key mismatch
    - **Property 22: A spec key mismatch with the file's key always fails, naming path "key"**
    - Create `packages/sources/test/agentScope.keyMismatch.property.test.ts`.
    - Run `npx vitest run test/agentScope.keyMismatch.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/agentScope.keyMismatch.property.test.ts`
    - **Validates: Requirements 14.3**

  - [x] 6.9 Write property test for the class diff
    - **Property 23: The class change diff equals a reference diff over the union of keys**
    - Create `packages/sources/test/agentScope.diff.property.test.ts`.
    - Run `npx vitest run test/agentScope.diff.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/agentScope.diff.property.test.ts`
    - **Validates: Requirements 15.4, 15.5, 15.6, 15.12**

  - [x] 6.10 Write property test for toward-non-lead marking
    - **Property 24: Toward-non-lead marking is exactly the severity-decreasing and newly-non-lead changes**
    - Create `packages/sources/test/agentScope.towardNonLead.property.test.ts`.
    - Run `npx vitest run test/agentScope.towardNonLead.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/agentScope.towardNonLead.property.test.ts`
    - **Validates: Requirements 15.7, 15.13**

  - [x] 6.11 Write property test for diff order
    - **Property 25: Diff lines are always printed in a fixed order**
    - Create `packages/sources/test/agentScope.diffOrder.property.test.ts`.
    - Run `npx vitest run test/agentScope.diffOrder.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/agentScope.diffOrder.property.test.ts`
    - **Validates: Requirements 15.9**

  - [x] 6.12 Write property test for diff safety
    - **Property 26: The class change diff never throws**
    - Create `packages/sources/test/agentScope.diffSafe.property.test.ts`.
    - Run `npx vitest run test/agentScope.diffSafe.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/agentScope.diffSafe.property.test.ts`
    - **Validates: Requirements 15.11**

  - [x] 6.13 Write property test for the confirm lines
    - **Property 27: The confirm lines are a pure, total function of the spec's own fields**
    - Create `packages/sources/test/agentScope.confirmLines.property.test.ts`.
    - Run `npx vitest run test/agentScope.confirmLines.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/agentScope.confirmLines.property.test.ts`
    - **Validates: Requirements 16.1, 16.2, 16.3**

  - [x] 6.14 Write property test for bad arguments
    - **Property 28: Malformed invocation arguments always exit 2 without running git**
    - Create `packages/sources/test/agentScope.badArgs.property.test.ts`.
    - Run `npx vitest run test/agentScope.badArgs.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/agentScope.badArgs.property.test.ts`
    - **Validates: Requirements 12.2**

  - [x] 6.15 Write property test for non-agent authors
    - **Property 29: A non-agent author always short-circuits cleanly**
    - Create `packages/sources/test/agentScope.nonAgent.property.test.ts`.
    - Run `npx vitest run test/agentScope.nonAgent.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/agentScope.nonAgent.property.test.ts`
    - **Validates: Requirements 12.3, 12.4**

  - [x] 6.16 Write property test for exit codes
    - **Property 30: The exit code and final line always agree with the pass/fail outcome**
    - Create `packages/sources/test/agentScope.exitCode.property.test.ts`.
    - Run `npx vitest run test/agentScope.exitCode.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/agentScope.exitCode.property.test.ts`
    - **Validates: Requirements 17.1, 17.2**

  - [x] 6.17 Write unit tests for the scope check
    - Create `packages/sources/test/agentScope.test.ts`. Build git repositories in a temporary folder and remove it afterwards.
    - Cover the `agent-scope: no changed files` message, a git timeout, a git output over the cap, a symbolic link under an allowed path, and a rename shown as one delete plus one add.
    - Plant an address-shaped string in a fixture file and assert it is absent from the captured output.
    - Run `npx vitest run test/agentScope.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/agentScope.test.ts`
    - _Requirements: 12.5, 13.6, 13.7, 13.8, 14.4, 17.4, 17.6, 17.7, 17.8_

- [x] 7. Checkpoint - Build compiles
  - Run `npm run build` from the repo root. It must compile with no error, including the generator, the registry, the field list and the scope check.
  - Ensure all tests pass, ask the user if questions arise.
  - Files: none

- [x] 8. Read test buildings from the specs
  - [x] 8.1 Build `BUILDINGS` from the registry in `scripts/buildings.ts`
    - Replace the literal table with a frozen object built from each spec's `testBuilding`, keyed by spec key.
    - Keep `DEMO` and `buildingAddress` unchanged. Hold no full street address of a Known_Nine city in this file.
    - Files: `packages/sources/scripts/buildings.ts`
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6_

  - [x] 8.2 Confirm the recorder and the prove command need only the new table
    - In `scripts/record-fixtures.ts`, keep the Detroit refusal, refuse an unknown key or one that fails the key pattern with `unknown-source` before any network call or file write, and write only under a folder named for the key. Keep the word-edge address check built from `number` and `word`. Print only file names and failure kinds.
    - In `scripts/prove.ts`, keep one block per spec in registry order then the demo block, the `no-building` failure kind, and the `m3: pass` and `m3: fail` end lines.
    - Edit these files only where they do not already behave this way. If a file needs no edit, leave it unchanged.
    - Files: `packages/sources/scripts/record-fixtures.ts`, `packages/sources/scripts/prove.ts`
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 8.1, 8.2, 8.3, 8.4_

  - [x] 8.3 Write property test for the buildings table
    - **Property 11: BUILDINGS mirrors the registry exactly**
    - Create `packages/sources/test/buildings.mirror.property.test.ts`.
    - Run `npx vitest run test/buildings.mirror.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/buildings.mirror.property.test.ts`
    - **Validates: Requirements 6.1, 6.5, 6.6**

  - [x] 8.4 Write property test for the recorder address check
    - **Property 12: The recorder's address check matches only its own building**
    - Create `packages/sources/test/record.addressCheck.property.test.ts`.
    - Run `npx vitest run test/record.addressCheck.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/record.addressCheck.property.test.ts`
    - **Validates: Requirements 7.5**

  - [x] 8.5 Write property test for unknown recorder keys
    - **Property 13: An unregistered or malformed key always refuses with no side effect**
    - Create `packages/sources/test/record.unknownKey.property.test.ts`. Use the scripted fake fetch and a temporary output folder, and assert no call and no file write.
    - Run `npx vitest run test/record.unknownKey.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/record.unknownKey.property.test.ts`
    - **Validates: Requirements 7.3, 7.4**

  - [x] 8.6 Write property test for prove order
    - **Property 14: Prove runs one block per registered spec in registry order**
    - Create `packages/sources/test/prove.order.property.test.ts`.
    - Run `npx vitest run test/prove.order.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/prove.order.property.test.ts`
    - **Validates: Requirements 8.2**

  - [x] 8.7 Write property test for a missing building
    - **Property 15: A registry key missing from BUILDINGS always reports no-building**
    - Create `packages/sources/test/prove.noBuildingKind.property.test.ts`, reusing the mock pattern in `test/prove.nobuilding.property.test.ts` without editing that file.
    - Run `npx vitest run test/prove.noBuildingKind.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/prove.noBuildingKind.property.test.ts`
    - **Validates: Requirements 8.4**

- [x] 9. Update the privacy scan
  - [x] 9.1 Move the scan into a helper and let a new city own its files
    - Create `packages/sources/test/helpers/privacyScan.ts` exporting the scan as a function over a root folder, so tests can run it on a temporary tree. Keep the nine known buildings and the two demo buildings written in this helper's own source, never read from a spec or a fixture.
    - Make `packages/sources/test/privacy.test.ts` call the helper. Fail and name the city when a Known_Nine spec's `testBuilding` differs from its pinned value.
    - For a city not in the Known_Nine, allow its `testBuilding` only in `sources/<key>.json` and under `test/fixtures/<key>/`. Fail and name the file anywhere else, including another city's folder, a top-level fixture file, `src/`, `scripts/` and test sources.
    - `scripts/buildings.ts` no longer holds the nine buildings. Update `packages/sources/test/privacy.buildings.property.test.ts` so its allowed home for a building is the building's own spec file, keeping its rule that every other location is rejected.
    - Keep every existing allowance unchanged: the Broadway fixture, the Akron layer name, the SQL limit and the where patterns. Keep scanning `.kiro/specs`.
    - Run `npx vitest run test/privacy.test.ts test/privacy.buildings.property.test.ts`. Done only when both pass.
    - Files: `packages/sources/test/helpers/privacyScan.ts`, `packages/sources/test/privacy.test.ts`, `packages/sources/test/privacy.buildings.property.test.ts`
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6_

  - [x] 9.2 Write property test for a changed pinned building
    - **Property 16: A changed pinned building always fails the privacy scan, naming the city**
    - Create `packages/sources/test/privacy.pinned.property.test.ts`.
    - Run `npx vitest run test/privacy.pinned.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/privacy.pinned.property.test.ts`
    - **Validates: Requirements 9.2**

  - [x] 9.3 Write property test for a city's own building
    - **Property 17: A city's own building is allowed only in its own spec and its own fixtures, and nowhere else**
    - Create `packages/sources/test/privacy.ownBuilding.property.test.ts`.
    - Run `npx vitest run test/privacy.ownBuilding.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/privacy.ownBuilding.property.test.ts`
    - **Validates: Requirements 9.3, 9.4**

  - [x] 9.4 Write unit tests for planted addresses
    - Create `packages/sources/test/privacy.planted.test.ts`. Plant an address-shaped line in a temporary file outside any allowed file and assert the scan reports that file. Remove the temporary file afterwards.
    - Run `npx vitest run test/privacy.planted.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/privacy.planted.test.ts`
    - _Requirements: 9.5, 9.7_

- [x] 10. Add code owners and the scope workflow
  - [x] 10.1 Add `.github/CODEOWNERS`
    - The file holds exactly two lines: `* @ramakrishnanhulk20` and `/.github/ @ramakrishnanhulk20`.
    - Files: `.github/CODEOWNERS`
    - _Requirements: 11.1_

  - [x] 10.2 Add `.github/workflows/agent-scope.yml`
    - Trigger on `pull_request` with default types, no `pull_request_target`, no `paths` or `branches` filter, no `if` on any job or step, top-level `permissions: contents: read`, no `secrets`, no `environment`.
    - Job `agent-scope`: check out `main` into `base/` and the merge commit into `pr/` with `fetch-depth: 0`, set up Node 22, run `npm ci` and `npm run build` in `base/`, then run the built scope check from `base/` with the author passed as `env: PR_AUTHOR: ${{ github.event.pull_request.user.login }}` and used as `"$PR_AUTHOR"`. Run no code from `pr/`.
    - Job `tests`: check out the merge commit, set up Node 22, run `npm ci`, `npm run build` and `npm test`, with no secret.
    - Set `persist-credentials: false` on every `actions/checkout` step: both checkouts in `agent-scope` and the checkout in `tests`.
    - Pin every `uses` entry to a full 40-character commit SHA with the version in a trailing comment on the same line. Look up each SHA from the action's own repository tag (for example with `git ls-remote`) and keep a note of how it was verified for the delivery report.
    - Files: `.github/workflows/agent-scope.yml`
    - _Requirements: 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.7, 18.8, 18.9, 18.10, 18.12, 19.1, 19.2_

  - [x] 10.3 Write the code owners test
    - Create `packages/sources/test/codeowners.test.ts`. Read `.github/CODEOWNERS` and assert exactly the two lines and no other line.
    - Run `npx vitest run test/codeowners.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/codeowners.test.ts`
    - _Requirements: 11.2_

  - [x] 10.4 Write the workflow structure test
    - Create `packages/sources/test/workflow.test.ts`. Parse the workflow and assert Requirements 18.1 to 18.5, 18.7, 18.8 and 18.12: two jobs, trigger, no filters, no `if`, permissions, the author passed through an env variable, and `persist-credentials: false` on every `actions/checkout` step in both jobs. Assert the file text holds neither `pull_request_target` nor `secrets`.
    - Assert every `uses` entry under `.github/workflows/` is a 40-character SHA with a version comment on the same line.
    - Run `npx vitest run test/workflow.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/workflow.test.ts`
    - _Requirements: 18.11, 18.12, 19.3_

- [x] 11. Make the tests iterate the registry
  - [x] 11.1 Replace fixed counts and fixed key lists
    - In `packages/sources/test/specs.test.ts` and `packages/sources/test/index.test.ts`, replace the assertions that `specs` holds exactly the nine keys with checks that iterate `specs`.
    - In `packages/sources/test/prove.test.ts` and `packages/sources/test/prove.demo.test.ts`, build the key list from `specs` instead of a fixed nine and drop the `toHaveLength(9)` assertions.
    - In `packages/sources/test/cities.replay.test.ts`, read each building from the spec's `testBuilding` instead of its own table, and loop over every registered spec, so each must have a fixture folder and pass the same checks.
    - Do not record any fixture by hand. Keep the golden accuracy report tests as they are, since they pin the nine on purpose.
    - Run `npx vitest run` on each file listed here. Done only when every one passes.
    - Files: `packages/sources/test/specs.test.ts`, `packages/sources/test/index.test.ts`, `packages/sources/test/prove.test.ts`, `packages/sources/test/prove.demo.test.ts`, `packages/sources/test/cities.replay.test.ts`
    - _Requirements: 4.2, 10.1, 10.3_

  - [x] 11.2 Write the one Known_Nine order test
    - Create `packages/sources/test/specs.knownNine.test.ts`. Assert the nine keys are present in `specs` and are its first nine keys in the order of Requirement 1.4. This is the only place a fixed key list is allowed.
    - Run `npx vitest run test/specs.knownNine.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/specs.knownNine.test.ts`
    - _Requirements: 10.2_

  - [x] 11.3 Write property test for the no-city-names scan
    - **Property 9: No source file under src/ or scripts/ names a Known_Nine city, except the two named exceptions**
    - Create `packages/sources/test/specs.noCityNames.property.test.ts`. Scan `packages/sources/src/` and `packages/sources/scripts/` for the nine keys as quoted strings. Allow `detroit` only in `detroitSpec`'s lookup and in the recorder's Detroit refusal. Skip the generated registry file.
    - Run `npx vitest run test/specs.noCityNames.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/specs.noCityNames.property.test.ts`
    - **Validates: Requirements 4.1, 4.3, 4.4**

- [x] 12. Set the version to 0.9.0
  - [x] 12.1 Update the version everywhere it is pinned
    - Set `0.9.0` in `packages/sources/package.json`, in the lockfile entries for the package (run `npm install --package-lock-only`, not a hand edit), and in the four tests that pin `0.8.0`.
    - Run `npx vitest run test/bundle.test.ts test/census.property.test.ts test/census.test.ts test/package.test.ts`. Done only when all four pass.
    - Files: `packages/sources/package.json`, `package-lock.json`, `packages/sources/test/bundle.test.ts`, `packages/sources/test/census.property.test.ts`, `packages/sources/test/census.test.ts`, `packages/sources/test/package.test.ts`
    - _Requirements: 20.4_

- [x] 13. Checkpoint - Build and full test run
  - Run `npm run build`, then `npm test`, from the repo root. Both must pass with 0 failed and 0 skipped, and the test count must be at least the number recorded in task 1.1.
  - Ensure all tests pass, ask the user if questions arise.
  - Files: none

- [x] 14. Verify locally
  - [x] 14.1 Run the proof, the gate and the clean build
    - Run `npm run prove` and confirm it ends with `m3: pass`.
    - Run `npm run gate -- denver` and confirm it prints `gate: pass`.
    - Run `git check-ignore -v packages/sources/src/registry.generated.ts` and keep the output, rewritten to repository-relative form.
    - Copy the working tree without `node_modules` and without the generated registry to a temporary folder, run `npm ci` and `npm run build` there, confirm it succeeds, then delete the folder.
    - Keep every result for the delivery report. Quote no absolute path.
    - Files: none
    - _Requirements: 20.3, 21.2, 21.3, 21.10_

  - [x] 14.2 Run the scope check locally three times
    - Run 1: the author differs from the bot login. Expect `agent-scope: not an agent pull request` and exit 0.
    - Run 2: on a throwaway local branch, as the bot, add a fake key `testcity` as one spec and one fixture file, and run against it. Expect `agent-scope: pass`, a class change list that marks each non-lead entry, and the test building and publisher lines.
    - Run 3: on a second throwaway branch, as the bot, also edit `packages/sources/src/specs.ts`. Expect `agent-scope: fail` naming that path.
    - Keep the output of all three, with any absolute path rewritten to repository-relative form. Do not run `git push` and do not change `main`. Afterwards delete both branches, remove every `testcity` file from the working tree, and confirm with `git status` and `git branch` that nothing is left.
    - Files: none
    - _Requirements: 21.4, 21.5, 21.6, 21.10_

- [x] 15. Checkpoint - Final full test run
  - Run `npm run build`, then `npm test`, from the repo root. Both must pass with 0 failed and 0 skipped. Write down the passed count for the report.
  - Ensure all tests pass, ask the user if questions arise.
  - Files: none

- [x] 16. Write the delivery report
  - Complete `.kiro/specs/city-as-data/delivery-report.md` with: test counts before and after, build result, `m3: pass`, `gate: pass`, the `git check-ignore` output, the three scope check outputs, the version 0.9.0 evidence, and the action versions with their commit SHAs and how each was verified.
  - Name the file and function that enforces each of C1, C2, C3, C8, C13, C20, C32, C33, C34 and C40 as this feature carries them. Mention `queryFieldList` as the new read-only metadata path and the files it touches.
  - State that the owner must still turn on branch protection and the required check in GitHub settings, since that is out of scope here.
  - Write every path as a repository-relative path. Rewrite any absolute path in quoted command output before quoting it. No drive letter, no user folder name.
  - Follow the writing rules: plain English, no em-dashes.
  - Run `npx vitest run test/deliveryReport.paths.test.ts` from `packages/sources`. Done only when it passes.
  - Files: `.kiro/specs/city-as-data/delivery-report.md`
  - _Requirements: 21.1, 21.2, 21.3, 21.4, 21.7, 21.8, 21.9, 21.10_

## Notes

- No task is optional. Property tests and example tests are all required, and each property is its own task tagged with its design property number and requirements.
- Each property test file opens with a short comment saying what the file does not cover, as the structure rules require.
- Fixtures are recorded from live responses only and are never typed by hand. No task in this plan records a new fixture. The throwaway city in task 14.2 is removed.
- Requirement 4.2 and the delivery obligations that are not code are covered by tasks 11.1 and 16, and are checked by the owner at review.
- Enabling branch protection and required checks in GitHub is out of scope.
- Tasks 6.1, 6.2 and 6.3 all write `packages/sources/scripts/agent-scope.ts`, so they sit in three separate waves. Tasks 1.1 and 16 both write the delivery report and sit in separate waves.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "2.1", "2.2", "3.1", "3.2"] },
    { "id": 2, "tasks": ["2.3", "3.3", "3.4", "3.5", "3.6", "3.7", "5.1", "5.2", "5.3", "6.1"] },
    { "id": 3, "tasks": ["2.4", "2.5", "2.6", "4.1", "5.4", "6.2"] },
    { "id": 4, "tasks": ["4.2", "4.3", "4.4", "5.5", "5.6", "5.7", "5.8", "5.9", "6.3"] },
    { "id": 5, "tasks": ["7"] },
    { "id": 6, "tasks": ["6.4", "6.5", "6.6", "6.7", "6.8", "6.9", "6.10", "6.11", "6.12", "6.13", "6.14", "6.15", "6.16", "6.17", "8.1", "10.1", "10.2"] },
    { "id": 7, "tasks": ["8.2", "9.1", "10.3", "10.4"] },
    { "id": 8, "tasks": ["8.3", "8.4", "8.5", "8.6", "8.7", "9.2", "9.3", "9.4"] },
    { "id": 9, "tasks": ["11.1", "11.2", "11.3", "12.1"] },
    { "id": 10, "tasks": ["13"] },
    { "id": 11, "tasks": ["14.1"] },
    { "id": 12, "tasks": ["14.2"] },
    { "id": 13, "tasks": ["15"] },
    { "id": 14, "tasks": ["16"] }
  ]
}
```
