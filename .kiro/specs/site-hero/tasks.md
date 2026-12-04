# Implementation Plan: site-hero

> Superseded on 4 December 2026. At the hero review the site owner turned down the night-scene look and asked for a product-style site with light and dark modes. That page was rebuilt outside Kiro in `apps/web/src/site/`, and the scene, camera, ghost, stars, grain, old panels and the old lab pages were deleted. The logic this spec built is still in use: the lookup client (`src/client/`), the answer model, the state copy, the home reducer, the count model, the contrast check, the day text and the lab fixtures with their tests. Read this spec as the record of how that logic was specified and tested.

## Overview

This plan builds the Aavi first screen and the answer view in `apps/web`. Logic lives in plain TypeScript modules with no DOM. Each logic module gets its tests first. The tests are run against the code as it is, the failing line is recorded in the task, and only then is the module written.

Rules that apply to every task:

- **Files line.** Every task lists the files it writes. Only files on the brief's allowed list appear. Two tasks in one wave never write the same file (see "Wave check" in Notes).
- **Failing-first line.** Each test task has a field `Failing-first line:`. It is left as a marked placeholder now. The agent that runs the task replaces the placeholder with the first failing line of `npx vitest --run <test file>` (run in `apps/web`) before writing the module. Module and component tasks point to their test task. Tasks with no logic say "not applicable".
- **Oracle.** A test's oracle is never the function under test. Each test task names its oracle.
- **Test file header.** Each test file opens with a short comment saying what the file does not cover.
- **Fixtures.** Tests that need replies read the saved live files in `apps/web/test/fixtures/live`. Nothing is typed by hand. Property generators in `test/helpers` build input shapes only, and live in a test folder.
- **No run now.** No task, code or git command is run while writing this plan. The final task runs no git command either.
- **Import style.** Imports in `apps/web` use relative paths and the `.ts` extension where the existing code does. Test files are `.test.ts` only, because `vitest.config.ts` includes `**/*.test.ts` and is not on the allowed list.

## Tasks

- [x] 1. Dependencies and build config
  - [x] 1.1 Install the five packages at exact versions
    - Run `npm view <name> version` for `tailwindcss`, `@tailwindcss/postcss`, `motion`, `gsap` and `lenis` and compare with the table in design.md. Install with `npm install --save-exact <name>@<version> -w @aavi/web`. No `^`, no `~`, no pre-release tag.
    - Add `@types/react-dom` as an exact dev dependency at the version matching `react-dom` 19.3.1, because tests render components with `react-dom/server`.
    - Confirm `package-lock.json` holds the same exact versions. If any version differs from design.md, correct the "Pinned versions" table in design.md.
    - This task runs alone in wave 0, so no test run reads `node_modules` while it installs.
    - Files: `apps/web/package.json`, `package-lock.json`, `.kiro/specs/site-hero/design.md`
    - Failing-first line: not applicable (dependency install, no logic)
    - _Requirements: 1.1, 1.2, 1.7_

  - [x] 1.2 Wire Tailwind and the Next config
    - Create `postcss.config.mjs` with the `@tailwindcss/postcss` plugin.
    - In `next.config.ts` keep `poweredByHeader: false` and add `distDir: process.env.NEXT_DIST_DIR || '.next'`.
    - Files: `apps/web/postcss.config.mjs`, `apps/web/next.config.ts`
    - Failing-first line: not applicable (config only, checked by the build in task 19)
    - _Requirements: 1.3, 1.6_

- [x] 2. Local limiter key under next dev
  - [x] 2.1 Write unit tests for the clientKey change
    - Cover: no address with `NODE_ENV` set to `development`, `production` and `test` (only development gives `'dev-local'`, the other two give null); development with an address gives that address's key as before.
    - Use `vi.stubEnv` and a stubbed `ipAddress` source. Oracle: literal expected values written in the test.
    - Add a new file. Do not edit the existing `clientKey.test.ts`.
    - Files: `apps/web/test/clientKey.devLocal.test.ts`
    - Failing-first line: `clientKey.devLocal.test.ts > gives 'dev-local' under development: expected null to be 'dev-local'`
    - _Requirements: 2.1, 2.2, 2.3, 2.5_

  - [x] 2.2 Write property test for the development fallback
    - **Property 12: clientKey development fallback**
    - Generate any `NODE_ENV` string and any address-or-none. Oracle: a three-branch reference function over `(hasAddress, nodeEnv)` written in the test.
    - Tag: `Feature: site-hero, Property 12`. At least 100 runs.
    - Files: `apps/web/test/clientKey.devKey.property.test.ts`
    - Failing-first line: `Property failed after 3 tests, Counterexample: ["development",undefined]`
    - _Requirements: 2.1, 2.2, 2.3_

  - [x] 2.3 Add the `'dev-local'` branch to clientKey
    - Edit only `src/clientKey.ts`. When `ipAddress()` gives no address and `process.env.NODE_ENV === 'development'`, return `'dev-local'`. Every other case is unchanged.
    - Run the two test files from 2.1 and 2.2 until they pass.
    - Files: `apps/web/src/clientKey.ts`
    - Failing-first line: see 2.1 and 2.2
    - _Requirements: 2.1, 2.2, 2.3_

