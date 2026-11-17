# Implementation Plan: core-slice

## Overview

This plan builds the `@aavi/sources` package in the order the design needs it: workspace files, types and the Detroit spec, the classifier, quoting and the where builder, the network guard, the Geocoder and Feed access, lookup, census, sample, the three scripts, the fixture recorder, and the fixture-based tests. The language is TypeScript in strict mode, ES modules, Node 22 or newer, with vitest and fast-check.

Rules that apply to every task:

- Every test file opens with a comment of 1 to 3 lines that says what the file does not cover (Requirement 14.7).
- Every property test is its own sub-task and is required. It carries the tag comment `// Feature: core-slice, Property <n>: <title>` and uses the shared run counts from `test/helpers/propertyConfig.ts` (100 runs, or 1,000 for Properties 5, 6 and 7).
- No test makes a live call. `test/setup.ts` makes `globalThis.fetch` throw, and tests pass `deps.fetch` (Requirement 16.1).
- Fixtures are recorded from live responses by the recorder in task 11. No fixture is typed by hand. The only addresses that may appear in any file are `2 Woodward Ave, Detroit, MI 48226` and `260 Broadway, New York, NY 10007` and the Geocoder's matched forms of them inside recorded fixtures. Any other house number plus street that a test needs is built by fast-check at run time.
- Comments in code explain why, not what. No em-dashes, no emoji, no section banners.
- No task runs git.
- Pure-logic tests sit next to the code they test. Tests that need recorded fixtures or the finished scripts are in task 12, after the recorder has run.

## Tasks

- [x] 1. Workspace and package files
  - [x] 1.1 Create the root `package.json`, the `LICENSE` and the `.gitignore` additions
    - Root `package.json`: private, `workspaces: ["packages/*"]`, and scripts `test` (`npm test -w @aavi/sources`, which runs `vitest --run`), `build`, `census`, `lookup` and `sample`. Each of the last three forwards to the package with `npm run <name> -w @aavi/sources` and the `lookup` and `sample` scripts end in ` --` so extra arguments pass through.
    - `LICENSE` at the repository root: standard MIT text with a non-empty copyright holder and year.
    - Read the existing `.gitignore` first. Add only the missing lines: `node_modules`, `dist`, `.env`, `*.tgz`.
    - _Requirements: 1.1, 1.2, 1.11, 1.12_

  - [x] 1.2 Create the package files in `packages/sources`
    - `package.json`: name `@aavi/sources`, version `0.1.0`, `"type": "module"`, `engines.node` `>=22`, `main` `dist/src/index.js`, `types` `dist/src/index.d.ts`, an `exports` entry for `.`, `files` `["dist","sources"]`, scripts `build` (`tsc`), `test` (`vitest --run`), `census`, `lookup`, `sample` (each runs the compiled file in `dist/scripts`). No `dependencies` key entries. `devDependencies`: `typescript`, `vitest`, `fast-check`, `@types/node`.
    - `tsconfig.json`: `strict` true, `module` and `moduleResolution` `NodeNext`, `outDir` `dist`, `declaration` true, `rootDir` `.`, include `src` and `scripts`, and exclude `test`.
    - `vitest.config.ts`: include `test/**/*.test.ts`, `setupFiles` `test/setup.ts`, single-run friendly settings.
    - `test/setup.ts`: replace `globalThis.fetch` with a function that throws `live network call in test`.
    - `test/helpers/propertyConfig.ts`: export the two run counts (100 and 1,000) and a one-line note on rerunning with a seed and path.
    - Run `npm install --save-exact` at the root so the lockfile holds exact latest stable versions, no pre-release.
    - _Requirements: 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10, 13.11, 15.6, 16.1_

- [x] 2. Types, version and the Detroit spec
  - [x] 2.1 Write `src/types.ts`
    - Define `Class`, `SourceSpec`, `NonAnswerState`, `NonAnswer`, `Answer`, `LookupResult`, `Deps`, `GeocoderMatch` and the `Census` shape as given in the design.
    - A `NonAnswer` has the single property `state`.
    - _Requirements: 3.10, 9.1, 10.1, 10.2, 12.2_

  - [x] 2.2 Write `src/version.ts`
    - Export `packageRoot()`, which walks up from `import.meta.url` until it finds a `package.json` named `@aavi/sources`. It must work from `src/` under vitest and from `dist/src/` after the build.
    - Export `packageVersion()`, which reads `version` from that `package.json`. A missing, empty or non-string value throws an error that says the package version could not be read.
    - _Requirements: 17.2, 17.4_

  - [x] 2.3 Create `sources/detroit.json`
    - Data only, with exactly the 13 fields and the values from Requirement 2.3, and the four `classMap` pairs.
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5_

  - [x] 2.4 Write `src/spec.ts`
    - `parseSpec(text)` and `assertValidSpec(spec)` enforce Requirements 2.2, 2.4, 2.5 and 2.7: valid JSON object, exactly the 13 fields, strings non-empty and at most 2,048 characters, `locality` with two non-empty strings, every `classMap` value one of the four classes, `endpoint` and `publisherPage` parse as URLs with the `https:` scheme.
    - Two stricter rules from the design: `dialect` must equal `arcgis`, and the five field-name fields must match `/^[A-Za-z][A-Za-z0-9_]*$/`.
    - Errors are `SpecError` and name the failing field or condition. The module imports nothing from `net.ts`, so a rejected spec cannot cause a call.
    - Export `detroitSpec`, parsed once from `sources/detroit.json` using `packageRoot()`.
    - _Requirements: 2.1, 2.2, 2.4, 2.5, 2.6, 2.7_

  - [x] 2.5 Write `test/spec.test.ts` (examples)
    - The file opens with a comment saying it does not cover network behaviour or how `lookup` uses a spec.
    - Assert `detroit.json` equals the 13 listed values exactly, has no extra `classMap` keys, parses as an object, and each URL is https.
    - Assert `parseSpec` rejects invalid JSON, a missing field, an empty string and a non-https `endpoint`, and that the error names the field.
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.7_

  - [x] 2.6 Write the property test for spec rejection in `test/spec.test.ts`
    - Same file as 2.5. Append a property section and keep the opening comment.
    - **Property 16: Invalid specs are rejected and cause zero Network_Calls**
    - Mutations: remove a field, add an unknown field, wrong type, empty string, string over 2,048 characters, a `classMap` value outside the four classes, a non-https `endpoint` or `publisherPage`. Assert `parseSpec` throws with the field named, and that `lookup` and `census` given the mutated spec make zero calls on the fake transport. The `lookup` and `census` assertions run once those functions exist, so import them from `src/index.ts`.
    - **Validates: Requirements 2.7**

