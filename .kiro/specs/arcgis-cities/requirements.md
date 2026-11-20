# Requirements Document

## Introduction

This feature adds six cities to `@aavi/sources` in `packages/sources`: Denver, Philadelphia, Dallas, St. Louis, Washington DC and Akron. All six publish an ArcGIS layer, so they run on the 0.3.0 engine from the `source-shapes` spec. Every fact below was measured live on 18 and 19 November 2026.

Four small engine changes are needed:

1. Denver Water and Akron serve suburbs from one layer, so the same street address can exist in two towns. C7 requires the record's locality to equal the matched address's locality wherever the source publishes it. A new optional `cityField` does this.
2. On a new query text, Denver took 9.3 s, St. Louis 10.0 s and Philadelphia 11.3 s, and Philadelphia took up to 25 s on a cold call. Every family's address is a new query text, so the 10 second timeout turns a good answer into `source-unavailable`. A new optional `timeoutMs` raises the limit per source.
3. Denver's record date `Published_Date` is an ArcGIS DateOnly field. It arrives as text such as "2026-11-10", not as epoch milliseconds.
4. The scripts only know Detroit. They must take a source key from the registry.

The package version becomes 0.4.0. Detroit's spec, fixtures and commands do not change. Routing between cities, the city gate, the website, the Crew App, New York State (Socrata), Pittsburgh (CKAN) and the threat model are out of scope. No git command is run.

Safety invariants that every requirement below must keep: C1 (non-lead only from a listed whole value), C2 (never milder than the city's class), C3 (every failure is a non-answer with no class), C5 (the record's own date, never our fetch time), C7 (one home or no answer), C8 (one classifier and one normalizer), C20 (visitor text reaches a query only as a quoted value), C21 (every query and response is bounded) and C40 (no address in a log, a file or a URL). Test fixtures hold public buildings and counts only.

## Glossary

- **Sources_Package**: The `@aavi/sources` package in `packages/sources`.
- **Spec**: A city data file in `packages/sources/sources/<key>.json`, read as data by the Sources_Package.
- **Validator**: The function `assertValidSpec` in `src/spec.ts` that checks a Spec.
- **Registry**: `src/specs.ts`, which holds every Spec by key and offers `specFor`.
- **Lookup**: The function `lookup` in `src/lookup.ts` that turns one typed address into an Answer or a Non_Answer.
- **Geocoder**: The Census geocoder call in `src/geocode.ts`.
- **Visitor_Town**: The Geocoder's `addressComponents.city` for the matched address, upper-cased with `asciiUpper`.
- **City_Field**: The optional Spec field `cityField`, a plain identifier naming the row's town field.
- **Candidate_Filter**: The where clause built by `src/where.ts` for the candidate query.
- **Home_Key**: The normalized parts that identify one home, used for the local match under C7.
- **Timeout_Field**: The optional Spec field `timeoutMs`.
- **Transport**: The guarded fetch in `src/net.ts` that applies a timeout, a size cap and the same-host redirect rule.
- **Default_Timeout**: 10,000 milliseconds.
- **Record_Date_Text**: A row-field date value that is text.
- **As_Of_Module**: `src/asof.ts`, the only file that makes a `Date`.
- **Script**: One of the commands in `packages/sources/scripts`: `lookup`, `census`, `sample`, `crosscheck` and `record-fixtures`.
- **Source_Key**: A key of the Registry: `detroit`, `denver`, `philadelphia`, `dallas`, `stlouis`, `dc` or `akron`.
- **Public_Building**: The one public or commercial building named for each city in Requirement 11.
- **City_Fixture_Folder**: `packages/sources/test/fixtures/<key>/`.
- **Census_Basis**: The `basis` field of a census, `city class` or `combined sides`.
- **Crosscheck**: The `crosscheck` Script, which reports rows more severe and less severe than the city's own class.
- **RUNS_HEAVY**: The property test run count of 1000 from `test/helpers/propertyConfig.ts`.
- **Public_Test_Address**: The address string given for a Public_Building in Requirement 11.

## Requirements

### Requirement 1: The cityField spec field

**User Story:** As a maintainer, I want a Spec to name the row's town field, so that a layer shared by two towns can be matched to the right town.

#### Acceptance Criteria

