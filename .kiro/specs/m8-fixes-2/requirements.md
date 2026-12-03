# Requirements Document

## Introduction

M8 part 2 closes the findings that remain after `m8-fixes`. The fixes touch the engine in `packages/sources` and the site in `apps/web`, plus a few documents and one script. Each requirement names the invariant from `docs/security/threat-model.md` section C that it upholds. Each fix needs at least one test that fails on the code before the fix and passes after it.

The target version is 0.12.0. The engine is at 0.11.2 today.

Three limits apply to this whole spec:

- The `kiro-power` spec is being built in another chat. It owns `packages/power`, the root `package.json` and the root `package-lock.json` until it finishes. This spec changes none of the three, except for the version task, described next.
- No task runs `npm install` and no task runs git.
- The version task runs after the first checkpoint, the fingerprint step, the re-run of the tests and the first prove step. It runs before the fix tasks and before the accuracy step, so that the published table and the deployed site carry 0.12.0. Requirement 18 gives the full order. It edits the engine version in `packages/sources/package.json`, the `@aavi/sources` pin in `apps/web/package.json` and only the `@aavi/sources` entries in `package-lock.json`, by hand. The agent starts it only when the Owner says `kiro-power` is done. The version of `apps/web` stays 0.1.0.
- `docs/security/threat-model.md` is being updated in another chat while this spec runs. This spec does not edit it, and the checkpoint check that `docs/security` is unchanged does not count changes to that one file.

The agent runs `npm run fingerprint -- <key>` and writes each printed value into `fieldsHash`. The agent also runs `npm run prove` and `npm run accuracy -- --all 100 --write`. The first accuracy run, task 35, wrote 20 rows per city. Requirement 18.10 now sets 100 rows per city across ten cities, and the final run is task 47. Only the deploy and `prove:live` are Owner steps. Requirement 18 lists them.

Requirements 19 to 27 are a second wave of fixes that the Owner added after the first wave ran. They correct earlier text in this spec. Where a new requirement replaces a criterion, the older criterion is amended in place and names the requirement that replaced it. Requirement 22 also corrects the statement in task 27 that the lookup route needed no change.

This phase writes requirements only. No implementation starts here.

## Glossary

- **Engine**: The package `packages/sources`, which holds the normalizer, the classifier, the city specs and the lookup code.
- **Site**: The Next.js app in `apps/web`, with its four routes `/api/lookup`, `/api/check`, `/api/count` and `/api/cities`.
- **Spec**: One city's JSON data file in `packages/sources/sources/`.
- **Spec_Field_Lister**: The function in `spec.ts` that lists every field a Spec names, used today by `checkDuplicateFields`.
- **Live_Field_List**: The field list of a source as read from the city's server by `queryFieldList`, with each name written the way that dialect's server writes it.
- **Covered_Fields**: The set of Live_Field_List entries that one Spec reads, built from the Spec_Field_Lister.
- **Spec_Fingerprint**: The value returned by `specFingerprint(spec, liveFields)`, which is the Field_Fingerprint of the Covered_Fields.
- **Field_Fingerprint**: The SHA-256 returned by `fieldFingerprint` over the sorted entries of a field list.
- **Fields_Hash**: The `fieldsHash` property of a Spec, 64 lowercase hex characters, holding the expected Spec_Fingerprint.
- **Empty_List_Hash**: The Field_Fingerprint of an empty field list.
- **Fingerprint_Scheme**: The exported string `FINGERPRINT_SCHEME`. It is "fields-v1" in 0.11 and "fields-v2" in 0.12.0.
- **Coded_Value**: A value in an ArcGIS coded-value domain, which has a code and may have a label.
- **Fingerprint_Command**: The command `npm run fingerprint -- <key>`, which prints a source's live Spec_Fingerprint.
- **Gate**: The city gate command (`scripts/gate.ts`) that checks a Spec against its live server and writes `.city-gate/report.txt`.
- **Source_Changed**: A non-answer state meaning the live fields differ from the Fields_Hash. It carries no class.
- **Source_Unavailable**: The non-answer state for a source that did not give a definite result.
- **Check_Fields**: The function `checkFields` in `route.ts`, which compares a source's live Spec_Fingerprint with its Fields_Hash and caches the field list for 15 minutes.
- **Class_Map**: The map in a Spec part from normalized text to a class.
- **Official_Part**: A Spec part whose field is an official city classification.
- **Raise_Only_Part**: A Spec part whose field is descriptive and may only raise the class.
- **Names_Lead_Predicate**: The one exported predicate in `src` that decides whether a normalized value names lead (the word LEAD or the token PB) or names galvanized (GALV, GIP or GSLRR).
- **Exception_List**: The reviewed list inside the Class_Map spec test of keys the Owner has approved as hits.
- **Fraction_Or_Suffix**: A value read by the Suffix_Reader: a numeric fraction directly after a house number (such as 1/2), letters joined to the house number (such as 123A or 123-A), or a single letter directly after the house number that is not a Direction_Letter.
- **Suffix_Reader**: The one function, `readSuffix`, that reads the Fraction_Or_Suffix from any address line, used for the Matched_Address and for every candidate row. It returns one of three answers: no suffix, a suffix, or Unreadable_Suffix (Requirement 19).
- **Unreadable_Suffix**: The Suffix_Reader's answer for text after a house number that is not a readable Fraction_Or_Suffix and is not a street word. An Unreadable_Suffix equals nothing, not even another Unreadable_Suffix. The Suffix_Reader returns it as the symbol `UNREADABLE`, never as text, and no reader result is written to JSON or printed as is (Requirement 19).
- **Direction_Letter**: One of N, S, E, W, NE, NW, SE and SW. A Direction_Letter is never a Fraction_Or_Suffix.
- **Denial_Word**: One of the words NON, NOT, NO, UNLIKELY and UNLILKELY. A Denial_Word stops only the LEAD or PB word that comes directly after it (Requirement 20). Words are read after the value is split at every change between a letter and a digit and at every other character.
- **Hedge_Word**: One of the words LIKELY, COULD and UNKNOWN, read with the same word split as a Denial_Word (Requirement 21).
- **Hedged_Lead_Name**: A Raise_Only_Part value that names lead and holds a Hedge_Word.
- **Word_Rule_Class**: The class a Raise_Only_Part value gets from its words alone: lead, galvanized requiring replacement, unknown for a Hedged_Lead_Name, or none.
- **Lookup_Deadline**: The single 30-second limit created when the Lookup_Route starts, before the geocode, and passed down to every outside call of one lookup. `guardedFetch` receives it and never creates one (Requirement 22).
- **Printable_Text**: Text that has passed through `printable()`, which escapes everything outside printable ASCII (Requirement 23).
- **Version_Base**: The nearest earlier Count_Day with status ok and the same package version as the day being compared.
- **Pg_Client**: Any node-postgres `Client` or `Pool` built anywhere in `apps/web`, including the reader pool in `db.ts` and every client in `apps/web/db/*.mjs`.
- **Connection_Settings**: The values host, port, user, password, database and ssl that the Store_Client passes to a Pg_Client, plus every other setting node-postgres would otherwise read from a `PG`-prefixed variable.
- **Count_Refresh**: One run of the Count_Route that reads a source's field list and then runs the census.
- **Refresh_Deadline**: The single time limit, set when a Count_Refresh starts, that both of its steps share.
- **Crosscheck**: The command `npm run crosscheck`, which compares the classifier's answers on live rows.
- **Accuracy_Table**: The files `docs/accuracy.md` and `docs/accuracy.json`, written by `npm run accuracy`.
- **Lookup_Draw**: One lookup in the sample the accuracy command runs for a city.
- **Matched_Address**: The address line Census returns for the visitor's typed text.
- **Dialect**: One of the Engine's adapters for a kind of city server (ArcGIS, Socrata, CKAN).
- **Count_Day**: One stored daily row for a source, holding a day, a status, a package version and class counts.
- **Count_Drop**: One entry returned by `countDrops(days)`, of the type `CountDrop`.
- **CountDrop**: The type `{ day, baseDay, fell }`, where `fell` is a list of `CountFall`.
- **CountFall**: The type `{ count: 'lead' | 'unknown', before, after }`.
- **Count_Day_Input**: One input day to `countDrops`, carrying `day`, `status`, `version` and the counts.
- **City_Day**: The day record in `apps/web/src/cities.ts` that the Site builds from a stored row.
- **Scope_Check**: The check that prints every Spec change for an agent pull request (`agent-scope.ts`).
- **Registry**: `src/specs.ts`, which is generated from the files in `sources/`.
- **Limiter**: The rate limiter in `apps/web/src/limits.ts`.
- **Counter_Store**: The shared Redis-compatible store that holds rate-limit counters.
- **Fallback_Cap**: The per-instance cap the Limiter uses for one label when the Counter_Store fails.
- **Count_Refresh_Label**: The Limiter label `count-refresh`, capped at 6 draws per 60 seconds.
- **Count_Route**: `/api/count`.
- **Lookup_Route**: `/api/lookup`.
- **Prove_Live**: The command `npm run prove:live` that checks the deployed site.
- **Answer_Keys**: The 11 keys the Lookup_Route sends for an answer, as listed at `lookup/route.ts` lines 62 to 74.
- **Store_Client**: The node-postgres client built in `apps/web/src/db.ts`.
- **Env_Module**: `apps/web/src/env.ts`, the one place that reads environment variables.
- **Store_Requester**: The function `storeRequester` in `limits.ts`, which sends REST calls to the Counter_Store.
- **Owner**: The person who owns the repository and approves safety decisions.
- **Candidate_Filter**: The text `buildCandidateWhere` in `where.ts` builds for the city's server. It only narrows the rows fetched, and the local comparison decides the match (C9).
- **Core_Word**: The longest word of a home key's street part after the Direction_Words and Street_Type_Words are dropped, the first on a tie. When no word is left, the whole street part (Requirement 28).
- **Direction_Word**: One of N, S, E, W, NE, NW, SE, SW, NORTH, SOUTH, EAST and WEST, as a whole word of a street part.
- **Street_Type_Word**: A word from the one list in `where.ts` of street types and their abbreviations (Requirement 28.3).