- [x] 3. Classifier
  - [x] 3.1 Write `src/classify.ts`
    - Export `SEVERITY_ORDER` (lead, galvanized-requiring-replacement, unknown, non-lead), `classify(rawValue, spec)` and `overallClass(classes)`.
    - `classify`: non-string gives `unknown`; trim only space, tab, carriage return and line feed with a hand-written loop; empty gives `unknown`; look up with `Object.hasOwn` and exact equality; return only one of the four classes. No `catch`, no `default` that returns a class.
    - `overallClass` returns the most severe member and throws on an empty list.
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.9, 3.10, 4.1, 4.2_

  - [x] 3.2 Write `test/classify.test.ts` (examples)
    - The file opens with a comment saying it does not cover how `lookup` or `census` use the classifier.
    - Cases: `Err:508`, `#REF!`, `un?known`, `COPPER/LEAD`, each key with ` LEAD` appended, null, undefined, a number, an object, an empty `classMap`, `constructor` and `__proto__` as input, a value with U+00A0 around a key (stays unknown), and `Lead` followed by a newline and a tab (gives `lead`).
    - Test name for the invariant map: "malformed live values and key-plus-LEAD all give unknown".
    - _Requirements: 3.1, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.12_

  - [x] 3.3 Write the property test for the classifier default
    - File `test/classify.property.test.ts`. It opens with a comment saying it does not cover trimmed keys (task 3.4) or any lookup behaviour.
    - **Property 1: Classifier returns unknown for anything that is not a listed key**
    - Generators: `fc.oneof` of arbitrary strings, whitespace-only strings, strings with embedded newlines, altered-case keys, key plus ` LEAD`, the named malformed values, null, undefined and `fc.anything()`. Also assert the result is always one of the four classes.
    - **Validates: Requirements 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10, 3.11, 15.1**

  - [x] 3.4 Write the property test for whitespace around a key
    - Same file as 3.3. Keep its opening comment.
    - **Property 2: Whitespace around a listed key does not change its class**
    - Key from the Detroit `classMap`; prefix and suffix built from space, tab, carriage return and line feed.
    - **Validates: Requirements 3.1, 3.2, 3.12, 15.8**

  - [x] 3.5 Write the property test for the overall class
    - File `test/overall.property.test.ts`. It opens with a comment saying it does not cover which candidate supplies the raw values (task 7.3).
    - **Property 3: Overall class is the most severe member**
    - Lists of 1 to 100 classes, any order, any repeats. Also assert that permuting the list does not change the result.
    - **Validates: Requirements 4.1, 4.2, 4.3, 4.4, 15.2**

- [x] 4. Quoting, address helpers and the where builder
  - [x] 4.1 Write `src/quote.ts`
    - Export `quoteLiteral(text)`: return `null` unless the text matches `/^[A-Za-z0-9 '.\-/]*$/` (no `m` flag). Otherwise wrap in single quotes and double each apostrophe. No flag or parameter that appends a wildcard.
    - This is the only function in the package that makes a quoted literal.
    - _Requirements: 5.1, 5.2, 5.3, 5.5_

  - [x] 4.2 Write `src/address.ts`
    - Export `asciiUpper(s)`, which maps only `a` to `z`. It must not use `toUpperCase`.
    - Export `splitMatched(match)`: house number is the first whitespace-separated token of `matchedAddress`; street part joins the non-empty string values of `preQualifier`, `preDirection`, `preType`, `streetName` in that order with single spaces; `zip` comes from `addressComponents.zip`. Return `null` if the first token, `streetName` or `zip` is missing, not a string or empty.
    - _Requirements: 6.5, 6.7, 7.2_

  - [x] 4.3 Write `src/where.ts`
    - `buildCandidateWhere(spec, key)`: pass `asciiUpper("<number> <street part>")` and `spec.excludeValue` through `quoteLiteral`; return `null` if either is refused; add the single trailing `%` inside the closing quote of the key literal; build `UPPER(<addressField>) LIKE '<key>%' AND (<excludeField> IS NULL OR <excludeField> <> '<excludeValue>')`.
    - `buildExclusionClause(spec)` returns the parenthesised exclusion part, or `null`.
    - The clause is built only from the Geocoder-derived parts and the spec, never from the typed text.
    - _Requirements: 5.4, 5.6, 7.1, 7.2_

  - [x] 4.4 Write `test/quote.test.ts` (examples)
    - The file opens with a comment saying it does not cover network behaviour or the LIKE semantics of a live server.
    - Exact literals: `quoteLiteral` of street text with an apostrophe gives the doubled form; text with `--` stays plain inside the quotes. Use street text with no house number.
    - For the exact Where_Clause checks with an apostrophe and with `--` (Requirement 15.5), take the house number from fast-check at run time and build the expected clause from it.
    - Exact Where_Clause for the Woodward Fixture_Address: `UPPER(PROPERTYADDRESS) LIKE '<number> <street>%' AND (SERVICETYPE IS NULL OR SERVICETYPE <> 'Fire Line')` built from the number and street part of the recorded Geocoder fixture, once that fixture exists. Until then assert the shape with generated parts.
    - Each of `%`, `_`, `[`, `]`, `^`, `\`, a control character, `' OR 1=1`, U+2018, U+2019, U+201C and U+201D returns `null` from `quoteLiteral`, and `buildCandidateWhere` returns `null` for each.
    - _Requirements: 5.2, 5.3, 5.4, 5.5, 15.5_

  - [x] 4.5 Write the property test for balanced quoting
    - File `test/quote.property.test.ts`. It opens with a comment saying it does not cover where-clause building or refusal of disallowed text (task 4.6).
    - **Property 5: Quoting accepted text produces a balanced, faithful literal**
    - Allowed-alphabet strings biased towards `'` and `-`, 1,000 runs. Read the literal back with the rule that `''` means one quote and compare with the input.
    - **Validates: Requirements 5.2, 5.5, 5.7, 15.4**

  - [x] 4.6 Write the property test for refusal
    - Same file as 4.5. Keep its opening comment.
    - **Property 7: Quoting refuses any text with a character outside the allowed set**
    - Strings with at least one forbidden character (`fc.fullUnicodeString`, `%`, `_`, quotes, control characters, a trailing newline, the four Unicode quotation marks), 1,000 runs. Also assert that applying `asciiUpper` first never turns a refused text into an accepted one.
    - **Validates: Requirements 5.3, 15.5, 15.9**

  - [x] 4.7 Write the property test for the where builder
    - File `test/where.property.test.ts`. It opens with a comment saying it does not cover how the street part is derived from the Geocoder (task 4.8).
    - **Property 6: The only wildcard in a Where_Clause is the builder's trailing percent**
    - House number and street part from the allowed alphabet, 1,000 runs: exactly one `%`, it is the last character inside the LIKE literal, no quoted literal contains `_`. For pairs where either part has a forbidden character, the result is `null`.
    - Also add the test named "Property 6b: the clause depends only on the Geocoder components, not the typed text".
    - **Validates: Requirements 5.4, 5.6, 5.7, 7.1, 7.2, 15.4**

  - [x] 4.8 Write the property test for the street-part join
    - File `test/address.property.test.ts`. It opens with a comment saying it does not cover the Where_Clause or any live Geocoder reply.
    - **Property 21: The street part joins the non-empty directional, type and street components**
    - Each of `preQualifier`, `preDirection`, `preType` and `streetName` independently missing, empty or a word with no leading, trailing or doubled space; `zip` and the house number token generated at run time. Assert the join order, single spaces, that the street part ends with `streetName`, and `null` when `streetName` is missing or empty. No address is stored in a file.
    - **Validates: Requirements 6.5, 6.7, 15.10**

