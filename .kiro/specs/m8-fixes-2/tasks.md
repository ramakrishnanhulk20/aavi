# Implementation Plan: m8-fixes-2

## Overview

Fourteen independent fixes on the 0.11.2 engine (`packages/sources`) and the site (`apps/web`), then nine more fixes (tasks 22 to 30) that run after the version task. Each fix is split in two: the tests are written first and run against the unfixed code to confirm they fail (Requirement 14.15), then the fix is written and the same tests are run again to confirm they pass. Because no git command is allowed, the tests-first order is how "fails before, passes after" is shown.

The order of the plan follows Requirement 18.1: first checkpoint (task 17), fingerprints (18), tests re-run (19), prove (20), the version task (21), the new fix tasks (22 to 30), a second checkpoint (31), a conditional fingerprint re-run (32), prove (33), crosscheck (34), accuracy (35), a change report (36), then the two OWNER steps (originally 37 and 38, now 48 and 49).

The Owner added a second wave of seven fixes after task 36 ran (Requirements 19 to 27). Tasks 37 to 43 hold the fixes, task 44 is their checkpoint, and tasks 45 to 47 are the final prove, crosscheck and accuracy runs. The format validator accepts only whole task numbers, so a letter suffix such as 37 is not possible. The two OWNER steps, which were tasks 37 and 38, are renumbered 48 and 49 and keep their text. Tasks 1 to 36 keep their numbers and their text.

Rules for every task:

- A sub-task writes only the files on its `Files:` line. If a test or source file not listed turns out to need an edit, add it to that sub-task's `Files:` line first, and check that no other sub-task in the same wave lists it.
- Each fix names a class of bug. Before it edits, the fix task searches the repository for every instance of the class (the search terms are written in the task), fixes all of them, and adds each further file it finds to its `Files:` line first.
- Each new test's title starts with its invariant, for example `C7: a row whose suffix differs is never kept`. A test with no invariant starts with `hygiene:`.
- No task touches `packages/power` or the root `package.json`. No task touches any `package-lock.json` line except task 21, and there only the `@aavi/sources` entries. No task runs `npm install` or any git command.
- No task changes a version number except task 21. Tests written in tasks 22 to 30 never pin an engine version number, because the version task has already run. A version string used as plain test data in a count-drops test is not a pin.
- Only tasks 18 and 32 write a `fieldsHash` value, and each copies the value from the output of `npm run fingerprint -- <key>`.
- No task changes anything under `docs/security/`. `docs/security/threat-model.md` is edited in another chat while this spec runs, so this spec never edits it and the checkpoint checks do not count changes to it.
- The agent runs tasks 18 to 20 and 22 to 47 itself. Only tasks 48 and 49 are OWNER tasks. Task 21 starts only when the owner says `kiro-power` is done, and tasks 22 to 49 start only after task 21 is done.
- Fixtures use public or commercial buildings only (C40). No file written by this plan holds a street name or a full address. Where a test needs a house number with a suffix, it builds the text from parts, for example a house number such as 123 and a suffix such as 1/2.
- Property tests are required, one per design property, each tagged `Feature: m8-fixes-2, Property N: <text>`, with at least 100 runs (`RUNS` and `RUNS_HEAVY` from `packages/sources/test/helpers/propertyConfig.ts`). The design lists no numbered property for Requirements 14 and 16. Their property tests are tagged `Feature: m8-fixes-2, <invariant>: <text>` instead. Requirement 10 has Property 16.
- A test file opens with a short comment saying what it does not cover.
- Engine paths in sub-task text are relative to `packages/sources`. Web paths are relative to `apps/web`. `Files:` lines give paths from the repository root.
- Tests in `apps/web` read the engine through its built `dist`. After an engine change that a web task depends on, rebuild the engine with its existing build script. This is not an install and writes only generated output (`packages/sources/dist` and the generated registry). Only the sub-tasks that say "rebuild" do it, and never in the same wave as another sub-task that edits engine source.

Rules for tasks 37 to 47 (they add to the rules above and replace any rule that conflicts):

- Test rule (Requirement 26). In each fix task, write the tests first, run them against the code as it is now, and record the failing line in the task before any code edit. A test that fails only because a name, a signature or a test seam is new does not count as failing. Where a test needs a new seam, a sub-task adds the bare seam first, with no change of behavior (37.1 and 40.1), and the failing line is recorded after it. A test's oracle is never the function under test.
- Each fix names a class of bug. Each fix task opens with a "Class of bug" line and a search instruction, and fixes every instance of the class. A file the search finds is added to the `Files:` line of the sub-task that edits it before that sub-task starts, and no other sub-task in the same wave may list it.
- No two sub-tasks in one wave write the same file. The checkbox status of `tasks.md` and the failing line a test sub-task records in its own task are not counted as shared writes.
- No task of 37 to 47 edits a spec file, a `fieldsHash`, a version number, `packages/power`, the root `package.json` or `package-lock.json`. If a fix needs one, the agent stops and asks the Owner.
- The agent rebuilds the engine once, in 40.5, after every engine edit of 37 to 41, and before the one site edit that reads the new engine code (40.6). No other task rebuilds.
- The agent runs tasks 37 to 47 itself. No task of the wave is an OWNER task.

## Tasks

- [x] 1. Structure check covers every field a spec reads (C14)
  - [x] 1.1 Write property test for Property 1: `specFingerprint` refuses a live list missing a covered name
    - For any spec shape (ArcGIS, Socrata, CKAN with and without an address table) and any live list lacking one covered name, `specFingerprint` returns `'fields-missing'`.
    - Fails before the fix because `specFingerprint` does not exist.
    - **Property 1: `specFingerprint` refuses a live list missing a covered name**
    - **Validates: Requirements 1.6, 1.12**
    - Files: `packages/sources/test/feed.specFingerprint.property.test.ts` (new)
    - _Requirements: 1.2, 1.6, 1.12_

  - [x] 1.2 Write property test for Property 2: a Pittsburgh-joined field is looked up under its prefixed name
    - A list holding every covered name as `l.<name>` or `a.<name>` per `fieldListPrefix` gives a hash. Renaming or dropping one prefixed name gives `'fields-missing'`.
    - Fails before the fix because `fieldListPrefix` does not exist and the lookup uses unprefixed names.
    - Extended by task 26.1 to cover a name read from both tables.
    - **Property 2: A Pittsburgh-joined field is looked up under its prefixed name**
    - **Validates: Requirements 1.5, 1.11**
    - Files: `packages/sources/test/dialect.ckan.fieldPrefix.property.test.ts` (new)
    - _Requirements: 1.5, 1.11_

  - [x] 1.3 Write regression tests for the structure check
    - One case per spec: remove one covered name from the live list, expect `source-changed` from `checkFields`. One case where Pittsburgh's joined field changes and gives `source-changed`.
    - Check that `fieldCoverage` includes `exclude.field` and every join key, and that `checkDuplicateFields` and `fieldCoverage` come from the same field lister.
    - The spec scan test fails for any spec whose `fieldsHash` equals the empty-list hash.
    - The `fingerprint` command exits non-zero and prints the missing names. The gate fails and prints the missing names.
    - Update the field-list test helper so a table shape serves its real field names, not an empty list.
    - Update the exports test to expect `fieldCoverage` and `specFingerprint`, and no `fingerprintFields`.
    - Each of these fails on the unfixed code (C14).
    - Files: `packages/sources/test/feed.specFingerprint.test.ts` (new), `packages/sources/test/specs.fieldsHashNotEmpty.test.ts` (new), `packages/sources/test/helpers/fieldListStub.ts`, `packages/sources/test/fingerprint.test.ts`, `packages/sources/test/gate.fieldsHash.test.ts`, `packages/sources/test/index.fingerprintExports.test.ts`
    - _Requirements: 1.1, 1.3, 1.4, 1.6, 1.7, 1.8, 1.9, 1.10, 1.11_

  - [x] 1.4 Implement `fieldCoverage`, `specFingerprint` and `fieldListPrefix`
    - Add `fieldCoverage(spec)` built from `declaredParts` plus the fixed spec fields in design section "fieldCoverage". Remove `fingerprintFields`.
    - Add `specFingerprint(spec, liveFields)` returning a hash or `'fields-missing'`. Add the exported `fieldListPrefix` in the CKAN dialect and have its own `column()` use it.
    - Make `checkDuplicateFields` use `fieldCoverage`. Switch `checkFields`, `sample.ts`, `scripts/fingerprint.ts` and `scripts/gate.ts` to `specFingerprint`. No other code filters a live list by covered names.
    - Replace the `fingerprintFields` export in `index.ts` with `fieldCoverage` and `specFingerprint`.
    - Invariant: C14. Run tasks 1.1 to 1.3 and confirm they now pass.
    - Files: `packages/sources/src/feed.ts`, `packages/sources/src/dialects/ckan.ts`, `packages/sources/src/spec.ts`, `packages/sources/src/route.ts`, `packages/sources/src/sample.ts`, `packages/sources/scripts/fingerprint.ts`, `packages/sources/scripts/gate.ts`, `packages/sources/src/index.ts`
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8_

- [x] 2. Lead words raise the answer at run time (C1, C2)
  - [x] 2.1 Write property test for Property 5: a raise-only value naming lead or galvanized never leaves the answer milder
    - Generate a base class, a class map and a raise-only raw value absent from the map. Lead text gives `lead`. Galvanized text over an `unknown` base gives `galvanized-requiring-replacement`. Otherwise the class is unchanged.
    - Fails before the fix because an unlisted raise-only value is read as `unknown` and raises nothing.
    - **Property 5: A raise-only value that names lead or galvanized never leaves the answer milder**
    - **Validates: Requirements 4.3, 4.4, 4.6, 4.9**
    - Files: `packages/sources/test/classify.raiseOnlyText.property.test.ts` (new)
    - _Requirements: 4.3, 4.4, 4.6, 4.9_

  - [x] 2.2 Write property test for Property 6: an official value absent from its class map always reads unknown
    - Any official raw value absent from its map classifies as `unknown`, even when its text names lead or galvanized. This pins C1 and passes before and after the fix, so it guards against the fix widening official parts.
    - **Property 6: An official value absent from its class map always reads unknown**
    - **Validates: Requirements 4.5**
    - Files: `packages/sources/test/classify.officialAbsent.property.test.ts` (new)
    - _Requirements: 4.5_

  - [x] 2.3 Write regression tests for lead words
    - Raise-only "LEAD GOOSENECK" absent from the map raises a non-lead base to lead. An official value with the same text stays `unknown`.
    - Move the predicate's import: the predicate test and the class-map spec test import `namesLead` and `namesGalvanized` from `src/leadWord.js` and define no copy. Keep the reviewed exception list unchanged.
    - Fails before the fix because `src/leadWord.ts` does not exist and the classifier does not raise.
    - Amended by task 23: the predicate moved here still holds a hedge list. Task 23 replaces it with the denial rule and removes the second copy of the hedge words in the predicate test's own oracle.
    - Files: `packages/sources/test/classify.raiseOnlyText.test.ts` (new), `packages/sources/test/leadWordPredicate.property.test.ts`, `packages/sources/test/specs.leadWordHits.test.ts`
    - _Requirements: 4.1, 4.2, 4.7, 4.8_

  - [x] 2.4 Implement run-time lead-word raising
    - Move `namesLead` and `namesGalvanized` to `src/leadWord.ts` as they are. Add `raiseFromText` and the extended `applyRaise` in the classifier. Leave official parts and listed raise-only values as they are. Show the raw value as the city wrote it.
    - Task 23 changes the hedge list inside `namesLead` to the denial rule. This sub-task does not.
    - Invariants: C1, C2. Run tasks 2.1 to 2.3 and confirm they now pass.
    - Files: `packages/sources/src/leadWord.ts` (new), `packages/sources/src/classify.ts`
    - _Requirements: 4.1, 4.3, 4.4, 4.5, 4.6_

- [x] 3. A fraction or suffix on the house number is checked locally (C7, C9)
  - [x] 3.1 Write property test for Property 7: a kept row's fraction or suffix matches the matched address's
    - Generate rows and a matched address with and without a fraction or letter suffix. No kept row differs from the matched address's fraction or suffix.
    - Fails before the fix because `HomeKey` carries no fraction and no row is dropped for one.
    - Amended by task 22: the home's value is `suffix`, read by the one `readSuffix` function, and the generators build home and rows through the parser. Task 22.2 rewrites this file.
    - **Property 7: A kept row's fraction or suffix always matches the matched address's**
    - **Validates: Requirements 5.1, 5.2, 5.6, 5.7**
    - Files: `packages/sources/test/address.fraction.property.test.ts` (new)
    - _Requirements: 5.1, 5.2, 5.6, 5.7_

  - [x] 3.2 Write regression tests for the fraction check
    - For each dialect that publishes a fraction: row "123 1/2" against matched "123", and row "123" against matched "123 1/2", each giving no kept row. A letter suffix case in both directions. An identical fraction on both sides keeps the row.
    - The verdict `drop-fraction-differs` converts to `drop`.
    - Update the existing `HomeKey` literals to carry `fraction`, and the verdict word lists to include the new verdict.
    - Fails before the fix because the verdict and the `fraction` key do not exist.
    - Amended by task 22: the `fraction` key becomes `suffix` and every literal is renamed in task 22.4. The verdict name stays.
    - Files: `packages/sources/test/confirm.fractionDiffers.test.ts` (new), `packages/sources/test/confirm.rowPasses.test.ts`, `packages/sources/test/confirm.rowVerdict.test.ts`, `packages/sources/test/confirm.unitPresent.property.test.ts`, `packages/sources/test/accuracy.privacy.property.test.ts`, `packages/sources/test/accuracy.wrongRecordLine.property.test.ts`
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6_

  - [x] 3.3 Implement the local fraction comparison
    - Add `fraction` to `HomeKey` and read it in `splitMatched`. In `rowPasses`, drop a row when its fraction or suffix differs from the matched address's, compared locally on trimmed upper-case text, never through the city's filter. Add `drop-fraction-differs` to `RowVerdict` and to the `drop` group in `toConfirmResult`. Add it to the verdict list in the accuracy script.
    - Amended by task 22: this sub-task read a fraction only. Task 22.5 replaces it with the one `readSuffix` function for the matched address and every row.
    - Invariants: C7, C9. Run tasks 3.1 and 3.2 and confirm they now pass.
    - Files: `packages/sources/src/address.ts`, `packages/sources/src/confirm.ts`, `packages/sources/scripts/accuracy.ts`
    - _Requirements: 5.1, 5.2, 5.3_

- [x] 4. The scope check prints every key outside the class maps (C33)
  - [x] 4.1 Write property test for Property 9: the scope check prints a line for any two specs that differ outside their class maps
    - Generate two specs differing at any key path outside a `classMap`. The printed match-field diff is not empty.
    - Fails before the fix because the check reads a fixed key list and misses other keys.
    - **Property 9: The scope check prints a line for any two specs that differ outside their class maps**
    - **Validates: Requirements 7.1, 7.4, 7.5, 7.8**
    - Files: `packages/sources/test/agentScope.matchFieldWalk.property.test.ts` (new)
    - _Requirements: 7.1, 7.4, 7.5, 7.8_

  - [x] 4.2 Write regression tests for the scope check
    - One case per key: `addressField`, `addressPattern`, `resource`, `addressTable`, `dialect`, `asOf`, and the endpoint path with the host unchanged. A key never seen by the code is printed. An added or removed key is printed. A `classMap` change is still reported only by the class-map diff.
    - Update the existing match-field tests where they relied on the fixed list or on the same-host endpoint exemption.
    - Fails before the fix for each key in the list above.
    - Files: `packages/sources/test/agentScope.unseenKey.test.ts` (new), `packages/sources/test/agentScope.matchFields.test.ts`, `packages/sources/test/agentScope.matchFieldDiff.property.test.ts`
    - _Requirements: 7.2, 7.3, 7.5, 7.6, 7.7_

  - [x] 4.3 Implement the walking match-field diff
    - Replace `TOP_LEVEL_MATCH_FIELDS` and `matchValues` with `walkMatchValues`, which visits every key at any depth except inside a `classMap`, and prints the full key path. Drop the same-host endpoint exemption.
    - Invariant: C33. Run tasks 4.1 and 4.2 and confirm they now pass.
    - Files: `packages/sources/scripts/agent-scope.ts`
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5_

- [x] 5. Builder instructions match the generated registry (C14, C33)
  - [x] 5.1 Write tests for the instruction text
    - A test fails when `structure.md` or the unknown-source hint contains the words "import line". A test that the hint mentions `fingerprint`. A test that `structure.md` says the registry is generated from `sources/*.json` and names the step "run `npm run fingerprint -- <key>` and paste the value into `fieldsHash`". A test that the other rules in `structure.md` are still present.
    - Update the existing gate-hook test that pins the old hint text.
    - Fails before the fix because both texts still name the import line.
    - Files: `packages/sources/test/structureDoc.test.ts` (new), `packages/sources/test/hooks/cityGate.hint.test.ts` (new), `packages/sources/test/hooks/cityGate.test.ts`
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5_

  - [x] 5.2 Rewrite the instruction text
    - Replace the one sentence in `structure.md` about adding a city, as worded in the design. Replace `UNKNOWN_SOURCE_HINT` in the city gate hook script. Change no other rule.
    - Invariants: C14, C33. Run task 5.1 and confirm it now passes.
    - Files: `.kiro/steering/structure.md`, `.kiro/hooks/scripts/city-gate.mjs`
    - _Requirements: 12.1, 12.2, 12.3, 12.5_

