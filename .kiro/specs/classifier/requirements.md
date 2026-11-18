# Requirements Document

## Introduction

Today the Package gives a record its class from the city's whole-line field only. Detroit also publishes the material of each side of the line: `PUBLICMATERIAL` for the utility side and `PRIVATEMATERIAL` for the home side. A family must see both sides with the raw value the city published. Lead on either side must read as lead, even when the whole-line field says something milder.

This change makes that true in one place. The Source_Spec describes three parts (whole line, utility side, home side), each with its own field and its own class map. A new function, `classifyRecord`, classifies a whole Feed row. Every code path that classifies a row uses it, except the Census_Function, which keeps reporting the city's own whole-line counts. A new command, `npm run crosscheck`, compares our class with the city's whole-line class across every row of the live Feed.

The change upholds these invariants from `docs/security/threat-model.md`: C1 (non-lead only from a positive record), C2 (the overall class is the most severe part), C3 (every failure is a named non-answer with no class), C7 (one home or no answer, and an unconfirmed worse row blocks the answer), C8 (one classifier everywhere, stamped with a version), C21 (every query and response is bounded) and C40 (no address in any output).

This document follows C2 as written in `docs/security/threat-model.md` (as updated on 18 November): when a source publishes a whole-line value and side values, the overall class is the most severe of all of them, and a side the source does not publish shows as `not-published` and takes no part.

Out of scope: a source without a whole-line field (it arrives with the next cities and its own census), any city except Detroit, Detroit's gooseneck field (EPA does not count a lead connector as part of the service line), and the website.

## Glossary

- **Package**: The npm workspace package `@aavi/sources` in `packages/sources`.
- **Source_Spec**: A data-only JSON file in `packages/sources/sources` that describes one utility feed.
- **Detroit_Spec**: The Source_Spec in `packages/sources/sources/detroit.json`.
- **Feed**: The ArcGIS FeatureServer layer named by the `endpoint` field of a Source_Spec.
- **Feed_Row**: One row of attributes returned by the Feed.
- **Class**: One of `lead`, `galvanized-requiring-replacement`, `unknown`, `non-lead`.
- **Severity_Order**: The ranking of Class values from most to least severe: `lead`, `galvanized-requiring-replacement`, `unknown`, `non-lead`.
- **Part**: One of the three descriptions of a Feed_Row inside a Source_Spec: `wholeLine`, `utilitySide`, `homeSide`. Each declared Part is an object `{ field, classMap }`.
- **Declared_Side**: A side Part (`utilitySide` or `homeSide`) that the Source_Spec contains.
- **Part_Map**: The `classMap` of one Part. Its keys are raw values and its values are Class values. A raw value absent from the Part_Map is unknown by omission.
- **Classifier**: The function `classify(rawValue, classMap)` in `src/classify.ts`.
- **Record_Classifier**: The function `classifyRecord(row, spec)` in `src/classify.ts`.
- **Part_Result**: The object `{ raw, class }` for one Part of one Feed_Row. `raw` is the Feed value untouched.
- **Record_Result**: The object `{ overall, wholeLine, utilitySide, homeSide }` that the Record_Classifier returns. `wholeLine` is a Part_Result. Each side is a Part_Result, or the string `not-published` when the Source_Spec does not declare that side.
- **Overall_Class**: The `overall` value of a Record_Result.
- **Answer_Builder**: The function `buildAnswer(spec, matchedAddress, kept)` in `src/answer.ts`.
- **Answer**: A Lookup_Function result with `state` equal to `answer`.
- **Non_Answer**: A Lookup_Function result with no class. Its `state` is one of `address-not-found`, `more-than-one-address`, `no-exact-match`, `could-not-confirm-unique-match`, `source-unavailable`.
- **Candidate_Query**: The function `queryCandidates` in `src/feed.ts`.
- **Confirm_Step**: The code in `src/confirm.ts` that keeps confirmed rows and lists Unconfirmed_Candidates.
- **Unconfirmed_Candidate**: A Feed_Row that the Confirm_Step could not pin to one address.
- **Census_Function**: The function `census(spec)` in `src/census.ts`.
- **Crosscheck_Script**: The command `npm run crosscheck`, which runs `dist/scripts/crosscheck.js` in the Package.
- **Crosscheck_Group**: One group of the Crosscheck_Script statistics query, identified by the raw values of every declared Part field, with a row count.
- **City_Class**: The Class that the Record_Classifier gives to the whole-line part of a Crosscheck_Group, read as `classifyRecord(group, spec).wholeLine.class`, so no script calls `classify`.
- **Scan_Test**: A test that reads the source files of the Package and checks which files contain a given call.
- **Property_Test**: A fast-check test run with at least 1,000 runs.
- **Done_Commands**: The six commands `npm run build`, `npm test`, `npm run crosscheck`, `npm run lookup -- "2 Woodward Ave, Detroit, MI 48226"`, `npm run census` and `npm pack -w @aavi/sources`.
- **Spec_Validator**: The function `assertValidSpec` in `src/spec.ts`.
- **Workspace_Root**: The repository root and its `package.json`.
- **Lookup_Function**: The function `lookup` in `src/lookup.ts`.
- **Network_Call**: One request through the Package's bounded transport in `src/net.ts`.
- **Fixture**: A live response saved by the fixture recording script.
- **Fixture_Address**: One of the two permitted public building addresses, `2 Woodward Ave, Detroit, MI 48226` and `260 Broadway, New York, NY 10007`.