## Requirements

### Requirement 1: One rule says which fields a Spec covers (C14)

**User Story:** As a family looking up a home, I want every field a city's Spec reads to be covered by the structure check, so that a change at any of them stops the answer instead of passing unseen.

#### Acceptance Criteria

1. THE Engine SHALL build the Covered_Fields from the output of the Spec_Field_Lister, so that the list of covered names and the list used by `checkDuplicateFields` come from one function.
2. THE Engine SHALL export `specFingerprint(spec, liveFields)`.
3. THE Engine SHALL use `specFingerprint` in Check_Fields, in `sample.ts`, in `scripts/fingerprint.ts` and in `scripts/gate.ts`, and no other code SHALL filter a Live_Field_List by covered names.
4. THE Covered_Fields SHALL include `exclude.field` and every join key of a Spec that joins tables.
5. WHEN a Dialect lists a joined field under a prefixed name, THE Engine SHALL look up that field under the prefixed name. For Pittsburgh's CKAN join, THE Engine SHALL look up each field as "l.<name>" or "a.<name>".
6. IF any name in the Covered_Fields is missing from the Live_Field_List, THEN Check_Fields SHALL return Source_Changed.
7. IF any name in the Covered_Fields is missing from the Live_Field_List, THEN THE Fingerprint_Command SHALL exit non-zero and print the missing names.
8. IF any name in the Covered_Fields is missing from the Live_Field_List, THEN THE Gate SHALL fail and print the missing names.
9. THE Spec test SHALL fail for any Spec whose Fields_Hash equals the Empty_List_Hash.
10. THE test helpers that serve an empty field list for a table shape SHALL serve the real field names for that shape.
11. THE tests SHALL include a case per Spec in which one covered name is removed from the live list and the result is Source_Changed, and a case in which a change to Pittsburgh's joined field gives Source_Changed.
12. THE tests SHALL include a property test that for any Spec shape and any live list that lacks one covered name, `specFingerprint` refuses the list.
13. WHEN the same field name is read from both the address table and the lead table of a Spec that joins tables, THE Spec_Field_Lister and the Covered_Fields SHALL list the name under both prefixes, and SHALL NOT de-duplicate it to the address table's prefix. THE task SHALL fix every instance of this class: a covered name SHALL be checked in every table it is read from.
14. THE tests SHALL include a Spec in which `addressTable.key` equals `leadKey`, whose Covered_Fields hold both prefixed names, and a case in which a change to the lead table's key field changes the Spec_Fingerprint. THE second case SHALL fail on the code as it is today.

### Requirement 2: A coded value is its code and its label (C14)

**User Story:** As a family looking up a home, I want the structure check to notice when a city changes what a code means, so that "2" never silently moves from one class to another.

#### Acceptance Criteria

1. WHERE the ArcGIS Dialect publishes a coded-value domain, THE `codesOf` function in `arcgis.ts` SHALL return each Coded_Value as a code and label pair.
2. WHERE a Coded_Value has no label, THE `codesOf` function SHALL return the code with an empty label.
3. THE `queryFieldList` function SHALL keep both the code and the label of each Coded_Value.
4. THE `fieldFingerprint` function SHALL hash each Coded_Value as its code plus its label.
5. THE Engine SHALL export `FINGERPRINT_SCHEME` as a short fixed string, and its value in this change SHALL be "fields-v2".
6. WHEN any input to `fieldFingerprint` changes in a later version, THE Engine SHALL change the value of `FINGERPRINT_SCHEME` in that same version.
7. THE tests SHALL include a Dallas-shaped and a St. Louis-shaped case in which codes "0" to "3" keep their codes and swap two labels, each giving a different Field_Fingerprint and Source_Changed.
8. THE tests SHALL include a case that two lists with the same codes and the same labels give the same Field_Fingerprint in any entry order.
9. THE tests SHALL include a test that fails when a change to the inputs of `fieldFingerprint` is made without a change to `FINGERPRINT_SCHEME`, by hashing a fixed sample list and comparing it with a stored value that is paired with the scheme string.
10. THE change SHALL alter the Fields_Hash of every source that has Coded_Values, so the task list SHALL include an agent step for re-running `npm run fingerprint` (Requirement 18).

### Requirement 3: The proof number checks Detroit's fields first (C14, C38)

**User Story:** As a visitor reading the proof number, I want the number to disappear when Detroit changes its table, so that a count read from a changed table is never shown.

#### Acceptance Criteria

1. WHEN the Count_Route needs a Detroit census, THE Count_Route SHALL call Check_Fields for the `detroit` source before the census call.
2. THE Count_Route SHALL use the same Check_Fields cache as the Lookup_Route, with its 15-minute window.
3. IF Check_Fields returns Source_Changed, THEN THE Count_Route SHALL answer Source_Changed with no number and SHALL make no census call.
4. IF Check_Fields returns Source_Unavailable, THEN THE Count_Route SHALL answer Source_Unavailable with no number and SHALL make no census call.
5. THE census command itself SHALL continue after a mismatch, and the Crew App SHALL flag the change.
6. THE tests SHALL include a Count_Route case with a changed Detroit field list that gives Source_Changed with no number and no census call, and a case with a matching list that gives the number.
7. THE tests SHALL include a case that the field-list read draws from the same per-source cap as a lookup, so that the extra call stays inside C38.

### Requirement 4: Lead words raise the answer at run time (C2, C1)

**User Story:** As a family looking up a home, I want a descriptive field that names lead to raise the answer even when its exact wording is new, so that an unseen "LEAD GOOSENECK" never reads milder than lead.

#### Acceptance Criteria

