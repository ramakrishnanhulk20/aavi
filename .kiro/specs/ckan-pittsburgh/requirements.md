# Requirements Document

## Introduction

This feature adds a third dialect, CKAN, to `@aavi/sources` in `packages/sources`, and adds Pittsburgh's parcel lead data as its first CKAN source. The package version becomes 0.6.0. It builds on the 0.5.0 engine from the `socrata-nys` spec. Detroit, the six ArcGIS cities and New York State keep their specs, fixtures, requests and commands.

The source is the Western Pennsylvania Regional Data Center (data.wprdc.org), "Parcel-level Lead Hazard Data". Two tables are involved. Every fact below was measured live on 18 and 22 November 2026, counts and the public building only:

- The lead table (resource `2ddfd798-b71a-4f78-bc17-8c54c6a30511`) has 582,184 parcels with `parcel_id`, `public_status` and `private_status`. It has no address. Its `_id` runs without gaps from 582,185 to 1,164,368. The file has not changed since 2025-09-23.
- The address table is the county assessments table (resource `65855e14-549e-4992-b5be-d629afc676fa`). It holds `PROPERTYHOUSENUM` (text), `PROPERTYADDRESS` (the street with its type, for example "GRANT ST") and `PROPERTYZIP`. It joins to the lead table by `l.parcel_id = a."PARID"`.
- Parcels with a status are countywide: Pittsburgh and many suburbs. The locality key is therefore the ZIP.
- Upper-case column names must be double-quoted in SQL.
- A query is `GET https://data.wprdc.org/api/3/action/datastore_search_sql?sql=<SQL>`. The reply is `{"success": true, "result": {"records": [...]}}`. Counts are JSON numbers. Blanks are JSON `null`. A SQL error is HTTP 409. A missing table is HTTP 404. The server wraps every query in its own `LIMIT 32001`.
- Five of 60 calls from the build machine reset over IPv6 on 22 November. None of 60 reset with IPv4 first.
- The City-County Building, "414 Grant St, Pittsburgh, PA 15219", returns two government parcels when the ZIP is in the filter: statuses UNKNOWN/UNKNOWN and null/null. Without the ZIP the filter also finds a church at 414 Grant St in another ZIP.
- "NO LINE" appears on 31 home-side parcels. It is left unlisted on purpose, so it reads unknown.

Six engine changes are needed:

1. A `ckan` dialect, with its own SQL request shapes, its own reply rules and its own record date read.
2. An optional address table, so the class columns and the address columns can sit in two tables joined by one key.
3. A `split` address pattern, for sources that keep the house number and the street in two columns. Any dialect may use it. Only `ckan` does today.
4. A sample read for `ckan` by `_id`, because a join has no stable row position.
5. Scripts that run Node with IPv4 first.
6. A CKAN group cap of 5,000.

Out of scope: the city gate hook, the M3 proof script, routing between sources, the website, the Crew App, the other eight specs and the threat model. No git command is run.

