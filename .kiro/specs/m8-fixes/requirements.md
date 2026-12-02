# Requirements Document

## Introduction

M8 closes the findings of the backend review that came before the owner's audit. The fixes touch two places: the engine in `packages/sources` (version 0.11.0) and the site in `apps/web`. Each requirement names the invariant from `docs/security/threat-model.md` section C that it upholds. Each requirement also needs at least one test that fails on the code before the fix and passes after it.

Two items are not finished by the agent. Requirement 2 stops after a listing and waits for the owner's reply. Requirement 16 lists owner-run steps, including the ten `fieldsHash` values.

This phase writes requirements only. No implementation starts here.

## Glossary

- **Engine**: The package `packages/sources`, which holds the normalizer, the classifier, the city specs and the lookup code.
- **Site**: The Next.js app in `apps/web`, with its four routes `/api/lookup`, `/api/check`, `/api/count` and `/api/cities`.
- **Spec**: One city's JSON data file in `packages/sources/sources/`.
- **Field_Fingerprint**: The SHA-256 of the sorted list of every field a Spec reads, each entry holding the field's name, type and, where the dialect publishes them, its sorted coded-value codes.
- **Fields_Hash**: The `fieldsHash` property of a Spec, 64 lowercase hex characters, holding the expected Field_Fingerprint.
- **Fingerprint_Command**: The command `npm run fingerprint -- <key>`, which prints a source's live Field_Fingerprint.
- **Gate**: The city gate command that checks a Spec against its live server and writes `.city-gate/report.txt`.
- **Live_Field_List**: The field list of a source as read from the city's server by `queryFieldList`.
- **Field_List_Cache**: The per-process store of Live_Field_List values, one entry per source, valid for 15 minutes.
- **Source_Changed**: A non-answer state meaning the live fields differ from the Spec's Fields_Hash. It carries no class.
- **Source_Unavailable**: The non-answer state for a source that did not give a definite result.
- **Could_Not_Confirm_Unique_Match**: The non-answer state for a lookup where the candidate list cannot prove one home.
- **No_Exact_Match**: The non-answer state for a lookup where every candidate was checked and none matched.
- **Unconfirmed_Row**: A candidate row that cannot be proven to be the typed home, for example a row with a non-blank unit.
- **Definite_Result**: A candidate result that is an exact match or a confirmed absence of a match.
- **Combine**: The function `combine` that merges the results of all candidate sources into one answer.
- **Official_Part**: A Spec part whose field is an official city classification.
- **Raise_Only_Part**: A Spec part whose field is descriptive and may only raise the class.
- **Class_Map**: The map in a Spec part from normalized text to a class.
- **Lead_Word_Predicate**: The one predicate used by the Class_Map test. A key hits when its normalized text contains the word LEAD, the token PB, or any of GALV, GIP or GSLRR, and the key maps to a class milder than lead (for lead words) or milder than galvanized requiring replacement (for galvanized words).
- **Exception_List**: The reviewed list inside the Class_Map test of keys the owner has approved as hits.
- **Scope_Check**: The check that prints every Spec change for an agent pull request (`agent-scope.ts`).
- **Guard**: The request filter in `apps/web/src/guard.ts` that refuses a request before any work.
- **Count_Route**: `/api/count`.
- **Cities_Route**: `/api/cities`.
- **Check_Route**: `/api/check`.
- **Lookup_Route**: `/api/lookup`.
- **Count_Refresh_Label**: The limiter label `count-refresh`.
- **Env_Module**: `apps/web/src/env.ts`, the one place that reads environment variables.
- **Counter_Store**: The shared Redis-compatible store that holds rate-limit counters.
- **Prove_Live**: The command `npm run prove:live` that checks the deployed site.
- **Store**: The hosted Postgres database that holds daily counts.
- **Census_Row_Schema**: The module `censusRow.ts` that checks a census row before it is pushed.
- **Time_Rule_Function**: The one SQL function that holds the row time rules and takes the current time as an argument.
- **Count_Drop**: A day on which a source's lead or unknown count fell by more than 10 percent from the previous day whose row status is ok.
- **Owner**: The person who owns the repository and approves safety decisions.

## Requirements

### Requirement 1: Field fingerprint stops answers on a structural change (C14)

**User Story:** As a family looking up a home, I want the product to stop answering when a city changes its table structure, so that a renamed or recoded field never produces a wrong class.

#### Acceptance Criteria

