# Implementation Plan: City Gate

## Overview

This plan adds the gate command, the M3 proof command, the shared buildings file and the gate hook to `@aavi/sources`, and moves the package to 0.7.0. Tasks 1 to 10 are done. Tasks 11 to 15 follow the live proof of Kiro IDE 1.5.37: Kiro passes no file-save hook output to the agent, reads `timeout` only at the hook level, and fires PostFileSave for files the agent creates. Task 11 therefore replaces the two hooks of task 4.1 with a command hook that writes `.city-gate/report.txt` and an agent hook that has the agent read it. The version stays 0.7.0. All file paths below are relative to the repository root. Test commands run with `packages/sources` as the working directory, so `<file>` in `npx vitest run <file>` is the path under `packages/sources`. Every test task is done only when its own file passes. The type-checked `npm test` runs at the checkpoints. No task runs a git command.

## Tasks

- [x] 1. Export the engine's key rule
  - [x] 1.1 Add `engineKeyFor` to the classifier and export it
    - Split the key derivation out of `readValue` into the exported `engineKeyFor(raw: unknown): string | null`. Text is trimmed of space, tab, CR and LF. A safe integer that is not `-0` becomes its decimal text. Anything else, or an empty result, gives null.
    - `readValue` and `classify` call it. Their behavior does not change, including the `Object.hasOwn` guard against `constructor` and `__proto__`.
    - Export `engineKeyFor` from `src/index.ts`. No other export changes.
    - Files: `packages/sources/src/classify.ts`, `packages/sources/src/index.ts`
    - _Requirements: 4.4, 14.7_

- [x] 2. Share the public test buildings
  - [x] 2.1 Create the buildings file
    - Export `Building` (`number`, `typedStreet`, `word`, `tail`), `BUILDINGS` with the nine entries in design.md and requirement 11.3, and `buildingAddress(building)` that joins number, typed street and tail at run time.
    - No full street address is held as one text literal.
    - Files: `packages/sources/scripts/buildings.ts`
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.9, 11.10_

  - [x] 2.2 Switch the recorder to the shared table and keep it refusing detroit
    - Remove the recorder's own `BUILDINGS` table. Import `BUILDINGS` and `buildingAddress` from `scripts/buildings.ts`. The Geocoder call uses `buildingAddress`. `addressCheck` reads number and word from the shared table.
    - Check `key === 'detroit'` before the table lookup and return `unknown-source` (prints `error: unknown-source`, exit 1, no network call, no file written), even though the table now holds a detroit entry.
    - Output for the eight other keys is unchanged from 0.6.0. Detroit fixtures and the top-level `manifest.json` are not touched.
    - Files: `packages/sources/scripts/record-fixtures.ts`
    - _Requirements: 11.5, 11.6, 11.7, 11.8_

- [x] 3. Gate and proof commands
  - [x] 3.1 Write the gate command
    - Export `Io`, `GateKind`, `ValueLine`, `UnusedKeyLine`, `scanValues` and `main` as in design.md. `main(argv, io, deps?, loadRegistry?)` loads the registry with a dynamic `import('../src/specs.js')` inside its own try, so a `SpecError` prints `gate: fail bad-spec` plus the error's field path, and any other throw prints `gate: fail bad-spec` alone.
    - One argument only. Zero or more is a usage line and exit 2 with no network call. An unresolved key prints `error: unknown-source`, exit 1, no network call. Never print the token, the key or a URL.
    - Print the shape (dialect, one line per `declaredParts` entry in order, address pattern, locality key names, record date kind) before any network call.
    - Make exactly two requests: `queryCount` with no filter and `queryPartGroups`. No Geocoder call. A Feed failure or truncated list ends with `gate: fail <kind>` and no counts or value lines.
    - `scanValues` prints one line per distinct raw value per field, ASCII-escaped by the crosscheck rule, with class from `classifyRecord` and the summed count. It marks `unlisted` from `engineKeyFor` and `Object.hasOwn`, marks `blank` for null or all-whitespace text, and prints a `not seen` line per unused class map key. It never calls `classify(` directly.
    - Print totals (row count, grouped total, per-class rows from `summarizeGroups`, more severe, equal and less severe when a whole-line class is declared) and one warning line per field with unlisted values.
    - Verdict priority: Feed failure, then `count-mismatch`, then `less-severe`, else `gate: pass`. Unlisted values alone still pass. No failure line carries a class.
    - Files: `packages/sources/scripts/gate.ts`
    - _Requirements: 1.2, 1.3, 1.4, 1.5, 1.6, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9, 4.10, 4.11, 5.1, 5.2, 5.3, 5.4, 5.5, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8_

  - [x] 3.2 Write the proof command
    - Export `Io`, `BlockFailureKind`, `BlockResult`, `runBlock` and `main`. Any argument is a usage line and exit 2 with no network call.
    - For each source in registry order, look up its public building through `buildingAddress`, run `census` and `queryCount`, and run the crosscheck summary. Print the answer fields, one line per declared part, the census basis, total, count and equality, and the more and less severe rows (or per-class rows when there is no whole-line class).
    - A missing building entry marks that source `fail` with `no-building` and makes no network call for it. A non-answer, a census total that differs from the count, a less-severe row, or any named failure marks that source `fail`. A failure line holds only the key and the kind. Continue through all nine sources.
    - Print one pass or fail line per source, then `m3: pass` and exit 0, or `m3: fail` and exit 1. Accept no address from arguments or environment. Never call `classify(` directly.
    - Files: `packages/sources/scripts/prove.ts`
    - _Requirements: 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 12.9, 12.10, 12.11, 12.12, 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.8, 13.9_