1. THE Engine SHALL export the Names_Lead_Predicate from `src`, moved from the Class_Map test, with the word LEAD and the token PB as lead words and GALV, GIP and GSLRR as galvanized words, and with the denial rule of criterion 10.
2. THE Class_Map spec test SHALL import the Names_Lead_Predicate from `src` and SHALL NOT define its own copy.
3. WHEN a Raise_Only_Part value is not in its Class_Map and names lead with no Hedge_Word, THE classifier SHALL raise the answer to lead, as it does for a listed value. A Hedged_Lead_Name follows Requirement 21 instead.
4. WHEN a Raise_Only_Part value is not in its Class_Map and names galvanized, THE classifier SHALL raise an unknown base to galvanized requiring replacement, as it does for a listed value.
5. WHEN an Official_Part value is not in its Class_Map, THE classifier SHALL read that value as unknown (C1).
6. WHEN a Raise_Only_Part value is not in its Class_Map and names neither lead nor galvanized, THE classifier SHALL leave the answer unchanged and SHALL show the value as the city wrote it.
7. THE Exception_List SHALL hold only keys of Official_Parts. An entry is added only through criterion 15. Requirement 21 replaces the earlier rule that kept every entry that existed on 18 November: every key of a Raise_Only_Part leaves the list.
8. THE tests SHALL include a raise-only value "LEAD GOOSENECK" absent from the map that raises a non-lead base to lead, and an official value with the same text that stays unknown.
9. THE tests SHALL include a property test that for any random raise-only value, any base class and any map, the overall class is never milder than the same answer without the raise-only part.
10. WHEN a value holds the word LEAD or the token PB, THE Names_Lead_Predicate SHALL treat the value as naming lead unless a Denial_Word sits directly before that LEAD or PB word. No other word SHALL stop the name, including LIKELY, COULD, POSSIBLE, SUSPECTED, UNKNOWN and UNKNOW. Requirement 20 replaces the earlier rule that any Denial_Word anywhere in the value stopped the name. The Names_Lead_Predicate answers only whether a value names lead. What a hedge word does to the class is decided in one place, by Requirement 21.
11. THE classifier SHALL show the raw value of a Raise_Only_Part exactly as the city wrote it, whether or not the value raised the answer.
12. THE task SHALL fix every instance of the hedge-word class of bug: every code path and test that decides whether a value names lead SHALL use the one Names_Lead_Predicate, and the Hedge_Word list (the one in Requirement 21) SHALL exist in one place only, next to the Names_Lead_Predicate.
13. THE tests SHALL include, on the St. Louis Spec with a non-lead base, the raise-only values "LIKELY LEAD", "LEAD, STATUS UNKNOWN" and "COULD BE LEAD", each giving unknown under Requirement 21 (they gave lead under the first version of this criterion), and the values "NON-LEAD", "NOT LEAD" and "NO LEAD", none of which raises the answer. Each raising case SHALL fail on the code as it is today.
14. THE tests SHALL include a property test that for any value that holds LEAD or PB with no Denial_Word directly before it, with any other words added before, after or between, the Names_Lead_Predicate is true, and that for any value in which a Denial_Word sits directly before every LEAD and PB word the Names_Lead_Predicate is false.
15. WHEN the Class_Map spec test applies the Names_Lead_Predicate to the official keys of every Spec, THE test SHALL flag every official key that names lead and is not in the lead class. The task SHALL, for each flagged key, either move the key to the lead class or add it to the Exception_List with a one-line reason, for example an official "Lead Status Unknown" that the city's own category maps to unknown. The Exception_List stays reviewed, and criterion 7 and Requirement 21 apply to it.
16. WHEN the change is made, THE agent SHALL run the Crosscheck and report how many rows change class and in which direction. No row SHALL become milder (C2). IF any row becomes milder, THEN THE agent SHALL stop and report it.

### Requirement 5: One parser reads the fraction or suffix on both sides (C7)

**User Story:** As a family in a house with a plain number, I want a record for a house number such as 123 1/2 never shown for 123, and the reverse, so that I am never given another home's class when the geocoder corrects an address.

This requirement names a class of bug: a fraction or suffix that one side reads and the other side misses. The task fixes every instance of it, in every Dialect and every Spec shape, and not only the St. Louis case that exposed it.

#### Acceptance Criteria

1. THE Engine SHALL have one function, the Suffix_Reader, that reads the Fraction_Or_Suffix from any address line and returns one of three answers: no suffix, a suffix, or an Unreadable_Suffix (Requirement 19). The first version of this criterion returned one value or none, so unreadable text read as none.
2. THE Engine SHALL use the Suffix_Reader for the Matched_Address, for the address text of every candidate row, and, WHERE a Spec has a fraction column, for that column.
3. THE Suffix_Reader SHALL read as a Fraction_Or_Suffix a numeric fraction directly after the house number (for example "1/2"), letters joined to the house number (for example "123A" or "123-A"), and a single letter directly after the house number that is not a Direction_Letter.
4. THE Suffix_Reader SHALL NOT read a Direction_Letter (N, S, E, W, NE, NW, SE or SW) as a Fraction_Or_Suffix.
5. THE Engine SHALL keep a candidate row only when the Suffix_Reader gives the same suffix for the row and for the Matched_Address, or no suffix for both. An Unreadable_Suffix on either side SHALL never be kept, and one Unreadable_Suffix SHALL NOT equal another.
6. THE Engine SHALL make the comparison locally on the normalized values, and SHALL NOT rely on the city's filter or on the geocoder's correction.
7. THE Engine SHALL contain no second code path that reads a fraction or suffix from an address line. Every existing path SHALL call the Suffix_Reader instead, including the path that reads only a numeric second token of the Matched_Address and the path that reads a fraction only from a fraction column.
8. WHEN the Census geocoder returns a Matched_Address that tidies a row's address to the target's, THE Engine SHALL still drop a row whose address text carries a Fraction_Or_Suffix that the Matched_Address lacks, and the reverse.
9. THE tests SHALL include a St. Louis-shaped case, built through the Suffix_Reader and a Census stub that tidies the row's address to the target's, in which a row with "1/2" after the house number is dropped for a plain Matched_Address, and a row with a letter "A" after the house number is dropped for a plain Matched_Address.
10. THE tests SHALL include the reverse case: a Matched_Address with a fraction or letter suffix against a row with none, giving no kept row.
11. THE tests SHALL include a row with a Direction_Letter after the same house number, which is kept.
12. THE tests SHALL include a Pittsburgh-shaped case in which a Matched_Address of a house number joined to the letter "A", with a street, is kept against a row with that house number and a fraction column of "A", and a case in which the same Matched_Address is dropped against a row with no suffix. Requirement 19 states how the column is joined to the house number.
13. THE tests SHALL include, for each Dialect that publishes a fraction, a row with a house number such as 123 1/2 against a Matched_Address with a plain house number, and the reverse, each giving no kept row, and a case in which an identical value on both sides keeps the row.
14. THE tests SHALL include a property test that a row whose Suffix_Reader value differs from the Matched_Address value is never kept.
15. THE tests SHALL build every case through the Suffix_Reader. THE task SHALL remove each existing test that sets a home's fraction to a value the Suffix_Reader can never produce.
16. EACH new test of criteria 8 to 14 SHALL fail on the code as it is today.

### Requirement 6: One rule lists count drops (C15)

**User Story:** As a visitor reading the cities page, I want a fall in lead or in unknown to be listed even when the other count did not move, so that Detroit's lead falling from 17,126 to 0 is never hidden.

#### Acceptance Criteria

1. THE Engine SHALL define `countDrops(days)` in `packages/sources/src/countDrops.ts` and SHALL export the function and the types `CountDrop` and `CountFall` from `packages/sources/src/index.ts`.
2. WHEN a day's lead count fell by more than 10 percent from the base, THE `countDrops` function SHALL list that day.
3. WHEN a day's unknown count fell by more than 10 percent from the base, THE `countDrops` function SHALL list that day.
4. THE `countDrops` function SHALL compare lead and unknown each on its own and SHALL NOT sum them.
5. THE base for a day SHALL be the Version_Base: the nearest earlier Count_Day with status ok and the same package version as that day. THE `countDrops` function SHALL keep one base per package version.
6. WHEN a package version appears for the first time, THE `countDrops` function SHALL list no drop for that day, because that day has no Version_Base. WHEN an earlier package version returns, THE `countDrops` function SHALL use the nearest earlier ok day of that returning version as the base, and SHALL NOT discard it because a different version came between.
7. WHEN a base count is zero, THE `countDrops` function SHALL NOT compare that count.
8. WHEN a day has no base, THE `countDrops` function SHALL NOT list that day.
9. WHEN a count falls by exactly 10 percent, THE `countDrops` function SHALL NOT list that day.
10. THE `countDrops` function SHALL return one CountDrop per listed day, in the form `{ day, baseDay, fell: [{ count, before, after }] }`, where `baseDay` is the day of the base.
11. THE `fell` list of each CountDrop SHALL hold exactly the counts that fell by more than 10 percent, so that the Crew App builds its count-drop flag from the output and does not recompute the rule.
12. THE `countDrops` function SHALL take Count_Day_Input days that carry `day`, `status`, `version` and the counts.
13. THE Site SHALL use the Engine's `countDrops` in `cities.ts` and SHALL NOT keep its own copy of the rule.
14. THE Site SHALL map each CountDrop to the day strings it shows today, and the city entry shape SHALL stay the same.
15. THE City_Day SHALL carry the `version` of each stored row, and `cities.ts` SHALL pass that version in the days it gives to `countDrops`. The Store_Client query in `db.ts` already selects `version`.
16. THE design Property 26 of `m8-fixes` and Property 8 of this spec, and their tests, SHALL be updated to state and check the rule in criteria 2 to 9, with the per-version base.
17. THE tests SHALL include Detroit's lead falling from 17,126 to 0 with unknown unchanged, which lists the day, and a case in which lead rises while unknown falls by 11 percent, which lists the day.
18. THE tests SHALL include a non-ok day itself, a day after a version change, a zero base and a first day, each not listed, and a day after a non-ok day whose count falls by more than 10 percent from the nearest earlier ok day of the same version, which is listed because criterion 5 takes that earlier day as its base.
19. THE tests SHALL include a case that `fell` holds only lead when only lead fell, only unknown when only unknown fell, and both when both fell, with the right `before` and `after` values.
20. THE tests SHALL include a case, run through the Site's own code path in `cities.ts` from stored rows, that a day after a version change is not listed.
21. THE tests SHALL include the sequence of version 0.11.2 with lead 17,126, then version 0.12.0, then version 0.11.2 with lead 0, in which the third day is listed with base day the first, and a property test that for any sequence the base of each listed day is the nearest earlier ok day of the same version. The sequence case SHALL fail on the code as it is today, and SHALL also run through the Site's path in `cities.ts` from stored rows.