Safety invariants that every requirement below must keep: C1 (non-lead only from a listed whole value), C2 (never milder than the source's class), C3 (every failure is a non-answer with no class), C4 (the word "safe" is never used), C5 (the record's own date, never our fetch time), C7 (one home or no answer), C8 (one classifier and one normalizer), C9 (the source's filter only narrows), C20 (visitor text reaches a query only as a quoted value), C21 (every query and response is bounded), C27 (only declared columns are requested and returned), C40 (no address in a log, a file or a URL). Test fixtures hold public buildings and counts only.

Measured on 24 November 2026 (Node, IPv4 first), counts and the public building only:

- Quoted, aliased identifiers work. The query `FROM "<address>" a JOIN "<lead>" l ON l."parcel_id" = a."PARID" WHERE a."PROPERTYHOUSENUM" = '414' AND UPPER(a."PROPERTYADDRESS") LIKE 'GRANT%' AND a."PROPERTYZIP" = '15219' LIMIT 6` returned `success` true and both government parcels. The filter text for `ckan` therefore carries quoted, aliased identifiers, while the existing dialects keep their bare identifiers. The values in both forms still come from `quoteLiteral` only.
- The street part of the filter is the Geocoder's street words without the street type, as for every other source ("GRANT", not "GRANT ST"). The street type stays in the row and is matched by the prefix.
- Reply rows are keyed by the bare column names `PROPERTYHOUSENUM`, `PROPERTYADDRESS`, `PROPERTYZIP`, `public_status` and `private_status`.
- `PROPERTYZIP` and `PROPERTYHOUSENUM` arrive as JSON text. A value that is not text is treated as unusable, so a different shape fails closed.
- A grouped query took 0.48 s. The Pittsburgh spec declares no `groupTimeoutMs`, so grouped queries use its `timeoutMs` of 30,000, which is ample. A grouped query that is slower fails closed and is reported.

Validator additions accepted by the user: a non-ckan Spec that declares `resource` or `addressTable` is rejected, a non-split Spec that declares `houseNumberField` is rejected, and a declared field named `_id` is rejected.

## Glossary

- **Sources_Package**: The `@aavi/sources` package in `packages/sources`.
- **Spec**: A source data file in `packages/sources/sources/<key>.json`, read as data by the Sources_Package.
- **Validator**: The function `assertValidSpec` in `src/spec.ts` that checks a Spec.
- **Registry**: `src/specs.ts`, which holds every Spec by key and offers `specFor`.
- **Dialect**: The Spec field `dialect`. It is `arcgis`, `socrata` or `ckan`.
- **CKAN_Endpoint**: A Spec `endpoint` of the exact form `https://<host>/api/3/action/datastore_search_sql`, with `<host>` in lower case.
- **CKAN_Host**: The `<host>` part of a ckan Spec's endpoint.
- **Resource_Id**: A lower-case UUID of the form `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`, with hexadecimal digits `0-9` and `a-f`.
- **Lead_Table**: The table named by the Spec field `resource`. It holds the class columns.
- **Address_Table**: The optional table named by the Spec field `addressTable.resource`. It holds the address columns.
- **Join_Keys**: `addressTable.key` (the Address_Table's join column) and `addressTable.leadKey` (the Lead_Table's join column).
- **Alias_Rule**: The Lead_Table is aliased `l` and the Address_Table is aliased `a`. Every column in a ckan SQL text carries its alias.
- **Quoted_Identifier**: An identifier written between double quotes, for example `a."PROPERTYZIP"`.
- **Feed**: `src/feed.ts`, which builds and reads every request to a source.
- **Transport**: The guarded fetch in `src/net.ts` that applies a timeout, a size cap and the same-host redirect rule. It is the only code that calls `fetch`.
- **Geocoder**: The Census geocoder call in `src/geocode.ts`.
- **Lookup**: The function `lookup` in `src/lookup.ts` that turns one typed address into an Answer or a Non_Answer.
- **Candidate_Filter**: The where text built by `src/where.ts` for the candidate query.
- **Candidate_Limit**: The constant `CANDIDATE_LIMIT`, the row limit of the candidate query.
- **Split_Pattern**: The `addressPattern` value `split`, with the Spec field `houseNumberField`.
- **House_Number_Field**: The Spec field `houseNumberField`, a plain identifier naming the column that holds the house number alone.
- **Row_Address**: The text `<house number> <street>` that the confirm step and the sample build from a row under the Split_Pattern. The two parts are joined by one space.
- **Group_Cap**: The largest number of groups a grouped query may return. It is 1,000 for `arcgis`, 5,000 for `socrata` and 5,000 for `ckan`.
- **Grouped_Query**: A query that groups rows by the declared class columns and counts each group. The census, the side-only census and the Crosscheck use it.
- **Sample_Range**: The pair `min(_id)` and `max(_id)` of the Lead_Table, read once per sample run.
- **Sample_Id**: One whole number chosen in the Sample_Range by the sample.
- **Unresolved_Row**: A sampled row that the sample does not pass to the Lookup, counted in the `unresolved` total.
- **Record_Date_Read**: The read of a Spec's `asOf` of kind `layer-edit`. For `ckan` it fetches `https://<CKAN_Host>/api/3/action/resource_show?id=<resource>` and reads `result.last_modified`.
- **Last_Modified_Text**: A `last_modified` value of the exact form `YYYY-MM-DDTHH:MM:SS` followed by an optional fraction of one or more digits, with no time zone suffix. It is in UTC.
- **As_Of_Module**: `src/asof.ts`, the only file that makes a `Date`.
- **Script**: One of the commands in `packages/sources/scripts`: `lookup`, `census`, `sample`, `crosscheck` and `record-fixtures`.
- **Crosscheck**: The `crosscheck` Script, which reports rows more severe and less severe than the source's own class.
- **Census_Basis**: The `basis` field of a census, `city class` or `combined sides`.
- **Pittsburgh_Spec**: `packages/sources/sources/pittsburgh.json`, the Spec with key `pittsburgh`.
- **Public_Building**: The City-County Building, typed as "414 Grant St, Pittsburgh, PA 15219" (the Public_Test_Address).
- **Pittsburgh_Fixture_Folder**: `packages/sources/test/fixtures/pittsburgh/`.
- **Recorder**: The `record-fixtures` Script.
- **Privacy_Scan**: The test that scans repo files for the words of a family home's address, with a fixed list per fixture folder.
- **RUNS_HEAVY**: The property test run count of 1000 from `test/helpers/propertyConfig.ts`.

## Requirements

### Requirement 1: The ckan dialect and its endpoint

**User Story:** As a maintainer, I want the validator to accept a CKAN source in a strict form, so that a Spec can only point at a reviewed SQL endpoint.

#### Acceptance Criteria

1. THE Validator SHALL accept the Dialect `arcgis`, the Dialect `socrata` and the Dialect `ckan`.
2. IF the Dialect is any other value, THEN THE Validator SHALL throw a `SpecError` naming the path `dialect`.
3. WHERE the Dialect is `ckan`, THE Validator SHALL accept `endpoint` only when it is a CKAN_Endpoint.
4. IF a ckan Spec's `endpoint` has an upper-case letter in its host, a port, a user name, a query string, a fragment, a trailing slash, a different path, a path segment beyond `/api/3/action/datastore_search_sql` or a scheme other than `https`, THEN THE Validator SHALL throw a `SpecError` naming the path `endpoint`.
5. WHERE the Dialect is `arcgis` or `socrata`, THE Validator SHALL apply the 0.5.0 endpoint rules unchanged.
6. FOR ALL valid Specs of any Dialect, parsing the Spec from JSON text, serializing it and parsing it again SHALL produce a Spec deeply equal to the first parse.

### Requirement 2: Tables in a ckan spec

**User Story:** As a maintainer, I want a ckan Spec to name its lead table and an optional address table, so that class columns and address columns can live in two tables joined by one key.

#### Acceptance Criteria

1. WHERE the Dialect is `ckan`, THE Validator SHALL require `resource` and SHALL accept it only when it is a Resource_Id.
2. IF a ckan Spec has no `resource`, or its `resource` is not a Resource_Id, THEN THE Validator SHALL throw a `SpecError` naming the path `resource`.
3. WHERE the Dialect is `arcgis` or `socrata`, THE Validator SHALL throw a `SpecError` naming the path `resource` when the Spec declares `resource`.
4. WHERE a ckan Spec declares `addressTable`, THE Validator SHALL accept it only when it holds exactly the keys `resource`, `key` and `leadKey`, `resource` is a Resource_Id, and `key` and `leadKey` are plain identifiers of the same form as `addressField`.
5. IF `addressTable` is present and breaks the rule above, THEN THE Validator SHALL throw a `SpecError` naming the path of the failing part, such as `addressTable.resource`.
6. WHERE the Dialect is `arcgis` or `socrata`, THE Validator SHALL throw a `SpecError` naming the path `addressTable` when the Spec declares it.
7. THE Validator SHALL NOT count `addressTable.key` or `addressTable.leadKey` in the duplicate field name check, because they join tables and are not requested fields.
8. WHERE a ckan Spec declares `addressTable`, THE Sources_Package SHALL treat `addressField`, `houseNumberField`, `zipField` and `cityField` as columns of the Address_Table, and SHALL treat every class field as a column of the Lead_Table.
9. WHERE a ckan Spec declares no `addressTable`, THE Sources_Package SHALL treat every declared field as a column of the Lead_Table.
10. THE Validator SHALL reject a declared field name equal to `_id`, because `_id` is the Sample_Id column and is never a declared field.

### Requirement 3: The split address pattern in the validator

**User Story:** As a maintainer, I want a Spec to say that the house number sits in its own column, so that a source with split addresses can be matched exactly.

#### Acceptance Criteria

1. THE Validator SHALL accept the `addressPattern` values `prefix`, `spaced` and `split`.
2. WHERE `addressPattern` is `split`, THE Validator SHALL require House_Number_Field and SHALL accept it only when it is a plain identifier of the same form as `addressField`.
3. IF `addressPattern` is `split` and House_Number_Field is missing or is not a plain identifier, THEN THE Validator SHALL throw a `SpecError` naming the path `houseNumberField`.
4. IF `addressPattern` is `prefix` or `spaced` and the Spec declares House_Number_Field, THEN THE Validator SHALL throw a `SpecError` naming the path `houseNumberField`.
5. THE Validator SHALL include House_Number_Field in the duplicate field name check, together with `addressField`, `cityField`, `zipField`, `exclude.field`, `asOf.field` and every declared part field.
6. IF House_Number_Field repeats the name of another declared field, THEN THE Validator SHALL throw a `SpecError` that names the field and the paths of its first two uses.
7. WHERE `addressPattern` is `split`, THE Validator SHALL accept a Spec of any Dialect.
8. FOR ALL valid Specs that declare House_Number_Field, parsing the Spec from JSON text, serializing it and parsing it again SHALL produce a Spec deeply equal to the first parse.

### Requirement 4: SQL text for ckan

**User Story:** As a maintainer, I want every ckan SQL text built in one place with every identifier quoted, so that a column name can never change the meaning of a query.

#### Acceptance Criteria

1. THE Feed SHALL write every table name, column name and alias of a ckan SQL text as a Quoted_Identifier or as the alias `l` or `a`, and SHALL write every column with its alias in front.
2. THE Feed SHALL alias the Lead_Table as `l` and the Address_Table as `a`.
3. WHERE a ckan Spec declares `addressTable`, THE Feed SHALL join the two tables with an inner join, `FROM "<address resource>" a JOIN "<lead resource>" l ON l."<leadKey>" = a."<key>"`, so that a parcel with no lead row is not in the source.
4. WHERE a ckan Spec declares no `addressTable`, THE Feed SHALL write `FROM "<resource>" l` and no join.
5. THE Feed SHALL send each ckan SQL text as the single query parameter `sql` of a GET request to the Spec's endpoint, built with `URLSearchParams`, so that the text is always encoded and cannot add a parameter (C20, C40).
6. THE Feed SHALL write a number into a ckan SQL text only when it is the Candidate_Limit, the Group_Cap plus one, or a Sample_Id that passed Requirement 11.3.
7. THE Feed SHALL carry visitor-influenced text into a ckan SQL text only inside a value quoted by `quoteLiteral` (C20).
8. THE Feed SHALL NOT write a semicolon, a comment marker or a second statement into any ckan SQL text it builds.
9. THE Feed SHALL write the identifiers from the validated Spec only, and SHALL NOT write any other column name.
10. FOR ALL valid ckan Specs, every column in a ckan SQL text SHALL be a column the Spec declares or one of `_id` and `n`, and every identifier SHALL be quoted (C27).

### Requirement 5: ckan candidate request

**User Story:** As a family, I want the lookup to ask the CKAN source for my home's rows with a bounded query, so that I get the source's record or a named non-answer.

#### Acceptance Criteria

1. WHEN THE Lookup queries candidates for a ckan Spec with an Address_Table, THE Feed SHALL send `SELECT <declared columns> FROM "<address resource>" a JOIN "<lead resource>" l ON l."<leadKey>" = a."<key>" WHERE <filter> LIMIT <Candidate_Limit>`.
2. WHEN THE Lookup queries candidates for a ckan Spec without an Address_Table, THE Feed SHALL send `SELECT <declared columns> FROM "<resource>" l WHERE <filter> LIMIT <Candidate_Limit>`.
3. THE Feed SHALL select the same declared fields, in the same order, that it requests for an ArcGIS Spec: the address field, the part fields, the `row-field` date field when declared, `cityField` when declared, `zipField` when declared, and `houseNumberField` when declared, each once.
4. WHEN the reply is `{"success": true, "result": {"records": [...]}}` with an array of row objects shorter than the Candidate_Limit, THE Feed SHALL return those rows as a complete list.
5. IF the reply holds a number of rows equal to or above the Candidate_Limit, THEN THE Feed SHALL report the list as incomplete and THE Lookup SHALL return `could-not-confirm-unique-match` (C7, C21).
6. WHEN a row omits a declared field, THE Feed SHALL read that field as `null`, and THE classifier SHALL read a `null` class field as `unknown` (C1).
7. THE Feed SHALL drop every key of a row that the Spec does not declare before the row leaves the Feed (C27).
8. WHEN two parcels match the visitor's home, THE Lookup SHALL give the most severe class of the two and SHALL report `recordCount` 2 (C7).

### Requirement 6: Reply failures for ckan

**User Story:** As a family, I want a malformed or failing CKAN reply to be a named non-answer, so that the product never shows a made-up class.

#### Acceptance Criteria

1. IF a ckan reply has a `success` value other than the JSON `true`, THEN THE Feed SHALL return a named failure.
2. IF a ckan reply has no `result` object, or `result.records` is missing or is not an array, THEN THE Feed SHALL return a named failure.
3. IF an element of `result.records` is not a plain object, THEN THE Feed SHALL return a named failure.
4. IF the source replies with HTTP 409 (SQL error), HTTP 404 (missing table) or any other failing status, THEN THE Transport SHALL return its `http-status` failure and THE Lookup SHALL return `source-unavailable`.
5. IF a ckan reply is not valid JSON, is larger than the Transport's size cap, or does not arrive within the timeout, THEN THE Sources_Package SHALL return a named failure and THE Lookup SHALL return `source-unavailable`.
6. THE Sources_Package SHALL NOT retry a failed ckan request, so that a connection reset stays one named failure that ends in `source-unavailable`.
7. THE Sources_Package SHALL NOT put an upstream error body, a SQL text or a response header into an error value or a message (C40).
8. FOR ALL failures in this requirement, THE returned value SHALL carry no class (C3).

### Requirement 7: The split filter

**User Story:** As a family, I want the lookup to match my house number exactly and my street as a prefix, so that a similar address on another street or in another ZIP is never read as mine.

#### Acceptance Criteria

1. WHERE `addressPattern` is `split`, THE Lookup SHALL build the Candidate_Filter as `<houseNumberField> = <house number quoted by quoteLiteral> AND UPPER(<addressField>) LIKE '<street part>%'`, where the street part is the Geocoder's street words without the street type (as for every other source), quoted by `quoteLiteral`, and the `%` follows it inside the closing quote. The street type stays in the row and is matched by the prefix.
2. WHERE a ckan Spec uses the Split_Pattern, THE Lookup SHALL write each column in the filter as an aliased Quoted_Identifier under Requirement 4.1, for example `a."PROPERTYHOUSENUM" = '414' AND UPPER(a."PROPERTYADDRESS") LIKE 'GRANT%'`.
3. WHERE a Spec declares Zip_Field, THE Lookup SHALL add the ZIP clause of the `socrata-nys` spec after the address clause, and WHERE a Spec declares `cityField`, THE Lookup SHALL add the town clause of the `arcgis-cities` spec, so that a row is requested only inside the visitor's ZIP and town.
4. IF `quoteLiteral` refuses the house number or the street part, THEN THE Lookup SHALL send no candidate request and SHALL return `no-exact-match` (C20, C21).
5. FOR ALL house numbers and street parts, including texts with an apostrophe, a double quote, a semicolon, `--`, `*/`, `%`, `_` and Unicode quotes, THE Candidate_Filter SHALL keep its structure, and a refused text SHALL send no request (C20).
6. WHERE a Spec uses the `prefix` or the `spaced` pattern, THE Lookup SHALL build the same filter text as in 0.5.0.
7. THE Lookup SHALL decide the match locally under Requirement 8 and SHALL NOT trust the source's filter alone (C9).

### Requirement 8: Local check and the row address

**User Story:** As a family, I want a row from another ZIP or another street to be dropped locally even if the source returns it, so that one home or no answer holds (C7).

#### Acceptance Criteria

1. WHERE a Spec uses the Split_Pattern, THE confirm step SHALL build the Row_Address from the row's House_Number_Field value and its address field value, joined by one space, each trimmed of space, tab, CR and LF.
2. IF a row's house number or street is not text, or is empty after trimming, THEN THE confirm step SHALL treat that row as not confirmed and SHALL NOT call the Geocoder for it.
3. IF a candidate row cannot be confirmed because its house number or street is unusable, THEN THE Lookup SHALL apply the same unconfirmed-row rule that 0.5.0 applies to an unconfirmed address.
4. THE confirm step SHALL apply the ZIP check of the `socrata-nys` spec to a ckan row, so that a row whose ZIP differs from the visitor's ZIP is dropped before its Geocoder call, and a row whose ZIP is not text or is empty is unconfirmed.
5. WHEN a ckan row is confirmed, THE confirm step SHALL send the Geocoder `<Row_Address>, <locality.state> <Visitor_Zip>` when the Spec declares no `locality.city`, and the 0.5.0 text otherwise.
6. THE Geocoder match SHALL decide the row, and a row SHALL be kept only when the Geocoder returns exactly one match equal to the visitor's matched address.
7. WHEN the same house number and street exist in two ZIPs and the source returns both rows, THE Lookup SHALL answer from the row in the visitor's ZIP only.
8. WHERE a Spec does not use the Split_Pattern, THE confirm step SHALL build the row's address as in 0.5.0.

### Requirement 9: Grouped queries and the group cap

**User Story:** As a maintainer, I want the census and the Crosscheck to count the source table itself and to fail closed above the cap, so that a total never hides a cut-off list.

#### Acceptance Criteria

1. WHEN THE Feed runs a Grouped_Query for a ckan Spec, THE Feed SHALL send `SELECT <class columns>, count(*) AS n FROM "<resource>" l GROUP BY <class columns> ORDER BY <class columns> LIMIT <Group_Cap + 1>`, with every class column written as `l."<column>"` in the declared order.
2. THE Feed SHALL NOT join the Address_Table in a Grouped_Query, because the counts are the source table's own.
3. THE Feed SHALL send `LIMIT` on every ckan Grouped_Query, and the limit SHALL be below the server's own `LIMIT 32001`.
4. THE Sources_Package SHALL use a Group_Cap of 5,000 for the `ckan` Dialect, from the one function that gives the cap for every Dialect.
5. IF a Grouped_Query reply holds more groups than the Group_Cap, THEN THE Sources_Package SHALL report `truncated`, THE census SHALL throw `too-many-groups` and return no counts, and THE Crosscheck SHALL print `error: too-many-groups` and no totals (C21).
6. WHEN a Grouped_Query reply holds exactly 5,000 groups or fewer, THE Sources_Package SHALL accept the list.
7. THE Sources_Package SHALL read a ckan group count only when it is a JSON number that is a whole number from 0 up to the largest whole number a JSON number holds exactly, and SHALL report `bad-count` for text, a fraction, a negative number, `NaN`, `null`, a boolean, an object or an array.
8. THE ckan grouped reader SHALL turn every declared group key that a row omits into `null` before the census, the side-only census or the Crosscheck reads the row, and THE classifier SHALL read that `null` as `unknown` (C1).
9. WHERE a ckan Spec declares no `wholeLine`, THE census SHALL count by the side classes and SHALL give the Census_Basis `combined sides`.
10. WHERE a ckan Spec declares no `groupTimeoutMs`, THE Feed SHALL use the Spec's `timeoutMs` for every Grouped_Query, or the Default_Timeout when the Spec declares neither.

### Requirement 10: Count and record date

**User Story:** As a family, I want the date shown with my answer to be the dataset's own last modified day, so that I can tell how old the record is.

#### Acceptance Criteria

1. WHEN THE Feed runs a count for a ckan Spec, THE Feed SHALL send `SELECT count(*) AS n FROM "<resource>" l` and SHALL add ` WHERE <filter>` only when the filter is not match-all.
2. IF a ckan count reply has no `n` key, has more than one row, or `n` is not a valid count under Requirement 9.7, THEN THE Feed SHALL report a named failure and THE Sources_Package SHALL return no count.
3. WHEN a ckan Spec's `asOf` is of kind `layer-edit` and the Lookup has an answer, THE Record_Date_Read SHALL send a GET request to `https://<CKAN_Host>/api/3/action/resource_show?id=<resource>`, with the resource taken from the Spec.
4. WHEN `result.last_modified` is a Last_Modified_Text whose first ten characters form a real calendar day from 2000-01-01 to 2100-01-01, both ends included, THE Record_Date_Read SHALL return `{ date: <those ten characters>, basis: "dataset last updated" }`.
5. IF `result.last_modified` has a time zone suffix, a malformed day, a day out of range, a missing time part, is not text, or is missing, THEN THE Record_Date_Read SHALL return `date unavailable`.
6. IF the Record_Date_Read fails, times out, or the reply fails Requirement 6.1 to 6.3, THEN THE Lookup SHALL keep the answer and SHALL set `asOf` to `date unavailable`.
7. THE Record_Date_Read SHALL run only when the Lookup already has an answer, and inside its own `catch`, so that a failed read never changes the class and never reaches the Lookup's outer `catch`.
8. THE Sources_Package SHALL make the `Date` for this read in the As_Of_Module only, and the As_Of_Module SHALL NOT read `deps.now` or the clock (C5).
9. THE Feed SHALL use the Spec's `timeoutMs`, or the Default_Timeout, for the count and the Record_Date_Read.
10. FOR ALL real calendar days in range, a Last_Modified_Text that begins with that day SHALL return that day, whatever the local time zone and whatever the fraction digits.
11. WHEN the Spec's Dialect is `arcgis` or `socrata`, THE Sources_Package SHALL keep the 0.5.0 date read and basis unchanged.

### Requirement 11: The ckan sample

**User Story:** As a maintainer, I want the sample to read one row at a chosen `_id` on a CKAN source, so that sampled homes are spread across the table without a stored list.

#### Acceptance Criteria

1. WHEN THE sample starts for a ckan Spec, THE Feed SHALL read the Sample_Range once, with `SELECT min(l."_id") AS lo, max(l."_id") AS hi FROM "<resource>" l`.
2. IF the Sample_Range reply is not exactly one row with `lo` and `hi` as whole numbers where `lo` is at most `hi`, THEN THE sample SHALL stop with a named failure and SHALL NOT call the Lookup.
3. THE sample SHALL choose each Sample_Id as a whole number from `lo` to `hi`, both ends included, using `deps.randomInt`, and THE Feed SHALL write a Sample_Id into SQL only after it checks that it is a whole number inside that range.
4. THE Sample_Id SHALL NOT come from visitor text or from any reply field other than `lo` and `hi`.
5. WHEN THE sample reads the row at one Sample_Id, THE Feed SHALL send `SELECT <address columns> FROM <the join, or the Lead_Table alone> WHERE l."_id" = <Sample_Id> LIMIT 1`, where the address columns are the address field, House_Number_Field when declared, and Zip_Field when declared.
6. IF the reply holds no row, or the row has an unusable house number, street or ZIP, THEN THE sample SHALL count it as an Unresolved_Row and SHALL NOT call the Lookup for it.
7. WHERE the Spec declares Zip_Field, THE sample SHALL type `<Row_Address>, <locality.state> <row ZIP>` into the Lookup, using the row's own ZIP text.
8. THE sample SHALL keep its range of 1 to 100 sampled rows and its existing usage errors.
9. THE sample SHALL keep the typed text in a local variable and SHALL NOT print it, store it or send it in a URL (C40).
10. WHEN the Spec's Dialect is `arcgis` or `socrata`, THE sample SHALL send the same requests as in 0.5.0.

### Requirement 12: No token, no retry, same transport rules

**User Story:** As a maintainer, I want CKAN calls to use the same bounded transport as every other source, so that a slow or hostile reply cannot grow past a limit.

#### Acceptance Criteria

1. THE Feed SHALL send no `X-App-Token` header and no other credential on a ckan request.
2. THE Transport SHALL keep its size cap, its certificate checks, its timeout and its same-host redirect rule for ckan requests (C21).
3. THE Sources_Package SHALL send every ckan request to the CKAN_Host of the Spec being queried, and SHALL NOT use any value from a reply as a URL to fetch.
4. THE Sources_Package SHALL give every ckan row-returning request a `LIMIT`.
5. WHEN a request to a ckan host is redirected to a different host, THE Transport SHALL refuse the redirect and SHALL NOT send a second request.

### Requirement 13: Scripts run with IPv4 first

**User Story:** As a maintainer, I want the scripts to try IPv4 first, so that the connection resets measured over IPv6 do not turn good answers into failures.

#### Acceptance Criteria

1. THE Sources_Package SHALL run every Script with the Node option `--dns-result-order=ipv4first`.
2. WHEN a Script runs through an `npm run` command, THE command SHALL carry that option, so that the option is not left to the maintainer's shell.
3. THE Sources_Package SHALL add no retry, no fallback host and no second attempt to any request.
4. THE test suite SHALL fail when a Script command in a `package.json` runs Node without the option.
5. THE Sources_Package SHALL keep the arguments and the output of the Scripts for the eight earlier sources unchanged.

### Requirement 14: The pittsburgh spec and the registry

**User Story:** As a maintainer, I want the Pittsburgh file written exactly as measured and registered, so that its class maps are the reviewed ones.

#### Acceptance Criteria

1. THE Sources_Package SHALL contain `sources/pittsburgh.json` with exactly the content given in the feature request, including its two class maps and its `addressTable`.
2. THE Registry SHALL import `sources/pittsburgh.json` with one import line and one entry under the key `pittsburgh`, only after the Validator accepts `ckan`, `resource`, `addressTable`, `split` and `houseNumberField`.
3. WHEN the Registry loads, THE Validator SHALL accept the Pittsburgh_Spec.
4. THE Pittsburgh_Spec SHALL declare: Dialect `ckan`; endpoint `https://data.wprdc.org/api/3/action/datastore_search_sql`; `resource` `2ddfd798-b71a-4f78-bc17-8c54c6a30511`; `addressTable` with `resource` `65855e14-549e-4992-b5be-d629afc676fa`, `key` `PARID` and `leadKey` `parcel_id`; `locality` with `state` "PA" and no `city`; `addressField` `PROPERTYADDRESS`; `houseNumberField` `PROPERTYHOUSENUM`; `addressPattern` `split`; `zipField` `PROPERTYZIP`; `timeoutMs` 30000; `asOf` of kind `layer-edit`; and the two official side maps.
5. THE `specs.test.ts` test SHALL compare every field and every class map of the Pittsburgh_Spec with the feature request, entry by entry, and SHALL fail on a missing, extra or changed entry.
6. THE scan test SHALL fail when a file in `sources/` is missing from the Registry.
7. THE Sources_Package SHALL leave every other `sources/*.json` file unchanged.
8. THE Sources_Package SHALL NOT change a class map of the Pittsburgh_Spec to match a reference number.
9. FOR ALL registered Specs, `specFor` SHALL return the Spec whose `key` equals the lookup key, and the Registry SHALL hold nine keys.

### Requirement 15: Class meaning for pittsburgh

**User Story:** As a family, I want the county's own words read the same careful way as every other source, so that nothing reads non-lead unless the record says so.

#### Acceptance Criteria

1. THE classifier SHALL read `public_status` as the official class of the utility side and `private_status` as the official class of the home side, and THE overall class SHALL be the more severe side (C2).
2. THE classifier SHALL read a value as non-lead only when its whole trimmed value is the listed key `NOT LEAD` (C1).
3. THE classifier SHALL read `NO LINE`, a blank, `null`, any other unlisted text and any non-text value as `unknown` (C1).
4. WHEN a row has `public_status` `UNKNOWN` and `private_status` `null`, THE Lookup SHALL read the home side as unknown and the overall class as `unknown`.
5. THE Sources_Package SHALL read the class map keys exactly as they stand in the Pittsburgh_Spec and SHALL NOT normalize them.
6. THE Pittsburgh_Spec's class maps SHALL stay as written, whatever a live run measures.

### Requirement 16: Public test building and recorder

**User Story:** As a maintainer, I want the pittsburgh fixtures recorded from live responses for a public building, so that offline tests replay real data and no family home reaches a file.

#### Acceptance Criteria

1. WHEN THE Lookup runs for `pittsburgh` with the Public_Test_Address, THE Lookup SHALL return `unknown` with `recordCount` 2 and `asOf` of `{ date: "2025-09-23", basis: "dataset last updated" }`.
2. WHEN the filter with Visitor_Zip "15219" runs for the Public_Building, THE source SHALL return two parcels with statuses `UNKNOWN` and `UNKNOWN` on one and `null` and `null` on the other.
3. THE Lookup SHALL NOT fetch the church at 414 Grant St in another ZIP, because the ZIP is in the filter.
4. THE Recorder SHALL gain the Public_Building under the key `pittsburgh`, and SHALL write `test/fixtures/pittsburgh/` as for the other sources: the Geocoder reply, the candidate reply, the Geocoder reply for each kept candidate row, the census reply, the count reply, the layer file and a `manifest.json`.
5. THE Recorder SHALL write the layer file from the `resource_show` reply reduced to `id`, `name` and `last_modified`, and the file SHALL hold no other key.
6. THE Recorder SHALL build every recorded row's address as `<house number> <street>` for the building check, and SHALL abort and write nothing when any row's address does not start with the Public_Building's house number followed by its street words ("414 GRANT"), compared in upper case.
7. THE Recorder SHALL NOT write the top-level `test/fixtures/manifest.json` or any fixture file of another key.
8. THE Privacy_Scan fixed list SHALL gain the words "414" and "grant st" for the `pittsburgh` folder.
9. THE Sources_Package SHALL write no address of a family home to any file in the repository, and the Pittsburgh_Fixture_Folder SHALL hold public buildings and counts only (C40).
10. IF a fixture file for `pittsburgh` is missing, THEN THE test for that key SHALL fail with the key and the file kind.

### Requirement 17: Offline replay of pittsburgh

**User Story:** As a maintainer, I want the recorded pittsburgh lookup and census to replay offline, so that the suite proves the source without a live call.

#### Acceptance Criteria

1. THE test suite SHALL replay the recorded `pittsburgh` lookup from the Pittsburgh_Fixture_Folder through the scripted fake `fetch`, and the replay SHALL give the answer in Requirement 16.1.
2. THE test suite SHALL replay the recorded `pittsburgh` census and SHALL check that its Census_Basis is `combined sides` and its total is 582,184.
3. THE replay SHALL make no network call.
4. THE test suite SHALL NOT change any file in the fixture folder of another key.

### Requirement 18: Scripts for pittsburgh

**User Story:** As a maintainer, I want every script to run for `pittsburgh` live, so that I can check the source before it ships.

#### Acceptance Criteria

1. WHEN `npm run lookup -- pittsburgh "414 Grant St, Pittsburgh, PA 15219"` runs, THE lookup Script SHALL print the answer of Requirement 16.1 and exit with code 0.
2. WHEN `npm run census -- pittsburgh` runs, THE census Script SHALL print the Census_Basis and the total next to the counts.
3. WHEN `npm run crosscheck -- pittsburgh` runs, THE Crosscheck SHALL print the group total, the rows more severe than the source's class and the rows less severe than the source's class.
4. IF the Crosscheck measures a value above 0 for rows less severe, THEN THE Crosscheck SHALL exit with code 1, and THE builder SHALL report the count and SHALL NOT tune a map or the rule to make it 0.
5. WHEN `npm run sample -- pittsburgh 20` runs, THE sample Script SHALL print the state counts, the unresolved count and the median time.
6. THE Scripts SHALL NOT print a typed address, a matched address of a sampled home, an unknown key or an SQL text (C40).
7. THE Scripts for the eight earlier sources SHALL keep their arguments and output unchanged.

### Requirement 19: Property tests and examples

**User Story:** As a maintainer, I want property tests on every new rule, so that a regression in the SQL, the split filter, the replies, the date or the sample fails the suite.

#### Acceptance Criteria

1. THE test suite SHALL include a property test with RUNS_HEAVY and examples for SQL building: the exact candidate, grouped, count, Sample_Range and sample SQL for the Pittsburgh_Spec and for a ckan Spec with no Address_Table, with every identifier double-quoted and carrying its alias, and the join an inner join.
2. THE test suite SHALL include a property test with RUNS_HEAVY in which visitor text reaches the SQL only through `quoteLiteral` (C20), with generated house numbers and streets that hold an apostrophe, a double quote, a semicolon, `--` and `*/`, and the SQL keeps its structure or no request is sent.
3. THE test suite SHALL include a property test with RUNS_HEAVY for the Split_Pattern: house number equality plus street prefix, with the ZIP clause, and a refused house number or street sends no request.
4. THE test suite SHALL include examples that a reply with `success` false, a missing `result`, `records` that is not an array, an element that is not an object, HTTP 409 and HTTP 404 each give a named failure with no class (C3).
5. THE test suite SHALL include a property test with RUNS_HEAVY and examples for the record date: the live `last_modified` form gives "2025-09-23", and a value with a time zone, a malformed day, a day out of range, a non-text value or a missing value gives `date unavailable`, and a failed read keeps the answer.
6. THE test suite SHALL include examples that 5,000 ckan groups pass and 5,001 are `too-many-groups`, each in the census, the side-only census and the Crosscheck.
7. THE test suite SHALL include a property test with RUNS_HEAVY for the ckan sample in which the Sample_Id is a whole number inside the measured range, and examples in which a missing row, an unusable house number, an unusable street and an unusable ZIP each count as an Unresolved_Row with no Lookup call.
8. THE test suite SHALL include property tests with RUNS_HEAVY for the validator rules of Requirements 1 to 3, including the round trip.
9. THE test suite SHALL include a test that a ckan request carries no `X-App-Token` header, and a test that no ckan request is retried.
10. THE test suite SHALL include a test in which the same house number and street in two ZIPs answers only from the visitor's ZIP.
11. THE timeout tests SHALL use injected or fake timers only, and no test SHALL wait for a real timeout.
12. THE test suite SHALL keep every existing test at its current run count or higher, and SHALL have no failed and no skipped test.
13. EACH new test file SHALL open with a comment of at most three lines that says what the file does not cover.

### Requirement 20: Failure behavior stays closed

**User Story:** As a family, I want every failure to be a named non-answer, so that a slow or odd source never shows a made-up class.

#### Acceptance Criteria

1. IF a ckan candidate query, a Record_Date_Read, a Grouped_Query, a count or a sample read times out or fails, THEN THE Sources_Package SHALL return a non-answer or a named error whose only class-related content is none, except that a failed Record_Date_Read keeps the answer (C3, C21).
2. IF the candidate list may be incomplete, THEN THE Lookup SHALL return `could-not-confirm-unique-match` (C7).
3. THE Sources_Package SHALL NOT supply a default class on any code path (C3).
4. THE Sources_Package SHALL NOT use the word "safe" or a word meaning it in any new message, string or Spec text (C4).
5. THE Sources_Package SHALL show the record's own date, and SHALL NOT show our fetch time as the record's date (C5).
6. THE Lookup SHALL return the one matched record or records of the one home and nothing about neighbours (C27).
7. THE Sources_Package SHALL NOT write a typed address, a matched address, a coordinate or an SQL text to a log, a file other than a public-building fixture, or a URL other than the request's own query string (C40).

### Requirement 21: Version, package and existing behavior

**User Story:** As the Crew App maintainer, I want one new package version, so that the site and the Crew App run the same engine, and the existing sources do not move.

#### Acceptance Criteria

1. THE Sources_Package SHALL declare version 0.6.0 in `package.json` and in the version stamp that `src/version.ts` reads.
2. WHEN the census runs, THE census SHALL stamp `version` "0.6.0".
3. WHEN `npm pack -w @aavi/sources` runs, THE command SHALL produce a package of version 0.6.0.
4. THE Sources_Package SHALL export `specs` and `specFor` with all nine keys.
5. THE Sources_Package SHALL have no runtime dependency.
6. THE bundle test SHALL keep passing with the new JSON import.
7. THE Sources_Package SHALL give the same candidate query, field list, answer and census for Detroit, the six ArcGIS cities and New York State as in 0.5.0, except for the version stamp.

### Requirement 22: Live verification and report

**User Story:** As the owner, I want the source measured live and reported as measured, so that I can trust the answer before it ships.

#### Acceptance Criteria

1. WHEN verification runs, THE builder SHALL run `npm run build` and `npm test`, and both SHALL pass with 0 failed and 0 skipped.
2. WHEN verification runs, THE builder SHALL run `npm run lookup -- pittsburgh "414 Grant St, Pittsburgh, PA 15219"`, `npm run census -- pittsburgh`, `npm run crosscheck -- pittsburgh` and `npm run sample -- pittsburgh 20`.
3. WHEN verification runs, THE builder SHALL run the commands of the eight earlier sources from the earlier specs, and each SHALL pass unchanged.
4. WHEN verification runs, THE builder SHALL run `npm pack -w @aavi/sources` and report that the package version is 0.6.0.
5. THE report SHALL give each command's exit code and output: the answer; the census basis and total next to the count; the Crosscheck totals; the sample's state counts, unresolved count and median time; the property tests with their run counts; and the credits used.
6. THE report SHALL state what was measured and SHALL NOT tune a map or a rule to match a reference number.
7. THE reference numbers for comparison only are: census and Crosscheck by overall class lead 20,656, galvanized requiring replacement 0, unknown 457,603, non-lead 103,925, total 582,184. The lead file is unchanged since 2025-09-23.
8. IF the live Crosscheck measures rows less severe above 0, THEN THE builder SHALL treat it as a code bug and report the count and the rows.
9. IF a live command cannot finish, THEN THE builder SHALL report the named failure and SHALL NOT print a zero.
10. THE builder SHALL run no git command and SHALL leave the threat model, the website, the Crew App and the city gate unchanged.