- [x] 3. Tokens, fonts and contrast
  - [x] 3.1 Write unit tests for contrast and the token sheet
    - `contrast.test.ts`: every pair in the design.md contrast table matches its recorded ratio to two decimals, and every pair is 4.5:1 or more, with no exception (this includes ink-2 on `#2A3547` for the disabled and busy button, 7.78). Oracle: the WCAG formula recomputed inside the test from the hex strings, not by calling `contrast.ts`.
    - `tokens.css.test.ts`: read `app/globals.css` as text and assert every token name and hex value from brief item 4 is in the `@theme` block, `--ease-poster` is `cubic-bezier(0.16, 1, 0.3, 1)`, and no hex colour appears outside the token list and the literal values the brief gives. Oracle: the brief's list typed in the test.
    - `layout.fonts.test.ts`: read `app/layout.tsx` as text (no DOM) and assert the `Big_Shoulders` call passes `axes: ['opsz']` and no static `weight` list (`weight: 'variable'` is allowed), keeps `display: 'swap'` and the `--font-display` variable, and that Public Sans and IBM Plex Mono still pass their static weight lists. Oracle: the literal expected call shape typed in the test.
    - Files: `apps/web/test/contrast.test.ts`, `apps/web/test/tokens.css.test.ts`, `apps/web/test/layout.fonts.test.ts`
    - Failing-first line: `contrast.test.ts`: `Cannot find module '../src/ui/contrast'`; `layout.fonts.test.ts`: `ENOENT ... app/layout.tsx`; `tokens.css.test.ts`: `ENOENT ... app/globals.css`
    - _Requirements: 1.4, 4.1, 4.2, 4.3, 4.5, 17.4, 17.5_

  - [x] 3.2 Write property test for contrast ratio
    - **Property 14: Contrast ratio symmetry and known values**
    - Generate hex pairs. Assert symmetry and a ratio of 1 for equal colours. Oracle: WCAG luminance recomputed in the test.
    - Tag: `Feature: site-hero, Property 14`. At least 100 runs.
    - Files: `apps/web/test/contrast.property.test.ts`
    - Failing-first line: `Cannot find module '../src/ui/contrast'`
    - _Requirements: 17.4, 17.5_

  - [x] 3.3 Write the contrast module
    - Export `contrastRatio(fg, bg)` and the luminance helper. Pure, no DOM. Run 3.1 and 3.2 tests until they pass.
    - If a recorded ratio in design.md is wrong, do not edit design.md here. Report it. Task 18 corrects the table.
    - Files: `apps/web/src/ui/contrast.ts`
    - Failing-first line: see 3.1 and 3.2
    - _Requirements: 17.4, 17.5_

  - [x] 3.4 Write globals.css tokens, type scale and base styles
    - `@import "tailwindcss"` and an `@theme` block with all colour, status and font tokens and `--ease-poster`. Register `--font-display`, `--font-body` and `--font-mono` as theme font families.
    - Define the nine type styles (display-hero, display-class, display-number, title, lead-in, body, note, label, record, credits) with the sizes in brief item 4, including the under-640px sizes.
    - Body background night-0, text ink-2, selection aavi at 30 percent, radius 8px for buttons, inputs and cards, the 2px aavi focus-visible outline with 3px offset.
    - Run `tokens.css.test.ts` until it passes.
    - Files: `apps/web/app/globals.css`
    - Failing-first line: see 3.1
    - _Requirements: 1.3, 4.1, 4.2, 4.3, 4.5, 4.6, 4.7, 4.8, 4.9, 11.17_

  - [x] 3.5 Write the root layout
    - Load Big Shoulders as `--font-display` as the variable font: `weight: 'variable'` (no static weight list) and `axes: ['opsz']`, with `font-optical-sizing` left at `auto`. Weights 700, 800 and 900 are set with `font-weight` in CSS. Use `Big_Shoulders` because `Big_Shoulders_Display` is not exported (design.md records this). Load Public Sans at 400, 500, 600 and 700 as `--font-body`, and IBM Plex Mono at 400 and 500 as `--font-mono`. Each uses `display: 'swap'` and a CSS variable.
    - `lang="en"`, the title "Aavi: is there lead in the pipe to your home?", the description from brief item 14, and viewport theme-color `#05070B`. Import `./globals.css`.
    - Files: `apps/web/app/layout.tsx`
    - Run `layout.fonts.test.ts` until it passes.
    - Failing-first line: see 3.1 (`layout.fonts.test.ts`)
    - _Requirements: 1.4, 1.5, 8.17_

  - [x] 3.6 Add interaction classes and keyframes to globals.css
    - Add the named classes that components use, so no component writes a literal colour: `.btn-primary` (hover `#A6F8EC`, lift 1px, 4px ring at 0.18, active `#6BE3D1`, disabled and busy `#2A3547` with ink-2 text, 160ms ease-out), `.field` (focus border aavi and 4px ring at 0.15), `.chip` (hover and focus border aavi, text ink, leading mark turns 90 degrees in 200ms), `.btn-secondary`, `.link-draw` (underline from the left, 220ms, arrow moves 2px), `.choice` (hover border aavi, background aavi at 6 percent), `.card`, `.grain-layer` with the 120 ms `steps(1)` jitter keyframes and a static variant for Reduced_Motion, `.lookup-bar` (2px aavi bar, 30 percent wide, 1400ms ease-in-out), and the unknown-class flicker keyframes (0% 1, 8% 0.25, 12% 0.9, 18% 0.3, 24% 1, 70% 1, 74% 0.45, 78% 1, 100% 1 over 2600ms).
    - Run `tokens.css.test.ts` again. Every hex written here must be one the brief names.
    - Files: `apps/web/app/globals.css`
    - Failing-first line: see 3.1
    - _Requirements: 7.2, 7.3, 7.4, 11.11, 11.12, 11.13, 11.14, 11.15, 11.16, 11.17, 12.12, 14.13, 15.10, 15.20_

- [x] 4. Saved live replies and the privacy scan
  - [x] 4.1 Write tests for the fixture saver
    - Import the script's exported functions. The script must not run its main routine on import.
    - Cover: an origin that does not start with `https://` is refused; default origin is `https://aavi.vercel.app`; no `Origin` header is sent; one 429 waits `Retry-After` seconds once then retries once; a `confirm-address` reply and a `more-than-one-address` reply are each saved and followed by a second post with `confirm` set to `choices[0]`, saved as `<name>-confirmed`; `/api/count` and `/api/cities` are saved; the file shape is exactly `{ savedAt, request: { method, path, address?, confirm? }, status, retryAfter?, body }` with no other header; one printed line per file (name, status, state); the entries are read from `scripts/fixture-entries.json`, fourteen of them, posted in the order of brief item 3; a 7 second wait sits between calls (fake timers).
    - Oracle: a mocked `fetch` and an in-memory file writer, and the entry names typed from brief item 3. The addresses are read from the JSON file by the test itself, never through the script.
    - Files: `apps/web/test/saveFixtures.test.ts`
    - Failing-first line: `Cannot find module '../scripts/save-fixtures.mjs'`
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9_

  - [x] 4.2 Write the fixture saver script
    - Write `scripts/fixture-entries.json` first: the fourteen entries (name, address, building) and the three chips (text, submits, ariaLabel). Every address is a public building, or one that does not exist.
    - Usage `node apps/web/scripts/save-fixtures.mjs [origin]`. The script reads its entries from that JSON file. Export the functions the tests use, and run the main routine only when the file is the entry point. Use the built-in `fetch`, with a timeout on each call. No dependencies.
    - Run `saveFixtures.test.ts` until it passes. Do not run the script against the network in this task.
    - Files: `apps/web/scripts/save-fixtures.mjs`, `apps/web/scripts/fixture-entries.json`
    - Failing-first line: see 4.1
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9_

  - [x] 4.3 Write the privacy scan test
    - Scan `apps/web/src`, `apps/web/app`, `apps/web/scripts` and `apps/web/test/fixtures` with a copy of the address shape in `packages/sources/test/helpers/privacyScan.ts`. Copy the pattern into the test. Do not import that file.
    - The allowlist is written in the test: the fourteen entry addresses with their building names, the three chip forms, plus the ZIP-less example forms used in the UI. The test also asserts that the entry addresses in `scripts/fixture-entries.json` equal the entry addresses in the allowlist, so neither can change alone.
    - Add unit cases inside the file: a planted street address that is not on the allowlist is reported, and an allowlisted one is not.
    - To record the failing line, first run the scan with an empty allowlist. It must fail on an address in `scripts/fixture-entries.json`. Then fill the allowlist and run again.
    - Files: `apps/web/test/privacyScan.test.ts`
    - Failing-first line: `expected [ …(61) ] to deeply equal []` with an empty allowlist; the first of the 61 was line 5 of `scripts/fixture-entries.json`
    - _Requirements: 3.11, 3.12, 3.13, 3.14_

  - [x] 4.4 Run the fixture saver once against the live site
    - Run `node apps/web/scripts/save-fixtures.mjs` in the repo root. The origin is the default `https://aavi.vercel.app`. It makes at least fourteen lookups 7 seconds apart, plus one more for each reply that needs a confirm, and writes the entry files, their `-confirmed` copies, count and cities to `apps/web/test/fixtures/live/`.
    - Keep the printed lines for the checkpoint report. Run `privacyScan.test.ts` after. If the scan fails, stop and report the file. Do not edit a fixture by hand.
    - If the site does not answer, stop and ask the owner. Do not write a fixture by any other means.
    - Make no commit. The owner commits.
    - Files: `apps/web/test/fixtures/live/*.json`
    - Failing-first line: not applicable (data recording, no logic)
    - _Requirements: 3.3, 3.10, 3.11, 3.12_