- [x] 4. Hook and package wiring
  - [x] 4.1 Write the hook file and the hook script
    - `.kiro/hooks/city-gate.json`: `version` `v1`, two hooks (`PostFileCreate`, `PostFileSave`), each with a name, a description, the matcher `packages[\\/]sources[\\/]sources[\\/][^\\/]+\.json$`, a `command` action `node .kiro/hooks/scripts/city-gate.mjs` and timeout 900.
    - `.kiro/hooks/scripts/city-gate.mjs`: plain Node, no TypeScript, no import from `packages/sources`. Export `findAcceptedKeys(event, repoRoot)`, `runGateForKey(key, repoRoot, runStep)` and `makeRunner(platform)`. Read the Event from stdin, search every string at any depth for a Spec_Path, accept a key only when it matches `^[a-z][a-z0-9-]*$` and exists in `packages/sources/sources/`, keep first-appearance order, and exit 0 silently on invalid JSON or no accepted key.
    - Run `npm run build`, `npm run gate -- <key>`, `npm test` in order from the repository root, each stopped after 300 seconds and each keeping at most 5 MiB of output (the tail). On Windows start each Step through the shell with fixed text plus the key. Elsewhere start `npm` with an argument list and no shell. Use no Event text except the accepted key.
    - On success print the Gate_Report and exit 0. On failure or timeout print the Step name, `timeout` when it applies, and the last 60 lines to standard error, then exit 1. Add the fixed hint line for `error: unknown-source` on an existing spec file. Remove the `SOCRATA_APP_TOKEN` value from everything printed. Print no environment value.
    - Files: `.kiro/hooks/city-gate.json`, `.kiro/hooks/scripts/city-gate.mjs`
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.8, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9, 10.1, 10.2, 10.3, 10.4, 10.5, 10.6_

  - [x] 4.2 Bump the version to 0.7.0 and add the package scripts
    - Package `package.json`: version `0.7.0`, scripts `gate` and `prove`, each `node --dns-result-order=ipv4first dist/scripts/gate.js` and `node --dns-result-order=ipv4first dist/scripts/prove.js`. The `files` list does not change.
    - Root `package.json`: scripts `gate` and `prove`, each `npm run <name> -w @aavi/sources --`.
    - `package-lock.json`: the `packages/sources` entry becomes version `0.7.0`.
    - Files: `packages/sources/package.json`, `package.json`, `package-lock.json`
    - _Requirements: 12.1, 14.1, 14.2, 14.3, 14.4, 14.5, 1.1_

  - [x] 4.3 Make the hook script importable by the type-checked tests
    - Add `.kiro/hooks/scripts/city-gate.d.mts` declaring the three exports. Change `packages/sources/tsconfig.test.json` only if the tests' `include` does not already reach the declaration. Then confirm `npx tsc --noEmit -p tsconfig.test.json` still passes for existing files.
    - Files: `.kiro/hooks/scripts/city-gate.d.mts`, `packages/sources/tsconfig.test.json`
    - _Requirements: 9.9, 15.17_

