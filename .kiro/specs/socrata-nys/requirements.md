# Requirements Document

## Introduction

This feature adds a second dialect, Socrata, to `@aavi/sources` in `packages/sources`, and adds New York State's lead service line inventory as its first Socrata source. The package version becomes 0.5.0. It builds on the 0.4.0 engine from the `arcgis-cities` spec. Detroit and the six ArcGIS cities keep their specs, fixtures and commands.

The source is the New York State Department of Health, Lead Service Line Inventory, dataset `j63k-4n92` on `health.data.ny.gov`. It holds 5,863,097 rows statewide, New York City included. It uses the SODA 2.1 `/resource/` endpoint and needs no key today. Every fact below was measured live on 18 and 22 November 2026, counts and aggregates only:

- All columns are text. A blank value is a key missing from the row object. Counts arrive as text, for example `{"n":"5863097"}`. Errors come back as HTTP 400.
- The dataset was last updated 2026-10-06 (view metadata `rowsUpdatedAt`, epoch seconds).
- The ZIP column holds exactly five characters on every row. Town names are inconsistent ("Albany" and "ALBANY", and New York City rows use borough codes such as "QN"), so the locality key is the ZIP.
- The three-field group-by took 18.1 s and 34.2 s.
- Socrata returns 1,000 rows when `$limit` is absent and sends no `exceededTransferLimit`.
- SoQL accepts the engine's where text unchanged (22 November 2026). `UPPER(street_address) LIKE '65 NIAGARA%' AND zip_code = '14202'` returned 200 with count 1. Adding `AND (sl_category IS NULL OR sl_category <> 'no service')` also returned 200 with count 1. `$select=street_address,zip_code` with `$limit=6` returned the one row.

Five engine changes are needed:

1. A `socrata` dialect, with its own request shapes, its own text counts and its own record date read.
2. An optional `zipField`, so the ZIP can stand in for the town when a source has no usable town column.
3. An optional `groupTimeoutMs`, because grouped queries on this source take far longer than lookups.
4. An optional app token, sent only to a Socrata spec's own host.
5. A per-dialect cap on grouped queries: 1,000 for ArcGIS and 5,000 for Socrata.

Out of scope: Pittsburgh (CKAN), the city gate and routing between sources (including which source answers for New York City), the website, the Crew App, the other seven specs and the threat model. No git command is run.