## Requirements

### Requirement 1: Source spec with three parts

**User Story:** As a maintainer, I want a Source_Spec to describe the whole line and each side as separate parts, so that each part is classified by its own map.

#### Acceptance Criteria

1. THE Source_Spec type SHALL contain a required `wholeLine` Part and optional `utilitySide` and `homeSide` Parts, each of the form `{ field, classMap }`.
2. THE Source_Spec type SHALL contain none of the fields `wholeLineField`, `utilitySideField`, `homeSideField` and the top-level `classMap`.
3. IF `assertValidSpec` receives a spec without a `wholeLine` Part, THEN THE Spec_Validator SHALL throw a SpecError that names `wholeLine`.
4. IF `assertValidSpec` receives a Part whose `field` is not a string of 1 to 2,048 characters matching `^[A-Za-z][A-Za-z0-9_]*$`, THEN THE Spec_Validator SHALL throw a SpecError that names that Part.
5. IF `assertValidSpec` receives a Part whose `classMap` is not a plain object (null, an array and any non-object value are rejected), THEN THE Spec_Validator SHALL throw a SpecError that names that Part.
6. IF `assertValidSpec` receives a Part whose `classMap` has a value that is not one of the four Class values, THEN THE Spec_Validator SHALL throw a SpecError that names that Part and the offending key.
7. IF `assertValidSpec` receives a Part that has a key other than `field` and `classMap`, THEN THE Spec_Validator SHALL throw a SpecError that names that Part and the key.
8. IF `assertValidSpec` receives a spec that contains any of the removed fields `wholeLineField`, `utilitySideField`, `homeSideField` or a top-level `classMap`, THEN THE Spec_Validator SHALL throw a SpecError that names that field as not known.
9. IF `assertValidSpec` receives a `utilitySide` or `homeSide` value that is present but is not an object, THEN THE Spec_Validator SHALL throw a SpecError that names that Part.
10. WHEN `assertValidSpec` receives a spec that declares neither side, only `utilitySide`, only `homeSide`, or both sides, THE Spec_Validator SHALL accept each of the four, provided `wholeLine` and every declared Part is valid.
11. THE Spec_Validator SHALL keep every other existing check, including the https check on `endpoint` and `publisherPage` and the bound of 2,048 characters on text values.

### Requirement 2: Detroit spec values

**User Story:** As a family, I want the Detroit spec to read both sides of my line, so that a lead pipe on either side shows as lead.

#### Acceptance Criteria

