# Requirements Document

## Introduction

The package `@aavi/sources` reads one city today, Detroit, through a spec that assumes one shape of data: a whole-line class plus two side materials. The nine covered sources publish at least four shapes. Some publish a whole-line class. Some publish only side statuses. Some publish only side materials. Some add point-of-entry fields. Some put extra spaces after the house number in the address. Some publish a record date, some publish none, and some only a layer edit date.

This spec makes one engine read all of those shapes. It turns the rewritten invariants C1 and C2 of `docs/security/threat-model.md` into code. It also adds the record date to the answer (C5), fixes how a value is read (C1), and keeps the census and crosscheck in step with the same rule (C8).

Only Detroit is a city in this spec. It moves to the new schema. The other eight cities come in the next spec.

The rule from C2, in plain words. Each field a spec reads is official or raise-only. Official fields are the city's own classifications. Raise-only fields describe the pipe, such as a side material or a point-of-entry field. The base class is the most severe official class. A raise-only field that reads lead makes the answer lead. A raise-only field that reads galvanized-requiring-replacement turns an unknown base into galvanized-requiring-replacement. Nothing else a raise-only field says changes the answer. So the answer is never milder than the city's own class.

Out of scope: specs for any city other than Detroit, the Socrata and CKAN dialects, the city gate hook, address routing between cities, and the website.

## Glossary

- **Sources_Package**: The npm workspace package `@aavi/sources` in `packages/sources`.
- **Spec**: The data file that describes one city's source, validated by the Spec_Validator.
- **Spec_Validator**: The code in `src/spec.ts` that accepts or rejects a Spec.
- **Class**: One of `lead`, `galvanized-requiring-replacement`, `unknown`, `non-lead`.
- **Severity_Order**: The order from most to least severe: lead, galvanized-requiring-replacement, unknown, non-lead.
- **Part**: A declared field of a Spec together with its class map, written `{ field, classMap }`.
- **Class_Map**: An object from a whole trimmed value to a Class. Every value in it is one of the four Classes.
- **Official_Part**: A Part that carries the city's own classification. The whole-line Part is always official. A side Part is official when declared under `official`.
- **Raise_Only_Part**: A Part that describes the pipe and can only make the answer more severe. Declared under `raiseOnly` on a side.
- **Side**: Either the utility side or the home side of the service line.
- **Whole_Line**: The optional Part holding the city's class for the entire line.
- **Base_Class**: The most severe Class among the Official_Parts that a record reads.
- **Overall_Class**: The class of a record after the rule is applied, never milder than any Official_Part's Class.
- **Classifier**: The function `classifyRecord` in `src/classify.ts`. It is the only code that reads row values.
- **Reader**: The function `classify` in `src/classify.ts` that turns one raw value and one Class_Map into a Class.
- **Raw_Value**: The value exactly as the city's server returned it, untouched.
- **Safe_Integer**: A JSON number for which `Number.isSafeInteger` is true.
- **Address_Pattern**: A Spec setting, `prefix` or `spaced`, that decides the shape of the LIKE pattern.
- **Where_Builder**: The code in `src/where.ts` that builds the candidate filter.
- **Quoting_Function**: The function in `src/quote.ts` that accepts or refuses text before it enters a query (C20).
- **As_Of_Kind**: The Spec setting that says where a record date comes from: `none`, `row-field` or `layer-edit`.
- **As_Of**: The date line of an Answer.
- **Answer**: The lookup result that carries a Class (the `Answer` type in `src/types.ts`).
- **Feed**: The city's ArcGIS REST service as read by `src/feed.ts`.
- **Transport**: The bounded fetch in `src/net.ts` with timeout, size cap and same-host redirects only.
- **Candidate_Query**: The Feed call that returns candidate rows for one home.
- **Census_Job**: The function `census` in `src/census.ts`.
- **Census_Basis**: The field on a Census that says how its counts were made: `city class` or `combined sides`.
- **Raw_Counts**: The Census map from the text of raw values to a count.
- **Crosscheck**: The script `scripts/crosscheck.ts`.
- **Detroit_Spec**: `sources/detroit.json`.
- **RUNS_HEAVY**: The 1000-run property test setting in `test/helpers/propertyConfig.ts`.

## Requirements

### Requirement 1: Spec schema

**User Story:** As a maintainer adding a city, I want one spec schema that can describe every shape of source, so that a new city is one JSON file and no code.

#### Acceptance Criteria