- [x] 5. Shared types and the lookup client
  - [x] 5.1 Write the shared client types
    - Read `app/api/lookup/route.ts` `toBody`, `app/api/count/route.ts` and `app/api/cities/route.ts` (read only). Write types only: `Class`, the ten `RouteState` shapes, `AnswerBody`, `PartBody`, `SideBody`, `AsOfBody`, `ClientState`, `ParsedReply`, `CountBody`, `CitiesBody` and the `DataSource` interface `{ lookup(address, confirm?), count(), cities() }`.
    - Every other module imports its types from here. design.md says they live in `lookupReply.ts`. Task 18 records this change.
    - Files: `apps/web/src/client/types.ts`
    - Failing-first line: not applicable (types only, no runtime code)
    - _Requirements: 12.4, 13.1, 18.11_

  - [x] 5.2 Write tests for the lookup call
    - Mock `fetch`. Cover: POST to `/api/lookup`, content type `application/json`, body `{ address }` or `{ address, confirm }` with the exact choice text; the URL holds no address; nothing is written to `localStorage`, `sessionStorage` or `console` (spies); the AbortController fires at 35 000 ms (fake timers) and gives `offline`; a thrown fetch error gives `offline`; the status, the `Retry-After` header and the JSON are passed to the parser.
    - Oracle: the mock records the request, and the test compares it with literal expected values.
    - Files: `apps/web/test/lookup.test.ts`
    - Failing-first line: `Error: Cannot find module '/src/client/lookup' imported from apps/web/test/lookup.test.ts`
    - _Requirements: 12.1, 12.2, 12.3, 12.7_

  - [x] 5.3 Write example tests for the reply parser
    - Parse every file in `test/fixtures/live` and assert the result's `state` equals the `state` field named in the file's own body. Oracle: the raw JSON read from disk.
    - Mutate each answer fixture (drop `matchedAddress`, retype `recordCount`, set `sourceUrl` to `http://x`, set `sourceUrl` to an empty string) and assert `unreadable`. A 429 with `Retry-After: 30` gives `refused` with `retryAfterSeconds` 30.
    - Files: `apps/web/test/lookupReply.fixtures.test.ts`
    - Failing-first line: `Error: Cannot find module '../src/client/lookupReply' imported from apps/web/test/lookupReply.fixtures.test.ts`
    - _Requirements: 12.4, 12.5, 12.6, 12.9, 12.10_

  - [x] 5.4 Write property test for reply parser shape handling
    - **Property 10: Reply parser totality and shape rejection**
    - Seeds are the live fixtures. A mutator written in the test renames, removes or retypes fields and rewrites `sourceUrl`. The mutator decides on its own whether the result still matches a known shape. Assert the parser returns `unreadable` exactly when the mutator says the shape is broken.
    - Tag: `Feature: site-hero, Property 10`. At least 100 runs.
    - Files: `apps/web/test/lookupReply.shape.property.test.ts`
    - Failing-first line: `Error: Cannot find module '../src/client/lookupReply' imported from apps/web/test/lookupReply.shape.property.test.ts`
    - _Requirements: 12.4, 12.6, 12.9, 12.10_

  - [x] 5.5 Write property test for retryAfterSeconds
    - **Property 11: retryAfterSeconds normalization**
    - Generate header strings, including null, zero, negative, decimals and text. Oracle: a reference function built on `Number.parseInt` and a whole-number check.
    - Tag: `Feature: site-hero, Property 11`. At least 100 runs.
    - Files: `apps/web/test/lookupReply.retryAfter.property.test.ts`
    - Failing-first line: `Error: Cannot find module '../src/client/lookupReply' imported from apps/web/test/lookupReply.retryAfter.property.test.ts`
    - _Requirements: 12.5_

  - [x] 5.6 Write the reply parser
    - Export `parseLookupReply(status, retryAfterHeader, json)`. Total function, never throws, no DOM. Returns one of the ten route states, `refused` or `unreadable`. Accept only the exact shapes in `types.ts`. A `sourceUrl` that does not start with `https://` gives `unreadable`. No result ever carries a default class.
    - Run 5.3, 5.4 and 5.5 until they pass.
    - Files: `apps/web/src/client/lookupReply.ts`
    - Failing-first line: see 5.3, 5.4, 5.5
    - _Requirements: 12.4, 12.5, 12.6, 12.9, 12.10_

  - [x] 5.7 Write the lookup call
    - Export `lookup(address, confirm?)`. POST JSON, abort at 35 seconds, return the parsed reply or `{ state: 'offline' }`. No logging, no storage, address only in the body. Run 5.2 until it passes.
    - Files: `apps/web/src/client/lookup.ts`
    - Failing-first line: see 5.2
    - _Requirements: 12.1, 12.2, 12.3, 12.7, 12.8_

  - [x] 5.8 Write tests for the network data source
    - Mock `fetch`. Replies for count and cities are the saved live files. Cover: `count()` GETs `/api/count`, `cities()` GETs `/api/cities`, `lookup` delegates to `lookup.ts`, a non-200 or a malformed body rejects so the caller can show the failure note.
    - Files: `apps/web/test/networkSource.test.ts`
    - Failing-first line: `Error: Cannot find module '/src/client/lookup' imported from apps/web/test/networkSource.test.ts`
    - _Requirements: 10.1, 10.10, 10.14_

  - [x] 5.9 Write the network data source
    - Export `networkSource: DataSource`, the default that Home uses. Run 5.8 until it passes.
    - Files: `apps/web/src/client/networkSource.ts`
    - Failing-first line: see 5.8
    - _Requirements: 10.1, 18.11_