Safety invariants that every requirement below must keep: C1 (non-lead only from a listed whole value), C2 (never milder than the source's class), C3 (every failure is a non-answer with no class), C4 (the word "safe" is never used), C5 (the record's own date, never our fetch time), C7 (one home or no answer), C8 (one classifier and one normalizer), C9 (the source's filter only narrows), C20 (visitor text reaches a query only as a quoted value), C21 (every query and response is bounded), C27 (only declared columns are requested), C40 (no address in a log, a file or a URL). Test fixtures hold public buildings and counts only.

## Glossary

- **Sources_Package**: The `@aavi/sources` package in `packages/sources`.
- **Spec**: A source data file in `packages/sources/sources/<key>.json`, read as data by the Sources_Package.
- **Validator**: The function `assertValidSpec` in `src/spec.ts` that checks a Spec.
- **Registry**: `src/specs.ts`, which holds every Spec by key and offers `specFor`.
- **Dialect**: The Spec field `dialect`. It is `arcgis` or `socrata`.
- **Socrata_Endpoint**: A Spec `endpoint` of the exact form `https://<host>/resource/<id>.json`, where `<id>` is four lower-case letters or digits, a hyphen, and four more.
- **Socrata_Host**: The `<host>` part of a Socrata Spec's endpoint.
- **Feed**: `src/feed.ts`, which builds and reads every request to a source.
- **Transport**: The guarded fetch in `src/net.ts` that applies a timeout, a size cap and the same-host redirect rule. It is the only code that calls `fetch`.
- **Geocoder**: The Census geocoder call in `src/geocode.ts`.
- **Lookup**: The function `lookup` in `src/lookup.ts` that turns one typed address into an Answer or a Non_Answer.
- **Candidate_Filter**: The where text built by `src/where.ts` for the candidate query.
- **Candidate_Limit**: The constant `CANDIDATE_LIMIT`, the row limit of the candidate query.
- **Field_List**: The comma-separated list of declared fields that the Feed requests for a candidate row (`outFields` for ArcGIS).
- **Grouped_Query**: A query that groups rows by the declared class fields and counts each group. The census, the side-only census and the Crosscheck use it.
- **Group_Cap**: The largest number of groups a Grouped_Query may return. It is 1,000 for the `arcgis` Dialect and 5,000 for the `socrata` Dialect.
- **Text_Count**: A count that a Socrata source returns as text, for example `"5863097"`.
- **Zip_Field**: The optional Spec field `zipField`, a plain identifier naming the row's ZIP column.
- **Visitor_Zip**: The ZIP in the Home_Key, which the Geocoder gives for the matched address.
- **Home_Key**: The normalized parts that identify one home, used for the local match under C7.
- **Group_Timeout_Field**: The optional Spec field `groupTimeoutMs`.
- **Default_Timeout**: 10,000 milliseconds.
- **Deps**: The injected dependencies object (`fetch`, `now`, `randomInt`), which gains `appToken`.
- **App_Token**: The optional Socrata application token held in `Deps.appToken`.
- **Token_Header**: The `X-App-Token` request header.
- **Record_Date_Read**: The read of a Spec's `asOf` of kind `layer-edit`. For `socrata` it fetches `https://<Socrata_Host>/api/views/<id>.json` and reads `rowsUpdatedAt`.
- **As_Of_Module**: `src/asof.ts`, the only file that makes a `Date`.
- **Script**: One of the commands in `packages/sources/scripts`: `lookup`, `census`, `sample`, `crosscheck` and `record-fixtures`.
- **Crosscheck**: The `crosscheck` Script, which reports rows more severe and less severe than the source's own class.
- **Census_Basis**: The `basis` field of a census, `city class` or `combined sides`.
- **NYS_Spec**: `packages/sources/sources/nys.json`, the Spec with key `nys`.
- **NYS_Brief_File**: the reviewed NYS spec file supplied with the feature request, outside this repository, identified by the NYS_Hash.
- **NYS_Hash**: The SHA-256 `735220aa949dbc6137f3eec84e20de9e54d2465a2eadb28553ea033c91496fe4`.
- **Public_Building**: Buffalo City Hall, typed as "65 Niagara Sq, Buffalo, NY 14202" (the Public_Test_Address).
- **NYS_Fixture_Folder**: `packages/sources/test/fixtures/nys/`.
- **Recorder**: The `record-fixtures` Script.
- **Privacy_Scan**: The test that scans repo files for the words of a family home's address, with a fixed list per fixture folder.
- **RUNS_HEAVY**: The property test run count of 1000 from `test/helpers/propertyConfig.ts`.

## Requirements

### Requirement 1: The socrata dialect in the validator

**User Story:** As a maintainer, I want the validator to accept a Socrata source in a strict form, so that a Spec can only point at a reviewed dataset address.

#### Acceptance Criteria

1. THE Validator SHALL accept the Dialect `arcgis` and the Dialect `socrata`.
2. IF the Dialect is any other value, THEN THE Validator SHALL throw a `SpecError` naming the path `dialect`.
3. WHERE the Dialect is `socrata`, THE Validator SHALL accept `endpoint` only when it is a Socrata_Endpoint.
4. IF a Socrata Spec's `endpoint` is not a Socrata_Endpoint, THEN THE Validator SHALL throw a `SpecError` naming the path `endpoint`.
5. IF a Socrata_Endpoint has a dataset id with an upper-case letter, a wrong length, a missing hyphen, a query string, a fragment, a port, a user name, a path segment beyond `/resource/<id>.json` or a scheme other than `https`, THEN THE Validator SHALL throw a `SpecError` naming the path `endpoint`.
6. WHERE the Dialect is `arcgis`, THE Validator SHALL apply the 0.4.0 endpoint rules unchanged.
7. FOR ALL valid Specs of either Dialect, parsing the Spec from JSON text, serializing it and parsing it again SHALL produce a Spec deeply equal to the first parse.

### Requirement 2: Socrata candidate request

**User Story:** As a family, I want the lookup to ask a Socrata source for my home's rows with a bounded query, so that I get the source's record or a named non-answer.

#### Acceptance Criteria

1. WHEN THE Lookup queries candidates for a Socrata Spec, THE Feed SHALL send a GET request to the Spec's endpoint with the query parameters `$select`, `$where` and `$limit`.
2. THE Feed SHALL set `$select` to the same Field_List that it sends as `outFields` for an ArcGIS Spec.
3. THE Feed SHALL set `$where` to the same Candidate_Filter text that the Lookup builds for an ArcGIS Spec.
4. THE Feed SHALL set `$limit` to the Candidate_Limit.
5. WHEN the reply is a JSON array of row objects with fewer rows than the Candidate_Limit, THE Feed SHALL return those rows as a complete list.
6. IF the reply holds a number of rows equal to or above the Candidate_Limit, THEN THE Feed SHALL report the list as incomplete and THE Lookup SHALL return `could-not-confirm-unique-match` (C7, C21).
7. IF the reply is not a JSON array, or an element of the array is not an object, THEN THE Feed SHALL return a named failure and THE Lookup SHALL return `source-unavailable`.
8. IF the source replies with HTTP 400 or any other failing status, THEN THE Lookup SHALL return `source-unavailable` and SHALL NOT return a class (C3).
9. WHEN a Socrata row omits a declared field, THE Sources_Package SHALL read that field as missing, and THE classifier SHALL read a missing class field as `unknown` (C1).
10. FOR ALL Candidate_Filter texts built for a Socrata Spec, THE Feed SHALL carry visitor-influenced text only inside values quoted by `quoteLiteral` (C20).

### Requirement 3: Socrata grouped queries and the group cap

**User Story:** As a maintainer, I want grouped queries on a Socrata source to always carry a limit and to fail closed above the cap, so that the census never undercounts without saying so.

#### Acceptance Criteria

1. WHEN THE Feed runs a Grouped_Query for a Socrata Spec, THE Feed SHALL send `$select=<fields>,count(*) as n`, `$group=<fields>`, `$order=<fields>` and `$limit=<Group_Cap + 1>`, where `<fields>` is the declared class fields in the one fixed declared order.
2. THE Feed SHALL send `$limit` on every Socrata Grouped_Query, because Socrata returns 1,000 rows when `$limit` is absent.
3. THE Sources_Package SHALL use the Group_Cap of the Spec's Dialect everywhere it applied `MAX_GROUPS` in 0.4.0, which is the census, the side-only census and the Crosscheck.
4. IF a Grouped_Query reply holds more groups than the Group_Cap of the Spec's Dialect, THEN THE Sources_Package SHALL report `truncated`, THE census SHALL throw `too-many-groups` and return no counts, and THE Crosscheck SHALL print `error: too-many-groups` and no totals (C21).
5. WHEN a Grouped_Query reply holds exactly the Group_Cap of groups or fewer, THE Sources_Package SHALL accept the list.
6. WHEN the Spec's Dialect is `arcgis`, THE Sources_Package SHALL send the same grouped request as in 0.4.0 and SHALL treat 1,001 groups as `truncated`.
7. WHEN the Spec's Dialect is `socrata`, THE Sources_Package SHALL treat 5,001 groups as `truncated` and 1,150 groups as complete.
8. THE Sources_Package SHALL read each Socrata group count as a Text_Count under Requirement 4.
9. THE Socrata grouped reader SHALL turn every declared group key that a row omits into `null` before the census, the side-only census or the Crosscheck reads the row, because `src/census.ts` accepts a whole-line group value only when it is text or `null` and a Socrata blank arrives as a missing key, and the classifier SHALL read that `null` as `unknown` (C1). The NYS census has a blank group of 889,385 rows (18 November 2026), counted under the `""` key as for every source.

### Requirement 4: Counts as text

**User Story:** As a maintainer, I want a Socrata count accepted only when it is plain digits, so that a malformed count can never become a total.

#### Acceptance Criteria

1. WHEN THE Feed runs a count for a Socrata Spec, THE Feed SHALL send `$select=count(*) as n` and `$where=<filter>`, and no other query parameter.
2. WHEN a Socrata count is text of digits only, with no sign, no leading zero except the text "0" itself, and a value that is a safe integer, THE Feed SHALL accept it as that number.
3. IF a Socrata count is the empty text, "-1", "01", "1.0", "1e3", " 5", "9007199254740993", a JSON number, `null`, a boolean, an object or an array, THEN THE Feed SHALL report `bad-count`.
4. IF a count reply has no `n` key, more than one row, or is not a JSON array, THEN THE Feed SHALL report a named failure and THE Sources_Package SHALL return no count.
5. WHEN the Spec's Dialect is `arcgis`, THE Sources_Package SHALL keep counts as JSON numbers and SHALL read them as in 0.4.0.
6. FOR ALL texts, THE Text_Count reader SHALL accept the text only when it is the decimal form of a non-negative safe integer, and SHALL accept every such decimal form (round trip: `String(n)` reads back as `n`).

### Requirement 5: Sample read by position

**User Story:** As a maintainer, I want the sample to read one row at a chosen position on a Socrata source, so that sampled homes are spread across the dataset without a stored list.

#### Acceptance Criteria

1. WHEN THE sample reads the row at position `<index>` for a Socrata Spec, THE Feed SHALL send `$select=<address field>[,<zip field>]`, `$where=<filter>`, `$order=:id`, `$offset=<index>` and `$limit=1`.
2. WHERE the Spec declares Zip_Field, THE Feed SHALL include Zip_Field in `$select` after the address field.
3. WHERE the Spec does not declare Zip_Field, THE Feed SHALL request the address field only.
4. WHERE the Spec declares Zip_Field, THE sample SHALL type `<address>, <locality.state> <row ZIP>` into the Lookup, using the row's own ZIP text.
5. WHERE the Spec declares no Zip_Field, THE sample SHALL type `<address>, <locality.city>, <locality.state>` as in 0.4.0.
6. IF the row's ZIP is not text or is empty, THEN THE sample SHALL count that row as unresolved and SHALL NOT call the Lookup for it.
7. WHEN the Spec's Dialect is `arcgis`, THE sample SHALL send the same request as in 0.4.0.

### Requirement 6: Record date for a Socrata source

**User Story:** As a family, I want the date shown with my answer to be the dataset's own last update, so that I can tell how old the record is.

#### Acceptance Criteria

1. WHEN a Socrata Spec's `asOf` is of kind `layer-edit` and the Lookup has an answer, THE Record_Date_Read SHALL send a GET request to `https://<Socrata_Host>/api/views/<id>.json`, where `<id>` is the dataset id of the Spec's endpoint.
2. WHEN `rowsUpdatedAt` is a whole number of epoch seconds inside the range from 2000-01-01 to 2100-01-01 UTC, both ends included, THE Record_Date_Read SHALL return `{ date: <that UTC day as YYYY-MM-DD>, basis: "dataset last updated" }`.
3. IF `rowsUpdatedAt` is epoch milliseconds, text, out of range, a fraction, `NaN`, `null` or missing, THEN THE Record_Date_Read SHALL return `date unavailable`.
4. IF the Record_Date_Read fails or times out, THEN THE Lookup SHALL keep the answer and SHALL set `asOf` to `date unavailable`.
5. THE Record_Date_Read SHALL run only when the Lookup already has an answer, and inside its own `catch`, so that a failed read never changes the class and never reaches the Lookup's outer `catch`.
6. THE Sources_Package SHALL make the `Date` for this read in the As_Of_Module only, and the As_Of_Module SHALL NOT read `deps.now` or the clock (C5).
7. WHEN the Spec's Dialect is `arcgis`, THE Sources_Package SHALL keep the basis `layer last edited` and the 0.4.0 read of `editingInfo.dataLastEditDate`.
8. FOR ALL whole numbers of epoch seconds in range, THE Record_Date_Read SHALL return the UTC day of that instant whatever the local time zone.

### Requirement 7: Only declared columns are requested

**User Story:** As a family, I want the lookup to ask only for the columns the Spec declares, so that no location point, neighbour or extra column ever reaches a response.

#### Acceptance Criteria

1. THE Feed SHALL request only the columns that the Spec declares: the address field, Zip_Field when declared, `cityField` when declared, the class fields, and the `row-field` date field when declared (C27).
2. THE Feed SHALL NOT request a location point or a computed column in any Socrata request, other than the `count(*) as n` of a count and a Grouped_Query.
3. THE Lookup SHALL return the one matched record and no other candidate, neighbour address or unread column (C27).
4. FOR ALL valid Socrata Specs, every column name in a Socrata `$select`, `$group` and `$order` SHALL be a name declared in the Spec.

### Requirement 8: The zipField spec field

**User Story:** As a maintainer, I want a Spec to name the row's ZIP column, so that a source with inconsistent town names can be matched by ZIP.

#### Acceptance Criteria

1. WHERE a Spec declares Zip_Field, THE Validator SHALL accept it only when it is a plain identifier of the same form as `addressField`.
2. IF Zip_Field is present and is not a plain identifier, THEN THE Validator SHALL throw a `SpecError` naming the path `zipField`.
3. THE Validator SHALL include Zip_Field in the duplicate field name check, together with `addressField`, `cityField`, `exclude.field`, `asOf.field` and every declared part field.
4. IF Zip_Field repeats the name of another declared field, THEN THE Validator SHALL throw a `SpecError` that names the field and the paths of its first two uses.
5. WHERE a Spec declares Zip_Field, THE Validator SHALL accept a Spec whose `locality` has no `city`.
6. WHERE a Spec declares no Zip_Field, THE Validator SHALL require `locality.city` as in 0.4.0.
7. IF a Spec declares no Zip_Field and omits `locality.city`, THEN THE Validator SHALL throw a `SpecError` naming the path `locality.city`.
8. FOR ALL valid Specs that declare Zip_Field, parsing the Spec from JSON text, serializing it and parsing it again SHALL produce a Spec deeply equal to the first parse.
9. THE Validator SHALL reject any declared field name equal to "n" or "N", in both dialects, because both dialects name the grouped count n.

### Requirement 9: The ZIP in the candidate request

**User Story:** As a family, I want the lookup to match my ZIP as well as my street, so that I never see the record of the same street address in another ZIP.

#### Acceptance Criteria

1. WHERE a Spec declares Zip_Field, THE Lookup SHALL add `AND <zipField> = <Visitor_Zip quoted by quoteLiteral>` to the Candidate_Filter.
2. THE Candidate_Filter SHALL carry Visitor_Zip only as a value quoted by `quoteLiteral` (C20).
3. WHERE a Spec declares Zip_Field, THE Feed SHALL request Zip_Field in the Field_List after `cityField` when `cityField` is declared, and otherwise after the fields that 0.4.0 requests.
4. IF the Geocoder gives no ZIP for the matched address, THEN `splitMatched` SHALL return `null` and THE Lookup SHALL return `source-unavailable` for every Spec, as in 0.4.0, and SHALL send no candidate request.
5. IF `quoteLiteral` refuses Visitor_Zip, THEN THE Lookup SHALL send no candidate request and return `no-exact-match`.
6. WHERE a Spec declares no Zip_Field, THE Lookup SHALL send the same candidate request, with the same Field_List, as in 0.4.0.
7. FOR ALL Visitor_Zip texts, including texts with apostrophes, `%`, `_`, `--`, `' OR 1=1` and Unicode quotes, THE Candidate_Filter SHALL change its structure in no way, and a refused text SHALL send no request (C20).

### Requirement 10: The ZIP in the local check and in the confirm step

**User Story:** As a family, I want a row from another ZIP to be dropped locally even if the source returns it, so that one home or no answer holds (C7).

#### Acceptance Criteria

1. WHERE a Spec declares Zip_Field, THE Lookup SHALL treat a row's ZIP as matching only when the row's value is text that, trimmed of space, tab, CR and LF, equals Visitor_Zip exactly.
2. IF a candidate row's ZIP is text that differs from Visitor_Zip after that trim, THEN THE Lookup SHALL drop that row before its Geocoder call and SHALL NOT use it for a class or count it in `recordCount`.
3. IF a candidate row's ZIP is not text, or is empty after trimming, THEN THE Lookup SHALL treat that row as not confirmed and SHALL NOT call the Geocoder for it.
4. IF a candidate row cannot be confirmed because its ZIP is not text or is empty, THEN THE Lookup SHALL apply the same unconfirmed-row rule that 0.4.0 applies to an unconfirmed address.
5. WHEN the same street address exists in two ZIPs and the source returns both rows, THE Lookup SHALL answer from the row whose ZIP equals Visitor_Zip only.
6. THE Lookup SHALL decide the match locally on its own normalization and SHALL NOT trust the source's filter alone (C9).
7. WHERE a Spec declares Zip_Field and omits `locality.city`, THE Lookup SHALL send the Geocoder `<row address>, <locality.state> <Visitor_Zip>` for each row it confirms.
8. WHERE a Spec declares both Zip_Field and `locality.city`, THE Lookup SHALL send the Geocoder the same text as in 0.4.0 for each row it confirms.
9. WHERE a Spec declares Zip_Field and also `cityField`, THE Lookup SHALL apply the town check and the ZIP check, and a row SHALL be kept only when both pass.
10. FOR ALL row ZIP values and Visitor_Zip values, THE ZIP check SHALL return a match exactly when the row value is text whose trimmed form equals Visitor_Zip, and padding by space, tab, CR or LF SHALL NOT change the result.

### Requirement 11: The groupTimeoutMs spec field

**User Story:** As a maintainer, I want a longer timeout for grouped queries only, so that a slow statewide group-by finishes while lookups stay fast.

#### Acceptance Criteria

1. WHERE a Spec declares Group_Timeout_Field, THE Validator SHALL accept it only when it is a whole number from 1,000 to 120,000, both ends included.
2. IF Group_Timeout_Field is 999, 120001, 1.5, text, a negative number, `NaN`, `Infinity`, `null` or a boolean, THEN THE Validator SHALL throw a `SpecError` naming the path `groupTimeoutMs`.
3. THE Validator SHALL NOT count Group_Timeout_Field in the duplicate field name check, because it is not a field name.
4. WHERE a Spec declares Group_Timeout_Field, THE Feed SHALL use its value as the timeout of every Grouped_Query for that Spec.
5. WHERE a Spec declares no Group_Timeout_Field, THE Feed SHALL use the Spec's `timeoutMs` for every Grouped_Query, or the Default_Timeout when the Spec declares neither.
6. THE Feed SHALL use the Spec's `timeoutMs`, or the Default_Timeout, for the candidate query, the count, the sample read and the Record_Date_Read, and SHALL NOT use Group_Timeout_Field for them.
7. THE Geocoder SHALL keep the Default_Timeout for every Spec.
8. THE Validator SHALL NOT require `groupTimeoutMs` to be at least `timeoutMs`.
9. IF a Grouped_Query exceeds its timeout, THEN THE census SHALL throw a named error and return no counts, and THE Crosscheck SHALL print a named error and no totals (C3, C21).
10. FOR ALL valid Specs that declare Group_Timeout_Field, parsing the Spec from JSON text, serializing it and parsing it again SHALL produce a Spec deeply equal to the first parse.

### Requirement 12: The app token

**User Story:** As a maintainer, I want an optional Socrata app token that goes only to the Socrata host, so that a higher rate limit never leaks the token.

#### Acceptance Criteria

1. THE Deps SHALL accept an optional `appToken` text.
2. WHERE `Deps.appToken` is set and a request goes to the Socrata_Host of the Spec being queried, THE Transport SHALL send the Token_Header with that value.
3. THE Transport SHALL NOT send the Token_Header on a request to the Geocoder, on a request to an ArcGIS host, or on a request to a host other than the Spec's own Socrata_Host.
4. WHEN a request to a Socrata Spec's host is redirected to a different host, THE Transport SHALL refuse the redirect as it does today, and SHALL NOT send the Token_Header to the other host.
5. THE Sources_Package SHALL NOT put the App_Token in a URL, an error message, a log line, a report line, a file or a Script's output.
6. WHERE the environment variable `SOCRATA_APP_TOKEN` is set to a non-empty value, THE Scripts SHALL pass it to the Sources_Package as `Deps.appToken`, and SHALL NOT print it.
7. WHERE `SOCRATA_APP_TOKEN` is unset or empty, THE Scripts SHALL send no Token_Header.
8. THE repository SHALL contain a root `.env.example` that lists `SOCRATA_APP_TOKEN=` with an empty value and no other value.
9. IF a Transport failure occurs on a request that carried the Token_Header, THEN THE error SHALL name the failure kind and SHALL NOT include the App_Token or the request headers.
10. FOR ALL token values, THE token SHALL appear on no captured request URL, on no Geocoder request, on no ArcGIS request, in no error text and in no Script output.

### Requirement 13: The nys spec and the registry

**User Story:** As a maintainer, I want the New York State file copied exactly and registered, so that its class maps are the reviewed ones and no retyped quote changes a key.

#### Acceptance Criteria

1. THE Sources_Package SHALL contain `sources/nys.json`, created by copying the NYS_Brief_File byte for byte with a command, and not typed by hand.
2. WHEN the copy is done, THE builder SHALL check that the SHA-256 of `sources/nys.json` equals the NYS_Hash, and SHALL report the check.
3. THE Registry SHALL import `sources/nys.json` with one import line and one entry under the key `nys`, only after the Validator accepts `socrata`, Zip_Field and Group_Timeout_Field.
4. THE NYS_Spec SHALL declare: Dialect `socrata`; endpoint `https://health.data.ny.gov/resource/j63k-4n92.json`; `locality` with `state` "NY" and no `city`; `addressField` `street_address`; `addressPattern` `prefix`; Zip_Field `zip_code`; `timeoutMs` 30000; Group_Timeout_Field 120000; `asOf` of kind `layer-edit`; `wholeLine` field `sl_category`; `utilitySide` raise-only field `current_public_side_sl`; and `homeSide` raise-only field `customer_sl_material`.
5. WHEN the Registry loads, THE Validator SHALL accept the NYS_Spec.
6. THE `specs.test.ts` test SHALL pin the SHA-256 of `sources/nys.json` to the NYS_Hash.
7. THE `specs.test.ts` test SHALL check that the NYS_Spec class maps hold 20 keys in `wholeLine`, 160 keys in the `utilitySide` raise-only part and 243 keys in the `homeSide` raise-only part.
8. THE scan test SHALL fail when a file in `sources/` is missing from the Registry.
9. THE Sources_Package SHALL leave every other `sources/*.json` file unchanged.
10. THE Sources_Package SHALL NOT change a class map of the NYS_Spec to match a reference number.
11. FOR ALL registered Specs, `specFor` SHALL return the Spec whose `key` equals the lookup key, and the Registry SHALL hold eight keys.

### Requirement 14: Class meaning for the nys source

**User Story:** As a family, I want the state's own words read the same careful way as every other source, so that nothing reads non-lead unless the record says so.

#### Acceptance Criteria

1. THE classifier SHALL read the NYS_Spec's whole-line class from `sl_category` as the official class (C2).
2. THE classifier SHALL read `current_public_side_sl` and `customer_sl_material` as raise-only fields, so that a value naming lead raises the answer to `lead`, a galvanized value raises an unknown base to `galvanized-requiring-replacement`, and any other value changes nothing (C2).
3. WHEN a NYS row omits a class field, THE classifier SHALL read that field as `unknown` and the side SHALL show the field as blank (C1).
4. THE classifier SHALL read a NYS value as non-lead only when its whole trimmed value is a listed non-lead key of that field's class map (C1).
5. THE Sources_Package SHALL read the NYS class map keys exactly as they stand in the copied file, including curly quotes and the circled i, and SHALL NOT normalize them.
6. THE NYS_Spec's class maps SHALL stay as copied, whatever a live run measures.

### Requirement 15: Public test building and recorder

**User Story:** As a maintainer, I want the nys fixtures recorded from live responses for a public building, so that offline tests replay real data and no family home reaches a file.

#### Acceptance Criteria

1. WHEN THE Lookup runs for `nys` with the Public_Test_Address, THE Lookup SHALL return `unknown` with `utilitySide` and `homeSide` both reading `Unknown` as the source wrote them, and `asOf` of `{ date: "2026-10-06", basis: "dataset last updated" }`.
2. WHEN the filter with Visitor_Zip "14202" runs for the Public_Building, THE source SHALL return 1 row, with `sl_category` "Unknown" and both sides "Unknown".
3. THE Lookup SHALL NOT fetch the Niagara Falls Blvd row, which the filter finds when the ZIP is left out.
4. THE Recorder SHALL gain the Public_Building under the key `nys`, and SHALL write `test/fixtures/nys/` in the same way as for the six ArcGIS cities: the Geocoder reply, the candidate reply, the Geocoder reply for each kept candidate row, the census reply, the count reply, and a `manifest.json`.
5. THE Recorder SHALL write the layer file for `nys` from the dataset's view metadata, and the file SHALL hold only `id`, `name` and `rowsUpdatedAt`, never the view's columns or column samples.
6. IF any candidate row's address does not start with the Public_Building's house number and street, THEN THE Recorder SHALL abort and write nothing.
7. THE Recorder SHALL NOT write the top-level `test/fixtures/manifest.json` or any fixture file of another key.
8. THE Privacy_Scan fixed list SHALL gain the words "65" and "niagara" for the `nys` folder.
9. THE Sources_Package SHALL write no address of a family home to any file in the repository, and the NYS_Fixture_Folder SHALL hold public buildings and counts only (C40).
10. IF a fixture file for `nys` is missing, THEN THE test for that key SHALL fail with the key and the file kind.

### Requirement 16: Offline replay of nys

**User Story:** As a maintainer, I want the recorded nys lookup and census to replay offline, so that the suite proves the source without a live call.

#### Acceptance Criteria

1. THE test suite SHALL replay the recorded `nys` lookup from the NYS_Fixture_Folder through the scripted fake `fetch`, and the replay SHALL give the answer in Requirement 15.1.
2. THE test suite SHALL replay the recorded `nys` census and SHALL check that its Census_Basis is `city class` and its total is 5,863,097.
3. THE test suite SHALL NOT change any file in the fixture folder of Detroit or of another key.
4. THE replay SHALL make no network call.

### Requirement 17: Scripts for nys

**User Story:** As a maintainer, I want every script to run for `nys` live, so that I can check the source before it ships.

#### Acceptance Criteria

1. WHEN `npm run lookup -- nys "65 Niagara Sq, Buffalo, NY 14202"` runs, THE lookup Script SHALL print the answer of Requirement 15.1 and exit with code 0.
2. WHEN `npm run census -- nys` runs, THE census Script SHALL print the Census_Basis and the total next to the counts.
3. WHEN `npm run crosscheck -- nys` runs, THE Crosscheck SHALL print the group total, the rows more severe than the state's class and the rows less severe than the state's class.
4. IF the Crosscheck measures a value above 0 for rows less severe, THEN THE Crosscheck SHALL exit with code 1, and THE builder SHALL report the count and SHALL NOT tune a map or the rule to make it 0.
5. WHEN `npm run sample -- nys 20` runs, THE sample Script SHALL print the state counts and the median time.
6. THE Scripts SHALL NOT print a typed address, a matched address of a sampled home, an unknown key, or the App_Token (C40).
7. THE Scripts for Detroit and the six ArcGIS cities SHALL keep their arguments and output unchanged.

### Requirement 18: Property tests and examples

**User Story:** As a maintainer, I want property tests on every new rule, so that a regression in the Socrata requests, the ZIP check, the timeouts or the token fails the suite.

#### Acceptance Criteria

1. THE test suite SHALL include a property test with RUNS_HEAVY and examples for Socrata request building: the exact `$select`, `$where`, `$group`, `$order` and `$limit` for candidates, Grouped_Queries and counts, and that `$limit` is present on every Grouped_Query.
2. THE test suite SHALL include a property test with RUNS_HEAVY and examples for Text_Count: "0" and "5863097" are accepted, and "", "-1", "01", "1.0", "1e3", " 5", "9007199254740993" and a JSON number are `bad-count`.
3. THE test suite SHALL include examples that 1,001 `arcgis` groups and 5,001 `socrata` groups are `too-many-groups`, and that 1,150 `socrata` groups pass, each in the census, the side-only census and the Crosscheck.
4. THE test suite SHALL include a property test with RUNS_HEAVY for Zip_Field in which a row whose ZIP differs from Visitor_Zip never becomes a kept record (C7).
5. THE test suite SHALL include a test in which the same street address in two ZIPs answers only from the visitor's ZIP.
6. THE test suite SHALL include a property test with RUNS_HEAVY in which Visitor_Zip reaches the filter only as a quoted value, and a refused or missing ZIP sends no request.
7. THE test suite SHALL include a property test with RUNS_HEAVY in which Grouped_Queries use Group_Timeout_Field when declared and lookups never do, and examples in which the Validator rejects 999, 120001, 1.5 and text.
8. THE timeout tests SHALL use injected or fake timers only, and no test SHALL wait for a real timeout.
9. THE test suite SHALL include a test that plants a token value and scans every captured request URL, request header set, error text, log line and Script output for it, and finds the token only in the Token_Header of a request to the Spec's own Socrata_Host.
10. THE test suite SHALL include a test that the Geocoder requests and the ArcGIS requests carry no Token_Header.
11. THE test suite SHALL include examples for the Socrata Record_Date_Read: epoch seconds become the UTC day, and milliseconds, text, an out-of-range value and a missing value give `date unavailable`, and a failed read keeps the answer.
12. THE test suite SHALL include a property test with RUNS_HEAVY for the Socrata Record_Date_Read over whole epoch seconds in range.
13. THE test suite SHALL keep every existing test at its current run count or higher, and SHALL have no failed and no skipped test.
14. EACH new test file SHALL open with a comment of at most three lines that says what the file does not cover.

### Requirement 19: Failure behavior stays closed

**User Story:** As a family, I want every failure to be a named non-answer, so that a slow or odd source never shows a made-up class.

#### Acceptance Criteria

1. IF a Socrata candidate query, a Record_Date_Read, a Grouped_Query, a count or a sample read times out or fails, THEN THE Sources_Package SHALL return a non-answer or a named error whose only class-related content is none, except that a failed Record_Date_Read keeps the answer (C3, C21).
2. IF the candidate list may be incomplete, THEN THE Lookup SHALL return `could-not-confirm-unique-match` (C7).
3. THE Sources_Package SHALL NOT supply a default class on any code path (C3).
4. THE Sources_Package SHALL NOT use the word "safe" or a word meaning it in any new message, string or Spec text (C4).
5. THE Sources_Package SHALL show the record's own date, and SHALL NOT show our fetch time as the record's date (C5).
6. THE Sources_Package SHALL NOT write a typed address, a matched address or a coordinate to a log, a file other than a public-building fixture, or a URL (C40).
7. THE Transport SHALL keep its size cap, its certificate checks and its same-host redirect rule for Socrata requests (C21).

### Requirement 20: Version, package and existing behavior

**User Story:** As the Crew App maintainer, I want one new package version, so that the site and the Crew App run the same engine, and the existing sources do not move.

#### Acceptance Criteria

1. THE Sources_Package SHALL declare version 0.5.0 in `package.json` and in the version stamp that `src/version.ts` reads.
2. WHEN the census runs, THE census SHALL stamp `version` "0.5.0".
3. WHEN `npm pack -w @aavi/sources` runs, THE command SHALL produce a package of version 0.5.0.
4. THE Sources_Package SHALL export `specs` and `specFor` with all eight keys.
5. THE Sources_Package SHALL have no runtime dependency.
6. THE bundle test SHALL keep passing with the new JSON import.
7. THE Sources_Package SHALL give the same candidate query, Field_List, answer and census for Detroit and for the six ArcGIS cities as in 0.4.0, except for the version stamp.

### Requirement 21: Live verification and report

**User Story:** As the owner, I want the source measured live and reported as measured, so that I can trust the answer before it ships.

#### Acceptance Criteria

1. WHEN verification runs, THE builder SHALL run `npm run build` and `npm test`, and both SHALL pass with 0 failed and 0 skipped.
2. WHEN verification runs, THE builder SHALL run `npm run lookup -- nys "65 Niagara Sq, Buffalo, NY 14202"`, `npm run census -- nys`, `npm run crosscheck -- nys` and `npm run sample -- nys 20`.
3. WHEN verification runs, THE builder SHALL run the Detroit commands and the six ArcGIS cities' commands from the earlier specs, and each SHALL pass unchanged.
4. WHEN verification runs, THE builder SHALL run `npm pack -w @aavi/sources` and report that the package version is 0.5.0.
5. THE report SHALL give each command's exit code and output: the answer; the census basis and total next to the count; the Crosscheck totals; the sample's state counts and median time; the property tests with their run counts; and the credits used.
6. THE report SHALL state what was measured and SHALL NOT tune a map or a rule to match a reference number.
7. THE reference numbers for comparison only are: census city class lead 418,101, galvanized requiring replacement 48,066, unknown 2,013,403, non-lead 3,383,527, total 5,863,097, and `rawCounts` holds `""` with 889,385; Crosscheck 1,150 groups, rows more severe than the state's class 135,274, rows less severe 0.
8. IF the live Crosscheck measures rows less severe above 0, THEN THE builder SHALL treat it as a code bug and report the count and the rows.
9. THE builder SHALL run no git command and SHALL leave the threat model, the website and the Crew App unchanged.