1. WHERE a Spec declares City_Field, THE Validator SHALL accept it only when it is a plain identifier of the same form as `addressField`.
2. IF City_Field is present and is not a plain identifier, THEN THE Validator SHALL throw a `SpecError` naming the path `cityField`.
3. THE Validator SHALL include City_Field in the duplicate field name check, together with `addressField`, `exclude.field`, `asOf.field` and every declared part field.
4. IF City_Field repeats the name of another declared field, THEN THE Validator SHALL throw a `SpecError` that names the field and the paths of its first two uses.
5. WHEN a Spec does not declare City_Field, THE Sources_Package SHALL build the Candidate_Filter and the local match exactly as it does in 0.3.0.
6. FOR ALL valid Specs that declare City_Field, parsing the Spec from JSON text, serializing it and parsing it again SHALL produce a Spec deeply equal to the first parse.

### Requirement 2: The town in the candidate filter

**User Story:** As a family in a suburb, I want the lookup to match my town as well as my street, so that I never see the record of the same address in another town.

#### Acceptance Criteria

1. WHERE a Spec declares City_Field, THE Lookup SHALL add `AND UPPER(<cityField>) = <Visitor_Town quoted by quoteLiteral>` to the Candidate_Filter.
2. THE Candidate_Filter SHALL carry Visitor_Town only as a value quoted by `quoteLiteral`.
3. WHERE a Spec declares City_Field, THE Lookup SHALL request City_Field in `outFields` of the candidate query, after the fields that 0.3.0 requests, so that the local check in Requirement 3 can run.
4. IF the Geocoder gives no town for the matched address, THEN THE Lookup SHALL send no candidate query and return `no-exact-match`.
5. IF `quoteLiteral` refuses Visitor_Town, THEN THE Lookup SHALL send no candidate query and return `no-exact-match`.
6. WHERE a Spec does not declare City_Field, THE Lookup SHALL NOT read the Geocoder's town for the filter and SHALL send the same candidate query, with the same `outFields`, as in 0.3.0.
7. FOR ALL Visitor_Town texts, including texts with apostrophes, `%`, `_`, `--`, `' OR 1=1` and Unicode quotes, THE Candidate_Filter SHALL change its structure in no way, and a refused text SHALL send no request (C20).

### Requirement 3: The town in the home key

**User Story:** As a family in a suburb, I want a row from another town to be dropped locally even if the city's server returns it, so that one home or no answer holds (C7).

#### Acceptance Criteria

1. WHERE a Spec declares City_Field, THE Lookup SHALL include Visitor_Town in the Home_Key.
2. WHERE a Spec declares City_Field, THE Lookup SHALL treat a row's town as matching only when the row's value is text that, trimmed of space, tab, CR and LF and upper-cased with `asciiUpper`, equals Visitor_Town exactly, before the row becomes a kept record.
3. IF a candidate row's town is text that differs from Visitor_Town after that trim and upper-casing, THEN THE Lookup SHALL drop that row and never use it for a class.
4. IF a candidate row's town is not text, or is empty after trimming, THEN THE Lookup SHALL treat that row as not confirmed.
5. WHEN the same street address exists in two towns served by one layer and the city's server returns both rows, THE Lookup SHALL answer from the row whose town equals Visitor_Town and SHALL NOT count the other row in `recordCount`.
6. IF a candidate row cannot be confirmed because its town is not text or is empty after trimming, THEN THE Lookup SHALL apply the same unconfirmed-row rule that 0.3.0 applies to an unconfirmed address.
7. THE Lookup SHALL decide the match locally on its own normalization and SHALL NOT trust the city's filter alone (C9).

### Requirement 4: The town in the sample, the census and the crosscheck

**User Story:** As a maintainer, I want the sample to draw only rows in the spec's own city, and the census and crosscheck to count the whole inventory, so that each tool measures what it is for.

#### Acceptance Criteria

1. WHERE a Spec declares City_Field, THE sample SHALL add `AND UPPER(<cityField>) = <locality.city upper-cased with asciiUpper and quoted by quoteLiteral>` to its row filter.
2. IF `quoteLiteral` refuses the upper-cased `locality.city`, THEN THE sample SHALL send no request and report a named failure.
3. WHERE a Spec declares City_Field, THE census SHALL count the whole published inventory and SHALL NOT add a town condition.
4. WHERE a Spec declares City_Field, THE Crosscheck SHALL count the whole published inventory and SHALL NOT add a town condition.
5. THE census and THE Crosscheck SHALL NOT request City_Field in their grouped queries.