- [x] 6. Answer model
  - [x] 6.1 Write the shared answer generator
    - A fast-check arbitrary for `AnswerBody`: four classes, sides as objects with a class or null, `"not-published"` sides, parts with null, empty and ordinary raw values, `recordCount` 1 to 5, every `asOf` form. It builds input shapes only and calls no product code.
    - Files: `apps/web/test/helpers/answerArb.ts`
    - Failing-first line: not applicable (test helper, no assertions)
    - _Requirements: 13.22_

  - [x] 6.2 Write example tests for the answer model
    - Fixture cases: Akron gives utility `non-lead` and home `unknown`; the Detroit store gives `lead` and `lead` from the whole-line fallback; the DC building shows "(blank in the record)". Oracle: the class strings in the raw fixture files.
    - Copy cases: the exact overline, class words, statement, meaning, notice, explainer, side notes, source link text, record-date text for each basis, and button text from brief item 10; the source link opens in a new tab with `rel="noopener noreferrer"`.
    - Files: `apps/web/test/answerModel.fixtures.test.ts`, `apps/web/test/answerModel.copy.test.ts`
    - Failing-first line: `Cannot find module '../src/ui/answerModel'`
    - _Requirements: 13.6, 13.7, 13.8, 13.12, 13.18, 13.19, 13.20, 13.23_

  - [x] 6.3 Write property test for the segment rule
    - **Property 1: Segment class rule and ghost visibility**
    - Oracle: a reference implementation of the segment rule written in the test from the requirement text.
    - Tag: `Feature: site-hero, Property 1`. At least 100 runs.
    - Files: `apps/web/test/answerModel.segmentRule.property.test.ts`
    - Failing-first line: `Cannot find module '../src/ui/answerModel'`
    - _Requirements: 13.2, 13.3, 13.4, 13.22_

  - [x] 6.4 Write property test for the ghost emitter
    - **Property 2: Ghost emitter choice**
    - Oracle: the point `(1014, 740)` when the home class is `lead`, else `(820, 770)`, computed in the test.
    - Tag: `Feature: site-hero, Property 2`. At least 100 runs.
    - Files: `apps/web/test/answerModel.emitter.property.test.ts`
    - Failing-first line: `Cannot find module '../src/ui/answerModel'`
    - _Requirements: 13.5_

  - [x] 6.5 Write property test for blank and quoted raw values
    - **Property 3: Blank and quoted raw values**
    - Oracle: `raw == null || raw === '' ? '(blank in the record)' : '"' + raw + '"'` in the test.
    - Tag: `Feature: site-hero, Property 3`. At least 100 runs.
    - Files: `apps/web/test/answerModel.rawValue.property.test.ts`
    - Failing-first line: `Cannot find module '../src/ui/answerModel'`
    - _Requirements: 13.16_

  - [x] 6.6 Write property test for the non-lead statement
    - **Property 4: Non-lead statement depends only on date presence**
    - Oracle: two reference templates in the test, picked by whether a record date exists.
    - Tag: `Feature: site-hero, Property 4`. At least 100 runs.
    - Files: `apps/web/test/answerModel.nonLead.property.test.ts`
    - Failing-first line: `Cannot find module '../src/ui/answerModel'`
    - _Requirements: 13.9, 13.10_

  - [x] 6.7 Write property test for the records line
    - **Property 5: Records line threshold**
    - Oracle: reference template used only when `recordCount > 1`.
    - Tag: `Feature: site-hero, Property 5`. At least 100 runs.
    - Files: `apps/web/test/answerModel.recordsLine.property.test.ts`
    - Failing-first line: `Cannot find module '../src/ui/answerModel'`
    - _Requirements: 13.11_

  - [x] 6.8 Write property test for side labels
    - **Property 6: Side classification labels**
    - Oracle: a three-way branch in the test: set class, null class, `"not-published"`.
    - Tag: `Feature: site-hero, Property 6`. At least 100 runs.
    - Files: `apps/web/test/answerModel.sideLabels.property.test.ts`
    - Failing-first line: `Cannot find module '../src/ui/answerModel'`
    - _Requirements: 13.13, 13.14, 13.15_

  - [x] 6.9 Write property test for banned words in answer text
    - **Property 7: No banned word in generated text (answer model half)**
    - Walk every string in the view for generated answers. Oracle: a fixed list of the banned strings and an `includes` scan in the test. Words are matched case-insensitively and the em-dash by character. The scan also asserts the view never says "safe" in any form.
    - Tag: `Feature: site-hero, Property 7`. At least 100 runs.
    - Files: `apps/web/test/answerModel.banned.property.test.ts`
    - Failing-first line: `Cannot find module '../src/ui/answerModel'`
    - _Requirements: 13.21, 13.24_

  - [x] 6.10 Write the answer model
    - Export `buildAnswerView(answer)` as in design.md. Pure, no DOM. Format dates as `MMM d, yyyy` from the ISO date text without a time zone shift. Every string comes from brief item 10. Run 6.2 to 6.9 until they pass.
    - Files: `apps/web/src/ui/answerModel.ts`
    - Failing-first line: see 6.2 to 6.9
    - _Requirements: 13.1 to 13.24_

- [x] 7. State copy
  - [x] 7.1 Write example tests for state copy
    - One case per state: the ten route states other than `answer`, plus `refused` (both reason branches), `offline` and `unreadable`. Assert the exact title and body from brief item 11. Also the `not-covered` body with and without a loaded cities count. Oracle: the strings typed from the brief.
    - Files: `apps/web/test/stateCopy.test.ts`
    - Failing-first line: `Cannot find module '../src/ui/stateCopy'`
    - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.5_

  - [x] 7.2 Write property test for totality and no default class
    - **Property 8: State copy totality and no default class**
    - Enumerate every state with generated context. Assert the result has exactly the keys `title` and `body` and that the JSON holds no `class` key. Oracle: the full state list typed in the test.
    - Tag: `Feature: site-hero, Property 8`. At least 100 runs.
    - Files: `apps/web/test/stateCopy.totality.property.test.ts`
    - Failing-first line: `Cannot find module '../src/ui/stateCopy'`
    - _Requirements: 14.1, 14.17_

  - [x] 7.3 Write property test for retry-after wording
    - **Property 9: Retry-after wording**
    - Oracle: reference template keyed only on whether `retryAfterSeconds` is null.
    - Tag: `Feature: site-hero, Property 9`. At least 100 runs.
    - Files: `apps/web/test/stateCopy.retryAfter.property.test.ts`
    - Failing-first line: `Cannot find module '../src/ui/stateCopy'`
    - _Requirements: 14.3_

  - [x] 7.4 Write property test for banned words in state copy
    - **Property 7: No banned word in generated text (state copy half)**
    - Same independent scanner as 6.9, over every state and context.
    - Tag: `Feature: site-hero, Property 7`. At least 100 runs.
    - Files: `apps/web/test/stateCopy.banned.property.test.ts`
    - Failing-first line: `Cannot find module '../src/ui/stateCopy'`
    - _Requirements: 14.18_

  - [x] 7.5 Write the state copy module
    - Export `stateCopy(state, context)`. Pure, total, no class in any result. Run 7.1 to 7.4 until they pass.
    - Files: `apps/web/src/ui/stateCopy.ts`
    - Failing-first line: see 7.1 to 7.4
    - _Requirements: 14.1 to 14.5, 14.17, 14.18_