### Requirement 7: The scope check prints every key outside the class maps (C33)

**User Story:** As the Owner reviewing an agent pull request, I want every Spec key that changes to be printed by a rule, so that no key is skipped because a hand list forgot it.

#### Acceptance Criteria

1. THE Scope_Check SHALL print every Spec key whose value changes, at any depth, except keys inside a `classMap` object.
2. THE Scope_Check SHALL print changes inside a `classMap` object through its existing list, with a change toward non-lead marked.
3. THE Scope_Check SHALL print changes to `addressField`, `addressPattern`, `resource`, `addressTable`, `dialect`, `asOf` and the endpoint path.
4. THE Scope_Check SHALL decide what to print by walking the changed Spec and SHALL NOT use a fixed list of key names.
5. WHEN a key is added or removed, THE Scope_Check SHALL print it as a change.
6. THE tests SHALL include one case per key named in criterion 3 that fails before the fix and passes after it.
7. THE tests SHALL include a case with a key the code has never seen, which is printed.
8. THE tests SHALL include a property test that for any two Specs that differ at any depth outside `classMap`, the printed output is not empty.

### Requirement 8: The fallback never exceeds a label's own cap (C45, C38)

**User Story:** As the Owner, I want the per-instance fallback to stay under each label's cap when the counter store fails, so that an outage never lets traffic past a limit.

#### Acceptance Criteria

1. IF the Counter_Store fails, THEN THE Limiter SHALL set each label's Fallback_Cap to the smaller of 20 and that label's own cap.
2. THE Count_Refresh_Label SHALL have a Fallback_Cap of 6.
3. THE tests SHALL include a Counter_Store whose `eval` and `evalsha` calls throw, in which the 7th Count_Refresh_Label draw is refused.
4. THE tests SHALL include a label whose own cap is above 20, which has a Fallback_Cap of 20.
5. THE tests SHALL include a property test that for any label cap, the number of allowed draws in one window under failure never exceeds that cap.

### Requirement 9: Prove_Live checks the whole answer (C49, C5)

**User Story:** As the Owner, I want the deployed-site proof to fail on a partial answer, so that a green run means every part of the answer is present and valid.

#### Acceptance Criteria

1. WHEN Prove_Live checks an answer, THE Prove_Live command SHALL require all 11 Answer_Keys, using `hasExactKeys`.
2. WHEN Prove_Live checks an answer, THE Prove_Live command SHALL require `sourceUrl` to parse with the WHATWG URL parser and to use the https scheme.
3. WHEN Prove_Live checks an answer, THE Prove_Live command SHALL check `asOf` through `validAsOf`.
4. IF an answer holds only `state`, `source`, `class` and `matchedAddress`, THEN THE Prove_Live command SHALL fail the step.
5. THE tests in `proveLive.test.ts` SHALL include that four-key answer, an answer with one Answer_Key missing, an answer with an extra key, a `sourceUrl` that is not https, a `sourceUrl` that does not parse and an `asOf` that `validAsOf` refuses, each failing the run.
6. THE tests SHALL include a test that the key list Prove_Live checks equals the key list the Lookup_Route sends, so that a change to one fails until the other follows.

### Requirement 10: The store client takes every setting from us (C23, C49)

**User Story:** As the Owner, I want every store client to use only settings the code sets itself, so that a stray `PG` variable on the host, or a parameter inside the database URL, can never change where or how the site connects.

This requirement names a class of bug: a setting that node-postgres reads from the environment or from the URL's query when the code did not give it. The task fixes every Pg_Client in `apps/web`, and not only the reader pool.

#### Acceptance Criteria

1. THE Site SHALL give no Pg_Client a connection string.
2. THE Store_Client SHALL parse `DATABASE_URL` itself, and SHALL pass host, port, user, password and database as separate values, with port 5432 WHEN the URL has no port.
3. THE Store_Client SHALL pass `ssl` as an object with `rejectUnauthorized` set to true.
4. THE Store_Client SHALL give each setting that node-postgres would otherwise read from a `PG`-prefixed variable explicitly, except `options`, so that no `PG`-prefixed variable reaches the client. THE Store_Client SHALL pass `client_encoding` as 'UTF8', `application_name` as 'aavi', `replication` as 'false', `sslnegotiation` as 'postgres', a numeric `connectionTimeoutMillis`, and `binary` as false. THE Store_Client SHALL NOT set `options`, because Neon's pooler refuses any `-c` setting in the `options` startup parameter with error 08P01 "unsupported startup parameter in options". IF `PGOPTIONS` is set to anything but the empty string, THEN `storeSettings` SHALL refuse to start with an error that names only `PGOPTIONS` and never its value.
4a. THE Store_Client SHALL need no subclass and no stop-and-report step for `binary`: in the installed node-postgres, `Client` takes `binary` from its own config and its fixed default, and `PGBINARY` reaches only `ConnectionParameters.binary`, which nothing reads. Passing `binary: false` is enough.
5. IF the query of `DATABASE_URL` is not empty and is not exactly `sslmode=verify-full`, THEN THE Store_Client SHALL refuse the URL with a startup error that prints no part of the URL. THE form `sslmode=verify-full` is the one `apps/web/db/setup.mjs` writes.
6. THE task SHALL find every Pg_Client in `apps/web`, including `db.ts` and each script in `apps/web/db/`, and SHALL apply criteria 1 to 5 to each.
7. THE tests SHALL use the real node-postgres connection-parameter code, not a mock.
8. THE tests SHALL include a case that sets `PGHOST`, `PGPORT` to 6543, `PGUSER`, `PGPASSWORD`, `PGDATABASE`, `PGAPPNAME`, `PGCLIENT_ENCODING`, `PGREPLICATION`, `PGSSLNEGOTIATION` and `PGSSLMODE`, leaves `PGOPTIONS` unset, and asserts that none of them reaches any Pg_Client.
8a. THE tests SHALL include a separate case that sets `PGOPTIONS` to a non-empty value and expects `storeSettings` to refuse, with an error that names `PGOPTIONS` and holds none of its value.
8b. THE tests SHALL include a case that sets `PGBINARY` to true and asserts that `new pg.Client(storeSettings(...)).binary` is false.
8c. THE tests SHALL include a property test that, for any values of the PG variables that the installed `connection-parameters.js` reads, `storeSettings` refuses WHEN `PGOPTIONS` is non-empty, and otherwise the client built from its output has `binary` false and every field of `client.connectionParameters` except `binary` equal to the same field built with an empty environment.
9. THE tests SHALL assert that a URL with `ssl=no-verify`, a URL with `ssl=0`, a URL with `host=` and a URL with any other query is refused, and that the error text holds no part of the URL.
10. THE tests SHALL assert that a URL with no port gives port 5432, and that a URL with `sslmode=verify-full` and a URL with no query are accepted with a strict `ssl` object.
11. THE env Proxy test SHALL load `db.ts` and SHALL fail when any `PG`-prefixed key other than `PGOPTIONS` is read, and SHALL keep its existing check that the Site reads no variable beyond its own. THE only `PG`-prefixed read SHALL be the `PGOPTIONS` refusal check of criterion 4.
12. EACH new test of criteria 8 to 10 and 8a to 8c SHALL fail on the code as it is today.