1. THE Engine SHALL export `fieldFingerprint(fields)` that returns the SHA-256 of the sorted list of entries, each entry holding a field's name, type and, where the dialect publishes them, its sorted coded-value codes.
2. THE Engine SHALL include in the fingerprint input every field the Spec reads: the part fields, the address field, the house number field, the fraction field, the unit field, the city field, the ZIP field and the row-date field.
3. THE `queryFieldList` function SHALL return the coded-value codes of each field where the ArcGIS dialect publishes a coded-value domain.
4. THE Spec schema SHALL require `fieldsHash` as a string of exactly 64 lowercase hex characters.
5. WHEN the Fingerprint_Command runs with a source key, THE Fingerprint_Command SHALL print that source's live Field_Fingerprint.
6. WHEN the Gate runs for a source, THE Gate SHALL print the live Field_Fingerprint beside the Spec's Fields_Hash and SHALL fail when the two differ.
7. WHEN `lookupAtMatch` or `checkSample` needs a source's field list, THE Engine SHALL read the Live_Field_List once per source per process and SHALL reuse the Field_List_Cache entry for 15 minutes.
8. IF reading the Live_Field_List fails, THEN THE Engine SHALL return Source_Unavailable with no class.
9. IF the live Field_Fingerprint differs from the Spec's Fields_Hash, THEN THE Engine SHALL return Source_Changed with no class.
10. THE Engine SHALL list Source_Changed among the named non-answer states that carry no class (C3).
11. WHEN Combine receives results in which Source_Changed is the only kind of non-definite result, THE Combine function SHALL return Source_Changed.
12. WHEN Combine receives results in which any non-definite result is not Source_Changed, THE Combine function SHALL return Source_Unavailable.
13. WHEN the daily census meets a mismatch, THE census job SHALL continue and SHALL leave the flagging to the Crew App.
14. THE Engine package entry SHALL export `fieldFingerprint`, `fingerprintFields` and the `FieldInfo` type, and THE Engine package version SHALL be 0.11.2, so that the Crew App computes the same Field_Fingerprint as the Site from the packed package.
15. THE tests SHALL include a case that renames a material field, one that changes a field type and one that changes one coded value, each ending in Source_Changed, and a property test that Combine never returns a class when any result is non-definite.
16. WHEN a census fields line has field entries of the form `{ name, type, codes? }` where `codes` is an array of strings within the same count and length caps as names, THE Census_Row_Schema SHALL accept the line, and the stored row SHALL keep only `field_count` and `fields_hash`.
17. IF a field entry's `codes` is not an array of strings, or exceeds the count cap, or holds a string over the length cap, or the entry has any other unknown key, THEN THE Census_Row_Schema SHALL refuse the line.

### Requirement 2: Class-map hits for lead words are listed, then the work stops (C2)

**User Story:** As the Owner, I want every class-map key that names lead but maps to a milder class listed for my review, so that I decide each change and exception myself.

#### Acceptance Criteria

1. THE Engine tests SHALL include a Spec test that applies the Lead_Word_Predicate to every Class_Map key, official or raise-only, in all ten Specs.
2. IF a Class_Map key is a hit under the Lead_Word_Predicate and is not on the Exception_List, THEN THE Spec test SHALL fail.
3. THE Exception_List SHALL start empty and SHALL be filled only from the Owner's reply.
4. WHEN the Spec test is written, THE agent SHALL report every hit across the ten Specs in the chat, giving the source, field, key, current class, proposed class and the reason.
5. THE hit listing SHALL include these known hits: nys `customer_sl_material` "Copper/Lead", "PB", "Galvanized/Lead?", "GSLRR", "Galavnized", "Galavanized" and "PEX to GIP", and the nys utility side "Iron Calvanized & Copper".
6. WHEN the hit listing is delivered, THE agent SHALL stop and SHALL change no Spec until the Owner replies with the Exception_List and the changes.
7. THE Spec test SHALL fail on the current Specs before any Spec change, which shows that the test finds the known hits.

### Requirement 3: Pittsburgh addresses with a fraction or a unit never answer for the plain house (C7)

**User Story:** As a family in a house with a plain number, I want a record for a parcel with a fraction in its house number, or for a unit, never shown as my home, so that I am never given another home's class.

#### Acceptance Criteria