- [x] 5. Network guard
  - [x] 5.1 Write `src/net.ts`
    - Export `TIMEOUT_MS` 10,000, `MAX_BODY_BYTES` 1,048,576, `MAX_REDIRECTS` 3, `FailReason`, `guardedFetch` and `guardedJson`.
    - `guardedFetch`: parse the URL and refuse any scheme other than `https:` before calling `fetch`; one `AbortController` and one timer cover request, redirects and body; `redirect: 'manual'`; follow same-host redirects up to 3, refuse a different host (hostname or port) or a non-https target without sending a request; non-2xx gives `http-status`; read the body with a reader, count bytes, accept exactly 1,048,576 and refuse one more; map `fetch` errors by `cause.code` to `tls`, `timeout` or `network`.
    - Failure values carry a `reason` code only, never a URL, header or body. No TLS option, `dispatcher`, `Agent`, `rejectUnauthorized` or `NODE_TLS_REJECT_UNAUTHORIZED` anywhere.
    - `guardedJson` parses the text and returns `bad-json` on a parse error or an empty body.
    - This is the only file that calls `fetch`.
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 11.9, 11.10, 11.11_

  - [x] 5.2 Write the test helpers `test/helpers/fakeFetch.ts` and `test/helpers/generators.ts`
    - `fakeFetch`: a scripted fake transport that routes by URL, records every URL it sees and how many calls are in flight at once, supports fake timers and per-call latency, and injects faults: transport error, timeout, server error status, malformed JSON, empty body, oversize body, certificate error, thrown exception. Failure cases live here and are never recorded as fixtures.
    - `generators`: fast-check arbitraries for allowed and forbidden text, address components, candidate rows and Geocoder replies.
    - Helpers hold no street address with a house number.
    - _Requirements: 14.4, 16.1_

  - [x] 5.3 Write `test/net.test.ts` (examples)
    - The file opens with a comment saying it does not cover real certificate checking, because the suite makes no live calls.
    - Cases: timeout that includes a slow body; exactly 1,048,576 bytes accepted; 1,048,577 refused; a certificate error from the transport gives a failed call with no data; a same-host redirect is followed; a cross-host redirect is refused.
    - Test names for the invariant map: "times out after 10 seconds including the body", "accepts exactly 1,048,576 bytes", "refuses 1,048,577 bytes", "a certificate error from the transport gives a failed call and no data".
    - _Requirements: 11.2, 11.3, 11.4, 11.6, 11.7, 11.8_

  - [x] 5.4 Write the property test for redirects
    - File `test/net.property.test.ts`. It opens with a comment saying it does not cover timeouts or size limits (task 5.3).
    - **Property 12: Redirects obey the host and hop rules**
    - Chains of length 0 to 6, same or different host or port, https or not. A different host is refused and never requested; a same-host chain of 0 to 3 returns the body; 4 or more gives `redirect-limit`; a non-https target is refused.
    - **Validates: Requirements 11.7, 11.8, 11.9, 11.10**

  - [x] 5.5 Write the property test for non-https URLs
    - Same file as 5.4. Keep its opening comment.
    - **Property 13: Non-https URLs are refused before any transport call**
    - Arbitrary strings that do not parse or do not use `https`. Assert reason `scheme` and zero transport calls.
    - **Validates: Requirements 11.1, 11.2**

- [x] 6. Geocoder and Feed access
  - [x] 6.1 Write `src/geocode.ts`
    - Export the constant `GEOCODER_URL` (`https://geocoding.geo.census.gov/geocoder/locations/onelineaddress`) and `geocode(address, deps)`.
    - Build the URL with `URLSearchParams` and the parameters `address`, `benchmark=Public_AR_Current`, `format=json`. The typed text is only ever a parameter value. Call `guardedJson`.
    - Require `result.addressMatches` to be an array, each match to have a string `matchedAddress` and an object `addressComponents`; otherwise the outcome is `bad-shape`.
    - _Requirements: 2.6, 6.1, 6.3, 6.4, 6.6, 6.8, 11.10_

  - [x] 6.2 Write `src/feed.ts`
    - Export `queryCandidates(spec, where, deps)`, `queryGroupedCounts(spec, deps)`, `queryCount(spec, where, deps)` and `queryAddressAt(spec, index, deps)`. Keep `OBJECT_ID_FIELD = 'OBJECTID'` as a constant. Every URL is `${spec.endpoint}/query?` plus `URLSearchParams`, through `guardedJson`.
    - `queryCandidates`: `f=json`, `returnGeometry=false`, `resultRecordCount=6`, `orderByFields=OBJECTID`, `outFields` limited to the four spec fields. Outcome: `error` if an `error` object is present (checked first), `incomplete` if `exceededTransferLimit === true` or 6 or more rows, `rows` for 0 to 5 rows, `failed` with a reason otherwise.
    - `queryGroupedCounts`: `where=1=1`, `groupByFieldsForStatistics=<wholeLineField>`, `outStatistics` counting `OBJECTID` as `n`.
    - `queryCount`: `returnCountOnly=true` with an optional where.
    - `queryAddressAt`: `outFields=<addressField>`, `orderByFields=OBJECTID`, `resultOffset=<index>`, `resultRecordCount=1`, with the exclusion clause. It ignores `exceededTransferLimit`.
    - _Requirements: 7.1, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 11.10, 12.1, 13.1, 13.4_