1. WHEN a Spec is validated, THE Spec_Validator SHALL accept it only if it holds all of the fields `key`, `name`, `publisherPage`, `dialect`, `endpoint`, `locality`, `addressField`, `addressPattern` and `asOf`, and SHALL reject it, naming the first missing field, if any of them is absent.
2. IF `addressPattern` is any value other than the exact strings `prefix` or `spaced` (including a missing value, a different case, or a non-string), THEN THE Spec_Validator SHALL reject the Spec and name `addressPattern`.
3. WHERE a Spec declares `exclude`, THE Spec_Validator SHALL require `exclude` to be an object whose only fields are `field` and `value`, where `field` matches the plain identifier rule (a letter followed by letters, digits or underscores) and `value` is a string of 1 to 2048 characters.
4. IF `asOf` is not exactly `{ kind: "none" }`, `{ kind: "row-field", field }` with `field` a plain identifier, or `{ kind: "layer-edit" }`, THEN THE Spec_Validator SHALL reject the Spec and name the failing path (`asOf`, `asOf.kind` or `asOf.field`). An `asOf` object with any other field SHALL be rejected and the extra field named.
5. WHERE a Spec declares `wholeLine`, THE Spec_Validator SHALL require it to be a Part with a plain-identifier `field` and a Class_Map, and SHALL reject any other field on the Part.
6. WHERE a Spec declares `utilitySide` or `homeSide`, THE Spec_Validator SHALL require an object that has `official` as a Part, `raiseOnly` as a list of 1 to 20 Parts, or both. IF the object has neither, or `raiseOnly` is empty, longer than 20, or not a list, THEN THE Spec_Validator SHALL reject the Spec and name the path of the side.
7. IF a Spec declares no `wholeLine` and lacks `utilitySide`, `homeSide`, or the `official` Part of either side, THEN THE Spec_Validator SHALL reject the Spec and name the missing path (for example `homeSide.official`).
8. IF a field name appears more than once anywhere in a Spec, including in `addressField`, `exclude`, `asOf`, `wholeLine` and every side Part, THEN THE Spec_Validator SHALL reject the Spec and name the repeated field and the paths of its first two uses. Field names SHALL be compared case-sensitively.
9. IF a Class_Map holds a value that is not exactly one of the four Classes, THEN THE Spec_Validator SHALL reject the Spec and name the Part and the map key, as in `utilitySide.raiseOnly[1].classMap.PB`.
10. IF a Spec holds a field the schema does not define, or a field of the wrong type, THEN THE Spec_Validator SHALL reject the Spec and name the path of that field.
11. WHEN the Spec_Validator rejects a Spec, THE Spec_Validator SHALL report exactly one failure that names a path, using dot and bracket notation such as `utilitySide.raiseOnly[1].classMap.PB`, and SHALL accept no Spec that it has rejected.
12. THE Spec_Validator SHALL keep the existing checks: `https` scheme on `endpoint` and `publisherPage`, a 2048-character cap on every string, and no network call.
13. IF a Spec holds the field `excludeField` or `excludeValue`, THEN THE Spec_Validator SHALL reject the Spec and name that field, because both move into `exclude`.

### Requirement 2: Reading a value

**User Story:** As a parent relying on the answer, I want a value to read as non-lead only when the city's record says so in words the spec lists, so that a typo or odd value never reads as safe.

#### Acceptance Criteria

1. WHEN the Reader receives a string, THE Reader SHALL remove only ASCII space (U+0020), tab (U+0009), carriage return (U+000D) and line feed (U+000A) from both ends, and SHALL match the result against the keys of the Class_Map as an exact, case-sensitive whole value, with no substring, prefix, suffix or partial match (C1).
2. WHEN the Reader receives a Safe_Integer, THE Reader SHALL match its base-10 decimal text, with no leading zeros, no plus sign and no decimal point, against the keys of the Class_Map, so that the number 2 matches the key "2".
3. IF the Reader receives a number that is not a Safe_Integer, including 2.5, NaN, Infinity, -Infinity and negative zero, THEN THE Reader SHALL return `unknown`.
4. IF the Reader receives a boolean, null, undefined, bigint, symbol, function, object or array, THEN THE Reader SHALL return `unknown`.
5. IF the Reader receives the string "2.0" and the Class_Map has only the key "2", THEN THE Reader SHALL return `unknown`.
6. IF a trimmed string is empty, or is not an own key of the Class_Map, THEN THE Reader SHALL return `unknown`.
7. IF the Class_Map is not a plain object, or maps any key to a value that is not a Class, THEN THE Reader SHALL return `unknown` for every input, including inputs whose own key maps to a valid Class.
8. THE Reader SHALL leave every Raw_Value unchanged, so that the Classifier can return it exactly as received, including any whitespace removed for matching, for display.
9. THE Reader SHALL resolve keys such as `constructor`, `__proto__`, `toString` and `hasOwnProperty` only when they are own keys of the Class_Map, and SHALL return `unknown` when they are inherited.
10. IF the Reader throws or fails for any input, THEN THE Reader SHALL return `unknown` and SHALL NOT return any other class, so that no code path supplies a default non-unknown class (C3).

