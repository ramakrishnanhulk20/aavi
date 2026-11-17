# Requirements Document

## Introduction

The core slice proves Aavi's lookup path end to end on one city, Detroit, using live data. It is one npm workspace package, `@aavi/sources`, with a Detroit source spec, a classifier, a census function, a lookup function and three command line scripts. It has no website, no database, no other city and no agent.

The slice upholds these invariants from `docs/security/threat-model.md`: C1 (non-lead only from a positive record), C3 (every failure is a named non-answer with no class), C5 (the answer names its address, source and date), C7 (one home or no answer), C8 (one classifier and one normalizer, versioned), C9 (the city's filter only narrows), C20 (visitor text reaches a query only as a quoted value), C21 (every query and response is bounded), C22 (only reviewed destinations), C23 (encrypted and checked connections).

Wording note: the lookup states and class names below are the product's data contract. They are written exactly as this document gives them.

## Glossary

- **Package**: The npm workspace package `@aavi/sources`, version 0.1.0, located in `packages/sources`.
- **Workspace_Root**: The root `package.json` that declares npm workspaces, together with the root MIT `LICENSE` file.
- **Source_Spec**: A data-only JSON file in `packages/sources/sources` that describes one utility feed. It holds no code.
- **Detroit_Spec**: The Source_Spec in `packages/sources/sources/detroit.json`.
- **Feed**: The ArcGIS FeatureServer layer named by the `endpoint` field of a Source_Spec.
- **Geocoder**: The US Census onelineaddress geocoding service at `https://geocoding.geo.census.gov/geocoder/locations/onelineaddress`.
- **Class**: One of four values: `lead`, `galvanized-requiring-replacement`, `unknown`, `non-lead`.
- **Severity_Order**: The ranking of Class values from most to least severe: `lead`, `galvanized-requiring-replacement`, `unknown`, `non-lead`.
- **Classifier**: The `classify(rawValue, spec)` function.
- **Census_Function**: The `census(spec)` function.
- **Lookup_Function**: The `lookup(spec, typedAddress)` function.
- **Typed_Address**: The text a visitor typed, passed to the Lookup_Function.
- **Matched_Address**: The `matchedAddress` string the Geocoder returns for a match.
- **Candidate**: A Feed row returned by the where clause in lookup step c.
- **Candidate_Limit**: The value 6, used as `resultRecordCount` in the Feed query.
- **Unconfirmed_Candidate**: A Candidate that is not kept because its address is null or empty, or because the Geocoder returns zero matches or more than one match for it. A Candidate that the Geocoder confirms as one different address is not an Unconfirmed_Candidate.
- **Quoting_Function**: The single function that turns a text value into a quoted ArcGIS where-clause string literal.
- **Where_Clause**: The ArcGIS `where` parameter built for the Feed query in lookup step c.
- **Answer**: A Lookup_Function result with `state` equal to `answer`.
- **Non_Answer**: A Lookup_Function result with `state` equal to one of `address-not-found`, `more-than-one-address`, `no-exact-match`, `could-not-confirm-unique-match`, `source-unavailable`. A Non_Answer has no `class` field.
- **Network_Call**: Any HTTP request the Package sends, to the Geocoder or to a Feed.
- **Network_Guard**: The shared code path that applies the transport limits to every Network_Call.
- **Fixture**: A recorded response from a live service, stored in a test folder.
- **Fixture_Address**: One of the two permitted recording addresses: `2 Woodward Ave, Detroit, MI 48226` and `260 Broadway, New York, NY 10007`.
- **Census_Script**: The command `npm run census -w @aavi/sources`.
- **Lookup_Script**: The command `npm run lookup -w @aavi/sources -- "<address>"`.
- **Sample_Script**: The command `npm run sample -w @aavi/sources -- <count>`.
- **Own_Files**: The two data files the Package reads for itself: `sources/detroit.json` and `package.json`.
- **Bundled_File**: A single temporary ESM file that esbuild writes from `src/index.ts`, with every import of the Package inlined. The Crew App bundles the Package this way.

## Requirements

### Requirement 1: Workspace and package structure

**User Story:** As a maintainer, I want a correctly configured npm workspace package, so that later apps can import one shared classifier at a known version.

#### Acceptance Criteria

1. THE Workspace_Root SHALL declare `packages/*` as an npm workspace in its `package.json` `workspaces` field, such that `npm ls -w @aavi/sources` resolves the Package without error.
2. THE Workspace_Root SHALL include a `LICENSE` file at the repository root whose text is the standard MIT license text with a non-empty copyright holder and year.
3. THE Package SHALL have the name `@aavi/sources` and the version `0.1.0` in its `package.json`.
4. THE Package SHALL be written in TypeScript with the `strict` compiler option set to `true` and SHALL be compiled as ES modules, with `"type": "module"` set in its `package.json`.
5. THE Package SHALL declare `>=22` (Node 22 or newer) in its `engines.node` field.
6. THE Package SHALL declare zero entries in `dependencies` and SHALL use the built-in global `fetch` for every Network_Call, with no third-party HTTP client imported in its source.
7. THE Package SHALL list `vitest` and `fast-check` in `devDependencies` only, and SHALL NOT list either in `dependencies`, `peerDependencies`, or `optionalDependencies`.
8. WHEN `tsc` builds the Package, THE Package SHALL write compiled JavaScript files (`.js`) and type declaration files (`.d.ts`) to the `dist` folder and SHALL exit with code 0.
9. IF `tsc` reports one or more type errors, THEN THE Package SHALL exit with a non-zero code and SHALL report each error with its file and line.
10. WHEN `npm pack -w @aavi/sources` runs after a successful build, THE Package SHALL produce a tarball that contains the `dist` folder and the `sources` folder, each with at least one file, and that contains no file whose name begins with `record-fixtures`, so that the fixture recorder is not published.
11. WHEN `npm test` runs at the Workspace_Root, THE Workspace_Root SHALL run the Package tests with vitest in single-run (non-watch) mode and SHALL exit with code 0 if all tests pass.
12. IF any Package test fails during `npm test` at the Workspace_Root, THEN THE Workspace_Root SHALL exit with a non-zero code and SHALL report the name of each failing test.

### Requirement 2: Detroit source spec as data

**User Story:** As a maintainer, I want the Detroit feed described in a data file, so that city details are reviewed as data and not as code.

#### Acceptance Criteria

1. THE Detroit_Spec SHALL be a single file at `packages/sources/sources/detroit.json` that parses as valid JSON, whose top-level value is a JSON object, and that contains no executable code, no function values and no comments.
2. THE Detroit_Spec SHALL contain exactly the 13 fields `key`, `name`, `publisherPage`, `dialect`, `endpoint`, `locality`, `addressField`, `wholeLineField`, `utilitySideField`, `homeSideField`, `excludeField`, `excludeValue` and `classMap`, where `locality` is an object holding the strings `city` and `state`, `classMap` is a JSON object, and every other field is a non-empty string of at most 2,048 characters.
3. THE Detroit_Spec SHALL carry, for each field, a value identical (case-sensitive, exact match) to the value listed here, and no other `classMap` keys: `key` is `detroit`; `name` is `Detroit Water and Sewerage Department`; `publisherPage` is `https://detroitmi.gov/LSLR`; `dialect` is `arcgis`; `endpoint` is `https://utility.arcgis.com/usrsvcs/servers/785ae3fe403c46e48434c9f3108f9c10/rest/services/Service_Lines_Public/FeatureServer/0`; `locality` is `{ "city": "Detroit", "state": "MI" }`; `addressField` is `PROPERTYADDRESS`; `wholeLineField` is `FEDERALCLASSIFICATION`; `utilitySideField` is `PUBLICMATERIAL`; `homeSideField` is `PRIVATEMATERIAL`; `excludeField` is `SERVICETYPE`; `excludeValue` is `Fire Line`; and `classMap` holds exactly these four pairs: `Lead` to `lead`, `Galvanized` to `galvanized-requiring-replacement`, `Lead Status Unknown` to `unknown`, and `Non-Lead` to `non-lead`.
4. THE Detroit_Spec SHALL map each of the four `classMap` keys to exactly one Class value, and each Class value SHALL be a member of the set of Class values defined in the Glossary.
5. THE Detroit_Spec SHALL set `endpoint` and `publisherPage` to absolute URLs whose scheme is `https`, and each URL SHALL parse without error as a URL.
6. THE Package SHALL build every Network_Call URL for the Feed from the `endpoint` of a Source_Spec, and SHALL build every Network_Call URL for the Geocoder from a single constant defined in reviewed code, with no part of a Geocoder URL read from any Source_Spec.
7. IF a Source_Spec is not valid JSON, lacks a required field, contains a field of the wrong type or an empty string value, has a `classMap` value that is not a defined Class, or has an `endpoint` or `publisherPage` whose scheme is not `https`, THEN THE Package SHALL reject that Source_Spec with an error that names the failing field or condition and SHALL make zero Network_Calls for it.

### Requirement 3: Classify a raw value

**User Story:** As a family member relying on the answer, I want a raw record value to become a class only on an exact listed match, so that a typo or odd value never reads as non-lead.

#### Acceptance Criteria

1. WHEN the Classifier receives a string, THE Classifier SHALL remove leading and trailing whitespace characters (space, tab, carriage return, line feed) from the string and look up the whole trimmed value in the `classMap` of the Source_Spec by exact, case-sensitive equality.
2. WHEN the trimmed value equals a `classMap` key, THE Classifier SHALL return the Class that the key maps to.
3. IF the raw value is null, THEN THE Classifier SHALL return `unknown` without throwing an error.
4. IF the raw value is not a string and is not null (for example a number, boolean, object or undefined), THEN THE Classifier SHALL return `unknown` without throwing an error.
5. IF the trimmed value is empty, THEN THE Classifier SHALL return `unknown`.
6. IF the trimmed value does not equal any `classMap` key, THEN THE Classifier SHALL return `unknown`.
7. IF the `classMap` of the Source_Spec is empty, THEN THE Classifier SHALL return `unknown` for every input.
8. WHEN the Classifier receives any of these values, THE Classifier SHALL return `unknown`: `Err:508`, `#REF!`, `un?known`, `COPPER/LEAD`, and each `classMap` key with ` LEAD` appended.
9. THE Classifier SHALL compare trimmed values against `classMap` keys only by exact equality, with no substring, prefix, suffix, regular-expression or fuzzy comparison.
10. THE Classifier SHALL return only a Class listed in the `classMap` values of the Source_Spec or `unknown`.
11. FOR ALL strings that are not a `classMap` key after trimming, THE Classifier SHALL return `unknown` (property test, minimum 100 generated inputs per run, including empty strings, whitespace-only strings, strings with embedded newlines, and `classMap` keys with altered case).
12. WHEN the Classifier receives a `classMap` key with leading or trailing whitespace characters (space, tab, carriage return, line feed), THE Classifier SHALL return the Class that the key maps to (for example, `Lead` followed by a newline and a tab returns `lead`).

### Requirement 4: Overall class from several records

**User Story:** As a family member relying on the answer, I want the most severe class to win when several records exist for one home, so that a worse record is never hidden.

#### Acceptance Criteria

1. WHEN the Lookup_Function holds one or more kept Candidates, THE Lookup_Function SHALL set the overall class to the Class that ranks highest in the Severity_Order among the Classes of those Candidates.
2. THE Severity_Order SHALL rank `lead` above `galvanized-requiring-replacement`, `galvanized-requiring-replacement` above `unknown`, and `unknown` above `non-lead`.
3. WHEN the Lookup_Function evaluates a kept Candidate, THE Lookup_Function SHALL compute the Class of that Candidate by passing the Candidate's `wholeLineField` value to the Classifier and using the single Class the Classifier returns.
4. FOR ALL non-empty lists of 1 to 100 Classes, THE overall class SHALL be the most severe member of the list according to the Severity_Order, regardless of list order or the number of repeated Classes (property test).
5. WHEN the Lookup_Function holds one or more kept Candidates, THE Lookup_Function SHALL take `wholeLineRaw`, `utilitySideRaw` and `homeSideRaw` together from one single Candidate whose Class is the overall class, and where several Candidates share that Class, from the first such Candidate in Feed order (ordered by OBJECTID).
6. IF the Lookup_Function holds zero kept Candidates, THEN THE Lookup_Function SHALL leave the overall class unset, SHALL NOT invoke the Classifier, and SHALL return no `wholeLineRaw`, `utilitySideRaw` or `homeSideRaw` values.

### Requirement 5: Quote values for the Feed filter

**User Story:** As a maintainer, I want one quoting function for every value placed in a Feed filter, so that no character from a visitor's text can change the meaning of the query.

#### Acceptance Criteria

1. THE Package SHALL contain exactly one Quoting_Function, and every value placed in a Where_Clause SHALL pass through it.
2. WHEN the Quoting_Function receives text, THE Quoting_Function SHALL return the text wrapped in single quotes with each ASCII single quote (U+0027) in the text doubled and every other character left unchanged.
3. IF the text contains any character other than an ASCII letter (A-Z, a-z), an ASCII digit (0-9), a space, an apostrophe, a hyphen, a period or a slash, THEN THE Quoting_Function SHALL refuse the value and SHALL return no quoted literal, so that `%`, `_`, `[`, `]`, `^`, `\`, control characters and Unicode quotation marks are all refused.
4. WHEN the Quoting_Function refuses a value, THE Lookup_Function SHALL return `no-exact-match`, SHALL send no Feed query, and SHALL leave no partially built Where_Clause in use.
5. WHEN the Quoting_Function receives text containing `--` and no character outside the allowed set, THE Quoting_Function SHALL treat the `--` as plain text inside the quoted literal, with any apostrophe doubled, so that it does not end the literal or add a clause.
6. THE Lookup_Function SHALL build the Where_Clause only from the house number, the street part, `addressField`, `excludeField` and `excludeValue`, never from the Typed_Address.
7. FOR ALL text values accepted by the Quoting_Function, THE returned literal SHALL have balanced single quotes (every single quote inside the wrapping pair appears in doubled form), and the Where_Clause built from it SHALL contain no `%` or `_` that came from that text (property test, minimum 1,000 generated inputs per run, including inputs with `'`, `--`, and characters outside the allowed set).

### Requirement 6: Geocode the typed address

**User Story:** As a visitor, I want my typed address resolved to one confirmed address, so that the lookup is about the right home.

#### Acceptance Criteria

1. WHEN the Lookup_Function receives a Typed_Address of 1 to 100 characters, THE Lookup_Function SHALL call the Geocoder with `address` set to the Typed_Address, `benchmark` set to `Public_AR_Current` and `format` set to `json`.
2. IF the Typed_Address is empty, consists only of whitespace, or is longer than 100 characters, THEN THE Lookup_Function SHALL return `address-not-found` and SHALL send no Network_Call.
3. IF the Geocoder returns zero matches, THEN THE Lookup_Function SHALL return `address-not-found`.
4. IF the Geocoder returns more than one match, THEN THE Lookup_Function SHALL return `more-than-one-address` and SHALL NOT select any match.
5. WHEN the Geocoder returns exactly one match, THE Lookup_Function SHALL take the house number from the first whitespace-separated token of the Matched_Address, SHALL build the street part by joining with single spaces the non-empty values of the match's `addressComponents` entries `preQualifier`, `preDirection`, `preType` and `streetName`, in that order, skipping empty or missing ones, and SHALL take the ZIP code from the `zip` component of the match's `addressComponents`, where `streetName` must be non-empty.
6. THE Lookup_Function SHALL send the Typed_Address to the Geocoder only as a URL-encoded query parameter value and SHALL use it nowhere else.
7. IF the Matched_Address has no first token, or `addressComponents` has a missing or empty `streetName` or a missing or empty `zip`, THEN THE Lookup_Function SHALL return `source-unavailable`.
8. IF the Geocoder does not return a response within 10 seconds, returns a non-success response, or returns a response that cannot be parsed, THEN THE Lookup_Function SHALL return `source-unavailable` and SHALL make no further Network_Call for that lookup.

### Requirement 7: Query the Feed for candidates

**User Story:** As a visitor, I want the Feed asked a narrow, bounded question, so that the result is a short candidate list I can check locally.

#### Acceptance Criteria

1. WHEN the Lookup_Function holds a house number and a street part, THE Lookup_Function SHALL send exactly one query to the Feed with `f` set to `json`, `returnGeometry` set to `false`, `resultRecordCount` set to the Candidate_Limit, `orderByFields` set to `OBJECTID` and a Where_Clause of the form `UPPER(<addressField>) LIKE '<number> <street part>%' AND (<excludeField> IS NULL OR <excludeField> <> '<excludeValue>')`.
2. WHEN the Lookup_Function builds the Where_Clause, THE Lookup_Function SHALL convert the house number and street part to upper case, and SHALL pass the address value and the `excludeValue` through the Quoting_Function before inserting them into the Where_Clause.
3. IF the Feed reports `exceededTransferLimit` as true, THEN THE Lookup_Function SHALL return `could-not-confirm-unique-match` and SHALL NOT return any candidate row.
4. IF the Feed returns a number of rows equal to the Candidate_Limit, THEN THE Lookup_Function SHALL return `could-not-confirm-unique-match` and SHALL NOT return any candidate row.
5. IF the Feed returns zero rows and the response contains no error object, THEN THE Lookup_Function SHALL return `no-exact-match`.
6. IF the Feed response contains an error object, THEN THE Lookup_Function SHALL return `source-unavailable`, regardless of any rows or `exceededTransferLimit` value in the same response.
7. IF the Feed does not return a complete response within 10 seconds, or the response is not valid JSON, THEN THE Lookup_Function SHALL return `source-unavailable` and SHALL NOT retry the query.
8. IF the Feed returns more than zero and fewer than Candidate_Limit rows, no error object is present and `exceededTransferLimit` is not true, THEN THE Lookup_Function SHALL pass all returned rows, unmodified, on for local checking.

### Requirement 8: Confirm each candidate locally

**User Story:** As a family member relying on the answer, I want a record accepted only when the Geocoder gives the identical address for it, so that a neighbour's record is never shown as mine.

#### Acceptance Criteria

1. WHEN the Feed returns fewer than the Candidate_Limit rows, THE Lookup_Function SHALL send each Candidate's address, formatted as `<its address>, <locality city>, <locality state> <zip>`, to the Geocoder with the same parameters as lookup step a.
2. WHILE candidate Geocoder calls are in progress, THE Lookup_Function SHALL have at most 5 candidate Geocoder calls in flight at the same time.
3. WHEN the Geocoder responds to a candidate call, THE Lookup_Function SHALL keep the Candidate only if the Geocoder returned exactly one match for it and that match's Matched_Address equals the visitor's Matched_Address by exact, case-sensitive string equality, with no trimming or normalization of either value.
4. THE Lookup_Function SHALL make its final decision from this local comparison and not from the Feed's own filter result (C9).
5. IF every Candidate has been checked and no Candidate is kept, THEN THE Lookup_Function SHALL return `no-exact-match`.
6. IF a candidate Geocoder call fails for any reason (including a network error, a timeout of more than 10 seconds, or a non-success response), THEN THE Lookup_Function SHALL stop issuing further candidate Geocoder calls and return `source-unavailable` without returning any kept Candidate.
7. IF a Candidate's address value is null or empty, THEN THE Lookup_Function SHALL treat that Candidate as not kept, SHALL NOT send it to the Geocoder, and SHALL count it as an Unconfirmed_Candidate for criterion 9.
8. IF the Geocoder returns zero matches or more than one match for a Candidate, THEN THE Lookup_Function SHALL treat that Candidate as not kept, SHALL count it as an Unconfirmed_Candidate for criterion 9, and SHALL continue checking the remaining Candidates.
9. IF at least one Candidate is kept and the Class of at least one Unconfirmed_Candidate, computed by passing its `wholeLineField` value to the Classifier, ranks more severe in the Severity_Order than the overall class of the kept Candidates, THEN THE Lookup_Function SHALL return `could-not-confirm-unique-match` and SHALL NOT return an Answer.
10. IF at least one Candidate is kept and no Unconfirmed_Candidate has a Class that ranks more severe than the overall class of the kept Candidates, THEN THE Lookup_Function SHALL return the Answer built from the kept Candidates only, with `recordCount` and the raw values taken only from kept Candidates, and with no data about any Unconfirmed_Candidate in the Answer (C27).

### Requirement 9: Shape of the Answer

**User Story:** As a family member, I want an answer that says which address it is about, where it came from and how many records back it, so that I can judge it.

#### Acceptance Criteria

1. WHEN one or more Candidates are kept, THE Lookup_Function SHALL return an Answer containing exactly the fields `state`, `matchedAddress`, `class`, `wholeLineRaw`, `utilitySideRaw`, `homeSideRaw`, `recordCount`, `sourceName`, `sourceUrl` and `asOf`.
2. WHEN the Lookup_Function returns an Answer, THE Lookup_Function SHALL set `matchedAddress` to the Matched_Address returned by the Geocoder, character for character, and SHALL NOT set it to the Typed_Address, even when the two differ (C5).
3. WHEN the Lookup_Function returns an Answer, THE Lookup_Function SHALL set `recordCount` to the number of kept Candidates, as an integer of 1 or greater.
4. WHEN the Lookup_Function returns an Answer, THE Lookup_Function SHALL set `sourceName` to the `name` of the Source_Spec and `sourceUrl` to the `publisherPage` of the Source_Spec, each unchanged from the Source_Spec value.
5. WHEN the Lookup_Function returns an Answer, THE Lookup_Function SHALL set `asOf` to the exact text `date not published` and SHALL NOT derive `asOf` from the time of the fetch or from any other clock value (C5).
6. WHEN the Lookup_Function returns an Answer, THE Lookup_Function SHALL set `wholeLineRaw`, `utilitySideRaw` and `homeSideRaw` to the values the Feed gave, without trimming, case change, type conversion or substitution, and SHALL keep a null value as null rather than an empty string, zero or placeholder text.
7. WHEN the Lookup_Function returns an Answer, THE Lookup_Function SHALL include in the Answer no field other than those listed in criterion 1, and no data from any Candidate that was not kept, including its identifiers, raw values and count (C27).
8. IF kept Candidates exist and a value for `state`, `matchedAddress`, `class`, `sourceName` or `sourceUrl` cannot be determined, THEN THE Lookup_Function SHALL return `source-unavailable` and SHALL NOT return a partial Answer.

### Requirement 10: Shape of every Non-Answer

**User Story:** As a family member relying on the answer, I want every failure to be a named state with no class, so that a failure is never mistaken for a result.

#### Acceptance Criteria

1. WHEN the Lookup_Function is called with any input, THE Lookup_Function SHALL return exactly one of six shapes: an Answer, or a Non_Answer whose `state` is exactly one of `address-not-found`, `more-than-one-address`, `no-exact-match`, `could-not-confirm-unique-match` or `source-unavailable`.
2. WHEN the Lookup_Function returns a Non_Answer, THE Lookup_Function SHALL return it as an object whose only own enumerable property is `state`, with no `class` field present (including a `class` field set to null, undefined or an empty string).
3. IF any error, timeout, size-cap hit, malformed JSON, empty body or thrown exception occurs in lookup steps a to f, THEN THE Lookup_Function SHALL return a Non_Answer with `state` equal to `source-unavailable`, except where another requirement names a different state for that condition.
4. WHEN the Lookup_Function is called with any input, including null, undefined, a non-string value, an empty string or a string longer than 100 characters, THE Lookup_Function SHALL resolve its promise with an Answer or a Non_Answer, and SHALL NOT reject its promise or throw synchronously.
5. THE Package SHALL contain no code path that supplies a default, fallback or placeholder Class value when any lookup step a to f fails (C3).
6. IF a lookup step fails after a previous step has produced a partial result, THEN THE Lookup_Function SHALL discard the partial result and return only the Non_Answer, with no data from the earlier step in the returned object.
7. FOR ALL injected failures at each of lookup steps a to f (error, timeout, size-cap hit, malformed JSON, empty body and thrown exception, at minimum 100 generated cases per step), where the injected failures include a thrown exception inside each step that makes no Network_Call (b, c, d, e and f) as well as a failure at each Network_Call, THE Lookup_Function SHALL return a Non_Answer whose `state` is one of the five named states and which has no `class` field (property test).

### Requirement 11: Transport limits on every Network_Call

**User Story:** As a maintainer, I want every outbound call bounded and encrypted, so that a slow, huge or redirected response can never produce a partial or wrong answer.

#### Acceptance Criteria

1. WHEN the Package issues a Network_Call, THE Network_Guard SHALL send it over `https` only.
2. IF a Network_Call URL does not use the `https` scheme, THEN THE Network_Guard SHALL refuse the call, send zero bytes over the network, and report a failed call to the caller.
3. IF a Network_Call has not completed within 10 seconds, measured from the start of the request to the end of the response body, THEN THE Network_Guard SHALL abort the call, discard any partial response data, and report a failed call to the caller.
4. IF a response body exceeds 1,048,576 bytes (1 MB), THEN THE Network_Guard SHALL stop reading the body, discard the data already read, and report a failed call to the caller. A body of exactly 1,048,576 bytes SHALL be accepted.
5. THE Network_Guard SHALL keep TLS certificate verification enabled for every Network_Call, and THE Package SHALL contain no setting, option or parameter that disables it (C23).
6. IF a Network_Call fails TLS certificate verification, THEN THE Network_Guard SHALL abort the call, discard any response data, and report a failed call to the caller.
7. IF a response redirects to a host different from the host of the requested URL, THEN THE Network_Guard SHALL refuse to follow the redirect, send no request to the new host, and report a failed call to the caller.
8. WHEN a response redirects to the same host, THE Network_Guard SHALL follow the redirect, up to a maximum of 3 redirects per Network_Call.
9. IF a Network_Call receives a 4th redirect, THEN THE Network_Guard SHALL not follow it and SHALL report a failed call to the caller.
10. THE Package SHALL take the base URL of every Network_Call from the Geocoder constant or from a Source_Spec `endpoint`, and from no request value or upstream response value (C22).
11. WHEN a Network_Call fails under criteria 2 to 4 or 6 to 9, THE Network_Guard SHALL report the failure to the caller as a failed call, and THE caller SHALL map it to `source-unavailable` or to the state its own requirement names.

### Requirement 12: Census of the Feed

**User Story:** As a maintainer, I want a count of the Feed grouped by its raw whole-line values, so that I can see which values exist and how they classify.

#### Acceptance Criteria

1. WHEN the Census_Function is invoked, THE Census_Function SHALL query the Feed with `outStatistics` for a count and `groupByFieldsForStatistics` set to the `wholeLineField` of the Source_Spec.
2. WHEN the Feed query succeeds, THE Census_Function SHALL return an object with exactly the fields `source`, `takenAt`, `version`, `total`, `counts` and `rawCounts`.
3. WHEN the Feed query succeeds, THE Census_Function SHALL set `source` to the `key` of the Source_Spec, `takenAt` to the time the census was taken as an ISO 8601 timestamp in UTC, and `version` to the Package version.
4. WHEN the Feed query succeeds, THE Census_Function SHALL set `rawCounts` to one entry per distinct raw group value exactly as the Feed gave it, with no trimming, case change or other alteration, and with a null raw value stored under the key `""`. WHEN the Feed returns both a null group and an empty-text group, THE Census_Function SHALL add their counts together under the single key `""`.
5. WHEN the Feed query succeeds, THE Census_Function SHALL set `total` to the sum of the values in `rawCounts`, which is 0 when `rawCounts` has no entries.
6. WHEN the Feed query succeeds, THE Census_Function SHALL set `counts` to an object with exactly the four keys `lead`, `galvanized-requiring-replacement`, `unknown` and `non-lead`, each holding a whole number of 0 or more equal to the sum of the `rawCounts` entries that the Classifier maps to that Class.
7. WHEN a raw group value is not a key in `classMap`, THE Census_Function SHALL add its count to `counts.unknown`.
8. IF two raw group values from the Feed differ only in a way that the Classifier trims, THEN THE Census_Function SHALL keep them as separate entries in `rawCounts` and SHALL classify each through the Classifier.
9. IF the Feed response is an error, is not valid JSON, exceeds a transport limit, or holds a group count that is not a whole number of zero or more, THEN THE Census_Function SHALL reject with an error identifying which of these conditions occurred and SHALL return no partial census.
10. FOR ALL Feed group lists, THE sum of the values in `counts` SHALL equal `total`, and `total` SHALL equal the sum of the values in `rawCounts` (property test, minimum 100 generated cases).

### Requirement 13: Command line scripts

**User Story:** As a maintainer, I want three commands that exercise the Package against the live Feed, so that I can prove the slice works.

#### Acceptance Criteria

1. WHEN the Census_Script runs, THE Census_Script SHALL print one census result as JSON, then query the Feed with `returnCountOnly` set to true and print a line stating whether the `returnCountOnly` total equals the census `total`, and exit with code 0.
2. WHEN the Lookup_Script receives exactly one non-empty address argument, THE Lookup_Script SHALL print one Lookup_Function result as JSON and exit with code 0.
3. IF the Lookup_Script receives no address argument or an empty address argument, THEN THE Lookup_Script SHALL print a usage message and exit with a non-zero code without calling the Feed.
4. WHEN the Sample_Script receives a valid count, THE Sample_Script SHALL select exactly that many distinct random rows from the Feed, excluding rows where `excludeField` equals `excludeValue`.
5. IF the Feed contains fewer eligible rows than the requested count, THEN THE Sample_Script SHALL select all eligible rows, include the number actually selected in its summary output, and exit with code 0.
6. WHEN the Sample_Script has selected the rows, THE Sample_Script SHALL run the Lookup_Function once, sequentially, for `<the row's address>, Detroit, MI` for each row.
7. WHEN the Sample_Script finishes all lookups, THE Sample_Script SHALL print only a table with a count of lookups for each of the six states (including states with a count of 0) and the median time per lookup in milliseconds, rounded to the nearest whole millisecond, and exit with code 0.
8. THE Sample_Script SHALL NOT print, log, write to a file or place in a URL path any address taken from the Feed, including in error messages (C40).
9. IF the Sample_Script receives a count that is missing, not a whole number, less than 1 or greater than 100, THEN THE Sample_Script SHALL print a usage message that contains no address and exit with a non-zero code without calling the Feed.
10. IF a script fails, THEN THE script SHALL print an error message that identifies the failure type and contains no address, and exit with a non-zero code.
11. THE Package SHALL define the scripts `census`, `lookup` and `sample` in its `package.json`.
12. THE Package SHALL contain no file-writing call (`writeFile`, `appendFile`, `createWriteStream` or `writeSync`) in the sample code, `src/sample.ts` and `scripts/sample.ts`, which a static scan of those two files SHALL show with zero matches.

### Requirement 14: Test fixtures and address privacy

**User Story:** As a maintainer, I want test fixtures recorded from live services for public buildings only, so that no family's address is ever written to a file.

#### Acceptance Criteria

1. THE Package SHALL store each Fixture in the test folder and SHALL record each Fixture from a live service response, with zero Fixtures written by hand.
2. THE Package SHALL record Fixtures only for the two Fixture_Addresses (`260 Broadway, New York, NY 10007` and `2 Woodward Ave, Detroit, MI 48226`) and for Feed count queries.
3. THE Package SHALL contain no street address other than the two Fixture_Addresses and the Geocoder's own matched forms of them that appear inside recorded Fixture responses, in any file, including source, tests, Fixtures and documentation. Inside recorded Fixtures only, THE Package SHALL also allow every matchedAddress the Geocoder returned for a Fixture_Address query, including the extra matches in the `260 Broadway` reply, and Feed rows recorded in a Fixture for the Woodward query.
4. THE Package SHALL build failure cases for timeout, server error, malformed JSON, empty body and oversized body in test code, and SHALL NOT record them as Fixtures.
5. THE Package SHALL include a Fixture for `260 Broadway, New York, NY 10007` that the tests use for the `more-than-one-address` state.
6. THE Package SHALL include Fixtures for `2 Woodward Ave, Detroit, MI 48226` that cover three calls: the Geocoder match, the Feed candidate query, and one Geocoder call for each Feed candidate returned by that query.
7. THE Package SHALL begin each test file with a comment of 1 to 3 lines that states at least one behavior the file does not cover.
8. IF a Fixture contains a street address other than the two Fixture_Addresses, the Geocoder's own matched forms of them, every matchedAddress the Geocoder returned for a Fixture_Address query (including the extra matches in the `260 Broadway` reply) and Feed rows recorded for the Woodward query, THEN THE Package SHALL fail a privacy test that names the offending Fixture file in its failure output.

### Requirement 15: Required property tests

**User Story:** As a maintainer, I want the safety rules checked by generated inputs, so that edge cases I did not think of are tried.

#### Acceptance Criteria

1. WHEN the test suite runs, THE Package SHALL execute a fast-check property test asserting that the Classifier returns `unknown` for any string not in `classMap`, with a minimum of 100 generated runs and with the generated inputs including null, `""`, `Err:508`, `#REF!`, `un?known`, `COPPER/LEAD`, and every `classMap` key with ` LEAD` appended.
2. WHEN the test suite runs, THE Package SHALL execute a fast-check property test asserting that the overall class of any list of 1 to 100 candidate Classes is the most severe member under the Severity_Order, with a minimum of 100 generated runs.
3. WHEN the test suite runs, THE Package SHALL execute a fast-check property test asserting that an injected failure at each lookup step, one step per run and covering every lookup step, produces a Non_Answer with no `class` field, with a minimum of 100 generated runs. The injected failures SHALL include a thrown exception inside each step that makes no Network_Call (b: reading the Geocoder reply and splitting the match, c: building the Where_Clause, d: reading the Feed reply, e: comparing Candidates, f: building the Answer) as well as a failure at each Network_Call.
4. WHEN the test suite runs, THE Package SHALL execute a fast-check property test asserting that for any text passed to the Quoting_Function, the returned Where_Clause has balanced quotes and contains no `%` or `_` originating from that text, with a minimum of 1,000 generated runs.
5. WHEN the test suite runs, THE Package SHALL execute example-based unit tests for the Quoting_Function covering each of these inputs: an apostrophe and `--`, each in street text with no house number, and each asserting the exact expected Where_Clause, which the test computes from a house number generated at run time so that no house number plus street is written to a file; and `%`, `_`, `[`, `]`, `^`, `\`, a control character, `' OR 1=1` and Unicode quotes (U+2018, U+2019, U+201C, U+201D), each asserting that the Quoting_Function refuses the value and that no Where_Clause is built.
6. IF a fast-check property test fails, THEN THE Package SHALL fail the test run and report the failing input (the shrunk counterexample) and the seed needed to reproduce it.
7. THE property tests listed in criteria 1 to 4, 8, 9, 10 and 11 (every property test in this requirement) SHALL be marked as required tasks, not optional tasks, in the implementation plan.
8. WHEN the test suite runs, THE Package SHALL execute a fast-check property test asserting that every `classMap` key wrapped in random leading and trailing spaces, tabs, carriage returns and line feeds is classified by the Classifier as the Class that key maps to, with a minimum of 100 generated runs.
9. WHEN the test suite runs, THE Package SHALL execute a fast-check property test asserting that the Quoting_Function refuses any text holding at least one character outside the allowed set (ASCII letters, digits, space, apostrophe, hyphen, period and slash), with a minimum of 1,000 generated runs.
10. WHEN the test suite runs, THE Package SHALL execute a fast-check property test asserting that for generated `addressComponents` values, the street part equals the non-empty values of `preQualifier`, `preDirection`, `preType` and `streetName`, in that order, joined by single spaces, with no leading space, no trailing space and no doubled space, with a minimum of 100 generated runs.
11. WHEN the test suite runs, THE Package SHALL execute a fast-check property test over generated kept Candidates and generated Unconfirmed_Candidates with any Classes, asserting that the Lookup_Function returns `could-not-confirm-unique-match` when the most severe Class among the Unconfirmed_Candidates ranks more severe than the most severe Class among the kept Candidates, and otherwise returns the same Answer as when the Unconfirmed_Candidates are absent, with a minimum of 100 generated runs.

### Requirement 16: Definition of done against the live Feed

**User Story:** As the project owner, I want proof from the live services that the slice works, so that I trust the lookup path before building on it.

#### Acceptance Criteria

1. WHEN `npm test` runs, THE test suite SHALL complete with exit code 0, report 0 failed tests, and issue 0 Network_Calls to any live service.
2. WHEN the Census_Script runs against the live Feed, THE Census_Script SHALL print a line stating that the census `total` equals the `returnCountOnly` total, and SHALL exit with code 0.
3. IF the census `total` differs from the `returnCountOnly` total, THEN THE Census_Script SHALL print both values, print a message indicating a mismatch, and exit with a non-zero code.
4. WHEN the Lookup_Script runs for `2 Woodward Ave, Detroit, MI 48226` against the live services, THE Lookup_Script SHALL print a result with `state` equal to `answer` and SHALL exit with code 0.
5. WHEN the Lookup_Script runs for `2 Woodward Ave, Detroit, MI 48226` and the Detroit records for `2 Woodward Ave` are unchanged since 12 November 2026, THE Lookup_Script SHALL print `class` equal to `unknown` and `recordCount` equal to 3. Three Detroit rows geocode to the same Matched_Address. A fourth row under the same prefix is a fire line and is excluded.
6. WHEN the Sample_Script runs with the count 30 against the live services, THE Sample_Script SHALL print a table of state counts that sum to the number of rows selected, and SHALL print the median time per lookup in milliseconds.
7. WHEN `npm pack -w @aavi/sources` runs, THE Package SHALL produce a tarball with exit code 0 whose contents match the tarball described in Requirement 1.

### Requirement 17: Version recorded and shared

**User Story:** As a maintainer, I want every census stamped with the package version, so that later apps can tell which classifier produced a stored row.

#### Acceptance Criteria

1. THE Package SHALL export the Classifier, the Census_Function, the Lookup_Function, the Quoting_Function and the Detroit_Spec from a single entry point (C8), such that importing each of the five names from that entry point yields a defined value of the expected kind (function or object) and no named export is undefined.
2. THE Package SHALL take the `version` value for the Census_Function from the Package's own `package.json` by a JSON import, so that no second copy of the version exists, and the version string in the Census_Function result SHALL be identical to the `version` value in `package.json`.
3. WHEN the Census_Function produces a census, THE Census_Function SHALL include the package version string in the census result, so that a stored row can be traced to the Classifier that produced it.
4. IF the `version` value in the Package's own `package.json` is missing, empty, or not a string, THEN THE Package SHALL fail with an error indicating that the package version could not be read, and THE Census_Function SHALL return no census, so that no row is stamped with an absent or placeholder version.
5. THE Package SHALL contain no second implementation of the Classifier or of address normalization, such that exactly one definition of each exists in the Package's source, and the scripts SHALL call the same exported functions as the tests.
6. THE Package SHALL read none of its Own_Files from disk at run time, so that the Package works when a consumer bundles it into a single file.
7. THE Package SHALL take the Detroit_Spec from a JSON import of `sources/detroit.json`, and SHALL validate it with the same checks as `parseSpec` when the module loads, so that a Detroit_Spec that fails a check stops the import with an error that names the failing field or condition.
8. WHEN esbuild bundles `src/index.ts` into a Bundled_File and that file is imported, THE Bundled_File SHALL export a `detroitSpec` whose `key` is `detroit`, and THE Census_Function in the Bundled_File, given a fake transport, SHALL return a `version` identical to the `version` in `package.json`.
9. WHEN a static scan reads every file in `src/`, THE Package SHALL show zero imports of `node:fs` and zero imports of `node:path`.

### Requirement 18: Out of scope

**User Story:** As the project owner, I want the slice kept narrow, so that the lookup path is proven before anything is built on it.

#### Acceptance Criteria

1. THE Package SHALL contain no website code, no database client code, no code that handles a city other than Detroit, no EPA boundary logic, no Crew App code and no agent code.
2. THE Package SHALL contain no user-facing text that uses the word "safe" or its inflections ("safer", "safest", "safely", "safety", "unsafe") to describe a lookup result (C4).
3. WHEN the Package source tree is scanned for the prohibited terms listed in criterion 2 in user-facing text, THE Package SHALL produce zero matches.