- [x] 5. Checkpoint: the build compiles
  - Run `npm run build` from the repository root. It must compile with no error. Ask the user if questions arise.

- [x] 6. Update existing tests for the new code
  - [x] 6.1 Expect version 0.7.0 in the tests that carry it
    - Change the `0.6.0` expectations to `0.7.0`, including the packed tarball name check. Keep every run count the same or higher and skip nothing. Finish by running `npx vitest run test/package.test.ts test/census.test.ts test/census.property.test.ts test/bundle.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/package.test.ts`, `packages/sources/test/census.test.ts`, `packages/sources/test/census.property.test.ts`, `packages/sources/test/bundle.test.ts`
    - _Requirements: 14.6, 14.4, 15.18_

  - [x] 6.2 Cover `engineKeyFor` in the classifier property test
    - Add a property that `engineKeyFor` agrees with `readValue`: it returns null exactly when the reader reads unknown without a lookup, and a non-null key is the trimmed text or the decimal text of a safe integer. Cover case, inner space and non-breaking space variants, `-0`, `constructor` and `__proto__`. Use `RUNS_HEAVY`. Start the test file with its not-covered comment. Finish by running `npx vitest run test/classify.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/classify.property.test.ts`
    - _Requirements: 4.4, 15.15_

  - [x] 6.3 Extend the scan test for the new scripts
    - Assert that `scripts/gate.ts` and `scripts/prove.ts` never call `classify(`, and that the existing rule (only `classify.ts` and `census.ts` call it) still holds. Assert no file under `scripts/` holds a full street address as one text literal. Finish by running `npx vitest run test/scan.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/scan.test.ts`
    - _Requirements: 4.4, 11.10, 15.16_

  - [x] 6.4 Let the privacy scan allow the buildings file
    - Add `scripts/buildings.ts` to the files allowed to hold every building, in place of `scripts/record-fixtures.ts`. Every other location stays an offender. Finish by running `npx vitest run test/privacy.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/privacy.test.ts`
    - _Requirements: 11.10, 15.16_

- [x] 7. Example tests
  - [x] 7.1 Test the buildings table and the recorder refusal
    - The table's key set equals the registry's key set. The eight non-Detroit entries join to the same address string the 0.6.0 recorder built inline. The recorder given `detroit` prints `error: unknown-source`, exits 1, makes no network call (scripted fetch call count 0) and writes no file. The Detroit fixtures and `manifest.json` are unchanged. Start with the not-covered comment. Finish by running `npx vitest run test/buildings.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/buildings.test.ts`
    - _Requirements: 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 11.9, 15.1_

  - [x] 7.2 Test the gate command
    - Use the scripted fetch only. Cover: the full report for a clean hand-built source ending `gate: pass`; usage errors for 0 and 2 arguments; `unknown-source` for empty, wrong-case and `constructor` keys with zero fetch calls; registry load replaced by a function that throws a `SpecError` (path printed) and by one that throws a plain `Error` (`gate: fail bad-spec` alone); each Feed failure kind; `too-many-groups` with no counts printed; `count-mismatch`; `less-severe`; the priority order between them; no token, key or URL in output. Start with the not-covered comment. Finish by running `npx vitest run test/gate.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/gate.test.ts`
    - _Requirements: 1.3, 1.4, 1.6, 2.6, 3.3, 3.5, 3.6, 3.7, 6.1, 6.2, 6.3, 6.4, 6.7, 6.8, 15.1, 15.6, 15.7_

  - [x] 7.3 Test the proof command
    - Use the scripted fetch only. Cover: nine blocks in registry order and `m3: pass` when all answer; one source forced to a non-answer, one to a census mismatch, one to a less-severe row, each marking that source alone `fail`, continuing through the rest and ending `m3: fail`; any argument gives usage and exit 2 with no network call; no class in a failure line. Start with the not-covered comment. Finish by running `npx vitest run test/prove.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/prove.test.ts`
    - _Requirements: 12.2, 12.4, 12.8, 13.1, 13.2, 13.3, 13.4, 13.5, 13.7, 13.9, 15.1, 15.13_

  - [x] 7.4 Test the hook file and the hook script
    - Read `.kiro/hooks/city-gate.json` and assert two hooks, `v1`, triggers, name and description, timeout 900, the `command` action, and the matcher against `packages/sources/sources/denver.json` and the backslash form (match) and `packages/sources/package.json` and `packages/sources/test/fixtures/denver/geocode.json` (no match).
    - With a fake runner and fake timers, assert the script's output and exit code for a passing run, a failing Step (last 60 lines), a timed-out Step, an unknown source hint, an event with no key, and a planted token value in Step output. Run no real `npm` process. Start with the not-covered comment. Finish by running `npx vitest run test/hooks/cityGate.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/hooks/cityGate.test.ts`
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 9.3, 9.4, 9.5, 9.7, 9.9, 15.12, 15.14, 15.17_