### Requirement 3: The Overall_Class rule

**User Story:** As a parent, I want the answer to be at least as severe as the city's own class, so that a family is never told something milder than the record.

#### Acceptance Criteria

1. THE Classifier SHALL set the Base_Class to the most severe Class among the Official_Parts of the record, using the Severity_Order of `lead`, then `galvanized-requiring-replacement`, then `unknown`, then `non-lead`, from most to least severe (C2).
2. WHEN any Raise_Only_Part of the record reads `lead`, THE Classifier SHALL set the Overall_Class to `lead`, whatever the Base_Class is.
3. WHEN no Raise_Only_Part reads `lead`, and at least one Raise_Only_Part reads `galvanized-requiring-replacement`, and the Base_Class is `unknown`, THE Classifier SHALL set the Overall_Class to `galvanized-requiring-replacement`.
4. WHEN no Raise_Only_Part reads `lead`, and a Raise_Only_Part reads `galvanized-requiring-replacement`, and the Base_Class is `non-lead`, `galvanized-requiring-replacement` or `lead`, THE Classifier SHALL set the Overall_Class equal to the Base_Class.
5. WHEN a Raise_Only_Part has a value that is not matched in whole as `lead` or `galvanized-requiring-replacement`, including `non-lead`, `unknown`, a blank, an unlisted value, a malformed value or null, THE Classifier SHALL leave the Overall_Class equal to the value it has from the other parts (C1).
6. THE Classifier SHALL return an Overall_Class that is never less severe, in the Severity_Order, than the Class of any Official_Part.
7. WHILE a Spec declares no `wholeLine`, THE Classifier SHALL return `non-lead` as the Overall_Class only when both Side Official_Parts read `non-lead`, and SHALL return `unknown` or a more severe Class in every other case (C2).
8. WHERE a Spec does not declare a Side, THE Classifier SHALL treat that Side as not published and SHALL NOT count it as a Class, and the Overall_Class SHALL NOT be `non-lead` on the grounds of that Side.
9. IF the Classifier receives a row that is null, an array, or any value other than a plain object, THEN THE Classifier SHALL throw an error whose text is the same for every input and contains no part of the row (C40).
10. IF a field is missing from a row, THEN THE Classifier SHALL read its Class as `unknown` and SHALL keep its Raw_Value as null.
11. THE Classifier SHALL be the only code in the Sources_Package that reads a field value from a row (C8).

### Requirement 4: The classifyRecord result

**User Story:** As a developer of the site and the Crew App, I want one result shape that shows every field behind a class, so that the page can show the city's own words.

#### Acceptance Criteria

1. WHEN `classifyRecord` is called with a row object and a Spec, THE Classifier SHALL return an object with exactly the fields `overall`, `base`, `wholeLine`, `utilitySide` and `homeSide`, where `overall` and `base` are each one Class as defined in Requirement 3.
2. WHERE the Spec declares `wholeLine`, THE Classifier SHALL return `wholeLine` as `{ field, role: "official", raw, class }`, where `field` is the declared field name, `raw` is the row's value for that field without change (`null` when the row has no own property of that name), and `class` is the Class the Reader of Requirement 2 returns for that raw value and the Class_Map of that field.
3. WHERE the Spec declares no `wholeLine`, THE Classifier SHALL return `wholeLine` as the text `not-published`.
4. WHERE the Spec declares a Side, THE Classifier SHALL return that Side as `{ class, parts }`, with `parts` listing every declared field of the Side as `{ field, role, raw, class }`, where `role` is `official` or `raise-only`, `raw` is the row's value without change as in criterion 2, and `class` is the Class the Reader of Requirement 2 returns for that raw value and the Class_Map of that Part.
5. WHERE the Spec declares no Side, THE Classifier SHALL return that Side as the text `not-published`, which is distinct from a Side whose `class` is `unknown`.
6. WHEN a Side has an official Part, THE Classifier SHALL set the Side's `class` by applying the rule of Requirement 3 to that Side alone, using no value from any other Side or from `wholeLine`.
7. WHEN a Side has only Raise_Only_Parts, THE Classifier SHALL set the Side's `class` to the most severe Class among those Parts, using the severity order of Requirement 3, for display only.
8. THE Classifier SHALL NOT use the `class` of a Side that has only Raise_Only_Parts to compute `base` or `overall`, so that changing any raw value in such a Side leaves `base` unchanged and changes `overall` only through the raise rule of Requirement 3.
9. THE Classifier SHALL list the Parts of a Side in the order the Spec declares them, with the official Part first.
10. WHEN `classifyRecord` is called twice with deeply equal rows and deeply equal Specs, THE Classifier SHALL return deeply equal results and SHALL leave the row and the Spec unmodified.
11. IF the row is not an object, is `null`, or is an array, THEN THE Classifier SHALL throw an error whose text contains no row value, and SHALL return no result and no Class.