- [x] 6. The store client reads no PG variable (C49)
  - [x] 6.1 Write tests for the store client config
    - Set `PGHOST` and `PGSSLMODE` to values that differ from the explicit settings, build the reader pool, and assert its config holds the explicit values. The env-reads test loads `db.ts` and fails when any `PG`-prefixed key is read. Keep the check that the site reads no variable beyond its own.
    - Fails before the fix because the pool config sets no explicit `ssl`, so `PGSSLMODE` can apply.
    - Amended by task 25: task 25.4 extends both files to every `PG` variable and to every pg client.
    - Files: `apps/web/test/db.pgEnv.test.ts` (new), `apps/web/test/env.reads.property.test.ts`
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5_

  - [x] 6.2 Set the pool config explicitly
    - Add `ssl: { rejectUnauthorized: true }` to the `pg.Pool` config in `readerPool`, with the connection string and numeric options unchanged.
    - Amended by task 25: the pool is built from `storeSettings` with no connection string. Task 25.5 replaces this config.
    - Invariant: C49. Run task 6.1 and confirm it now passes.
    - Files: `apps/web/src/db.ts`
    - _Requirements: 10.1, 10.2_

- [x] 7. The live proof checks the whole answer (C49, C5)
  - [x] 7.1 Write tests for the answer check
    - Cases that each fail the run: an answer with only `state`, `source`, `class` and `matchedAddress`; an answer missing one answer key; an answer with an extra key; a `sourceUrl` that is not https; a `sourceUrl` that does not parse; an `asOf` that `validAsOf` refuses. A test that the key list the proof checks equals the key list the lookup route sends.
    - Update the existing key-set property test where its answer fixtures hold fewer than the 11 keys.
    - Fails before the fix because the proof accepts a partial answer and does not check `sourceUrl` or `asOf` on the lookup answer.
    - Files: `apps/web/test/proveLive.answerKeys.test.ts` (new), `apps/web/test/proveLive.test.ts`, `apps/web/test/proveLive.keySet.property.test.ts`
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6_

  - [x] 7.2 Check the whole answer shape in the proof script
    - Make `answerKeyProblem` use `hasExactKeys` against `ANSWER_KEYS`. In `runLookupCase`, parse `sourceUrl` with the WHATWG `URL` parser and require `https:`, and check `asOf` through `validAsOf`.
    - Invariants: C49, C5. Run task 7.1 and confirm it now passes.
    - Files: `apps/web/scripts/prove-live.ts`
    - _Requirements: 9.1, 9.2, 9.3, 9.4_

- [x] 8. The fallback never exceeds a label's own cap (C45, C38)
  - [x] 8.1 Write property test for Property 10: the fallback limiter never allows more draws than a label's own cap
    - For any label cap from 1 to 1000, with the counter store failing, at most `min(20, cap)` draws are allowed in one window.
    - Fails before the fix because the fallback uses a fixed 20 for every label.
    - **Property 10: The fallback limiter never allows more draws in one window than a label's own cap**
    - **Validates: Requirements 8.1, 8.2, 8.4, 8.5**
    - Files: `apps/web/test/limits.countRefresh.property.test.ts`
    - _Requirements: 8.1, 8.2, 8.4, 8.5_

  - [x] 8.2 Write regression tests for the fallback cap
    - A counter store whose `eval` and `evalsha` throw: the 7th count-refresh draw is refused. A label whose own cap is above 20 has a fallback cap of 20. Update the existing limiter test for the new `allowLabel(label, ownCap)` signature.
    - Fails before the fix for the 7th draw.
    - Files: `apps/web/test/limits.fallbackCap.test.ts` (new), `apps/web/test/limits.test.ts`
    - _Requirements: 8.1, 8.2, 8.3, 8.4_

  - [x] 8.3 Pass each label's own cap to the fallback
    - Add `fallbackCap(ownCap)` returning `min(20, ownCap)`. Change `allowLabel` to take the cap, and pass `labelCap(label)` from `limits.ts` on the failure path.
    - Invariants: C45, C38. Run tasks 8.1 and 8.2 and confirm they now pass.
    - Files: `apps/web/src/fallbackLimiter.ts`, `apps/web/src/limits.ts`
    - _Requirements: 8.1, 8.2, 8.4_

- [x] 9. One engine rule lists count drops (C15)
  - [x] 9.1 Write property test for Property 8: `countDrops` compares lead and unknown each on its own
    - Generate days with any status, any package version and non-negative counts. A day is listed when it is ok, has a base, and lead, or unknown, fell by more than 10 percent from the base, each count on its own. The base is the nearest earlier ok day. A zero base count is not compared. An exact 10 percent fall is not listed. A non-ok day is never listed and never a base.
    - Fails before the fix because the engine exports no `countDrops`.
    - Amended by task 24: the base is the nearest earlier ok day of the same package version, with one base per version. This sub-task first wrote a single base that a version change replaced. Task 24.1 rewrites this file.
    - **Property 8: `countDrops` lists exactly the days where lead or unknown each independently fell more than 10% from the base day**
    - **Validates: Requirements 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.16**
    - Files: `packages/sources/test/countDrops.property.test.ts` (new)
    - _Requirements: 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.16_

  - [x] 9.2 Write property test for Property 12: `fell` holds exactly the counts whose own rule fired
    - For any returned `CountDrop`, `baseDay` is the nearest earlier ok day. `fell` has an entry for `lead` or `unknown` if and only if that count's base value is above zero and the day's value is strictly more than 10 percent below it. Each entry's `before` is that count on the base day and `after` is that count on the listed day. `fell` is never empty and never holds one count twice.
    - Fails before the fix because the engine exports no `countDrops`.
    - Amended by task 24: `baseDay` is the nearest earlier ok day of the same package version. Task 24.3 rewrites this file.
    - **Property 12: `fell` holds exactly the counts whose own rule fired, measured from the base day**
    - **Validates: Requirements 6.10, 6.11, 6.19**
    - Files: `packages/sources/test/countDrops.fell.property.test.ts` (new)
    - _Requirements: 6.10, 6.11, 6.19_

  - [x] 9.3 Write regression tests for `countDrops`
    - Detroit's lead falling from 17,126 to 0 with unknown unchanged lists the day. Lead rising while unknown falls 11 percent lists the day. Not listed: a non-ok day itself, a zero base, a first day. A day after a non-ok day whose count falls by more than 10 percent from the nearest earlier ok day is listed.
    - Check the shape `{ day, baseDay, fell: [{ count, before, after }] }`: `fell` holds only lead when only lead fell, only unknown when only unknown fell, and both, lead first, when both fell, with the right `before` and `after` values.
    - Fails before the fix because the engine function does not exist.
    - Amended by task 24: the version-change case moves to task 24.4, which lists a returning version's drop. Task 24.4 rewrites this file.
    - Files: `packages/sources/test/countDrops.test.ts` (new)
    - _Requirements: 6.6, 6.10, 6.11, 6.12, 6.17, 6.18, 6.19_

  - [x] 9.4 Write the engine `countDrops`
    - Create `packages/sources/src/countDrops.ts` with `countDrops(days)` over `CountDayInput` days (`day`, `status`, `version`, `counts`), returning `CountDrop[]` of `{ day, baseDay, fell: CountFall[] }`, where `CountFall` is `{ count: 'lead' | 'unknown', before, after }`. Define and export the types `CountDayInput`, `CountDrop` and `CountFall` from this file.
    - Compare lead and unknown separately with the strict integer test `after * 10 < before * 9`, skipping a zero base. A non-ok day is skipped and never a base. `fell` lists lead before unknown and only the counts that fell. Export the function and the three types from `index.ts` in task 15.
    - Amended by task 24: this sub-task kept one base, replaced at a version change. Task 24.7 keeps one base per version.
    - Invariant: C15. Run tasks 9.1 to 9.3 and confirm they now pass.
    - Files: `packages/sources/src/countDrops.ts` (new)
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.10, 6.11, 6.12_

- [x] 10. Anyone can run the four routes locally (C49)
  - [x] 10.1 Write tests for the local run
    - The `dev` script equals `next dev`. `docs/deploy.md` has a local-run section that names the variables in `.env.example`. No page, layout or middleware file exists under the site and no `NEXT_PUBLIC_` name appears. The existing route-list test still passes.
    - Fails before the fix because there is no `dev` script and no local-run section.
    - Files: `apps/web/test/dev.script.test.ts` (new)
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6_

  - [x] 10.2 Add the `dev` script and the local-run docs
    - Add `"dev": "next dev"` beside the existing scripts. Add one section to `docs/deploy.md` after "Environment variables" and before "Ignored Build Step". Do not touch the version or the `@aavi/sources` pin.
    - Run task 10.1 and confirm it now passes.
    - Files: `apps/web/package.json`, `docs/deploy.md`
    - _Requirements: 13.1, 13.2, 13.3, 13.4_

- [x] 11. Checkpoint, first group of fixes
  - Ensure all tests pass, ask the user if questions arise.
  - Confirm that every test from tasks 1 to 10 failed before its fix and passes now.

- [x] 12. Coded values hash their code and their label (C14)
  - [x] 12.1 Write property test for Property 3: a coded value's label is part of its fingerprint
    - Two field lists identical except for one label, with codes unchanged, give different `fieldFingerprint` values.
    - Fails before the fix because only codes are hashed.
    - **Property 3: A coded value's label is part of its fingerprint**
    - **Validates: Requirements 2.3, 2.4, 2.7**
    - Files: `packages/sources/test/feed.codedLabel.property.test.ts` (new)
    - _Requirements: 2.3, 2.4, 2.7_

  - [x] 12.2 Write property test for Property 4: `fieldFingerprint` ignores field and code order
    - Reordering fields, and reordering codes inside a coded field, leaves the fingerprint unchanged, using the code and label shape.
    - Fails before the fix because the list type carries plain string codes.
    - **Property 4: `fieldFingerprint` is independent of field and code order**
    - **Validates: Requirements 2.4, 2.8**
    - Files: `packages/sources/test/feed.fieldFingerprint.property.test.ts`
    - _Requirements: 2.4, 2.8_

  - [x] 12.3 Write regression tests for coded values and the scheme
    - Dallas-shaped and St. Louis-shaped cases: codes "0" to "3" keep their codes, two labels swap, the fingerprint differs and `checkFields` gives `source-changed`. A coded value with no label reads as an empty label. A fixed sample list hashed against a stored value paired with the scheme string, so a change to the hash inputs without a change to `FINGERPRINT_SCHEME` fails. `FINGERPRINT_SCHEME` equals "fields-v2". Update the field-list read tests and the stored-row tests to the code and label shape, accepting exactly two string keys per coded value.
    - Fails before the fix for each of these.
    - Files: `packages/sources/test/feed.codedLabels.test.ts` (new), `packages/sources/test/feed.fingerprintScheme.test.ts` (new), `packages/sources/test/feed.fieldList.test.ts`, `packages/sources/test/dialect.arcgis.codedValues.property.test.ts`, `packages/sources/test/censusRow.fieldsCodes.test.ts`, `packages/sources/test/censusRow.fieldsCodes.property.test.ts`
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9_

  - [x] 12.4 Implement coded values with labels and the scheme name
    - `codesOf` returns `{ code, label }` pairs, with an empty label when none is published. `FieldInfo.codes`, the field-list validation and its sort use that shape. `fieldFingerprint` hashes code plus label. Add `export const FINGERPRINT_SCHEME = 'fields-v2'`. Loosen the stored-row `codesOk` to exactly `{ code, label }` string pairs and no wider.
    - Invariant: C14. This changes the stored hash of every source with coded values, which agent task 18 re-fingerprints. Run tasks 12.1 to 12.3 and confirm they now pass.
    - Files: `packages/sources/src/feed.ts`, `packages/sources/src/dialects/arcgis.ts`, `packages/sources/src/censusRow.ts`
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.10_

- [x] 13. The counter-store requester stops reading at its cap (C21)
  - [x] 13.1 Write property test for Property 11: the requester never holds more than one chunk past the cap
    - A streamed body longer than 100,000 characters, in chunks of any size, makes `readCapped` throw once the cap is passed, with at most one chunk decoded beyond the cap, and the reader is cancelled.
    - Fails before the fix because the whole body is buffered before the length check.
    - **Property 11: The Store_Requester's read never holds more than one chunk past the cap**
    - **Validates: Requirements 11.1, 11.2, 11.3**
    - Files: `apps/web/test/limits.storeRequesterCap.property.test.ts` (new)
    - _Requirements: 11.1, 11.2, 11.3_

  - [x] 13.2 Write regression test for a body exactly at the cap
    - A body of exactly 100,000 characters is accepted. A body one character over fails the call.
    - Files: `apps/web/test/limits.storeRequester.test.ts` (new)
    - _Requirements: 11.2, 11.4_

  - [x] 13.3 Read the reply as a capped stream
    - Add `readCapped(response, maxChars)` and use it in `storeRequester` in place of `response.text()`. Cancel the reader and throw when the cap is passed.
    - Invariant: C21. Run tasks 13.1 and 13.2 and confirm they now pass.
    - Files: `apps/web/src/limits.ts`
    - _Requirements: 11.1, 11.2_

- [x] 14. The proof number checks Detroit's fields first (C14, C38)
  - [x] 14.1 Write tests for the Detroit field check
    - Changed Detroit field list: the count route answers `source-changed` with no number and makes no census call. Matching list: it gives the number. Field list unreadable: `source-unavailable`, no number, no census call. The field-list read uses the same 15-minute cache and the same per-source draw cap as a lookup.
    - Update the existing count tests where they assume no field read happens.
    - Fails before the fix because the route runs the census without a field check.
    - Files: `apps/web/test/routes.count.fieldCheck.test.ts` (new), `apps/web/test/routes.count.test.ts`, `apps/web/test/routes.count.budget.test.ts`
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.6, 3.7_

  - [x] 14.2 Check fields before the Detroit census
    - Call `checkFields` for `detroit` before the census call, on the shared cache. On `source-changed` or `source-unavailable`, answer that state with no number and no census call. Rebuild the engine first so the route sees the task 1 change.
    - Invariants: C14, C38. Run task 14.1 and confirm it now passes.
    - Files: `apps/web/app/api/count/route.ts`
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5_

- [x] 15. The engine exports its new names
  - [x] 15.1 Write the export test
    - The entry point exports the values `namesLead`, `namesGalvanized`, `countDrops` and `FINGERPRINT_SCHEME` (equal to "fields-v2"). The test also imports the types `CountDrop`, `CountFall` and `CountDayInput` and uses each in a typed value, so the type check fails if one is missing.
    - Fails before the fix because none is exported.
    - Files: `packages/sources/test/index.newExports.test.ts` (new)
    - _Requirements: 2.5, 4.1, 6.1_

  - [x] 15.2 Export them from the entry point
    - Add the four values and the three types (`CountDrop`, `CountFall`, `CountDayInput`) to `index.ts`. Rebuild the engine so the site sees them.
    - Invariant: C8. Run task 15.1 and confirm it now passes.
    - Files: `packages/sources/src/index.ts`
    - _Requirements: 2.5, 4.1, 6.1_

- [x] 16. The site uses the engine's `countDrops` (C15, C8)
  - [x] 16.1 Write property test for Property 8 on the site
    - This is the site's old Property 26 test, rewritten. It checks that `cities.ts` keeps no copy of the rule and that the days it shows equal the day strings of the engine's `countDrops` output for the same stored days, with versions carried through. The rule is stated as Property 8 (per-class, nearest earlier ok day of the same version).
    - **Property 8: `countDrops` lists exactly the days where lead or unknown each independently fell more than 10% from the base day**
    - **Validates: Requirements 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.13, 6.14, 6.16**
    - Fails before the fix because the site sums lead and unknown and ignores the version.
    - Amended by task 24: task 24.5 extends this file with the returning-version sequence.
    - Files: `apps/web/test/cities.countDrops.property.test.ts`
    - _Requirements: 6.2, 6.3, 6.4, 6.5, 6.6, 6.13, 6.14, 6.16_

  - [x] 16.2 Write regression tests for the cities page data, through the site's own code path
    - Build stored rows and run them through `shapeCities` in `cities.ts`, not only the engine function. Detroit's lead falling from 17,126 to 0 with unknown unchanged lists the day. Lead rising while unknown falls 11 percent lists the day.
    - A non-ok day, a zero base and a first day are not listed. A day after a non-ok day that falls more than 10 percent from the nearest earlier ok day of the same version is listed. The day strings and the city entry shape are the same as today.
    - Fails before the fix for the first two cases.
    - Amended by task 24: the version-change case moves to task 24.6, which holds the returning-version sequence. Task 24.6 extends this file.
    - Files: `apps/web/test/cities.test.ts`
    - _Requirements: 6.14, 6.15, 6.17, 6.18, 6.20_

  - [x] 16.3 Import `countDrops` from the engine and carry the version
    - Delete the site's own `countDrops`. Add `version: string` to `CityDay`, filled from each stored row (the query in `db.ts` already selects `version`, so `db.ts` does not change). In `shapeCities`, build the `CountDayInput` list (`day`, `status`, `version`, `counts`) from the `CityDay` list, call the engine's `countDrops`, and map each `CountDrop` to its `day` string. The city entry shape stays the same.
    - Update the Property 26 text in the earlier `m8-fixes` design to state the per-class rule in Requirements 6.2 to 6.9. Task 24.7 adds the per-version base to that text.
    - Invariants: C15, C8. Run tasks 16.1 and 16.2 and confirm they now pass.
    - Files: `apps/web/src/cities.ts`, `.kiro/specs/m8-fixes/design.md`
    - _Requirements: 6.13, 6.14, 6.15, 6.16_