1. THE Detroit_Spec SHALL declare `wholeLine` with field `FEDERALCLASSIFICATION` and a Part_Map of exactly four entries: `Lead` as `lead`, `Galvanized` as `galvanized-requiring-replacement`, `Lead Status Unknown` as `unknown`, and `Non-Lead` as `non-lead`.
2. THE Detroit_Spec SHALL declare `utilitySide` with field `PUBLICMATERIAL` and `homeSide` with field `PRIVATEMATERIAL`.
3. THE Detroit_Spec SHALL give each of `utilitySide` and `homeSide` a Part_Map of exactly 11 entries: `PB` as `lead`, `GI` as `galvanized-requiring-replacement`, and `COP`, `Copper`, `CI`, `DI`, `PVC`, `PE`, `HDPE`, `AC` and `BS` each as `non-lead`.
4. WHEN the Classifier receives a value for a Detroit side, THE Classifier SHALL return `lead`, `galvanized-requiring-replacement` or `non-lead` only if the whole normalized value equals a Part_Map entry from criterion 3, with no substring matching (C1).
5. WHEN the Classifier receives any of `UNK`, `NA`, `STL`, `SC`, `EP`, `PU`, `PO`, `CP`, `PCCP`, `RCP`, `BR`, the empty text, or a value of only whitespace for a Detroit side, THE Classifier SHALL return `unknown`.
6. WHEN the Classifier receives a Detroit side value that is not in the Part_Map and not listed in criterion 5, THE Classifier SHALL return `unknown`.
7. THE Detroit_Spec test file SHALL record, for each value listed in criterion 5, the reason it is omitted from the Part_Map: `STL`: steel may be galvanized. `SC`: spun cast names how a pipe was made, not what it is made of. `EP`, `PU` and `PO`: linings or coatings that can sit inside a lead pipe. `CP`, `PCCP`, `RCP` and `BR`: concrete and brick are not service line materials, so the value is likely an entry error. `UNK` and `NA`: the utility's record says unknown.
8. THE Detroit_Spec SHALL keep its existing `key`, `name`, `publisherPage`, `dialect`, `endpoint`, `locality`, `addressField`, `excludeField` and `excludeValue` values byte-for-byte unchanged.

### Requirement 3: Classifying one value

**User Story:** As a maintainer, I want one rule for turning a raw value into a Class, so that no malformed value can read as non-lead.

#### Acceptance Criteria

1. THE Classifier SHALL accept exactly two arguments: a raw value and a Part_Map.
2. WHEN the raw value is a string whose trimmed text equals an own key of the Part_Map exactly and the mapped value is one of the four Class values, THE Classifier SHALL return the Class mapped to that key. Trimming removes only leading and trailing space (U+0020), tab (U+0009), carriage return (U+000D) and line feed (U+000A) characters.
3. IF the raw value is not a string (including `null`, `undefined`, number, boolean, object, array and symbol), THEN THE Classifier SHALL return `unknown` and SHALL NOT throw.
4. IF the trimmed text is empty, THEN THE Classifier SHALL return `unknown`.
5. IF the trimmed text is not an own key of the Part_Map, THEN THE Classifier SHALL return `unknown`.
6. THE Classifier SHALL compare the whole trimmed text against Part_Map keys and SHALL NOT match on a substring, a prefix, a case change, a separator difference, a Unicode normalization difference, or any whitespace character other than the four listed in criterion 2 (so a non-breaking space inside or around the text prevents a match).
7. IF the trimmed text is `constructor`, `__proto__`, `toString`, `hasOwnProperty` or any other name that exists only on the object prototype, THEN THE Classifier SHALL return `unknown`.
8. IF the Part_Map entry for the trimmed text holds a value that is not exactly one of the four Class values, THEN THE Classifier SHALL return `unknown`.
9. IF the Part_Map argument is `null`, `undefined` or not an object, THEN THE Classifier SHALL return `unknown` and SHALL NOT throw.

### Requirement 4: Classifying one record

**User Story:** As a family, I want the product to read the whole line and both sides of my record, so that a side the city lists as lead is never hidden.