### Requirement 5: The timeoutMs spec field

**User Story:** As a maintainer, I want a per-source timeout, so that a slow city layer does not turn a good answer into `source-unavailable`.

#### Acceptance Criteria

1. WHERE a Spec declares Timeout_Field, THE Validator SHALL accept it only when it is a whole number from 1,000 to 30,000, both ends included.
2. IF Timeout_Field is 999, 30001, 1.5, the text "30000", a negative number, `NaN`, `Infinity`, `null` or a boolean, THEN THE Validator SHALL throw a `SpecError` naming the path `timeoutMs`.
3. THE Validator SHALL NOT count Timeout_Field in the duplicate field name check, because it is not a field name.
4. WHEN a Spec does not declare Timeout_Field, THE Sources_Package SHALL use the Default_Timeout for every Transport call.
5. FOR ALL valid Specs that declare Timeout_Field, parsing the Spec from JSON text, serializing it and parsing it again SHALL produce a Spec deeply equal to the first parse.

### Requirement 6: Applying timeoutMs

**User Story:** As a family, I want the city's slow layer to be given enough time, so that my address gets an answer instead of a failure.

#### Acceptance Criteria

1. WHERE a Spec declares Timeout_Field, THE Sources_Package SHALL use its value as the timeout of the candidate query, the layer read, the grouped queries, the count and the sample's reads for that Spec.
2. THE Geocoder SHALL keep the Default_Timeout for every Spec.
3. WHERE a Spec does not declare Timeout_Field, THE Sources_Package SHALL use the Default_Timeout for every call, so Detroit's behavior is unchanged.
4. IF a Transport call exceeds its timeout, THEN THE Sources_Package SHALL end in a named non-answer or a named error with no class (C3, C21).
5. THE Transport SHALL keep its size cap and its same-host redirect rule whatever the timeout.
6. WHEN the Lookup runs on a `layer-edit` Spec, THE Lookup SHALL use the Spec's timeout for the layer read and SHALL still return the answer with `asOf` set to `date unavailable` when that read fails.

### Requirement 7: Record date as text

**User Story:** As a family, I want the date shown with my answer to be the record's own date, even when the city publishes it as a calendar day.

#### Acceptance Criteria

1. WHEN a `row-field` value is Record_Date_Text of exactly the form `YYYY-MM-DD` that names a real calendar day from 2000-01-01 to 2100-01-01, both ends included, THE As_Of_Module SHALL return `{ date: <that text>, basis: "record date" }`.
2. IF Record_Date_Text is "2026-02-30", "2026-1-5", " 2026-11-10", "2026-11-10T00:00:00Z", "1999-12-31", "2100-01-02", an empty string or any other text, THEN THE As_Of_Module SHALL return `date unavailable`.
3. WHEN a `row-field` value is epoch milliseconds in the 0.3.0 accepted range, THE As_Of_Module SHALL return the UTC day as it does today.
4. IF a `row-field` value is missing, null or neither a whole number nor Record_Date_Text, THEN THE As_Of_Module SHALL return `date unavailable`.
5. THE As_Of_Module SHALL NOT read `deps.now` or the clock, and SHALL be the only source file that makes a `Date` (C5).
6. THE As_Of_Module SHALL NOT make a `Date` from Record_Date_Text in the local time zone.
7. FOR ALL real calendar days from 2000-01-01 to 2100-01-01, a Record_Date_Text of that day SHALL return the same text as `date`.

### Requirement 8: Scripts take a source key

**User Story:** As a maintainer, I want every script to run for any registered city, so that I can check each city live.

#### Acceptance Criteria

