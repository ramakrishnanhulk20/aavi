# Implementation Plan: M8 Fixes

## Overview

This plan closes the sixteen findings in `requirements.md` using the names and files in `design.md`. The language is TypeScript (strict, ES modules, Node 22 or newer), tested with vitest and fast-check.

Every fix has two sub-tasks. The first writes the tests and runs them against the unfixed code. They must fail, and the failure must be seen and noted. The second makes the fix and re-runs the same tests until they pass. The tests are red between those two waves. That is intended. Property tests are required by the workspace rules, so none of these tasks is marked optional.

Three rules hold across the plan:

- Every task has a `Files:` line naming the files it writes. No two tasks in one wave write the same file. When two tasks need one file, they sit in different waves.
- Task 5 stops after it lists the lead-word hits. No Spec file changes until the Owner replies. Because the Spec files change in waves 2, 3 and 6, every wave after the stop waits for that reply.
- The agent never fills in a `fieldsHash` value. Task 1.2 writes a schema-valid placeholder of 64 zeros, which is not a fingerprint and never matches a live source. Until the Owner replaces all ten (task 23.1), every live lookup ends in `source-changed`. That is the safe result.

Nothing under `docs/security/` changes (Requirement 16.6). Before any web test runs against engine changes, build the engine so `apps/web` sees the new types: `npm run build -w packages/sources`.

## Tasks

- [x] 1. Shared types and Spec schema (groundwork for fixes 1, 3 and 4)
  - [x] 1.1 Write the schema tests and confirm they fail
    - **Property 4: `fieldsHash` schema acceptance matches its exact shape.** Any string is accepted if and only if it is 64 lowercase hex characters.
    - **Validates: Requirements 1.4**
    - **Property 10: `fractionField` and `unitField` follow the same identifier rule as other declared fields.**
    - **Validates: Requirements 3.1**
    - Run both files on the current code and note that they fail.
    - Files: `packages/sources/test/spec.fieldsHash.property.test.ts`, `packages/sources/test/spec.fractionUnit.property.test.ts`
    - _Requirements: 1.4, 3.1_

  - [x] 1.2 Add the shared type and schema changes
    - In `types.ts`: add `fieldsHash`, `fractionField?` and `unitField?` to `SourceSpec`. Add `'source-changed'` to `NonAnswerState`. Widen `SideRecord['class']` to `Class | null`.
    - In `spec.ts`: require `fieldsHash` as `/^[0-9a-f]{64}$/`. Accept `fractionField` and `unitField` with `checkIdentifier`. Add both to `OPTIONAL_FIELDS` and to the duplicate-field check.
    - Add `"fieldsHash": "000...0"` (64 zeros) to each of the ten Spec files. This is a placeholder so the schema passes. Do not compute or guess a real value.
    - Re-run 1.1 until it passes.
    - Files: `packages/sources/src/types.ts`, `packages/sources/src/spec.ts`, `packages/sources/sources/akron.json`, `packages/sources/sources/dallas.json`, `packages/sources/sources/dc.json`, `packages/sources/sources/denver.json`, `packages/sources/sources/detroit.json`, `packages/sources/sources/norfolk.json`, `packages/sources/sources/nys.json`, `packages/sources/sources/philadelphia.json`, `packages/sources/sources/pittsburgh.json`, `packages/sources/sources/stlouis.json`
    - _Requirements: 1.4, 1.10, 3.1, 4.1, 16.3_

- [x] 2. Field fingerprint function, ArcGIS codes and cache (fix 1, C14)
  - [x] 2.1 Write the fingerprint tests and confirm they fail
    - **Property 1: Fingerprint is order-independent and deterministic.**
    - **Validates: Requirements 1.1**
    - **Property 2: Fingerprint changes if and only if the field set changes.**
    - **Validates: Requirements 1.1, 1.6**
    - **Property 3: ArcGIS coded-value codes are captured and sorted when published.**
    - **Validates: Requirements 1.3**
    - **Property 7: The field-list cache serves one read per 15-minute window.** Use an injected clock. A failed read is never cached.
    - **Validates: Requirements 1.7**
    - Files: `packages/sources/test/feed.fieldFingerprint.property.test.ts`, `packages/sources/test/dialect.arcgis.codedValues.property.test.ts`, `packages/sources/test/feed.fieldListCache.property.test.ts`
    - _Requirements: 1.1, 1.2, 1.3, 1.7_

  - [x] 2.2 Implement the fingerprint, the code capture and the cache
    - In `feed.ts`: add `codes?` to `FieldInfo`. Export `fieldFingerprint(fields)`, `fingerprintFields(spec)` (part fields, address, house number, fraction, unit, city, ZIP and row-date fields) and `cachedFieldList(spec, deps)` with a 15-minute per-process cache keyed by source key.
    - In `dialects/arcgis.ts`: make `readFieldList` read `domain.codedValues` and attach sorted string `codes` only when the domain is a coded-value domain.
    - Files: `packages/sources/src/feed.ts`, `packages/sources/src/dialects/arcgis.ts`
    - _Requirements: 1.1, 1.2, 1.3, 1.7_