#### Acceptance Criteria

1. WHEN the Record_Classifier receives a Feed_Row and a Source_Spec, THE Record_Classifier SHALL return exactly one Record_Result.
2. THE Record_Classifier SHALL classify the whole-line value, and the value of each Declared_Side, each with the Part_Map of that same Part.
3. WHEN the Record_Classifier classifies a Part value, THE Record_Classifier SHALL class it as non-lead only when its whole normalized value is a key that the Part_Map maps to non-lead, and SHALL NOT match on a substring.
4. THE Record_Classifier SHALL set `raw` of each Part_Result to the Feed_Row value of the Part field, unchanged in type and content, with a null kept as null.
5. IF a Feed_Row has no own property for a declared Part field, THEN THE Record_Classifier SHALL set `raw` of that Part_Result to null and its class to `unknown`.
6. IF the Source_Spec does not declare a side, THEN THE Record_Classifier SHALL set that side of the Record_Result to the string `not-published`.
7. THE Record_Classifier SHALL set `overall` to the most severe Class among the whole-line class and the class of every Declared_Side, in Severity_Order, so that `unknown` always ranks above non-lead.
8. WHILE a side is declared, THE Record_Classifier SHALL include that side in `overall`, and SHALL class its value as `unknown` when the value is blank, null, a number, an object, an array, or a text that is not in the Part_Map.
9. WHILE a side is not declared, THE Record_Classifier SHALL leave that side out of `overall`.
10. IF a Feed_Row has an own property named `__proto__` or `constructor`, THEN THE Record_Classifier SHALL read only the declared Part fields and SHALL return a Record_Result equal to the one it returns for the same Feed_Row without that property.
11. IF the Feed_Row is null, an array, or not an object, THEN THE Record_Classifier SHALL throw a TypeError (the Lookup_Function turns it into source-unavailable) and SHALL NOT return a class or a default class.

### Requirement 5: Overall class rules

**User Story:** As a family, I want the overall class to be the most severe part and never milder, so that unknown is never shown as non-lead.

#### Acceptance Criteria

1. THE Record_Classifier SHALL rank the four classes from most to least severe as `lead`, `galvanized-requiring-replacement`, `unknown`, `non-lead`.
2. THE Record_Classifier SHALL return `non-lead` as `overall` only when the whole-line class is `non-lead` and the class of every Declared_Side is `non-lead`.
3. WHEN any Declared_Side or the whole-line class is `lead`, THE Record_Classifier SHALL return `lead` as `overall`.
4. WHEN neither the whole-line class nor any Declared_Side is `lead`, and the whole-line class or any Declared_Side is `galvanized-requiring-replacement`, THE Record_Classifier SHALL return `galvanized-requiring-replacement` as `overall`.
5. WHEN neither the whole-line class nor any Declared_Side is `lead` or `galvanized-requiring-replacement`, and the whole-line class or any Declared_Side is `unknown`, THE Record_Classifier SHALL return `unknown` as `overall`.
6. WHEN a side is `not-published`, THE Record_Classifier SHALL exclude that side from the `overall` calculation and SHALL NOT treat it as `non-lead`.
7. WHEN every side is `not-published`, THE Record_Classifier SHALL return `overall` equal to the whole-line class.
8. FOR ALL 100 combinations of a whole-line class (4 values) and two sides, each being one of the four classes or `not-published` (5 values each), THE Record_Classifier SHALL return `overall` equal to the most severe class among the whole-line class and the declared sides.
9. THE Record_Classifier SHALL return `overall` equal to or more severe than the whole-line class for every Feed_Row, so that a side can raise the severity and never lower it.

### Requirement 6: One classification path for every row

**User Story:** As a maintainer, I want every place that classifies a row to use the same function, so that two parts of the product never disagree about one home.

#### Acceptance Criteria