### Requirement 11: The Store_Requester stops reading at its cap (C21)

**User Story:** As the Owner, I want the counter-store requester to stop reading a reply at the 100,000-character cap, so that a huge reply never fills memory before it is refused.

#### Acceptance Criteria

1. WHILE the Store_Requester reads a reply body, THE Store_Requester SHALL stop reading once the body passes 100,000 characters.
2. IF a body passes the cap, THEN THE Store_Requester SHALL treat the call as failed.
3. THE tests SHALL include a streamed body larger than the cap, and SHALL assert that the reader is cancelled after the cap and that the count of characters read does not exceed the cap by more than one chunk.
4. THE tests SHALL include a body exactly at the cap, which is accepted.

### Requirement 12: The builder instructions match the generated Registry (C14, C33)

**User Story:** As a builder adding a city, I want the instructions to match how the Registry works now, so that I do not add a line that no longer exists and I do not forget the structure hash.

#### Acceptance Criteria

1. THE file `.kiro/steering/structure.md` SHALL say that the Registry is generated from `sources/*.json` and that adding a city needs no import line in `src/specs.ts`.
2. THE `UNKNOWN_SOURCE_HINT` in `.kiro/hooks/scripts/city-gate.mjs` SHALL say the same.
3. WHERE a document describes adding a city, THE document SHALL include the step "run `npm run fingerprint -- <key>` and paste the value into `fieldsHash`".
4. THE tests SHALL include a test that fails when `structure.md` or the hint text contains the words "import line", and a test that the hint text mentions `fingerprint`.
5. THE change SHALL keep every other rule in `structure.md` as it is.

### Requirement 13: Anyone can run the four routes locally (C49)

**User Story:** As a stranger reading the repository, I want to run the four routes on my own machine, so that I can see how they behave before I trust them.

#### Acceptance Criteria

1. THE `apps/web/package.json` file SHALL have a `dev` script with the value `next dev`.
2. THE `docs/deploy.md` file SHALL say how to run the four routes locally, using the variables listed in `.env.example`.
3. THE Site SHALL gain no page, layout or middleware file from this change.
4. THE Site SHALL read no new environment variable from this change, except the read of `PGOPTIONS` that Requirement 10 criterion 4 uses to refuse a start, and no variable SHALL have a `NEXT_PUBLIC_` prefix.
5. THE existing `routes.list.test.ts` SHALL still pass, with exactly four route files and no page.
6. THE tests SHALL include a test that the `dev` script equals `next dev`.

### Requirement 14: One deadline covers a whole count refresh (C21)

**User Story:** As the Owner, I want a count refresh to finish inside one fixed time, so that two slow steps never add up to a request twice as long as intended.

#### Acceptance Criteria

1. WHEN a Count_Refresh starts, THE Count_Route SHALL set one Refresh_Deadline.
2. THE Count_Route SHALL give both steps of the Count_Refresh the Refresh_Deadline, so that each step receives only the time that remains, and SHALL NOT give each step its own 20-second limit.
3. WHEN the first step has used part of the Refresh_Deadline, THE Count_Route SHALL give the second step only the remaining time.
4. IF the Refresh_Deadline has passed, THEN THE Count_Route SHALL answer Source_Unavailable with no number and SHALL start no further call.
5. THE Count_Route SHALL finish a Count_Refresh within one 20-second limit in total.
6. THE task SHALL fix every instance of this class: any route in `apps/web` that runs more than one outside step SHALL share one deadline across the steps. Task 27 applied this to the Count_Route only and recorded that the Lookup_Route needed no change. That record was wrong, and Requirement 22 corrects it.
7. THE tests SHALL include a case in which a slow first step leaves the second step only the time that remains, and a case in which the first step uses the whole Refresh_Deadline and the second step is not started. Each case SHALL fail on the code as it is today.

### Requirement 15: Leftover files and comments (no invariant)

**User Story:** As a builder reading the repository, I want test-run files kept out of version control and each comment placed beside what it describes, so that the repository holds only what the product needs.

#### Acceptance Criteria

1. THE file `.gitignore` SHALL list `.vt.json`, the vitest report file that test runs leave at the repository root.
2. THE comment in `packages/sources/src/parts.ts` that says the field order is written down in one place SHALL sit above `declaredParts`.
3. THE tests SHALL include a test that `.gitignore` lists `.vt.json`.

### Requirement 16: The accuracy table names the engine version (C5)

**User Story:** As a reader of the published accuracy table, I want to see which build produced it, so that I know which engine version the numbers describe.

#### Acceptance Criteria

1. WHEN `npm run accuracy` writes the Accuracy_Table, THE accuracy script SHALL write the engine version from `packages/sources/package.json` into `docs/accuracy.md` and into `docs/accuracy.json`.
2. THE accuracy script SHALL read that version at run time from `packages/sources/package.json` and SHALL NOT hold a copy of it.
3. THE tests SHALL include a test that the files the script writes carry the version found in `packages/sources/package.json`, and that changing that version changes the written files. THE test SHALL fail on the code as it is today.

### Requirement 17: Find where Norfolk's refusals come from (C21)

**User Story:** As the Owner, I want to know whether Norfolk's slow answers come from Norfolk's server or from our code, so that I fix the right thing.

Norfolk refused 6 of 20 Lookup_Draws with source-unavailable, at a median of 7.2 seconds, the slowest of the ten cities. This requirement asks for a measurement and a report. It does not ask for a change.

#### Acceptance Criteria

1. THE agent SHALL run a fresh sample of Norfolk lookups against a public or commercial building (C40).
2. THE agent SHALL measure, for each request our code sends to Norfolk's server, how long the request takes, and SHALL compare that time with the time budget our code gives the request.
3. THE agent SHALL report, for the sample, the count of refusals, the median and the slowest request time, the budget, and whether each refusal came from Norfolk's server (a timeout, an error status or a refused connection on Norfolk's side) or from our code (a budget set too low, a retry that adds time, or a step that ends before Norfolk replies).
4. IF every refusal comes from Norfolk's server, THEN THE agent SHALL change no file and SHALL report the finding.
5. IF a refusal comes from our code, THEN THE agent SHALL change no file, SHALL report what the cause is, and SHALL stop for the Owner.
6. THE measurement SHALL log no address and SHALL write no address to a file (C40).

### Requirement 18: Final steps, the version bump and the files this spec leaves alone

**User Story:** As the Owner, I want the agent to run the commands that need no judgment from me, and the version bump held until `kiro-power` is done, so that the published table and the deployed site carry 0.12.0 and no file is changed under another chat.

#### Acceptance Criteria