- [x] 8. Ghost and flakes
  - [x] 8.1 Write unit tests for the ghost math
    - With a seeded random: `ghostBodyPath(34)` flare of 1.08R at 1.7R and four scallops with the dip `0.22R + 0.08R * sin(t * 3.2 + i * 1.3)`; rise position at 0, 900 and 1800 ms with easeOutCubic from emitter plus (0, 0.6R) at scale 0.25 to emitter plus (-10, -210) at scale 1; idle offsets `7 * sin(2πt / 3.6 s)`, `5 * sin(2πt / 5.2 s)` and `0.05 * sin(2πt / 5.2 s)`; wisp alpha rises to 0.4 over 20 percent of life then falls to 0; wisp and flake value ranges from brief item 13; blink interval 3800 to 6200 ms, ry 0.02R at the blink low point.
    - Oracle: values computed by hand from the brief's formulas, written as numbers in the test.
    - Files: `apps/web/test/ghostMath.test.ts`
    - Failing-first line: `Cannot find module '../src/ui/ghostMath'`
    - _Requirements: 16.5, 16.7, 16.8, 16.9, 16.11, 16.12, 16.13, 16.16, 16.18_

  - [x] 8.2 Write property test for particle caps
    - **Property 13: Wisp and flake population caps**
    - Simulate frame sequences at any emission rate and starting population, desktop and Phone. Assert wisps never exceed 400 (180 on Phone), flakes never exceed 120, and a particle at or past its life is absent from the next frame. Oracle: a plain-arithmetic population simulator in the test that does not call the module's step function.
    - Tag: `Feature: site-hero, Property 13`. At least 100 runs.
    - Files: `apps/web/test/ghostMath.caps.property.test.ts`
    - Failing-first line: `Cannot find module '../src/ui/ghostMath'`
    - _Requirements: 16.12, 16.14, 16.16, 16.17, 16.18_

  - [x] 8.3 Write the ghost math module
    - Pure functions with an injected random: `ghostBodyPath`, `ghostRisePosition`, `idleOffset`, `stepWisp`, `stepFlake`, `emitWisps`, `emitFlakes`, `nextBlinkDelay`. No canvas calls. Run 8.1 and 8.2 until they pass.
    - Files: `apps/web/src/ui/ghostMath.ts`
    - Failing-first line: see 8.1 and 8.2
    - _Requirements: 16.5 to 16.17_

  - [x] 8.4 Write tests for the ghost canvas module
    - Use a stub canvas context and a stub `getScreenCTM` where `CTM.a` is 2. Cover: world to screen conversion uses `CTM.a` as the scale; device pixel ratio is capped at 2; the loop does not run when nothing is drawn or when the tab is hidden; 40 steam particles burst at start; the emitter passed in is the one `buildAnswerView` gives for a lead home fixture (meter point) and a lead utility only fixture (curb stop); galvanized segments emit flakes from `getPointAtLength`; the fade-out over 400 ms stops the loop. Oracle: stub call logs and literal numbers.
    - Files: `apps/web/test/ghost.test.ts`
    - Failing-first line: `Error: Cannot find module '../src/ui/ghost'`
    - _Requirements: 16.1, 16.3, 16.4, 16.10, 16.15, 16.18, 15.14_

  - [x] 8.5 Write the ghost canvas module
    - Canvas, ResizeObserver, `getScreenCTM`, animation loop, visibility handling. All numbers come from `ghostMath.ts`. Export `startGhost(options)` returning `{ stop, fadeOut }`. Under Reduced_Motion it draws the ghost once at its risen place with no particles, bob or blink, and rust shows with no flakes. Run 8.4 until it passes.
    - Files: `apps/web/src/ui/ghost.ts`
    - Failing-first line: see 8.4
    - _Requirements: 16.1 to 16.17, 15.13_

- [x] 9. Camera
  - [x] 9.1 Write unit tests for the camera plan
    - Assert the four Framings are exactly `0 0 1520 1050`, `520 470 860 470`, `200 450 1160 470` and `560 440 680 480` with the preserveAspectRatio strings of brief item 6. Assert the answer timeline windows: column leave 0 to 450, camera 0 to 1600, utility draw 900 to 1500, home draw 1500 to 2100, panel 1400 to 2100, focus at 2100, jump-to-end window 0 to 2100, return 1000 ms with text column back 600 to 1100. Assert the class effects after 2100 for the four classes. Oracle: times typed from brief item 12.
    - Files: `apps/web/test/cameraPlan.test.ts`
    - Failing-first line: `Cannot find module '../src/ui/cameraPlan'`
    - _Requirements: 6.9, 6.10, 15.1, 15.3, 15.4, 15.5, 15.6, 15.7, 15.8, 15.9, 15.10, 15.11, 15.12, 15.15_

  - [x] 9.2 Write property test for the camera plan
    - **Property 15: Camera plan ordering and reduced-motion collapse**
    - Generate class pairs and the Reduced_Motion flag. Assert start times never decrease, windows match the reference, and reduced motion gives one 200 ms crossfade and no repeating step. Oracle: a reference timeline built in the test from brief item 12.
    - Tag: `Feature: site-hero, Property 15`. At least 100 runs.
    - Files: `apps/web/test/cameraPlan.property.test.ts`
    - Failing-first line: `Cannot find module '../src/ui/cameraPlan'`
    - _Requirements: 15.1, 15.3, 15.4, 15.5, 15.8, 15.9, 15.10, 15.11, 15.13_

  - [x] 9.3 Write the camera plan module
    - Export the Framings and `buildCameraPlan(options)` as data, with no DOM and no GSAP. Run 9.1 and 9.2 until they pass.
    - Files: `apps/web/src/ui/cameraPlan.ts`
    - Failing-first line: see 9.1 and 9.2
    - _Requirements: 6.9, 6.10, 15.1 to 15.13_

  - [x] 9.4 Write the GSAP camera driver
    - Read the plan and drive the real elements: idle intro (sky and skyline fade, `#win-up` flicker at 1100 ms, pulse start at 1300 ms), the lookup-running pulse loop of 1400 ms, the answer timeline, the jump to end on key or click, the class effects, and the return. Reduced_Motion does the single crossfade. Returns a handle with `play`, `jumpToEnd` and `reverse`. It receives the ghost loader from Home and does not import `ghost.ts`.
    - Files: `apps/web/src/ui/camera.ts`
    - Failing-first line: not applicable (DOM driver, logic is covered by tasks 9.1 and 9.2)
    - _Requirements: 11.1, 11.7, 11.8, 11.10, 12.13, 15.1 to 15.15_

- [x] 10. Stars
  - [x] 10.1 Write tests for star placement
    - Assert 24 stars, in x -200 to 1800 and y -500 to 380, radius 0.8 to 1.6, opacity 0.15 to 0.45, the same list on every call, and six marked as twinklers with periods 3 to 6 seconds. Oracle: an independent `mulberry32` written in the test, seeded with 7, and the range bounds.
    - Files: `apps/web/test/stars.test.ts`
    - Failing-first line: `Cannot find module '../src/ui/stars'`
    - _Requirements: 6.3, 6.4_

  - [x] 10.2 Write the star module
    - Export `makeStars()`. Pure and seeded. Run 10.1 until it passes. (This module is not in the brief. Task 18 records it.)
    - Files: `apps/web/src/ui/stars.ts`
    - Failing-first line: see 10.1
    - _Requirements: 6.3, 6.4_

- [x] 11. Count model
  - [x] 11.1 Write tests for the live count model
    - Use the saved count and cities files. Cover: city name from the cities entry whose key equals `count.source`, else `count.name`; percent is `round(unknown / total * 100)`; the sentence with en-US grouping; the "READ LIVE FROM ... AT h:mm a" line with and without the date when `askedAt` is not today; the three record-date lines; the loading label; the failure note.
    - Oracle: expected values computed in the test with `Intl.NumberFormat` and plain arithmetic from the raw fixture JSON.
    - Files: `apps/web/test/countModel.test.ts`
    - Failing-first line: `Error: Cannot find module '../src/ui/countModel' imported from apps/web/test/countModel.test.ts`
    - _Requirements: 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9, 10.10_

  - [x] 11.2 Write the count model
    - Export pure functions that turn `CountBody` and `CitiesBody` into the strings Live_Count shows. Take the clock and the time zone as arguments so tests stay deterministic. Run 11.1 until it passes. (Not in the brief as a module. Task 18 records it.)
    - Files: `apps/web/src/ui/countModel.ts`
    - Failing-first line: see 11.1
    - _Requirements: 10.2 to 10.10, 10.16_