1. THE Answer_Builder SHALL classify each kept Feed_Row with the Record_Classifier, and SHALL NOT assign an Overall_Class by any other means.
2. THE Confirm_Step SHALL hold, for each Unconfirmed_Candidate, the Feed_Row itself.
3. THE Confirm_Step SHALL rank each Unconfirmed_Candidate and each kept Feed_Row by `classifyRecord(row, spec).overall`, using the same severity order as the Record_Classifier, in which unknown ranks above non-lead.
4. WHEN the most severe unconfirmed Overall_Class is strictly more severe than the most severe kept Overall_Class, THE Lookup_Function SHALL return the Non_Answer `could-not-confirm-unique-match`.
5. WHEN the most severe unconfirmed Overall_Class is equal to or less severe than the most severe kept Overall_Class, THE Lookup_Function SHALL NOT return the Non_Answer `could-not-confirm-unique-match` because of the Confirm_Step.
6. WHEN there are 0 Unconfirmed_Candidates or 0 kept Feed_Rows, THE Confirm_Step SHALL report that no unconfirmed row is more severe, and THE Lookup_Function SHALL NOT return `could-not-confirm-unique-match` because of the Confirm_Step.
7. IF `classifyRecord` throws an error for any kept Feed_Row or Unconfirmed_Candidate, THEN THE Lookup_Function SHALL return a named Non_Answer that contains no class, and SHALL NOT supply a default Overall_Class.
8. THE Census_Function SHALL classify the whole-line raw value only, with the whole-line Part_Map, and SHALL keep its output fields unchanged, because it reports the city's own counts.
9. IF any file in `packages/sources/src` other than `classify.ts` and `census.ts` contains a call to `classify(`, THEN THE Scan_Test SHALL fail and SHALL name each offending file.
10. IF any file in `packages/sources/scripts` contains a call to `classify(`, THEN THE Scan_Test SHALL fail and SHALL name each offending file.

### Requirement 7: The answer carries both sides

**User Story:** As a family, I want to see the whole line and each side with the value the city published, so that I can check the record against my own pipe.

#### Acceptance Criteria

1. THE Answer SHALL carry `wholeLine`, `utilitySide` and `homeSide` as the Record_Classifier returns them for the chosen Feed_Row, and SHALL NOT carry `wholeLineRaw`, `utilitySideRaw` or `homeSideRaw`.
2. WHEN the Answer_Builder receives a non-empty kept list, THE Answer_Builder SHALL set `class` to the Overall_Class that ranks highest in Severity_Order across all kept Feed_Rows.
3. WHEN the Answer_Builder receives a non-empty kept list, THE Answer_Builder SHALL choose the first kept Feed_Row, in Feed order, whose Overall_Class equals `class`, and SHALL take `wholeLine`, `utilitySide` and `homeSide` from that one Feed_Row only.
4. THE Answer SHALL carry for `wholeLine`, `utilitySide` and `homeSide` the values published in the chosen Feed_Row, with no change to their text, and SHALL carry null for any of the three that is null in the chosen Feed_Row.
5. THE Answer SHALL carry `state`, `matchedAddress`, `recordCount`, `sourceName` and `sourceUrl` with the same meaning and values as before this change, and SHALL carry `asOf` equal to the exact text `date not published`.
6. IF the kept list has zero rows, or the matched address, source name or publisher page is an empty string or only whitespace, THEN THE Answer_Builder SHALL throw, THE Lookup_Function SHALL return `source-unavailable`, and THE Lookup_Function SHALL return no `class` and no partial Answer.
7. THE Answer SHALL carry no field that holds a Feed_Row column the Record_Classifier does not read.

### Requirement 8: Candidate query fields

**User Story:** As a maintainer, I want the candidate query to ask for exactly the fields the classifier reads, so that no other column arrives from the city.

#### Acceptance Criteria