- [x] 17. Checkpoint, all code fixes
  - Ensure all tests pass, ask the user if questions arise.
  - Confirm that no file under `packages/power` changed, that the root `package.json` and `package-lock.json` are untouched, and that no version number changed.
  - Confirm that every file under `docs/security/` other than `docs/security/threat-model.md` is unchanged. Ignore any change to `docs/security/threat-model.md`, which is edited in another chat.
  - Expect tests that compare a stored `fieldsHash` with a live list of a coded-value source to fail until task 18. List them and do not edit any `fieldsHash` in this task.

- [x] 18. Re-fingerprint the ten sources and write the hashes
  - The agent runs this. For each of the ten source keys (`akron`, `dallas`, `dc`, `denver`, `detroit`, `norfolk`, `nys`, `philadelphia`, `pittsburgh`, `stlouis`), run `npm run fingerprint -- <key>`.
  - Write into that source's `fieldsHash` exactly the value the command printed, copied from its output. Never type a value from memory and never work one out.
  - If the command refuses a key, stop. Report the refusal and the printed missing names. Leave that source's file unedited and do not continue to the next task.
  - Files: `packages/sources/sources/akron.json`, `packages/sources/sources/dallas.json`, `packages/sources/sources/dc.json`, `packages/sources/sources/denver.json`, `packages/sources/sources/detroit.json`, `packages/sources/sources/norfolk.json`, `packages/sources/sources/nys.json`, `packages/sources/sources/philadelphia.json`, `packages/sources/sources/pittsburgh.json`, `packages/sources/sources/stlouis.json`
  - _Requirements: 2.10, 14.1, 14.2, 14.3_

- [x] 19. Re-run the tests after the hashes are written
  - The agent runs the engine and site test suites once with `--run` and reports the counts. It edits no file.
  - Ensure all tests pass, ask the user if questions arise.
  - Files: none
  - _Requirements: 14.1_

- [x] 20. Run `npm run prove`
  - The agent runs `npm run prove` and reports its result. It edits no file.
  - Files: none
  - _Requirements: 14.1, 14.4_

- [x] 21. STOP: start only when the owner says kiro-power is done. Bump the version to 0.12.0 by hand
  - The agent does this by hand only after the owner says `kiro-power` is done. No earlier task changes any version number. No `npm install` and no git command.
  - `packages/sources/package.json`: `version` from 0.11.2 to 0.12.0.
  - `apps/web/package.json`: change only the `@aavi/sources` pin from "0.11.2" to "0.12.0". The `apps/web` version stays 0.1.0.
  - `package-lock.json`: change only the `@aavi/sources` entries, which are the dependency line under the `apps/web` package and the `packages/sources` package entry. Change no other line.
  - Update every test that pins 0.11.2 to 0.12.0, including test names and messages. The search for `0.11.2` outside `node_modules` found these test files: `package.version.test.ts` (package.json and the lockfile entry), `package.test.ts` (package.json version, the pack test name, the packed version and filename), `bundle.test.ts`, `census.test.ts` and `census.property.test.ts` (the stamped census version). Search again before editing and add any further file to this Files line first. A version string used as plain data in a count-drops test (`countDrops*` and `cities*` test files) is not a pin, so leave it.
  - Leave `packages/power` and the root `package.json` as they are. Do not edit `packages/sources/dist`, which a build regenerates.
  - Run the engine and site test suites once with `--run` and report the counts.
  - Files: `packages/sources/package.json`, `apps/web/package.json`, `package-lock.json` (the two `@aavi/sources` entries only), `packages/sources/test/package.version.test.ts`, `packages/sources/test/package.test.ts`, `packages/sources/test/bundle.test.ts`, `packages/sources/test/census.test.ts`, `packages/sources/test/census.property.test.ts`
  - _Requirements: 14.7, 14.8, 14.9, 14.10, 14.12, 14.13, 14.14_

- [x] 22. One suffix reader for the matched address and every row (C7, C9)
  - Class of bug: a fraction or suffix that one side reads and the other side misses. Before any edit, search `packages/sources/src`, `packages/sources/scripts` and `packages/sources/test` for `splitMatched`, `rowAddress`, `fractionField`, `HomeKey`, `\.fraction` and `fraction:`. Every path that reads a fraction or suffix from an address line must call `readSuffix`. Add each further file found to the `Files:` line of the sub-task that edits it, and check that no other sub-task in the same wave lists it.
  - [x] 22.1 Write property test for Property 14: the suffix reader never reads a direction letter and reads the same value on both sides
    - A token exactly equal to N, S, E, W, NE, NW, SE or SW after the house number gives `null`. A numeric fraction, letters joined to the number (with or without a hyphen) and a single non-direction letter each give one value, the same for the matched address and for a row's address text or fraction column that carries it. An address line with none gives `null`. Houses and rows are built from parts, never typed as whole addresses.
    - Invariant: C7. Fails today because `readSuffix` does not exist.
    - **Property 14: The suffix reader never reads a direction letter and reads the same value on both sides**
    - **Validates: Requirements 5.1, 5.2, 5.3, 5.4, 5.11, 5.12**
    - Files: `packages/sources/test/address.readSuffix.property.test.ts` (new)
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.11, 5.12_

  - [x] 22.2 Rewrite the Property 7 test through the parser
    - Rewrite `address.fraction.property.test.ts` so the home comes from `splitMatched` and each row from `rowAddress`, both through `readSuffix`. Delete every generator that sets a home's `fraction` or `suffix` by hand to a value the parser can never produce. For any rows and matched address, no kept row has a suffix that differs from the matched address's, and none equals none is kept.
    - Invariants: C7, C9. Fails today because the home carries only a numeric fraction and a letter suffix is never compared.
    - **Property 7: A kept row's fraction or suffix always matches the matched address's**
    - **Validates: Requirements 5.1, 5.2, 5.5, 5.6, 5.7, 5.8, 5.10, 5.13, 5.14, 5.15**
    - Files: `packages/sources/test/address.fraction.property.test.ts`
    - _Requirements: 5.1, 5.2, 5.5, 5.6, 5.7, 5.8, 5.10, 5.13, 5.14, 5.15_

  - [x] 22.3 Write regression tests for the suffix check
    - New `confirm.suffixDiffers.test.ts`, built through `readSuffix`, `splitMatched` and `rowPasses` with a Census stub that tidies each row's address to the target's:
      - St. Louis-shaped: a row with "1/2" after the house number and a row with the letter "A" after it are each dropped for a plain matched address.
      - The reverse: a matched address with a fraction or letter suffix against a row with none gives no kept row.
      - A row with a direction letter after the same house number is kept.
      - Pittsburgh-shaped: matched "123A" against a row whose house number is 123 and whose fraction column is "A" is kept. The same matched address against a row with no suffix is dropped.
      - For each dialect that publishes a fraction, a row such as 123 1/2 against a plain matched address, and the reverse, each give no kept row. An identical value on both sides keeps the row.
    - Rewrite `confirm.fractionDiffers.test.ts` through the parser and delete each case that sets a home's fraction to a value `readSuffix` can never produce. Each new case is run against the unfixed code and must fail there. The direction-letter and identical-value cases are guards and may pass before and after.
    - Invariants: C7, C9.
    - Files: `packages/sources/test/confirm.suffixDiffers.test.ts` (new), `packages/sources/test/confirm.fractionDiffers.test.ts`
    - _Requirements: 5.8, 5.9, 5.10, 5.11, 5.12, 5.13, 5.15, 5.16_

  - [x] 22.4 Rename the `HomeKey` key in the other tests
    - Change every `HomeKey` literal from `fraction: null` to `suffix: null` and every `Pick<HomeKey, ...>` that names `fraction`. The search for `fraction:` found these files: `confirm.rowPasses.test.ts`, `confirm.rowVerdict.test.ts`, `confirm.unitPresent.property.test.ts`, `dialect.ckan.property.test.ts`, `quote.test.ts`, `route.gate.test.ts`, `rowPasses.property.test.ts`, `where.test.ts`, `where.zip.property.test.ts`, `where.property.test.ts`, `where.split.property.test.ts`. Search again before editing and add any further file to this Files line first. Do not touch `accuracy.shape.property.test.ts` or `helpers/generators.ts`, whose `fraction` is an address-shape flag and not a `HomeKey` key.
    - Invariant: C7. Fails today because the type check rejects `suffix` on `HomeKey`.
    - Files: `packages/sources/test/confirm.rowPasses.test.ts`, `packages/sources/test/confirm.rowVerdict.test.ts`, `packages/sources/test/confirm.unitPresent.property.test.ts`, `packages/sources/test/dialect.ckan.property.test.ts`, `packages/sources/test/quote.test.ts`, `packages/sources/test/route.gate.test.ts`, `packages/sources/test/rowPasses.property.test.ts`, `packages/sources/test/where.test.ts`, `packages/sources/test/where.zip.property.test.ts`, `packages/sources/test/where.property.test.ts`
    - _Requirements: 5.15_

  - [x] 22.5 Implement the one suffix reader
    - Add `readSuffix(addressLine)` in `address.ts` as the design describes: a numeric fraction, letters joined to the number (with or without a hyphen) or a single non-direction letter directly after the house number. A Direction_Letter is never a suffix.
    - Rename `HomeKey.fraction` to `HomeKey.suffix`, filled by `readSuffix(matchedAddress)`. `splitMatched` stops reading a numeric second token itself. `rowAddress` and `rowPasses` call `readSuffix` on the row's address text, and on the fraction column joined to the house number where a spec has one. `rowPasses` drops a row whose suffix differs from the home's, none equal to none, compared locally and never through the city's filter. Remove `normalizedFraction` and `fractionDiffers`, and change `choiceLocality` in the accuracy script to carry `suffix`.
    - Invariants: C7, C9. Run tasks 22.1 to 22.4 and confirm they now pass.
    - Files: `packages/sources/src/address.ts`, `packages/sources/src/confirm.ts`, `packages/sources/scripts/accuracy.ts`
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7_

- [x] 23. Lead-word denial rule (C1, C2)
  - Class of bug: a hedge word that stops a lead name from raising, or a second copy of the rule. Before any edit, search `packages/sources/src`, `packages/sources/scripts` and `packages/sources/test` for `HEDGE`, `LIKELY`, `COULD`, `UNKNOW`, `namesLead` and `namesGalvanized`. Every code path and test that decides whether a value names lead must call the one predicate and keep no hedge list. Add each further file found to the `Files:` line first.
  - [x] 23.1 Write property test for Property 13: only a denial word stops a lead name from raising
    - A value with the word LEAD or the token PB and no word from NON, NOT, NO, UNLIKELY, UNLILKELY gives true, with any other words added before, after or between, including LIKELY, COULD, POSSIBLE, SUSPECTED, UNKNOWN and UNKNOW. A value with LEAD or PB and one of the five denial words gives false. Words split at every character that is not a letter or a digit.
    - Invariants: C1, C2. Fails today because LIKELY, COULD, UNKNOWN and UNKNOW are in the hedge list.
    - **Property 13: Only a Denial_Word stops a lead name from raising**
    - **Validates: Requirements 4.10, 4.12, 4.14**
    - Files: `packages/sources/test/leadWord.denial.property.test.ts` (new)
    - _Requirements: 4.10, 4.12, 4.14_

  - [x] 23.2 Remove the second copy of the hedge rule from the predicate test
    - In `leadWordPredicate.property.test.ts`, the `oracle` holds its own hedge regex. Rewrite it to use the five denial words only, with no hedge list of its own, and drop the generator tokens whose expected result changes (the "Unknown but unlikely lead" case stays false because it holds a denial word). Keep `leadWordHit`.
    - Invariants: C1, C2. Fails today because the predicate's hedge list gives results that differ from the denial-only oracle for values such as "likely lead".
    - Files: `packages/sources/test/leadWordPredicate.property.test.ts`
    - _Requirements: 4.12_

  - [x] 23.3 Write regression tests for the denial rule on the St. Louis spec
    - New `classify.leadWordDenial.test.ts`. On St. Louis's spec with a non-lead base, the raise-only values "LIKELY LEAD", "LEAD, STATUS UNKNOWN" and "COULD BE LEAD" each give `lead`. "NON-LEAD", "NOT LEAD" and "NO LEAD" leave the answer unchanged. The raw value shown equals the text the city wrote, raised or not. An official value with the same text stays `unknown` (a guard that passes before and after).
    - Invariants: C1, C2. The three raising cases fail today. The rest are guards.
    - Files: `packages/sources/test/classify.leadWordDenial.test.ts` (new)
    - _Requirements: 4.10, 4.11, 4.13_

  - [x] 23.4 Record the crosscheck baseline before the fix
    - The agent rebuilds the engine, then runs `npm run crosscheck` on the code as it is, and keeps only the counts per class in its report. It writes no file and prints no address (C40). The comparison in sub-task 23.6 uses this baseline.
    - Files: none
    - _Requirements: 4.16_

  - [x] 23.5 Replace the hedge list with the denial rule and resolve flagged keys
    - In `leadWord.ts`, replace the hedge list with the denial words NON, NOT, NO, UNLIKELY and UNLILKELY, split into words at every character that is not a letter or a digit, for lead and for galvanized.
    - Run the class-map test (`specs.leadWordHits.test.ts`). It now flags more official keys. For each flagged key, either move the key to the lead class in its spec file or add it to the reviewed exception list in that test with a one-line reason. Keep every entry that exists today. A key that moves to the lead class is a change toward the more severe class (C2). Add each spec file that changes to this `Files:` line first.
    - Invariants: C1, C2. Run tasks 23.1 to 23.3 and confirm they now pass.
    - Files: `packages/sources/src/leadWord.ts`, `packages/sources/test/specs.leadWordHits.test.ts`, `packages/sources/sources/<key>.json` (only the specs that hold a moved key; add each by name before editing)
    - _Requirements: 4.1, 4.2, 4.7, 4.10, 4.12, 4.15_

  - [x] 23.6 Run the crosscheck after the fix and report the change
    - Runs in the wave after the engine rebuild of sub-task 24.8. The agent runs `npm run crosscheck` and compares its counts with the baseline from 23.4. It reports how many rows change class and in which direction. No row may become milder. If any row becomes milder, the agent stops and reports it (C2). It writes no file and prints no address.
    - Files: none
    - _Requirements: 4.16_

- [x] 24. Count drops use one base per package version (C15)
  - Class of bug: a base that a different version replaces, so a returning version loses its own history. Before any edit, search `packages/sources`, `apps/web` and `.kiro/specs` for `countDrops`, `\* 10 <`, `0\.9` and `baseDay`. The site keeps no copy of the rule. Add each further file found to the `Files:` line first.
  - [x] 24.1 Rewrite the Property 8 test with one base per version
    - For any days (any statuses, versions and non-negative counts), `countDrops` lists exactly the ok days that have a base of the same version, where lead or unknown, each on its own, fell strictly more than 10 percent. The base is the nearest earlier ok day of the same version. A different version between base and day does not remove the base. A zero base count is skipped. A non-ok day is never listed and never a base.
    - Invariant: C15. Fails today because a version change replaces the base.
    - **Property 8: `countDrops` lists exactly the days where lead or unknown each independently fell more than 10% from the base day**
    - **Validates: Requirements 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.16**
    - Files: `packages/sources/test/countDrops.property.test.ts`
    - _Requirements: 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.16_

  - [x] 24.2 Write property test for Property 15: one base per version, and a returning version keeps its own base
    - For any sequence where versions alternate, the base of each listed day is the nearest earlier ok day of the same version, the first ok day of each version is never listed, and moving days of other versions between two days of one version does not change whether the second is listed.
    - Invariant: C15. Fails today because the returning version's base is lost.
    - **Property 15: One base per version, and a returning version keeps its own base**
    - **Validates: Requirements 6.5, 6.6, 6.21**
    - Files: `packages/sources/test/countDrops.versionBase.property.test.ts` (new)
    - _Requirements: 6.5, 6.6, 6.21_

  - [x] 24.3 Rewrite the Property 12 test with the per-version base
    - For any returned `CountDrop`, `baseDay` is the nearest earlier ok day of the same version as the listed day. `fell` holds a count if and only if its base value is above zero and the day's value is strictly more than 10 percent below it. Each entry's `before` and `after` come from the base day and the listed day. `fell` is never empty and never holds one count twice.
    - Invariant: C15. Fails today for any sequence where a different version sits between the base and the day.
    - **Property 12: `fell` holds exactly the counts whose own rule fired, measured from the base day**
    - **Validates: Requirements 6.10, 6.11, 6.19**
    - Files: `packages/sources/test/countDrops.fell.property.test.ts`
    - _Requirements: 6.10, 6.11, 6.19_

  - [x] 24.4 Rewrite the engine regression tests for `countDrops`
    - Add the sequence: version 0.11.2 with lead 17,126, then 0.12.0, then 0.11.2 with lead 0. The third day is listed with the first day as its base and `fell` holds lead from 17,126 to 0. Keep the Detroit, lead-rises-while-unknown-falls, zero base, first day, non-ok day and `fell` shape cases. Delete the case that expects a day after a version change to be unlisted when its own version has an earlier ok day.
    - Invariant: C15. The sequence case fails today.
    - Files: `packages/sources/test/countDrops.test.ts`
    - _Requirements: 6.6, 6.17, 6.18, 6.19, 6.21_

  - [x] 24.5 Extend the site's Property 8 test with the returning-version sequence
    - In `cities.countDrops.property.test.ts`, the days `shapeCities` shows equal the day strings of the engine's `countDrops` for the same stored days, versions carried through, with the per-version base rule. Add the returning-version sequence as a generated case. The file also checks that `cities.ts` holds no copy of the rule.
    - Invariants: C15, C8. Fails today until the engine is rebuilt with the fix of 24.7.
    - **Property 8: `countDrops` lists exactly the days where lead or unknown each independently fell more than 10% from the base day**
    - **Validates: Requirements 6.13, 6.14, 6.16, 6.21**
    - Files: `apps/web/test/cities.countDrops.property.test.ts`
    - _Requirements: 6.13, 6.14, 6.16, 6.21_

  - [x] 24.6 Write the site regression test through `shapeCities`
    - In `cities.test.ts`, build stored rows for the sequence 0.11.2 with lead 17,126, then 0.12.0, then 0.11.2 with lead 0, and run them through `shapeCities`. The third day is listed. Keep the cases for a first day, a zero base, a non-ok day and the unchanged city entry shape.
    - Invariants: C15, C8. Fails today until the engine is rebuilt with the fix of 24.7.
    - Files: `apps/web/test/cities.test.ts`
    - _Requirements: 6.14, 6.15, 6.17, 6.18, 6.20, 6.21_

  - [x] 24.7 Keep one base per version
    - In `countDrops.ts`, hold a map from package version to the latest ok day of that version. Compare each ok day with its own version's entry, then replace that entry. A version seen for the first time has no base and is not listed. A non-ok day never enters the map. Update the Property 26 text in the earlier `m8-fixes` design to state the per-version base of Requirement 6.5.
    - Invariant: C15. Run tasks 24.1 to 24.4 and confirm they now pass. Do not rebuild here. Sub-task 24.8 rebuilds.
    - Files: `packages/sources/src/countDrops.ts`, `.kiro/specs/m8-fixes/design.md`
    - _Requirements: 6.5, 6.6, 6.16_

  - [x] 24.8 Rebuild the engine and run the site tests
    - The agent rebuilds the engine with its build script, once, after every engine edit of tasks 22 to 29 is done, then runs the site tests of 24.5 and 24.6 and confirms they pass. This is the only rebuild in the fix waves. It writes no source file.
    - Files: none
    - _Requirements: 6.13, 6.14, 6.20, 6.21_