- [x] 8. Property tests
  - [x] 8.1 Write property test for the value lines
    - **Property 1: Every seen value appears exactly once with its true class and count**
    - **Validates: Requirements 4.1, 4.2, 4.3, 15.2**
    - Use fast-check with `RUNS_HEAVY`. Finish by running `npx vitest run test/gate.values.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/gate.values.property.test.ts`

  - [x] 8.2 Write property test for the unlisted mark
    - **Property 2: Unlisted marks exactly the non-blank, non-own-key values**
    - **Validates: Requirements 4.5, 4.7, 15.3**
    - Include case, inner space and non-breaking space variants. Use `RUNS_HEAVY`. Finish by running `npx vitest run test/gate.unlisted.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/gate.unlisted.property.test.ts`

  - [x] 8.3 Write property test for the blank mark
    - **Property 3: Blank marks exactly null and all-whitespace text, and never doubles as unlisted**
    - **Validates: Requirements 4.6**
    - Use `RUNS_HEAVY`. Finish by running `npx vitest run test/gate.blank.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/gate.blank.property.test.ts`

  - [x] 8.4 Write property test for the not-seen lines
    - **Property 4: Not-seen marks exactly the class map keys no row holds**
    - **Validates: Requirements 4.8, 4.9, 15.4**
    - Use `RUNS_HEAVY`. Finish by running `npx vitest run test/gate.notseen.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/gate.notseen.property.test.ts`

  - [x] 8.5 Write property test for the totals
    - **Property 5: Printed counts sum to the grouped total, for every field and for the whole report**
    - **Validates: Requirements 4.11, 5.2, 5.5, 15.5**
    - Use `RUNS_HEAVY`. Finish by running `npx vitest run test/gate.totals.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/gate.totals.property.test.ts`

  - [x] 8.6 Write property test for the verdict
    - **Property 6: The verdict is pass exactly when no Feed failure, no count mismatch and no less-severe row occurred**
    - **Validates: Requirements 3.5, 6.1, 6.2, 6.3, 6.7, 15.6, 15.7**
    - Use the scripted fetch and `RUNS_HEAVY`. Finish by running `npx vitest run test/gate.verdict.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/gate.verdict.property.test.ts`

  - [x] 8.7 Write property test for unlisted values alone
    - **Property 7: A report whose only finding is an unlisted value still passes**
    - **Validates: Requirements 6.5, 15.8**
    - Use `RUNS_HEAVY`. Finish by running `npx vitest run test/gate.unlistedpass.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/gate.unlistedpass.property.test.ts`

  - [x] 8.8 Write property test for the hook's key search
    - **Property 8: The hook finds the accepted key regardless of event shape**
    - **Validates: Requirements 8.2, 8.3, 8.4, 8.7, 15.9**
    - Use `RUNS_HEAVY`. Finish by running `npx vitest run test/hooks/cityGate.keys.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/hooks/cityGate.keys.property.test.ts`

  - [x] 8.9 Write property test for the silent event
    - **Property 9: An event with no accepted key yields silent success**
    - **Validates: Requirements 8.6, 15.10**
    - Use `RUNS_HEAVY`. Finish by running `npx vitest run test/hooks/cityGate.silent.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/hooks/cityGate.silent.property.test.ts`

  - [x] 8.10 Write property test for the key rule
    - **Property 10: No accepted key ever holds a shell-meaningful character**
    - **Validates: Requirements 8.5, 10.1, 15.11, 15.20**
    - Use `RUNS_HEAVY`. Finish by running `npx vitest run test/hooks/cityGate.keyRule.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/hooks/cityGate.keyRule.property.test.ts`

  - [x] 8.11 Write property test for the runner shape
    - **Property 11: The runner receives the right shape on each platform branch**
    - **Validates: Requirements 10.1, 15.19**
    - Use a fake runner and `RUNS_HEAVY`. Finish by running `npx vitest run test/hooks/cityGate.runner.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/hooks/cityGate.runner.property.test.ts`

  - [x] 8.12 Write property test for secret scrubbing
    - **Property 12: A matching secret value never appears in the hook's printed output**
    - **Validates: Requirements 10.4, 10.5, 15.12**
    - Use `RUNS_HEAVY`. Finish by running `npx vitest run test/hooks/cityGate.secret.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/hooks/cityGate.secret.property.test.ts`

  - [x] 8.13 Write property test for the proof's per-block verdict
    - **Property 13: The proof marks a source failed exactly when its block has a problem**
    - **Validates: Requirements 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 15.13**
    - Use the scripted fetch and `RUNS_HEAVY`. Finish by running `npx vitest run test/prove.verdict.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/prove.verdict.property.test.ts`

  - [x] 8.14 Write property test for a missing building
    - **Property 14: A missing Buildings_Table entry fails that source alone, with no network call**
    - **Validates: Requirements 13.8**
    - Use `RUNS_HEAVY`. Finish by running `npx vitest run test/prove.nobuilding.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/prove.nobuilding.property.test.ts`

  - [x] 8.15 Write property test for the privacy scan on buildings
    - **Property 15: The privacy scan finds a planted building anywhere outside its allowed home**
    - **Validates: Requirements 11.10, 15.16**
    - Reuse the existing planting mechanism from `test/privacy.test.ts` with `scripts/buildings.ts` as an allowed home. Use `RUNS_HEAVY`. Finish by running `npx vitest run test/privacy.buildings.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/privacy.buildings.property.test.ts`