1. THE task list SHALL hold these steps in this order: a first checkpoint, the fingerprint step, a re-run of the tests, the prove step, the version task, the fix tasks, a second checkpoint, a second prove step, the crosscheck step, the accuracy step, the report step, an Owner deploy step and an Owner `prove:live` step. The fix tasks are the tasks for fixes A to G and I, and the Norfolk investigation J of Requirement 17. The second wave of Requirements 19 to 27 runs after the report step and before the Owner deploy step, and ends with the final checkpoint, prove, crosscheck and accuracy runs.
2. THE fix tasks SHALL be grouped in waves, and no two tasks in one wave SHALL write the same file.
3. THE fix tasks SHALL start only after the version task is done, and the version task SHALL start only when the Owner says kiro-power is done (criterion 12).
4. WHEN the second checkpoint has passed and the accuracy step has already run before the plan reaches this point, THE task list SHALL hold a task after the second checkpoint that runs the accuracy step again.
5. IF fix E changes the covered list of any shipped Spec, THEN THE task list SHALL hold a task after the second checkpoint that re-runs the Fingerprint_Command for each such source key and writes the printed value into that source's `fieldsHash`, copied exactly from the command output. THE refusal rule of criterion 8 SHALL apply to that task.
6. THE re-run of the Fingerprint_Command of criterion 5 SHALL come before the second prove step, the crosscheck step and the accuracy step.
7. THE fingerprint step SHALL come after the first checkpoint and SHALL have the agent run `npm run fingerprint -- <key>` for each of the ten source keys and write into that source's `fieldsHash` exactly the value the command printed, copied from its output and never typed or worked out.
8. IF the Fingerprint_Command refuses a key, THEN THE agent SHALL stop, report the refusal and the printed missing names, and leave that source's file unedited.
9. THE first prove step and the second prove step SHALL each have the agent run `npm run prove` and report its result.
10. THE accuracy step SHALL have the agent run `npm run accuracy -- --all 100 --write`, so that the published table holds 100 rows per city across ten cities, Norfolk included. Task 35 wrote 20 rows per city, and this criterion replaces that figure. The final run is task 47 (Requirement 27), after the last checkpoint, the last prove step and the last crosscheck step, and so after the version task.
11. THE deploy step and the `prove:live` step SHALL be the only steps marked OWNER, in that order.
12. THE version task SHALL carry the mark "STOP: start only when the owner says kiro-power is done", and the agent SHALL do it by hand only after the Owner says so. The fix tasks and every step after them wait for the version task.
13. THE version task SHALL set the engine version to 0.12.0 in `packages/sources/package.json`, SHALL change only the `@aavi/sources` pin in `apps/web/package.json`, and SHALL change only the `@aavi/sources` entries in `package-lock.json`. The `@aavi/sources` entries are the dependency line under the `apps/web` package and the `packages/sources` package entry.
14. THE version of `apps/web` SHALL stay 0.1.0.
15. THE version task SHALL also update every test that pins 0.11.2.
16. THE tests SHALL keep the three extra tests of this spec: the scheme pairing test (Requirement 2), the test that the Prove_Live key list equals the Lookup_Route key list (Requirement 9), and the test for `structure.md` and the city-gate hint text (Requirement 12).
17. THE task list SHALL change no version number before the version task.
18. THE implementation SHALL change nothing under `packages/power`, the root `package.json`, or any `package-lock.json` line other than the `@aavi/sources` entries in the version task.
19. THE implementation SHALL run no `npm install` and no git command.
20. WHEN a fix has a test, THE test SHALL be shown to fail on the code before the fix and to pass after the fix.
21. THE implementation SHALL change no file under `docs/security/` and SHALL start only after the design and tasks documents exist. The check at each checkpoint that `docs/security` is unchanged SHALL NOT count changes to `docs/security/threat-model.md`, and SHALL require every other file under `docs/security/` to be unchanged.
22. THE implementation SHALL add no fixture that holds a family home's address, and SHALL use public or commercial buildings only (C40).
23. THE report step SHALL have the agent compare the new Accuracy_Table with the previous one and report every lookup whose answer changed, with the reason for each change. THE report step SHALL run after the accuracy step, including its repeat under criterion 4, and before the Owner deploy step.

### Requirement 19: Text the suffix reader cannot read is never "no suffix" (C7)

**User Story:** As a family in a house with a plain number, I want a record whose house number carries text the code cannot read to be left out, so that I am never shown another home's class because two unreadable values looked alike.

This requirement names a class of bug: a value that a reader cannot read, which the caller then treats as "nothing", so that "nothing" equals "nothing" and the row is kept. Today the row reader in `confirm.ts` (`rowSuffix`) falls back to the row text when a non-empty fraction column cannot be read, and an unreadable token after the house number reads as null. Pittsburgh's live parcel table holds 3,836 such fraction values on 11,586 parcels, for example "-307", "A-B", "REAR" and "E". The code before task 22 dropped any non-empty fraction column that differed. The task fixes every instance of the class, in every Dialect and every Spec shape.

#### Acceptance Criteria

1. THE Suffix_Reader SHALL return one of three answers for an address line: no suffix, a suffix, or an Unreadable_Suffix.
2. WHERE a Spec has a fraction column, WHEN the column holds non-empty text after trimming that is not a readable suffix, THE Suffix_Reader SHALL return an Unreadable_Suffix for that row.
3. WHEN the first token of an address line starts with the digits of the house number and carries anything else that is not a readable suffix, such as "414-1/2" or "123-307", THE Suffix_Reader SHALL return an Unreadable_Suffix.
4. WHEN the second token of an address line holds a digit, a slash or a fraction character such as "½" and is not a readable suffix, THE Suffix_Reader SHALL return an Unreadable_Suffix, except for an ordinal street word, which SHALL read as part of the street name. An ordinal is a second token of digits followed by ST, ND, RD or TH and nothing else ("14TH", "2ND", "3RD", "1ST"), so a line made of house number 1500, the ordinal 14TH, then ST and NW reads as no suffix. Any other second token that holds a digit stays an Unreadable_Suffix, such as "2B" or "14-TH".
5. WHEN the second token of an address line is two or more letters, THE Suffix_Reader SHALL read it as a street word, so that a line made of a house number, the word REAR, then ST reads as no suffix. THE design SHALL name this limit.
6. IF the Suffix_Reader returns an Unreadable_Suffix for a candidate row or for the Matched_Address, THEN THE Engine SHALL drop the row, so that an Unreadable_Suffix equals nothing, not even another Unreadable_Suffix.
7. WHEN a Spec has a letter fraction column, THE Engine SHALL join the house number and the column text with no space before reading them, as Pittsburgh writes "123A".
8. WHEN the Matched_Address has a house number joined to a letter, such as "123A", THE Engine SHALL ask a split-pattern filter for house number 123 only, with no suffix clause and no fraction column in the query, the same query as for a plain 123. THE local comparison SHALL then keep the rows whose suffix reads A, so that Pittsburgh's row with house number 123 and fraction column "A" is found end to end. Every record at 123 stays in view, so a duplicate written another way is still compared and still counts toward the record count (C7). THE house number SHALL reach the query only as a quoted value (C20).
9. THE task SHALL fix the same class in `address.ts` (`houseNumber` in the home key) and in `where.ts`, and SHALL search the whole of `packages/sources` for any other place that reads a house number or a suffix and treats unreadable text as none.
10. THE Property 14 test SHALL join the column to the house number exactly as the code does, with no space.
11. THE Property 7 test SHALL take its expected readings from a table written in the test, and SHALL NOT use the Suffix_Reader as its own oracle.
12. THE tests SHALL keep cases for a DC lettered street (house number 1500, the single letter K, then ST and NW) and a numbered street (house number 1500, the ordinal 14TH, then ST and NW) on both the Matched_Address side and the row side, each kept against an identical value, and a drop case for a second token "2B".
13. THE tests SHALL include drop cases, against a Matched_Address with a plain house number, for the fraction column values "E", "N", "AB", "REAR", "-307", "A-B", "½" and "1/2A", and for an address line whose second token is "2B".
14. THE tests SHALL include an end-to-end keep case for "123A" against Pittsburgh's split-pattern row, through the filter and the local comparison.
15. THE task SHALL lift the one-letter-street exclusion that task 22 added to `helpers/generators.ts` and `lookup.timeout.property.test.ts`.
16. THE tests SHALL include a test that the built split-pattern filter text for "123A" equals the built filter text for "123" and never names the fraction column.
17. THE Suffix_Reader result SHALL be a string, null or the symbol `UNREADABLE`. No reader result SHALL be written to JSON or printed as is. THE prove, crosscheck and accuracy commands, and the accuracy writers, SHALL print or write an Unreadable_Suffix as the word "unreadable".
18. THE tests SHALL include a test that the printed form and the JSON form of an Unreadable_Suffix are the word "unreadable".
19. THE verdict for a row or a Matched_Address that reads as an Unreadable_Suffix SHALL be `drop-fraction-differs`, because the row is dropped as a suffix that differs.

### Requirement 20: Words split where a letter meets a digit, and a denial reaches only the next word (C2)

**User Story:** As a family looking up a home, I want a raise-only field that names lead or galvanized to keep raising the answer when the city glues a digit to the word, so that "PB1" never reads milder than "PB".

This requirement names a class of bug: a word rule that is stricter than the city's writing, so a value that named lead before the rule changed no longer does. Today `wordsOf` takes runs of letters and digits, so "PB1", "LEAD2" and "3/4LEAD" no longer name lead, and "GIP1", "1GALV" and "GSLRR2" no longer name galvanized. A Denial_Word anywhere in the value also stops galvanized, so a raise-only "NO LEAD, GALVANIZED" on an unknown base answers unknown instead of galvanized requiring replacement. A Denial_Word anywhere also stops lead, so "LEAD - NOT REPLACED" and "PB, NO GOOSENECK" do not raise.

#### Acceptance Criteria