1. THE Spec schema SHALL accept optional `fractionField` and `unitField` on a Spec that uses the split address pattern.
2. WHEN the owner confirms that both columns exist on the live Pittsburgh table, THE `pittsburgh.json` Spec SHALL set `fractionField` to `PROPERTYFRACTION` and `unitField` to `PROPERTYUNIT`.
3. WHERE a Spec sets `fractionField`, THE Engine SHALL build the row address from the house number, then the fraction when it is not blank, then the street.
4. WHERE a Spec sets `unitField` and a row's unit is not blank, THE Engine SHALL count that row as an Unconfirmed_Row and SHALL NOT keep the row.
5. THE tests SHALL include a case where a parcel with a fraction in its house number never answers for the plain house number and a case where a row with a unit never answers.
6. THE live column check SHALL be recorded as an Owner-confirmed step before `pittsburgh.json` changes.

### Requirement 4: A side the city does not classify shows no class (C2)

**User Story:** As a family reading a record, I want a side that the city never classified to show only the city's own words, so that the page does not invent a class for it.

#### Acceptance Criteria

1. WHEN every part of a side is a Raise_Only_Part, THE Engine SHALL set that side's class to null and SHALL show that side's raw values as the city wrote them.
2. WHEN a side's class is null, THE Engine SHALL leave the overall answer unchanged from the result before this fix.
3. THE `checkSample` function SHALL apply the same rule.
4. THE Lookup_Route body SHALL carry null for a side with a null class.
5. THE Check_Route body SHALL carry null for a side with a null class.
6. THE tests SHALL include a source whose side has only Raise_Only_Parts and SHALL assert a null class, the raw values and an unchanged overall class, and an exhaustive test that the overall class equals the result before this fix for every class combination.

### Requirement 5: Unconfirmed rows are not a definite absence (C42)

**User Story:** As a family, I want the product to say it could not confirm the match when a possible row was left out, so that a missing answer is never read as "no record exists".

#### Acceptance Criteria

1. IF no row is kept and at least one candidate row was an Unconfirmed_Row, THEN THE Engine SHALL return Could_Not_Confirm_Unique_Match.
2. IF no row is kept and no candidate row was an Unconfirmed_Row, THEN THE Engine SHALL return No_Exact_Match.
3. THE tests SHALL include a case with only an Unconfirmed_Row, which ends in Could_Not_Confirm_Unique_Match, and a case with none, which ends in No_Exact_Match.
4. THE tests SHALL include a property test that over random candidate lists the state is Could_Not_Confirm_Unique_Match exactly when no row is kept and an Unconfirmed_Row exists.

### Requirement 6: The scope check prints every spec change (C33)

**User Story:** As the Owner reviewing an agent pull request, I want every change that could alter which record answers to be printed and marked, so that I can see it before I merge.

#### Acceptance Criteria

1. WHEN a pull request changes a part's field or role, THE Scope_Check SHALL print the change and mark it "changes which record answers".
2. WHEN a pull request changes a Spec's locality, `cityField`, `zipField`, `houseNumberField`, `fractionField`, `unitField` or `exclude`, THE Scope_Check SHALL print the change and mark it "changes which record answers".
3. WHEN a pull request changes the host of a Spec's endpoint, THE Scope_Check SHALL print the change and mark it "changes which record answers".
4. WHEN a pull request changes a Spec's Fields_Hash, THE Scope_Check SHALL print the change and mark it "changes which record answers".
5. THE Scope_Check SHALL keep printing Class_Map changes with changes toward non-lead marked.
6. THE tests SHALL include one case for each property listed in criteria 1 to 4 that fails before the fix and passes after it.

### Requirement 7: Small cleanups in the Engine

**User Story:** As a maintainer, I want leftover noise removed, so that the files are clean before the audit.

#### Acceptance Criteria

1. THE `census.ts` file SHALL contain no byte-order mark and no repeated comment.
2. THE `epa.ts` module SHALL send `resultRecordCount` with the value 3.
3. THE tests SHALL include a test that the exact EPA query string carries `resultRecordCount=3`, and a test that `census.ts` starts with no byte-order mark.

### Requirement 8: One cache key per answer (C50, C38)

**User Story:** As the Owner, I want routes to refuse extra query text before any work, so that random parameters cannot bust the shared cache and load Detroit or the Store.

#### Acceptance Criteria

1. WHEN a request reaches the Count_Route, THE Guard SHALL accept it only when `url.search` is exactly the empty string.
2. WHEN a request reaches the Cities_Route, THE Guard SHALL accept it only when `url.search` is the empty string or exactly `?source=<key>` where the key is a registered source key.
3. WHEN a request reaches the Check_Route, THE Guard SHALL accept it only when `url.search` is exactly `?source=<key>` where the key is a registered source key.
4. IF a request does not meet its route's rule, THEN THE Guard SHALL refuse it before any upstream call or Store query.
5. THE Guard SHALL compare the raw query string and SHALL NOT compare a parsed form.
6. THE tests SHALL include a repeated key, a reordered extra key, an encoded variant of the key and a trailing `?` on each route, each refused with no upstream call and no Store query recorded.