### Requirement 5: Candidate query and address pattern

**User Story:** As a maintainer, I want the query to fit sources that put extra spaces after the house number, so that the right home is found without loosening the match.

#### Acceptance Criteria

1. WHEN the Address_Pattern is `prefix`, THE Where_Builder SHALL build `UPPER(<addressField>) LIKE '<number> <street part>%'`.
2. WHEN the Address_Pattern is `spaced`, THE Where_Builder SHALL build `UPPER(<addressField>) LIKE '<number> %<street part>%'`.
3. THE Where_Builder SHALL add every `%` itself, after the Quoting_Function has accepted the text, and SHALL pass no `%` that came from visitor text into the filter (C20).
4. IF the Quoting_Function refuses the number, the street part, or the exclusion value, THEN THE Where_Builder SHALL return no filter, THE Feed module SHALL send 0 requests to the city server, and THE Feed module SHALL return a named non-answer with no class (C3, C20).
5. WHERE a Spec declares `exclude`, THE Where_Builder SHALL add `AND (<field> IS NULL OR <field> <> '<value>')` with the value passed through the Quoting_Function.
6. WHERE a Spec declares no `exclude`, THE Where_Builder SHALL build the filter without an exclusion clause.
7. THE Where_Builder SHALL decide no match: every candidate row SHALL still be confirmed by the local address comparison, and a row the comparison does not confirm SHALL NOT be used for a class (C9, C7).
8. WHEN the Candidate_Query is built, THE Feed module SHALL request in `outFields` the address field, every declared Part field, and the `row-field` date field when declared, with each field name appearing exactly once.
9. THE Feed module SHALL request no field that the Spec does not declare (C27).
10. WHEN the Detroit_Spec is used, THE Feed module SHALL send `outFields=PROPERTYADDRESS,FEDERALCLASSIFICATION,PUBLICMATERIAL,PRIVATEMATERIAL` in that order.
11. IF the Candidate_Query returns a row count equal to the row limit, or the response signals that more rows exist, THEN THE Feed module SHALL return a named non-answer with no class (C7, C21).

### Requirement 6: Answer shape

**User Story:** As a parent, I want the answer to show the city's own record for the whole line and each side, so that I can see what the record says and where my answer came from.

#### Acceptance Criteria

1. THE Answer SHALL carry `class` (the Overall_Class), `base`, `wholeLine`, `utilitySide`, `homeSide` and `asOf`, with the values of all six taken from one chosen row.
2. THE Answer builder SHALL choose the first kept row, in Feed order, whose Overall_Class equals the most severe Overall_Class across all kept rows (C7).
3. THE Answer SHALL carry the matched address, the record count, the source name and the publisher page (C5), where the record count is the number of kept rows and `asOf` is the date the source gives for the record, not the time of our fetch.
4. IF any kept row cannot be classified, THEN THE Answer builder SHALL throw, and THE lookup SHALL return the non-answer `source-unavailable` with no class in it (C3).
5. IF no kept row carries the most severe Overall_Class, THEN THE Answer builder SHALL throw, and THE lookup SHALL return the non-answer `source-unavailable` with no class in it (C3).
6. THE Answer SHALL carry no address, identifier, row content or count belonging to any candidate or neighbour other than the chosen row's matched address (C27).
7. WHEN the confirmed rows hold a row that could not be confirmed and whose Overall_Class is strictly more severe than the Overall_Class of every kept row, THE lookup SHALL return the non-answer `could-not-confirm-unique-match` with no class in it, ranking Overall_Class values with unknown above non-lead (C2, C7).
8. WHEN every row that could not be confirmed has an Overall_Class equal to or less severe than the most severe kept row, THE lookup SHALL return the Answer built from the chosen kept row.