- [x] 25. Every store client takes its settings from our code (C49, C23)
  - Class of bug: a setting that node-postgres reads from the environment or from the URL's query when the code did not give it. Before any edit, search `apps/web` (all folders, including `db`, `src`, `app`, `scripts` and `test`) for `from 'pg'`, `require('pg')`, `new pg.`, `new Pool`, `new Client` and `connectionString`. The search found `src/db.ts`, `db/attack.mjs`, `db/migrate.mjs` and `db/setup.mjs`. Every client found gets the same rules. Add each further file found to the `Files:` line first.
  - [x] 25.1 Write tests for `storeSettings` on the real connection-parameter code
    - New `storeSettings.test.ts`, using the real `pg` `ConnectionParameters`, no mock.
    - Case one: set `PGHOST`, `PGPORT` to 6543, `PGUSER`, `PGPASSWORD`, `PGDATABASE`, `PGAPPNAME`, `PGCLIENT_ENCODING`, `PGREPLICATION`, `PGSSLNEGOTIATION`, `PGSSLMODE` and `PGCONNECT_TIMEOUT` to values that differ from the URL's, and leave `PGOPTIONS` unset. Build each client through `storeSettings` and assert that none of those values reaches the client.
    - Case two: set `PGOPTIONS` to a non-empty value. `storeSettings` refuses to start, and the error names only `PGOPTIONS` and holds none of its value.
    - Case three: set `PGBINARY` to true and assert that `new pg.Client(storeSettings(...)).binary` is false.
    - A URL with `ssl=no-verify`, one with `ssl=0`, one with `host=` and one with any other query are each refused, with an error that names only the variable and holds no part of the URL. A URL with no port gives 5432. A URL with `sslmode=verify-full` and a URL with no query are accepted with `ssl` equal to `{ rejectUnauthorized: true }`. A URL with an empty user, password or database, or a scheme other than `postgres` or `postgresql`, is refused.
    - Invariants: C49, C23. Fails today because `storeSettings` does not exist.
    - Files: `apps/web/test/storeSettings.test.ts` (new)
    - _Requirements: 10.2, 10.3, 10.4, 10.5, 10.7, 10.8, 10.9, 10.10, 10.12_

  - [x] 25.2 Write property test for Property 16: the store client takes nothing from the PG environment
    - For any values of the `PG` variables the installed `connection-parameters.js` reads (the test reads that file and collects every `PG`-prefixed name it uses, so a new `pg` release that reads a new variable fails the test): when `PGOPTIONS` is non-empty, `storeSettings` refuses to start, with an error that holds none of its value. Otherwise the client built from its output has `binary` false, and every field of `client.connectionParameters` except `binary` equals the same field of a client built with an empty environment.
    - Uses the real `pg` code and mocks nothing. Invariant: C49. Fails today because `storeSettings` does not exist.
    - **Property 16: The store client takes nothing from the PG environment**
    - **Validates: Requirements 10.4, 10.8, 10.8a, 10.8b, 10.8c**
    - Files: `apps/web/test/db.pgEnv.property.test.ts` (new)
    - _Requirements: 10.4, 10.7, 10.8, 10.8a, 10.8b, 10.8c, 10.12_

  - [x] 25.3 Write the scan test for every pg client
    - New `db.pgClients.scan.test.ts` reads every file under `apps/web` that imports `pg` and fails when a `new pg.Pool` or `new pg.Client` is not built from `storeSettings` output, or is given a `connectionString`.
    - Invariants: C49, C23. Fails today for all four clients.
    - Files: `apps/web/test/db.pgClients.scan.test.ts` (new)
    - _Requirements: 10.1, 10.6, 10.12_

  - [x] 25.4 Extend the pool and env-reads tests
    - In `db.pgEnv.test.ts`, set every `PG` variable listed in case one of 25.1, leave `PGOPTIONS` unset, and assert the reader pool's options hold the explicit values.
    - In `env.reads.property.test.ts`, load `db.ts` and fail when any `PG`-prefixed key other than `PGOPTIONS` is read, keeping the check that the site reads no variable beyond its own. The `PGOPTIONS` refusal check is the only `PG`-prefixed read.
    - Invariant: C49. Fails today because the pool is built from a connection string and some settings stay unpinned.
    - Files: `apps/web/test/db.pgEnv.test.ts`, `apps/web/test/env.reads.property.test.ts`
    - _Requirements: 10.1, 10.4, 10.11, 10.12_

  - [x] 25.5 Add `storeSettings` and use it in every client
    - Create `db/storeSettings.mjs` with `storeSettings(text, variable)`, and a type declaration beside it. It refuses a URL unless the scheme is `postgres:` or `postgresql:`, host, user, password and database are non-empty, and the query is empty or exactly `sslmode=verify-full`. The startup error names only the variable. It returns host, port (5432 by default), user, password, database (user, password and database percent-decoded), `ssl: { rejectUnauthorized: true }`, a numeric `connectionTimeoutMillis`, `client_encoding: 'UTF8'`, `application_name: 'aavi'`, `replication: 'false'`, `sslnegotiation: 'postgres'` and `binary: false`.
    - `storeSettings` sets no `options`, because Neon's pooler refuses any `-c` setting in the `options` startup parameter. It reads `PGOPTIONS` once and refuses to start when it is anything but the empty string, with an error that names only `PGOPTIONS` and never its value. This is the only `PG`-prefixed read in the site.
    - Change `db.ts`, `db/attack.mjs`, `db/migrate.mjs` and `db/setup.mjs` to build their clients from `storeSettings`, with no connection string.
    - Invariants: C49, C23. Run tasks 25.1 to 25.4 and confirm they now pass.
    - Files: `apps/web/db/storeSettings.mjs` (new), `apps/web/db/storeSettings.d.mts` (new), `apps/web/src/db.ts`, `apps/web/db/attack.mjs`, `apps/web/db/migrate.mjs`, `apps/web/db/setup.mjs`
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6_

- [x] 26. Coverage lists a name read from both tables under both prefixes (C14)
  - Class of bug: a covered name folded into one table's prefix, so a change in the other table passes unseen. Before any edit, search `packages/sources/src` for `fieldListPrefix`, `fieldCoverage`, `checkDuplicateFields`, `declaredParts` and `addressTable`. The field lister in `parts.ts` and the list in `feed.ts` must tag every name with its table. Add each further file found to the `Files:` line first. A change to a shipped spec's covered list is expected to change that spec's `fieldsHash`, which task 32 re-fingerprints.
  - [x] 26.1 Extend the Property 2 test to names read from both tables
    - For any joined spec and any name the spec reads from both tables, `fieldCoverage` holds both `a.<name>` and `l.<name>`, and a live list that holds only one of them is refused. For a spec whose `addressTable.key` equals `leadKey`, both prefixed names are in the coverage and a change to the live `l.` key entry changes the fingerprint.
    - Invariant: C14. Fails today because the name is placed under the address prefix only.
    - **Property 2: A joined field is looked up under its prefixed name, in every table that reads it**
    - **Validates: Requirements 1.5, 1.11, 1.13, 1.14**
    - Files: `packages/sources/test/dialect.ckan.fieldPrefix.property.test.ts`
    - _Requirements: 1.5, 1.11, 1.13, 1.14_

  - [x] 26.2 Write the regression test for the same key name in both tables
    - New `feed.coverageBothTables.test.ts`: a spec whose address table key and lead table key share a name covers both prefixed names, and a change to the lead table's key field changes `specFingerprint`. The fixture is a spec shape built in the test, with no home address.
    - Invariant: C14. The second case fails today.
    - Files: `packages/sources/test/feed.coverageBothTables.test.ts` (new)
    - _Requirements: 1.13, 1.14_

  - [x] 26.3 Tag each covered name with its table
    - Make the field lister return (table, name) pairs, change `fieldListPrefix` to take the table as the caller names it, and make `fieldCoverage` add the prefix before it removes duplicates. `column()` in the CKAN dialect calls the same helper. After the change, run `checkDuplicateFields` over every shipped spec and confirm it still passes.
    - Invariant: C14. Run tasks 26.1 and 26.2 and confirm they now pass. Tests that compare a stored `fieldsHash` with a recorded live list may fail until task 32. List them.
    - Files: `packages/sources/src/feed.ts`, `packages/sources/src/dialects/ckan.ts`, `packages/sources/src/parts.ts`, `packages/sources/src/spec.ts`
    - _Requirements: 1.1, 1.5, 1.13, 1.14_

- [x] 27. One deadline covers a whole count refresh (C21)
  - Class of bug: two outside steps in one request that each get their own time limit. Before any edit, read every route under `apps/web/app/api` and `apps/web/src/pipeline.ts`, and search `apps/web` for `withBudget`. At the time of writing the search found two sequential steps in the count route and one step each in the check and cities routes. The lookup route has no `withBudget` call, so read how it bounds its steps. Any route that runs more than one outside step in sequence gets the same shared deadline. Add each further file found to the `Files:` line first.
  - [x] 27.1 Write property test for the deadline arithmetic
    - For any start time, clock reading and budget, `remaining(deadline)` is never negative and never larger than the starting budget, and it falls as the clock moves forward.
    - Invariant: C21. Tagged `Feature: m8-fixes-2, C21: the remaining time never exceeds the start budget and never goes below zero`. Fails today because `startDeadline` and `remaining` do not exist.
    - Files: `apps/web/test/budget.deadline.property.test.ts` (new)
    - _Requirements: 14.1, 14.2, 14.3_

  - [x] 27.2 Write regression tests for the count refresh deadline
    - New `routes.count.deadline.test.ts`: a slow first step leaves the second step only the time that remains, checked by the budget the second step receives. A first step that uses the whole deadline means the second step is never called, and the answer is `source-unavailable` with no number and the 30-second cache. A refresh finishes inside one 20-second limit in total. Update `routes.count.budget.test.ts` where it pins a fresh 20 seconds for each step.
    - Invariant: C21. Both new cases fail today.
    - Files: `apps/web/test/routes.count.deadline.test.ts` (new), `apps/web/test/routes.count.budget.test.ts`
    - _Requirements: 14.2, 14.3, 14.4, 14.5, 14.7_

  - [x] 27.3 Share one deadline across the steps
    - Add `startDeadline(ms, now)` and `remaining(deadline)` to `budget.ts`, leaving `withBudget` unchanged. In the count route's refresh, start the deadline before the `count-refresh` draw, give each step `remaining(deadline)`, and answer `source-unavailable` without starting a step when nothing remains. Apply the same to any further route found by the search.
    - Invariant: C21. Run tasks 27.1 and 27.2 and confirm they now pass.
    - Files: `apps/web/src/budget.ts`, `apps/web/app/api/count/route.ts`
    - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.5, 14.6_

- [x] 28. Leftover files and one comment (hygiene)
  - Class of bug: a file a test run leaves at the repository root that git does not ignore, and a comment away from what it describes. Before any edit, list the repository root and search for other files that `npm test`, `vitest` and the build write there without an ignore entry. Add each such name to `.gitignore` in sub-task 28.2 and to the test in 28.1. Do not delete any file.
  - [x] 28.1 Write the hygiene test
    - New `repo.hygiene.test.ts` reads `.gitignore` and fails when it does not list `.vt.json`. It also reads `parts.ts` and fails when the comment block that begins "The one place the field order is written down" is not directly above `export function declaredParts`.
    - Title prefix `hygiene:`. Both cases fail today.
    - Files: `packages/sources/test/repo.hygiene.test.ts` (new)
    - _Requirements: 15.1, 15.2, 15.3_

  - [x] 28.2 Ignore the report file and move the comment
    - Add `.vt.json` to `.gitignore`, next to the `.vitest/` entry. Move the comment in `parts.ts` so it sits directly above `declaredParts`, with its text unchanged.
    - Run task 28.1 and confirm it now passes.
    - Files: `.gitignore`, `packages/sources/src/parts.ts`
    - _Requirements: 15.1, 15.2_

- [x] 29. The accuracy table names the engine version (C5)
  - Class of bug: a published file that does not say which build made it. Before any edit, search `packages/sources/scripts` and `packages/sources/test` for `formatAccuracyMarkdown`, `formatAccuracyJson` and every other writer of `accuracy.md` or `accuracy.json`. Every writer and every golden test of those files changes together. Add each further file found to the `Files:` line first.
  - [x] 29.1 Write property test that the writers carry the version
    - For any version string, `formatAccuracyMarkdown` and `formatAccuracyJson` output holds it, and a different version gives different output. The test also reads `packages/sources/package.json` through `engineVersion()` and checks the writers carry that value. It calls the writer functions only and does not run the live script.
    - Invariant: C5. Tagged `Feature: m8-fixes-2, C5: the written accuracy files carry the engine version`. Fails today because neither file carries a version and `engineVersion` does not exist.
    - Files: `packages/sources/test/accuracy.version.property.test.ts` (new)
    - _Requirements: 16.1, 16.2, 16.3_

  - [x] 29.2 Update the golden accuracy tests
    - Update `accuracy.report.test.ts` (the golden Markdown and JSON), `accuracy.wrongRecord.test.ts` and `accuracy.wrongRecordTotals.property.test.ts` for the new `version` argument and the version line. Search again for other callers before editing and add any file found to this Files line first.
    - Invariant: C5. Fails today because the golden text holds no version.
    - Files: `packages/sources/test/accuracy.report.test.ts`, `packages/sources/test/accuracy.wrongRecord.test.ts`, `packages/sources/test/accuracy.wrongRecordTotals.property.test.ts`
    - _Requirements: 16.1, 16.3_

  - [x] 29.3 Write the version into both accuracy files
    - Export `engineVersion(packageJsonPath?)`, which reads `version` from `packages/sources/package.json` at run time and holds no copy. Give `formatAccuracyMarkdown` and `formatAccuracyJson` a `version` argument, a header line in the Markdown and a top-level `version` key in the JSON. `main` reads the version once and passes it to both.
    - Invariant: C5. Run tasks 29.1 and 29.2 and confirm they now pass.
    - Files: `packages/sources/scripts/accuracy.ts`
    - _Requirements: 16.1, 16.2_

- [x] 30. Find where Norfolk's refusals come from (C21, C40)
  - [x] 30.1 Measure Norfolk and report
    - The agent runs a fresh sample of Norfolk lookups for a public or commercial building, using the existing `npm run accuracy` or `npm run lookup` scripts, after the engine rebuild of 24.8. For each request our code sends to Norfolk's server it records how long the request takes and the time budget our code gives it (timeout, retry and step limit).
    - It reports the count of source-unavailable refusals (6 of 20 and a 7.2 second median in the last published run), the median and slowest request time, the budget, and for each refusal whether it came from Norfolk's server (a timeout, an error status or a refused connection on Norfolk's side) or from our code (a budget set too low, a retry that adds time, or a step that ends before Norfolk replies).
    - If every refusal comes from Norfolk's server, it changes no file. If any refusal comes from our code, it changes no file, says what the cause is, and stops for the owner.
    - It writes no report file, logs no address and writes no address anywhere (C40). The report is the agent's reply and may name the building by its public name only.
    - Files: none
    - _Requirements: 17.1, 17.2, 17.3, 17.4, 17.5, 17.6_