- [x] 7. Lookup and the single entry point
  - [x] 7.1 Write `src/lookup.ts`
    - Export `lookup(spec, typedAddress, deps)` and the pool function used for candidate calls (exported so a test can run it directly with more than 5 items).
    - Follow the outline in the design: `assertValidSpec`; reject non-strings, blank input and input over 100 characters with `address-not-found` and no call; steps a to f; one top-level `try/catch` that returns `source-unavailable`.
    - Non-answers come only from `nonAnswer(state)`, which returns `Object.freeze({ state })`. No spread of earlier data.
    - `confirmCandidates`: skip rows with a null, non-string or empty address without a call; send `<address>, <locality city>, <locality state> <zip>`; a worker pool of 5; the first failed call stops new calls and the result is `failed` with all results discarded; keep a row only when the Geocoder returns exactly one match and its `matchedAddress` is strictly equal (`===`) to the visitor's. Results keep Feed order.
    - `buildAnswer`: classify each kept row's `wholeLineField`, take `overallClass`, pick the first kept row with that class, and take the three raw values together from it (absent becomes `null`). Build an object with exactly ten fields. `asOf` is the literal `date not published`. `recordCount` is the number of kept rows. Throw if `matchedAddress`, the class, `sourceName` or `sourceUrl` is unusable. No `Date` anywhere in this file.
    - _Requirements: 4.1, 4.3, 4.5, 4.6, 5.4, 6.1, 6.2, 6.3, 6.4, 6.5, 6.7, 6.8, 7.1, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 10.1, 10.2, 10.3, 10.4, 10.5, 10.6_

  - [x] 7.2 Write `src/index.ts`
    - Export `classify`, `overallClass`, `SEVERITY_ORDER`, `census`, `lookup`, `quoteLiteral`, `detroitSpec`, `parseSpec` and the types, as in the design. This is the single entry point.
    - _Requirements: 17.1, 17.5_

  - [x] 7.3 Write the property test for the raw triple
    - File `test/overall.property.test.ts`, which already holds Property 3. Keep its opening comment and add this test.
    - **Property 4: The raw triple comes from one candidate, the first with the overall class**
    - Kept-candidate lists with raw values from strings, numbers and null. Drive `buildAnswer` or `lookup` with the fake transport. Assert the three raw values belong to one candidate, the first in Feed order with the overall class, null stays null, and a second run picks the same candidate.
    - **Validates: Requirements 4.5, 9.6**

  - [x] 7.4 Write the property test for the Answer
    - File `test/lookup.answer.property.test.ts`. It opens with a comment saying it does not cover failure paths (task 12.3) or recorded fixtures.
    - **Property 9: Answer shape and fidelity**
    - Candidate sets with generated raw values plus extra non-kept rows carrying unique marker strings. Assert exactly ten fields, `matchedAddress` equal to the Geocoder string even when the typed text differs, `recordCount`, `sourceName`, `sourceUrl`, `asOf`, unchanged raw values, and no marker from a non-kept row anywhere in the serialized Answer.
    - **Validates: Requirements 7.8, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7**

  - [x] 7.5 Write the property test for local matching
    - File `test/lookup.localmatch.property.test.ts`. It opens with a comment saying it does not cover Feed error handling or the Answer's fields.
    - **Property 10: A candidate is kept only on an identical Geocoder match**
    - Per-row Geocoder replies with 0, 1 or 2 matches whose addresses are equal, differ in case, differ in whitespace or differ in content. Assert the kept set is exactly the rows with one strictly equal match, rows with a null or empty address are never sent, and `no-exact-match` when none is kept. Include the test named "Feed returns neighbours and only the exact one is kept".
    - **Validates: Requirements 8.1, 8.3, 8.4, 8.5, 8.7, 8.8**

  - [x] 7.6 Write the property test for the in-flight bound
    - Same file as 7.5. Keep its opening comment.
    - **Property 11: At most five candidate calls are in flight**
    - 1 to 5 candidates with latencies from `fc.integer(0, 20)` under fake timers, reading the in-flight peak from the fake transport. Also run the pool function directly with up to 50 items.
    - **Validates: Requirements 8.2**

- [x] 8. Census
  - [x] 8.1 Write `src/census.ts`
    - Export `Census`, `CensusError` (with `kind`: `feed-error`, `bad-json`, `transport-limit`, `bad-count`, `no-version`, `bad-spec`) and `census(spec, deps)`.
    - Read `packageVersion()` first; a failure rejects with `no-version` before any call. Then `assertValidSpec`, then `queryGroupedCounts`.
    - Build `rawCounts` through a `Map` and `Object.fromEntries` so `__proto__` becomes an own property. Raw strings stay unchanged; null goes under `""`, added to an existing `""`. A count that is not a whole number of zero or more gives `bad-count`. A wrong shape gives `bad-json`.
    - `counts` has exactly the four class keys, filled with `classify`. `total` is the sum of `rawCounts`. `takenAt` is `deps.now` as an ISO 8601 UTC string. `source` is `spec.key`.
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 12.9, 17.2, 17.3, 17.4_

  - [x] 8.2 Write the property test for census arithmetic
    - File `test/census.property.test.ts`. It opens with a comment saying it does not cover the recorded statistics fixture or the script's count comparison.
    - **Property 14: Census arithmetic and classification are consistent**
    - Group lists with null and `""` both present, whitespace variants, unlisted values, `__proto__`, counts from `fc.nat()`, and the empty list. Assert the field set, `rawCounts` keys, `total` equal to the sums, the four `counts` keys, per-class sums via `classify`, `version` equal to `package.json`, and an ISO 8601 UTC `takenAt`. Include the test named "Property 14: census version equals the package.json version".
    - **Validates: Requirements 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 12.10, 17.2, 17.3**

  - [x] 8.3 Write the property test for bad census replies
    - Same file as 8.2. Keep its opening comment.
    - **Property 15: A bad census response yields a named error and no census**
    - Replies that are an error object, invalid JSON, over a transport limit, or hold a count that is negative, fractional, non-numeric or missing. Assert `census` rejects with the matching `kind` and returns nothing. Also assert a missing, empty or non-string package version rejects with `no-version` before any call.
    - **Validates: Requirements 12.9, 17.4**