### Requirement 7: Record date (asOf)

**User Story:** As a parent, I want the answer to show the date the city's record carries, so that I know how old it is and am never shown our fetch time as the record's date.

#### Acceptance Criteria

1. WHERE the As_Of_Kind is `row-field`, THE Answer builder SHALL read the date field of the chosen row as ArcGIS epoch milliseconds, and SHALL return `asOf` as `{ date: "YYYY-MM-DD", basis: "record date" }`, with the date taken in UTC.
2. WHERE the As_Of_Kind is `layer-edit`, THE lookup SHALL read `editingInfo.dataLastEditDate` as epoch milliseconds from the layer description at the Spec's endpoint, and SHALL return `asOf` as `{ date: "YYYY-MM-DD", basis: "layer last edited" }`, with the date taken in UTC.
3. WHERE the As_Of_Kind is `layer-edit`, THE lookup SHALL make exactly one layer read through the Transport per lookup, and that read SHALL be subject to the same timeout, size cap and redirect rules as every other Transport call (C21).
4. WHERE the As_Of_Kind is `none`, THE Answer builder SHALL return `asOf` as the text `date not published`.
5. IF a `row-field` value is missing, null, not a Safe_Integer, or not convertible to a valid date, THEN THE Answer builder SHALL return `asOf` as the text `date unavailable` and SHALL still return the Answer with the class unchanged.
6. IF a `layer-edit` read fails at the Transport, times out, exceeds the size cap, returns a body of the wrong shape, lacks the field, or returns a value that is not a valid date, THEN THE lookup SHALL catch that failure within the layer read itself, SHALL return `asOf` as the text `date unavailable`, and SHALL still return the Answer with the class unchanged. The failure SHALL NOT reach the outer failure handler of the lookup and SHALL NOT turn the Answer into the non-answer `source-unavailable`.
7. THE Answer builder SHALL NOT use the fetch time, the current time, or a time from `deps.now` as a record date (C5).
8. THE Answer builder SHALL take the `row-field` date from the same chosen row as the class, so that the date and the class describe one record (C7).
9. WHERE the As_Of_Kind is `row-field`, THE lookup SHALL request the date field only through the Candidate_Query and SHALL make no additional Transport call for it.
10. WHEN a record carries a date that falls on a different calendar day in UTC than in local time, THE Answer builder SHALL return the UTC calendar day.
11. WHERE the As_Of_Kind is `layer-edit`, THE lookup SHALL make the layer read only after the Answer builder has produced an Answer, and SHALL make no layer read when the lookup returns a non-answer.

### Requirement 8: Census for a source with a whole-line class

**User Story:** As the Crew App, I want the daily counts to keep using the city's own class where the city publishes one, so that our counts match the city's.

#### Acceptance Criteria

1. WHILE a Spec declares `wholeLine`, THE Census_Job SHALL group counts by the whole-line field only, and SHALL add each group's count to the Class the Reader returns for that group's raw value.
2. WHILE a Spec declares `wholeLine`, THE Census_Job SHALL return Raw_Counts keyed by the raw whole-line text, with null and empty text both counted under the empty-string key, so that the sum of Raw_Counts equals the `total` of the Census.
3. THE Census_Job SHALL include a text field `basis` on every Census it returns.
4. WHILE a Spec declares `wholeLine`, THE Census_Job SHALL set `basis` to exactly `city class`.
5. THE Census_Job SHALL set the `version` of every Census to the version of the Sources_Package (C8).
6. IF the version of the Sources_Package cannot be read, THEN THE Census_Job SHALL fail with `no-version` before making any call to the Feed, and SHALL return no Census.
7. IF a Census_Job run fails for any reason, THEN THE Census_Job SHALL fail with exactly one of `feed-error`, `bad-json`, `transport-limit`, `bad-count`, `no-version`, `bad-spec` or `too-many-groups`, SHALL return no Census and no partial counts (C3, C21), and SHALL keep the rules each of the kinds other than `too-many-groups` has today.
8. IF a group count is not a non-negative integer, or a sum of counts is not a safe integer, THEN THE Census_Job SHALL fail with `bad-count`.
9. WHILE a Spec declares `wholeLine`, IF the server reports `exceededTransferLimit` as true, or the response holds more than 1000 groups (the same cap as Requirement 9 and the Crosscheck), THEN THE Census_Job SHALL throw a CensusError of kind `too-many-groups` and SHALL return no counts and no partial Classes (C21).

### Requirement 9: Census for a source without a whole-line class