- [x] 3. Source-changed in lookup, sample and combine (fix 1, C3, C14)
  - [x] 3.1 Write the source-changed tests and confirm they fail
    - **Property 5: A failed field-list read never answers and never carries a class.**
    - **Validates: Requirements 1.8**
    - **Property 6: A fingerprint mismatch gives `source-changed` with no class.** Include one case that renames a material field, one that changes a field type and one that changes one coded value, for both `lookupAtMatch` and `checkSample`.
    - **Validates: Requirements 1.9, 1.10, 1.15**
    - **Property 8: `combine` resolves `source-changed` only when it is the sole non-definite kind.** Extend the existing combiner test. Include the check that `combine` never returns a class when any result is non-definite.
    - **Validates: Requirements 1.11, 1.12, 1.15**
    - Files: `packages/sources/test/route.fieldListFailure.property.test.ts`, `packages/sources/test/route.sourceChanged.property.test.ts`, `packages/sources/test/route.combiner.property.test.ts`, `packages/sources/test/sample.sourceChanged.test.ts`
    - _Requirements: 1.8, 1.9, 1.10, 1.11, 1.12, 1.15_

  - [x] 3.2 Add the field check to `lookupAtMatch`, `checkSample` and `combine`
    - Both functions call `cachedFieldList` first. A failed read gives `source-unavailable`. A hash mismatch gives `source-changed`. Neither carries a class.
    - Change the loop in `combine` as the design describes: `unconfirmed` first, then `source-changed` only when it is the sole non-definite kind, then `source-unavailable`.
    - Files: `packages/sources/src/route.ts`, `packages/sources/src/sample.ts`
    - _Requirements: 1.7, 1.8, 1.9, 1.11, 1.12_

- [x] 4. Fingerprint command, gate check and engine version (fix 1)
  - [x] 4.1 Write the command, gate and version tests and confirm they fail
    - One scripted-fetch example: `fingerprint` prints only the hash for a source key, and prints `error: <kind>` on failure, never a field name or raw value.
    - One gate example: a live hash that differs from `fieldsHash` fails the gate with `fields-changed` and prints both hashes.
    - One test that the engine package version is `0.11.0`.
    - Files: `packages/sources/test/fingerprint.test.ts`, `packages/sources/test/gate.fieldsHash.test.ts`, `packages/sources/test/package.version.test.ts`
    - _Requirements: 1.5, 1.6, 1.14_

  - [x] 4.2 Add the fingerprint script, the gate check and the version bump
    - New `scripts/fingerprint.ts`, same shape as `scripts/census.ts`. Wire `npm run fingerprint -- <key>` at the repo root and in the package.
    - In `scripts/gate.ts`: read the live field list before the counts, print `fields sha256 live:` and `fields sha256 spec:`, and fail with the new kind `fields-changed` on a mismatch.
    - Set the package version to `0.11.0` and update the lockfile entry for the workspace.
    - Files: `packages/sources/scripts/fingerprint.ts`, `packages/sources/scripts/gate.ts`, `packages/sources/package.json`, `package.json`, `package-lock.json`
    - _Requirements: 1.5, 1.6, 1.14_

- [x] 5. Class-map hits for lead words: list them, then stop (fix 2, C2)
  - [x] 5.1 Write the lead-word tests and the hit listing
    - Write the Lead_Word_Predicate and the Spec test over every Class_Map key in all ten Specs, official and raise-only. The Exception_List starts empty.
    - **Property 9: The lead-word predicate matches exactly the stated token rule.**
    - **Validates: Requirements 2.1, 2.2**
    - Run the Spec test on the current Specs. It must fail, and the failure must show the known nys hits: `customer_sl_material` "Copper/Lead", "PB", "Galvanized/Lead?", "GSLRR", "Galavnized", "Galavanized", "PEX to GIP", and the utility side "Iron Calvanized & Copper".
    - Write the full listing in the chat. Give source, field, key, current class, proposed class and reason for every hit.
    - In the same chat message, ask the Owner to confirm that `PROPERTYFRACTION` and `PROPERTYUNIT` exist on the live Pittsburgh table (needed by task 6.3).
    - Files: `packages/sources/test/leadWordPredicate.property.test.ts`, `packages/sources/test/specs.leadWordHits.test.ts`
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.7, 3.6_

  - [x] 5.2 STOP: wait for the Owner's reply
    - Do nothing in this task except wait. No Spec file changes until the Owner replies with the Exception_List, the class changes and the Pittsburgh column confirmation.
    - Do not start any later wave until the reply arrives.
    - Files: none
    - _Requirements: 2.3, 2.6_

  - [x] 5.3 Apply the Owner's reply
    - Fill the Exception_List in `specs.leadWordHits.test.ts` with exactly the keys the Owner approved. Make exactly the class changes the Owner listed, in the Spec files the Owner names (expected: `nys.json`). Change nothing else.
    - Re-run the Spec test until it passes.
    - Files: `packages/sources/sources/nys.json`, `packages/sources/test/specs.leadWordHits.test.ts`
    - _Requirements: 2.3, 2.6_