1. THE Candidate_Query SHALL set `outFields` to the address field, the whole-line field and the field of every Declared_Side, each listed once, joined by commas with no spaces and in that order.
2. IF the Source_Spec declares no side, THEN THE Candidate_Query SHALL set `outFields` to the address field and the whole-line field only.
3. IF a field name is shared by two of the address field, the whole-line field and the Declared_Side fields, THEN THE Candidate_Query SHALL list that name once in `outFields`.
4. THE Candidate_Query SHALL send `f=json`, `returnGeometry=false`, ordering by OBJECTID and a row limit of 6, unchanged from the current query.
5. THE Candidate_Query SHALL keep its existing timeout, response size cap and refusal of a redirect to another host, with no change to their values.
6. IF the Candidate_Query reaches its timeout, its size cap or its row limit of 6, THEN THE Package SHALL return a named non-answer that carries no class, as required by C3 and C21.
7. THE Package SHALL keep the recorded Fixtures as they are, and THE Package SHALL include a test that asserts the Candidate_Query for the Detroit_Spec sends exactly `outFields=PROPERTYADDRESS,FEDERALCLASSIFICATION,PUBLICMATERIAL,PRIVATEMATERIAL`.

### Requirement 9: Package version

**User Story:** As a maintainer, I want the classifier version to change when the classifier changes, so that stored counts can be tied to the code that made them.

#### Acceptance Criteria

1. THE Package SHALL declare the version `0.2.0` in `packages/sources/package.json` and in the `packages/sources` entry of `package-lock.json`, and no other version string SHALL appear in either location for that package.
2. WHEN the Census_Function produces output, THE Census_Function SHALL stamp the output with the version string that `src/version.ts` takes from `packages/sources/package.json` through a JSON import, so that no file is read at run time, `src/` imports neither `node:fs` nor `node:path`, the Package stays safe to bundle into one file, and the stamp equals `0.2.0` while that file declares `0.2.0`.
3. IF the Package version supplied by the JSON import is missing, an empty string, or only whitespace, THEN THE Census_Function SHALL throw the `no-version` error before it makes any Network_Call, SHALL make zero Network_Calls, and SHALL produce no output.
4. WHEN the test suite runs, THE Package SHALL contain zero tests and zero fixtures that name version `0.1.0`, except a test that supplies `0.1.0` as input to show the stamp follows `package.json`, if one exists.
5. IF the version in `packages/sources/package.json` differs from the version in the `packages/sources` entry of `package-lock.json`, THEN THE Package test suite SHALL fail with a message naming both versions.

### Requirement 10: Live cross-check

**User Story:** As a maintainer, I want to compare our class with the city's whole-line class across the whole live Feed, so that I can see where the two sides change an answer.

#### Acceptance Criteria

1. THE Package SHALL define the script `crosscheck` in `packages/sources/package.json`, and the Workspace_Root SHALL define `crosscheck` in its `package.json` so that `npm run crosscheck` runs it from the repository root.
2. WHEN the Crosscheck_Script runs, THE Crosscheck_Script SHALL send exactly one statistics query to the Feed, grouped by the field of every Part the Source_Spec declares (Detroit today), with a row count per group.
3. WHEN the Crosscheck_Script receives a valid reply, THE Crosscheck_Script SHALL classify each Crosscheck_Group with the Record_Classifier, SHALL take its City_Class from `classifyRecord(group, spec).wholeLine.class`, and SHALL NOT call `classify` (Requirement 6.10 stands), so that each group has exactly one Overall_Class and one City_Class.
4. WHEN the Crosscheck_Script receives a valid reply, THE Crosscheck_Script SHALL print a table with exactly one line per Crosscheck_Group, each line holding the whole-line raw value, the utility-side raw value, the home-side raw value, our Overall_Class and the count. A null raw value SHALL be printed as the same fixed marker on every line.
5. WHEN the Crosscheck_Script receives a valid reply, THE Crosscheck_Script SHALL print three totals of rows: more severe than the City_Class, equal to the City_Class, and less severe than the City_Class. Severity SHALL be compared with the order used by the Record_Classifier, in which unknown ranks above non-lead (C2).
6. IF the total of rows less severe than the City_Class is greater than 0, THEN THE Crosscheck_Script SHALL exit with a non-zero code.
7. WHEN the query succeeded and the total of rows less severe than the City_Class is 0, THE Crosscheck_Script SHALL exit with code 0.
8. THE Crosscheck_Script SHALL print field values and counts only, with no address, no URL and no matched address (C40).
9. IF the query fails, the reply has the wrong shape, a count is not a whole number from 0 to 9,007,199,254,740,991, or a group value is neither text nor null, THEN THE Crosscheck_Script SHALL print exactly one line naming the failure kind, SHALL print no value from the reply and no table, SHALL print no totals, and SHALL exit with a non-zero code. The failure kind SHALL be one of a fixed, documented set of names.
10. THE Crosscheck_Script SHALL send the query through the same bounded transport as every other Network_Call, with a timeout, a size cap, a refusal of a redirect to another host and certificate checks on (C21). IF the transport reports that a timeout, size cap or redirect refusal was hit, THEN THE Crosscheck_Script SHALL apply criterion 9 and SHALL NOT print a class or a partial table (C21).
11. IF the reply holds more than 1,000 groups, THEN THE Crosscheck_Script SHALL treat it as a failure with the kind `too-many-groups`, SHALL print no table, and SHALL exit with a non-zero code.
12. WHEN the Crosscheck_Script receives a valid reply, THE Crosscheck_Script SHALL sum the group counts into a total of rows and SHALL print that total, and the printed more-severe, equal and less-severe totals SHALL add up to it exactly.
13. IF a valid reply holds 0 groups, THEN THE Crosscheck_Script SHALL print a total of 0 for every total, SHALL print no table lines, and SHALL exit with code 0.

