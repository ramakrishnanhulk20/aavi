# Requirements Document

## Introduction

This feature is milestone M4 for `@aavi/sources` in `packages/sources`. It builds on the 0.7.0 package. The package version becomes 0.8.0. It makes six changes:

1. One matcher, `matchAddress`, that returns the record ids of the rows it kept.
2. A visitor's pick, so that an address the Geocoder finds more than once gives the visitor a short list of the Geocoder's own lines to choose from.
3. An accuracy command that draws real rows from each city, types their addresses as a visitor would, and counts whether the matcher found the same record, and whether the class agrees. It publishes the counts in `docs/accuracy.md` and `docs/accuracy.json`.
4. Detroit's own material codes, added to both of Detroit's raise-only class maps.
5. Two Detroit demo buildings in the proof command.
6. Confirmation of the address: the Matcher answers only when the visitor's text already is the address the Geocoder found. When the Geocoder found one different address, the visitor is shown that address and confirms it by typing it back.

What exists today, read from the 0.7.0 code:

- `lookup` in `src/lookup.ts` runs the whole matching sequence and then builds the Answer. A Geocoder result with more than one match gives `{ state: 'more-than-one-address' }` with no list.
- `confirmCandidates` in `src/confirm.ts` keeps a candidate row only when the Geocoder, given the row's own address, returns exactly one match equal to the visitor's matched address (C9, C7).
- `runSample` in `src/sample.ts` draws random rows one at a time with `queryAddressAt` and looks each one up with `sampleInput` text. It reads only the row's address and ZIP.
- `scripts/prove.ts` runs one block per registered source for a public building from `scripts/buildings.ts`.
- The Matcher's comparison uses the Geocoder's matched address and never the visitor's typed text. The Geocoder corrects an address that does not exist into the nearest real one. On public buildings, "1500 N Marilla St" in Dallas came back as "1500 MARILLA ST", "1200 Market Ave" in St. Louis came back as "1200 MARKET ST", and "10A W 14th Ave Pkwy" in Denver came back as "10 W 14TH AVE". The Matcher then answered for a home the visitor never named. In 9 of the 11 proof and demo buildings, a swapped direction or suffix returned the building's own record. Requirement 18 closes this. The near-miss check of Requirement 7 found the flaw, and its rule that `near-miss-matched` fails the city stays.
- The classifier is `classifyRecord`. The only address comparison the package has is the Geocoder's `matchedAddress` (C8).