1. WHEN `npm run lookup` receives two arguments, THE lookup Script SHALL treat the first as a Source_Key and the second as the address.
2. WHEN `npm run lookup` receives one argument, THE lookup Script SHALL treat it as an address for `detroit`.
3. WHEN `npm run census` receives a Source_Key, THE census Script SHALL run the census for that key, and WHEN it receives none, THE census Script SHALL use `detroit`.
4. WHEN `npm run sample` receives a Source_Key and a count, THE sample Script SHALL sample that key, and WHEN it receives one argument, THE sample Script SHALL treat it as a count for `detroit`.
5. WHEN `npm run crosscheck` receives a Source_Key, THE Crosscheck SHALL run for that key, and WHEN it receives none, THE Crosscheck SHALL use `detroit`.
6. IF a Script receives an unknown key or an empty key, THEN THE Script SHALL print `error: unknown-source`, exit with code 1 and make no network call.
7. THE Scripts SHALL NOT print the unknown key, any typed address or any raw record value other than the ASCII-escaped crosscheck lines (C40).
8. THE Scripts SHALL match a key exactly and case-sensitively against the Registry.
9. IF a Script receives a key that names an inherited property such as `constructor` or `__proto__`, THEN THE Script SHALL print `error: unknown-source`.
10. THE sample Script SHALL keep its existing count range of 1 to 100 and its existing usage errors, and every other Script SHALL keep the usage errors it has today.

### Requirement 9: The record-fixtures script

**User Story:** As a maintainer, I want to record each city's fixtures from live responses, so that offline tests replay real data and no family home reaches a file.

#### Acceptance Criteria

1. WHEN `record-fixtures` receives a Source_Key, THE record-fixtures Script SHALL record only that key's Public_Building into its City_Fixture_Folder.
2. THE record-fixtures Script SHALL write the Geocoder reply for the building, the candidate reply, the Geocoder reply for each candidate row, the census grouped reply and the count.
3. WHERE a Spec's `asOf.kind` is `layer-edit`, THE record-fixtures Script SHALL also write the layer description.
4. IF any candidate row's address does not start with the Public_Building's house number and street, THEN THE record-fixtures Script SHALL abort and write nothing.
5. IF the key is unknown or empty, THEN THE record-fixtures Script SHALL print `error: unknown-source`, exit with code 1 and make no network call.
6. THE record-fixtures Script SHALL NOT write the top-level `test/fixtures/manifest.json` or any Detroit fixture file.
7. THE record-fixtures Script SHALL write a manifest entry for each recorded file into that city's own `test/fixtures/<key>/manifest.json`, giving the key, the source and the recording date.
8. THE record-fixtures Script SHALL write no address of a family home to any file in the repository.

### Requirement 10: The six specs and the registry

**User Story:** As a maintainer, I want the six city files registered exactly as measured, so that every city reads its own data with reviewed code.

#### Acceptance Criteria

1. THE Sources_Package SHALL contain `sources/denver.json`, `sources/philadelphia.json`, `sources/dallas.json`, `sources/stlouis.json`, `sources/dc.json` and `sources/akron.json`, each with exactly the content given in the feature request.
2. THE Registry SHALL import each of the six files with one import line and one entry, so that it holds the seven Source_Keys `detroit`, `denver`, `philadelphia`, `dallas`, `stlouis`, `dc` and `akron`.
3. THE Sources_Package SHALL leave `sources/detroit.json` unchanged.
4. WHEN the Registry loads, THE Validator SHALL accept all six new Specs.
5. THE scan test SHALL fail when a file in `sources/` is missing from the Registry.
6. THE Sources_Package SHALL NOT change any class map of any new Spec to match a reference number.
7. THE `specs.test.ts` test SHALL compare every class map of every new Spec with the values in the feature request, entry by entry, and SHALL fail on a missing, extra or changed entry.
8. FOR ALL six new Specs, `specFor` SHALL return the Spec whose `key` equals the lookup key.

### Requirement 11: Class meaning and public test buildings

**User Story:** As a family, I want each city's own words read the same careful way, so that nothing reads non-lead unless the city's record says so.

#### Acceptance Criteria