- [x] 9. Checkpoint: all tests pass
  - Run `npm test` from the repository root. It must show 0 failed and 0 skipped, with every existing test at its run count or higher. Ask the user if questions arise.

- [x] 10. Final automated verification
  - Run these from the repository root, in order: `npm run build`, `npm test`, `npm run gate -- <key>` once for each of `detroit`, `denver`, `philadelphia`, `dallas`, `stlouis`, `dc`, `akron`, `nys` and `pittsburgh`, then `npm run prove`. Run no git command.
  - Report exactly: the build result; the `npm test` totals showing 0 failed and 0 skipped; the verdict line and exit code of each of the nine gate runs; the full Gate_Report for `dc` and for `nys`; the whole `npm run prove` output, ending in `m3: pass`.
  - If a live command cannot finish, name the failure kind and do not report a zero. If a live number differs from a reference number, state the measured number and edit no class map.
  - Files: none (this task writes no file)
  - _Requirements: 16.1, 16.2, 16.3, 16.4, 16.5, 16.6, 16.11_

- [x] 11. Report file, two hooks and the supporting edits
  - [x] 11.1 Rewrite the hook script to write the report file and export `runHookEvent`
    - Export `runHookEvent(eventText, repoRoot, runStep, env, now)` from `.kiro/hooks/scripts/city-gate.mjs`. It does everything `main` did and returns `{ code, stdout, stderr }`. `main` only reads standard input, calls it, writes `stdout` and `stderr`, and exits with `code`. Keep `findAcceptedKeys`, `runGateForKey` and `makeRunner` exported.
    - At the start of every run, before any Step, create `.city-gate/` under `repoRoot` and write `report.txt` with `city gate: running`, `time: <ISO 8601 UTC>` and `keys: <keys>` or `keys: none`. Read each accepted spec file's bytes at this point and hash them with SHA-256.
    - At the end of every run replace the file with the final report: line 1 `city gate: pass`, `city gate: fail <step>` or `city gate: nothing gated`; line 2 the end time; line 3 the keys; one `spec sha256 <key>: <64 lowercase hex>` line per accepted key; one blank line; then the Gate_Report of each key on a pass, exactly the standard error text on a fail, and nothing on a nothing-gated run.
    - Write every report to `report.txt.tmp` first and rename it over `report.txt`. Leave no `.tmp` file. Cut each line longer than 200 characters to its first 200 characters plus `...[cut]`. Remove the `SOCRATA_APP_TOKEN` value from the report as from standard error.
    - A no-key, invalid-JSON or no-accepted-key event writes the nothing-gated report, prints nothing and returns code 0. A failing final write returns code 1 with standard error `report: not written`. Standard output and standard error are otherwise as before.
    - Files: `.kiro/hooks/scripts/city-gate.mjs`
    - _Requirements: 8.6, 9.9, 9.10, 9.11, 9.12, 9.13, 9.14, 9.15, 9.16, 9.17, 9.18, 10.5, 10.6_

  - [x] 11.2 Declare `runHookEvent` in the type file
    - Add `runHookEvent(eventText: string, repoRoot: string, runStep, env: Record<string, string | undefined>, now: () => Date): Promise<{ code: number; stdout: string; stderr: string }>` to `.kiro/hooks/scripts/city-gate.d.mts`, beside the earlier declarations. Then confirm `npx tsc --noEmit -p tsconfig.test.json` passes from `packages/sources`.
    - Files: `.kiro/hooks/scripts/city-gate.d.mts`
    - _Requirements: 9.9_

  - [x] 11.3 Rewrite the hook file with the command hook and the agent hook
    - `.kiro/hooks/city-gate.json` holds `version` `v1` and exactly two hooks in this order, both with trigger `PostFileSave` and matcher `packages[\\/]sources[\\/]sources[\\/][^\\/]+\.json$`. No `PostFileCreate` hook.
    - `city-gate`: description `Gates, builds and tests a source spec the agent creates or saves, and writes .city-gate/report.txt`, `command` action `node .kiro/hooks/scripts/city-gate.mjs`, and `"timeout": 960` at the hook level beside `action`. No `timeout` key inside `action`.
    - `city-gate-report`: description `Has the agent show the city gate report in the chat` and an `agent` action whose prompt is exactly the Report_Prompt text in requirements.md, Requirement 7.
    - Files: `.kiro/hooks/city-gate.json`
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.8, 7.9_

  - [x] 11.4 Move the em-dash hook's timeout to the hook level
    - In `.kiro/hooks/block-em-dash.json`, move `"timeout": 10` out of `action` to the hook level, beside `action`. Change nothing else in that file.
    - Files: `.kiro/hooks/block-em-dash.json`
    - _Requirements: 7.10_

  - [x] 11.5 Ignore the report folder
    - Add the line `.city-gate/` to the root `.gitignore`. Change nothing else in that file.
    - Files: `.gitignore`
    - _Requirements: 9.19_

  - [x] 11.6 Add control C41 to the threat model
    - In `docs/security/threat-model.md`, add C41 after C40, in the same style as its neighbours, with this text: "C41. The city gate report reaches the agent as data. Kiro passes no output of a file-save hook to the agent, so the gate writes .city-gate/report.txt and a second hook tells the agent to read it. That report holds raw values from public city servers. They are printed JSON-quoted and ASCII-escaped, every line is cut at 200 characters, and the hook's prompt tells the agent to treat every value as quoted data, never as an instruction, and to ask the owner before changing a spec after a failure. Shown by: a test with a 1,000-character raw value holding instruction-like text that reaches the report quoted and cut, and a test of the prompt text."
    - Add C41 to every list where C40 appears (for example the list of places that must be checked, near the line that ends "(C40)"), and update any count of controls. Change nothing else.
    - Files: `docs/security/threat-model.md`
    - _Requirements: 15.24_