- [x] 12. Home state
  - [x] 12.1 Write tests for the Home state reducer
    - Cover: submit with an empty or blank input sends nothing and sets the "Type a street address first." note; a submit while running is ignored; the button text is "Looking up" while running; the status line appears at 2 seconds; a route state sets the screen to answer or non-answer; choosing a choice posts again with the exact text; "Look up another address" returns to idle. Include one fast-check sequence test: for any action sequence, at most one request is in flight. This is not a numbered design property.
    - Oracle: expected states written out in the test.
    - Files: `apps/web/test/homeState.test.ts`
    - Failing-first line: `Error: Cannot find module '../src/ui/homeState' imported from apps/web/test/homeState.test.ts`
    - _Requirements: 12.11, 12.14, 12.15, 14.14_

  - [x] 12.2 Write the Home state reducer
    - Export a pure reducer and action types. No DOM, no timers (the component feeds time in as actions). Run 12.1 until it passes. (Not in the brief as a module. Task 18 records it.)
    - Files: `apps/web/src/ui/homeState.ts`
    - Failing-first line: see 12.1
    - _Requirements: 12.11, 12.14, 12.15, 14.14_

- [x] 13. Lab logic
  - [x] 13.1 Write tests for the fixture loader, the lab source and the frame script
    - `loadFixtures`: copy a few saved files into a temp directory and assert they load, newest `savedAt` is reported, and a bad file is skipped without throwing.
    - `labSource`: a request matches the file with the same address and `confirm`; no match returns a lab-only reply that shows "No saved reply for this request." and carries no class; `count` and `cities` come from the saved files; the chosen delay is honoured (fake timers).
    - Frame script: typing schedule is 40 ms per character from 600 ms; for a name ending `-confirmed` the click on the first choice comes 1200 ms after the first reply, whether that reply is `confirm-address` or `more-than-one-address`; the query string `f`, `d`, `m` parses with defaults and rejects values outside `full|reduced` and file names with path characters.
    - Oracle: raw fixture JSON on disk and literal numbers.
    - Files: `apps/web/test/loadFixtures.test.ts`, `apps/web/test/labSource.test.ts`, `apps/web/test/labFrameScript.test.ts`
    - Failing-first line: `loadFixtures.test.ts`: `Error: Cannot find module '../src/ui/loadFixtures'`; `labSource.test.ts`: `Error: Cannot find module '../src/ui/labSource'`; `labFrameScript.test.ts`: `Error: Cannot find module '../src/ui/labFrameScript'`
    - _Requirements: 18.3, 18.12, 18.13, 18.14, 18.15, 18.16_

  - [x] 13.2 Write the lab logic modules
    - `loadFixtures(dir)` reads `*.json` from the given directory. `createLabSource(fixtures)` returns a `DataSource`. `labFrameScript.ts` holds the typing schedule and the query parser. The file name in the query is matched against the loaded names only. Run 13.1 until it passes.
    - Files: `apps/web/src/ui/loadFixtures.ts`, `apps/web/src/ui/labSource.ts`, `apps/web/src/ui/labFrameScript.ts`
    - Failing-first line: see 13.1
    - _Requirements: 18.3, 18.12 to 18.16_

- [x] 14. Lab pages
  - [x] 14.1 Write the production guard tests
    - For both `app/lab/page.tsx` and `app/lab/frame/page.tsx`: with `NODE_ENV` stubbed to `production` and `notFound` from `next/navigation` mocked to throw, calling the page's default export throws before any fixture is read (spy on `fs`). With `NODE_ENV` set to `development` it does not call `notFound`.
    - The pages must run the guard first and load heavy components with a dynamic `import()` after it, so the test can import the page under the node environment.
    - Oracle: the mock's call count.
    - Files: `apps/web/test/lab.notFound.test.ts`
    - Failing-first line: `Error: Cannot find module '/app/lab/frame/page' imported from apps/web/test/lab.notFound.test.ts`
    - _Requirements: 18.1, 18.2_

  - [x] 14.2 Write the Lab page, rail and type sheet
    - `app/lab/page.tsx`: guard first, then read `test/fixtures/live/*.json` from `process.cwd()` at request time. The shell has the 280px rail (night-1, rule right border), title "Lab" in Big Shoulders 800 at 28px, "SAVED LIVE REPLIES" with the newest `savedAt`, and the groups "Answers" (name in record type 13px with a class-colour dot), "Other states", "Fixed bodies" (`source-unavailable`, `source-changed`, `could-not-confirm-unique-match`, and `refused` with `too-many-requests` and no `Retry-After`) and "No saved reply yet" (one grey tile, `could-not-confirm-utility`).
    - Controls bar: Replay, Delay (0.4 s, 3 s, 12 s), Motion (Full, Reduced), Frame (Desktop, 375 x 812). The stage iframe loads `/lab/frame?f=<file>&d=<ms>&m=<full|reduced>`, 1440 by 900 scaled by CSS transform for Desktop and 375 by 812 at 1:1. Replay reloads the iframe.
    - Under the stage, the "Type and colour" sheet: every token as a swatch with name, hex and the contrast ratio on night-0 from `contrast.ts`, the hero headline, the four class words, and body, note, label and record specimens.
    - Run `lab.notFound.test.ts` until the `/lab` cases pass.
    - Files: `apps/web/app/lab/page.tsx`, `apps/web/app/lab/LabShell.tsx`, `apps/web/app/lab/TypeSheet.tsx`
    - Failing-first line: see 14.1
    - _Requirements: 18.1, 18.3 to 18.10, 18.18_

  - [x] 14.3 Write the Lab frame page and driver
    - `app/lab/frame/page.tsx`: guard first, then load fixtures, build the lab source, and render the real `Home` with it as a prop. A client driver types the fixture's address at 40 ms per character from 600 ms and submits. For a `-confirmed` file it takes the `confirm-address` or `more-than-one-address` reply first and clicks the first choice after 1200 ms. Motion `reduced` sets the reduced-motion context that Home reads alongside `prefers-reduced-motion`.
    - Run `lab.notFound.test.ts` until all cases pass.
    - Files: `apps/web/app/lab/frame/page.tsx`, `apps/web/app/lab/frame/FrameDriver.tsx`
    - Failing-first line: see 14.1
    - _Requirements: 18.1, 18.11, 18.12, 18.13, 18.15, 18.16, 18.17_