- [x] 31. Checkpoint, second group of fixes
  - Ensure all tests pass, ask the user if questions arise.
  - Run the engine and site test suites once with `--run` and report the counts. Confirm that every new test from tasks 22 to 29 failed before its fix and passes now.
  - Confirm that no file under `packages/power` changed and the root `package.json` is untouched. Confirm that `package-lock.json` changed only in the two `@aavi/sources` entries of task 21, and that no version number changed after task 21.
  - Confirm that every file under `docs/security/` other than `docs/security/threat-model.md` is unchanged. Ignore any change to `docs/security/threat-model.md`.
  - Expect tests that compare a stored `fieldsHash` with a live list to fail until task 32 if task 26 changed a shipped spec's covered list. List them and do not edit any `fieldsHash` in this task.
  - Files: none

- [x] 32. Re-fingerprint after the code fixes, where a covered list changed
  - The agent runs this. For each of the ten source keys, run `npm run fingerprint -- <key>`. Where the printed value differs from the stored `fieldsHash`, write the printed value into that source's `fieldsHash`, copied exactly from the output. Where it matches, leave the file unedited. If no key differs, no file is edited.
  - If the command refuses a key, stop. Report the refusal and the printed missing names, and leave that source's file unedited. Never type a value from memory and never work one out.
  - Files: `packages/sources/sources/akron.json`, `packages/sources/sources/dallas.json`, `packages/sources/sources/dc.json`, `packages/sources/sources/denver.json`, `packages/sources/sources/detroit.json`, `packages/sources/sources/norfolk.json`, `packages/sources/sources/nys.json`, `packages/sources/sources/philadelphia.json`, `packages/sources/sources/pittsburgh.json`, `packages/sources/sources/stlouis.json`
  - _Requirements: 18.5, 18.6, 18.7, 18.8_

- [x] 33. Run `npm run prove`
  - The agent runs `npm run prove` and reports its result. It edits no file.
  - Files: none
  - _Requirements: 18.9_

- [x] 34. Run `npm run crosscheck`
  - The agent runs `npm run crosscheck` once more on the final code and reports the counts of rows that change class and their direction. If any row becomes milder, it stops and reports it (C2). It edits no file and prints no address.
  - Files: none
  - _Requirements: 4.16, 18.6_

- [x] 35. Run `npm run accuracy -- --all 20 --write`
  - The agent first reads `docs/accuracy.json` and keeps the per-city counts in its reply, because no git command is allowed and the file is about to be replaced. It then runs the command. The table covers all ten cities, Norfolk included, and now carries the engine version from task 29.
  - If an accuracy run already happened before the plan reached this point, this task runs it again after the second checkpoint.
  - Files: `docs/accuracy.md`, `docs/accuracy.json`, written by the command
  - _Requirements: 18.4, 18.10, 16.1_

- [x] 36. Report every answer that changed
  - The agent compares the new accuracy table with the counts it kept in task 35. It reports every city whose counts changed, and every lookup whose answer changed as far as the command's output names it, with the reason for each change (for example the suffix rule of task 22 or the denial rule of task 23). It names no address and writes no file.
  - Files: none
  - _Requirements: 18.23_

- [x] 37. A suffix the reader cannot read is never "no suffix" (C7, C9)
  - Class of bug: a value that a reader cannot read, which the caller then treats as nothing, so that nothing equals nothing and the row is kept. Before any edit, search `packages/sources/src`, `packages/sources/scripts` and `packages/sources/test` for `readSuffix`, `rowSuffix`, `splitMatched`, `rowAddress`, `fractionField`, `houseNumber`, `\?\? fromText`, `\.suffix` and `suffix:`. Every place that reads a house number or a suffix and turns unreadable text into null is fixed. Add each further file found to the `Files:` line of the sub-task that edits it, and check that no other sub-task in the same wave lists it.
  - Test rule (Requirement 26): write the tests first, run them against the code as it is, and record the failing line in the task before any code edit. A test that fails only because a name, a signature or a test seam is new does not count as failing. A test's oracle is never the function under test.
  - [x] 37.1 Add the bare seam for the three-way answer
    - In `address.ts`, export `UNREADABLE` (a unique symbol) and widen the type of `readSuffix`'s result and of `HomeKey.suffix` to `string | null | typeof UNREADABLE`, where null is no suffix, a string is a suffix and `UNREADABLE` is unreadable. Change no behavior: `readSuffix` still returns what it returns today. The widening keeps every existing `suffix: null` literal valid, so no test file needs a rename.
    - This is the only code edit allowed before the failing lines are recorded, because it makes no test pass or fail by itself (Requirement 26.2).
    - Files: `packages/sources/src/address.ts`
    - _Requirements: 19.1, 26.2_

  - [x] 37.2 Rewrite the Property 14 test for three answers
    - Join the fraction column to the house number exactly as the code does (house number, then the column text, no space). Direction letters after a house number give no suffix. Each suffix form gives the same suffix for the matched line, a row's text and the joined column. A first token that starts with the house number's digits and carries other text ("414-1/2", "123-307"), and a second token that holds a digit, a slash or "½" and is not a readable suffix, give `UNREADABLE`. A second token of two or more letters (a line made of a house number, the word REAR, then ST) gives no suffix. An ordinal, which is a second token of digits followed by ST, ND, RD or TH and nothing else ("14TH", "2ND", "3RD", "1ST"), gives no suffix. Any other second token that holds a digit ("2B", "14-TH") gives `UNREADABLE`. Expected readings come from a table written in the test.
    - Invariant: C7. Failing line (agent records before any code edit): `address.readSuffix.property.test.ts` line 168, `expect(readSuffix(line)).toBe(UNREADABLE)` for the line made of the house number 1500, the second token "2B", then ST and NW: expected Symbol(UNREADABLE), received null. The property tests fail the same way on their first run: counterexample num "1", second token "2B" (table reading UNREADABLE, `readSuffix` gives null), and num "1" with first token "1-1/2" (hyphen fraction, table reading UNREADABLE, `readSuffix` gives null).
    - **Property 14: The suffix reader never reads a direction letter and reads the same value on both sides**
    - **Validates: Requirements 19.1, 19.3, 19.4, 19.5, 19.7, 19.10**
    - Files: `packages/sources/test/address.readSuffix.property.test.ts`
    - _Requirements: 19.1, 19.3, 19.4, 19.5, 19.7, 19.10_

  - [x] 37.3 Rewrite the Property 7 test and add Property 17
    - The expected reading of each generated address line and fraction column comes from a table written in the test, never from `readSuffix`. For any rows and matched address, no kept row has a suffix that differs from the matched address's, none equal to none is kept, and a row or a matched address that reads unreadable is never kept, including against another unreadable one (Property 17). The generators include a second token "2B" (dropped) and an ordinal such as "14TH" (a street word).
    - Invariants: C7, C9. Failing line (agent records before any code edit): `address.fraction.property.test.ts:134` (Property 7) expected `[]` and received the row whose street starts with "2B" (counterexample: a plain home on Woodward Ave with the house number 123, a row with the same house number, a street whose first word is "2B" and whose street type is St, and no column); `address.fraction.property.test.ts:157` (Property 17) expected 0 kept and received 1 (plain home, fraction column "A-B"). Both fail on the unreadable-kept behavior, not on a missing name.
    - **Property 7: A kept row's fraction or suffix always matches the matched address's**
    - **Property 17: Unreadable text is never kept**
    - **Validates: Requirements 5.5, 19.2, 19.3, 19.4, 19.6, 19.11, 19.13**
    - Files: `packages/sources/test/address.fraction.property.test.ts`
    - _Requirements: 5.5, 19.2, 19.3, 19.4, 19.6, 19.11, 19.13_

  - [x] 37.4 Write the regression cases for the suffix check
    - In `confirm.suffixDiffers.test.ts`, through `splitMatched`, `rowAddress` and `rowPasses` with a Census stub that tidies each row's address to the target's:
      - Drop cases against a plain home for the fraction column values "E", "N", "AB", "REAR", "-307", "A-B", "½" and "1/2A", and a drop case for an address line whose second token is "2B".
      - Keep cases for the DC lettered street (house number 1500, then the single letter K, then ST and NW) and the DC numbered street (house number 1500, then the ordinal 14TH, then ST and NW; an ordinal, so no suffix), each against an identical value on the Matched_Address side and on the row side.
      - An end-to-end keep case for "123A" against Pittsburgh's split row (house number 123, fraction column "A"), through the filter and the local comparison.
    - Invariants: C7, C9. The drop cases for "E", "N", "REAR", "-307", "A-B", "½", "1/2A" and "2B" are expected to fail today. The "AB" case, the "123A" end-to-end case and the keep cases may pass today and are guards.
    - Failing line, recorded before any code edit (vitest run of the file, 9 of 33 tests failed, each on the answer and none on a missing name): `confirm.suffixDiffers.test.ts` line 182, `verdictOf(split, splitRow(value), '')` gives 'keep', expected 'drop-fraction-differs', for the fraction column values "E", "N", "AB", "REAR", "-307", "A-B", "½" and "1/2A". Line 188, the address line with second token "2B" gives 'keep', expected 'drop-fraction-differs'. The "AB" case also fails today, so it is not a guard: `rowSuffix` reads "414 AB" as no suffix and falls back to the row text, which also reads none. The keep cases and the "123A" end-to-end cases pass today and are guards.
    - Files: `packages/sources/test/confirm.suffixDiffers.test.ts`
    - _Requirements: 19.2, 19.12, 19.13, 19.14_

  - [x] 37.5 Write property test for Property 18: a joined-letter home asks the split filter for its digits only
    - For any house number and any single non-direction letter, a home built from the matched line "<digits><letter> <street>" gives a split-pattern filter text equal to the filter text built for the plain digits, with no suffix clause, no clause that names the fraction column, and no clause that holds the joined text as a house number. The expected filter text is built in the test from the parts. The `where.splitSuffix` test description says the built filter text for "123A" equals the built filter text for "123" and never names the fraction column. The end-to-end "123A" case of 37.4 still passes, because the local comparison keeps the row whose suffix reads A.
    - Invariants: C7, C9, C20. Failing line (agent records before any code edit): `where.splitSuffix.property.test.ts:62` `expect(where).toBe(expected)` failed on the first run with expected `AA = '1' AND UPPER(A) LIKE 'AA%'` and received `AA = '1A' AND UPPER(A) LIKE 'AA%'`. `splitMatched` keeps the joined "1A" as the house number and `buildCandidateWhere` quotes it as is. It fails for the right reason, not for a new name or seam.
    - **Property 18: A home written with a joined letter asks the split filter for its digits only**
    - **Validates: Requirements 19.8, 19.9, 19.14**
    - Files: `packages/sources/test/where.splitSuffix.property.test.ts` (new)
    - _Requirements: 19.8, 19.9, 19.14_

  - [x] 37.6 Lift the one-letter-street exclusion
    - Remove the exclusion that task 22 added to `helpers/generators.ts` and to `lookup.timeout.property.test.ts`, so a lettered street such as "K" is generated again. Run the engine tests that use the generators and record any test that now fails for a reason other than the unfixed reader.
    - Invariant: C7.
    - Files: `packages/sources/test/helpers/generators.ts`, `packages/sources/test/lookup.timeout.property.test.ts`
    - Done: `streetWord` in `generators.ts` now has `minLength: 1`, and `streetName` in `lookup.timeout.property.test.ts` is `word` with no `M` prefix.
    - Recorded after the lift (engine run with `--run`). These fail because the unfixed reader reads the street letter in "1 A A" as a suffix, so the geocoder line and the row no longer agree. Each counterexample is a one-letter street. Task 37.7 should clear them:
      - `lookup.answer.property.test.ts`: Property 9 (shrinks to "1 A A, CITY, ST, 00000").
      - `lookup.ckan.property.test.ts`: Property 16 (both) and Property 20.
      - `lookup.deadline.property.test.ts`: the budget property (counterexample street "A").
      - `lookup.localmatch.property.test.ts`: Property 10, neighbours, Property 11.
      - `lookup.noRowOutcome.property.test.ts`: Property 16.
      - `lookup.timeout.property.test.ts`: layer, Socrata and ckan properties.
      - `lookup.town.property.test.ts`: Property 5.
      - `lookup.unconfirmed.property.test.ts`: both properties.
      - `lookup.zip.property.test.ts`: all three Property 18 tests.
    - Not caused by the lift (other tasks or other causes, failing for their own reasons): the three example tests in `lookup.deadline.property.test.ts` ("expected null not to be null"), `prove.confirm*.test.ts`, `prove.demo.test.ts`, `prove.test.ts`, `scripts.printable.property.test.ts` (missing `printable.ts`), `classify.*` hedged-lead and word-rule tests, `leadWord*.test.ts`, `specs.leadWordHits.test.ts`, `address.readSuffix`, `address.fraction`, `confirm.suffixDiffers`, `where.splitSuffix`, `index.test.ts`, `scan.test.ts`, `privacy.test.ts`, `hooks/cityGate.report` (timeout).
    - _Requirements: 19.15_

  - [x] 37.7 Implement the three-way reader
    - `readSuffix` returns no suffix, a suffix or `UNREADABLE`, by the rules of Requirement 19 and the design: a non-empty fraction column that is not a readable suffix is unreadable; a first token that starts with the house number's digits and carries other text is unreadable; a second token that holds a digit, a slash or a fraction character and is not a readable suffix or an ordinal is unreadable; an ordinal is digits followed by ST, ND, RD or TH and nothing else, so "14TH" is a street word and "2B" and "14-TH" are unreadable; a second token of two or more letters is a street word.
    - In `confirm.ts`, remove the `?? fromText` fallback in `rowSuffix`, join the fraction column to the house number with no space, and drop any row whose reading or whose home reading is `UNREADABLE`, even against another `UNREADABLE`. The verdict stays `drop-fraction-differs`.
    - In `address.ts`, `splitMatched` puts only the digits in `houseNumber` when the first token is a number joined to a suffix. In `where.ts`, a split-pattern filter asks for the digits only, with no suffix clause and no fraction column in the query, the same query as for a plain house number (C20). The local comparison keeps the rows whose suffix reads the home's suffix, so every record at that house number stays in view and a duplicate written another way still counts toward the record count (C7). A whole-line filter keeps the matched line's own first token. In `scripts/accuracy.ts`, carry the widened `suffix` through `choiceLocality` and anywhere it compares one, and print or write an `UNREADABLE` reading as the word "unreadable" through the one text function of 41.2.
    - Invariants: C7, C9, C20. Run tasks 37.2 to 37.6 and confirm they now pass, and run the engine tests once with `--run` and list any failure.
    - Files: `packages/sources/src/address.ts`, `packages/sources/src/confirm.ts`, `packages/sources/src/where.ts`, `packages/sources/scripts/accuracy.ts`, `packages/sources/test/lookup.answer.property.test.ts`, `packages/sources/test/lookup.ckan.property.test.ts`, `packages/sources/test/lookup.localmatch.property.test.ts`, `packages/sources/test/lookup.noRowOutcome.property.test.ts`, `packages/sources/test/lookup.timeout.property.test.ts`, `packages/sources/test/lookup.town.property.test.ts`, `packages/sources/test/lookup.unconfirmed.property.test.ts`, `packages/sources/test/lookup.zip.property.test.ts`, `packages/sources/test/lookup.deadline.property.test.ts`, `packages/sources/test/helpers/homeRows.ts` (new), `packages/sources/test/confirm.suffixDiffers.test.ts`, `packages/sources/test/matchAddress.calls.property.test.ts`
    - Test repair (Owner approved): each candidate row's address is built by `helpers/homeRows.ts` from the home's own house number and suffix token, with a marker of letters only. A marker with a digit as the second token ("ROWSTREET0") reads unreadable. Properties that need a kept row draw homes whose suffix is readable, because an unreadable home keeps no row by design. `lookup.deadline.property.test.ts` line 48 now passes a latency only when `candidateMs` is a number.
    - Product fix (Owner approved): `splitMatched` reads the suffix from the street line, the text before the first comma. On the whole line a one-letter street with no street type ended in a comma and read as no suffix, while the city's row for the same home read the letter, so the home's own row was dropped. A keep case is in `confirm.suffixDiffers.test.ts`.
    - After the repair, `tsc --noEmit -p tsconfig.test.json` passes, and every `lookup.*`, `address.*`, `confirm.*`, `where.*` and `matchAddress.*` test passes. The remaining engine failures are 51 tests in 13 files, each left to another task: `classify.hedgedLead*`, `classify.leadWordDenial`, `classify.raiseOnlyText`, `specs.leadWordHits` (38.3, 39.3); `prove.confirm*`, `prove.demo`, `prove.test`, `scripts.printable` (41.2); `index.test.ts` export list and `scan.test.ts` Date in `src/deadline.ts` (left by 40.1); `scan.test.ts` numRuns, both in `lookup.deadline.property.test.ts` lines 76 and 154 (left by 40.2); `privacy.test.ts` on the existing comment at `src/address.ts` line 74 and the fixture lines in `address.fraction.property.test.ts` (left by 37.3 and the reader comment, no later task holds it).
    - _Requirements: 19.1, 19.2, 19.3, 19.4, 19.5, 19.6, 19.7, 19.8, 19.9_