1. WHEN the Lookup runs for `denver` with "10 W 14th Ave Pkwy, Denver, CO 80204", THE Lookup SHALL return `non-lead` with `asOf` of `basis` "record date".
2. WHEN the Lookup runs for `philadelphia` with "1400 John F Kennedy Blvd, Philadelphia, PA 19107", THE Lookup SHALL return `non-lead` with `asOf` of `basis` "layer last edited".
3. WHEN the Lookup runs for `dallas` with "1500 Marilla St, Dallas, TX 75201", THE Lookup SHALL return `unknown` with `asOf` of `basis` "layer last edited".
4. WHEN the Lookup runs for `stlouis` with "1200 Market St, St. Louis, MO 63103", THE Lookup SHALL return `lead` with `asOf` of `basis` "layer last edited".
5. WHEN the Lookup runs for `dc` with "2000 14th St NW, Washington, DC 20009", THE Lookup SHALL return `non-lead` with `asOf` set to `date not published`.
6. WHEN the Lookup runs for `akron` with "166 S High St, Akron, OH 44308", THE Lookup SHALL return `unknown` with the utility side reading `non-lead` and the home side reading `unknown`, and `asOf` of `basis` "layer last edited".
7. THE feature SHALL NOT use the Wilson Building (DC's city hall) for DC, because its filter also finds an address in SE.
8. WHERE a Spec has no `wholeLine`, THE Lookup SHALL read non-lead only when both side official parts read non-lead (C1, C2).
9. FOR ALL values of a DC material text, THE classifier SHALL read non-lead only when the trimmed whole value is a key of the DC class map that maps to non-lead, so that "LEAD AND COPPER" never reads as copper.
10. WHEN a DC material value is "LEAD" followed by a newline, THE classifier SHALL read `lead`, because the reader trims the newline.
11. WHEN POEServiceMaterialType is empty text on a DC row, THE classifier SHALL read `unknown` for that raise-only part.
12. WHEN Dallas or St. Louis status codes arrive as JSON numbers, THE classifier SHALL read them by their decimal text against the class map keys.
13. IF a value is not listed in the city's class map, THEN THE classifier SHALL read `unknown` (C1).

### Requirement 12: Offline replay of each city

**User Story:** As a maintainer, I want each city's recorded lookup and census to replay offline, so that the suite proves each city without a live call.

#### Acceptance Criteria

1. THE test suite SHALL replay each city's recorded lookup from its own City_Fixture_Folder through the scripted fake `fetch`, and each replay SHALL give the answer in Requirement 11.
2. THE test suite SHALL replay each city's recorded census from its own City_Fixture_Folder and SHALL check its Census_Basis and its total.
3. THE Census_Basis SHALL be `city class` for `denver`, `philadelphia` and `dallas`, and `combined sides` for `stlouis`, `dc` and `akron`.
4. THE test suite SHALL NOT change any file under Detroit's fixture folder.
5. THE City_Fixture_Folder files SHALL hold public buildings and counts only (no family home).
6. IF a fixture file for a key is missing, THEN THE test for that key SHALL fail with the key and the file kind.

### Requirement 13: Property tests for the new behavior

**User Story:** As a maintainer, I want property tests on every new rule, so that a regression in town matching, timeouts or dates fails the suite.

#### Acceptance Criteria

1. THE test suite SHALL include a property test with RUNS_HEAVY for City_Field in which a row whose town differs from Visitor_Town never becomes a candidate or a kept record (C7).
2. THE test suite SHALL include a property test with RUNS_HEAVY in which Visitor_Town reaches the filter only as a quoted value, and a missing or refused town sends no request.
3. THE test suite SHALL include a test in which the same street address in two towns returns the answer of the visitor's town only.
4. THE test suite SHALL include a property test with RUNS_HEAVY in which each Spec's calls time out at its own `timeoutMs` and the Geocoder keeps 10,000. THE timeout tests SHALL use an injected or fake timer, and no test SHALL wait for a real timeout.
5. THE test suite SHALL include a test in which the Validator rejects 999, 30001, 1.5, "30000" and a negative number for Timeout_Field.
6. THE test suite SHALL include a property test with RUNS_HEAVY for Record_Date_Text with valid days across the range, both ends included.
7. THE test suite SHALL include examples for every malformed Record_Date_Text form in Requirement 7.2.
8. THE test suite SHALL include a test in which an unknown or empty key makes zero requests for each Script.
9. THE test suite SHALL keep every existing test at its current run count or higher, and SHALL have no failed and no skipped test.
10. THE test suite SHALL give the Spec round-trip property for Specs that declare City_Field or Timeout_Field.
11. EACH test file SHALL open with a comment of at most three lines that says what the file does not cover.

### Requirement 14: Failure behavior stays closed

**User Story:** As a family, I want every failure to be a named non-answer, so that a slow or odd city never shows a made-up class.

#### Acceptance Criteria

1. IF a candidate query, a layer read, a grouped query or a count times out, THEN THE Sources_Package SHALL return a non-answer or a named error whose only class-related content is none (C3).
2. IF a grouped census reply has `exceededTransferLimit` true or more than 1,000 groups, THEN THE census SHALL throw `too-many-groups` and return no counts (C21).
3. IF the candidate list may be incomplete, THEN THE Lookup SHALL return `could-not-confirm-unique-match` (C7).
4. THE Sources_Package SHALL NOT supply a default class on any code path (C3).
5. THE Sources_Package SHALL NOT write a typed address, a matched address or a coordinate to a log, a file other than a public-building fixture, or a URL (C40).
6. THE Sources_Package SHALL NOT use the word "safe" or a word meaning it in any new message, string or Spec text (C4).

### Requirement 15: Version and package

**User Story:** As the Crew App maintainer, I want one new package version, so that the site and the Crew App run the same engine.

#### Acceptance Criteria

1. THE Sources_Package SHALL declare version 0.4.0 in `package.json` and in the version stamp that `src/version.ts` reads.
2. WHEN the census runs, THE census SHALL stamp `version` "0.4.0".
3. WHEN `npm pack -w @aavi/sources` runs, THE command SHALL produce a package of version 0.4.0.
4. THE Sources_Package SHALL export `specs` and `specFor` with all seven keys.
5. THE Sources_Package SHALL have no runtime dependency.
6. THE bundle test SHALL keep passing with the new JSON imports.

### Requirement 16: Detroit stays unchanged

**User Story:** As the owner, I want Detroit to behave exactly as before, so that the new engine changes cannot move a Detroit answer.

#### Acceptance Criteria

1. THE Sources_Package SHALL give the same Detroit candidate query, outFields, answer and census as in 0.3.0, except for the version stamp.
2. WHEN `npm run crosscheck` runs for `detroit`, THE Crosscheck SHALL print 0 rows more severe and 0 rows less severe than the city's class.
3. IF the live Detroit crosscheck prints a non-zero value, THEN THE builder SHALL report the count and the rows, and SHALL NOT tune a map or the rule to make it 0.
4. THE Detroit commands from the `source-shapes` spec SHALL still pass without a change in arguments.

### Requirement 17: Live verification and report

**User Story:** As the owner, I want each city measured live and reported as measured, so that I can trust each answer before it ships.

#### Acceptance Criteria

1. WHEN verification runs, THE builder SHALL run `npm run build` and `npm test`, and both SHALL pass with 0 failed and 0 skipped.
2. WHEN verification runs, THE builder SHALL run for each of the six Source_Keys `npm run lookup -- <key> "<Public_Test_Address>"`, `npm run census -- <key>`, `npm run crosscheck -- <key>` and `npm run sample -- <key> 20`.
3. THE report SHALL give each command's exit code and output.
4. THE report SHALL give each city's answer, its census Census_Basis and total next to the `returnCountOnly` total, its crosscheck totals, the sample's state counts and median time, the property tests with their run counts, and the credits used.
5. THE Crosscheck for `denver`, `philadelphia` and `dallas` SHALL report rows less severe than the city's class as 0, and any other value SHALL be reported as a code bug.
6. THE report SHALL treat these 18 November values as reference numbers only and SHALL report what is measured: crosscheck more severe and less severe for denver 0 and 0, philadelphia 0 and 0, dallas 102 and 0.
7. THE report SHALL treat these 18 November side-only totals (lead, galvanized requiring replacement, unknown, non-lead) as reference numbers only: stlouis 10,712, 724, 53,826, 47,688; dc 10,457, 552, 8,771, 108,386; akron 1,683, 7,486, 5,481, 74,409.
8. THE report SHALL treat these 18 November whole-line census counts as reference numbers only: denver 9,939 lead, 21,555 unknown and 279,976 non-lead; philadelphia 22,500 lead, 1,709 galvanized requiring replacement, 226,092 unknown and 280,490 non-lead; dallas 0 lead, 22 galvanized requiring replacement, 252,336 unknown and 73,592 non-lead.
9. IF a live value differs from a reference number, THEN THE builder SHALL report the difference and SHALL NOT tune a class map or the rule to match it.
10. IF a live command cannot finish, THEN THE builder SHALL report the named failure and SHALL NOT print a zero.
11. THE builder SHALL NOT run a git command.