- [x] 15. Scene and small shared components
  - [x] 15.1 Write the Motif and the app icon
    - `Motif.tsx`: SVG with viewBox `0 0 24 14`, path `M1 1 L12 7 L1 13 Z M23 1 L12 7 L23 13 Z`, `fill="currentColor"`, `aria-hidden`, size set by props. `app/icon.svg`: 32 by 32, night-0 rounded rectangle with radius 7, the mark in aavi at 20 by 12, centred.
    - Files: `apps/web/src/ui/Motif.tsx`, `apps/web/app/icon.svg`
    - Failing-first line: not applicable (static markup, covered by the render test in 15.3)
    - _Requirements: 5.1, 5.3_

  - [x] 15.2 Write the reduced-motion context
    - A React context and a `useReducedMotion()` hook that returns true when the visitor's system asks for reduced motion or the context forces it. Home and the Lab read it.
    - Files: `apps/web/src/ui/ReducedMotion.tsx`
    - Failing-first line: not applicable (thin hook, behaviour covered by the Home render test in 17.1)
    - _Requirements: 11.10, 18.17_

  - [x] 15.3 Write the render test for the Scene
    - Render with `renderToStaticMarkup`. Assert: `aria-hidden`; every layer id from Requirement 6.1 in back to front order; 24 star elements; `#seg-utility` and `#seg-home` with `pathLength="1000"`, stroke `#1A2433`, width 10; `#pulse` with `pathLength` 1000, width 6, dasharray `28 1000`, opacity 0.7; overlays and glows at widths 8 and 16 with no stroke; the five label strings; skyline heights in order and the water tower geometry; `#win-up` at opacity 0; Motif at the curb stop. Oracle: the brief's numbers typed in the test.
    - Files: `apps/web/test/Scene.render.test.ts`
    - Failing-first line: `Cannot find module '../src/ui/Grain'`
    - _Requirements: 6.1, 6.2, 6.5, 6.6, 6.7, 6.8, 17.1_

  - [x] 15.4 Write the Scene
    - Inline SVG with the layers, geometry, fills, gradients, filters and labels from brief item 6. Stars come from `makeStars()`. Six stars twinkle with SVG `<animate>` elements, left out under Reduced_Motion. The viewBox and the preserveAspectRatio are props. Container sizes: 100svh behind the hero on Desktop, 360px from 640px up and 300px under 640px in the small idle block, 62svh Desktop and 48svh small in the answer state. Run 15.3 until it passes.
    - Files: `apps/web/src/ui/Scene.tsx`
    - Failing-first line: see 15.3
    - _Requirements: 6.1 to 6.13, 11.10_

  - [x] 15.5 Write the Grain layer
    - Fixed full-viewport layer, `pointer-events: none`, SVG `feTurbulence` data-URI (baseFrequency 0.9, numOctaves 2) at opacity 0.07 with `mix-blend-mode: overlay`. Uses `.grain-layer` from globals.css and the static variant when `useReducedMotion()` is true.
    - Files: `apps/web/src/ui/Grain.tsx`
    - Failing-first line: not applicable (presentational)
    - _Requirements: 7.1 to 7.4_

- [x] 16. Answer panel, state card, count strip
  - [x] 16.1 Write render tests for the state card and the answer panel
    - `StateCard`: renders title and body for a fixture state; a live region holds the title; `confirm-address` shows one full-width choice and "No, let me fix it"; `more-than-one-address` shows choices, "None of these" and the cut-short line only when `choicesCut`; `not-covered` lists water systems with "EPA ID {id}"; `could-not-confirm-utility` shows each utility as a link with " ↗".
    - `AnswerPanel`: built from the Akron, Detroit and DC fixtures through `buildAnswerView`: class word, both side cards, the Motif between them, the source link, the record date, the button. Text from a reply that holds `<img onerror=x>` is escaped in the markup and never appears as an element.
    - Oracle: strings from brief items 10 and 11 and the raw fixture JSON.
    - Files: `apps/web/test/panels.render.test.ts`
    - Failing-first line: `Error: Cannot find module '../src/ui/AnswerPanel' imported from apps/web/test/panels.render.test.ts`
    - _Requirements: 12.8, 13.13, 14.9 to 14.16, 15.18, 17.2, 17.3, 17.6_

  - [x] 16.2 Write the State card
    - Render the title and body from `stateCopy`, with the live region, the entry (opacity 0 to 1, y 12 to 0, 400 ms ease-poster) and the 200 ms leave through the `motion` package. Choices use `.choice`. Card style: max-width 560, background `rgba(10,15,24,0.86)`, 10px blur, rule border, radius 8, padding `20px 24px`. Run the StateCard cases in 16.1 until they pass.
    - Files: `apps/web/src/ui/StateCard.tsx`
    - Failing-first line: see 16.1
    - _Requirements: 14.7 to 14.16_

  - [x] 16.3 Write the Answer panel
    - Render the `AnswerView`: the left five columns and the right seven columns on Desktop, one column with 20px padding and the Motif turned 90 degrees on small screens, the 80px fade gradient, cards on night-1, the secondary button, the class word as a focusable heading (`tabIndex={-1}`) and the notice with the Motif bullet. The class word is 72px on small screens. Every reply text is React text. Run the AnswerPanel cases in 16.1 until they pass.
    - Files: `apps/web/src/ui/AnswerPanel.tsx`
    - Failing-first line: see 16.1
    - _Requirements: 15.17 to 15.21, 13.13 to 13.20, 17.3_

  - [x] 16.4 Write the Live count and the Credits
    - `LiveCount.tsx` reads `count()` and `cities()` from the data source and shows what `countModel.ts` returns, with the 1200 ms ease-out count-up (none under Reduced_Motion), the loading label and the failure note. `Credits.tsx` shows "RECORDS FROM" and every city name with the 8 by 5 Motif between names, right-aligned at max-width 520 on Desktop, left-aligned on small screens, and hidden when cities fail. No hardcoded data in either.
    - Files: `apps/web/src/ui/LiveCount.tsx`, `apps/web/src/ui/Credits.tsx`
    - Failing-first line: not applicable (presentational, logic is covered by task 11.1)
    - Added render test `countStrip.render.test.ts`, failing-first: `Error: Cannot find module '../src/ui/Credits' imported from apps/web/test/countStrip.render.test.ts`
    - _Requirements: 10.1 to 10.16_

- [x] 17. Home
  - [x] 17.1 Write the render test for the first screen
    - Render `Home` with `renderToStaticMarkup` and a stub data source. Assert: the three headline lines; the lead-in; the form label "Your street address", placeholder, `autocomplete="street-address"`, `enterkeyhint="search"`, `maxLength` 200; the button "Look it up"; the three chips, whose shown text, submitted address and aria-label equal the "chips" list read from `scripts/fixture-entries.json` by the test; the privacy note; the metadata row items; the header holds no `<nav>` and no links; no string from the banned-word list appears in the markup.
    - Oracle: the copy typed in the test from brief item 7.
    - Files: `apps/web/test/Home.render.test.ts`
    - Failing-first line: `Cannot find module '../app/page'`
    - _Requirements: 8.1 to 8.16, 9.7, 17.2, 17.6_

  - [x] 17.2 Write Home: first screen and lookup
    - `Home.tsx` takes an optional `source` prop that defaults to `networkSource`. It owns the reducer state from `homeState.ts` and renders the header, text column, form, chips, privacy note, Scene, Grain, billing strip, Live_Count, Credits and the State card. Desktop and small layouts follow Requirements 8 and 9. Chips fill the input and submit. The lookup bar, the "Looking up" button, the 2 second status line, the empty-submit note, and the non-answer dimming (pipe opacity 0.06, pulse paused) are wired here. Load motion: the staged reveal of Requirement 11, Lenis at lerp 0.1 and off under Reduced_Motion. Run 17.1 until it passes.
    - Files: `apps/web/src/ui/Home.tsx`
    - Failing-first line: see 17.1
    - _Requirements: 8.1 to 8.17, 9.1 to 9.7, 11.1 to 11.17, 12.11 to 12.15, 14.6, 14.14_

  - [x] 17.3 Write Home: answer moment and return
    - Wire the answer: build the view with `buildAnswerView`, scroll Lenis to the top, run the camera timeline from `camera.ts`, load `ghost.ts` with a dynamic `import()` only when the ghost shows, mount the Answer panel and move focus to the class word at 2100 ms. "Look up another address" runs the reverse (panel leave 300 ms, ghost fade 400 ms, camera return 1000 ms, text column back from 600 to 1100), then keeps the input text, focuses the input and selects the text.
    - Files: `apps/web/src/ui/Home.tsx`
    - Failing-first line: not applicable (wiring, logic is covered by tasks 6, 8, 9 and 12)
    - _Requirements: 15.1 to 15.16, 16.2_

  - [x] 17.4 Render Home from the root page
    - `app/page.tsx` renders `Home` with no `source` prop, so the default network source is used.
    - Files: `apps/web/app/page.tsx`
    - Failing-first line: not applicable (one import and one element)
    - _Requirements: 8.1_