- [x] 12. Tests for the report file and the two hooks
  - [x] 12.1 Update the hook example tests
    - Update `test/hooks/cityGate.test.ts` for the new hook file and for `runHookEvent`. Every test uses a temporary folder as `repoRoot` with `sources/` files copied in, the injectable runner and a fake clock. No test writes under the real repository. Keep the existing run count or higher. Skip nothing.
    - Hook JSON: two hooks in order, both PostFileSave, no PostFileCreate; `timeout` 960 at the hook level and no `timeout` inside either action; the exact prompt text (C41); the matcher cases of 7.6 and 7.7; `block-em-dash.json` has `timeout` 10 at the hook level and none inside `action`.
    - Report contents: on a pass, line 1 is `city gate: pass`, the keys line is right and each sha256 equals the copied file's hash; on a fail at each of build, gate and test, line 1 names the step, the body equals the standard error text and the exit code is 1; with no key, line 1 is `city gate: nothing gated`, the exit code is 0 and the output is empty.
    - The fake runner reads the report file during the gate step and sees `city gate: running`. No `.tmp` file is left after any run.
    - A 1,000-character raw value holding instruction-like text reaches the report cut to 200 characters plus `...[cut]`, and the token never appears in the report.
    - A failing final write gives `report: not written` and exit code 1.
    - Root `.gitignore` holds `.city-gate/`.
    - Keep the not-covered comment at the top. Finish by running `npx vitest run test/hooks/cityGate.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/hooks/cityGate.test.ts`
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9, 7.10, 8.6, 9.10, 9.11, 9.12, 9.13, 9.14, 9.15, 9.16, 9.17, 9.19, 15.14, 15.21, 15.22, 15.23, 15.24, 15.25, 15.27, 15.28_

  - [x] 12.2 Update the existing hook property tests
    - Change the five existing property files that call the old hook entry flow so they use the new hook file and `runHookEvent` where they ran the whole flow, with a temporary `repoRoot`. Keep each file's run count or higher and skip nothing.
    - Finish by running `npx vitest run test/hooks/cityGate.keys.property.test.ts test/hooks/cityGate.silent.property.test.ts test/hooks/cityGate.keyRule.property.test.ts test/hooks/cityGate.runner.property.test.ts test/hooks/cityGate.secret.property.test.ts`. Done only when all pass.
    - Files: `packages/sources/test/hooks/cityGate.keys.property.test.ts`, `packages/sources/test/hooks/cityGate.silent.property.test.ts`, `packages/sources/test/hooks/cityGate.keyRule.property.test.ts`, `packages/sources/test/hooks/cityGate.runner.property.test.ts`, `packages/sources/test/hooks/cityGate.secret.property.test.ts`
    - _Requirements: 8.2, 8.3, 8.4, 8.6, 8.7, 10.1, 10.5, 15.9, 15.10, 15.11, 15.12, 15.19, 15.20, 15.28_

  - [x] 12.3 Write property test for the report's first line
    - **Property 16: Line 1 of the report always agrees with the exit code**
    - **Validates: Requirements 9.11, 9.13, 9.17, 15.22, 15.26**
    - Over random step outcomes (pass, fail, timeout) and 0 to 3 accepted keys, in a temporary folder with the injectable runner, line 1 is `city gate: pass` or `city gate: nothing gated` exactly when the code is 0, and `city gate: fail <step>` exactly when the code is 1. Include the failing-write case. Use `RUNS_HEAVY` and the not-covered comment. Finish by running `npx vitest run test/hooks/cityGate.report.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/hooks/cityGate.report.property.test.ts`

  - [x] 12.4 Write property test for cutting and scrubbing
    - **Property 17: Report lines are cut and scrubbed**
    - **Validates: Requirements 9.15, 9.16, 15.24**
    - Over random raw text and random non-empty token values spliced into step output, every report line is at most 200 characters plus `...[cut]`, a cut line equals the first 200 characters plus `...[cut]`, and the token never appears. Use `RUNS_HEAVY` and the not-covered comment. Finish by running `npx vitest run test/hooks/cityGate.cut.property.test.ts`. Done only when it passes.
    - Files: `packages/sources/test/hooks/cityGate.cut.property.test.ts`