### Requirement 11: Property tests for the classifier

**User Story:** As a maintainer, I want property tests that show unknown is never read as non-lead, so that the safety rule is proven and not assumed.

#### Acceptance Criteria

1. THE Package SHALL include a Property_Test that, FOR ALL combinations of a whole-line class and each side class or `not-published`, asserts `overall` is `non-lead` if and only if the whole-line class and every declared side class are `non-lead`.
2. THE Package SHALL include a Property_Test that, FOR ALL Feed_Rows where at least one declared side value maps to `lead`, asserts `overall` is `lead` for every generated value of the other parts, including `unknown`, `non-lead` and `not-published`.
3. THE Package SHALL include a Property_Test that, FOR ALL random strings of 0 to 200 characters that are not in a Part_Map after normalization, asserts the Classifier returns `unknown`, run separately for the whole-line map and for each side map.
4. THE Package SHALL include a Property_Test that, FOR ALL listed non-lead values of a Part_Map, asserts the Classifier returns `unknown` in each of these cases: the text `LEAD` is placed before the value, the text `LEAD` is placed after the value, and the value is joined to another listed value with `/` or `,`. Each placement is tested with no separator and with a single space.
5. THE Package SHALL include a Property_Test that asserts the Classifier returns `unknown` for each of these inputs, for each Part_Map: `Err:508`, `#REF!`, `un?known`, `NA`, the empty text, null, generated numbers, generated objects and generated arrays.
6. THE Package SHALL include an exhaustive test of the 100 combinations in Requirement 5.8, and the test SHALL assert that `overall` equals the most severe declared part for each of the 100 combinations, with `unknown` ranked above `non-lead`.
7. THE Package SHALL include a Property_Test that, FOR ALL kept Feed_Row lists of 1 to 20 rows, asserts the Answer `wholeLine`, `utilitySide` and `homeSide` raw values are byte-for-byte equal to the values of the chosen Feed_Row, and that all three come from that one Feed_Row.
8. THE Package SHALL include a Property_Test that, FOR ALL pairs of an Unconfirmed_Candidate whose home side is `PB` and a confirmed Feed_Row whose every part is non-lead, asserts the Lookup_Function returns `could-not-confirm-unique-match` and returns no class.
9. THE Package SHALL run each Property_Test above with at least 1,000 runs, and the run count SHALL be set only by the shared property configuration and not in the individual test files.
10. THE Package SHALL keep the existing Property_Tests, updated to the new spec shape and the new Answer shape, and SHALL run each of them with a run count equal to or higher than its count before the update.
11. IF a Property_Test finds a counterexample, THEN THE Package SHALL fail that test and report the failing input and the seed, so the run can be repeated with the same seed.