- [x] 6. Pittsburgh fractions and units (fix 3, C7)
  - [x] 6.1 Write the fraction and unit tests and confirm they fail
    - **Property 11: Row address with a fraction inserts it between the number and the street.**
    - **Validates: Requirements 3.3**
    - **Property 12: A non-blank unit value takes a row out of contention.**
    - **Validates: Requirements 3.4**
    - One example with a synthetic split-pattern Spec: a parcel with a fraction in its house number never answers for the plain house number, and a row with a unit never answers.
    - Files: `packages/sources/test/address.rowaddress.fraction.property.test.ts`, `packages/sources/test/confirm.unitPresent.property.test.ts`, `packages/sources/test/lookup.fractionUnit.test.ts`
    - _Requirements: 3.3, 3.4, 3.5_

  - [x] 6.2 Add fraction and unit handling
    - `address.ts`: put the fraction between number and street when it is not blank.
    - `confirm.ts`: add the verdict `unconfirmed-unit-present` for a row with a non-blank unit, so the row lands in `unconfirmed` and never in `kept`.
    - `where.ts` and `feed.ts`: include the two fields in the candidate field list.
    - Files: `packages/sources/src/address.ts`, `packages/sources/src/where.ts`, `packages/sources/src/confirm.ts`, `packages/sources/src/feed.ts`
    - _Requirements: 3.3, 3.4_

  - [x] 6.3 Set the Pittsburgh columns (needs the Owner's confirmation from task 5)
    - Only after the Owner has confirmed both live columns exist, set `fractionField` to `PROPERTYFRACTION` and `unitField` to `PROPERTYUNIT`. Record the confirmation in the commit-free notes of the final report.
    - If the Owner has not confirmed, leave the file alone and say so in the final report.
    - Files: `packages/sources/sources/pittsburgh.json`
    - _Requirements: 3.2, 3.6_

  - [x] 6.4 Request and use the fraction and unit columns in the CKAN dialect
    - Why: `addressAtUrl` in `dialects/ckan.ts` (about lines 170 to 174) builds its column list from `addressField`, `houseNumberField` and `zipField` only. `column()` (about lines 33 to 43) leaves `fractionField` and `unitField` out of the address-table check. On Pittsburgh the unit and fraction columns are therefore never requested, so a unit row would be read as blank and kept. That breaks Requirement 3.
    - Write the test first, in `dialect.ckan.fractionUnit.test.ts`, using a recorded-style scripted fetch as the other CKAN tests do. Run it on the current code and note that it fails. It must show two things: the request selects `PROPERTYFRACTION` and `PROPERTYUNIT` from the address table, and a row with a unit never answers through the CKAN path.
    - Then change `ckan.ts`: add the two fields to the address-table check in `column()` and to the column list in `addressAtUrl`. Re-run the test until it passes.
    - Files: `packages/sources/test/dialect.ckan.fractionUnit.test.ts`, `packages/sources/src/dialects/ckan.ts`
    - _Requirements: 3.2, 3.4, 3.5_

- [x] 7. No-row outcome (fix 5, C42)
  - [x] 7.1 Write the no-row tests and confirm they fail
    - **Property 16: No kept row with an unconfirmed candidate gives "could not confirm," never "no match".**
    - **Validates: Requirements 5.1, 5.2, 5.4**
    - One example with only an unconfirmed row, ending in `could-not-confirm-unique-match`, and one with none, ending in `no-exact-match`.
    - Files: `packages/sources/test/lookup.noRowOutcome.property.test.ts`
    - _Requirements: 5.1, 5.2, 5.3, 5.4_

  - [x] 7.2 Correct the no-row result in `matchAtGeocoded`
    - When no row is kept, return `could-not-confirm-unique-match` if any candidate was unconfirmed, else `no-exact-match`.
    - Files: `packages/sources/src/lookup.ts`
    - _Requirements: 5.1, 5.2_

- [x] 8. Side with no official part shows no class (fix 4, C2)
  - [x] 8.1 Write the null-side tests and confirm they fail
    - **Property 13: A side with no official part always reads a null class.** The raw values stay.
    - **Validates: Requirements 4.1**
    - **Property 14: A null-class side never changes the overall answer.** Include the exhaustive check over every class combination against the result before this fix.
    - **Validates: Requirements 4.2, 4.6**
    - One `checkSample` example with a side of raise-only parts, asserting a null class and the first raw value.
    - Files: `packages/sources/test/classify.nullSide.property.test.ts`, `packages/sources/test/classify.nullSideOverall.test.ts`, `packages/sources/test/sample.nullSide.test.ts`
    - _Requirements: 4.1, 4.2, 4.3, 4.6_

  - [x] 8.2 Return a null class for a side with no official part
    - In `classify.ts`, `sideResult` returns `class: null` when the side has no official part, and keeps its raise-only parts. `classifyRecord` is unchanged.
    - Files: `packages/sources/src/classify.ts`
    - _Requirements: 4.1, 4.2, 4.3_

- [x] 9. Scope check prints match-changing edits (fix 6, C33)
  - [x] 9.1 Write the scope check tests and confirm they fail
    - **Property 17: Scope check flags every match-affecting field change.**
    - **Validates: Requirements 6.1, 6.2, 6.3, 6.4**
    - One example for each of criteria 1 to 4, plus one that class-map changes still print with the toward-non-lead mark.
    - Files: `packages/sources/test/agentScope.matchFieldDiff.property.test.ts`, `packages/sources/test/agentScope.matchFields.test.ts`
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6_

  - [x] 9.2 Add `diffMatchFields` to the scope check
    - Compare part field and role, `locality`, `cityField`, `zipField`, `houseNumberField`, `fractionField`, `unitField`, `exclude`, the endpoint host and `fieldsHash`. Print each change cut to 200 characters, marked "changes which record answers".
    - Files: `packages/sources/scripts/agent-scope.ts`
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5_

- [x] 10. Engine cleanups (fix 7)
  - [x] 10.1 Write the cleanup tests and confirm they fail
    - One test that `census.ts` starts with no byte-order mark. One that the exact EPA query string carries `resultRecordCount=3`.
    - One test that a field-list mismatch does not stop the census job (Requirement 1.13). It may pass already. If so, record that.
    - Files: `packages/sources/test/census.bom.test.ts`, `packages/sources/test/epa.query.test.ts`, `packages/sources/test/census.fieldMismatch.test.ts`
    - _Requirements: 1.13, 7.1, 7.2, 7.3_

  - [x] 10.2 Clean `census.ts` and `epa.ts`
    - Remove the byte-order mark and the repeated comment from `census.ts`. Send `resultRecordCount=3` from `epa.ts`.
    - Files: `packages/sources/src/census.ts`, `packages/sources/src/epa.ts`
    - _Requirements: 7.1, 7.2_

- [x] 11. One cache key per answer (fix 8, C50, C38)
  - [x] 11.1 Write the guard tests and confirm they fail
    - **Property 18: The Guard accepts only the exact documented raw query string per route.**
    - **Validates: Requirements 8.1, 8.2, 8.3, 8.4, 8.5**
    - For each route: a repeated key, a reordered extra key, an encoded variant of the key and a trailing `?`. Each is refused with no upstream call and no Store query recorded.
    - Files: `apps/web/test/guard.exactQuery.property.test.ts`
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6_

  - [x] 11.2 Compare the raw query string in the guard
    - In `guard.ts`, test `url.search` before any parsed form: empty for `count`, empty or `^\?source=<key>$` for `cities`, `^\?source=<key>$` for `check`, with the key checked against the registry.
    - Files: `apps/web/src/guard.ts`
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5_

- [x] 12. Count-refresh limit and one environment reader (fixes 9 and 10, C38, C49, C23)
  - [x] 12.1 Write the limiter and environment tests and confirm they fail
    - **Property 19: The count-refresh label admits at most 6 draws per 60-second window.**
    - **Validates: Requirements 9.2, 9.6**
    - **Property 21: `env.ts`'s reads stay within its four names.** Wrap `process.env` in a Proxy that records every key read, and drive the Site's store client through it.
    - **Validates: Requirements 10.3**
    - One code search that fails when `Redis.fromEnv` appears in `apps/web/src`.
    - Files: `apps/web/test/limits.countRefresh.property.test.ts`, `apps/web/test/env.reads.property.test.ts`, `apps/web/test/limits.noFromEnv.test.ts`
    - _Requirements: 9.2, 9.3, 10.1, 10.2, 10.3, 10.4_

  - [x] 12.2 Add the `count-refresh` label and build the store client from `env.ts`
    - Cap `count-refresh` at 6 per 60 seconds across all clients. Replace `Redis.fromEnv()` with `new Redis({ url: kvRestApiUrl(), token: kvRestApiToken(), enableTelemetry: false })`.
    - Files: `apps/web/src/limits.ts`
    - _Requirements: 9.2, 10.1, 10.2_

- [x] 13. Retry-After, short cache window and time budget helper (fixes 9, 11 and 15 support)
  - [x] 13.1 Write the pipeline tests and confirm they fail
    - One test that a 429 reply carries `Retry-After`.
    - One test that a `cacheOverride` on a route outcome replaces the route's default `Cache-Control`.
    - **Property 22 (helper part): A route's own time budget yields a non-answer with no class.** Fake timers: work slower than the budget gives `timed-out`, faster work gives its own result.
    - **Validates: Requirements 11.1, 11.2, 11.3, 11.4**
    - Files: `apps/web/test/pipeline.retryAfter.test.ts`, `apps/web/test/pipeline.cacheOverride.test.ts`, `apps/web/test/budget.property.test.ts`
    - _Requirements: 9.5, 11.1, 15.4_

  - [x] 13.2 Add `Retry-After`, `cacheOverride` and `withBudget`
    - `response.ts`: `tooManyRequests(retryAfterSeconds)` sets `Retry-After`. `pipeline.ts`: pass the limiter window, and honour `HandlerOutcome.cacheOverride`. New `budget.ts` exports `withBudget`.
    - Files: `apps/web/src/pipeline.ts`, `apps/web/src/response.ts`, `apps/web/src/budget.ts`
    - _Requirements: 9.5, 11.1, 15.4_

- [x] 14. Sharp drops and link parsing on the cities page (fixes 14 and 15, C15, C26)
  - [x] 14.1 Write the drop and link tests and confirm they fail
    - **Property 26: `countDrops` lists exactly the days that fell more than 10% from the nearest earlier ok day.**
    - **Validates: Requirements 14.1, 14.2, 14.3, 14.4**
    - **Property 27: `publisherPage` is always the parsed href of a valid https URL.**
    - **Validates: Requirements 15.3**
    - Examples in the existing `cities.test.ts` and `routes.cities.test.ts`: a drop of 11 percent, one of 10 percent, a day after a non-ok day, a first day, a zero previous day, and the capped days and exact keys (Requirement 14.5).
    - Files: `apps/web/test/cities.countDrops.property.test.ts`, `apps/web/test/cities.publisherPage.property.test.ts`, `apps/web/test/cities.test.ts`, `apps/web/test/routes.cities.test.ts`
    - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 15.3_

  - [x] 14.2 Add `countDrops` and the parsed `publisherPage`
    - Add `countDrops(days)` and the `countDrops` field to each city entry, over the same capped days. Return `new URL(spec.publisherPage).href` as `publisherPage`.
    - Files: `apps/web/src/cities.ts`
    - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.5, 15.3_

- [x] 15. Lookup route (fixes 4, 11 and 15)
  - [x] 15.1 Write the lookup route tests and confirm they fail
    - **Property 15 (lookup part): A null side class serializes as JSON null in both route bodies.**
    - **Validates: Requirements 4.4**
    - Exact-key assertion for the `source-changed` reply with no class and no error text. A 429 assertion with `Retry-After`. A route-file test for `maxDuration` equal to 60.
    - Files: `apps/web/test/routes.lookup.sideNull.property.test.ts`, `apps/web/test/routes.lookup.sourceChanged.test.ts`, `apps/web/test/routes.lookup.maxDuration.test.ts`
    - _Requirements: 4.4, 11.5, 15.1, 15.4, 15.5_

  - [x] 15.2 Update the lookup route
    - Carry a null side class. Add `source-changed` to the named non-answer cases. Export `maxDuration = 60`.
    - Files: `apps/web/app/api/lookup/route.ts`
    - _Requirements: 4.4, 11.5, 15.1_

- [x] 16. Check route (fixes 4, 11 and 15)
  - [x] 16.1 Write the check route tests and confirm they fail
    - **Property 15 (check part): A null side class serializes as JSON null in both route bodies.**
    - **Validates: Requirements 4.5**
    - Exact-key assertion for the `source-changed` reply. A slow `checkSample` with fake timers that ends in `source-unavailable` at 25 seconds. A 429 assertion with `Retry-After`. A `maxDuration` test equal to 60.
    - Files: `apps/web/test/routes.check.sideNull.property.test.ts`, `apps/web/test/routes.check.sourceChanged.test.ts`, `apps/web/test/routes.check.budget.test.ts`, `apps/web/test/routes.check.maxDuration.test.ts`
    - _Requirements: 4.5, 11.1, 11.2, 11.5, 15.2, 15.4, 15.5_

  - [x] 16.2 Update the check route
    - Carry a null side class. Return `{ state: 'source-changed' }` when `checkSample` says so, not `source-unavailable`. Race `checkSample` against 25 seconds with `withBudget`. Export `maxDuration = 60`.
    - Files: `apps/web/app/api/check/route.ts`
    - _Requirements: 4.5, 11.1, 11.2, 11.5, 15.2_

- [x] 17. Count route (fixes 9 and 11, C38, C21)
  - [x] 17.1 Write the count route tests and confirm they fail
    - **Property 20: Concurrent count requests share one upstream call.** One example with 100 concurrent requests and one census call.
    - **Validates: Requirements 9.4**
    - A seventh draw within 60 seconds is refused with no census call. A failed refresh carries `s-maxage=30`. A slow upstream with fake timers ends in `source-unavailable`. A 429 assertion with `Retry-After`.
    - Files: `apps/web/test/routes.count.inFlight.property.test.ts`, `apps/web/test/routes.count.refreshLimit.test.ts`, `apps/web/test/routes.count.budget.test.ts`
    - _Requirements: 9.1, 9.3, 9.4, 9.5, 9.6, 9.7, 11.3, 15.4_

  - [x] 17.2 Update the count route
    - Draw from `count-refresh` before the census call. Share one in-flight promise per instance. Use `cacheOverride` for a failed or refused refresh. Apply a 20-second budget with `withBudget`. The census call still counts against the `detroit` cap.
    - Files: `apps/web/app/api/count/route.ts`
    - _Requirements: 9.1, 9.3, 9.4, 9.5, 9.6, 11.3_

- [x] 18. Cities route (fix 11, C21)
  - [x] 18.1 Write the cities route tests and confirm they fail
    - A slow Store read with fake timers ends in the route's unavailable state with no class. A 429 assertion with `Retry-After`.
    - Files: `apps/web/test/routes.cities.budget.test.ts`
    - _Requirements: 11.4, 11.6, 15.4_

  - [x] 18.2 Apply a time budget to the cities route
    - Wrap `readStoreRows` with `withBudget` at 8 seconds.
    - Files: `apps/web/app/api/cities/route.ts`
    - _Requirements: 11.4_

- [x] 19. Prove_Live checks content (fix 12, C49)
  - [x] 19.1 Write the Prove_Live tests and confirm they fail
    - **Property 23: Prove_Live's key-set check rejects any missing or extra key.**
    - **Validates: Requirements 12.1, 12.5**
    - **Property 24: Prove_Live's confirm check requires the matched address to equal the confirmed choice.**
    - **Validates: Requirements 12.2**
    - **Property 25: Prove_Live's type check rejects a wrong-typed count field.**
    - **Validates: Requirements 12.6**
    - Extend `proveLive.test.ts` with a wrong class, an extra key, a missing key, a differing `matchedAddress` and a wrong type, each failing the run.
    - Add a Norfolk City Hall case to `proveLive.test.ts`: the lookup, the confirm step, a matching address, source `norfolk` and class `non-lead` pass. A wrong source, a wrong class or a `matchedAddress` that differs from the choice each fail the run.
    - Files: `apps/web/test/proveLive.test.ts`, `apps/web/test/proveLive.keySet.property.test.ts`, `apps/web/test/proveLive.confirm.property.test.ts`, `apps/web/test/proveLive.types.property.test.ts`
    - _Requirements: 12.1, 12.2, 12.5, 12.6, 12.7, 12.8_

  - [x] 19.2 Tighten `prove-live.ts` and pin the demo classes
    - Check that `matchedAddress` equals the confirmed choice, the exact keys of every city entry (including `countDrops`), and the types of `source`, `name` and `askedAt`.
    - Pin a class for each demo building: Detroit demo lead, St. Louis City Hall, Buffalo City Hall and Norfolk City Hall non-lead. For any building not yet pinned, read it live once through the existing lookup script, and pin the class found. Public or commercial buildings only.
    - Add a Norfolk City Hall lookup, by its street address in the Building list, with the confirm step. Check that `matchedAddress` equals the confirmed choice, that `source` is `norfolk` and that `class` is `non-lead`.
    - Files: `apps/web/scripts/prove-live.ts`
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.8_

- [x] 20. Nothing in the future reaches the Store (fix 13, C48)
  - [x] 20.1 Write the Store and census row tests and confirm they fail
    - `schema.test.ts`: the Time_Rule_Function takes the current time as an argument, holds the time rules, and the trigger calls it with the real time and refuses a day after today in UTC.
    - `censusRow.test.ts` and `censusRow.property.test.ts`: a row dated tomorrow, today and before the first census, using the same UTC day comparison.
    - `migrate.test.ts`: `db/migrate.mjs` exits non-zero with a named reason when `DATABASE_OWNER_URL` is not set.
    - Files: `apps/web/test/schema.test.ts`, `apps/web/test/migrate.test.ts`, `packages/sources/test/censusRow.test.ts`, `packages/sources/test/censusRow.property.test.ts`
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.6, 13.7, 13.8_

  - [x] 20.2 Add the time rule function, the migration script and the day rule
    - `schema.sql`: one Time_Rule_Function and a trigger that calls it. `censusRow.ts`: the same UTC day rule. New `db/migrate.mjs`: apply `schema.sql` with `DATABASE_OWNER_URL`, change no roles or rows. `db/attack.mjs`: call the function with a time just before midnight and prove tomorrow's row is refused.
    - Files: `apps/web/db/schema.sql`, `apps/web/db/migrate.mjs`, `apps/web/db/attack.mjs`, `packages/sources/src/censusRow.ts`
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7_

- [x] 21. Repair existing tests that the new checks break
  - [x] 21.1 Update existing engine tests
    - Build the engine and run its suite. Edit only pre-existing test files that fail because fixture Specs lack `fieldsHash` or because fake fetches do not serve a field list. Do not weaken any assertion. Do not touch a file written by another task in this plan.
    - Files: existing files under `packages/sources/test/` that fail (for example `lookup.test.ts`, `gate.test.ts`, `confirm.rowPasses.test.ts`, `cities.replay.test.ts`)
    - _Requirements: 1.4, 1.7, 1.9, 16.5_

  - [x] 21.2 Update existing web tests
    - Run the web suite against the built engine. Edit only pre-existing test files that fail because of the new response shape (null side class, `countDrops`, `Retry-After`, `source-changed`). Do not weaken any assertion. Do not touch a file written by another task in this plan.
    - Files: existing files under `apps/web/test/` that fail (for example `routes.lookup.test.ts`, `routes.check.test.ts`, `routes.count.test.ts`)
    - _Requirements: 4.4, 4.5, 14.1, 15.4, 16.5_

- [x] 22. Checkpoint: ensure all tests pass
  - Run the engine and web suites. Ensure all tests pass, ask the user if questions arise.
  - Files: none
  - _Requirements: 16.5_

- [ ] 23. OWNER STEPS (the agent does not run these, except 23.2)
  - [x] 23.1 OWNER: paste the ten fingerprints
    - For each of the ten source keys (`akron`, `dallas`, `dc`, `denver`, `detroit`, `norfolk`, `nys`, `philadelphia`, `pittsburgh`, `stlouis`), run `npm run fingerprint -- <key>` and paste the printed value into that Spec's `fieldsHash`, replacing the 64-zero placeholder. The agent does not do this.
    - Files: `packages/sources/sources/akron.json`, `packages/sources/sources/dallas.json`, `packages/sources/sources/dc.json`, `packages/sources/sources/denver.json`, `packages/sources/sources/detroit.json`, `packages/sources/sources/norfolk.json`, `packages/sources/sources/nys.json`, `packages/sources/sources/philadelphia.json`, `packages/sources/sources/pittsburgh.json`, `packages/sources/sources/stlouis.json`
    - _Requirements: 1.5, 16.2, 16.3_

  - [x] 23.2 AGENT, after 23.1: re-run the tests
    - Rebuild the engine and re-run the engine and web suites. Report any failure. Change no `fieldsHash` value.
    - Files: none
    - _Requirements: 16.2, 16.5_

  - [~] 23.3 OWNER: run `npm run prove`
    - Files: none (the Owner runs the command)
    - _Requirements: 16.4_

  - [~] 23.4 OWNER: run `npm run accuracy -- --all 20`
    - Files: none (the Owner runs the command)
    - _Requirements: 16.4_

  - [~] 23.5 OWNER: run `db/migrate.mjs`, then `db/attack.mjs`
    - Run the migration first, with `DATABASE_OWNER_URL` set. Run the attack script only after the migration succeeds.
    - Files: none (the Owner runs the commands)
    - _Requirements: 13.5, 13.6, 16.4_

  - [~] 23.6 OWNER: deploy
    - Files: none (the Owner deploys)
    - _Requirements: 16.4_

  - [~] 23.7 OWNER: run `npm run prove:live` against the deployed site
    - If the St. Louis or Buffalo pinned class differs from the live record, the Owner corrects the pinned value in `apps/web/scripts/prove-live.ts` and re-runs.
    - Files: none (the Owner runs the command)
    - _Requirements: 12.3, 12.4, 16.4_

- [x] 24. Prove_Live corrections found on the deployed site (fix 12, C11, C2)
  - [x] 24.1 Write tests and confirm they fail
    - Cases, run against the current `prove-live.ts` so the failures are seen and noted:
    - (a) For every building, a direct answer (no choice list, no confirm step) is accepted when it has the exact answer keys, the right source, the pinned class, and a `matchedAddress` equal to the line Census matched.
    - (b) A confirm-address whose single choice holds the building's check word, followed by the confirmed answer, is also accepted, with `matchedAddress` equal to the confirmed choice.
    - (c) A wrong pinned class still fails, on both paths.
    - (d) A wrong `matchedAddress` still fails, on both paths.
    - (e) A part whose class is null is accepted in the Check our work step. The row's class must still be one of the four class words. A missing or non-word row class fails.
    - Put the cases in `proveLive.test.ts`. Add `proveLive.directAnswer.test.ts` only if the first file becomes too large to read.
    - Use public buildings only. Norfolk City Hall is named by its name, never by street address.
    - Files: `apps/web/test/proveLive.test.ts`, `apps/web/test/proveLive.directAnswer.test.ts` (only if needed)
    - _Requirements: 12.2, 12.3, 12.7, 12.8, 12.9_

  - [x] 24.2 Fix `prove-live.ts` and make the tests pass
    - Accept a direct answer, or a confirm-address with a single choice (check word, then confirmed answer), for every building including Norfolk City Hall. Keep requiring the exact answer keys, the source, the pinned class, and a `matchedAddress` equal to the line Census matched.
    - In the Check our work step, accept null for a part's class and keep requiring one of the four class words for the row's class.
    - Reason: Census matches the Norfolk City Hall line exactly, so the site correctly answers directly (C11). Raise-only parts carry null by design (C2).
    - Change only `prove-live.ts` and its tests.
    - Files: `apps/web/scripts/prove-live.ts`
    - _Requirements: 12.2, 12.3, 12.8, 12.9_

- [x] 25. Export the fingerprint functions and bump to 0.11.1 (fix 1, C14)
  - [x] 25.1 Write the export test and confirm it fails
    - One test file with three checks. The source entry (`src/index.ts`) exports `fieldFingerprint` and `fingerprintFields` as functions. The built entry, resolved through the `exports` map in `package.json`, exports the same two functions. The `FieldInfo` type is importable from the package entry (a type-level check that `tsc` compiles).
    - Run it on the current code and note that it fails. Do not change any version pin in this task. The pins move only in 25.2.
    - Files: `packages/sources/test/index.fingerprintExports.test.ts` (new)
    - _Requirements: 1.14_

  - [x] 25.2 Export the functions and bump the version
    - Reason: the Crew App must use the same fingerprint as the Site, and the packed package has neither function today.
    - Grep for `0.11.0` first, excluding `node_modules`. Change every pin that is not a `.kiro` document.
    - In `src/index.ts`, export `fieldFingerprint` and `fingerprintFields`, and export the `FieldInfo` type if it is not already exported.
    - Set `@aavi/sources` to `0.11.1` in the engine `package.json`, in both lockfile entries (the `packages/sources` entry and the `apps/web` dependency line), and in the `apps/web/package.json` pin. Update the version in every existing test that pins it, including the test names and messages that say 0.11.0.
    - Build the engine, then run the engine and web test suites and `tsc` in both workspaces. Report the test counts for each. All must pass, including 25.1.
    - Files: `packages/sources/src/index.ts`, `packages/sources/package.json`, `package-lock.json`, `apps/web/package.json`, `packages/sources/test/package.test.ts`, `packages/sources/test/bundle.test.ts`, `packages/sources/test/census.test.ts`, `packages/sources/test/census.property.test.ts`, `packages/sources/test/package.version.test.ts`
    - _Requirements: 1.14_

- [x] 26. Accept coded values in fields lines and bump to 0.11.2 (fix 1, C14, C48)
  - [x] 26.1 Write the tests and confirm they fail
    - Read the existing caps in `censusRow.ts` first and use the same count and length caps for `codes` as for names.
    - Cases for `parseFieldsLine`: a field entry `{ name, type, codes? }` with `codes` a sorted array of strings is accepted. A `codes` value that is not an array of strings is refused: null, a number, an array holding a non-string, an object. A `codes` array over the count cap is refused. A code string over the length cap is refused. The stored row is unchanged, with `field_count` and `fields_hash` only and no codes stored. A field entry with any other unknown key is still refused.
    - The property file checks that a fields line is accepted exactly when each entry has the keys `name` and `type`, plus optionally `codes` as an array of strings within the caps, and that the stored row never holds a code. It has no number in the design's property list.
    - Run both files on the current code and note that they fail.
    - Files: `packages/sources/test/censusRow.fieldsCodes.test.ts` (new), `packages/sources/test/censusRow.fieldsCodes.property.test.ts` (new)
    - _Requirements: 1.16, 1.17_

  - [x] 26.2 Accept codes and bump the version
    - Reason: the Crew App 0.5.0 writes `codes` on each field entry (ArcGIS coded values, which the fingerprint covers), and the census push refused four real lines on 2 December.
    - In `censusRow.ts`, `parseFieldsLine` accepts `codes` as an optional array of strings on each field entry, with the same caps as names, and refuses anything else. The stored row is unchanged.
    - Grep for `0.11.1` first, excluding `node_modules` and `.kiro`. Set `@aavi/sources` to `0.11.2` in the engine `package.json`, in both lockfile entries (the `packages/sources` entry and the `apps/web` dependency line) and in the `apps/web/package.json` pin. Update every existing test that pins `0.11.1`, including test names and messages. Expect `packages/sources/test/package.test.ts`, `bundle.test.ts`, `census.test.ts`, `census.property.test.ts` and `package.version.test.ts`, and add any other file the grep finds.
    - Build the engine, then run the engine and web test suites and `tsc` in both workspaces. Report the test counts for each. All must pass, including 26.1.
    - Files: `packages/sources/src/censusRow.ts`, `packages/sources/package.json`, `package-lock.json`, `apps/web/package.json`, `packages/sources/test/package.test.ts`, `packages/sources/test/bundle.test.ts`, `packages/sources/test/census.test.ts`, `packages/sources/test/census.property.test.ts`, `packages/sources/test/package.version.test.ts`
    - _Requirements: 1.14, 1.16, 1.17_

## Notes

- Each fix's first sub-task writes tests that must be seen failing on the unfixed code. The second makes them pass (Requirement 16.5).
- Sub-tasks that bundle several properties name each property and its requirements inside the sub-task.
- Wave 1 is the stop for the Owner. Waves 2 and later wait for the reply.
- `fieldsHash` placeholders are 64 zeros. They are not fingerprints, and only the Owner replaces them.
- Run the engine build before web tests: `npm run build -w packages/sources`.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "2.1", "3.1", "4.1", "5.1", "6.1", "7.1", "8.1", "9.1", "10.1", "11.1", "12.1", "13.1", "14.1", "15.1", "16.1", "17.1", "18.1", "19.1", "20.1"] },
    { "id": 1, "tasks": ["5.2"] },
    { "id": 2, "tasks": ["5.3", "7.2", "10.2", "11.2", "12.2", "13.2", "14.2", "20.2"] },
    { "id": 3, "tasks": ["1.2"] },
    { "id": 4, "tasks": ["2.2", "8.2", "9.2"] },
    { "id": 5, "tasks": ["3.2", "4.2", "6.2"] },
    { "id": 6, "tasks": ["6.3"] },
    { "id": 7, "tasks": ["6.4"] },
    { "id": 8, "tasks": ["15.2", "16.2", "17.2", "18.2", "21.1"] },
    { "id": 9, "tasks": ["19.2", "21.2"] },
    { "id": 10, "tasks": ["22"] },
    { "id": 11, "tasks": ["23.1"] },
    { "id": 12, "tasks": ["23.2"] },
    { "id": 13, "tasks": ["24.1"] },
    { "id": 14, "tasks": ["24.2"] },
    { "id": 15, "tasks": ["25.1"] },
    { "id": 16, "tasks": ["25.2"] },
    { "id": 17, "tasks": ["26.1"] },
    { "id": 18, "tasks": ["26.2"] },
    { "id": 19, "tasks": ["23.3"] },
    { "id": 20, "tasks": ["23.4"] },
    { "id": 21, "tasks": ["23.5"] },
    { "id": 22, "tasks": ["23.6"] },
    { "id": 23, "tasks": ["23.7"] }
  ]
}
```