- [x] 38. The word rule splits where a letter meets a digit, and a denial reaches only the next word (C2)
  - Class of bug: a word rule that is stricter than the city's writing, so a value that named lead or galvanized before the rule changed no longer does. Before any edit, search `packages/sources/src`, `packages/sources/scripts` and `packages/sources/test` for `wordsOf`, `GALVANIZED_WORD`, `DENIALS`, `namesLead`, `namesGalvanized`, `\[A-Z0-9\]\+` and `match(/`. Every code path and test that splits a value into words for a lead or galvanized decision uses the one word split. Add each further file found to the `Files:` line first.
  - Test rule (Requirement 26): tests first, run against the code as it is, failing line recorded in the task before any code edit. A test's oracle is never the function under test.
  - [x] 38.1 Write property tests for Properties 13, 19 and 20
    - Property 13: a LEAD or PB word with no Denial_Word directly before it names lead, with any other words around it. A value in which a Denial_Word sits directly before every LEAD and PB word does not.
    - Property 19: a value that names lead under the old word split (runs of letters and digits) still names lead unless a Denial_Word sits directly before every LEAD and PB word of the new split. The old scan is a regular expression written in the test, and the test never calls `namesLead` to get its expected value.
    - Property 20: a value with a galvanized word and any Denial_Word anywhere still names galvanized.
    - Update the oracle in `leadWordPredicate.property.test.ts` to the new rule, written in the test with its own word scan and no hedge list.
    - Invariant: C2. Failing lines, recorded before any code edit (vitest run of the two files, 6 of 13 tests failed, each on the answer and none on a missing name):
      - `leadWord.denial.property.test.ts` Property 13, free LEAD: counterexample "NON-LEAD" followed by a free "LEAD" gives false, expected true. `namesLead` stops on any denial word anywhere.
      - `leadWord.denial.property.test.ts` line 63: `namesLead('NOT LEAD OR PB')` is false, expected true. The same cause.
      - `leadWord.denial.property.test.ts` Property 19: counterexample "UNLIKELY, LEAD LEAD" gives false, expected true (the second LEAD has no denial directly before it).
      - `leadWord.denial.property.test.ts` Property 20: counterexample "GALV:NON" gives false, expected true. `namesGalvanized` applies the denial list.
      - `leadWord.denial.property.test.ts` line 160, fixed galvanized values: "GIP1" gives false, expected true. The loop stops at the first value, so "1GALV", "GSLRR2" and "NO LEAD, GALVANIZED" were not reached. The unfixed `GALVANIZED_WORD` and word split do not read "GIP1" as the word GIP.
      - `leadWordPredicate.property.test.ts` "hits exactly when the key names a lead or galvanized word and the class is milder": the new oracle disagrees with the unfixed predicate (glued words and a denial not directly before).
      - The "does not name lead when a denial word sits directly before every LEAD and PB word" test passes on the unfixed code, which is expected: the old rule is stricter in that direction.
    - **Property 13: Only a Denial_Word stops a lead name from raising**
    - **Property 19: A value that named lead under the old word split still names lead**
    - **Property 20: Galvanized has no denial**
    - **Validates: Requirements 4.14, 20.1, 20.2, 20.3, 20.5, 20.10**
    - Files: `packages/sources/test/leadWord.denial.property.test.ts`, `packages/sources/test/leadWordPredicate.property.test.ts`
    - _Requirements: 4.14, 20.1, 20.2, 20.3, 20.5, 20.10_

  - [x] 38.2 Write the regression cases with the answer before and after
    - New `classify.wordRule.test.ts`, on a raise-only part with a non-lead or unknown base. For each of "PB1", "LEAD2", "3/4LEAD" (lead), "GIP1", "1GALV", "GSLRR2" (galvanized requiring replacement), "NO LEAD, GALVANIZED" on an unknown base (galvanized requiring replacement), "LEAD - NOT REPLACED" and "PB, NO GOOSENECK" (lead): the test asserts the answer after the fix, and the agent writes the answer the unfixed code gives beside each value in the task when it records the failing lines.
    - Invariant: C2. Failing line and the "before" answers (agent records before any code edit): run with `npx vitest run test/classify.wordRule.test.ts` in `packages/sources` on the unfixed `leadWord.ts`. 12 of 18 tests failed and 6 passed. The 6 that pass are "NON-LEAD", "NOT LEAD" and "NO LEAD" on a non-lead base, and "GIP1", "1GALV" and "GSLRR2" on a non-lead base, which stay non-lead before and after. First failing line of each group: `classify.wordRule.test.ts:17` (`expected 'non-lead' to be 'lead'`), `:21` (`expected 'unknown' to be 'lead'`), `:27` (`expected 'unknown' to be 'galvanized-requiring-replacement'`), `:37` (same), `:41` (`expected 'non-lead' to be 'lead'`).
    - Answer before the fix (after the fix every row gives the expected answer):

      | Value | Base | Before | After (expected) |
      | --- | --- | --- | --- |
      | "PB1" | non-lead | non-lead | lead |
      | "PB1" | unknown | unknown | lead |
      | "LEAD2" | non-lead | non-lead | lead |
      | "LEAD2" | unknown | unknown | lead |
      | "3/4LEAD" | non-lead | non-lead | lead |
      | "3/4LEAD" | unknown | unknown | lead |
      | "GIP1" | unknown | unknown | galvanized requiring replacement |
      | "1GALV" | unknown | unknown | galvanized requiring replacement |
      | "GSLRR2" | unknown | unknown | galvanized requiring replacement |
      | "NO LEAD, GALVANIZED" | unknown | unknown | galvanized requiring replacement |
      | "LEAD - NOT REPLACED" | non-lead | non-lead | lead |
      | "LEAD - NOT REPLACED" | unknown | unknown | lead |
      | "PB, NO GOOSENECK" | non-lead | non-lead | lead |
      | "PB, NO GOOSENECK" | unknown | unknown | lead |

    - Cause seen in `src/leadWord.ts`: `wordsOf` takes runs of `[A-Z0-9]+`, so "PB1" is one word. Any Denial_Word anywhere stops both predicates.
    - Files: `packages/sources/test/classify.wordRule.test.ts` (new)
    - _Requirements: 20.4, 20.5, 20.7, 20.8, 20.9_

  - [x] 38.3 Implement the word split and the narrow denial
    - In `leadWord.ts`, split words at every change between a letter and a digit and at every other character. A Denial_Word stops only the LEAD or PB word directly after it. Galvanized has no denial, and `GALVANIZED_WORD` goes back to letters only. Keep the word split in one function that both predicates use.
    - Run the class-map test `specs.leadWordHits.test.ts`. If it now flags an official key, stop and report the key to the Owner. Do not move a key or add an exception (C41).
    - Invariant: C2. Run tasks 38.1 and 38.2 and confirm they now pass. Tests that expect a hedged value to give lead may change result until task 39.
    - Files: `packages/sources/src/leadWord.ts`, `packages/sources/test/specs.leadWordHits.test.ts`
    - _Requirements: 20.1, 20.2, 20.3, 20.5, 20.6, 20.11_

- [x] 39. A hedged lead word in a raise-only part lifts the answer to unknown, never to lead (C2)
  - Class of bug: an exception that no Owner approved, and a raise-only value whose uncertain wording is read as certain or ignored. Before any edit, search `packages/sources/test` for `EXCEPTIONS`, `Exception_List`, every other approved-key list, and `LIKELY`, `COULD`, `UNKNOWN`. Read the list in `specs.leadWordHits.test.ts` and name every key whose part is raise-only, whatever the count (the known parts are dallas `utilmaterial` and `custmaterial` and nys `current_public_side_sl` and `customer_sl_material`, and any other raise-only key goes with them). Add each further file found to the `Files:` line first.
  - Test rule (Requirement 26): tests first, run against the code as it is, failing line recorded in the task before any code edit. A test's oracle is never the function under test.
  - [x] 39.1 Write property test for Property 21 and the Dallas and nys cases
    - Property 21: for any base, class map and raise-only value that names lead and holds LIKELY, COULD or UNKNOWN, the class is unknown when the base ranks below unknown, and the base when it is unknown, galvanized requiring replacement or lead. A galvanized word in the same value changes nothing ("Unknown but could be lead including lead-lined galvanized" is unknown). A value that names lead with none of those words gives lead. The expected class comes from a table written in the test.
    - Cases in `classify.hedgedLead.test.ts`: Dallas with every status non-lead and `utilmaterial` "Unknown - Likely Lead" gives unknown, and the same with "UNKNOWN - LIKELY LEAD"; nys `sl_category` "non-lead" with `current_public_side_sl` "Unknown but could be lead" gives unknown; a hedged value never lowers lead or galvanized requiring replacement.
    - Update `classify.leadWordDenial.test.ts` so the three St. Louis raise-only values "LIKELY LEAD", "LEAD, STATUS UNKNOWN" and "COULD BE LEAD" on a non-lead base expect unknown, and "NON-LEAD", "NOT LEAD" and "NO LEAD" raise nothing, and update the generator in `classify.raiseOnlyText.property.test.ts` so a hedged value expects unknown. Search again for any other test whose expected result changes and add it to this `Files:` line first.
    - Invariant: C2. Failing lines, recorded on the unchanged code (`classify.ts`, `leadWord.ts`), run from `packages/sources` with `npx vitest run`:
      - `classify.hedgedLead.property.test.ts:70`: expected unknown, got lead. Counterexample `["non-lead",{},"LEAD LIKELY"]`.
      - `classify.hedgedLead.property.test.ts:81`: expected unknown, got lead. Counterexample `["non-lead",{},"LEAD LIKELY including lead-lined GALV"]`.
      - `classify.hedgedLead.property.test.ts:96`: expected unknown, got non-lead. Counterexample `["non-lead","non-lead","LEAD LIKELY"]` (value listed in the map as non-lead; the map class and the word class are not yet combined).
      - `classify.hedgedLead.test.ts:21`: Dallas "Unknown - Likely Lead" got non-lead, expected unknown. Dallas "UNKNOWN - LIKELY LEAD" got lead, expected unknown.
      - `classify.hedgedLead.test.ts:36`: nys "Unknown but could be lead" got non-lead, expected unknown.
      - `classify.hedgedLead.test.ts:46`: hedged value on galvanized requiring replacement got lead. `classify.hedgedLead.test.ts:52`: hedged value on unknown got lead.
      - `classify.leadWordDenial.test.ts:24`: St. Louis "LIKELY LEAD", "LEAD, STATUS UNKNOWN" and "COULD BE LEAD" got lead, expected unknown.
      - `classify.raiseOnlyText.property.test.ts:83`: expected galvanized requiring replacement, got lead. Counterexample `["galvanized-requiring-replacement",{},"LIKELY LEAD"]`.
      - Passing already, as they should: Dallas "keeps lead", the non-lead values (NON-LEAD, NOT LEAD, NO LEAD) and the unhedged-lead property.
    - **Property 21: A hedged lead name lifts to unknown and lowers nothing**
    - **Validates: Requirements 4.13, 21.1, 21.2, 21.3, 21.4, 21.5, 21.6, 21.10, 21.11, 21.12**
    - Files: `packages/sources/test/classify.hedgedLead.property.test.ts` (new), `packages/sources/test/classify.hedgedLead.test.ts` (new), `packages/sources/test/classify.leadWordDenial.test.ts`, `packages/sources/test/classify.raiseOnlyText.property.test.ts`
    - _Requirements: 4.13, 21.1, 21.2, 21.3, 21.4, 21.5, 21.6, 21.10, 21.11, 21.12_

  - [x] 39.2 Write the exception-list test
    - In `specs.leadWordHits.test.ts`, add a case that refuses any key of a raise-only part in `EXCEPTIONS`, and a case that for each listed raise-only key that names lead, the classifier given a non-lead base answers at least unknown. Leave the list as it is in this sub-task, so the refusal case fails for the right reason: the list holds raise-only keys, whatever their count.
    - Invariants: C2, C41. Failing lines, recorded on the unchanged code and list, run from `packages/sources` with `npx vitest run test/specs.leadWordHits.test.ts`:
      - `specs.leadWordHits.test.ts:108`: the refusal case found 15 raise-only keys in `EXCEPTIONS`, expected none. They are dallas `utilmaterial` and `custmaterial` "Unknown - Likely Lead", and 13 keys on nys `current_public_side_sl` and `customer_sl_material` (for example "Unknown but could be lead").
      - `specs.leadWordHits.test.ts:122`: the classifier case got non-lead, expected at least unknown, for the same 15 keys on a non-lead base. This is the code failing, as task 39.3 will fix.
      - Passing already, as they should: the two existing hit cases.
    - Files: `packages/sources/test/specs.leadWordHits.test.ts`
    - _Requirements: 21.7, 21.8, 21.13_

  - [x] 39.3 Implement the hedged lead lift and trim the exception list
    - In `leadWord.ts`, add `hedgedLead` beside `namesLead` with the hedge words LIKELY, COULD and UNKNOWN in one place. In `classify.ts`, a raise-only value's Word_Rule_Class is unknown for a hedged lead name, lead for a lead name with no hedge word, and galvanized requiring replacement for a galvanized word that is not in a hedged value. The part's class is the more severe of its map class and its Word_Rule_Class whether or not the map lists the value. A hedged value lifts a base below unknown to unknown and changes no other base. Official parts do not change.
    - In `specs.leadWordHits.test.ts`, remove every raise-only key it finds from `EXCEPTIONS`, whatever the count, with no fixed number of 13 or 16 assumed. The list keeps only official-part keys, and the three official keys stay (detroit `FEDERALCLASSIFICATION` "Lead Status Unknown", the denver `lsli_final_lead_cat` key, nys `sl_category` "Unknown - Lead Status Unknown"). Change no spec file.
    - Invariants: C1, C2. Run tasks 39.1 and 39.2 and confirm they now pass. Rebuild is done once, in task 40.5.
    - Files: `packages/sources/src/leadWord.ts`, `packages/sources/src/classify.ts`, `packages/sources/test/specs.leadWordHits.test.ts`
    - _Requirements: 21.1, 21.2, 21.3, 21.4, 21.5, 21.6, 21.7, 21.8, 21.9_