### Requirement 9: The proof number cannot drain Detroit (C38)

**User Story:** As the Owner, I want the proof number to refresh at a bounded rate, so that traffic cannot turn the site against the Detroit server.

#### Acceptance Criteria

1. WHEN the Count_Route needs a refresh, THE Count_Route SHALL draw from the Count_Refresh_Label before the census call.
2. THE limiter SHALL cap the Count_Refresh_Label at 6 draws per 60 seconds across all clients.
3. THE census call SHALL still count against the `detroit` source cap.
4. WHILE a refresh is in flight in one instance, THE Count_Route SHALL give every concurrent request in that instance the same promise.
5. IF a refresh fails, THEN THE Count_Route SHALL reply with `s-maxage=30` and SHALL NOT use the full cache window.
6. IF the Count_Refresh_Label is exhausted, THEN THE Count_Route SHALL return a non-answer and SHALL make no census call.
7. THE tests SHALL include 100 concurrent requests that cause one upstream census call, a seventh draw in 60 seconds that is refused with no upstream call, and a failed refresh that carries `s-maxage=30`.

### Requirement 10: One place reads the environment (C49, C23)

**User Story:** As the Owner, I want the Counter_Store client built only from Env_Module values, so that no hidden variable read and no telemetry setting escapes review.

#### Acceptance Criteria

1. THE Site SHALL build the Counter_Store client as `new Redis({ url: kvRestApiUrl(), token: kvRestApiToken(), enableTelemetry: false })`.
2. THE Site SHALL NOT call `Redis.fromEnv()`.
3. THE tests SHALL wrap `process.env` in a Proxy that records every key read and SHALL assert that the Site reads no variable other than the store URL, the two counter-store settings and the Socrata app token.
4. THE tests SHALL include a code search that fails when `Redis.fromEnv` appears in `apps/web/src`.

### Requirement 11: Every route has a time budget (C21)

**User Story:** As a family, I want a slow upstream to end in a clear non-answer, so that a page never hangs or shows a partial result.

#### Acceptance Criteria

1. WHEN the Check_Route runs, THE Check_Route SHALL race `checkSample` against a 25-second budget.
2. IF the budget passes first, THEN THE Check_Route SHALL return Source_Unavailable with no class.
3. THE Count_Route SHALL apply its own budget and SHALL return Source_Unavailable at that budget.
4. THE Cities_Route SHALL apply its own budget and SHALL return Source_Unavailable at that budget.
5. THE Lookup_Route and the Check_Route SHALL export `maxDuration` with the value 60.
6. THE tests SHALL include a slow upstream for each of the three routes, using fake timers, that ends in Source_Unavailable, and a route-file test for `maxDuration`.

### Requirement 12: Prove_Live checks content (C49)

**User Story:** As the Owner, I want the deployed-site proof to fail on a wrong answer, not only on a wrong status, so that a green run means the answers are right.

#### Acceptance Criteria

1. WHEN Prove_Live receives a response for any state, THE Prove_Live command SHALL check the exact set of keys for that state.
2. WHEN Prove_Live confirms a choice, THE Prove_Live command SHALL check that `matchedAddress` equals the confirmed choice.
3. THE Prove_Live command SHALL check a pinned class for each demo building: Detroit demo lead, St. Louis City Hall, Buffalo City Hall and Norfolk City Hall non-lead. Norfolk City Hall is a looked-up building, as Detroit is, and is covered by criterion 8.
4. WHEN the St. Louis City Hall, Buffalo City Hall and Norfolk City Hall classes are not yet pinned, THE agent SHALL read each live once through the lookup path and SHALL pin the value found, using public or commercial buildings only.
5. THE Prove_Live command SHALL check the exact keys of every city entry in the `/api/cities` reply.
6. THE Prove_Live command SHALL check the types of the values in step 1.
7. THE tests in `proveLive.test.ts` SHALL include a wrong class, an extra key, a missing key, a `matchedAddress` that differs from the choice and a wrong type, each failing the run.
8. THE Prove_Live command SHALL look up Norfolk City Hall by its street address in the Building list, WHEN the lookup returns a choice list, THE Prove_Live command SHALL send the confirm step, THE Prove_Live command SHALL check that `matchedAddress` equals the confirmed choice and that `source` is `norfolk`, and THE Prove_Live command SHALL check that `class` is `non-lead`.
9. WHEN Prove_Live looks up a building, THE Prove_Live command SHALL accept a direct answer or a confirm-address with a single choice, SHALL check the exact answer keys, the source, the pinned class and that `matchedAddress` equals the line Census matched, and, in the Check our work step, SHALL accept a null class for a part while requiring the class of the row to be one of the four class words.