1. THE Names_Lead_Predicate SHALL split a normalized value into words at every change between a letter and a digit and at every other character that is not a letter or a digit.
2. WHEN a value holds the word LEAD or PB, THE Names_Lead_Predicate SHALL return true unless a Denial_Word sits directly before that LEAD or PB word.
3. WHEN a Denial_Word sits directly before a LEAD or PB word, THE Names_Lead_Predicate SHALL ignore only that word, so that "NOT LEAD OR PB" names lead through PB.
4. THE Names_Lead_Predicate SHALL treat the values "PB1", "LEAD2" and "3/4LEAD" as naming lead.
5. THE galvanized predicate SHALL apply the same word split and SHALL apply no Denial_Word, so that "GIP1", "1GALV", "GSLRR2" and "NO LEAD, GALVANIZED" each name galvanized.
6. THE `GALVANIZED_WORD` pattern SHALL go back to letters only.
7. WHEN a Raise_Only_Part value is "NO LEAD, GALVANIZED" and the base is unknown, THE classifier SHALL answer galvanized requiring replacement.
8. WHEN a Raise_Only_Part value is "LEAD - NOT REPLACED" or "PB, NO GOOSENECK", THE classifier SHALL raise the answer to lead.
9. THE tests SHALL include every value named in this requirement, each with the answer before the fix and the answer after it.
10. THE tests SHALL include a property test that a value which names lead under the old word split, where the old split takes runs of letters and digits, still names lead unless a Denial_Word sits directly before every LEAD and PB word in it. THE oracle SHALL be a word scan written in the test, and SHALL NOT call the Names_Lead_Predicate.
11. THE task SHALL fix every instance of the class: every code path and test that splits a value into words for a lead or galvanized decision SHALL use the one word split.

### Requirement 21: A hedged lead word in a raise-only part lifts the answer to unknown, never to lead (C2)

**User Story:** As a family looking up a home, I want a raise-only field that says lead is "likely", "could be" or "unknown" to lift a non-lead answer to unknown, so that an uncertain city note is neither ignored nor stated as fact.

This requirement records the Owner's choice of 3 December. `specs.leadWordHits.test.ts` lists class-map keys as Owner-approved exceptions, and no Owner approved most of them. Three are on Official_Parts, and the Owner's rule of 18 November covers them, because the city's official class decides: detroit `FEDERALCLASSIFICATION` "Lead Status Unknown", the denver `lsli_final_lead_cat` key, and nys `sl_category` "Unknown - Lead Status Unknown". Every key on a Raise_Only_Part leaves the list, whatever the count. The task removes each one it finds (dallas `utilmaterial` and `custmaterial`, nys `current_public_side_sl` and `customer_sl_material` are the known parts, and any other raise-only key goes with them).

#### Acceptance Criteria

1. WHEN a Raise_Only_Part value names lead and holds a Hedge_Word, THE classifier SHALL read that value's Word_Rule_Class as unknown.
2. WHEN a Raise_Only_Part value names lead and holds no Hedge_Word, THE classifier SHALL read that value's Word_Rule_Class as lead.
3. WHEN a Raise_Only_Part value has a Word_Rule_Class of unknown, THE classifier SHALL lift a base that ranks below unknown to unknown and SHALL change no other base.
4. WHEN a Raise_Only_Part value is a Hedged_Lead_Name, THE classifier SHALL NOT also apply a galvanized word in the same value, so that "Unknown but could be lead including lead-lined galvanized" gives unknown.
5. THE classifier SHALL set the class of a Raise_Only_Part to the more severe of its Class_Map class and its Word_Rule_Class, whether or not the Class_Map lists the value.
6. THE classifier SHALL NOT lower a base of lead or of galvanized requiring replacement for a Hedged_Lead_Name.
7. THE Exception_List SHALL hold only keys of Official_Parts, and the Class_Map spec test SHALL refuse any key of a Raise_Only_Part found in it.
8. THE Exception_List SHALL keep only the three Official_Part keys named above and SHALL drop every Raise_Only_Part key it holds, whatever the count. THE task SHALL remove each raise-only key it finds and SHALL NOT stop at a fixed number.
9. THE Hedge_Word list SHALL exist in one place, in `leadWord.ts`, beside the Names_Lead_Predicate.
10. THE tests SHALL include Dallas with every status non-lead and `utilmaterial` "Unknown - Likely Lead", answering unknown, and the same with "UNKNOWN - LIKELY LEAD".
11. THE tests SHALL include nys with `sl_category` "non-lead" and `current_public_side_sl` "Unknown but could be lead", answering unknown.
12. THE tests SHALL include a property test that a Hedged_Lead_Name never lowers a base of lead or of galvanized requiring replacement, and lifts a non-lead base to unknown. THE oracle SHALL be a table written in the test.
13. THE task SHALL fix every instance of the class: every key that an Owner has not approved and that a test list holds as an exception SHALL be found by searching the test folders for each exception list, and SHALL be removed or approved.
14. THE tests SHALL include, on the St. Louis Spec with a non-lead base, the three raise-only values "LIKELY LEAD", "LEAD, STATUS UNKNOWN" and "COULD BE LEAD", each giving unknown, and the three values "NON-LEAD", "NOT LEAD" and "NO LEAD", each raising nothing.

### Requirement 22: One deadline covers a whole lookup (C21)

**User Story:** As the Owner, I want a lookup to finish inside one fixed time, so that a slow geocoder followed by a slow city server never adds up to a request longer than the page waits.

The Lookup_Route runs the Census geocode (`net.ts`, 10 seconds), then the candidates on a fresh 25-second timer (`route.ts`), or EPA (`epa.ts`, 8 seconds). That is about 35 seconds in all. Task 27 named this route and changed nothing. This requirement corrects that.

#### Acceptance Criteria

1. WHEN the Lookup_Route starts a lookup, THE Lookup_Route SHALL create one Lookup_Deadline of 30 seconds before the geocode and SHALL pass it down to every outside call. THE `guardedFetch` function SHALL receive the deadline and SHALL NOT create one.
2. THE Engine SHALL give each outside call of the lookup the lesser of its own limit and the time that remains on the Lookup_Deadline.
3. IF the Lookup_Deadline has passed, THEN THE Engine SHALL start no further outside call, and THE Lookup_Route SHALL give the existing could-not-answer reply, which is source-unavailable with no class.
4. THE task SHALL search `apps/web` and `packages/sources` for every other chain of outside calls that one request or one command runs in sequence, and SHALL give each chain the same treatment.
5. THE Site and the Engine SHALL share one copy of the deadline functions, so that the Count_Route and the Lookup_Route use the same arithmetic.
6. THE tests SHALL include a geocode that takes 9.5 seconds followed by a candidate call that never answers, and SHALL assert that the lookup ends by 30 seconds.
7. THE tests SHALL include a geocode that uses the whole Lookup_Deadline, and SHALL assert that no candidate call starts.
8. THE tests SHALL include a property test that for any geocode time and any candidate time the lookup ends by 30 seconds plus one scheduling tick, and that no call starts once the remaining time is zero.
9. THE tests SHALL include a route whose first call starts 29 seconds after entry, and SHALL assert that the call gets 1 second and not 30.

### Requirement 23: Every outside text a command prints goes through printable() (C49, pre-existing)

**User Story:** As the Owner reading a command's output, I want text from a city or from Census to appear escaped, so that a bidirectional control character in a city's data cannot rewrite what I read.

`packages/sources/scripts/prove.ts` prints the Census matched line raw at lines 79 and 106, while it prints part values through `printable()` at line 67. This finding is older than the second wave.

#### Acceptance Criteria

1. THE prove command SHALL print the Census matched line as Printable_Text at both of its print sites.
2. THE prove, crosscheck, accuracy, census and gate commands SHALL print every text that came from a city, from Census or from EPA as Printable_Text.
3. THE task SHALL fix every instance of the class: it SHALL search `packages/sources/scripts` for every `out(`, `console.log` and template line that holds an outside value, and SHALL give each the same escape.
4. WHERE the search finds more than one copy of `printable()`, THE task SHALL keep one and make the other callers use it (C8).
5. THE tests SHALL include a Census line holding a bidirectional control character, and SHALL assert that the prove command prints it escaped.
6. THE tests SHALL include a property test that for any outside text the printed line holds no character outside printable ASCII.
7. THE prove, crosscheck and accuracy commands SHALL print an Unreadable_Suffix as the word "unreadable" and SHALL NOT print a Suffix_Reader result as is (Requirement 19.17).

### Requirement 24: `storeSettings` refuses a setting that node-postgres would treat as unset (C23)

**User Story:** As the Owner, I want a database URL that node-postgres would partly ignore to be refused at start, so that no `PG` variable fills a gap the URL seems to fill.