Safety invariants that every requirement below must keep: C1, C2, C3 (every failure is a non-answer with no class), C7 (one home or no answer), C8 (one normalizer, one classifier, no matching rule written twice), C9 (the city's filter only narrows), C11 (the visitor names the home: the server answers only for the address the visitor typed or confirmed, and never takes the first match), C20, C21 (every query and response is bounded), C27 (a response carries the one matched record and nothing about neighbours), C40 (no address is logged, stored or put in a URL). The word "safe" is not used in any product text, code string or published file (C4).

Out of scope: the website and any HTTP route, routing between sources, New York City, the Crew App, and every part of the threat model text except C3 and C11, which Requirement 21 changes. No git command is run. No ids are sent in any response yet.

The two Detroit demo buildings in Requirement 14 are not family homes. The City of Detroit parcel layer `parcel_file_current` (https://services2.arcgis.com/qvkbeam7Wirps6zC/arcgis/rest/services/parcel_file_current/FeatureServer/0) lists 10062 Yosemite as parcel 14012860., property class 201 COMMERCIAL-IMPROVED, use STORE-RETAIL, owned by the City and built in 1921. It lists 13651 E McNichols as parcel 21020314.002L, class 201, owned by the library commission. Each has one service line row. They are held only in `scripts/buildings.ts`, split into number and street, as for the nine public buildings.

## Glossary

- **Sources_Package**: The `@aavi/sources` package in `packages/sources`.
- **Spec**: A source data file in `packages/sources/sources/<key>.json`.
- **Registry**: `src/specs.ts`, which holds the nine Specs in a fixed order and offers `specFor`.
- **Lookup**: The function `lookup` in `src/lookup.ts`.
- **Matcher**: The new exported function `matchAddress(spec, typedAddress, deps)` in `src/lookup.ts`.
- **Matched_Result**: The Matcher's success value `{ state: 'matched', matchedAddress, kept }`.
- **Non_Answer**: A result with a `state` and no class (C3).
- **Choices_Result**: The Non_Answer `{ state: 'more-than-one-address', choices }`, with `choicesCut: true` when the list was cut.
- **Same_Line**: The new exported function `sameLine(typed, matched)` in `src/address.ts`, defined in Requirement 18.
- **Confirm_Result**: The Non_Answer `{ state: 'confirm-address', choices }`, where `choices` holds exactly one string, the Geocoder's `matchedAddress`.
- **Choice**: One string in `choices`, a `matchedAddress` text from the Geocoder.
- **Geocoder**: The Census geocoder call in `src/geocode.ts`.
- **Feed**: `src/feed.ts` and the three dialect files, which build and read every request to a source.
- **Kept_Row**: A candidate row that `confirmCandidates` kept.
- **Row_Id**: The dialect's own row identifier, written as text: `OBJECTID` for ArcGIS, `:id` for Socrata and `_id` for CKAN.
- **Sampled_Row**: A row the accuracy command drew from a city's layer.
- **Own_Class**: The overall class that `classifyRecord` gives the Sampled_Row alone.
- **Accuracy_Command**: The script `scripts/accuracy.ts`, run as `npm run accuracy`, and the code in `src/` that it calls.
- **Outcome**: The one result the Accuracy_Command assigns to each drawn row, listed in Requirement 5.
- **Same_Record**: An Outcome where an answer's Kept_Rows include the Sampled_Row's Row_Id.
- **Wrong_Record**: An Outcome where an answer's Kept_Rows do not include the Sampled_Row's Row_Id.
- **Row_Test**: The new exported function `rowPasses` in `src/confirm.ts` that holds the per-row test of `confirmCandidates`: the town check, the ZIP check, the Geocoder call on `rowQuery(spec, rowAddress, zip)`, and the rule that the Geocoder returns exactly one match whose `matchedAddress` equals the target. It returns one Row_Verdict.
- **Row_Verdict**: One word from this fixed set, returned by the Row_Test: `keep`, `drop-town-differs`, `drop-zip-differs`, `drop-geocodes-elsewhere`, `unconfirmed-town-unusable`, `unconfirmed-zip-unusable`, `unconfirmed-address-unusable`, `unconfirmed-geocoder-matches-not-one`.
- **Draw_Failure**: A draw whose read of the drawn row fails with a named reason, such as `timeout`, `transport-limit`, `feed-error` or `bad-shape`.
- **Failed_Draw_Cap**: The larger of 3 and 10 percent of the requested count.
- **Space_Call**: The call `querySampleSpace`, which reads the size of the layer before any row is drawn.
- **Route**: How a Same_Record or Wrong_Record answer was reached: `direct` when the first Matcher call matched, `confirmed` when it matched after a Confirm_Result, `picked` when it matched after a Choices_Result.
- **Wrong_Record_Line**: The one line that the Accuracy_Command prints for each Wrong_Record, defined in Requirement 25.
- **Visitor_Pick**: The accuracy step that acts as a visitor who knows their own address and chooses one Choice.
- **Near_Miss_Form**: One of the five altered addresses of Requirement 7.
- **Address_Shape**: One name from the fixed list in Requirement 8: `number-missing-or-zero`, `number-range`, `fraction`, `letter-after-number`, `unit-word`, `none-of-these`.
- **City_Verdict**: The line `accuracy: pass` or `accuracy: fail <reason>` printed for one city.
- **Accuracy_Files**: `docs/accuracy.md` and `docs/accuracy.json`.
- **Detroit_Spec**: `packages/sources/sources/detroit.json`.
- **Material_Code**: A value of Detroit's coded value domain `dWaterPipeMaterial`, read from the layer's `?f=json`.
- **Demo_Table**: The `DEMO` table in `scripts/buildings.ts`.
- **Prove_Command**: The script `scripts/prove.ts`, run as `npm run prove`.
- **Gate_Hook**: The `city-gate` hook that runs on a save of a file in `packages/sources/sources/`.
- **Scripted_Fetch**: The fake `fetch` that tests use to give recorded replies in a fixed order.
- **Draw_Read**: The function `queryRowAt` in `src/sample.ts`, which reads the whole drawn row at a sample position for the Accuracy_Command.
- **Id_Step**: The request that `queryAddressAt` makes at a sample position, built by `addressAtUrl` and read by `readAddressAt`, which returns the row id.
- **Row_Step**: The call `queryRowById`, which reads one whole row by its Row_Id with the accuracy fields.
- **Two_Step_Dialect**: A dialect that has an Id_Step followed by a by-id read, which is Socrata.
- **Draws_Failed_Lines**: The lines `draws failed: <total>` and, for each reason that occurred, `draws failed <reason>: <n>`, defined in Requirement 28.

## Requirements

### Requirement 1: One matcher shared by Lookup and the accuracy command

**User Story:** As a maintainer, I want one function that finds the matching rows, so that no matching rule exists twice and the accuracy numbers describe what a visitor really gets.

#### Acceptance Criteria

1. THE Sources_Package SHALL export `matchAddress(spec, typedAddress, deps)` from `src/lookup.ts`.
2. WHEN the Matcher is called, THE Matcher SHALL run every step that Lookup runs before it builds an Answer: the Spec check, the typed text check, the Geocoder call, the Same_Line check of Requirement 18, the Candidate_Filter, the candidate query, `confirmCandidates`, and the check that an unconfirmed row is more severe than the kept rows.
3. WHEN every step succeeds and at least one row is kept, THE Matcher SHALL return a Matched_Result that holds the Geocoder's `matchedAddress` and the Kept_Rows.
4. IF any step ends in a Non_Answer, THEN THE Matcher SHALL return that Non_Answer with the same state that Lookup returns today for the same replies, except where Requirement 18 gives the Confirm_Result.
5. WHEN the Matcher returns a Matched_Result, THE Lookup SHALL build its Answer from that result with `buildAnswer`, and for a `layer-edit` Spec SHALL add the layer date as it does today.
6. THE Lookup SHALL contain no call to the Geocoder, the Feed or `confirmCandidates` outside the Matcher.
7. IF the Matcher throws inside any step, THEN THE Matcher SHALL return the Non_Answer `source-unavailable`.
8. FOR ALL typed texts where Same_Line is true against the single Geocoder match, THE Lookup SHALL return the same state as the Matcher, and an Answer byte for byte equal to the Answer that 0.7.0 gives for the same replies, and FOR ALL other typed texts with one Geocoder match, THE Lookup SHALL return the Confirm_Result. THE test suite SHALL keep the frozen 0.7.0 oracle for the first case.
9. THE Matcher SHALL NOT call the layer date read, because that read happens only for an Answer.

### Requirement 2: Row ids on every kept row

**User Story:** As a maintainer, I want each kept row to carry its Row_Id, so that the accuracy command can tell whether the matcher found the very record that was drawn.

#### Acceptance Criteria

1. WHEN the Feed builds a candidate query, THE Feed SHALL also ask for the dialect's Row_Id: `OBJECTID` for ArcGIS, `:id` for Socrata and `_id` for CKAN.
2. WHERE the Spec is CKAN with an address table, THE Feed SHALL read the `_id` of the table that the sample draws its rows from, written with that table's alias.
3. THE design document SHALL name that table and say why its `_id` identifies the sampled record.
4. THE Feed SHALL write the Row_Id as text on each candidate row, in a property that `classifyRecord`, `buildAnswer` and `confirmCandidates` do not read.
5. IF a candidate reply row has no Row_Id, or a Row_Id that is neither a non-negative whole number nor a non-empty text, THEN THE Feed SHALL return a failed outcome and THE Matcher SHALL return the Non_Answer `source-unavailable`.
6. THE Matcher SHALL NOT return a Matched_Result that holds a Kept_Row without a Row_Id.
7. THE Answer SHALL keep its current shape, with no Row_Id property and no new property.
8. THE Row_Id SHALL NOT be a declared field of any Spec, and THE Validator SHALL keep refusing a declared field named `_id`.
9. THE Matcher SHALL NOT send a Row_Id in any response, URL or log (C27, C40).
10. THE candidate query SHALL keep its row limit, its timeout and its size cap (C21).

### Requirement 3: The visitor picks when the Geocoder finds several addresses

**User Story:** As a visitor whose typed address matches several places, I want to see the Geocoder's lines and choose mine, so that the server never guesses which one I meant.

#### Acceptance Criteria

1. WHEN the Geocoder returns two or more matches, THE Matcher and THE Lookup SHALL return a Choices_Result and SHALL send no candidate query.
2. THE Choices_Result `choices` SHALL hold the Geocoder's `matchedAddress` strings in the Geocoder's order, with exact duplicates removed, at most 10 strings.
3. WHEN more than 10 strings remain after duplicates are removed, THE Choices_Result SHALL hold the first 10 and SHALL carry `choicesCut: true`.
4. WHILE 10 or fewer strings remain, THE Choices_Result SHALL have no `choicesCut` property.
5. THE Choices_Result SHALL hold each Choice as a string only, with no class, no record, no coordinate and no id.
6. THE Choices_Result SHALL have exactly the properties `state`, `choices` and, when cut, `choicesCut`.
7. THE Sources_Package SHALL give every Non_Answer other than the Choices_Result and the Confirm_Result exactly one property, `state` (C3).
8. IF any Geocoder match has no `matchedAddress` text, THEN THE Matcher SHALL return the Non_Answer `source-unavailable`.
9. WHEN a visitor's chosen line is passed back as the typed address and the Geocoder returns one match, THE Lookup SHALL apply Requirement 18 to that match, so that it answers when Same_Line is true and returns the Confirm_Result otherwise.
10. WHEN a chosen line is passed back and the Geocoder returns several matches again, THE Lookup SHALL return a Choices_Result again.
11. THE Sources_Package SHALL NOT choose any match on its own when the Geocoder returns several (C11).
12. THE `NonAnswer` type SHALL describe the Choices_Result and the Confirm_Result, and THE sample's state list SHALL still name every state that Lookup can return.

### Requirement 4: The accuracy command and its draw

**User Story:** As the owner, I want to run one command that measures how well the matcher finds the right record in each city, so that I can publish the numbers.

#### Acceptance Criteria

1. THE Accuracy_Command SHALL run as `npm run accuracy -- <key> <count>` and as `npm run accuracy -- --all <count> [--write]`, from the repository root and from `packages/sources`.
2. THE package script SHALL be `node --dns-result-order=ipv4first dist/scripts/accuracy.js`, and THE root `package.json` SHALL forward `accuracy` to the package as it does for `sample`.
3. THE Accuracy_Command SHALL read its source with `resolveSource` and its token with `depsFromEnv`, as `scripts/sample.ts` does.
4. THE Accuracy_Command SHALL parse the count with `parseCount`, so that only a plain decimal from 1 to 100 is accepted.
5. IF the arguments are anything other than the two forms in criterion 1, THEN THE Accuracy_Command SHALL print one usage line, run nothing and exit with code 2.
6. IF `--write` is given without `--all`, THEN THE Accuracy_Command SHALL treat it as a usage error.
7. IF the key is not in the Registry, THEN THE Accuracy_Command SHALL print `error: unknown-source`, make no network call and exit with code 1.
8. THE Accuracy_Command SHALL draw rows with the sample's draw: random row ids from `selectIndices` and `deps.randomInt`, one row and one lookup at a time.
9. WHEN a row is drawn, THE Accuracy_Command SHALL read the row's Row_Id, its own address, its ZIP when the Spec declares a ZIP field, and every field that `classifyRecord` reads, using the read that Requirement 27 states.
10. IF the Space_Call fails with a named reason, THEN THE Accuracy_Command SHALL print `error: <reason>` with the reason only, count that city as not finished and fail that city.
11. IF the read of a drawn row fails, THEN THE Accuracy_Command SHALL apply Requirement 23 and SHALL NOT end the city for that failure alone.
12. THE Accuracy_Command SHALL hold each drawn address, Row_Id and raw value only in local variables of the iteration (C40).

### Requirement 5: One outcome for every drawn row

**User Story:** As the owner, I want every drawn row to land in exactly one outcome, so that the table adds up.

#### Acceptance Criteria

1. WHEN a row is drawn, THE Accuracy_Command SHALL compute the Own_Class by calling `classifyRecord` on that row alone.
2. WHEN a row has a usable address, THE Accuracy_Command SHALL build the typed text with `sampleInput` and call the Matcher.
3. IF the row has no usable address, or `sampleInput` gives no text, THEN THE Accuracy_Command SHALL assign the Outcome `unresolved` and make no lookup.
4. WHEN the Matcher returns a Matched_Result whose Kept_Rows include the Sampled_Row's Row_Id, THE Accuracy_Command SHALL assign the Outcome Same_Record.
5. WHEN the Matcher returns a Matched_Result whose Kept_Rows do not include the Sampled_Row's Row_Id, THE Accuracy_Command SHALL assign the Outcome Wrong_Record.
6. WHEN the Matcher returns a Non_Answer other than a Choices_Result or a Confirm_Result that the Visitor_Pick resolves, THE Accuracy_Command SHALL assign the Outcome of that state.
7. WHEN the Visitor_Pick cannot choose, THE Accuracy_Command SHALL assign the Outcome `visitor-could-not-pick`.
8. WHEN the Outcome is Same_Record, THE Accuracy_Command SHALL compare the class of the answer built from the Kept_Rows with the Own_Class, using `buildAnswer`, and SHALL count exactly one of: same, ours more severe, ours less severe.
9. WHEN the Outcome is Same_Record and ours is more severe, THE Accuracy_Command SHALL also count whether the answer holds more than one record.
10. THE Accuracy_Command SHALL rank classes with `SEVERITY_ORDER` and SHALL NOT write a second ranking.
11. FOR ALL rows that were read successfully, THE Accuracy_Command SHALL count the row in exactly one of: `unresolved`, Same_Record, Wrong_Record, a non-answer state, or `visitor-could-not-pick`.
12. THE Accuracy_Command SHALL count the Sampled_Row's lookup time for the median, from the first Matcher call to the last for that row, including a Visitor_Pick call.

### Requirement 6: The Visitor_Pick acts like a visitor who knows their own address

**User Story:** As the owner, I want the accuracy run to pick a Choice the way a real visitor would, so that a Choices_Result does not hide the matcher's quality.

#### Acceptance Criteria

1. THE Sources_Package SHALL move the per-row test of `confirmCandidates` into the Row_Test, and `confirmCandidates` SHALL call the Row_Test with the visitor's town, ZIP and matched address, and SHALL map each Row_Verdict to keep, unconfirmed or drop as Requirement 24 states, with the same results as in 0.7.0.
2. WHEN the Matcher returns a Choices_Result, THE Visitor_Pick SHALL call the Row_Test once per Choice, with that Choice's town, ZIP and matched address standing in for the visitor's, and SHALL keep the Choices for which the Sampled_Row gets the Row_Verdict `keep`.
3. THE Choices_Result SHALL stay strings only, and THE design SHALL decide how the Visitor_Pick obtains each Choice's town and ZIP.
4. IF the Spec declares neither a ZIP field nor a locality city, THEN THE Accuracy_Command SHALL keep no Choice and assign `visitor-could-not-pick`.
5. WHEN exactly one Choice is kept, THE Accuracy_Command SHALL type that Choice back as the typed address, call the Matcher once more, and continue with that result.
6. IF zero Choices or more than one Choice are kept, THEN THE Accuracy_Command SHALL assign `visitor-could-not-pick` and make no further call.
7. IF the second Matcher result is again a Choices_Result, THEN THE Accuracy_Command SHALL assign the Outcome `more-than-one-address` and SHALL NOT pick again.
8. THE Accuracy_Command SHALL NOT take a Choice by position, and SHALL NOT take a Choice because it is the first.
9. THE Row_Test SHALL be the only row-against-address comparison in the Sources_Package, used by `confirmCandidates`, the Visitor_Pick and their tests (C8).

### Requirement 7: The near-miss check

**User Story:** As the owner, I want proof that a slightly wrong address never lands on a real record, so that a typo does not give a family another home's answer.

#### Acceptance Criteria

1. WHEN a row's Outcome is Same_Record, and fewer than 10 rows of that city have been near-miss checked, THE Accuracy_Command SHALL build up to five Near_Miss_Forms from the row's own address and look up each one.
2. THE five Near_Miss_Forms SHALL be: the house number plus 2; the house number with `A` appended; the house number with ` 1/2` appended; the first directional swapped (N with S, E with W), or `N` added before the street name when the address has no directional; and the suffix swapped, where `ST` becomes `AVE` and any other suffix becomes `ST`.
3. THE Accuracy_Command SHALL type each Near_Miss_Form with the same rule as `sampleInput`, so that the ZIP or the city text is added as for a normal lookup.
4. IF a Near_Miss_Form cannot be built from the row's address, THEN THE Accuracy_Command SHALL skip that form and SHALL NOT count it as tried.
5. WHEN a Near_Miss_Form's first lookup returns an answer whose Kept_Rows include the Sampled_Row's Row_Id, without any confirmation or pick, THE Accuracy_Command SHALL count one `near-miss-matched`.
6. WHEN a Near_Miss_Form's first lookup returns a Confirm_Result or a Choices_Result, THE Accuracy_Command SHALL count one `near-miss shown for confirmation` and SHALL count nothing against the city.
7. THE Accuracy_Command SHALL count every Near_Miss_Form it looked up in `near-miss tried`.
8. THE Accuracy_Command SHALL NOT include a Near_Miss_Form lookup in the median time.
9. THE Accuracy_Command SHALL make each Near_Miss_Form lookup one at a time, as the sample does.

### Requirement 8: The refusal breakdown

**User Story:** As the owner, I want to know what kinds of addresses get refused, so that I can see whether refusals are reasonable.

#### Acceptance Criteria

1. WHEN a row's Outcome is a non-answer state or `visitor-could-not-pick`, THE Accuracy_Command SHALL count the row's Address_Shape.
2. THE Accuracy_Command SHALL give each such row exactly one Address_Shape from this list: house number missing or 0; a number range such as 12-14; a fraction; a letter after the number; a unit word (APT, UNIT, STE, #, REAR, BLDG and the like); none of these.
3. WHEN a row matches more than one shape, THE Accuracy_Command SHALL apply the shapes in the order listed in criterion 2 and use the first that matches.
4. WHEN a row's first Matcher result was a Choices_Result, whether or not the Visitor_Pick resolved it, THE Accuracy_Command SHALL count whether the Choices differ only by ZIP or town, or by the street part.
5. THE Accuracy_Command SHALL treat the street part of a Choice as the text before its first comma.
6. THE Accuracy_Command SHALL print the breakdown as shape names and counts only.

### Requirement 9: The per-city report and verdict

**User Story:** As the owner, I want one clear pass or fail for each city, so that I know when a number needs attention.

#### Acceptance Criteria

1. WHEN a city's run ends, THE Accuracy_Command SHALL print for that city, in numbers only: drawn, unresolved, answered, same-record and wrong-record.
2. THE Accuracy_Command SHALL also print: class same, ours more severe, ours more severe with more than one record, and ours less severe.
3. THE Accuracy_Command SHALL also print: each non-answer state, `visitor-could-not-pick`, the refusal breakdown, and the draws failed of Requirement 23.
4. THE Accuracy_Command SHALL also print: near-miss tried, near-miss-matched, and the median ms per lookup.
5. THE Accuracy_Command SHALL end the city's lines with `accuracy: pass` or `accuracy: fail <reason>`.
6. IF wrong-record is above 0, THEN THE Accuracy_Command SHALL give the city `accuracy: fail wrong-record`.
7. IF ours less severe is above 0, THEN THE Accuracy_Command SHALL give the city `accuracy: fail less-severe`.
8. IF near-miss-matched is above 0, THEN THE Accuracy_Command SHALL give the city `accuracy: fail near-miss-matched`.
9. IF ours more severe is above 0 on an answer with one record, THEN THE Accuracy_Command SHALL give the city `accuracy: fail more-severe-one-record`, because one record cannot disagree with itself and that is a classifier bug.
10. THE Accuracy_Command SHALL NOT fail a city because of a refusal, `visitor-could-not-pick` or `unresolved`, because refusing is the correct outcome (C7).
11. WHEN a city has no answers, THE Accuracy_Command SHALL still print every count with the value 0 and SHALL give the verdict by the rules above.
12. THE Accuracy_Command SHALL exit with code 0 only when every city passes, and with code 1 otherwise.
13. WHILE a city runs, THE Accuracy_Command SHALL print one progress line to standard error after every 10 drawn rows, holding the city key and the counts only, for example `detroit 30/100`.
14. WHEN the near-miss checks of a city start, THE Accuracy_Command SHALL print one line to standard error saying so.
15. THE progress lines SHALL hold no address, Row_Id or raw value (C40).

### Requirement 10: The all-cities run and the published files

**User Story:** As the owner, I want one command that measures all nine sources and publishes a table, so that the accuracy claim is on record.

#### Acceptance Criteria

1. WHEN `--all` is given, THE Accuracy_Command SHALL run the nine Registry sources in Registry order.
2. WHEN one city does not finish, THE Accuracy_Command SHALL still run the remaining cities.
3. WHEN all cities have run, THE Accuracy_Command SHALL print a total line with the summed counts and the total verdict `accuracy: pass` or `accuracy: fail`.
4. WHEN `--write` is given and every city finished its run, THE Accuracy_Command SHALL write `docs/accuracy.md` and `docs/accuracy.json`.
5. IF `--write` is given and any city did not finish, THEN THE Accuracy_Command SHALL write neither file and SHALL leave any earlier files unchanged.
6. THE `docs/accuracy.md` file SHALL hold the run's date and time in UTC, the command that made it, the rows per city, one table row per city with the counts of Requirement 9 and the draws failed of Requirement 23, a total row, and a short plain legend for each column.
7. THE legend SHALL say what Same_Record, Wrong_Record and near-miss mean, and SHALL hold the draw legend line of Requirement 23.
8. THE legend SHALL say that refusals are the correct outcome and SHALL NOT use the word "safe" (C4).
9. THE `docs/accuracy.json` file SHALL hold every number that `docs/accuracy.md` holds, with the same values, and the wrong-record counts of Requirement 25.
10. THE Accuracy_Command SHALL take the date and time from the script, and no file in `src/` that holds lookup, confirm or answer code SHALL read a clock.
11. IF a file cannot be written, THEN THE Accuracy_Command SHALL print `error: write-failed` and exit with code 1.
12. WHEN a city fails its verdict and `--write` is given, THE Accuracy_Command SHALL still write the files if every city finished, and the files SHALL show the failing verdict.

### Requirement 11: Nothing identifying in any output

**User Story:** As a family whose home may be drawn at random, I want no trace of my address in anything the command prints or writes, so that a public record check does not become a public list.

#### Acceptance Criteria

1. THE Accuracy_Command SHALL print and write only counts, state names, Address_Shape names, Row_Verdict words, draw failure reasons, verdicts, error kinds, times and the fixed words of the Wrong_Record_Line (C40).
2. THE Accuracy_Command SHALL NOT print or write an address, a Row_Id, a raw value, a coordinate or a Choice.
3. IF a step fails, THEN THE Accuracy_Command SHALL print a fixed failure kind and SHALL NOT print an error message, a stack or a URL.
4. THE Accuracy_Files SHALL NOT hold an address, a Row_Id, a raw value or a coordinate.
5. FOR ALL drawn rows, typed addresses and Near_Miss_Forms, no output line SHALL contain the typed text, the row's address, the Row_Id or a raw value of the row.
6. THE Accuracy_Command SHALL NOT write a row, a Row_Id or an address to a file, a log or analytics.

### Requirement 12: Detroit's own material codes

**User Story:** As a family in Detroit, I want the side materials that the city's own code list defines to read as the city defines them, so that a known material is not shown as unknown.

#### Acceptance Criteria

1. THE Detroit_Spec SHALL add the keys `UNK`, `STL`, `EP`, `PU`, `CP` and `SC` to the class map of `PUBLICMATERIAL` and to the class map of `PRIVATEMATERIAL`.
2. THE two maps SHALL give `UNK`, `STL`, `EP` and `PU` the class `unknown`, and SHALL give `CP` and `SC` the class `non-lead`.
3. THE Detroit_Spec SHALL NOT list `NA`, so that `NA` reads `unknown` (C1).
4. THE Detroit_Spec SHALL change nothing else: no existing key, no value, no field, no order of the existing entries.
5. THE code list SHALL be read live from the layer's `?f=json` as the coded value domain `dWaterPipeMaterial` on `PUBLICMATERIAL` and `PRIVATEMATERIAL`, and the design SHALL hold it as an appendix with each name and our class.
6. THE design appendix SHALL say that `STL` is steel and does not say galvanized, because Detroit codes galvanized iron as `GI`.
7. THE design appendix SHALL say that `EP` and `PU` are linings, and a lining says nothing about the pipe inside, which may be lead.
8. FOR ALL Detroit records, including every combination of material codes, `classifyRecord` SHALL give the same overall class and the same base class as it gives with the 0.7.0 Detroit_Spec, because both maps are raise-only.
9. WHEN a side holds `CP` or `SC`, THE Sources_Package SHALL show that side as `non-lead`, as it shows `DI` and `COP` today.

### Requirement 13: Detroit proof before and after

**User Story:** As the owner, I want evidence that the new codes changed no Detroit total, so that I can trust the change.

#### Acceptance Criteria

1. BEFORE the Detroit_Spec changes, THE builder SHALL run `npm run census -- detroit` and `npm run crosscheck -- detroit` and record the totals per class and the crosscheck lines.
2. AFTER the Detroit_Spec changes, THE builder SHALL run the same two commands again.
3. THE totals per class SHALL be equal before and after, THE crosscheck lines SHALL be equal before and after, and THE crosscheck SHALL print 0 rows less severe.
4. IF any total differs, THEN THE builder SHALL report the difference with its rows and SHALL NOT tune a map to remove it.
5. WHEN the Detroit_Spec is saved, THE Gate_Hook SHALL run, and THE builder SHALL show the hook's report in the chat.
6. WHEN `npm run gate -- detroit` runs, THE gate SHALL show the six new keys as listed values.
7. WHEN `npm run gate -- detroit` runs, THE gate's unlisted warnings for `PUBLICMATERIAL` and `PRIVATEMATERIAL` SHALL name `NA` only, if the layer still holds no other unlisted value.
8. IF the gate names another unlisted value, THEN THE builder SHALL report it to the owner and SHALL NOT add a key without the owner's decision.

### Requirement 14: Two Detroit demo buildings

**User Story:** As the owner, I want two fixed Detroit demo addresses, one lead and one unknown, so that a demo always has a known record to show.

#### Acceptance Criteria

1. THE Demo_Table in `scripts/buildings.ts` SHALL hold two Detroit entries in the same split form as `BUILDINGS`: number, typed street, check word and tail.
2. THE first entry SHALL be the number `10062`, the typed street `Yosemite St`, the check word `YOSEMITE`, the tail `Detroit, MI 48204` and the expected class `lead`.
3. THE second entry SHALL be the number `13651`, the typed street `E McNichols Rd`, the check word `MCNICHOLS`, the tail `Detroit, MI 48205` and the expected class `unknown`.
4. THE Demo_Table SHALL hold no full street address as one string literal, and SHALL join the parts with `buildingAddress`.
5. THE privacy scan SHALL allow these two addresses in every place where it allows the nine public buildings, and nowhere else.
6. THE Demo_Table SHALL NOT be read by the fixture recorder, so that no demo address enters a test fixture.
7. THE repository SHALL hold no demo address in a fixture, a log, a report or a published file.

### Requirement 15: The demo block in the proof

**User Story:** As the owner, I want the proof to warn me when a demo record changes, so that a demo never shows a stale class.

#### Acceptance Criteria

1. WHEN the Prove_Command runs, THE Prove_Command SHALL run one demo block after the nine source blocks.
2. FOR EACH Demo_Table entry, THE Prove_Command SHALL run a live lookup and print the lookup's state.
3. WHEN the lookup returns an answer, THE Prove_Command SHALL print its class, its base class, each declared part's raw value and class, and the record count.
4. WHEN the lookup returns an answer, THE Prove_Command SHALL print the matched address in the demo block, as the nine source blocks print theirs, because both demo buildings are public and the privacy scan allows them.
5. WHEN every demo lookup answers with the expected class, THE Prove_Command SHALL print `demo: pass`.
6. IF a demo lookup does not answer, or answers with a class other than the expected class, THEN THE Prove_Command SHALL print `demo: fail`.
7. IF the demo block fails, THEN THE Prove_Command SHALL end with `m3: fail` and exit with code 1, because the city changed the record and the demo needs a new building.
8. WHEN the demo block passes and every source block passes, THE Prove_Command SHALL end with `m3: pass`.
9. THE Prove_Command SHALL run the demo block even when a source block failed, and SHALL print each result.
10. THE Prove_Command SHALL NOT throw out of the demo block, and every failure line SHALL hold only a fixed kind (C3, C40).

### Requirement 16: The test suite

**User Story:** As the owner, I want tests that prove each rule above, so that the accuracy numbers can be trusted.

#### Acceptance Criteria

1. THE test suite SHALL use the Scripted_Fetch, and SHALL add `RUNS_HEAVY` property tests where a rule has many inputs.
2. THE test suite SHALL show that the Matcher and Lookup agree on every state, and that Lookup's Answer is byte for byte what 0.7.0 gives for the same replies.
3. THE test suite SHALL show for each dialect that the candidate query asks for its id column and that Kept_Rows carry the ids, and that a reply with the id column missing gives `source-unavailable`, never a match without an id.
4. THE test suite SHALL show that two or more Geocoder matches give the Choices_Result in order, with duplicates removed, capped at 10 with `choicesCut`, each Choice a string, no other Non_Answer with a new property, and a picked Choice that geocodes to one match answering.
5. THE test suite SHALL show each Outcome from fake replies: Same_Record, Wrong_Record, each of the three class comparisons, each non-answer state, `visitor-could-not-pick` and `unresolved`.
6. THE test suite SHALL show that the Visitor_Pick takes only a Choice equal to the row's own address and locality.
7. THE test suite SHALL include a property test that no output line holds a typed address, a Row_Id or a raw value.
8. THE test suite SHALL show the five Near_Miss_Forms for addresses with and without a directional, a fraction and a letter suffix, and SHALL show that an answer holding the sampled id is counted.
9. THE test suite SHALL show that the City_Verdict fails on Wrong_Record, on ours less severe, on near-miss-matched, and on ours more severe with one record, and passes when only refusals occur.
10. THE test suite SHALL show that `--write` writes both Accuracy_Files only when every city finished, that the files hold no address, Row_Id or raw value, and that the JSON and the Markdown carry the same numbers.
11. THE test suite SHALL show that the new Detroit keys read as stated, and SHALL include a property over random records with every Material_Code that no Detroit record's overall class changes.
12. THE test suite SHALL show that the demo block passes and fails as stated in Requirement 15.
13. THE test suite SHALL update every exact-shape test so that the Choices_Result and the Confirm_Result are the only additions.
14. THE test suite SHALL keep every existing test at its run count or higher, with no test removed or skipped.
15. THE fixtures added by this feature SHALL be recorded from live responses and SHALL hold public buildings and counts only.

### Requirement 17: Release and done checks

**User Story:** As the owner, I want a clear list of checks that show the milestone is finished, so that I can sign it off.

#### Acceptance Criteria

1. THE Sources_Package version SHALL be 0.8.0.
2. WHEN `npm run build` and `npm test` run, THE builder SHALL show 0 failed and 0 skipped, and SHALL report the test counts.
3. WHEN the build and the tests pass, THE builder SHALL run `npm run accuracy -- nys 20` and SHALL show its lines, and the New York city SHALL finish.
4. WHEN `npm run accuracy -- --all 20 --write` runs, THE builder SHALL run it in the background with its full output written to a file outside the repository, and SHALL read that file when the run is done.
5. IF every city passes, THEN THE builder SHALL show that the output ends with `accuracy: pass` and SHALL show `docs/accuracy.md` in full.
6. IF any city fails or does not finish, THEN THE builder SHALL show every city's lines, including every Wrong_Record_Line and every draws-failed line, report the reason to the owner, stop, and SHALL NOT tune a spec or a rule to remove the failure.
7. WHEN `npm run prove` runs, THE builder SHALL show that it ends with `m3: pass`, shows each `confirmed:` line and shows the demo block.
8. WHEN `npm run gate -- detroit` runs, THE builder SHALL show the new keys and `NA` as the only unlisted value for the two material fields.
9. THE builder SHALL show the Detroit census and crosscheck totals before and after, equal per class.
10. THE feature SHALL change no file outside `packages/sources`, the root files `package.json` and `package-lock.json`, `docs/accuracy.*`, `docs/security/threat-model.md`, `.kiro/steering/safety.md` as Requirement 21 allows, and this spec.
11. THE builder SHALL run no git command at all, including `git status`.
12. THE Sources_Package version SHALL stay 0.8.0 after the changes of Requirements 18 to 30.

### Requirement 18: The visitor confirms the address before any answer

**User Story:** As a family, I want to be shown the address the Geocoder found when it differs from what I typed, so that the product never answers for a home I did not name.

#### Acceptance Criteria

1. THE Sources_Package SHALL export `sameLine(typed, matched)` from `src/address.ts`.
2. THE Same_Line function SHALL apply `asciiUpper` to both texts, turn every comma into a space, collapse each run of white space into one space, trim both results, and return true only when the two results are equal.
3. THE Same_Line function SHALL apply no other rewriting, and SHALL hold no table of street types or directions.
4. WHEN the Geocoder returns exactly one match and Same_Line is false for the typed text and that match's `matchedAddress`, THE Matcher SHALL return the Confirm_Result and SHALL send no candidate query.
5. WHEN the Geocoder returns exactly one match and Same_Line is true, THE Matcher SHALL go on with the Candidate_Filter and the later steps as it does in 0.7.0.
6. WHEN the Geocoder returns two or more matches, THE Matcher SHALL return the Choices_Result of Requirement 3.
7. WHEN a visitor types back a line from a Confirm_Result, THE Matcher SHALL find Same_Line true against the Geocoder's match and SHALL answer as for any typed address.
8. IF the Geocoder returns another single line for a confirmed line, THEN THE Matcher SHALL return the Confirm_Result again with that line.
9. THE Confirm_Result SHALL have exactly the properties `state` and `choices`, and `choices` SHALL hold exactly one string, the Geocoder's `matchedAddress`.
10. THE Confirm_Result SHALL hold no class, record, coordinate or id (C3, C27).
11. THE Confirm_Result SHALL follow every rule of Requirement 3 that applies to a Choice: a string only, taken from the Geocoder, with no choice made by the server.
12. IF the single Geocoder match has no `matchedAddress` text, THEN THE Matcher SHALL return the Non_Answer `source-unavailable`.
13. THE Sources_Package SHALL NOT answer for an address that the visitor did not type or confirm (C11).
14. FOR ALL typed texts with one Geocoder match, THE Matcher SHALL return exactly one of: a Matched_Result, the Confirm_Result, or a Non_Answer from a later step, and a Matched_Result SHALL occur only when Same_Line is true.

### Requirement 19: The accuracy command handles confirmation

**User Story:** As the owner, I want the accuracy run to confirm an address the way a visitor who knows their home would, and to count how often confirmation was needed, so that the numbers stay honest.

#### Acceptance Criteria

1. WHEN the Matcher returns a Confirm_Result, THE Visitor_Pick SHALL apply the Row_Test to the one Choice, as for each Choice of a Choices_Result, and SHALL confirm it only when the Sampled_Row passes.
2. WHEN the Visitor_Pick confirms the one Choice, THE Accuracy_Command SHALL type that Choice back as the typed address, call the Matcher once more, and continue with that result.
3. IF the Sampled_Row does not pass the Row_Test for the one Choice, THEN THE Accuracy_Command SHALL assign the Outcome `visitor-could-not-pick` and make no further call.
4. IF the second Matcher result is again a Confirm_Result or a Choices_Result, THEN THE Accuracy_Command SHALL assign the Outcome of that state and SHALL NOT confirm or pick again.
5. THE Accuracy_Command SHALL count per city the rows whose first Matcher result was a Confirm_Result, as `started as confirm-address`.
6. THE Accuracy_Command SHALL count per city the rows whose first Matcher result was a Choices_Result, as `started as more-than-one-address`.
7. THE Accuracy_Command SHALL print both counts in the city's lines and SHALL write both counts in the Accuracy_Files.
8. THE Accuracy_Command SHALL print `near-miss shown for confirmation` in the city's lines and write it in the Accuracy_Files.
9. THE Accuracy_Command SHALL NOT fail a city because of `near-miss shown for confirmation`, `started as confirm-address` or `started as more-than-one-address`.
10. THE legend of `docs/accuracy.md` SHALL hold this line: "When a typed address does not exist, the geocoder may suggest the nearest real one. We show it and ask the visitor to confirm, and never answer for it on our own."
11. IF a city does not finish, THEN THE Accuracy_Command SHALL print that city's draws-failed lines of Requirement 28, and then that city's line as `error: <reason>`, with the city key and the fixed reason kind only.
12. THE Accuracy_Command SHALL keep the rule of Requirement 9 that `near-miss-matched` above 0 fails the city.

### Requirement 20: The proof confirms the building's own line

**User Story:** As the owner, I want the proof to confirm a corrected address only when it is the building I typed, so that a swapped street name cannot pass as a match.

#### Acceptance Criteria

1. WHEN a source block or a demo building lookup returns a Confirm_Result, THE Prove_Command SHALL confirm the one Choice only when the Choice contains the building's check word.
2. WHEN the Prove_Command confirms a Choice, THE Prove_Command SHALL print `confirmed: ` followed by the Choice, and SHALL type the Choice back as the typed address and continue with that result.
3. IF the Choice lacks the building's check word, THEN THE Prove_Command SHALL fail that block and SHALL NOT type the Choice back.
4. IF a source block or a demo building lookup returns a Choices_Result, THEN THE Prove_Command SHALL NOT pick a Choice and SHALL fail that block.
5. WHEN a block answers after a confirmation, THE Prove_Command SHALL judge that block by the rules of Requirement 15 as for any answer.
6. THE Prove_Command SHALL print a `confirmed:` line only for the nine public buildings and the two Detroit demo buildings, which the privacy scan allows.
7. THE Prove_Command SHALL NOT throw out of the confirmation step, and every failure line SHALL hold only a fixed kind (C3, C40).

### Requirement 21: The threat model and steering text

**User Story:** As the owner, I want the written rule C11 to match what the code does, so that the public threat model is true.

#### Acceptance Criteria

1. THE file `docs/security/threat-model.md` SHALL replace rule C11 with this text: "C11. The visitor names the home. The server answers only when the visitor's text is exactly the address the Census geocoder found. When the geocoder returns one address that differs from what was typed (it corrects addresses that do not exist into the nearest real one, by dropping a wrong direction, changing a street type, or dropping a letter after the house number), the visitor is shown that address to confirm. When it returns several, the visitor picks one. The server never answers for an address the visitor did not type or confirm, and never takes the first match. If Census returns none, the response is "address not found" and nothing is guessed. Shown by: tests with a corrected single match, a multi-match, a no-match and a confirmed line, and the near-miss check in the accuracy command."
2. THE file `docs/security/threat-model.md` SHALL add "confirm the address" to the list of non-answer states in rule C3.
3. THE threat model SHALL keep every other rule and sentence unchanged.
4. IF `.kiro/steering/safety.md` holds a line for C11, THEN THE builder SHALL update that line to match the new C11 in one sentence.
5. IF `.kiro/steering/safety.md` holds no line for C11, THEN THE builder SHALL leave that file unchanged.
6. THE threat model and the steering text SHALL NOT use the word "safe" as a claim about a pipe (C4).

### Requirement 22: Tests for the confirmation rule

**User Story:** As the owner, I want tests that prove the confirmation rule, so that no later change brings back an answer for an address the visitor did not name.

#### Acceptance Criteria

1. THE test suite SHALL show Same_Line examples: "1500 Marilla St, Dallas, TX 75201" is the same as "1500 MARILLA ST, DALLAS, TX, 75201", "1500 N Marilla St" is not the same as "1500 MARILLA ST", and "10A W 14th Ave" is not the same as "10 W 14TH AVE".
2. THE test suite SHALL include a property test that Same_Line is true exactly when the two texts are equal after the four steps of Requirement 18, and that no other difference makes it true.
3. THE test suite SHALL show that one corrected Geocoder match gives the Confirm_Result with no candidate request, and that the confirmed line then answers.
4. THE test suite SHALL show that the Confirm_Result has exactly the properties `state` and `choices`, with one string.
5. THE test suite SHALL show that a confirmed line whose Geocoder match is another single line gives the Confirm_Result again.
6. THE test suite SHALL show the accuracy outcomes of Requirement 19: confirmation applied only when the Sampled_Row passes, `visitor-could-not-pick` otherwise, no second pick, and both started-as counts.
7. THE test suite SHALL show that `near-miss-matched` counts only a first lookup that answers with the drawn record, that `near-miss shown for confirmation` counts a first lookup that gives the Confirm_Result or the Choices_Result, and that only the first count fails the city.
8. THE test suite SHALL show that the Prove_Command confirms a Choice that holds the check word and prints `confirmed:`, fails a block whose Choice lacks the word, and fails a block that returns a Choices_Result.
9. WHEN an existing test types a building's address and expects an answer, THE test suite SHALL change that test to type the Geocoder's line or to go through the Confirm_Result, and SHALL NOT change a rule to make a test pass.
10. THE test suite SHALL keep every existing test at its run count or higher, with no test removed or skipped.

### Requirement 23: A failed draw is counted, not fatal

**User Story:** As the owner, I want one slow or failed row read to be skipped and counted, so that a single slow reply from a city's server does not end the whole city.

#### Acceptance Criteria

1. WHEN the Accuracy_Command runs a city, THE Accuracy_Command SHALL make exactly as many draws as the requested count, and each draw SHALL end as a row read successfully or as a Draw_Failure.
2. WHEN the read of a drawn row fails with a named reason, THE Accuracy_Command SHALL count one Draw_Failure under that reason and SHALL go on to the next draw.
3. THE Accuracy_Command SHALL NOT count a Draw_Failure in any Outcome, in `drawn`, or in the median time.
4. THE Accuracy_Command SHALL set `drawn` to the number of rows read successfully, so that `drawn` plus the Draw_Failures equals the requested count.
5. IF the Draw_Failures of a city exceed the Failed_Draw_Cap, THEN THE Accuracy_Command SHALL stop drawing for that city, print the draws-failed lines of Requirement 28 and then `error: too-many-failed-draws`, count that city as not finished and fail that city.
6. WHILE the Draw_Failures of a city are at or below the Failed_Draw_Cap, THE Accuracy_Command SHALL finish the city and SHALL give the verdict by the rules of Requirement 9, without failing the city because of a Draw_Failure.
7. IF the Space_Call fails with a named reason, THEN THE Accuracy_Command SHALL end the city at once with `error: <reason>`, as Requirement 4 states.
8. IF a lookup fails, THEN THE Accuracy_Command SHALL count the Non_Answer state of that lookup as in Requirement 5, and SHALL NOT count a Draw_Failure.
9. THE Accuracy_Command SHALL print, in each city's lines, `draws failed` with a count for each reason that occurred and the total, and SHALL print `draws failed: 0` when none occurred.
10. THE Accuracy_Files SHALL hold `draws failed` for each city and for the total, in `docs/accuracy.md` and in `docs/accuracy.json`, with a count per reason.
11. THE legend of `docs/accuracy.md` SHALL hold this line: "A draw the city's server did not return in time is skipped and counted; it says nothing about matching."
12. THE Accuracy_Command SHALL print only the fixed reason name of a Draw_Failure and SHALL NOT print an error message, a stack, a URL, an address or a Row_Id (C40).

### Requirement 24: The Row_Test names its reason

**User Story:** As a maintainer, I want the row test to say why it kept or dropped a row, so that a wrong record can be explained without a second matching rule.

#### Acceptance Criteria

1. THE Row_Test SHALL return exactly one Row_Verdict for each call.
2. WHEN the town check finds the row's town differs from the target town, THE Row_Test SHALL return `drop-town-differs`.
3. WHEN the ZIP check finds the row's ZIP differs from the target ZIP, THE Row_Test SHALL return `drop-zip-differs`.
4. WHEN the Geocoder returns exactly one match for the row's own address and that match differs from the target, THE Row_Test SHALL return `drop-geocodes-elsewhere`.
5. IF the town needed for the check is blank or missing, THEN THE Row_Test SHALL return `unconfirmed-town-unusable`.
6. IF the ZIP needed for the check is blank or not a valid ZIP, THEN THE Row_Test SHALL return `unconfirmed-zip-unusable`.
7. IF the row's own address is blank or cannot be built into a Geocoder query, THEN THE Row_Test SHALL return `unconfirmed-address-unusable`.
8. IF the Geocoder returns no match or two or more matches for the row's own address, THEN THE Row_Test SHALL return `unconfirmed-geocoder-matches-not-one`.
9. WHEN every check passes and the Geocoder match equals the target, THE Row_Test SHALL return `keep`.
10. THE `confirmCandidates` function SHALL map `keep` to keep, each `unconfirmed-` word to unconfirmed, and each `drop-` word to drop, with the same keep, unconfirmed and drop results as in 0.7.0 for every input.
11. THE Visitor_Pick SHALL treat a Choice as passing only when the Row_Verdict is `keep`.
12. THE Row_Test SHALL remain the only row-against-address comparison in the Sources_Package (C8), and SHALL NOT be copied for the Wrong_Record_Line.
13. THE Row_Verdict words SHALL NOT appear in an Answer, a Non_Answer or any response (C3, C27).
14. WHEN the Matcher returns a Matched_Result, THE Matched_Result SHALL also carry, for use by the Accuracy_Command only, the number of candidate rows, the number kept, the number unconfirmed, and for each candidate its Row_Id, its Row_Verdict and its address text, and THE Lookup SHALL NOT copy these into the Answer (R2.7, C27).

### Requirement 25: Every wrong record explains itself

**User Story:** As the owner, I want each wrong record to print a fixed-word explanation, so that I can find the cause without any address in the output.

#### Acceptance Criteria

1. WHEN a row's Outcome is Wrong_Record, THE Accuracy_Command SHALL print exactly one Wrong_Record_Line for that row, and nothing else about that row.
2. THE Wrong_Record_Line SHALL have this form, with each value taken from the fixed words shown: `wrong-record: route=<direct|confirmed|picked> candidates=<n> kept=<n> unconfirmed=<n> drawn-in-candidates=<yes|no> drawn-verdict=<Row_Verdict word or not-a-candidate> kept-with-drawn-address-text=<n of kept> drawn-city-field=<present|blank|none> drawn-row-still-readable=<yes|no> class=<same|answer-more-severe|answer-less-severe>`.
3. THE Accuracy_Command SHALL set `route` to the Route of the Matched_Result that was judged.
4. THE Accuracy_Command SHALL set `candidates`, `kept` and `unconfirmed` from the Matched_Result data of Requirement 24.
5. THE Accuracy_Command SHALL set `drawn-in-candidates` to `yes` when the Sampled_Row's Row_Id is among the candidate Row_Ids, and `no` otherwise.
6. WHEN `drawn-in-candidates` is `yes`, THE Accuracy_Command SHALL set `drawn-verdict` to that candidate's Row_Verdict, and WHEN it is `no`, THE Accuracy_Command SHALL set `drawn-verdict` to `not-a-candidate`.
7. THE Accuracy_Command SHALL set `kept-with-drawn-address-text` to the number of Kept_Rows whose address text equals the Sampled_Row's address text, compared after trimming and upper-casing only, with no other rewriting.
8. THE Accuracy_Command SHALL set `drawn-city-field` to `present` when the Spec declares a locality city field and the Sampled_Row's value for it is not blank after trimming, `blank` when the Spec declares the field and the value is blank or missing, and `none` when the Spec declares no locality city field.
9. WHEN an Outcome is Wrong_Record, THE Accuracy_Command SHALL read the drawn row once more by its Row_Id, with the same timeout, size cap and row limit as every other read (C21), and SHALL set `drawn-row-still-readable` to `yes` when that read returns the row and `no` when it returns no row.
10. IF the extra read fails with a named reason, THEN THE Accuracy_Command SHALL set `drawn-row-still-readable` to `no` and SHALL NOT count a Draw_Failure or end the city.
11. THE Accuracy_Command SHALL make the extra read only for a Wrong_Record, and SHALL NOT include it in the median time.
12. THE Accuracy_Command SHALL set `class` by comparing the class of the answer built from the Kept_Rows with the Own_Class, using `buildAnswer` and `SEVERITY_ORDER` as Requirement 5 does.
13. THE Wrong_Record_Line SHALL hold no address, no Row_Id and no raw value (C40).
14. THE `docs/accuracy.json` file SHALL hold, for each city and for the total, the count of Wrong_Records per Route and per `drawn-verdict` word.
15. WHEN a Wrong_Record occurs, THE Accuracy_Command SHALL still give the city `accuracy: fail wrong-record`, and THE Wrong_Record_Line SHALL NOT change any verdict.

### Requirement 26: Tests for draw failures and wrong-record explanations

**User Story:** As the owner, I want tests that prove the draw counting and the explanation line, so that I can trust a run that skips slow reads.

#### Acceptance Criteria

1. THE test suite SHALL show with the Scripted_Fetch that each Draw_Failure is counted under its reason, that the city goes on while the Draw_Failures are at or below the Failed_Draw_Cap, that the city prints `error: too-many-failed-draws` and is not finished above the cap, and that a failed Space_Call ends the city at once.
2. THE test suite SHALL show that `drawn` plus the Draw_Failures equals the requested count, that a failed lookup is a Non_Answer state and not a Draw_Failure, and that the draws failed values appear in both Accuracy_Files and in the legend line.
3. THE test suite SHALL show every Row_Verdict word from fake replies.
4. THE test suite SHALL show that `confirmCandidates` and the Visitor_Pick give the same keep, unconfirmed and drop results as before for every case, and every existing Row_Test and `confirmCandidates` test SHALL pass with no change in meaning.
5. THE test suite SHALL show each field of the Wrong_Record_Line from fake replies, including a drawn row that is missing from the candidates, a drawn row that is no longer readable, each Route, each `drawn-city-field` value, and each `class` value.
6. THE test suite SHALL include a property test, using the existing privacy property, that no output line, including the Wrong_Record_Line and the draw failure lines, holds an address, a Row_Id or a raw value.
7. THE test suite SHALL show that a Wrong_Record still fails the city, and that the wrong-record counts per Route and per `drawn-verdict` word appear in `docs/accuracy.json`.
8. THE test suite SHALL keep every existing test at its run count or higher, with no test removed or skipped.

### Requirement 27: The accuracy draw uses the sample's two-step read

**User Story:** As the owner, I want the accuracy draw to read a row the same cheap way the sample does, so that a slow deep read does not fail a whole city.

#### Acceptance Criteria

1. WHERE the dialect is a Two_Step_Dialect, THE Draw_Read SHALL first make the Id_Step request at the drawn position, with the same URL builder and reader that `queryAddressAt` uses, and take the Row_Id from its reply.
2. WHERE the dialect is a Two_Step_Dialect, THE Draw_Read SHALL then make the Row_Step request with that Row_Id, which reads the whole row with every accuracy field.
3. WHERE the dialect is a Two_Step_Dialect, THE Draw_Read SHALL NOT send any request that reads every accuracy field at an offset.
4. WHERE the dialect is ArcGIS or CKAN, THE Draw_Read SHALL keep its single request for the drawn position.
5. THE Draw_Read SHALL keep the draw's timeout, size cap and row limit for each request it makes (C21).
6. IF the Id_Step or the Row_Step fails with a named reason, THEN THE Draw_Read SHALL return that reason, and THE Accuracy_Command SHALL count it as one Draw_Failure under Requirement 23.
7. IF the Id_Step returns a row without a Row_Id, THEN THE Draw_Read SHALL return the reason `bad-shape` and SHALL NOT make the Row_Step request.
8. IF the Row_Step returns no row for the Row_Id, THEN THE Draw_Read SHALL return the reason `bad-shape`.
9. THE Draw_Read SHALL return the same row shape as before for every dialect, so that the Outcome rules of Requirement 5 are unchanged.
10. THE Draw_Read SHALL NOT change the request count or the order of `queryAddressAt`, so that the sample command is unchanged.

### Requirement 28: An unfinished city prints its draws-failed lines

**User Story:** As the owner, I want a city that did not finish to still show why its draws failed, so that I can see the reasons without a second run.

#### Acceptance Criteria

1. IF a city does not finish, THEN THE Accuracy_Command SHALL print the Draws_Failed_Lines for that city before its `error: <reason>` line.
2. THE Draws_Failed_Lines SHALL show `draws failed: <total>` and one line for each reason that occurred, with its count, in the same words as for a finished city.
3. IF a city does not finish and no Draw_Failure occurred, THEN THE Accuracy_Command SHALL print `draws failed: 0` before the `error:` line.
4. THE `--all` total line SHALL count an unfinished city as not finished, as in Requirement 10.
5. THE Draws_Failed_Lines SHALL hold only the fixed reason names and counts, and no address, Row_Id or raw value (C40).
6. THE Accuracy_Command SHALL print the `error:` line of an unfinished city after its Draws_Failed_Lines, and no other line of that city after the `error:` line.
7. THE Accuracy_Command SHALL NOT write the Accuracy_Files for an unfinished city, as in Requirement 10.

### Requirement 29: Tests for the draw read and the unfinished-city lines

**User Story:** As the owner, I want tests that prove the two-step draw and the unfinished-city output, so that a slow deep read cannot come back unseen.

#### Acceptance Criteria

1. THE test suite SHALL show with the Scripted_Fetch that, for Socrata, the Draw_Read makes the Id_Step request first and the Row_Step request second.
2. THE test suite SHALL show that, for Socrata, no request of the accuracy draw reads every accuracy field at an offset.
3. THE test suite SHALL show that, for ArcGIS and for CKAN, the Draw_Read makes exactly one request.
4. THE test suite SHALL show that a failure in the Id_Step, a failure in the Row_Step, an Id_Step row without a Row_Id and a Row_Step with no row each give one Draw_Failure with a fixed reason.
5. THE test suite SHALL show that the sample command makes the same requests as before.
6. THE test suite SHALL show that an unfinished city prints its Draws_Failed_Lines with a count for each reason, and then its `error:` line, in that order.
7. THE test suite SHALL show that the unfinished-city lines hold no address, Row_Id or raw value, using the existing privacy property.
8. THE test suite SHALL keep every existing test at its run count or higher, with no test removed or skipped.

### Requirement 30: Done checks for the draw change

**User Story:** As the owner, I want the draw change shown working on New York and then on every city, so that I can sign it off.

#### Acceptance Criteria

1. WHEN the change is finished, THE builder SHALL show that `npm run build` and `npm test` pass with 0 failed and 0 skipped, and SHALL report the test counts.
2. WHEN the build and the tests pass, THE builder SHALL run `npm run accuracy -- nys 20`, show its lines, and show that the New York city finished.
3. WHEN the New York run is shown, THE builder SHALL run `npm run accuracy -- --all 20 --write` as Requirement 17 states.
4. IF any city fails or does not finish, THEN THE builder SHALL show every city's lines, including every Wrong_Record_Line and every draws-failed line, and SHALL stop without tuning a spec or a rule.
5. THE Sources_Package version SHALL stay 0.8.0.
6. THE builder SHALL run no git command at all, including `git status`.