- [x] 18. Update design.md after the build
  - Add to "Choices not in the brief": the extra modules `stars.ts`, `countModel.ts`, `homeState.ts`, `labFrameScript.ts`, `networkSource.ts` and `types.ts`; the shared types now live in `src/client/types.ts` and not in `lookupReply.ts`; `test/helpers/answerArb.ts`; the Lab pages are split into `LabShell.tsx`, `TypeSheet.tsx` and `FrameDriver.tsx`; the camera driver receives the ghost loader from Home.
  - Correct any ratio in the contrast table that task 3.3 reported as different from the code.
  - Files: `.kiro/specs/site-hero/design.md`
  - Failing-first line: not applicable (document)
  - _Requirements: 19.14, 17.5_

- [x] 19. Checkpoint
  - Result, 3 Dec 2026: `apps/web` 95 files, 1,131 tests passed. Root `npm run test --workspaces`: @aavi/power 19 files, 303 passed; @aavi/sources 264 files, 2,740 passed, 1 skipped; @aavi/web 95 files, 1,131 passed; no workspace without a test script. Build with `NEXT_DIST_DIR=.next-verify`: exit 0, `/`, `/lab` and `/lab/frame` static, the four API routes dynamic. Next 16.4 prints no First Load JS column, so no size is reported. `tsc --noEmit` exit 0. The failing-first lines are on each task above.
  - Run each command and report the output. Fix nothing silently. If a command fails, report the failure and stop.
  - In `apps/web`, run `npm test`. Report the test count (files and tests passed).
  - In the repo root, run `npm run test --workspaces`. Report that there are no new failures against the state before this spec, and list any workspace that has no test script.
  - In `apps/web`, run `npm run build` with `NEXT_DIST_DIR=.next-verify`. It must pass, the route list must show `/` and `/lab`, and the report gives First Load JS for `/`.
  - List the `Failing-first line:` value of every task that has one, by task number.
  - End by listing every task with its wave and Files line, and then stop. Run no git command.
  - Files: none written (reports in the final message)
  - Failing-first line: not applicable
  - _Requirements: 19.9, 19.10, 19.11, 19.12, 19.13_

## Notes

- Test sub-tasks are not marked optional. The steering rule says property tests are required, and the brief says each module's tests come first.
- The design has fifteen properties and each has its own task: P1 (6.3), P2 (6.4), P3 (6.5), P4 (6.6), P5 (6.7), P6 (6.8), P7 (6.9 and 7.4), P8 (7.2), P9 (7.3), P10 (5.4), P11 (5.5), P12 (2.2), P13 (8.2), P14 (3.2), P15 (9.2).
- While a wave runs, test files whose module is not yet written fail. That is the point of failing first. The full suite is green again only after the module waves, and the checkpoint is the first place that is required.
- `vitest.config.ts` includes only `**/*.test.ts`, so every test is a `.ts` file and renders components with `react-dom/server`.
- `vitest.config.ts`, `app/api/**`, `db/**`, the other files in `src`, `packages/**`, `docs/**` and the steering files are not touched by any task.
- `brief.md` is deleted. Its fifteen items are kept word for word in design.md under "Brief values (binding)", and "brief item N" in this file means item N of that section. The addresses the saver sends and the three chips live in `apps/web/scripts/fixture-entries.json`, never in a spec file.

### Wave check (no two tasks in a wave write the same file)

| Wave | Tasks | Shared files |
|---|---|---|
| 0 | 1.1 | none. It is alone because it changes `node_modules`, `apps/web/package.json`, `package-lock.json` and design.md |
| 1 | 2.1, 2.2, 3.1, 3.2, 4.1, 5.2, 6.1, 7.1, 7.2, 7.3, 7.4, 8.1, 8.2, 9.1, 9.2, 10.1, 12.1, 14.1, 15.1, 15.2, 15.3 | none. Each writes its own new file |
| 2 | 1.2, 2.3, 3.3, 4.2, 5.1, 6.3 to 6.9, 8.3, 9.3, 10.2 | none |
| 3 | 3.4, 3.5, 4.3, 7.5, 12.2 | `globals.css` only in 3.4, `layout.tsx` only in 3.5 |
| 4 | 3.6, 4.4 | `globals.css` only in 3.6 (3.4 was wave 3) |
| 5 | 5.3, 5.4, 5.5, 5.8, 6.2, 11.1, 13.1, 15.4, 15.5, 16.1 | none |
| 6 | 5.6, 6.10, 9.4, 11.2, 16.2 | none |
| 7 | 5.7, 8.4, 13.2, 16.3, 16.4 | none |
| 8 | 5.9, 8.5, 14.2, 17.1 | none |
| 9 | 17.2 | `Home.tsx` (first write) |
| 10 | 17.3 | `Home.tsx` (second write, one wave after the first) |
| 11 | 14.3, 17.4, 18 | none. `design.md` is written in wave 0 (1.1) and wave 11 (18) only. `package.json` and `package-lock.json` only in wave 0. `app/page.tsx` only in 17.4 |
| 12 | 19 | none written |

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["2.1", "2.2", "3.1", "3.2", "4.1", "5.2", "6.1", "7.1", "7.2", "7.3", "7.4", "8.1", "8.2", "9.1", "9.2", "10.1", "12.1", "14.1", "15.1", "15.2", "15.3"] },
    { "id": 2, "tasks": ["1.2", "2.3", "3.3", "4.2", "5.1", "6.3", "6.4", "6.5", "6.6", "6.7", "6.8", "6.9", "8.3", "9.3", "10.2"] },
    { "id": 3, "tasks": ["3.4", "3.5", "4.3", "7.5", "12.2"] },
    { "id": 4, "tasks": ["3.6", "4.4"] },
    { "id": 5, "tasks": ["5.3", "5.4", "5.5", "5.8", "6.2", "11.1", "13.1", "15.4", "15.5", "16.1"] },
    { "id": 6, "tasks": ["5.6", "6.10", "9.4", "11.2", "16.2"] },
    { "id": 7, "tasks": ["5.7", "8.4", "13.2", "16.3", "16.4"] },
    { "id": 8, "tasks": ["5.9", "8.5", "14.2", "17.1"] },
    { "id": 9, "tasks": ["17.2"] },
    { "id": 10, "tasks": ["17.3"] },
    { "id": 11, "tasks": ["14.3", "17.4", "18"] },
    { "id": 12, "tasks": ["19"] }
  ]
}
```