A URL with port 0 passes today, and node-postgres treats 0 as unset, so `PGPORT` reaches the client. This is a nit with a real path.

#### Acceptance Criteria

1. IF the port of a database URL is not a whole number from 1 to 65535, THEN `storeSettings` SHALL refuse the URL with an error that names only the variable.
2. THE `storeSettings` function SHALL refuse a URL in which any text setting is empty.
3. WHEN `PGPORT` is set and the URL has a valid port, THE client built from `storeSettings` SHALL use the URL's port.
4. THE tests SHALL include a URL with port 0 and a URL with port 65536, each refused, and a case with `PGPORT` set in which the client's port equals the URL's port.
5. THE tests SHALL include a property test that for any integer port, the URL is accepted if and only if the port is from 1 to 65535, and the error text holds no part of the URL.

### Requirement 25: The deploy guide states the owner URL form (no invariant)

**User Story:** As the Owner running setup and migration, I want the deploy guide to say what form the owner URL must take, so that a Neon default string does not fail at start.

#### Acceptance Criteria

1. THE `docs/deploy.md` file SHALL say that the owner URL must end with no query or with exactly `?sslmode=verify-full`, as `setup.mjs` and `migrate.mjs` now require.
2. THE `docs/deploy.md` file SHALL say how to change Neon's default connection string to that form.
3. THE `docs/deploy.md` file SHALL give the form without a real password, host or database name.
4. THE tests SHALL include a test that reads `docs/deploy.md` and fails when it does not name `sslmode=verify-full`.

### Requirement 26: The test rule for Requirements 19 to 25

**User Story:** As the Owner, I want each fix proven by a test that failed first for the right reason, so that a green run means the fix works and not that the test was written to pass.

#### Acceptance Criteria

1. WHEN a fix task of Requirements 19 to 25 runs, THE agent SHALL write the tests first, run them against the code as it is, and record the failing line in the task before any code edit.
2. A test that fails only because a name, a signature or a test seam is new SHALL NOT count as failing. WHERE a test needs a new seam, THE agent SHALL add the bare seam first, with no change of behavior, and then run the tests.
3. THE oracle of a test SHALL NOT be the function under test.
4. EACH fix task SHALL open with a "Class of bug" line and a search instruction, in the style of tasks 22 to 29, and SHALL fix every instance of the class.
5. EACH fix task SHALL carry a `Files:` line, and no two tasks in one wave SHALL write the same file. The checkbox status of `tasks.md` is written for every task and is not counted as a shared file.

### Requirement 27: Final runs after the second wave (C2, C21, C40)

**User Story:** As the Owner, I want the final checks to run on the finished code and report what changed, so that I deploy with the numbers in front of me.

#### Acceptance Criteria

1. THE task list SHALL end the second wave with a checkpoint, then the prove run, then the crosscheck runs, then the accuracy run, then the Owner deploy step.
2. WHEN the agent runs `npm run prove`, THE agent SHALL report that all ten cities pass.
3. WHEN the agent runs `npm run crosscheck` for each of the ten cities, THE agent SHALL report that no row is less severe, and SHALL list the rows whose class changed under Requirements 20 and 21, by city, value and count.
4. IF any crosscheck row becomes less severe, THEN THE agent SHALL stop and report it (C2).
5. WHEN the agent runs `npm run accuracy -- --all 100 --write`, THE published table SHALL hold 100 rows per city across ten cities.
6. THE agent SHALL report the wrong-record, less-severe and more-severe counts from the accuracy run, and for every more-severe answer SHALL report whether it is multi-record.
7. THE agent SHALL print no address in any report (C40).

### Requirement 28: The candidate filter asks for the house number and the street's core word (C2, C7, C9)

**User Story:** As a family looking up a home, I want every record of my home fetched even when the city writes the street another way, so that a second record that holds the lead class is never left out of the answer.

#### Acceptance Criteria

1. THE Engine SHALL compute the Core_Word of a home from the words of the home key's street part: drop each Direction_Word and each Street_Type_Word, and keep the longest word left, the first one on a tie.
2. IF no word is left after the drop, THEN THE Engine SHALL use the whole street part as the Core_Word, as the filter does today.
3. THE Engine SHALL keep one list of Street_Type_Words in `where.ts`: ST, STREET, AVE, AV, AVENUE, RD, ROAD, DR, DRIVE, LN, LANE, BLVD, BOULEVARD, CT, COURT, PL, PLACE, WAY, TER, TERRACE, CIR, CIRCLE, PKWY, PARKWAY, HWY, HIGHWAY, TRL, TRAIL, SQ and SQUARE.
4. THE Engine SHALL use these Direction_Words: N, S, E, W, NE, NW, SE, SW, NORTH, SOUTH, EAST and WEST.
5. WHEN a Spec has the split pattern, THE Candidate_Filter SHALL read `<houseNumberField> = <n> AND (<alternatives>)`, where `<n>` is the home's house number, `<core>` is the Core_Word, and the alternatives are `UPPER(<addressField>) LIKE '<core>'`, `LIKE '<core> %'`, `LIKE '% <core>'` and `LIKE '% <core> %'`, joined with OR inside one pair of brackets.
6. WHEN a Spec has the spaced or the plain pattern, THE Candidate_Filter SHALL read the same four alternatives with the line number in front, joined with OR inside one pair of brackets: `'<lineNumber> <core>'`, `'<lineNumber> <core> %'`, `'<lineNumber> % <core>'` and `'<lineNumber> % <core> %'`, where `<lineNumber>` is the first token of the matched line.
7. THE Candidate_Filter SHALL keep its town clause, its ZIP clause, its exclusion clause, its quoting and its refusal of `%` and `_` unchanged (C20).
8. THE Candidate_Filter text for a home written with a joined letter, such as 123A, SHALL equal the Candidate_Filter text for the digits alone, and SHALL NOT name the fraction column (Requirement 19.16).
9. THE Candidate_Filter SHALL only narrow. THE local comparison SHALL still decide the match (C9).
10. WHEN a record of the same home is written with the street type missing, with the other spelling of the type, with the direction word missing, or with an extra direction word, THE Candidate_Filter SHALL match that record's address text for each of the split, spaced and plain patterns, so that the record is fetched and its class counts in the answer (C2, C7).
11. THE design SHALL state the residual limit: a record written with a different street word is still not fetched, such as an abbreviation of a long name or a spelled-out form of an ordinal street.
12. THE tests SHALL include a property test over random street names, Direction_Words and Street_Type_Words. A row text made from the home's number and Core_Word, with any direction word and street type around it, SHALL match the built filter, and a row text that differs from the confirmed line only by one of the four differences of criterion 10 SHALL match for each pattern. THE oracle SHALL be a small LIKE evaluator in the test, written with its own regular expression, and SHALL NOT call the code under test.
13. THE tests SHALL include an end-to-end case of two records for one home, one with the number and the street name only and the lead class, and one with the number, a direction word, the name and the type and a non-lead class, with a fake geocoder that maps both texts and the typed address to the same matched line. THE answer SHALL keep both records, count 2, and read lead.
14. EACH new test of criteria 12 and 13 SHALL fail on the code as it is today for the reason in its task (Requirement 26.1).
15. THE tests and the spec text SHALL write addresses only as shapes that `packages/sources/test/privacy.test.ts` allows: pinned public buildings and their allowed variants, or text built from parts. No test SHALL invent a house number on a real street (C40).
16. WHEN the code change is made, THE agent SHALL rebuild the Engine once, run the Engine and site tests, `npm run prove` and the Crosscheck command, and run the accuracy command again for `--all 100 --write`, and SHALL report each result without an address.
17. IF the accuracy run reports a wrong-record, less-severe, near-miss-matched or more-severe-one-record answer, THEN THE agent SHALL stop, report the diagnostic lines, and SHALL NOT rerun the command to draw new rows.
18. THE Candidate_Filter SHALL ask for the Core_Word as a whole word: alone, first, last or in the middle of the street text, with a space or the end of the text on each side.
19. WHEN another street's name only holds the Core_Word inside a longer word (a longer name that starts with it, ends with it or holds it, a one-letter street inside any name, or a numbered street inside a longer number), THE Candidate_Filter SHALL NOT match that street's address text, so that look-alike streets do not fill the candidate list and force a non-answer.
20. THE tests SHALL include a property test of criterion 19 for each pattern, with the LIKE oracle of criterion 12, and each SHALL fail on a filter that matches the Core_Word anywhere in the text.