- [x] 13. Checkpoint: all tests pass
  - Run `npm test` from the repository root. It must show 0 failed and 0 skipped, with every existing test at its run count or higher. The version stays 0.7.0. Ask the user if questions arise.

- [x] 14. Final automated verification of the report hook
  - Run these from the repository root, in order: `npm run build`, `npm test`.
  - Report the build result and the `npm test` totals: 0 failed and 0 skipped, with the test count and the file count.
  - Then run the real hook command twice from the repository root in PowerShell: `'{"hook_event_name":"PostFileSave","file_path":"packages/sources/sources/akron.json"}' | node .kiro/hooks/scripts/city-gate.mjs` and the same with `nys.json`. The `nys` run takes several minutes, so give the command a long timeout.
  - For each run, report the exit code, how long it took, lines 1 to 4 of `.city-gate/report.txt`, and its last line.
  - If a command cannot finish, name the failure and do not report a zero. Run no git command.
  - Files: none (this task writes no repository file; `.city-gate/` is ignored by git)
  - _Requirements: 16.1, 16.5, 16.11, 16.12_

- [x] 15. Live hook proof inside Kiro (the agent saves while the owner watches)
  - Stop and ask the owner to run the proof, with the `user_input` tool, because the proof runs with the workspace trusted, in a chat whose mode picker is Default, while the owner watches. The agent makes every save with its own file-writing tool. Kiro fires file hooks only for the agent's own file-tool saves, never for an owner's save in the editor or a write from a shell command. Do not run it as an agent step before the owner agrees. The agent must not mark this task complete on its own: it is complete only after the owner confirms.
  - Step one: the agent saves `packages/sources/sources/akron.json` with no change. Report what the `city-gate-report` hook made the agent show in the chat: report lines 1 to 3, the spec sha256 line, any warning, rows and gate lines.
  - Step two: the agent changes one class map value in `akron.json` to `Lead` (capital L) and saves. Report what the agent showed: the failure report with the validator's path, and the agent stopping to ask the owner before changing the spec again.
  - The agent then restores `akron.json` to its original content and confirms it is restored. Report the credits used.
  - Files: `packages/sources/sources/akron.json` (changed and restored by the agent)
  - Results of the live proof:
    - The proof ran in a separate chat set to Default, so it loaded the new hooks. Its agent made all three saves with its own file tool while the owner watched.
    - Kiro's log shows each save fired three hooks: `block-em-dash` before the write, then `city-gate` and `city-gate-report` after it, 48 s, 2 s and 43 s later.
    - Save 1, no change: `city gate: pass`; `keys: akron`; `spec sha256 akron: 7ff3614563b40d45257eb77f5926444748093863e950fb3c000e92eb36020bb8`; `rows total 89059`, `rows grouped 89059`, `rows lead 1683`, `rows galvanized-requiring-replacement 7486`, `rows unknown 5481`, `rows non-lead 74409`; `gate: pass`.
    - Save 2, `utilitySide.official.classMap.CU` set to `"Lead"`: `city gate: fail gate`; `spec sha256 akron: 7270020bb4bf14b00fa47c7643f61a6720e165c22d7799804a1a369b8a758d73`; `gate: fail bad-spec; utilitySide.official.classMap.CU`. The agent stopped as the hook prompt asked.
    - Save 3, original content restored: `city gate: pass`; `spec sha256 akron: 7ff3614563b40d45257eb77f5926444748093863e950fb3c000e92eb36020bb8`; the same rows lines; `gate: pass`.
    - `akron.json` is byte for byte the committed file.
    - That chat used 1.21 credits.
  - _Requirements: 16.7, 16.8, 16.9, 16.10_