- [x] 40. One deadline covers a whole lookup (C21)
  - Class of bug: a chain of outside calls that each get a fresh limit, so the limits add up. Before any edit, search `apps/web` (`app`, `src`, `scripts`) and `packages/sources` (`src`, `scripts`) for `guardedFetch`, `guardedJson`, `withBudget`, `beforeRequest`, `cachedFieldList`, `checkFields`, `epaSystemsAt`, `layerEditAsOf`, `runCandidates`, `TIME_BUDGET_MS`, `TIMEOUT_MS` and `timeoutFor`, and list every place where one request or one command runs more than one outside call in sequence. Task 27 read the lookup route, saw no `withBudget`, and changed nothing. This task corrects that. Every chain found gets the same deadline, and each file found is added to the `Files:` line of the sub-task that edits it before that sub-task starts.
  - Test rule (Requirement 26): tests first, run against the code as it is, failing line recorded in the task before any code edit. The tests use a fake clock and no real wait. A test's oracle is never the function under test.
  - [x] 40.1 Add the bare seam for the deadline
    - Create `deadline.ts` with `startDeadline`, `remaining` and `stepLimit` as the design gives them. Add `deadline?: Deadline` to `Deps` in `types.ts`. Export the three functions and the type from `index.ts`. Nothing reads the deadline yet, so no behavior changes.
    - Files: `packages/sources/src/deadline.ts` (new), `packages/sources/src/types.ts`, `packages/sources/src/index.ts`
    - _Requirements: 22.2, 22.5, 26.2_

  - [x] 40.2 Write property test for Property 22 and the engine cases
    - Through `lookup` with stubbed `fetch` and a fake clock, and `deps.deadline` set to a 30-second deadline created by the caller, never by `guardedFetch`: a geocode that takes 9.5 seconds followed by a candidate call that never answers ends by 30 seconds. A geocode that uses the whole deadline starts no candidate call. For any geocode time and any candidate time the lookup ends by 30 seconds plus one tick, no call starts once the remaining time is zero, and each call's limit is the lesser of its own limit and the time that remains. A route whose first call starts 29 seconds after entry gives that call 1 second, not 30.
    - Invariant: C21. Failing line (agent records before any code edit): run on the code as it is, all 4 tests fail. `lookup.deadline.property.test.ts:89` (9.5-second geocode then a candidate call that never answers: `endedAt` is null at 30 seconds, the lookup ends at 34.5), `:98` (geocode that uses the whole deadline: lookup still running at 30 seconds, so a candidate call was started), `:113` (first call 29 seconds in: not finished after 1 second, it gets the geocoder's own 10 seconds), `:138` (property, shrunk to geocode 0, candidate never, budget 1000: lookup not ended by budget plus one tick).
    - **Property 22: One deadline bounds a whole lookup**
    - **Validates: Requirements 22.2, 22.3, 22.6, 22.7, 22.8**
    - Files: `packages/sources/test/lookup.deadline.property.test.ts` (new)
    - _Requirements: 22.2, 22.3, 22.6, 22.7, 22.8_

  - [x] 40.3 Write the route test for the lookup deadline
    - New `routes.lookup.deadline.test.ts`: through the lookup route with stubbed `fetch` and a fake clock, a 9.5-second geocode and a candidate call that never answers end by 30 seconds with `source-unavailable` and no class, and a geocode that uses the whole deadline starts no candidate call. A route whose first call starts 29 seconds after entry gives that call 1 second, not 30.
    - Invariants: C21, C3. Failing line (agent records before any code edit): run on the code as it is, all 3 tests fail. `routes.lookup.deadline.test.ts:122` (10-second gate checks, 9.5-second geocode, then a candidate call that never answers: the lookup has not ended by 30 seconds), `:136` (20.5 seconds at the gate and a 9.5-second geocode: the lookup has not ended by 30 seconds, so a candidate step was still running), `:155` (first call starts 29 seconds in: not aborted after 1 second, it keeps the geocoder's own 10 seconds). This test reads the engine through its built `dist`, so it fails today and is expected to keep failing until the rebuild in task 40.5.
    - Files: `apps/web/test/routes.lookup.deadline.test.ts` (new)
    - _Requirements: 22.1, 22.3, 22.6, 22.7_

  - [x] 40.4 Give every engine step the lesser of its own limit and the time that remains
    - In `guardedFetch` (`net.ts`), receive the deadline in `deps` and use `stepLimit(deps.deadline, timeoutMs)` as the timer, never creating a deadline of its own, and when the limit is zero return a timeout without calling `fetch`. In `runCandidates` (`route.ts`), race against the lesser of the budget and the time that remains. Apply the same to each further chain the opening search found.
    - Invariant: C21. Run task 40.2 and confirm it now passes. Do not rebuild here.
    - Files: `packages/sources/src/net.ts`, `packages/sources/src/route.ts`
    - _Requirements: 22.2, 22.3, 22.4_

  - [x] 40.5 Rebuild the engine once
    - The agent rebuilds the engine with its existing build script, once, after every engine edit of tasks 37 to 41 is done. It writes no source file. It does not run `npm install`.
    - Files: none
    - _Requirements: 22.1, 22.5_

  - [x] 40.6 Set one deadline in the lookup route and share the functions
    - In `app/api/lookup/route.ts`, create `startDeadline(30_000)` as the first line of `handle`, before the geocode, pass it down in `deps` to every outside call, and make the wrapped `beforeRequest` refuse when no time remains. In `src/budget.ts`, replace the Site's own `startDeadline` and `remaining` with re-exports of the engine's, so the two routes share one copy. The Count_Route's code does not change. Apply the same deadline to each further route found by the opening search.
    - Invariants: C21, C3. Run tasks 40.3 and the existing `budget.deadline.property.test.ts` and `routes.count.deadline.test.ts`, and confirm they pass.
    - Files: `apps/web/app/api/lookup/route.ts`, `apps/web/src/budget.ts`
    - _Requirements: 22.1, 22.3, 22.5_

- [x] 41. Every outside text a command prints goes through `printable()` (C49)
  - Class of bug: an outside value printed without the escape, and several copies of the escape. Before any edit, search `packages/sources/scripts` for `printable`, `asciiOnly`, `printableLine`, `io.out(`, `out(`, `console.log` and every template line that holds a value from a city, Census or EPA, in `prove.ts`, `crosscheck.ts`, `accuracy.ts`, `census.ts` and `gate.ts`. Every print site that holds an outside value gets the escape. Where more than one copy of `printable()` exists, keep one and make the others use it (C8). Add each further file found to the `Files:` line first.
  - Test rule (Requirement 26): tests first, run against the code as it is, failing line recorded in the task before any code edit. A test's oracle is never the function under test.
  - [x] 41.1 Write the tests for the printed lines
    - Through `prove`'s `main` with a stubbed Census reply whose matched line holds a bidirectional control character, assert that the matched line and the `confirmed:` line print escaped. A property test over any outside text asserts the printed line holds no character outside printable ASCII, checked with a character-range scan written in the test. Add a check that the printed form and the JSON form of an unreadable suffix reading (the `UNREADABLE` symbol) is the word "unreadable" in `prove`, `crosscheck` and `accuracy` and in the accuracy writers, and that no reader result is printed or written as is. Add one case each for `crosscheck`, `accuracy`, `census` and `gate` that has an outside value reaching a print site, and update any existing test that pins a raw line, found by search.
    - Invariant: C49. Failing line (agent records before any code edit): run against the code as it was. `scripts.printable.property.test.ts` fails with `expected 'matched address\t1 MAIN\u202e ST, DET...' to contain '\u202e'`: prove prints the Census matched line raw (`prove.ts` line 79, the `answerLines` template). The `confirmed:` line fails the same way (`prove.ts` line 106). `census` fails because `JSON.stringify(result, null, 2)` prints a city value raw in `rawCounts`. The `printable.ts` cases fail with "Cannot find module" and the scan cases fail because three copies of `printable()` and `asciiOnly()` exist and no script imports `./printable.js`. The crosscheck, gate and accuracy print cases already pass, since those sites already escape or print counts only. Existing tests that pinned a raw `confirmed:` or `matched address` line (`prove.confirm.test.ts`, `prove.confirm.property.test.ts`, `prove.test.ts`, `prove.demo.test.ts`) now expect the `printable()` form (JSON text with quotes and `\uXXXX` escapes, as part lines have today), so they fail until 41.2. Names 41.2 must use: `printable` and `suffixText` exported from `scripts/printable.ts`.
    - **Property 23: A command prints no raw outside text**
    - **Validates: Requirements 23.1, 23.2, 23.5, 23.6**
    - Files: `packages/sources/test/scripts.printable.property.test.ts` (new), `packages/sources/test/prove.confirm.test.ts`, `packages/sources/test/prove.confirm.property.test.ts`, `packages/sources/test/prove.test.ts`, `packages/sources/test/prove.demo.test.ts`
    - _Requirements: 23.1, 23.2, 23.5, 23.6_

  - [x] 41.2 Escape every outside text and keep one `printable()`
    - Create `scripts/printable.ts` holding the one `printable()` (everything outside printable ASCII escaped, as `prove.ts` does today) and make `prove.ts`, `crosscheck.ts`, `gate.ts`, `accuracy.ts` and `census.ts` use it. Put the Census matched line and the `confirmed:` line in `prove.ts` through it. Add to `printable.ts` one function that turns a suffix reading into text: null is "none", a string passes through `printable()`, and `UNREADABLE` is the word "unreadable". `prove`, `crosscheck` and `accuracy` and the accuracy writers use it wherever a suffix reading is printed or written, so no reader result is ever written to JSON or printed as is. Leave `agent-scope.ts`'s `printableLine` as it is and check it escapes the same characters.
    - Invariant: C49. Run task 41.1 and confirm it now passes.
    - Files: `packages/sources/scripts/printable.ts` (new), `packages/sources/scripts/prove.ts`, `packages/sources/scripts/crosscheck.ts`, `packages/sources/scripts/gate.ts`, `packages/sources/scripts/accuracy.ts`, `packages/sources/scripts/census.ts`
    - _Requirements: 23.1, 23.2, 23.3, 23.4_

- [x] 42. `storeSettings` refuses a setting that node-postgres would treat as unset (C23)
  - Class of bug: a setting that node-postgres reads as unset, so a `PG` variable fills it. Before any edit, read every value `storeSettings` returns and every check it makes, and search `apps/web` for `Number(`, `port` and `storeSettings`. Each returned value must be truthy to node-postgres. Add each further file found to the `Files:` line first.
  - Test rule (Requirement 26): tests first, run against the code as it is, failing line recorded in the task before any code edit. A test's oracle is never the function under test.
  - [x] 42.1 Write property test for Property 24 and the port cases
    - Port 0 and port 65536 are refused. With `PGPORT` set and a valid URL port, the client built from the settings uses the URL's port. For any integer port, the URL is accepted if and only if the port is from 1 to 65535, and the error text holds no part of the URL. The expected acceptance comes from a range check written in the test.
    - Invariants: C23, C49. Failing line (agent records before any code edit): `AssertionError: port 0: expected true to be false` in `storeSettings.port.property.test.ts` (property counterexample `[0]`), and `expected { host: 'db.example.com', ... "port": 0 ... } to be null` in the port 0 case. Today `storeSettings` returns port 0, which node-postgres reads as unset. Port 65536 and both `PGPORT` cases pass today and guard against loosening.
    - **Property 24: A store URL is accepted only with a port from 1 to 65535**
    - **Validates: Requirements 24.1, 24.3, 24.4, 24.5**
    - Files: `apps/web/test/storeSettings.port.property.test.ts` (new)
    - _Requirements: 24.1, 24.2, 24.3, 24.4, 24.5_

  - [x] 42.2 Refuse a port outside 1 to 65535
    - In `storeSettings.mjs`, after parsing, refuse the URL with the existing error that names only the variable unless the port is a whole number from 1 to 65535 or absent (5432). Keep the non-empty checks on host, user, password and database.
    - Invariants: C23, C49. Run task 42.1 and the existing `storeSettings.test.ts` and `db.pgEnv.property.test.ts`, and confirm they pass.
    - Files: `apps/web/db/storeSettings.mjs`
    - _Requirements: 24.1, 24.2_

- [x] 43. The deploy guide states the owner URL form (hygiene)
  - Class of bug: a rule that the scripts enforce and the guide does not state. Before any edit, read `docs/deploy.md` and `.env.example` for every place that names the owner URL or `DATABASE_OWNER_URL`, and record what the guide says today. Add each further file found to the `Files:` line first.
  - Test rule (Requirement 26): tests first, run against the document as it is, failing line recorded in the task before any edit.
  - [x] 43.1 Write the document test
    - New `deploy.ownerUrl.test.ts` reads `docs/deploy.md` and fails unless it says that the owner URL must end with no query or with exactly `?sslmode=verify-full`, and says how to change Neon's default connection string to that form, without a real password, host or database name. Title prefix `hygiene:`.
    - Failing line (agent records before any edit): run against the unedited `docs/deploy.md`, all 5 tests fail. First failure: `AssertionError: expected '# Deploying the site ...' to contain 'sslmode=verify-full'` at `deploy.ownerUrl.test.ts:13`. The guide today names `DATABASE_OWNER_URL` only in "Run the setup script" step 1 ("the owner connection string") and says nothing about a query, `sslmode`, Neon, `channel_binding` or `migrate.mjs`. `.env.example` line 9 lists `DATABASE_OWNER_URL=` with no form. No further file names the owner URL.
    - Files: `apps/web/test/deploy.ownerUrl.test.ts` (new)
    - _Requirements: 25.1, 25.2, 25.3, 25.4_

  - [x] 43.2 Write the passage into the deploy guide
    - Add a short passage where the guide names the owner URL: the form, the reason (`setup.mjs` and `migrate.mjs` refuse any other query), and how to edit Neon's default string to that form, with placeholders. Run task 43.1 and confirm it now passes.
    - Files: `docs/deploy.md`
    - _Requirements: 25.1, 25.2, 25.3_

- [x] 44. Checkpoint, second wave
  - Ensure all tests pass, ask the user if questions arise.
  - Run the engine and site test suites once with `--run` and report the counts. Confirm that every new test of tasks 37 to 43 failed for the recorded reason before its fix and passes now, and list any guard test that passed before.
  - Confirm that no file under `packages/power` changed, the root `package.json` is untouched, `package-lock.json` is as task 21 left it, and no version number changed. Confirm that no `fieldsHash` changed and no spec file changed. If a spec file or a `fieldsHash` must change, stop and ask the Owner.
  - Confirm that every file under `docs/security/` other than `docs/security/threat-model.md` is unchanged.
  - Files: none

- [x] 45. Run `npm run prove`
  - The agent runs `npm run prove` and reports its result. All ten cities must pass. It edits no file and prints no address (C40).
  - Files: none
  - _Requirements: 27.2_

- [x] 46. Run `npm run crosscheck` for each of the ten cities
  - The agent runs `npm run crosscheck` for each of `akron`, `dallas`, `dc`, `denver`, `detroit`, `norfolk`, `nys`, `philadelphia`, `pittsburgh` and `stlouis`, and reports for each that no row is less severe. It lists the rows whose class changed under Requirements 20 and 21, by city, value and count, with the direction of each change. If any row is less severe, it stops and reports it (C2). It edits no file and prints no address (C40). Values it prints go through `printable()`.
  - Files: none
  - _Requirements: 27.3, 27.4_

- [x] 47. Make the candidate filter ask for the house number and the core word, then run the accuracy command
  - Background (first run). The first run of `npm run accuracy -- --all 100 --write` gave one wrong-record answer for St. Louis: `route=confirmed candidates=1 kept=1 drawn-in-candidates=no kept-with-drawn-address-text=0`. In `scripts/accuracy.ts` the visitor confirms a choice only when `rowPasses` says the drawn row's own address geocodes to that line, so the matcher would have kept the drawn row. `buildCandidateWhere` in `packages/sources/src/where.ts` asked only for rows whose text holds the geocoder's spelling of the street (direction word, name and street type). A record of the same home written another way, with the street type missing or a direction word added or dropped, passes the matcher and is never fetched. The answer then comes from the other record alone, and if the unfetched record held the lead class the answer would be milder than the home's records.
  - Class of bug: the candidate filter is narrower than the matcher, against the rule in `where.ts` (C9) that the filter may only narrow and the exact match is decided later. Before any edit, search `packages/sources/src` and `apps/web` for `buildCandidateWhere`, `LIKE` and `streetPart`, and list every place that builds a filter from the street. Each place found gets the same rule, and each file found is added to the `Files:` line of the sub-task that edits it before that sub-task starts.
  - Test rule (Requirement 26): tests first, run against the code as it is, failing line recorded in the task before any code edit. A test's oracle is never the function under test (Requirement 28.12). Addresses in tests are shapes, written only in the forms `packages/sources/test/privacy.test.ts` allows (pinned public buildings and their allowed variants, or text built from parts). No test invents a house number on a real street (C40).
  - Order. The format has no explicit dependency syntax, so the order is the order of the sub-tasks and the waves in the Task Dependency Graph: 47.2 needs 47.1, and 47.3 needs 47.2. Each sub-task runs in its own wave.
  - Before 47.3, the agent reads `docs/accuracy.json` and keeps the per-city counts of task 36 in its reply, because no git command is allowed and the file is about to be replaced.
  - [x] 47.1 The filter asks for the house number and the street's core word
    - Write the tests first, in the where tests and properties that pin the filter text. They use a small LIKE evaluator written in the test file with its own regular expression (`%` is any run of characters, everything else is literal, anchored at both ends). For random street names, Direction_Words and Street_Type_Words, a row text made from the same number and Core_Word always matches the built filter. A row text that differs from the confirmed line only by a missing street type, the other spelling of the type, a missing direction word, or an extra one, matches for each of the split, spaced and plain patterns. Keep the test for the joined-letter home: the filter text for "123A" equals the filter text for "123" and never names the fraction column. Rewrite the existing tests that pin the old filter text so they pin the new text built from parts in the test.
    - Failing line (agent records before any code edit): run against the unedited `where.ts`, each of the four differences fails for each of the three patterns, 12 cases, because the old filter asks for the geocoder's whole street text and the evaluator finds no match. The record is written here before `where.ts` changes.
    - Recorded failing line (run on the unedited `where.ts`, 7 test files, 167 tests, 41 failed). Property 25 in `where.property.test.ts`: all three "number and core word with any direction word and type around them match" tests failed (prefix, spaced, split). Of the 12 difference cases, 11 failed: missing street type, other spelling of the type and missing direction word failed for all three patterns, and extra direction word failed for prefix and split. One case passed on the old code: spaced with an extra direction word, because the old spaced text `<n> %<street>%` has a wildcard before the street, so a direction word written before the street is already matched. The task text said 12 failed, and the real count is 11. That is 14 Property 25 failures in all (3 plus 11). The remaining 27 failures are tests that pin the old filter text and now pin the new text: `where.test.ts` (14), `where.split.property.test.ts` (4), `where.property.test.ts` Properties 1, 2 and 11 (3), `where.splitSuffix.property.test.ts` Property 18 (1), `where.zip.property.test.ts` Property 5 (1), `quote.test.ts` (3), `lookup.test.ts` (1). Example line: `expected 'UPPER(A) LIKE \'1 AAAA%\'' to be 'UPPER(A) LIKE \'1 %AAAA%\''`.
    - Implement in `where.ts`: one list of Street_Type_Words and one list of Direction_Words, a function that returns the Core_Word (the longest word left after the drop, the first on a tie, and the whole street part when no word is left), and the new filter text. Split reads `<houseNumberField> = <n> AND UPPER(<addressField>) LIKE '%<core>%'`. Spaced and plain both read `UPPER(<addressField>) LIKE '<lineNumber> %<core>%'`. The town, ZIP and exclusion clauses, the quoting and the refusal of `%` and `_` do not change (C20).
    - Then run the engine tests and `tsc`, and confirm that the tests of this sub-task pass and no other engine test fails. Do not rebuild the engine here. The rebuild happens once, at the start of 47.2.
    - Invariants: C2, C7, C9. The filter only narrows, and the local comparison still decides the match.
    - Files: `packages/sources/src/where.ts`, `packages/sources/test/where.test.ts`, `packages/sources/test/where.property.test.ts`, `packages/sources/test/where.split.property.test.ts`, `packages/sources/test/where.splitSuffix.property.test.ts`, `packages/sources/test/where.zip.property.test.ts`, `packages/sources/test/quote.test.ts`, `packages/sources/test/lookup.test.ts` (the agent adds each further file it changes, and removes a file it leaves alone, before editing it)
    - **Property 25: A record of the same home written another way is always matched by the filter**
    - **Validates: Requirements 28.1, 28.2, 28.3, 28.4, 28.5, 28.6, 28.7, 28.8, 28.9, 28.10, 28.12, 28.14, 28.15**
    - _Requirements: 28.1, 28.2, 28.3, 28.4, 28.5, 28.6, 28.7, 28.8, 28.9, 28.10, 28.12, 28.14, 28.15_

  - [x] 47.2 The end-to-end case and the live re-checks
    - Find the lookup test file that holds the end-to-end feed cases with a search for `recordCount` and `createFakeFetch` under `packages/sources/test`, and name it in the `Files:` line before editing it (`lookup.localmatch.property.test.ts` is the likely one). The step edits no source file.
    - Add one case. A fake feed holds two records for one home: one whose address text has the number and the street name only, with the lead class, and one whose address text has the number, a direction word, the name and the type, with the non-lead class. A fake geocoder maps both record texts and the typed address to the same matched line. The answer keeps both records, `recordCount` is 2, and the class is lead. Build every text from parts (C40).
    - Failing line. Since 47.1 is already done, the case passes now. Record that it would fail on the old filter text by showing, in the LIKE evaluator of 47.1, that the old filter text does not match the second record's address text: the old text asks for the geocoder's whole street spelling, so the feed returns one record and the answer reads non-lead. If a check of the old filter text is cheap, run it from the test; otherwise write the evaluator result in the task. The case is a guard from 47.1 onward.
    - Then run the live checks, in this order: rebuild the engine once; run `npm test` for `@aavi/sources` and for the web app and report the counts; run `npm run prove` and report that all ten cities pass; run the crosscheck command for each of the ten cities and report that no row is less severe (C2). A `prove` failure with `transport-limit` on `nys` alone was seen once before and passed on a rerun. One rerun of `prove` is allowed, and the agent reports both results. Nothing printed holds an address (C40).
    - Invariants: C2, C7, C9.
    - Files: `packages/sources/test/lookup.localmatch.property.test.ts` (found by the search for `recordCount` and `createFakeFetch`: it holds the end-to-end feed cases for one spec with a fake Geocoder and a fake feed), and no source file
    - _Requirements: 28.9, 28.13, 28.14, 28.15, 28.16_

  - [x] 47.3 Accuracy rerun
    - Recorded result (first rerun, engine 0.12.0, written to `docs/accuracy.md` and `docs/accuracy.json` on 3 December 2026 at 18:29 UTC; the Owner stopped the run's agent before it reported, and the head chef read the written report). All ten cities pass: 1,000 drawn, 847 answered, 847 same record, 0 wrong record, 0 less severe, 0 near-miss matched, 12 more severe and all 12 multi-record, median 2,594 ms. Two findings, each fixed by its own sub-task below: one city refused 14 of 100 homes with could-not-confirm-unique-match because the core word matched anywhere in the text (47.4), and one city's median printed as an unrounded number (47.5). The final run is 47.6.
    - Run `npm run accuracy -w @aavi/sources -- --all 100 --write`, with its console log written to a file in the temp folder, outside the repository (for example `Tee-Object -FilePath "$env:TEMP\aavi-accuracy-run.log"`). Never write the log into the repository. Delete `accuracy-run.log` from the repository root.
    - Report per city, in a short table beside the task 36 numbers kept before the run: the verdict, same-record, wrong-record, could-not-confirm-unique-match, the incomplete or cut-short count if the harness prints one, and median ms. It names no address. A suffix that reads unreadable appears in `docs/accuracy.json` and `docs/accuracy.md` only as the word "unreadable". It reports, for every more-severe answer, whether it is multi-record.
    - If any city shows a wrong-record, less-severe, near-miss-matched or more-severe-one-record answer, stop and report the diagnostic lines. Do not rerun to draw new rows (C2).
    - If a city ends unfinished only from network, timeout or feed errors, with no matching failure, run that city alone with `npm run accuracy -w @aavi/sources -- <source> 100`, at most twice, and report its verdict lines. Do not start a second full run. The Owner decides about the written report.
    - Invariants: C2, C7, C9, C40.
    - Files: `docs/accuracy.md`, `docs/accuracy.json`, written by the command
    - _Requirements: 18.10, 27.5, 27.6, 27.7, 28.16, 28.17_

  - [x] 47.4 The core word as a whole word
    - Class of bug: a filter word that matches inside a longer word. The search of 47.1 found one place that builds a filter from the street, `buildCandidateWhere` in `packages/sources/src/where.ts`.
    - Tests first, in `where.property.test.ts`: Property 26, three tests for each of the three patterns (a longer street name that starts with, ends with or holds the core word does not match; a one-letter street matches itself and no street that only holds the letter; a numbered street does not match a longer number that ends the same way). The LIKE evaluator of 47.1 is the oracle.
    - Recorded failing line (run on the match-anywhere `where.ts`): 9 Property 26 cases failed, all three tests for each of the three patterns.
    - Implement in `where.ts`: the core word is one bracketed group of four LIKE alternatives, the word alone, first, last or in the middle (design.md, "Whole-word group"). The tests that pin the filter text pin the new text, built from parts.
    - Proof: the engine suite passes; one city alone, 100 drawn, 96 answered, 0 wrong record, 0 less severe, could-not-confirm-unique-match 1 (was 14).
    - Invariants: C2, C7, C9, C21.
    - Files: `packages/sources/src/where.ts`, `packages/sources/test/where.property.test.ts`, `packages/sources/test/where.test.ts`, `packages/sources/test/quote.test.ts`, `packages/sources/test/lookup.test.ts`
    - _Requirements: 28.18, 28.19, 28.20_

  - [x] 47.5 The median rounds for every count
    - Class of bug: a printed number that is not rounded. The median of an odd count of lookup times was printed as the raw value, so one city's median showed many decimals in the table.
    - Test first, in `accuracy.report.test.ts`: the exported `median` of an odd count and of an even count each returns a whole number of milliseconds. Recorded failing line: the odd-count case returned the unrounded value.
    - Implement in `scripts/accuracy.ts`: export `median` and round its result for odd and even counts. Rebuild the engine once after this edit, before 47.6.
    - Files: `packages/sources/scripts/accuracy.ts`, `packages/sources/test/accuracy.report.test.ts`
    - _Requirements: 18.10_

  - [x] 47.6 Final accuracy rerun
    - Run the accuracy command of 47.3 once more on the engine with 47.4 and 47.5, log outside the repository, and report the same table beside the first rerun's numbers. The stop rules of 47.3 apply.
    - Invariants: C2, C7, C9, C40.
    - Files: `docs/accuracy.md`, `docs/accuracy.json`, written by the command
    - _Requirements: 18.10, 27.5, 27.6, 27.7, 28.16, 28.17, 28.18, 28.19, 28.20_
    - Result, 3 Dec 20:23 UTC, engine 0.12.0, written to `docs/accuracy.md` and `docs/accuracy.json`: all ten cities pass. 994 drawn (nys 94: 3 timeouts and 3 feed errors), 878 answered, 878 same record, 0 wrong record, 0 less severe, 0 near-miss matched, 9 more severe, all multi-record (nys 7, dallas 1, norfolk 1), 21 could-not-confirm-unique-match, median 2,902 ms. No stop rule was hit.
    - Per city, answered and median ms, first rerun then this one: detroit 64 / 82, 2,475 / 2,880; denver 93 / 97, 2,531 / 2,986; philadelphia 91 / 92, 2,653 / 2,933; dallas 89 / 92, 2,689 / 2,828; stlouis 93 / 90, 3,315 / 3,236; dc 84 / 97, 2,549 / 2,924; akron 98 / 100, 2,602 / 3,081; nys 65 / 57, 2,586 / 2,829; pittsburgh 78 / 79, 2,782.6 (unrounded, the bug 47.5 fixed) / 2,678; norfolk 92 / 92, 2,336 / 2,433. More severe, first then this one: 12 / 9, all multi-record both times. Every median is now a whole number. The medians are higher than the first rerun in nine of ten cities. This run did not measure why.
- [x] 48. OWNER: deploy
  - Owner only. Deploy the site.
  - Files: none
  - _Requirements: 14.6, 18.11_
  - Result, 4 Dec 2026 04:17 UTC: main pushed to 884ef2c with the owner's go-ahead; the production deploy from GitHub serves engine 0.12.0 (`/api/count` reports `"version":"0.12.0"`).

- [x] 49. OWNER: run `prove:live`
  - Owner only. Run `npm run prove:live` against the deployed site.
  - Files: none
  - _Requirements: 14.6, 18.11_
  - Result, 4 Dec 2026 04:19 UTC, `npm run prove:live -- --base https://aavi.vercel.app`: step 1 count pass (total 253960), step 2 lookup pass (5 lookups), step 3 cities pass (10 cities), step 4 check pass (5 rows), step 5 classifier pass (1000 cases), `m7: pass`, exit 0.

## Notes

- Tests-first is the proof for Requirement 14.15. In each pair of waves, the test sub-tasks run first and are expected to fail for the reason written in the sub-task. The fix sub-task then makes them pass.
- Tasks 9 and 16 first wrote a single count-drop base that a version change replaced. Task 24 changes it to one base per version, as Requirement 6.5 and Property 15 say. Tasks 3 and 6 and the predicate in task 2 received the same amendment, with a note that names the task that replaces them.
- Property 12 (tasks 9.2 and 24.3) has its own file, `countDrops.fell.property.test.ts`, so that it does not share a file with the Property 8 test written in the same wave.
- Task 12.4 changes the hash of every coded-value source. Until task 18, tests that compare a stored `fieldsHash` with a recorded live list can fail. Task 26.3 can do the same for a joined spec until task 32. That is expected.
- The three extra tests are kept: the scheme pairing test (task 12.3), the proof key list against the lookup route key list (task 7.1), and the `structure.md` and gate hint test (task 5.1).
- Property 6 (task 2.2) passes before and after its fix by design. It guards C1 against the fix widening official parts. The official-value guard in task 23.3 does the same.
- The design lists no numbered property for Requirements 14 and 16. The property tests in 27.1 and 29.1 are required by the tech steering and carry an invariant tag in place of a number. The design should gain numbers for them. The property test in 25.2 is Property 16.
- Only sub-task 24.8 rebuilds the engine in the fix waves. Sub-task 23.4 builds once before the fixes, in a wave where no other sub-task edits engine source.
- Task 35 replaces the earlier accuracy task. It runs once, after the version task and the second checkpoint, so the table carries 0.12.0.
- No fixture holds a family home's address (C40).
- Replaced earlier tasks (second wave). Tasks 1 to 36 are left as they were written, and these tasks are replaced in part by the tasks named here. The OWNER steps, formerly 37 and 38, are now 48 and 49 and are unchanged in text:
  - Task 22 (`readSuffix` returning null for unreadable text, the `?? fromText` fallback in `rowSuffix`, the Property 7 and Property 14 tests, and the one-letter-street exclusion in `helpers/generators.ts` and `lookup.timeout.property.test.ts`) is replaced by task 37.
  - Task 23 (the denial rule of Property 13, where any denial word anywhere stopped a lead name and a galvanized name, the five-word oracle in `leadWordPredicate.property.test.ts`, and the St. Louis cases that expected "LIKELY LEAD", "LEAD, STATUS UNKNOWN" and "COULD BE LEAD" to give lead) is replaced by tasks 38 and 39.
  - Task 23.5 (the exception list that kept every entry of 18 November) is replaced by task 39.3, which leaves only the three official keys in the list. Requirement 4.x text that named the denial words is amended in place by Requirements 20 and 21.
  - Task 27 said the lookup route needed no change. That was wrong: the lookup route ran the Census geocode, then the candidates or EPA, each on its own limit, for about 35 seconds. This wave corrects it in task 40.
  - Task 35 ran the accuracy command with 20 rows per city. Requirement 18.10 now says 100 rows per city, and task 47 runs it. Task 35 and task 36 are not reopened.
  - Property 7 and Property 14 are rewritten by tasks 37.2 and 37.3. Property 13 is rewritten by task 38.1. Property 5 is amended by task 39.1. New properties 17 to 24 belong to tasks 37 to 42.
- Checkpoint 44 expects no spec file and no `fieldsHash` to change. A new word rule can flag an official class-map key (task 38.3) or change a covered list. If either happens, the agent stops and asks the Owner, because C41 requires it before a spec changes, and the Owner decides whether a fingerprint task is added.
- The ordinal carve-out in Requirement 19.4 is kept by the Owner. A second token of digits followed by ST, ND, RD or TH and nothing else ("14TH", "2ND", "3RD", "1ST") is a street word, so a line with house number 1500, the ordinal 14TH, then ST and NW reads as no suffix. Any other second token with a digit, such as "2B" or "14-TH", stays unreadable. A keep case for that numbered street on both sides and a drop case for "2B" are carried by task 37.
- The three-way reader result (a string, null or `UNREADABLE`) is accepted. No reader result is ever written to JSON or printed as is. Prove, crosscheck and accuracy print an unreadable suffix as the word "unreadable". Tasks 37.7, 41.1 and 41.2 carry this, and 47 reports it.
- An unreadable suffix gives the verdict `drop-fraction-differs`, which counts as a drop of a suffix that differs.
- The three St. Louis raise-only values "LIKELY LEAD", "LEAD, STATUS UNKNOWN" and "COULD BE LEAD" on a non-lead base give unknown. "NON-LEAD", "NOT LEAD" and "NO LEAD" raise nothing (task 39).
- Task 39.3 removes every raise-only key it finds in the exception list, whatever the count. The list keeps only official-part keys, and its test refuses a raise-only key.
- The Lookup_Deadline is created when the route starts, before the geocode, and passed down. `guardedFetch` receives it and never creates one. Task 40.2 and 40.3 carry a case in which a first call starts 29 seconds after entry and gets 1 second, not 30.
- The split-pattern filter for a home written "123A" asks for house number 123 only, the same query as for "123". The local comparison keeps the rows whose suffix reads A (task 37.5 and 37.7).

- Task 47 is now a parent task (Requirement 28). The accuracy run found one St. Louis wrong-record answer caused by a candidate filter narrower than the matcher. Sub-task 47.1 fixes the filter, 47.2 proves it end to end and runs the live checks after one engine rebuild, and 47.3 runs the accuracy command again. The sub-tasks run in order, one per wave. The first rerun found two more problems: 47.4 asks for the core word as a whole word, and 47.5 rounds the median. They write different files, so they share a wave. 47.6 is the final run.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3", "2.1", "2.2", "2.3", "3.1", "3.2", "4.1", "4.2", "5.1", "6.1", "7.1", "8.1", "8.2", "9.1", "9.2", "9.3", "10.1"] },
    { "id": 1, "tasks": ["1.4", "2.4", "3.3", "4.3", "5.2", "6.2", "7.2", "8.3", "9.4", "10.2"] },
    { "id": 2, "tasks": ["11"] },
    { "id": 3, "tasks": ["12.1", "12.2", "12.3", "13.1", "13.2", "14.1", "15.1", "16.1", "16.2"] },
    { "id": 4, "tasks": ["12.4", "13.3", "14.2"] },
    { "id": 5, "tasks": ["15.2"] },
    { "id": 6, "tasks": ["16.3"] },
    { "id": 7, "tasks": ["17"] },
    { "id": 8, "tasks": ["18"] },
    { "id": 9, "tasks": ["19"] },
    { "id": 10, "tasks": ["20"] },
    { "id": 11, "tasks": ["21"] },
    { "id": 12, "tasks": ["22.1", "22.2", "22.3", "22.4", "23.1", "23.2", "23.3", "23.4", "24.1", "24.2", "24.3", "24.4", "24.5", "24.6", "25.1", "25.2", "25.3", "25.4", "26.1", "26.2", "27.1", "27.2", "28.1", "29.1", "29.2"] },
    { "id": 13, "tasks": ["22.5", "23.5", "24.7", "25.5", "26.3", "27.3"] },
    { "id": 14, "tasks": ["28.2", "29.3"] },
    { "id": 15, "tasks": ["24.8"] },
    { "id": 16, "tasks": ["23.6", "30.1"] },
    { "id": 17, "tasks": ["31"] },
    { "id": 18, "tasks": ["32"] },
    { "id": 19, "tasks": ["33"] },
    { "id": 20, "tasks": ["34"] },
    { "id": 21, "tasks": ["35"] },
    { "id": 22, "tasks": ["36"] },
    { "id": 23, "tasks": ["37.1", "38.1", "38.2", "39.1", "39.2", "40.1", "41.1", "42.1", "43.1"] },
    { "id": 24, "tasks": ["37.2", "37.3", "37.4", "37.5", "37.6", "40.2", "40.3"] },
    { "id": 25, "tasks": ["37.7", "38.3", "40.4", "42.2", "43.2"] },
    { "id": 26, "tasks": ["39.3", "41.2"] },
    { "id": 27, "tasks": ["40.5"] },
    { "id": 28, "tasks": ["40.6"] },
    { "id": 29, "tasks": ["44"] },
    { "id": 30, "tasks": ["45"] },
    { "id": 31, "tasks": ["46"] },
    { "id": 32, "tasks": ["47.1"] },
    { "id": 33, "tasks": ["47.2"] },
    { "id": 34, "tasks": ["47.3"] },
    { "id": 35, "tasks": ["47.4", "47.5"] },
    { "id": 36, "tasks": ["47.6"] },
    { "id": 37, "tasks": ["48"] },
    { "id": 38, "tasks": ["49"] }
  ]
}
```