### Requirement 12: Example tests

**User Story:** As a maintainer, I want example tests for the spec and each schema check, so that a broken spec fails in a named place.

#### Acceptance Criteria

1. THE Package SHALL include one example test that asserts the Detroit_Spec passes `assertValidSpec` without throwing, and that the Detroit_Spec holds exactly the whole-line Part_Map entries and the side Part_Map entries named in Requirement 2, with no entry added and none missing.
2. THE Package SHALL include, for each schema check in Requirements 1.3 to 1.10, at least one example test that supplies a spec breaking that check and asserts that `assertValidSpec` throws the SpecError that Requirement names for it (or, for 1.10, accepts the spec), and at least one example test that supplies a spec satisfying that check and asserts that `assertValidSpec` does not throw.
3. THE Package SHALL include one example test for each value listed in Requirement 2.5, asserting that the Record_Classifier gives class `unknown` for that value when it is used with a Detroit side Part_Map.
4. WHEN the Record_Classifier is given a record for a side that the spec does not declare, THE Package's example test SHALL assert that the Record_Classifier returns the string `not-published`, and THE Package's example test SHALL assert that, for a declared side, the Record_Classifier returns a Part_Result and not the string `not-published`.
5. IF a Feed_Row lacks the field for a declared side, THEN THE Package's example test SHALL assert that the side has `raw` equal to null and class `unknown`.
6. IF a Feed_Row would give an overall class of `non-lead` and one declared side field is missing, THEN THE Package's example test SHALL assert that the overall class is `unknown`.
7. THE Package SHALL open each new test file with a comment of at most 3 lines that states what the file does not cover.
8. THE Package SHALL build every test Fixture from a live response recorded by the fixture recording script, and each Fixture SHALL hold public or commercial building records and counts only.
9. THE Package SHALL contain no family home address in any file in the repository, including test files, Fixtures and comments.

### Requirement 13: Completion checks and report

**User Story:** As the owner, I want proof that the whole package works end to end, so that I can review the change on evidence.

#### Acceptance Criteria

1. WHEN the work is complete, THE Package SHALL pass each of the Done_Commands, with `npm run build`, `npm test` and `npm pack -w @aavi/sources` each exiting with code 0 and `npm test` reporting 0 failed tests and 0 skipped tests.
2. WHEN the work is complete, THE Package SHALL run `npm run crosscheck` to exit with code 0 and print a less-severe total of 0.
3. WHEN `npm run lookup -- "2 Woodward Ave, Detroit, MI 48226"` completes, THE Package SHALL print exactly one of an Answer or a named Non_Answer, and SHALL exit with code 0.
4. WHEN the Feed returns exactly one confirmed match for the lookup in criterion 3, THE Package SHALL print an Answer that carries both side values, the matched address, the source and `asOf` as the Answer defines it (the text `date not published` for Detroit).
5. IF the lookup in criterion 3 prints a Non_Answer, THEN THE Package SHALL print the Non_Answer's name and no class, and the final report SHALL state which Non_Answer was printed.
6. WHEN `npm run census` completes, THE Package SHALL exit with code 0 and print per-class counts whose sum equals the printed total, stamped with version `0.2.0`.
7. WHEN the work is complete, THE final report SHALL include the full printed output of each of the Done_Commands, and the output of the lookup in criterion 3 SHALL show no street address other than the public building used in the command.
8. WHEN the work is complete, THE final report SHALL include the number of Property_Tests and, for each Property_Test, its name and its run count.
9. WHEN the work is complete, THE final report SHALL include the number of credits used as a single number, and SHALL state "not available" if the number cannot be read.
10. THE Package SHALL contain 0 scaffold leftovers, 0 em-dash characters in any comment, document or message, and 0 `TODO` comments.