### Requirement 13: Nothing in the future reaches the Store (C48)

**User Story:** As the Owner, I want the Store to refuse any row dated after today in UTC, so that a forged future row cannot block the real one.

#### Acceptance Criteria

1. THE Store trigger SHALL refuse a row whose day is after today's UTC date.
2. THE Store SHALL hold all time rules in one Time_Rule_Function that takes the current time as an argument.
3. THE Store trigger SHALL call the Time_Rule_Function with the real current time.
4. THE Census_Row_Schema SHALL apply the same day rule, using the same UTC day comparison.
5. THE file `db/attack.mjs` SHALL call the Time_Rule_Function with a time just before midnight and SHALL prove that a row for tomorrow is refused.
6. THE file `db/migrate.mjs` SHALL apply `schema.sql` to an existing Store using `DATABASE_OWNER_URL` and SHALL NOT change roles or rows.
7. IF `DATABASE_OWNER_URL` is not set, THEN THE `db/migrate.mjs` script SHALL exit non-zero with a named reason.
8. THE tests SHALL include `schema.test.ts` for the function and trigger text, and `censusRow.test.ts` and `censusRow.property.test.ts` for a row dated tomorrow, today and before the first census.

### Requirement 14: The cities page shows sharp drops (C15)

**User Story:** As a visitor reading the cities page, I want to see which days a source's lead or unknown count fell sharply, so that I can tell a source that was replaced from one that was fixed.

#### Acceptance Criteria

1. THE Cities_Route SHALL add `countDrops` to each source in its reply.
2. THE Cities_Route SHALL compute `countDrops` from the stored rows as the days on which the lead or unknown count fell by more than 10 percent from the previous ok day.
3. WHEN a day has no previous ok day, THE Cities_Route SHALL NOT list that day as a Count_Drop.
4. WHEN a count falls by exactly 10 percent, THE Cities_Route SHALL NOT list that day.
5. THE Cities_Route SHALL keep the capped number of days and the exact-keys response shape (C27, C50).
6. THE tests SHALL include a drop of 11 percent, one of 10 percent, a day after a non-ok day, a first day and a source with zero in the previous day, in `cities.test.ts` and `routes.cities.test.ts`, and a property test that every listed day has a previous ok day and a fall above 10 percent.

### Requirement 15: Source-changed in routes, link parsing and Retry-After (C3, C26)

**User Story:** As a family and as a client of the API, I want the changed-source state shown plainly, links safe and rate-limit replies useful.

#### Acceptance Criteria

1. WHEN the Engine returns Source_Changed, THE Lookup_Route SHALL return the named state with no class and no error text.
2. WHEN the Engine returns Source_Changed, THE Check_Route SHALL return the named state with no class and no error text.
3. THE Cities_Route SHALL return `publisherPage` as the parsed https `href` (C26).
4. WHEN a route replies with status 429, THE Site SHALL include a `Retry-After` header.
5. THE tests SHALL include an exact-key assertion for the Source_Changed reply on both routes, a `publisherPage` assertion that equals the parsed href, and a 429 assertion with the header on each route.

### Requirement 16: Owner-run steps and test closure

**User Story:** As the Owner, I want the steps only I can run listed at the end of the plan, so that nothing is shipped on assumed values.

#### Acceptance Criteria

1. THE task list SHALL end with steps marked for the Owner.
2. THE task list SHALL include a step for the Owner to run `npm run fingerprint -- <key>` for each of the ten source keys and to paste each value into that source's `fieldsHash`, and a step for the agent to re-run the tests after the paste.
3. THE agent SHALL NOT fill in any of the ten `fieldsHash` values.
4. THE task list SHALL include Owner steps for `npm run prove`, `npm run accuracy -- --all 20`, `db/migrate.mjs` then `attack.mjs`, deploy, and `prove:live`, in that order.
5. WHEN a fix has a test, THE test SHALL be shown to fail on the code before the fix and to pass after the fix.
6. THE implementation SHALL change no file under `docs/security/` and SHALL start only after the design and tasks documents exist.