**User Story:** As the Crew App, I want counts for a source that publishes only sides, so that every source can be counted and the counts follow the same rule as a lookup.

#### Acceptance Criteria

1. WHILE a Spec declares no `wholeLine`, THE Census_Job SHALL make exactly one statistics query per census run, grouped by every declared Part field, sent with no row limit, and bounded by the Transport timeout and size cap.
2. WHILE a Spec declares no `wholeLine`, THE Census_Job SHALL apply the Classifier to each group's Raw_Values and SHALL add the group's count to the count of the group's Overall_Class, which is one of the four Classes.
3. WHILE a Spec declares no `wholeLine`, THE Census_Job SHALL key Raw_Counts by the JSON text of the group's Raw_Values, written as an array in the order the Spec declares the fields, with a null value written as JSON `null`.
4. WHILE a Spec declares no `wholeLine`, THE Census_Job SHALL set `basis` to `combined sides`.
5. WHILE a Spec declares no `wholeLine`, IF the server reports `exceededTransferLimit` as true, or the response holds more than 1000 groups (the same cap as the Crosscheck), THEN THE Census_Job SHALL throw a CensusError of the new kind `too-many-groups` and SHALL return no counts and no partial Classes (C21).
6. WHILE a Spec declares no `wholeLine`, IF a group's count is not a whole number of zero or more that is a Safe_Integer, or the sum of all group counts is not a Safe_Integer, THEN THE Census_Job SHALL throw a CensusError of kind `bad-count` and SHALL return no counts.
7. WHILE a Spec declares no `wholeLine`, IF a group's Raw_Value is not a string, a Safe_Integer or null, THEN THE Census_Job SHALL throw a CensusError of kind `bad-json` and SHALL return no counts.
8. WHEN the Census_Job returns counts, THE Census_Job SHALL set `total` to the sum of all group counts and SHALL make the sum of `counts` over the four Classes equal `total` (C16).
9. THE CensusError message SHALL be the kind and nothing else, with no city value, field name or count in it, so that no city value reaches a log (C40).

### Requirement 10: Crosscheck

**User Story:** As a maintainer, I want a check that proves our rule is never milder than a city's own class, so that I can trust a source before it ships.

#### Acceptance Criteria

1. WHEN the Crosscheck starts, THE Crosscheck SHALL use the first argument as the source key, or use Detroit as the source key when no first argument is given.
2. IF the source key does not match, exactly and case-sensitively, the key of a known Spec, THEN THE Crosscheck SHALL make no network call, print `error: unknown-source`, and exit with code 1.
3. WHILE a Spec declares `wholeLine`, THE Crosscheck SHALL print three row totals, each a whole number of rows summed across all groups: rows whose Overall_Class from the Classifier is more severe than the city's whole-line class, rows equal to it, and rows less severe than it. Severity order is the Classifier's own order, with unknown ranked above non-lead.
4. WHILE a Spec declares `wholeLine`, THE Crosscheck SHALL exit with code 1 when the less-severe total is above 0, and with code 0 when the less-severe total is 0 and the query succeeded.
5. WHILE a Spec declares no `wholeLine`, THE Crosscheck SHALL print the row total for each Overall_Class only, and SHALL exit with code 0 when the query succeeds.
6. WHEN the query succeeds, THE Crosscheck SHALL group rows by every declared Part field, and SHALL print exactly one line per group. Each line shows the group's field values, its row count, and its Overall_Class.
7. IF the server reports the group list as cut short, or the list holds more than 1000 groups, THEN THE Crosscheck SHALL print `error: too-many-groups`, print no totals and no group lines, and exit with code 1.
8. IF the query fails because of a timeout, a non-success server reply, a redirect to another host, a response over the size cap, or a response that cannot be read, THEN THE Crosscheck SHALL print `error:` followed by the failure kind only, print no totals and no group lines, and exit with code 1.
9. THE Crosscheck SHALL print only failure kinds on error, and SHALL replace every character outside printable ASCII (code points 0x20 to 0x7E) in each printed Raw_Value with an escape sequence, as it does today (C40).

### Requirement 11: Detroit on the new schema

**User Story:** As a maintainer, I want Detroit moved to the new schema with its answers unchanged, so that the engine is proven on a real source before other cities arrive.

#### Acceptance Criteria