## Notes

- Every test and property task is required. No task is optional.
- `scripts/buildings.ts` (2.1) and the recorder switch (2.2) come before the gate and the proof (3.1, 3.2), which depend on the shared table.
- Checkpoint 5 proves the build compiles. Checkpoint 9 proves all tests pass right before the final automated task.
- Each test task runs its own file with `npx vitest run <file>` from `packages/sources` and is done only when that file passes.
- Test fixtures stay in test folders and hold public buildings only.
- Tasks 11.1 to 11.6 write different files, so they can run in one wave, except 11.2, which follows 11.1. Every hook test uses a temporary folder as `repoRoot` and writes nothing under the real repository.
- Checkpoint 13 proves all tests pass right before the final automated task. Task 14 runs the real hook command. Task 15 is last and is confirmed by the owner, never by the agent.
- The gate and prove commands of task 10 are unchanged.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["2.1", "4.1", "4.2"] },
    { "id": 2, "tasks": ["2.2", "4.3"] },
    { "id": 3, "tasks": ["3.1", "3.2"] },
    { "id": 4, "tasks": ["5"] },
    { "id": 5, "tasks": ["6.1", "6.2", "6.3", "6.4", "7.1", "7.2", "7.3", "7.4"] },
    { "id": 6, "tasks": ["8.1", "8.2", "8.3", "8.4", "8.5", "8.6", "8.7", "8.8", "8.9", "8.10", "8.11", "8.12", "8.13", "8.14", "8.15"] },
    { "id": 7, "tasks": ["9"] },
    { "id": 8, "tasks": ["10"] },
    { "id": 9, "tasks": ["11.1", "11.3", "11.4", "11.5", "11.6"] },
    { "id": 10, "tasks": ["11.2"] },
    { "id": 11, "tasks": ["12.1", "12.2", "12.3", "12.4"] },
    { "id": 12, "tasks": ["13"] },
    { "id": 13, "tasks": ["14"] },
    { "id": 14, "tasks": ["15"] }
  ]
}
```