- [x] 9. Sample selection
  - [x] 9.1 Write `src/sample.ts`
    - Export `parseCount(arg)` (accepts only `/^[1-9][0-9]*$/` with a value of at most 100), `selectIndices(N, k, randomInt)` (Floyd's algorithm, returns `min(k, N)` distinct integers in `[0, N)`, no array of size N), `formatSummary(selected, counts, medianMs)` (parameters cannot hold an address; prints one line for each of the six states, zeros included, and a median rounded to whole milliseconds) and `runSample`.
    - `runSample`: `queryCount` with the exclusion clause; choose indexes; fetch one row per index in sequence with `queryAddressAt`; build the lookup input from the spec's locality (`<address>, <city>, <state>`); run `lookup` once per row, sequentially; keep only the state and elapsed time. The address lives only in a local variable inside the loop. A past-the-end index is skipped. A null address is built as an empty string and counted. `randomInt` defaults to `node:crypto` `randomInt`.
    - Errors carry a kind or `FailReason` only. Never print `error.message` or a URL.
    - _Requirements: 13.4, 13.5, 13.6, 13.7, 13.8, 13.9, 13.10_

  - [x] 9.2 Write the property test for index selection
    - File `test/sample.property.test.ts`. It opens with a comment saying it does not cover output privacy (task 12.6) or live Feed paging.
    - **Property 17: Sample selection returns min(count, N) distinct in-range indexes**
    - N from 0 to 1,000,000, k from 1 to 100, a seeded random source. Assert the count, distinctness, range, and that the same source gives the same result.
    - **Validates: Requirements 13.4, 13.5**

  - [x] 9.3 Write the property test for count validation
    - Same file as 9.2. Keep its opening comment.
    - **Property 19: Sample count argument validation**
    - Arbitrary strings: accepted if and only if a decimal whole number from 1 to 100 with no sign, point, whitespace or leading zero. A rejected value gives a usage message with no address and zero transport calls.
    - **Validates: Requirements 13.9**

- [x] 10. Scripts
  - [x] 10.1 Write `scripts/census.ts`
    - Export `main(argv, io, deps)`; guard the top-level call so tests can import it. Import from `../src/index.js` and `../src/feed.js` as needed.
    - Print the census as JSON, run `queryCount` with `where=1=1` and `returnCountOnly`, then print `returnCountOnly total equals census total: yes` and exit 0. On a difference print both totals and the word `MISMATCH` and exit 1. Any failure prints `error: <kind>` and exits 1.
    - _Requirements: 13.1, 13.10, 16.2, 16.3_

  - [x] 10.2 Write `scripts/lookup.ts`
    - Export `main(argv, io, deps)`. With exactly one non-empty argument, print `JSON.stringify(result, null, 2)` and exit 0. Otherwise print `usage: npm run lookup -w @aavi/sources -- "<address>"` and exit 2 with no call.
    - _Requirements: 13.2, 13.3, 13.10, 16.4_

  - [x] 10.3 Write `scripts/sample.ts`
    - Export `main(argv, io, deps)`. Validate the argument with `parseCount`; on a bad value print `usage: npm run sample -w @aavi/sources -- <count 1-100>` and exit 2 with no call. Otherwise run `runSample` and print only `formatSummary` output, then exit 0. The top-level catch prints `error: <kind>` and exits 1, and never prints a message, stack or URL.
    - _Requirements: 13.4, 13.5, 13.7, 13.8, 13.9, 13.10, 16.6_

- [x] 11. Fixture recorder
  - [x] 11.1 Write `scripts/record-fixtures.ts`
    - Takes no address argument. It fetches only for `2 Woodward Ave, Detroit, MI 48226`, `260 Broadway, New York, NY 10007` and the Feed statistics and count queries. It writes raw response text into `test/fixtures/` and a manifest listing every fixture it wrote.
    - Files: `geocode-2-woodward.json`, `feed-candidates-2-woodward.json` (built with the same `splitMatched` and `buildCandidateWhere` code the product uses), one `geocode-candidate-<n>-2-woodward.json` per Feed candidate, `geocode-260-broadway.json`, `feed-census.json`, `feed-count.json`.
    - It aborts without writing anything if any candidate address in the Feed reply does not begin with the Woodward house number and street word, ignoring case. It writes no other address to any file.
    - Failure cases (timeout, 500, malformed JSON, empty body, oversize body) are never recorded.
    - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.5, 14.6_

  - [x] 11.2 Run the recorder once and check its output
    - Run the recorder, then list `test/fixtures/` and confirm the manifest names every file, the Broadway fixture exists, and the three Woodward fixture kinds exist.
    - After the run, update the Woodward Where_Clause assertion in `test/quote.test.ts` to use the number and street part read from `geocode-2-woodward.json`.
    - _Requirements: 14.1, 14.5, 14.6_

- [x] 12. Fixture-based and wiring tests
  - [x] 12.1 Write `test/lookup.test.ts` (examples)
    - The file opens with a comment saying it does not cover live service behaviour or rate limits.
    - Cases with the recorded fixtures: the Woodward flow gives an `answer` with the recorded candidates and `recordCount` equal to the number of candidate fixtures kept; the Broadway fixture gives `more-than-one-address`; zero matches gives `address-not-found`; an `exceededTransferLimit` reply and a 6-row reply give `could-not-confirm-unique-match`; zero rows gives `no-exact-match`; an error object plus rows gives `source-unavailable`; a Quoting refusal sends no Feed query and gives `no-exact-match`; a null-address candidate sends no Geocoder call; `lookup` never rejects for null, undefined, numbers and objects (test name "never rejects for null, undefined, numbers and objects").
    - Assert the Feed candidate URL carries `orderByFields=OBJECTID`, `resultRecordCount=6` and the recorded where clause, that two runs over the same fixtures pick the same row when two kept rows share a class, and that every URL seen by the fake transport starts with `GEOCODER_URL` or the Detroit endpoint.
    - Test names for the invariant map: "2 Woodward Ave gives an answer with the recorded fixtures", "260 Broadway gives more-than-one-address", "row cap gives could-not-confirm-unique-match", "exceededTransferLimit gives could-not-confirm-unique-match".
    - _Requirements: 6.3, 6.4, 7.1, 7.3, 7.4, 7.5, 7.6, 8.7, 10.1, 10.2, 10.4, 11.10, 14.5, 14.6_

  - [x] 12.2 Write the property test for the typed address in `test/lookup.test.ts`
    - Same file as 12.1. Keep its opening comment and add a property section.
    - **Property 20: The typed address reaches the Geocoder only as an encoded parameter**
    - Typed text from `fc.string({ minLength: 1, maxLength: 100 })` that is not whitespace-only. Assert the step a URL has the fixed Geocoder path, `benchmark=Public_AR_Current`, `format=json`, the `address` parameter decodes to exactly the typed text, the text appears nowhere else in the URL, and it appears in no Feed URL. For empty, whitespace-only, over-100-character and non-string input, assert `address-not-found` and zero transport calls.
    - **Validates: Requirements 6.1, 6.2, 6.6**

  - [x] 12.3 Write the property test for injected failures
    - File `test/lookup.failures.property.test.ts`. It opens with a comment saying it does not cover successful answers.
    - **Property 8: Any injected failure at any lookup step gives a non-answer with no class**
    - Steps a to f, failure kinds (transport error, timeout, size cap, malformed JSON, empty body, non-success status, thrown exception, Feed error object), and the position of the failure inside the step, for example the n-th candidate call. The fake transport is scripted from the recorded fixtures. Assert `lookup` resolves with an object whose only own enumerable property is `state`, whose value is one of the five named states, with no `class` field and no data from earlier steps, and that no candidate call starts after a failed one.
    - **Validates: Requirements 6.7, 6.8, 7.6, 7.7, 8.6, 9.8, 10.1, 10.2, 10.3, 10.4, 10.6, 10.7, 11.11, 15.3**

  - [x] 12.4 Write `test/census.test.ts` (examples)
    - The file opens with a comment saying it does not cover the live Feed or arbitrary generated groups.
    - The recorded `feed-census.json` and `feed-count.json` give the expected totals and class counts. An error object, invalid JSON and an oversize body each reject. A missing or non-string version rejects with `no-version` (test name "missing or non-string version rejects the census").
    - _Requirements: 12.1, 12.2, 12.5, 12.6, 12.9, 17.4_

  - [x] 12.5 Write `test/sample.test.ts` (examples)
    - The file opens with a comment saying it does not cover live Feed paging or timing.
    - Assert the row request parameters (`outFields=PROPERTYADDRESS` only, `orderByFields=OBJECTID`, `resultRecordCount=1`, the exclusion clause), that the lookup input ends with `, Detroit, MI`, fewer rows than requested, an offset past the end is skipped, and the table has six state rows and a median rounded to a whole millisecond.
    - _Requirements: 13.4, 13.5, 13.6, 13.7_

  - [x] 12.6 Write the property test for sample privacy
    - Same file as 9.2 and 9.3, `test/sample.property.test.ts`. Keep its opening comment.
    - **Property 18: Sample output and errors never contain a sampled address**
    - Generated Feed addresses (commas, quotes, unicode, the empty string) and an injected failure position. Run `main` from `scripts/sample.ts` with a fake `io` and a stubbed file-write function. Assert no sampled address appears in stdout, stderr or any file-write argument, and that the summary has one line for each of the six states plus a whole-millisecond median.
    - **Validates: Requirements 13.7, 13.8, 13.10**

  - [x] 12.7 Write `test/scripts.test.ts`
    - The file opens with a comment saying it does not cover the compiled `dist` output or live calls.
    - Run each script's `main` with a fake `io` and fake transport. Census: prints the JSON, prints the `yes` line on a match, prints both totals and `MISMATCH` and exits non-zero on a difference. Lookup: one argument prints one result and exits 0; no argument or an empty argument prints usage, exits non-zero and makes no call. Sample: a bad count prints usage with no address and exits non-zero with no call. Any failure prints `error: <kind>` and no address.
    - _Requirements: 13.1, 13.2, 13.3, 13.9, 13.10, 16.3_

  - [x] 12.8 Write `test/index.test.ts`
    - The file opens with a comment saying it does not cover the behaviour of the exported functions.
    - Assert that `classify`, `census`, `lookup`, `quoteLiteral` and `detroitSpec` are exported from `src/index.ts`, are defined, and are functions or an object as expected (test name "all five names are exported and defined").
    - _Requirements: 17.1_

  - [x] 12.9 Write `test/package.test.ts`
    - The file opens with a comment saying it does not cover build, pack or workspace resolution, which are checked by running the commands in task 14.
    - Assert name `@aavi/sources`, version `0.1.0`, `type` `module`, `engines.node` `>=22`, empty `dependencies`, `vitest` and `fast-check` only in `devDependencies`, and the scripts `census`, `lookup` and `sample`. Assert the census version equals this `package.json` version.
    - _Requirements: 1.3, 1.4, 1.5, 1.6, 1.7, 13.11, 17.2_

  - [x] 12.10 Write `test/scan.test.ts` (static scans)
    - The file opens with a comment saying it does not cover runtime behaviour.
    - Scan the package source and scripts for: exactly one definition each of `quoteLiteral`, `classify` and the normalizer helpers; `fetch(` only in `net.ts`; no `rejectUnauthorized`, `NODE_TLS_REJECT_UNAUTHORIZED`, `dispatcher` or `Agent`; no `Date` in `lookup.ts`; the class literal `non-lead` only in `types.ts` and `classify.ts`; no third-party HTTP client import; scripts import from `src/index`; no website, database, other-city, EPA boundary or agent code; none of "safe", "safer", "safest", "safely", "safety" or "unsafe" in user-facing strings.
    - Test names for the invariant map: "no class literal outside classify and the spec", "lookup.ts contains no Date call", "exactly one definition of classify and of the normalizer", "scripts import from src/index", "every fetch call is inside net.ts, and every URL base is GEOCODER_URL or spec.endpoint", "no TLS-disable setting exists in source or scripts".
    - _Requirements: 1.6, 2.6, 10.5, 11.5, 11.10, 17.5, 18.1, 18.2, 18.3_

  - [x] 12.11 Write `test/privacy.test.ts`
    - The file opens with a comment saying it does not cover addresses written outside this repository.
    - Scan fixtures, sources, tests and docs for address-shaped text: a house number of one to six digits, with an optional trailing letter or `/` fraction, followed by one or more street words. Allow only, compared case-insensitively: the two Fixture_Addresses; the Geocoder's matched forms of them inside recorded fixtures; inside recorded fixtures only, every matchedAddress the Geocoder returned for a Fixture_Address query, including the extra matches in the 260 Broadway reply; and inside recorded fixtures only, Feed rows whose house number and first street word equal a Fixture_Address's. Anything else fails and names the file.
    - Plant a temporary offending file and assert the failure output names it, then remove it. Assert every fixture is listed in the recorder manifest, that a Broadway fixture exists and that the three Woodward fixture kinds exist.
    - _Requirements: 14.3, 14.5, 14.6, 14.8_

- [x] 13. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 14. Live definition of done
  - [x] 14.1 Run the final commands and report their output
    - Run `npm run build` and check it exits 0 and writes `.js` and `.d.ts` files under `packages/sources/dist`.
    - Run `npm test` and report the pass count and exit code. Confirm no test made a live call.
    - Run `npm run census` and report the JSON and the line that says whether the `returnCountOnly` total equals the census `total`.
    - Run `npm run lookup -- "2 Woodward Ave, Detroit, MI 48226"` and report the result. Expected: `state` is `answer`, and, if the Detroit records are unchanged since 12 November 2026, `class` is `unknown` and `recordCount` is 3.
    - Run `npm run sample -- 30` and report the table. It holds counts for the six states and the median in milliseconds, with no addresses. The state counts must sum to the number of rows selected.
    - Run `npm pack -w @aavi/sources` and report the tarball name and the file list. Confirm it holds `dist` and `sources`, each with at least one file. Delete the tarball afterwards.
    - If any output differs from what the requirements expect, report the difference and stop. Do not change an expected value to match.
    - _Requirements: 1.8, 1.10, 1.11, 12.10, 13.1, 13.7, 16.1, 16.2, 16.4, 16.5, 16.6, 16.7_

- [x] 15. Review fixes
  - [x] 15.1 Make the non-network lookup steps separately mockable in `src/`
    - Move `buildAnswer` (step f) from `src/lookup.ts` into a new `src/answer.ts`, and `confirmCandidates`, the pool function and the comparison of candidates (step e) into a new `src/confirm.ts`. In `src/feed.ts` export `readFeedReply`, the function that turns a parsed Feed reply into an outcome (step d), and have `queryCandidates` call it. `src/lookup.ts` imports `splitMatched` (step b), `buildCandidateWhere` (step c), `readFeedReply` (step d), `confirmCandidates` (step e) and `buildAnswer` (step f) as module-level functions, so a test can replace each with `vi.mock` or a spy.
    - No behaviour change. Re-export `buildAnswer` and the pool function from `src/lookup.ts` so earlier tests keep their imports. The single top-level `try/catch` in `lookup` stays and maps a throw from any of these functions to `source-unavailable`.
    - Existing tests must still pass without edits. Add no `Date` call to the new files.
    - _Requirements: 10.3, 10.4, 10.7, 15.3_

  - [x] 15.2 Stop an unconfirmed worse candidate from being hidden, in `src/confirm.ts` and `src/lookup.ts`
    - `confirmCandidates` returns `{ kept, unconfirmed }` or `'failed'`. A row is unconfirmed when its address is null or empty (no Geocoder call), or when the Geocoder returns zero matches or more than one match for it. A row that the Geocoder confirms as one different address is dropped and is not unconfirmed. `unconfirmed` holds only the `wholeLineField` raw value of each such row.
    - Add `unconfirmedIsMoreSevere(spec, result)`: classify each unconfirmed raw value with `classify`, and return true only when the most severe one ranks strictly more severe than `overallClass` of the kept rows under `SEVERITY_ORDER`. `lookup` returns `could-not-confirm-unique-match` when it is true and at least one row is kept. When no row is kept the result stays `no-exact-match`. Otherwise the Answer is built from the kept rows alone, so `recordCount` and the raw values never include an unconfirmed row (C27).
    - Do not change the failed-call rule: a failed candidate call still gives `source-unavailable` and discards everything.
    - _Requirements: 4.1, 8.5, 8.6, 8.7, 8.8, 8.9, 8.10, 9.7_

  - [x] 15.3 Write the property test for unconfirmed candidates
    - File `test/lookup.unconfirmed.property.test.ts`. It opens with a comment saying it does not cover Feed error handling or the transport limits.
    - **Property 22: A more severe unconfirmed candidate prevents an answer**
    - Generate kept rows and unconfirmed rows with any of the four classes. An unconfirmed row has a null or empty address, a zero-match Geocoder reply or a two-match Geocoder reply. Addresses are built at run time or taken from the recorded Woodward fixtures. Each unconfirmed row carries a unique marker string. Drive `lookup` with the fake transport. Assert `could-not-confirm-unique-match` (an object with only `state`) when the worst unconfirmed class is strictly more severe than the worst kept class. Otherwise assert the Answer equals the Answer built without the unconfirmed rows, and that no marker appears in it. With no kept row, assert `no-exact-match`. Use the shared run count of 100.
    - **Validates: Requirements 8.9, 8.10, 15.11**

  - [x] 15.4 Add the two unconfirmed examples to `test/lookup.test.ts`
    - Same file as 12.1 and 12.2. Keep its opening comment.
    - (a) The Feed returns one row that the Geocoder confirms as the visitor's matched address with `wholeLineField` `Non-Lead`, and one row with `wholeLineField` `Lead` whose Geocoder reply has two matches. Assert `could-not-confirm-unique-match`.
    - (b) The same, with the Lead row's Geocoder reply empty (zero matches). Assert `could-not-confirm-unique-match`.
    - Build the row addresses at run time or reuse the recorded Woodward fixtures. Write no new address to a file. Test names: "a kept Non-Lead row and a Lead row with a two-match Geocoder reply give could-not-confirm-unique-match" and "a kept Non-Lead row and a Lead row with an empty Geocoder reply give could-not-confirm-unique-match".
    - _Requirements: 8.7, 8.8, 8.9, 14.3_

  - [x] 15.5 Extend the failure property test to cover the steps that make no call
    - Same file as 12.3, `test/lookup.failures.property.test.ts`. Keep its opening comment.
    - **Property 8: Any injected failure at any lookup step gives a non-answer with no class**
    - Add a generator that injects a thrown exception inside each non-network step, using `vi.mock` or spies on the functions made mockable in 15.1: `splitMatched` (b), `buildCandidateWhere` (c), `readFeedReply` (d), `confirmCandidates` or its comparison (e) and `buildAnswer` (f). The transport serves the recorded fixtures. Assert the same as now: `lookup` resolves with an object whose only own enumerable property is `state`, one of the five named states, no `class` field, and no data from earlier steps. Restore the mocks after each run. Keep the network-failure cases as they are.
    - **Validates: Requirements 10.3, 10.4, 10.7, 15.3**

  - [x] 15.6 Use `asciiUpper` in `scripts/record-fixtures.ts`
    - Remove the script's own upper-case helper and import `asciiUpper` from `src/address.ts` (through the same path the other scripts use for `src`). The recorder's check on the candidate address prefix behaves as before.
    - _Requirements: 14.3, 17.5_

  - [x] 15.7 Keep the fixture recorder out of the published package
    - In `packages/sources/package.json`, change `files` to `["dist","sources","!dist/scripts/record-fixtures.*"]`. Run `npm run build` and `npm pack -w @aavi/sources`, list the tarball with `tar -tzf`, and confirm no entry contains `record-fixtures`, then delete the tarball. If the negation does not remove the entries, exclude the recorder from `tsconfig.json` and give it its own `tsconfig.recorder.json` instead, and keep the recorder runnable.
    - In `test/package.test.ts` (same file as 12.9, keep its opening comment) assert that `files` holds `dist`, `sources` and the `!dist/scripts/record-fixtures.*` entry.
    - _Requirements: 1.10, 16.7_

  - [x] 15.8 State the limit of the privacy scan in `test/privacy.test.ts`
    - Rewrite the opening comment (1 to 3 lines) so that it also says what the scan does not catch, for example a lowercase address with no street-type word. Change nothing else in the file.
    - _Requirements: 14.7_

  - [x] 15.9 Extend the static scans in `test/scan.test.ts`
    - Same file as 12.10. Keep its opening comment.
    - Assert that `scripts/` and `src/` contain no `toUpperCase` or `toLocaleUpperCase`, so no second upper-casing helper exists and `asciiUpper` is the only one (test name "no second upper-casing helper in src or scripts").
    - Assert that `src/sample.ts` and `scripts/sample.ts` contain none of `writeFile`, `appendFile`, `createWriteStream` or `writeSync` (test name "sample code contains no file-writing call").
    - Extend the existing "lookup.ts contains no Date call" check to `src/confirm.ts` and `src/answer.ts`, and make the single-definition checks still pass with the code moved in 15.1.
    - _Requirements: 10.5, 13.8, 13.12, 17.5_

  - [x] 15.10 Re-run the final commands and report their output
    - Run `npm run build` and check it exits 0 and writes `.js` and `.d.ts` files under `packages/sources/dist`.
    - Run `npm test` and report the pass count and exit code. Confirm no test made a live call.
    - Run `npm run census` and report the JSON and the line that says whether the `returnCountOnly` total equals the census `total`.
    - Run `npm run lookup -- "2 Woodward Ave, Detroit, MI 48226"` and report the result. Expected: `state` is `answer`, and, if the Detroit records are unchanged since 12 November 2026, `class` is `unknown` and `recordCount` is 3.
    - Run `npm run sample -- 30` and report the table. It holds counts for the six states and the median in milliseconds, with no addresses. The state counts must sum to the number of rows selected.
    - Run `npm pack -w @aavi/sources`, report the tarball name, and list it with `tar -tzf <tarball>`. Confirm it holds `dist` and `sources`, each with at least one file, and that no entry contains `record-fixtures`. Delete the tarball afterwards.
    - Report the credits used for this run if that information is available. If it is not available, say so.
    - If any output differs from what the requirements expect, report the difference and stop. Do not change an expected value to match.
    - _Requirements: 1.8, 1.10, 1.11, 12.10, 13.1, 13.7, 16.1, 16.2, 16.4, 16.5, 16.6, 16.7_

- [x] 16. Bundle-safe loading
  - [x] 16.1 Load the Detroit_Spec with a JSON import in `src/spec.ts`, and allow JSON imports in `tsconfig.json`
    - In `src/spec.ts`, remove the `node:fs`, `node:path` and `packageRoot` imports and the `loadDetroit` function. Add `import detroit from '../sources/detroit.json' with { type: 'json' };`, call `assertValidSpec(detroit)` once at load, and export `detroitSpec` from it. Keep `parseSpec`, `assertValidSpec` and `SpecError` as they are.
    - In `tsconfig.json`, add `"resolveJsonModule": true`. Keep `module` and `moduleResolution` at `NodeNext`, `rootDir` at `.` and `outDir` at `dist`. Do not change `include`, `main`, `types`, `exports` or `files`.
    - Run `npm run build`. Confirm it exits 0, that `dist/sources/detroit.json` exists, and that the compiled `dist/src/spec.js` still imports `../sources/detroit.json`. Run `node dist/scripts/lookup.js` with no argument to confirm the compiled import resolves (it prints the usage line and exits 2). If tsc does not write the JSON file, add a copy step to the `build` script and say so in the report.
    - _Requirements: 2.7, 17.6, 17.7_

  - [x] 16.2 Take the version from a JSON import in `src/version.ts`, remove `packageRoot()`, and add the test path helper
    - In `src/version.ts`, remove `packageRoot`, `readPackageJson`, `isThisPackage` and the `node:fs`, `node:path` and `node:url` imports. Add `import pkg from '../package.json' with { type: 'json' };`. `packageVersion()` keeps its checks: a missing, empty or non-string `version` throws an error that says the package version could not be read.
    - Create `test/helpers/packageFolder.ts` exporting `PACKAGE_FOLDER`, computed with `fileURLToPath(new URL('../..', import.meta.url))`. This replaces `packageRoot()` in tests.
    - In `scripts/record-fixtures.ts`, remove the `packageRoot` import and compute the default fixture folder with `fileURLToPath(new URL('../../test/fixtures/', import.meta.url))`. The recorder runs only from `dist/scripts/`.
    - Search `src/` and `scripts/` for `packageRoot` and confirm it appears nowhere.
    - _Requirements: 17.2, 17.4, 17.6, 17.7_

  - [x] 16.3 Update the tests that used `packageRoot()`
    - Replace the `packageRoot()` import and calls with `PACKAGE_FOLDER` from `test/helpers/packageFolder.ts` in `test/census.test.ts`, `test/census.property.test.ts`, `test/spec.test.ts`, `test/package.test.ts`, `test/scan.test.ts` and `test/privacy.test.ts`. Keep each file's opening comment and every assertion as it is.
    - Tests that mock `../src/version.js` keep the mock of `packageVersion`. Remove any use of the mocked module's `packageRoot`.
    - Run `npm test` and confirm the same tests pass as before this group.
    - _Requirements: 17.2, 17.4_

  - [x] 16.4 Install esbuild as a devDependency at the exact latest stable version
    - Look up the latest stable release with `npm view esbuild dist-tags`. Use the `latest` tag, never a pre-release.
    - Run `npm install --save-dev --save-exact esbuild@<that version> -w @aavi/sources`. Confirm `packages/sources/package.json` lists it in `devDependencies` with no `^` or `~`, that `dependencies` is still empty, and that `package-lock.json` holds the exact version.
    - Run `npm test` and confirm `test/package.test.ts` still passes.
    - _Requirements: 1.6, 1.7, 17.8_

  - [x] 16.5 Scan `src/` for `node:fs` and `node:path` in `test/scan.test.ts`
    - Same file as the earlier scan tasks. Keep its opening comment.
    - Add the test named "no file in src imports node:fs or node:path". Read every file in `src/` with comments removed and assert that none contains an import, dynamic import or `require` of `node:fs`, `node:path`, `fs` or `path`. Do not scan `scripts/` or `test/`.
    - _Requirements: 17.6, 17.9_

  - [x] 16.6 Write `test/bundle.test.ts`
    - The file opens with a comment saying it does not cover the Crew App's own esbuild settings or any bundler other than esbuild.
    - Follow the design section "Bundle test". Build `src/index.ts` with esbuild's `build` API (`bundle: true`, `format: 'esm'`, `platform: 'node'`, `target: 'node22'`) into `bundle.mjs` inside a folder made with `mkdtempSync` under `os.tmpdir()`. Import the file with `pathToFileURL`.
    - Assert `detroitSpec.key` is `detroit`. Assert that `census(detroitSpec, { fetch })` from the bundle, with the fake transport serving the recorded `feed-census.json`, returns a `version` equal to the one in `package.json`, read through `PACKAGE_FOLDER`. Assert the bundle text holds no `node:fs` or `node:path`.
    - Remove the temporary folder in a `finally` block, and assert it no longer exists. Test name: "a single-file esbuild bundle exports detroitSpec and stamps the package.json version". Set a 30 second timeout on the test.
    - _Requirements: 17.6, 17.7, 17.8_

  - [x] 16.7 Re-run the final commands and report their output
    - Run `npm run build` and check it exits 0 and writes `.js` and `.d.ts` files under `packages/sources/dist`, plus `dist/sources/detroit.json` and `dist/package.json`.
    - Run `npm test` and report the pass count and exit code. Confirm no test made a live call and that `test/bundle.test.ts` and the new scan test ran.
    - Run `npm run census` and report the JSON and the line that says whether the `returnCountOnly` total equals the census `total`. Confirm `version` is `0.1.0`.
    - Run `npm run lookup -- "2 Woodward Ave, Detroit, MI 48226"` and report the result. Expected: `state` is `answer`, and, if the Detroit records are unchanged since 12 November 2026, `class` is `unknown` and `recordCount` is 3.
    - Run `npm pack -w @aavi/sources`, report the tarball name, and list it with `tar -tzf <tarball>`. Confirm it holds `dist` and `sources`, each with at least one file, that it holds `dist/sources/detroit.json`, and that no entry contains `record-fixtures`. Delete the tarball afterwards.
    - Confirm no temporary bundle folder is left under the system temp folder.
    - Report the credits used for this run if that information is available. If it is not available, say so.
    - If any output differs from what the requirements expect, report the difference and stop. Do not change an expected value to match.
    - _Requirements: 1.8, 1.10, 1.11, 12.10, 13.1, 16.1, 16.2, 16.4, 16.5, 16.7, 17.2, 17.8_

## Notes

- Every sub-task is required. There are no optional tasks.
- Each task references specific requirements for traceability.
- Property tests validate the 22 correctness properties in the design. Unit tests check examples, boundaries, scans and script wiring.
- Tasks 2.6, 3.4, 4.6, 5.5, 7.3, 7.6, 8.3, 9.3, 12.2, 12.6, 15.4, 15.5 and 15.9 add to a file that an earlier task created. They sit in later waves for that reason.
- Group 15 holds the review fixes. Tasks 1 to 14 keep their status. Task 14.1 is re-run in full by task 15.10 after the fixes.
- The `npm run lookup` and `npm run sample` commands at the repository root forward to the package scripts, so the arguments after `--` reach the script.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["2.1", "2.2", "2.3", "4.1", "5.2"] },
    { "id": 3, "tasks": ["2.4", "3.1", "4.2", "4.5", "5.1"] },
    { "id": 4, "tasks": ["2.5", "3.2", "3.3", "3.5", "4.3", "4.6", "4.8", "5.3", "5.4", "6.1", "6.2"] },
    { "id": 5, "tasks": ["3.4", "4.4", "4.7", "5.5", "7.1", "8.1", "9.1"] },
    { "id": 6, "tasks": ["7.2", "7.3", "7.4", "7.5", "8.2", "9.2"] },
    { "id": 7, "tasks": ["2.6", "7.6", "8.3", "9.3", "10.1", "10.2", "10.3"] },
    { "id": 8, "tasks": ["11.1"] },
    { "id": 9, "tasks": ["11.2"] },
    { "id": 10, "tasks": ["12.1", "12.3", "12.4", "12.5", "12.6", "12.7", "12.8", "12.9", "12.10", "12.11"] },
    { "id": 11, "tasks": ["12.2"] },
    { "id": 12, "tasks": ["14.1"] },
    { "id": 13, "tasks": ["15.1", "15.6", "15.8"] },
    { "id": 14, "tasks": ["15.2", "15.9"] },
    { "id": 15, "tasks": ["15.3", "15.4", "15.5", "15.7"] },
    { "id": 16, "tasks": ["15.10"] },
    { "id": 17, "tasks": ["16.1", "16.2", "16.4"] },
    { "id": 18, "tasks": ["16.3"] },
    { "id": 19, "tasks": ["16.5", "16.6"] },
    { "id": 20, "tasks": ["16.7"] }
  ]
}
```