1. THE Detroit_Spec SHALL declare `wholeLine` on `FEDERALCLASSIFICATION` with a Class_Map whose entries (each raw value and its class) are identical to the Class_Map the Detroit spec held before this change, with no entry added, removed or reordered into a different class.
2. THE Detroit_Spec SHALL declare `utilitySide` as `{ raiseOnly: [PUBLICMATERIAL] }` and `homeSide` as `{ raiseOnly: [PRIVATEMATERIAL] }`, each with a side Class_Map whose entries are identical to the side Class_Map the Detroit spec held for that side before this change.
3. THE Detroit_Spec SHALL declare `exclude` as `{ field: "SERVICETYPE", value: "Fire Line" }`.
4. THE Detroit_Spec SHALL declare `addressPattern` as `prefix` and `asOf` as `{ kind: "none" }`.
5. THE Sources_Package SHALL keep every recorded fixture byte-for-byte identical to its content before this change.
6. WHEN Crosscheck completes for Detroit against the live Feed with no failure, THE Crosscheck SHALL print 0 rows more severe and 0 rows less severe.
7. IF the live Detroit Crosscheck prints more than 0 rows more severe, THEN the builder SHALL report the count and the raw field values of each such row, and SHALL NOT change the rule or the Detroit maps to make the count 0.
8. IF the Crosscheck for Detroit cannot complete because the live Feed times out, is unreachable, returns a response over its size cap, or hits its row limit, THEN THE Crosscheck SHALL report a named failure, SHALL NOT print a count of 0 rows more severe or 0 rows less severe, and SHALL NOT report the Detroit move as verified.
9. IF the live Detroit Crosscheck prints more than 0 rows less severe, THEN the builder SHALL report the count and the raw field values of each such row, and SHALL NOT change the rule or the Detroit maps to make the count 0.

### Requirement 12: Property tests and examples

**User Story:** As the owner, I want property tests that prove the rule, so that a wrong answer about a family's pipe cannot slip in through a refactor.

#### Acceptance Criteria

1. THE test suite SHALL include a property test at RUNS_HEAVY that, for every generated set of Official_Parts, the Overall_Class is never milder than any Official_Part's Class, and `base` equals the most severe Class among the Official_Parts.
2. THE test suite SHALL include a property test at RUNS_HEAVY that, for every generated input where any Raise_Only_Part reads `lead`, the Overall_Class is `lead`.
3. THE test suite SHALL include a property test at RUNS_HEAVY that a Raise_Only_Part reading `galvanized-requiring-replacement` over an `unknown` base gives the Overall_Class `galvanized-requiring-replacement`, and that over a `non-lead`, `galvanized-requiring-replacement` or `lead` base it changes the Overall_Class in no way other than the one stated in criterion 2 of Requirement 3.
4. THE test suite SHALL include a property test at RUNS_HEAVY that Raise_Only_Parts reading `non-lead` or `unknown` never change the Overall_Class, with generated values that include blank, unlisted, malformed and null values and numbers that are not keys.
5. THE test suite SHALL include a property test at RUNS_HEAVY that, for every generated input without `wholeLine`, the Overall_Class is `non-lead` only when both Side official Parts read `non-lead`.
6. THE test suite SHALL include an exhaustive test that runs every combination of whole-line Class (each Class value, or not published), each Side's official Class (each Class value, or none), and each Side's raise-only Class (each Class value, or none), and that asserts the expected Overall_Class for each combination and that the number of combinations run equals the product of the option counts.
7. THE test suite SHALL include a property test at RUNS_HEAVY that every generated Safe_Integer matches its decimal key, and example assertions that 2.5, NaN, Infinity, true and "2.0" never match the key "2".
8. THE test suite SHALL include a property test at RUNS_HEAVY that the `spaced` pattern builds `<number> %<street part>%`, and that both patterns return a refusal, with no query text produced, for every text the Quoting_Function refuses.
9. THE test suite SHALL include tests of `asOf` for each As_Of_Kind using a fake Transport, including a test where the layer read fails and a test where the date is malformed, and SHALL assert that each of those two cases gives `date unavailable` and no date value.
10. THE test suite SHALL include tests of the side-only Census that assert the grouped query sent, the `basis` value returned, the exact set of Raw_Counts keys returned, and a `too-many-groups` result for each of two triggers: the server reports `exceededTransferLimit` as true, and the server returns more than 1000 groups. THE test suite SHALL also assert both triggers, with the same `too-many-groups` result and no counts, for the Census_Job on the whole-line path.
11. THE test suite SHALL include, for each rule in Requirement 1 that rejects a Spec, one Spec_Validator test that supplies a Spec broken only in that rule, asserts the Spec is rejected, and asserts the error text contains the name of the offending Part.
12. THE test suite SHALL include a round-trip property at RUNS_HEAVY that parsing a valid Spec from JSON text, serializing it, and parsing the result again gives a Spec deeply equal to the first parsed Spec.
13. THE test suite SHALL keep every property test that existed before this change, updated to the new shapes, at the run count it had before this change or higher.
14. THE test suite SHALL keep the test that asserts the Detroit Candidate_Query sends exactly `outFields=PROPERTYADDRESS,FEDERALCLASSIFICATION,PUBLICMATERIAL,PRIVATEMATERIAL`.
15. THE test file for each new area SHALL open with a comment of at most 3 lines that states what the file does not cover.
16. THE test fixtures SHALL hold only public buildings and counts, SHALL contain no family home address, and SHALL be recorded from live responses, not typed by hand.
17. IF a property test finds a counterexample, THEN THE test suite SHALL report the test as failed, SHALL print the failing input and the seed needed to replay it, and SHALL end with a non-zero exit status.

### Requirement 13: Package version and public exports

**User Story:** As the owner of the Crew App, I want a new package version, so that every stored count says which normalizer and classifier made it.

#### Acceptance Criteria

1. THE Sources_Package SHALL declare the version `0.3.0` in `packages/sources/package.json`, and the version the package reports at run time SHALL equal that string exactly.
2. THE Sources_Package SHALL export from `src/index.ts` every type and function that the site and the Crew App import to read the shapes added in this release, so that a consumer importing only from the package entry point compiles under TypeScript strict mode with no import from an internal path.
3. THE Sources_Package SHALL declare zero entries under `dependencies` in `packages/sources/package.json` (the `tech` rule).
4. THE Sources_Package SHALL call the built-in `fetch` only from the Transport, and every Transport call, including the new layer read and the grouped census query, SHALL keep the timeout, size cap and redirect refusal the Transport applies today (C21). The Candidate_Query SHALL keep the Feed's candidate row limit. Grouped queries SHALL send no row limit and SHALL be bounded by the 1000-group cap instead.
5. IF a call exceeds the timeout or the size cap, or a Candidate_Query reaches the Feed's candidate row limit, or a grouped query exceeds the 1000-group cap, or a call is redirected to another host, THEN THE Sources_Package SHALL return a named non-answer that carries no class and no partial result (C3, C21).
6. IF the package version is missing or blank, THEN THE Sources_Package SHALL throw an error and SHALL NOT return a default version string.

### Requirement 14: Final verification

**User Story:** As the owner, I want proof that the whole package works against the live sources, so that I can review the change on evidence.

#### Acceptance Criteria

1. WHEN the work is finished, THE builder SHALL run `npm run build` from the repository root, and the command SHALL exit with code 0 and report 0 TypeScript errors.
2. WHEN the work is finished, THE builder SHALL run `npm test` from the repository root, and the command SHALL exit with code 0, report 0 failed tests, and report 0 skipped tests, including 0 skipped property tests.
3. WHEN the work is finished, THE builder SHALL run `npm run crosscheck` against the live Detroit source, and the command SHALL print a count of 0 rows more severe and a count of 0 rows less severe, together with the number of rows compared, which SHALL be greater than 0.
4. IF `npm run crosscheck` cannot reach the live Detroit source within its timeout, or hits a size or row limit, THEN THE builder SHALL report the named failure and SHALL NOT report the crosscheck as passed.
5. WHEN the work is finished, THE builder SHALL run `npm run lookup -- "2 Woodward Ave, Detroit, MI 48226"` against the live sources, and the command SHALL return an Answer that contains the matched address, the source, the source's own `asOf` value, and each field added by this change.
6. IF the lookup in criterion 5 returns a non-answer, THEN THE builder SHALL report the named non-answer in the final report and SHALL NOT report the lookup as passed.
7. WHEN the work is finished, THE builder SHALL run `npm run census` against the live sources, and the command SHALL print a Census whose `basis` equals `city class` and whose `version` equals `0.3.0`.
8. WHEN the work is finished, THE builder SHALL run `npm pack -w @aavi/sources`, and the command SHALL exit with code 0 and produce one package file for `@aavi/sources` at version `0.3.0`.
9. WHEN the work is finished, THE final report SHALL include, for each command in criteria 1 to 3, 5, 7 and 8, the command line, its exit code, and its printed output, with the lookup output showing no street address other than the public test address in criterion 5.
10. WHEN the work is finished, THE final report SHALL list each property test file with the number of runs it executed, and SHALL state the number of credits used.
11. THE builder SHALL NOT run any git command.
12. THE builder SHALL NOT use a mocked response in the product, and SHALL keep every test fixture inside a test folder.
