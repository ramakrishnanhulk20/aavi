# Design Document

## Overview

This design makes `@aavi/sources` share one matcher between a real lookup and a new accuracy command. Today `lookup` in `src/lookup.ts` runs geocode, candidate query, confirmation and answer-building in one function, so the only way to measure "did we find the right record" is to run a full lookup and compare its answer, with no record id to check against. This design pulls the matching steps (everything before `buildAnswer`) into one exported function, `matchAddress`, and has `lookup` call it. The new `scripts/accuracy.ts` calls the same function, so a correctness number for the matcher is also a correctness number for what a visitor sees.

Seven changes, in one package version bump to 0.8.0:

1. `matchAddress(spec, typedAddress, deps)`: one function, shared by `lookup` and the accuracy command. It answers only when the visitor's text already is the address the Geocoder found, checked by `sameLine` in `src/address.ts`. When the Geocoder found one different address, it returns the `Confirm_Result` instead.
2. Row ids on every kept row, read by the dialect and carried on `FeedRow` outside the shapes `classifyRecord`, `buildAnswer` and the Answer read.
3. A `Choices_Result` non-answer when the Geocoder returns more than one match, holding up to 10 `matchedAddress` strings, so the visitor picks instead of the server guessing.
4. `scripts/accuracy.ts`: draws real rows, runs the matcher, and counts whether it found the same record and the same class, publishing `docs/accuracy.md` and `docs/accuracy.json`.
5. Two small, unrelated changes riding in the same milestone: Detroit's own material codes (`UNK`, `STL`, `EP`, `PU`, `CP`, `SC`) added to its two raise-only class maps, and two Detroit demo buildings added to `scripts/prove.ts`.
6. Confirmation of the address. The Geocoder corrects an address that does not exist into the nearest real one ("1500 N Marilla St" in Dallas came back as "1500 MARILLA ST"). Before this change the Matcher then answered for a home the visitor never named. Now a single Geocoder match whose line differs from the typed text gives the `Confirm_Result`, the visitor types the line back, and only then does the Matcher answer. The accuracy command, the proof command, the threat model text C3 and C11 and the tests follow from this.
7. A two-step draw read for a dialect that has one. Today `queryRowAt` always sends one request per dialect, and for Socrata that request already selects every accuracy field at a deep `$offset`, which is the slow page read `queryAddressAt`'s own two-step design exists to avoid for the sample command. This change makes the accuracy draw use the same two-step shape for Socrata: an id-only request at the drawn position, then a request for the whole row by that id. ArcGIS and CKAN keep their one request, because their row id is already the field a single `WHERE`/`resultOffset` read can use directly. A city that does not finish now prints its draws-failed lines before its `error:` line, so the reasons are visible without a second run.

A slow or failed read of one drawn row must not end a whole city's run, so the accuracy command counts a failed draw by its reason and keeps going, up to a cap. When the matcher finds a record that is not the one drawn, the command has to explain why without printing an address: it reads the row's own diagnostic data (how many candidates there were, which were kept, which were unconfirmed, and each candidate's own Row_Id and Row_Verdict) straight off the Matched_Result, and prints one fixed-word line per wrong record. Both of these only affect the accuracy command and `rowPasses`; they do not change what a visitor sees.

Nothing outside `packages/sources`, the root `package.json` and `package-lock.json`, `docs/accuracy.*`, `docs/security/threat-model.md`, `.kiro/steering/safety.md` (only where Requirement 21 allows) and this spec changes. No git command is run.

### Design decisions

| # | Decision | Why |
|---|---|---|
| 1 | **One matcher, one row test.** `matchAddress` in `src/lookup.ts` runs every step before `buildAnswer`. `lookup` calls it and then builds the Answer. The per-row comparison inside `confirmCandidates` moves into its own exported function, `rowPasses`, in `src/confirm.ts`, so the Visitor_Pick can run the same test with a Choice standing in for the visitor. | Requirement 1, 6.1, 6.9, C8: one matching rule, read by both the real path and the accuracy path. |
| 2 | **Row ids travel as a plain property on the Feed row, named `__rowId`, read by nothing that reads a class or builds an Answer.** The dialect writes it after building the declared-field row, `completeRow` style. `classifyRecord`, `buildAnswer` and the Answer shape never read it, and the Answer carries no new property. | Requirement 2.4, 2.6, 2.7, 2.9, C27: the Row_Id exists for the Matcher and the accuracy command only, never for the visitor. A name starting with two underscores cannot collide with a declared field, because `IDENTIFIER` requires a first letter. |
| 3 | **The CKAN Row_Id is the lead table's own `_id`, not the address table's.** See "CKAN row identity" below. | Requirement 2.2, 2.3: the Sampled_Row the accuracy command draws is a lead-table row found by its own `_id`; the join only supplies its address. |
| 4 | **The Visitor_Pick geocodes each Choice string alone, and reads that one match's own `addressComponents` for the town and ZIP a real visitor would have.** No change to `Choices_Result`, which stays strings only. | Requirement 3.3, 6.2, 6.3: the Choice's text is the Geocoder's own `matchedAddress`, and the Geocoder can parse it back into components the way it parsed the visitor's typed address the first time. This needs no new field on the result and no guess by the package. |
| 5 | **The accuracy command's second round of Visitor_Pick calls is bounded by the same five-row Candidate_Filter cap and the existing per-call timeout, with at most one extra Geocoder call per Choice (at most 10) plus one Matcher call for the picked Choice.** No change to any limit constant. | C21: the Choices_Result itself is already capped at 10. Nothing added lets the accuracy command make an unbounded number of calls for one drawn row. |
| 6 | **The accuracy command is a new script with no shared module with `sample.ts` beyond `selectIndices`, `queryAddressAt`, `querySampleSpace` and `buildSampleWhere`.** It is not a flag on `sample.ts`. | Requirement 4: the two commands measure different things and print different reports; sharing the draw logic is enough to satisfy C8 for the random draw. |
| 7 | **Detroit's material maps gain six keys and drop none.** `NA` stays unlisted on purpose. | Requirement 12.3, 12.9, C1: an unlisted or absent code reads unknown, never a guessed class. |
| 8 | **The Detroit demo buildings sit in a new `DEMO` table in `scripts/buildings.ts`, never read by `record-fixtures.ts`.** | Requirement 14.6, 14.7: a demo address must never enter a fixture file. |
| 9 | **`sameLine(typed, matched)` is the one text comparison between what the visitor typed and what the Geocoder found.** It upper-cases with `asciiUpper`, turns commas into spaces, collapses white space and trims. It holds no table of street types or directions. | Requirement 18.2, 18.3, C8, C11: a table of equivalent spellings would be a second matching rule, and every table entry is a way to answer for a home the visitor did not name. A visitor who types "1500 Marilla St, Dallas, TX 75201" matches "1500 MARILLA ST, DALLAS, TX, 75201". A visitor who types "1500 N Marilla St" does not match "1500 MARILLA ST", and is asked to confirm. |
| 10 | **The `Confirm_Result` is a second shape of non-answer with `choices`, with exactly one string.** Its state is `confirm-address`. It reuses the Choice rules: a string taken from the Geocoder, no class, no id, no choice made by the server. | Requirement 18.9 to 18.11: a visitor-facing page needs the line to show, and nothing else. |
| 11 | **The Visitor_Pick treats a `Confirm_Result` as a list of one Choice.** It runs the same locality read and the same `rowPasses` test, and confirms only when the Sampled_Row passes. | Requirement 19.1, C8: no second row-against-address comparison. |
| 12 | **The proof command confirms a Choice only when it contains the building's check word, and fails a block that returns a `Choices_Result`.** | Requirement 20: a swapped street name must not pass as a match. |
| 13 | **`rowPasses` returns one of the eight named Row_Verdict words, not just `keep`/`unconfirmed`/`drop`. `confirmCandidates` and the Visitor_Pick each map those words down to the three-way result they already use, with the same mapping and the same outcomes as 0.7.0.** | Requirement 24: the word itself is the only place the reason for a wrong record can come from later, without a second comparison rule. Keeping the three-way result as a projection of the eight words, rather than a separate code path, keeps `rowPasses` the one row-against-address comparison in the package (C8). |
| 14 | **A failed draw is counted by its reason and the city keeps going, up to `Failed_Draw_Cap` (the larger of 3 and 10 percent of the requested count). A failed `querySampleSpace` call still ends the city at once, because it has not drawn anything yet to count.** | Requirement 23: a city's server being slow on one row should not throw away the other 99. A failed space read means there is no city to measure yet, so there is nothing to count a failure against. |
| 15 | **The Matched_Result carries a diagnostic block (candidate count, kept count, unconfirmed count, and each candidate's Row_Id, Row_Verdict and address text) for the accuracy command only. `lookup` drops this block before returning an Answer.** | Requirement 24.14, 25: the wrong-record line needs to say why a row was kept or dropped, in fixed words, without a second row-against-address comparison and without ever touching the Answer shape (C27). |
| 16 | **`queryRowAt` sends a Socrata draw through the same two steps `queryAddressAt` already uses: an id-only request at the drawn position (`addressAtUrl`/`readAddressAt`), then one more request for the whole row by that id (a new `rowByIdUrl`-shaped request built with the accuracy fields, read by `readRowAt`). ArcGIS and CKAN keep their single `rowAtUrl` request, since their row id is already their one request's own sort key or join key.** | Requirement 27: Socrata's current `rowAtUrl` selects every accuracy field at a deep `$offset`, which is the exact cost `queryAddressAt`'s own two-step read exists to avoid (see the comment on `addressAtUrl` in `src/dialects/socrata.ts`: "at a deep offset that is several times faster than selecting the address"). ArcGIS's `resultOffset` and CKAN's `WHERE l."_id" = <position>` already read by the row's own id or an equivalent single-pass position, so a second request would add a call with no cost it avoids. |
| 17 | **A city that does not finish prints its Draws_Failed_Lines before its `error: <reason>` line, in the same words a finished city uses.** | Requirement 28: the reasons for a city's failed draws must be visible from one run, even when the run did not finish; printing them before the `error:` line keeps the `error:` line as the last line for that city, so a reader can still tell at a glance where a city's output ends. |

### Notes for the owner

- The 0.7.0 code already has `confirmCandidates`, `unconfirmedIsMoreSevere`, `runPool`, `selectIndices`, `queryAddressAt` and `sampleInput`. This design reuses every one of them unchanged; only `confirmCandidates`'s per-row body moves into the new `rowPasses` so it can be called a second way.
- `matchAddress` returns the same `LookupResult` shape as today's non-answers, plus the new `Choices_Result` and the new `Matched_Result`. `lookup`'s own return type (`Answer | NonAnswer`) does not change, because `lookup` turns a `Matched_Result` into an `Answer` before returning.
- `matchAddress` now also returns the `Confirm_Result`. A building typed the way a person types it often differs from the Geocoder's line (case and commas do not matter, a missing direction or suffix does). Tests and the proof command that typed a building and expected an answer now type the Geocoder's line or go through the `Confirm_Result` (Requirement 22.9).
- The accuracy command never writes an address, a Row_Id or a raw value anywhere. Every number in its report is a count or a time in milliseconds.
- The accuracy reference numbers are not predicted here. The command measures the real sources and the report states what it found. A city that fails is reported with its counts, never tuned.

## CKAN row identity (Requirement 2.2, 2.3)

Pittsburgh's spec names two CKAN tables: the lead table (`spec.resource`, alias `l`, columns `public_status`, `private_status`, `parcel_id`) and the address table (`spec.addressTable.resource`, alias `a`, columns `PROPERTYADDRESS`, `PROPERTYHOUSENUM`, `PROPERTYZIP`, `PARID`). The join is `a JOIN l ON l."parcel_id" = a."PARID"`. The sample's range read already uses `l."_id"` (`src/dialects/ckan.ts`, `rangeUrl`, `readRange`), because the lead table's `_id` runs without gaps and the sample draws against that range.

The Row_Id that identifies a sampled record is **the lead table's `_id`, written `l."_id"`**. Three reasons:

1. The accuracy command draws a `Sample_Id` from the lead table's `_id` range (`querySampleSpace`, `queryAddressAt`), so the row it drew is identified, from the start, by a lead-table `_id`. For the Matcher's Kept_Rows to prove "the matcher found the very record that was drawn," the candidate query's Row_Id has to be the same column the draw used.
2. Pittsburgh's class values (`public_status`, `private_status`) live in the lead table. A parcel's lead-table row is the record whose class the classifier reads; the address table only supplies the street address and ZIP used to build the candidate filter and the Geocoder text. Identifying the match by the address table's `_id` would tie the Row_Id to a table that holds no class, which is the wrong record to compare against for class agreement (Requirement 5.8).
3. A `PARID` can, in principle, join to more than one address-table row over time (a resubdivided parcel), but each lead-table row is one service-line record with one class pair. The lead table's `_id` names the one record the sample measured.

For ArcGIS the Row_Id is `OBJECTID` (already the sort key, `src/dialects/arcgis.ts`, `OBJECT_ID_FIELD`). For Socrata it is `:id` (already used as the sort key in the two-step sample read, `src/dialects/socrata.ts`, `ROW_ID_FIELD`). For CKAN it is `l."_id"`.

## The draw read: one request or two, by dialect (Requirement 27)

`queryRowAt` (`src/feed.ts`) reads one drawn row for the accuracy command. Today it always builds one request from `dialect.rowAtUrl(spec, position, where, fields)` and reads it with `dialect.readRowAt`. For ArcGIS this is a `resultOffset`/`resultRecordCount: '1'` read that also asks for `OBJECTID` in `outFields` (`src/dialects/arcgis.ts`, `rowAtUrl`). For CKAN it is a `WHERE l."_id" = <position>` read that also selects `l."_id" AS _id` (`src/dialects/ckan.ts`, `rowAtUrl`). Both already locate the row by the same value their one request already carries, so one request is enough.

For Socrata, `rowAtUrl` today selects every accuracy field plus `:id` at `$offset=<position>` (`src/dialects/socrata.ts`, `rowAtUrl`). That is the same deep-offset shape the file's own comment on `addressAtUrl` warns against: selecting only the id at a deep offset is, in the author's own words, "several times faster than selecting the address", because Socrata's query planner can satisfy an id-only `$order`/`$offset`/`$limit` from an index without touching every other column of the skipped rows. `queryAddressAt` already avoids this cost for the sample command, by reading the id alone first (`addressAtUrl`/`readAddressAt`) and the address second (`addressByIdUrl`/`readAddressById`, a `$where` lookup by that exact id). The draw read for Socrata now follows the same shape:

```text
queryRowAt(spec, index, deps, space) for a Two_Step_Dialect (Socrata):
  where = buildSampleWhere(spec, filterStyleFor(spec)); if null: { kind: 'error' }
  position = samplePosition(dialect, index, space); if null: { kind: 'error' }
  idReply = readJson(spec, 'address', dialect.addressAtUrl(spec, position, where), deps)   // Id_Step, unchanged from queryAddressAt
  if !idReply.ok: { kind: 'failed', reason: drawFailureReason(idReply.reason) }
  first = dialect.readAddressAt(spec, idReply.value)
  if first.kind !== 'row-id': map first.kind to a RowAtOutcome (none/unresolved/failed, bad-shape when the row carries no usable id)
  rowReply = readJson(spec, 'address', dialect.rowByIdUrl(spec, idOf(first.quoted), fields), deps)   // Row_Step, the same request queryRowById makes
  if !rowReply.ok: { kind: 'failed', reason: drawFailureReason(rowReply.reason) }
  return dialect.readRowAt(rowReply.value, fields)
```

`first.quoted` already carries the id Socrata's `quoteRowId` accepted; the Row_Step reuses `rowByIdUrl`, the same URL builder `queryRowById` already calls, so the Id_Step and the Row_Step are each exactly the request some other function in this package already makes today, not a new request shape. No request in this path selects every accuracy field at an offset: the Id_Step's `$select` is `:id` alone (unchanged), and the Row_Step's `$where` names one id. `queryAddressAt` itself is unchanged, since it already has this shape; `queryRowAt`'s own `where`, `samplePosition` and timeout/size-cap/row-limit handling (`readJson(spec, 'address', ..., deps)`, the same request kind and the same `timeoutFor(spec, 'address')` as every other draw request) stay as they are for every dialect (Requirement 27.5, C21).

For ArcGIS and CKAN, `queryRowAt` keeps calling `dialect.rowAtUrl` once, exactly as it does today; no second request is added for either (Requirement 27.4). This keeps each dialect's request count exactly what it is today except for Socrata's draw, and leaves `queryAddressAt` and the sample command wholly unchanged (Requirement 27.10).

A failure of either step is one Draw_Failure under the reason `drawFailureReason` already gives it (`timeout`, `transport-limit`, `feed-error` or `bad-shape`), the same mapping `queryRowAt` already applies to its one request today (Requirement 27.6). An Id_Step reply whose row carries no usable id (Socrata's own `readAddressAt` returns `unconfirmed` rather than `row-id` for exactly this case) ends the draw with `bad-shape` and sends no Row_Step request (Requirement 27.7); a Row_Step reply with no row (`readRowAt`'s own `{ kind: 'none' }` or `{ kind: 'unresolved' }` branch for a missing or idless row) also ends the draw with `bad-shape` (Requirement 27.8). Both steps return the same `RowAtOutcome` shape `queryRowAt` already returns for every dialect, so the Outcome rules of Requirement 5 read this row exactly as they read any other dialect's one-request row (Requirement 27.9).

## Architecture

```mermaid
flowchart TD
  geo["geocode.ts: geocode"] --> match["lookup.ts: matchAddress"]
  match --> same["address.ts: sameLine"]
  match --> where["where.ts: buildCandidateWhere"]
  match --> feed["feed.ts: queryCandidates (requests the Row_Id too)"]
  feed --> dialects["dialects/*: candidateUrl, readCandidates write __rowId"]
  match --> confirm["confirm.ts: rowPasses, confirmCandidates, unconfirmedIsMoreSevere"]
  confirm --> geo
  match -->|Matched_Result| lookup["lookup.ts: lookup"]
  match -->|Choices_Result or other Non_Answer| lookup
  lookup --> answer["answer.ts: buildAnswer"]
  lookup --> asof["asof.ts: layerEditAsOf"]

  accuracy["scripts/accuracy.ts: main"] --> resolveSource["scripts/resolveSource.ts"]
  accuracy --> space["feed.ts: querySampleSpace, queryRowAt (the draw, two steps for Socrata)"]
  accuracy --> match
  accuracy --> pick["Visitor_Pick: geocode each Choice, confirm.ts: rowPasses"]
  pick --> geo
  accuracy --> classifyDirect["classify.ts: classifyRecord (Own_Class)"]
  accuracy --> answerForClass["answer.ts: buildAnswer (class of the Matched_Result)"]
  accuracy --> shapes["Address_Shape rules, Near_Miss_Forms"]
  accuracy --> wrongline["feed.ts: queryRowById (one extra read, Wrong_Record only)"]
  accuracy --> write["docs/accuracy.md, docs/accuracy.json"]
```

Dependency rules that already hold and stay: `net.ts` is the only file that calls `fetch`. `feed.ts` and `geocode.ts` are the only files that call `guardedJson`. `lookup.ts`, `confirm.ts` and `answer.ts` contain no `Date`. `asof.ts` is the only file that makes a `Date`. `src/` does not import `node:fs`. `classify.ts` is the only reader of class values. New rule: `scripts/accuracy.ts` never calls `classify(` or `classifyRecord(` for anything but the row it itself drew (the Own_Class), and never builds a class for a Kept_Row by any path other than `buildAnswer`.

### Matcher flow

```mermaid
sequenceDiagram
  participant M as matchAddress
  participant G as geocode
  participant W as where
  participant F as feed
  participant C as confirm
  M->>M: assertValidSpec, typed text length check
  M->>G: typed address
  alt zero matches
    G-->>M: address-not-found
  else two or more matches
    G-->>M: Choices_Result, deduped matchedAddress strings, capped at 10
  else one match, sameLine(typed, matchedAddress) is false
    G-->>M: Confirm_Result, one string, no candidate query
  else one match, sameLine is true
    G-->>M: visitor match
    M->>W: buildCandidateWhere(spec, home, filterStyleFor(spec))
    alt quoting refuses a value
      W-->>M: no-exact-match, no request
    else
      W-->>M: where text
      M->>F: queryCandidates (fields include the Row_Id column)
      F-->>M: rows with __rowId, or incomplete, or failed
      M->>C: confirmCandidates (checkTown, checkZip, rowPasses per row)
      C-->>M: kept, unconfirmed
      alt no kept rows
        M-->>M: no-exact-match
      else unconfirmed row reads more severe
        M-->>M: could-not-confirm-unique-match
      else
        M-->>M: Matched_Result { matchedAddress, kept, diagnostics }
      end
    end
  end
```

`lookup` calls `matchAddress`, and on a `Matched_Result` calls `buildAnswer(spec, matchedAddress, kept)` and, for a `layer-edit` spec, replaces `asOf` with the layer read, exactly as it does today. On any other result it returns that result unchanged. `lookup` makes no Geocoder, Feed or `confirmCandidates` call of its own; every one of those calls happens inside `matchAddress`.

### Accuracy flow (one drawn row)

```mermaid
sequenceDiagram
  participant A as accuracy.ts
  participant F as feed.ts
  participant M as matchAddress
  participant P as Visitor_Pick
  A->>F: queryRowAt (draws a row by Sample_Id, reads its own address, ZIP, Row_Id, class fields; Socrata reads the id first, then the row)
  A->>A: classifyRecord(row, spec) -> Own_Class
  alt no usable address
    A->>A: Outcome: unresolved
  else
    A->>M: matchAddress(spec, sampleInput(spec, row))
    alt Matched_Result (the typed text was already the Geocoder's line)
      A->>A: Same_Record if kept Row_Id includes the drawn Row_Id, else Wrong_Record
      A->>A: Same_Record: compare class of buildAnswer(kept) with Own_Class
    else Choices_Result or Confirm_Result
      A->>A: count started as more-than-one-address or started as confirm-address
      A->>P: geocode each Choice (one for a Confirm_Result), rowPasses(drawn row, Choice's town/zip, visitor address)
      alt exactly one Choice kept
        P->>M: matchAddress(spec, that Choice)
        alt Matched_Result
          A->>A: Same_Record or Wrong_Record, as above
        else Choices_Result or Confirm_Result again
          A->>A: Outcome: that state, no second pick
        end
      else zero or more than one Choice kept
        A->>A: Outcome: visitor-could-not-pick
      end
    else other Non_Answer
      A->>A: Outcome: that state
    end
  end
  A->>A: Same_Record with fewer than 10 near-miss-checked rows so far: build and look up up to five Near_Miss_Forms
```

## Components and Interfaces

### `src/lookup.ts`

```ts
export interface CandidateDiagnostic {
  rowId: string;
  verdict: RowVerdict;
  addressText: string;
}

export interface MatchDiagnostics {
  candidateCount: number;
  keptCount: number;
  unconfirmedCount: number;
  candidates: readonly CandidateDiagnostic[];
}

export type MatchResult =
  | { state: 'matched'; matchedAddress: string; kept: readonly FeedRow[]; diagnostics: MatchDiagnostics }
  | NonAnswer;        // includes the new Choices_Result

export async function matchAddress(spec: SourceSpec, typedAddress: unknown, deps: Deps = {}): Promise<MatchResult>;
export async function lookup(spec: SourceSpec, typedAddress: unknown, deps: Deps = {}): Promise<LookupResult>;
```

`diagnostics` exists for the accuracy command alone (Requirement 24.14). `lookup` builds its `Answer` from `matchedAddress` and `kept` only and never copies `diagnostics` onto it, so the Answer's shape is exactly as before (Requirement 2.7, C27). `candidates` holds one entry per candidate row the Feed returned, in the order `confirmCandidates` saw them, each carrying that row's own Row_Id (`rowIdOf(row)`), the Row_Verdict `rowPasses` gave it, and its own address text (`rowAddress(spec, row)`); `candidateCount`, `keptCount` and `unconfirmedCount` are plain counts over that list. None of this is new network cost: every value in `diagnostics` is already computed while `confirmCandidates` runs, just not discarded afterward.

```text
matchAddress(spec, typedAddress, deps):
  try:
    assertValidSpec(spec)
    if typedAddress is not a string, or trims to "" or is over 100 characters: address-not-found
    geo = geocode(typedAddress, deps)
    if !geo.ok: source-unavailable
    if geo.matches.length === 0: address-not-found
    if geo.matches.length > 1: choicesResult(geo.matches)        // no candidate request, see below
    visitor = geo.matches[0]
    if visitor.matchedAddress is not usable text: source-unavailable   (guards a Choice-like malformed match)
    if !sameLine(typedAddress, visitor.matchedAddress): confirmResult(visitor.matchedAddress)   // no candidate request
    home = splitMatched(visitor); if null: source-unavailable
    where = buildCandidateWhere(spec, home, filterStyleFor(spec)); if null: no-exact-match
    feed = queryCandidates(spec, where, deps, readFeedReply)
    if feed.kind is failed or error: source-unavailable
    if feed.kind is incomplete: could-not-confirm-unique-match
    if feed.rows.length === 0: no-exact-match
    confirmed = confirmCandidates(spec, home, visitor.matchedAddress, feed.rows, deps)
    if confirmed === 'failed': source-unavailable
    diagnostics = buildMatchDiagnostics(feed.rows, confirmed)   // one entry per candidate row: rowIdOf, verdict, rowAddress
    if confirmed.kept.length === 0: no-exact-match
    if unconfirmedIsMoreSevere(spec, confirmed): could-not-confirm-unique-match
    return { state: 'matched', matchedAddress: visitor.matchedAddress, kept: confirmed.kept, diagnostics }
  catch:
    return source-unavailable

lookup(spec, typedAddress, deps):
  result = matchAddress(spec, typedAddress, deps)
  if result.state !== 'matched': return result
  answer = buildAnswer(spec, result.matchedAddress, result.kept)   // result.diagnostics is not read here or copied onto answer
  if spec.asOf.kind !== 'layer-edit': return answer
  return { ...answer, asOf: await layerEditAsOf(spec, deps) }
```

Against the frozen 0.7.0 `lookup`, the rule is split in two (Requirement 1.8). For a typed text with one Geocoder match where `sameLine` is true, `lookup` returns the same state as `matchAddress` and an Answer deeply equal to the 0.7.0 Answer for the same replies. For a typed text with one Geocoder match where `sameLine` is false, `lookup` returns the Confirm_Result, where 0.7.0 would have answered. The frozen 0.7.0 oracle stays in the test suite for the first case only. It is not compared with a corrected-address case, because the two are meant to differ there.

`matchAddress` never calls `layerEditAsOf`, matching Requirement 1.9: the layer read happens only when an Answer is being built, which is `lookup`'s job alone. The outer `try`/`catch` in `matchAddress` plays the same role the current `lookup`'s `catch` plays, so a thrown error from any step, including a thrown error from `assertValidSpec`, still ends in `source-unavailable` (Requirement 1.7). `lookup`'s own body wraps `buildAnswer` and the layer read in its own `try`, preserving the 0.7.0 guarantee that a thrown `buildAnswer` error becomes `source-unavailable`.

#### Choices_Result construction

```text
choicesResult(matches):
  texts = []
  for m in matches:
    if typeof m.matchedAddress !== 'string' or m.matchedAddress === '': return source-unavailable
    texts.push(m.matchedAddress)
  deduped = texts in order, exact-string duplicates removed
  if deduped.length > 10: return { state: 'more-than-one-address', choices: deduped.slice(0, 10), choicesCut: true }
  return { state: 'more-than-one-address', choices: deduped }
```

#### Confirm_Result construction and `sameLine`

```ts
// src/address.ts
export function sameLine(typed: string, matched: string): boolean;
```

```text
sameLine(typed, matched):
  fold(text) = asciiUpper(text), then every ',' becomes ' ', then each run of white space becomes one ' ', then trim
  return fold(typed) === fold(matched)

confirmResult(matchedAddress):
  return { state: 'confirm-address', choices: [matchedAddress] }
```

`sameLine` applies those four steps and no others (Requirement 18.2, 18.3). It holds no table of street types, directions or abbreviations, and it never strips a letter after the house number. `asciiUpper` is the existing normalizer helper in `address.ts`, so the package still has one upper-casing rule (C8). Three examples from Requirement 22.1: "1500 Marilla St, Dallas, TX 75201" and "1500 MARILLA ST, DALLAS, TX, 75201" are the same line. "1500 N Marilla St" and "1500 MARILLA ST" are not. "10A W 14th Ave" and "10 W 14TH AVE" are not.

The check runs after the match count check and before any `where` is built. This order matters: a single match with a different line sends no candidate query, so no Feed request is made for an address the visitor did not name (Requirement 18.4, C11). The Confirm_Result holds the Geocoder's `matchedAddress` as it came, one string, with no class, record, coordinate or id (Requirement 18.9, 18.10). When the visitor types that line back, `sameLine` is true against the Geocoder's reply to it, and the Matcher goes on as for any typed address (Requirement 18.7). If the Geocoder answers the confirmed line with yet another single line, `sameLine` is false again and the Matcher returns a new Confirm_Result with that line (Requirement 18.8). A single match with no `matchedAddress` text is `source-unavailable` (Requirement 18.12), checked before `sameLine` so `sameLine` never receives a non-string.

For a single Geocoder match, the Matcher returns exactly one of: a Matched_Result (only when `sameLine` is true), the Confirm_Result, or a Non_Answer from a later step (Requirement 18.14).

The state name stays `more-than-one-address`, the same `NonAnswerState` value Lookup already returns today for this case (Requirement 1.4, 1.8: the Matcher returns the same state that Lookup returns today for the same replies). Only the shape grows, from `{ state }` to `{ state, choices, choicesCut? }`. No candidate query, Feed call or `confirmCandidates` call ever runs when the Geocoder returns more than one match (Requirement 3.1).

### `src/types.ts`

```ts
export type NonAnswerState =
  | 'address-not-found'
  | 'more-than-one-address'
  | 'confirm-address'
  | 'no-exact-match'
  | 'could-not-confirm-unique-match'
  | 'source-unavailable';

export type NonAnswer =
  | { readonly state: 'more-than-one-address'; readonly choices: readonly string[]; readonly choicesCut?: true }
  | { readonly state: 'confirm-address'; readonly choices: readonly [string] }
  | { readonly state: Exclude<NonAnswerState, 'more-than-one-address' | 'confirm-address'> };
```

Every Non_Answer other than the Choices_Result and the Confirm_Result keeps exactly the one property `state` (Requirement 3.7, C3). The Confirm_Result has exactly `state` and `choices`, with one string, and never `choicesCut` (Requirement 18.9). `confirm-address` is also added to the sample's state list in `src/sample.ts` (the list that names every state `lookup` can return, with its zero-filled count table), so the sample counts it and prints it like the other states (Requirement 3.12). `choicesCut` is present and `true` only when the list was cut, and absent otherwise (Requirement 3.3, 3.4): the object is built either with or without the key, never with `choicesCut: false`.

### `src/feed.ts` and the dialect files: the Row_Id

```ts
// feed.ts
export const ROW_ID_PROPERTY = '__rowId';   // a plain string property carrying the Row_Id as text

function candidateFields(spec: SourceSpec): string[] { /* unchanged: address, declared parts, date field, city, zip, house number */ }
```

The Row_Id is not a "field" in `candidateFields`'s sense: it is not requested through `outFields`/`$select`, because it is already the sort key the request uses (`orderByFields`/`$order`) or, for CKAN, a lead-table column selected directly. Each dialect's `readCandidates` writes `ROW_ID_PROPERTY` onto every row it returns, as plain text:

```text
arcgis.readCandidates(body, fields, limit):
  (unchanged row/shape checks)
  for each attributes row:
    id = row[OBJECT_ID_FIELD]   // OBJECTID is already requested? No: see below
    if id is not a non-negative whole number: failed source-unavailable (the whole reply, not just that row)
    row[ROW_ID_PROPERTY] = String(id)
```

ArcGIS's `candidateUrl` already sets `outFields` to the declared field list and does not include `OBJECTID`. This design adds `OBJECTID` to the requested `outFields` for the candidate query only (not the grouped or sample queries, which do not need it), so the reply carries it. `readCandidates` then reads `attributes.OBJECTID`, checks it is a non-negative whole number, and writes `row[ROW_ID_PROPERTY] = String(attributes.OBJECTID)`, then leaves it there: `OBJECTID` is not among `candidateFields`, so callers that only read declared fields (`classifyRecord`, `buildAnswer`) never read it.

```text
socrata.readCandidates(body, fields, limit):
  (unchanged)
  for each row:
    id = row[':id']   // ':id' is requested in candidateUrl's $select alongside the declared fields
    if id is not a non-empty string: failed source-unavailable
    row[ROW_ID_PROPERTY] = id

ckan.readCandidates(body, fields, limit):
  (unchanged)
  for each record:
    id = record['_id']   // 'l._id' is requested in candidateUrl's SELECT list, aliased plainly as _id
    if id is not a non-negative whole number: failed source-unavailable
    row[ROW_ID_PROPERTY] = String(id)
```

Socrata's candidate `$select` gains `:id` (a system column, already legal to select; `:id` is never a user-declared field name because `IDENTIFIER` requires a first letter and forbids `:`). CKAN's candidate `SELECT` gains `l."_id" AS _id`, selected from the lead table regardless of whether `addressTable` is declared, because the Row_Id is always the lead table's own `_id` (see "CKAN row identity" above); the result column is named plainly `_id` so the reader can find it without knowing the table alias.

Any candidate reply missing a usable Row_Id on any returned row makes the whole candidate query fail with `source-unavailable` (Requirement 2.5): `readCandidates` returns `{ kind: 'failed', reason: 'bad-shape' }` (mapped by `matchAddress` to `source-unavailable`, the same path a malformed reply already takes) rather than returning rows with a missing id. This guarantees a `Matched_Result` can never hold a `Kept_Row` without a Row_Id (Requirement 2.6), because every row that reaches `confirmCandidates`, and therefore every `Kept_Row`, already carries one.

`FeedRow` stays `Readonly<Record<string, unknown>>`; `ROW_ID_PROPERTY` is just another key on it, never read by `declaredParts`, `classifyRecord`, `rowAddress` or `buildAnswer`, all of which read only the spec's own declared field names. `Answer`'s shape in `src/types.ts` is unchanged: no new property (Requirement 2.7).

A helper, exported from `feed.ts` for the accuracy command and its tests:

```ts
export function rowIdOf(row: FeedRow): string | undefined;   // row[ROW_ID_PROPERTY] if it is a string, else undefined
```

### `src/confirm.ts`: `rowPasses`, shared by `confirmCandidates` and the Visitor_Pick

```ts
export interface RowTestInput {
  townCheck: TownCheck;
  zipCheck: ZipCheck;
  address: string | null;
}

export type RowVerdict =
  | 'keep'
  | 'drop-town-differs'
  | 'drop-zip-differs'
  | 'drop-geocodes-elsewhere'
  | 'unconfirmed-town-unusable'
  | 'unconfirmed-zip-unusable'
  | 'unconfirmed-address-unusable'
  | 'unconfirmed-geocoder-matches-not-one';

// The one row-against-address comparison in the package (Requirement 6.9, 24.12, C8).
// Names the reason it kept, dropped or could not confirm the row, so a later caller
// (the accuracy command's wrong-record line) can explain a result in fixed words with
// no second comparison.
export async function rowPasses(
  spec: SourceSpec,
  row: FeedRow,
  home: { town: string; zip: string },
  targetMatchedAddress: string,
  deps: Deps,
): Promise<RowVerdict>;
```

```text
rowPasses(spec, row, home, targetMatchedAddress, deps):
  townCheck = checkTown(spec, row, home.town)
  if townCheck === 'differs': return 'drop-town-differs'
  zipCheck = checkZip(spec, row, home.zip)
  if zipCheck === 'differs': return 'drop-zip-differs'
  if townCheck === 'unusable': return 'unconfirmed-town-unusable'
  if zipCheck === 'unusable': return 'unconfirmed-zip-unusable'
  address = rowAddress(spec, row)
  if address === null: return 'unconfirmed-address-unusable'
  reply = geocode(rowQuery(spec, address, home.zip), deps)
  if !reply.ok: throw (confirmCandidates maps this to its existing 'failed' outcome)
  if reply.matches.length !== 1: return 'unconfirmed-geocoder-matches-not-one'
  return reply.matches[0].matchedAddress === targetMatchedAddress ? 'keep' : 'drop-geocodes-elsewhere'
```

Each of the eight Row_Verdict words corresponds to exactly one return point (Requirement 24.1 to 24.9). `confirmCandidates` maps `keep` to keep, every `unconfirmed-` word to unconfirmed, and every `drop-` word to drop (Requirement 24.10):

```text
toConfirmResult(verdict):
  if verdict === 'keep': return 'keep'
  if verdict starts with 'unconfirmed-': return 'unconfirmed'
  return 'drop'   // verdict starts with 'drop-'
```

`confirmCandidates` becomes a thin wrapper over `rowPasses` and `toConfirmResult`, run through the existing `runPool` fan-out with the existing five-way concurrency limit and the existing stop-on-failure rule: a geocode failure still aborts the whole confirmation (mapped to `'failed'`), as in 0.7.0. The visible behavior of `confirmCandidates` (which rows end up `kept` vs `unconfirmed` vs dropped, for the same spec, home and rows) is identical to 0.7.0 (Requirement 6.1, 24.10), because `rowPasses`'s body is exactly `confirmCandidates`'s current per-row body, moved, named and split into eight named outcomes instead of three. A Row_Verdict word never appears in an Answer, a Non_Answer or any response (Requirement 24.13, C3, C27); it is read only by `confirmCandidates`'s own mapping and by the accuracy command's diagnostic block below.

`confirmCandidates`'s internal result, before it is reduced to `kept`/`unconfirmed`/`drop` lists, already holds each row's own Row_Verdict (it has to, in order to sort rows into those lists). `confirmCandidates` keeps that per-row verdict list alongside its existing return value, so `matchAddress`'s `buildMatchDiagnostics` step can read it without calling `rowPasses` a second time for any row.

The Visitor_Pick (in `scripts/accuracy.ts`) calls `rowPasses` once per Choice, passing:

- `row`: the Sampled_Row itself (the one already drawn and held in memory for this iteration).
- `home`: `{ town, zip }` read from that one Choice's own Geocoder match, via `splitMatched` on the result of `geocode(choiceText, deps)` (see next section). Not the visitor's own town and ZIP, because there is no visitor; the Choice stands in for one.
- `targetMatchedAddress`: that same Choice's own `matchedAddress` text (which, since the Geocoder returned exactly one match for the Choice text, is normally that Choice text itself, possibly re-normalized by the Geocoder).

A Choice is kept when `rowPasses` returns the Row_Verdict `keep` (Requirement 6.11), the same test the Visitor_Pick already names "the Sampled_Row passes" elsewhere in this design.

### Visitor_Pick: reading a Choice's town and ZIP

```ts
// scripts/accuracy.ts (not exported from src/, since it is specific to the accuracy flow)
async function choiceLocality(
  choiceText: string,
  deps: Deps,
): Promise<{ town: string; zip: string } | 'could-not-pick'>;
```

```text
choiceLocality(choiceText, deps):
  reply = geocode(choiceText, deps)
  if !reply.ok or reply.matches.length !== 1: return 'could-not-pick'
  home = splitMatched(reply.matches[0])
  if home === null: return 'could-not-pick'
  return { town: home.town, zip: home.zip }
```

This is one extra Geocoder call per Choice, at most 10 per drawn row that produced a Choices_Result (Requirement 6.2 bound). `splitMatched` already derives `town` and `zip` from a Geocoder match's own `addressComponents`, the exact same derivation used for a real visitor's typed address; using it here means the Visitor_Pick reads a Choice's locality by the same rule a visitor's own address is read, not a new rule (Requirement 6.3, decided here: the design decides how the Visitor_Pick obtains each Choice's town and ZIP). If `spec.cityField` is undeclared and `spec.zipField` is undeclared, `checkTown` and `checkZip` both return `'not-declared'` for every row regardless of `home`, so `rowPasses` would resolve on the address-geocode step alone; Requirement 6.4 asks for `visitor-could-not-pick` in that case regardless, so the accuracy command checks `spec.zipField === undefined && spec.locality.city === undefined` up front and short-circuits to `visitor-could-not-pick` before calling `choiceLocality` at all, making no extra Geocoder call for a spec that could never resolve a Choice.

If `choiceLocality` returns `'could-not-pick'` for a given Choice (the Geocoder now finds zero or more than one match for a string it itself produced, or a malformed match), that Choice is treated as not kept, consistent with "the Choices for which the Sampled_Row passes" (Requirement 6.2): a Choice whose own locality cannot be read cannot be tested, so it cannot pass.

**Call bound (C21):** for one drawn row whose first Matcher call returns a Choices_Result with `c` choices (`c` at most 10), the Visitor_Pick makes at most `c` extra Geocoder calls (one `choiceLocality` call per Choice) plus, for each Choice, one `rowPasses` call which may make one more Geocoder call (for the row's own address), but only when the Choice's locality resolved and the town/zip checks did not already drop or mark it unconfirmed. So the worst case is `c` (`choiceLocality`) plus `c` (`rowPasses`'s own geocode), at most 20 Geocoder calls total, each on the existing 10-second timeout, run one at a time as the accuracy command already runs every other step (Requirement 6.5, 6.6, 6.8: one at a time, like the sample). If exactly one Choice is kept, one more `matchAddress` call follows (Requirement 6.5), which is the same cost as any other drawn row's lookup. This bound is independent of the city's data size and is the same for every drawn row, so it cannot grow the per-row budget as a city's catalog grows.

### `scripts/accuracy.ts` (new)

```ts
export interface Io { out: (line: string) => void; err: (line: string) => void; }

export type Outcome =
  | 'unresolved'
  | 'same-record'
  | 'wrong-record'
  | NonAnswerState            // includes 'more-than-one-address' for an unresolved Choices_Result
  | 'visitor-could-not-pick';

export type ClassComparison = 'same' | 'more-severe' | 'less-severe';
export type AddressShape =
  | 'number-missing-or-zero'
  | 'number-range'
  | 'fraction'
  | 'letter-after-number'
  | 'unit-word'
  | 'none-of-these';

export type DrawFailureReason = 'timeout' | 'transport-limit' | 'feed-error' | 'bad-shape';
export type Route = 'direct' | 'confirmed' | 'picked';

export interface CityCounts {
  key: string;
  drawn: number;
  unresolved: number;
  answered: number;            // same-record + wrong-record
  sameRecord: number;
  wrongRecord: number;
  classSame: number;
  classMoreSevere: number;
  classMoreSevereMultiRecord: number;
  classLessSevere: number;
  nonAnswerCounts: Record<NonAnswerState, number>;
  visitorCouldNotPick: number;
  refusalShapes: Record<AddressShape, number>;
  choicesZipOrTownOnly: number;
  choicesStreetDiffer: number;
  startedAsConfirmAddress: number;
  startedAsMoreThanOneAddress: number;
  nearMissTried: number;
  nearMissMatched: number;
  nearMissShownForConfirmation: number;
  drawFailures: Record<DrawFailureReason, number>;
  drawFailuresTotal: number;
  wrongRecordByRoute: Record<Route, number>;
  wrongRecordByDrawnVerdict: Record<RowVerdict | 'not-a-candidate', number>;
  medianMs: number;
  finished: boolean;
  verdict: 'pass' | 'fail';
  failReason?: 'wrong-record' | 'less-severe' | 'near-miss-matched' | 'more-severe-one-record';
}

export async function runAccuracy(spec: SourceSpec, count: number, deps: Deps, onProgress?: (n: number) => void): Promise<CityCounts>;
export async function main(argv: readonly string[], io: Io, deps?: Deps): Promise<number>;
```

```text
main(argv, io, deps):
  usage = "usage: npm run accuracy -w @aavi/sources -- [<source>] <count 1-100>"
        + "       npm run accuracy -w @aavi/sources -- --all <count 1-100> [--write]"
```

The two accepted forms, matching Requirement 4.1 exactly:

```text
npm run accuracy -- <key> <count>
npm run accuracy -- --all <count> [--write]
```

```text
main(argv, io, deps):
  if argv[0] === '--all':
    if argv.length < 2 or argv.length > 3 or (argv.length === 3 and argv[2] !== '--write'):
      usage error, exit 2
    count = parseCount(argv[1]); if null: usage error, exit 2
    write = argv.length === 3
    results = []
    for [key, spec] of specs (Registry order):
      results.push(await runCityOrError(key, spec, count, deps, io))
    print each city's report, then the total line and the total verdict
    if write and every city finished: write docs/accuracy.md and docs/accuracy.json
    exit 0 if every city passed, else 1
  else:
    if argv.length < 1 or argv.length > 2: usage error, exit 2
    key = argv.length === 2 ? argv[0] : undefined
    countArg = argv.length === 2 ? argv[1] : argv[0]
    count = parseCount(countArg); if null: usage error, exit 2
    spec = resolveSource(key); if 'unknown-source': print error: unknown-source, exit 1, no network call
    result = await runCityOrError(key ?? spec.key, spec, count, deps, io)
    print that city's report
    exit 0 if it passed, else 1
```

`--write` without `--all` is a usage error (Requirement 4.6), caught by the single-source branch never recognizing a third argument. `parseCount` is the existing function from `src/sample.ts` (1 to 100, plain decimal only), reused without change (Requirement 4.4).

`runCityOrError` wraps `runAccuracy` so that a draw failure (a Feed error while reading the sample space or a row, or too many Draw_Failures) is reported as `error: <reason>` and that city counted as not finished (Requirement 4.10), without raising past `main`. Before that `error: <reason>` line, `runCityOrError` prints that city's Draws_Failed_Lines: `draws failed: <total>` and one `draws failed <reason>: <n>` line for each reason that occurred, counting `0` for every reason that did not, in the same words a finished city's report uses (Requirement 28.2, 28.3). No other line for that city is printed after its `error:` line (Requirement 28.6). In an `--all` run the city's line is `<key> error: <reason>`, with the city key and the fixed reason kind only, so the reader can tell which city did not finish (Requirement 19.11, 28.1). No other counts are printed for that city, and `--write` then writes nothing (Requirement 10.5, 28.7).

#### The per-row accuracy sequence

```text
runAccuracy(spec, count, deps, onProgress):
  where = buildSampleWhere(spec, filterStyleFor(spec)); if null: throw AccuracyError('bad-spec')
  space = querySampleSpace(spec, deps)
  if space is a failure: throw AccuracyError(space.reason)   // ends the city at once, nothing drawn yet to count (Requirement 23.7)
  indices = selectIndices(space.size, count, deps.randomInt ?? cryptoRandomInt)
  counts = fresh CityCounts for spec.key, drawFailures all zero
  cap = max(3, ceil(count * 0.10))                            // Failed_Draw_Cap
  elapsed = []
  nearMissChecked = 0
  for index in indices:
    row = queryRowAt(spec, index, deps, space)
    if row.kind is 'none': continue          // layer shrank, as in sample.ts; not a Draw_Failure, not counted in drawn
    if row.kind is 'error' or row.kind is 'failed':
      reason = row.kind is 'failed' ? row.reason : 'feed-error'
      counts.drawFailures[reason] += 1
      counts.drawFailuresTotal += 1
      if counts.drawFailuresTotal > cap:
        print 'error: too-many-failed-draws'
        return counts marked not finished             // stop drawing, Requirement 23.5
      continue                                          // go on to the next draw, Requirement 23.2
    counts.drawn += 1
    if row.kind is 'unresolved': counts.unresolved += 1; continue
    ownRow = row.row   // Row_Id, own address, own ZIP (when declared) and every field classifyRecord reads, from queryRowAt
    ownClass = classifyRecord(ownRow, spec).overall
    typed = sampleInput(spec, { address: ownRow.address, zip: ownRow.zip })
    if typed is null: counts.unresolved += 1; continue
    started = performance.now()
    first = await matchAddress(spec, typed, deps)
    if first.state === 'confirm-address': counts.startedAsConfirmAddress += 1
    if first.state === 'more-than-one-address': counts.startedAsMoreThanOneAddress += 1
    outcome, matched, route = await resolveOutcome(spec, ownRow, first, deps)   // may run the Visitor_Pick, one more matchAddress call
    elapsed.push(performance.now() - started)
    record outcome into counts (same-record / wrong-record / non-answer state / visitor-could-not-pick)
    if outcome is a non-answer state or visitor-could-not-pick: count the Address_Shape of ownRow's address
    if first.state === 'more-than-one-address': count whether its choices differ only by ZIP/town or by street
    if outcome is same-record:
      compare classify(buildAnswer(spec, matched.matchedAddress, matched.kept)).class with ownClass
      if more-severe and matched.kept.length > 1: also count classMoreSevereMultiRecord
      if nearMissChecked < 10:
        nearMissChecked += 1
        run up to five Near_Miss_Forms from ownRow's own address (not counted in elapsed, run one at a time)
    if outcome is wrong-record:
      print buildWrongRecordLine(spec, ownRow, matched, route, deps)   // Requirement 25, one extra read by Row_Id
    report progress to onProgress every 10 drawn rows
  counts.medianMs = median(elapsed)
  counts.finished = true
  decide counts.verdict and counts.failReason by the fixed priority: wrong-record, less-severe, near-miss-matched, more-severe-one-record
  return counts
```

`queryRowAt` can now fail on its own (a timeout, a transport limit, a Feed error or a malformed reply), in addition to the three outcomes `sample.ts` already handles. Only `querySampleSpace` failing ends the city immediately, because nothing has been drawn yet to count against the cap (Requirement 23.7); every later failure is one more Draw_Failure (Requirement 23.1, 23.2). `drawn` only ever counts rows that were read successfully, so `drawn` plus the sum of `drawFailures` equals the requested count once the city finishes without hitting the cap (Requirement 23.4). A failed lookup (a thrown `matchAddress` call, which should not happen since `matchAddress` already catches its own throws) is not a Draw_Failure; it is the Non_Answer state `source-unavailable`, counted as in Requirement 5 (Requirement 23.8).

`resolveOutcome` implements Requirement 6, and now also reports which Route produced the final result, since the wrong-record line of Requirement 25 names it:

```text
resolveOutcome(spec, ownRow, first, deps):
  if first.state === 'matched':
    same = rowIdOf among first.kept includes rowIdOf(ownRow)
    return (same ? 'same-record' : 'wrong-record'), first, 'direct'
  if first.state !== 'more-than-one-address' and first.state !== 'confirm-address':
    return first.state, null, null            // a non-answer state, Requirement 5.6
  if spec.zipField === undefined and spec.locality.city === undefined:
    return 'visitor-could-not-pick', null, null
  // a Confirm_Result is a list of one Choice, tested the same way (Requirement 19.1)
  kept_choices = []
  for choice in first.choices:
    locality = await choiceLocality(choice, deps)
    if locality === 'could-not-pick': continue
    verdict = await rowPasses(spec, ownRow, locality, choice, deps)
    if verdict === 'keep': kept_choices.push(choice)
  if kept_choices.length !== 1: return 'visitor-could-not-pick', null, null
  second = await matchAddress(spec, kept_choices[0], deps)
  route = first.state === 'confirm-address' ? 'confirmed' : 'picked'
  if second.state === 'matched':
    same = rowIdOf among second.kept includes rowIdOf(ownRow)
    return (same ? 'same-record' : 'wrong-record'), second, route
  return second.state, null, null             // includes a second Choices_Result or Confirm_Result, no second pick (Requirement 19.4)
```

`matched` above is the whole `Matched_Result` (so its `diagnostics` are available to `buildWrongRecordLine`), and `route` is one of `direct`, `confirmed` or `picked`, matching the Route glossary entry: `direct` when the first `matchAddress` call itself matched, `confirmed` when it matched after a Confirm_Result, `picked` when it matched after a Choices_Result.

For a Confirm_Result the loop runs once, over its one string. If the Sampled_Row does not pass `rowPasses` for that string, `kept_choices` is empty and the Outcome is `visitor-could-not-pick` with no further call (Requirement 19.3). If it passes, the Choice is typed back and `matchAddress` runs once more (Requirement 19.2). A confirmed line normally has `sameLine` true against the Geocoder's reply to it, so the second call usually gives a Matched_Result. When it does not, the Outcome is the second result's state (`confirm-address` or `more-than-one-address`) and the command does not confirm or pick again.

The first Matcher result also feeds two per-city counts, taken before any pick: `startedAsConfirmAddress` when `first.state` is `confirm-address`, and `startedAsMoreThanOneAddress` when it is `more-than-one-address` (Requirement 19.5, 19.6). A row that started as a Confirm_Result and was then confirmed and answered still counts in `startedAsConfirmAddress`, and its Outcome is Same_Record or Wrong_Record. Neither count can fail a city (Requirement 19.9).

The choices locality split of Requirement 8.4 applies to a Choices_Result only. A Confirm_Result has one string, so there is nothing to compare.

This is the exact branch table of Requirement 6.5 to 6.8: a `rowPasses` result of `'keep'` is what Requirement 6.2 calls "the Sampled_Row passes"; zero or more than one kept Choice gives `visitor-could-not-pick` and no further call; a second Choices_Result gives `more-than-one-address` and no further pick (Requirement 6.7). "A row that passes" never means "the first Choice" or "position 0" by construction: `kept_choices` is built only from `rowPasses` outcomes, and the loop never short-circuits on the first match (Requirement 6.8).

#### Row read for accuracy (Requirement 4.9, 27)

`queryAddressAt` returns only an address and a ZIP, which is enough for `sample.ts` but not enough for the accuracy command, which also needs the row's Row_Id and every `classifyRecord` field to compute `Own_Class`. Rather than widen `queryAddressAt`'s own outcome type (which `sample.ts` also uses and whose tests must not change), `src/feed.ts` has its own function for this read:

```ts
// feed.ts
export async function queryRowAt(spec: SourceSpec, index: number, deps: Deps, space?: SampleSpace): Promise<RowAtOutcome>;
export type RowAtOutcome =
  | { kind: 'row'; row: FeedRow }     // every declared field, the address, zip/city when declared, and __rowId
  | { kind: 'none' }
  | { kind: 'unresolved' }
  | { kind: 'error' }                 // a thrown or unexpected failure while reading this one row; a Draw_Failure under 'feed-error'
  | { kind: 'failed'; reason: DrawFailureReason };   // a named Draw_Failure: 'timeout', 'transport-limit', 'feed-error' or 'bad-shape'
```

`{ kind: 'none' }` still means the layer shrank under the drawn index, exactly as `queryAddressAt` already handles it in `sample.ts`; it is not a Draw_Failure and is not counted in `drawn` (it is simply skipped, as today). `{ kind: 'error' }` and `{ kind: 'failed' }` are the two shapes that become a Draw_Failure in the accuracy command's loop above; a bare `'error'` is folded into the `'feed-error'` reason bucket, since it carries no more specific reason to report.

`queryRowAt` reuses `buildSampleWhere` and the dialect's sample-position math (the same `position`/range check `queryAddressAt` already performs). For ArcGIS and CKAN it builds one request from `dialect.rowAtUrl(spec, position, where, fields)`, asking for the full `candidateFields(spec)` list plus the Row_Id column (`OBJECTID`/`l."_id"`, following the same per-dialect rule as the candidate query) in that one request, read by `dialect.readRowAt`. For Socrata it instead runs the two-step read of the section above: an Id_Step built with `dialect.addressAtUrl` and read with `dialect.readAddressAt` (the same request and reader `queryAddressAt` already uses), then a Row_Step built with `dialect.rowByIdUrl` using the id that step returned, read with `dialect.readRowAt`. Either way this replaces (not adds to) the single `queryAddressAt` call `sample.ts`'s own pattern would otherwise suggest, so the per-row request count for ArcGIS and CKAN does not grow, and for Socrata it is exactly the two requests `queryAddressAt` already makes for the same drawn position, now reading the whole row rather than only the address (Requirement 4.9, 27.1 to 27.4, 27.10). `sample.ts` and its tests are unchanged; `queryAddressAt` keeps its existing signature and outcome shape.

A second, narrower Feed function serves only the wrong-record explanation and the Row_Step of the two-step draw:

```ts
// feed.ts
export async function queryRowById(spec: SourceSpec, rowId: string, deps: Deps): Promise<RowAtOutcome>;
```

`queryRowById` asks each dialect for one row whose own id column equals `rowId` (a where clause on `OBJECTID`, `:id` or `l."_id"`), built by `dialect.rowByIdUrl`, with the same declared field list, timeout, size cap and row limit as `queryRowAt` (C21). Outside the Socrata draw's own Row_Step, it is called only from `buildWrongRecordLine`, only on a Wrong_Record, and only once per Wrong_Record (Requirement 25.9, 25.11).

#### Near_Miss_Forms

```ts
export function buildNearMissForms(address: string): string[];   // up to 5, in this fixed order
```

```text
buildNearMissForms(address):
  split address into a leading house-number token and the remaining street text (same split rowAddress and the
  address-shape checks use: digits, optional fraction or letter, then a space)
  if no leading number token: return []     // Requirement 7.4, nothing to build
  forms = []
  forms.push(houseNumber + 2, street)                              // number plus 2
  forms.push(houseNumber + 'A', street)                            // letter appended
  forms.push(houseNumber + ' 1/2', street)                         // fraction appended
  swapped = swap a leading directional in street (N<->S, E<->W), or prepend 'N ' if none found
  forms.push(houseNumber, swapped)                                 // directional swap or add
  suffixSwapped = street with its trailing ST -> AVE, any other recognized suffix -> ST
  forms.push(houseNumber, suffixSwapped)                           // suffix swap
  return forms, each one skipped (not included) if it could not be built from this address
```

Each built form is typed with `sampleInput`'s own rule (ZIP or city appended as for a normal lookup, Requirement 7.3) and looked up with `matchAddress`, one at a time (Requirement 7.9), not counted in the median (Requirement 7.8). Only the first lookup of a form counts, with no confirmation and no pick:

- A Matched_Result whose Kept_Rows include the drawn row's Row_Id counts one `near-miss-matched` (Requirement 7.5). This is the only near-miss count that fails a city (Requirement 19.12). With `sameLine` in the Matcher it should be 0 for every real form, because a form that differs from the Geocoder's line is shown for confirmation. A non-zero count means the Matcher answered for a home the visitor did not name.
- A Confirm_Result or a Choices_Result counts one `near-miss shown for confirmation` and counts nothing against the city (Requirement 7.6, 19.8). This is the expected result for a form such as a swapped direction.
- Any other result counts nothing and is not a failure.

Every form looked up is counted in `near-miss tried` whatever its result (Requirement 7.7). The accuracy command never confirms or picks for a near-miss form, because that would be the visitor accepting the nearest real address on purpose, which is the right outcome. The near-miss check runs for at most 10 Same_Record rows per city (Requirement 7.1), tracked by `nearMissChecked` above.

#### Address_Shape classification (Requirement 8)

```ts
export function classifyShape(address: string): AddressShape;
```

Applied in this fixed order, first match wins (Requirement 8.3):

1. `number-missing-or-zero`: no leading number token, or the leading number is `0` (after stripping leading zeros it is empty or `0`).
2. `number-range`: the leading token is two numbers joined by a hyphen (for example `12-14`).
3. `fraction`: the address contains a `\d+/\d+` token.
4. `letter-after-number`: the leading number token is immediately followed by one or more letters with no space (for example `12A`).
5. `unit-word`: the address contains, as a whole word (case-insensitive), one of `APT`, `UNIT`, `STE`, `REAR`, `BLDG`, or contains `#`.
6. `none-of-these`: none of the above.

#### Choices street-vs-locality difference (Requirement 8.4, 8.5)

```ts
export function choicesDifferOnlyByLocality(choices: readonly string[]): boolean;
```

The street part of a Choice is the text before its first comma (Requirement 8.5). `choicesDifferOnlyByLocality` returns `true` when every Choice has the same street part and at least two distinct full strings exist; it returns `false` (the "street part" bucket) otherwise. This is counted for every row whose first Matcher result was a Choices_Result, whether or not the Visitor_Pick went on to resolve it (Requirement 8.4).

#### Wrong_Record_Line construction (Requirement 25)

```ts
export function formatWrongRecordLine(fields: WrongRecordFields): string;
export interface WrongRecordFields {
  route: Route;                                  // 'direct' | 'confirmed' | 'picked'
  candidates: number;
  kept: number;
  unconfirmed: number;
  drawnInCandidates: boolean;
  drawnVerdict: RowVerdict | 'not-a-candidate';
  keptWithDrawnAddressText: number;
  drawnCityField: 'present' | 'blank' | 'none';
  drawnRowStillReadable: boolean;
  classComparison: 'same' | 'answer-more-severe' | 'answer-less-severe';
}
```

A Wrong_Record always has a `Matched_Result`, so `buildWrongRecordLine` reads every field straight off it and off one extra read of the drawn row, with no address or raw value anywhere in the output:

```text
buildWrongRecordLine(spec, ownRow, matched, route, deps):
  diag = matched.diagnostics
  drawnRowId = rowIdOf(ownRow)
  drawnCandidate = diag.candidates.find(c => c.rowId === drawnRowId)
  drawnInCandidates = drawnCandidate !== undefined
  drawnVerdict = drawnInCandidates ? drawnCandidate.verdict : 'not-a-candidate'
  ownAddressText = upperTrim(rowAddress(spec, ownRow))
  keptWithDrawnAddressText = count of matched.kept rows whose own address text, upper-cased and trimmed, equals ownAddressText
  drawnCityField =
    spec.locality.city === undefined ? 'none' :
    (value for spec.locality.city on ownRow, trimmed, is non-empty) ? 'present' : 'blank'
  reread = await queryRowById(spec, drawnRowId, deps)       // same timeout, size cap and row limit as any other read (C21)
  drawnRowStillReadable = reread.kind === 'row'              // a failed re-read (any named reason) also reads as 'no', no Draw_Failure counted
  classComparison = compare(classify(buildAnswer(spec, matched.matchedAddress, matched.kept)).class, classifyRecord(ownRow, spec).overall)
  fields = { route, candidates: diag.candidateCount, kept: diag.keptCount, unconfirmed: diag.unconfirmedCount,
             drawnInCandidates, drawnVerdict, keptWithDrawnAddressText, drawnCityField, drawnRowStillReadable, classComparison }
  print formatWrongRecordLine(fields)
```

```text
formatWrongRecordLine(fields):
  return 'wrong-record: route=' + fields.route +
    ' candidates=' + fields.candidates +
    ' kept=' + fields.kept +
    ' unconfirmed=' + fields.unconfirmed +
    ' drawn-in-candidates=' + (fields.drawnInCandidates ? 'yes' : 'no') +
    ' drawn-verdict=' + fields.drawnVerdict +
    ' kept-with-drawn-address-text=' + fields.keptWithDrawnAddressText +
    ' drawn-city-field=' + fields.drawnCityField +
    ' drawn-row-still-readable=' + (fields.drawnRowStillReadable ? 'yes' : 'no') +
    ' class=' + fields.classComparison
```

`drawn-in-candidates`, `drawn-verdict` and `kept-with-drawn-address-text` come straight from `matched.diagnostics`, so building this line never runs a second row-against-address comparison and never calls `rowPasses` again (Requirement 25.3 to 25.7). The one new network call is `queryRowById`, a read of the single drawn row by its own Row_Id, bounded by the same timeout, size cap and row limit as every other read (Requirement 25.9, C21); it exists only to answer "is this record still there", and its failure, for any reason, just sets `drawn-row-still-readable` to `no` without counting a Draw_Failure or ending the city (Requirement 25.10). This extra read happens only for a Wrong_Record and is never included in the median (Requirement 25.11). `keptWithDrawnAddressText` compares address text after trimming and upper-casing only, the same fold `sameLine` itself starts with, and no other rewriting (Requirement 25.7). The line itself holds only route names, counts, Row_Verdict words, `yes`/`no`/`present`/`blank`/`none` and a class-comparison word: no address, no Row_Id and no raw value (Requirement 25.13, C40). A Wrong_Record always keeps the city's verdict at `fail wrong-record`; printing this line never changes that (Requirement 25.15).

#### Reports (Requirement 9)

`main` prints one block per city (single-source or each city within `--all`), in this exact line order and these exact labels, numbers only after the label:

```
<key> drawn <n>
<key> unresolved <n>
<key> answered <n>
<key> same-record <n>
<key> wrong-record <n>
<key> class same <n>
<key> class more-severe <n>
<key> class more-severe multi-record <n>
<key> class less-severe <n>
<key> address-not-found <n>
<key> more-than-one-address <n>
<key> confirm-address <n>
<key> no-exact-match <n>
<key> could-not-confirm-unique-match <n>
<key> source-unavailable <n>
<key> visitor-could-not-pick <n>
<key> refusal number-missing-or-zero <n>
<key> refusal number-range <n>
<key> refusal fraction <n>
<key> refusal letter-after-number <n>
<key> refusal unit-word <n>
<key> refusal none-of-these <n>
<key> choices zip-or-town-only <n>
<key> choices street-differ <n>
<key> started as confirm-address <n>
<key> started as more-than-one-address <n>
<key> near-miss tried <n>
<key> near-miss-matched <n>
<key> near-miss shown for confirmation <n>
<key> draws failed timeout <n>
<key> draws failed transport-limit <n>
<key> draws failed feed-error <n>
<key> draws failed bad-shape <n>
<key> draws failed <n>
<key> median ms <n>
<key> accuracy: pass
```

`draws failed <n>` is the total across every reason, printed even when it is 0 (Requirement 23.9). A Wrong_Record also prints its own `wrong-record:` line, in the order its row was processed, interleaved with the progress lines on standard error rather than inside this fixed block (Requirement 25.1).

The `confirm-address` line counts rows whose final Outcome is that state, which happens only when the confirmed line came back as a second Confirm_Result. A first Confirm_Result that the Visitor_Pick could not confirm is counted as `visitor-could-not-pick`, not on this line. The two `started as` lines count first Matcher results, whatever happened next. None of `confirm-address`, `started as ...`, `near-miss shown for confirmation`, `visitor-could-not-pick` or `unresolved` can fail a city (Requirement 9.10, 19.9).

On a failing city, the last line is `<key> accuracy: fail <reason>` where `<reason>` is `wrong-record`, `less-severe`, `near-miss-matched` or `more-severe-one-record`, chosen by that fixed priority (Requirement 9.6 to 9.9: a city can fail for only one reason at a time, reported in this order). Every count line is printed even when its value is 0 (Requirement 9.11), and a city with zero answers still prints every line with 0 and still reaches a verdict (refusals, `visitor-could-not-pick` and `unresolved` never fail a city, Requirement 9.10).

While a city runs, one progress line goes to standard error after every 10 drawn rows:

```
<key> <drawn>/<count>
```

containing the city key and the drawn/total counts only (Requirement 9.13, 9.15). When a city's near-miss checks start, one line goes to standard error:

```
<key> near-miss checks starting
```

(Requirement 9.14.)

For `--all`, after every city's block, one total line sums every numeric field across the nine cities and prints the same label set prefixed `total` instead of a key, ending with `total accuracy: pass` or `total accuracy: fail` (no per-reason detail on the total line, Requirement 10.3). `main` exits 0 only when every city's own verdict is `pass`, matching Requirement 9.12 for a single-source run and the equivalent all-cities rule in Requirement 10.

#### `docs/accuracy.md` and `docs/accuracy.json` (Requirement 10)

Written only when `--all` and `--write` are both given and every city finished (Requirement 10.4, 10.5). `docs/accuracy.md`:

```markdown
# Accuracy

Run: <ISO 8601 UTC timestamp, from the script, never a city's own date>
Command: npm run accuracy -- --all <count> --write
Rows per city: <count>

| City | Drawn | Unresolved | Answered | Same record | Wrong record | Class same | More severe | More severe (multi-record) | Less severe | Refused | Visitor could not pick | Started as confirm-address | Started as more-than-one-address | Near-miss tried | Near-miss matched | Near-miss shown for confirmation | Median ms | Verdict |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| detroit | ... |
...
| **Total** | ... |

## What these numbers mean

- **Same record**: the matcher found the very record the accuracy check drew, by its own row id.
- **Wrong record**: the matcher found a record, but not the one that was drawn.
- **Near-miss**: a slightly altered address (a changed house number, an added letter, a swapped direction or suffix) that the matcher still matched to the drawn record. That is a failure: a typo must never land on the drawn home's record. An altered address that matches a different real home is that home's own answer, and is fine.
- **Near-miss shown for confirmation**: a slightly altered address that the matcher did not answer for, and instead showed the geocoder's line to confirm. That is the expected result and never fails a city.
- **Started as confirm-address** and **started as more-than-one-address**: rows whose first lookup asked the visitor to confirm one line, or to pick from several. They are counts only and never fail a city.
- **Refused** (a non-answer, or a visitor who could not pick a choice) is the correct outcome when an address cannot be matched with certainty. Refusing is not a failure; this report never marks a city failed for refusing.
- When a typed address does not exist, the geocoder may suggest the nearest real one. We show it and ask the visitor to confirm, and never answer for it on our own.
- A draw the city's server did not return in time is skipped and counted; it says nothing about matching.
- This measures whether the matcher finds the right record and the right class. It is not a water test, and a record is not a test result.
```

The line "A draw the city's server did not return in time is skipped and counted; it says nothing about matching." is written exactly as Requirement 23.11 gives it, alongside the existing confirmation legend line of Requirement 19.10. The Markdown table gains one `Draws failed` column holding the total across every reason for that city (Requirement 23.9, 23.10); the per-reason breakdown lives only in the JSON file.

The line "When a typed address does not exist, the geocoder may suggest the nearest real one. We show it and ask the visitor to confirm, and never answer for it on our own." is written exactly as Requirement 19.10 gives it. The refusal columns of the JSON file include `confirm-address` in the non-answer state counts, and the JSON holds `startedAsConfirmAddress`, `startedAsMoreThanOneAddress` and `nearMissShownForConfirmation` for each city and in the total, with the same numbers as the Markdown (Requirement 19.7, 19.8). The Markdown table keeps the single "Refused" column as the sum of every non-answer state, now including `confirm-address`.

`docs/accuracy.json` holds the same numbers as the Markdown, structured as `{ run, command, rowsPerCity, cities: CityCounts[], total: CityCounts-shaped totals, verdict }`. `CityCounts` as written to JSON also carries `drawFailures` (a count per `DrawFailureReason`) and `drawFailuresTotal`, for each city and in the total (Requirement 23.10), and `wrongRecordByRoute` and `wrongRecordByDrawnVerdict` (a count per Route and per `drawn-verdict` word, including `not-a-candidate`), for each city and in the total (Requirement 25.14). These three fields have no Markdown column beyond the single `Draws failed` total; they exist in the JSON file for anyone who wants the breakdown behind that total or behind the `wrong-record:` lines. Both files hold counts, verdicts, state names, shape names, Row_Verdict words, Route names and times only: no address, no Row_Id, no raw value, no coordinate and no Choice (Requirement 11.1, 11.4).

If `--write` is given and any city did not finish, neither file is written and any earlier files are left unchanged (Requirement 10.5). A write failure (caught around both `writeFileSync` calls) prints `error: write-failed` and exits 1 (Requirement 10.11), without having written a partial file (the temp-then-rename pattern used elsewhere in this codebase, for example the gate hook's report, is reused here for both files).

### Detroit's material code appendix (Requirement 12)

Read live from `PUBLICMATERIAL`/`PRIVATEMATERIAL`'s shared ArcGIS coded-value domain `dWaterPipeMaterial` (fetched from the layer's `?f=json`; see Architecture/Measured facts). Every code the domain lists, and our class for it:

| Code | Domain name | Our class | In 0.7.0 map? |
|---|---|---|---|
| `PB` | Lead | lead | yes |
| `GI` | Galvanized Iron | galvanized-requiring-replacement | yes |
| `COP` | Copper | non-lead | yes |
| `Copper` | (free-text legacy value, not a domain code) | non-lead | yes |
| `CI` | Cast Iron | non-lead | yes |
| `DI` | Ductile Iron | non-lead | yes |
| `PVC` | Polyvinyl Chloride | non-lead | yes |
| `PE` | Polyethylene | non-lead | yes |
| `HDPE` | High Density Polyethylene | non-lead | yes |
| `AC` | Asbestos Concrete | non-lead | yes |
| `BS` | Brass | non-lead | yes |
| `UNK` | Unknown | unknown | new |
| `STL` | Steel | unknown | new |
| `EP` | Epoxy Bonded Fabric | unknown | new |
| `PU` | Polyurea | unknown | new |
| `CP` | Concrete | non-lead | new |
| `SC` | Spun Cast | non-lead | new |
| `NA` | (not a domain code; appears in live data as an unlisted value) | unknown (unlisted) | not added, stays unlisted |
| `BR` | Brick | unknown (unlisted; not read by our maps) | not added |
| `PCCP` | Pre-stressed Concrete | unknown (unlisted; not added) | not added |
| `RCP` | Reinforced Concrete | unknown (unlisted; not added) | not added |
| `PO` | Polyurethane | unknown (unlisted; not added) | not added |

Only the six named in Requirement 12 (`UNK`, `STL`, `EP`, `PU`, `CP`, `SC`) are added; `BR`, `PCCP`, `RCP` and `PO` are left unlisted, exactly as in 0.7.0, and continue to read `unknown` under C1. `STL` reads as plain steel, not galvanized: Detroit's domain already has a separate code, `GI`, for galvanized iron, so `STL` must not be folded into `GI`'s class (Requirement 12.6). `EP` and `PU` are linings applied to the inside of an existing pipe; a lining code says nothing about what that pipe itself is made of, which may still be lead, so both read `unknown` rather than `non-lead` (Requirement 12.7). `CP` (concrete) and `SC` (spun cast) are treated the same way the existing `DI` and `COP` entries are: a solid non-lead material (Requirement 12.9).

Both maps (`utilitySide.raiseOnly[0].classMap` on `PUBLICMATERIAL`, `homeSide.raiseOnly[0].classMap` on `PRIVATEMATERIAL`) gain the same six keys with the same six values, and nothing else in `sources/detroit.json` changes: no existing key, value, field or order (Requirement 12.1, 12.2, 12.4). Because both maps are `raiseOnly` entries in an otherwise-unchanged `wholeLine`-governed spec (Detroit's overall class is still governed primarily by `FEDERALCLASSIFICATION`, with these raise-only maps only ever raising the answer, never lowering it), and because every new key maps to `unknown` or `non-lead` (never `lead` or `galvanized-requiring-replacement`), the raise rule in `classifyRecord` cannot change any record's `overall` or `base` versus 0.7.0: a record whose material reads one of the six new codes behaves exactly as if that material had been unlisted (previously `unknown`, now still `unknown` for four of them) or as if it had read `COP`/`DI` (for `CP`/`SC`, both already `non-lead`, so a `non-lead` raise changes nothing). This is Requirement 12.8, verified by Property 12 below and by the before/after census and crosscheck proof of Requirement 13.

### Two Detroit demo buildings (Requirement 14, 15)

```ts
// scripts/buildings.ts
export interface DemoEntry extends Building {
  expectedClass: Class;
}
export const DEMO: readonly DemoEntry[] = [
  { number: '10062', typedStreet: 'Yosemite St', word: 'YOSEMITE', tail: 'Detroit, MI 48204', expectedClass: 'lead' },
  { number: '13651', typedStreet: 'E McNichols Rd', word: 'MCNICHOLS', tail: 'Detroit, MI 48205', expectedClass: 'unknown' },
];
```

`buildingAddress` (already exported, unchanged) joins each entry the same way it joins every `BUILDINGS` entry. `record-fixtures.ts` never imports `DEMO` (Requirement 14.6), so no demo address can reach a fixture file; its own refusal of the key `detroit` (added in the city-gate milestone) is unaffected.

`scripts/prove.ts` gains one demo block, run after the nine source blocks (Requirement 15.1):

```text
for entry in DEMO:
  looked = await lookupWithConfirm(detroitSpec, entry, deps, out)   // 'confirm-failed', or a LookupResult; see Requirement 20 below
  print demo <number+street check> lookup state, or 'confirm-failed'     (Requirement 15.2)
  if looked !== 'confirm-failed' and looked.state === 'answer':
    print its class, base class, each declared part's raw value and class, record count, and matchedAddress
          (Requirement 15.3, 15.4; the matched address is printed here exactly as the nine source blocks already
          print theirs, because Detroit's own public buildings already do this and the privacy scan allows both
          demo addresses in the same places it allows the nine public buildings, Requirement 14.5)
    pass = looked.class === entry.expectedClass
  else:
    pass = false
print demo: pass    if every entry matched its expectedClass
print demo: fail    otherwise (Requirement 15.5, 15.6)
```

A demo entry answers only after `lookupWithConfirm` confirms the Geocoder's line against the entry's own check word, exactly as a source block does (Requirement 20.6).

The demo block never throws out of `main` (Requirement 15.10): each entry's lookup is awaited inside the same per-block `try` pattern `runBlock` already uses for the nine source blocks, and a failure there becomes `demo: fail` with no other detail. The demo block runs even when a source block failed (Requirement 15.9), and `main`'s final line becomes `m3: fail` whenever either a source block or the demo block failed, `m3: pass` only when every source block and the demo block passed (Requirement 15.7, 15.8).

### The proof confirms the building's own line (Requirement 20)

A building typed as a person types it may differ from the Geocoder's line, so a source block or a demo lookup can now return a Confirm_Result. The Prove_Command handles it in one function, used by every block:

```ts
// scripts/prove.ts
export async function lookupWithConfirm(
  spec: SourceSpec,
  building: Building,
  deps: Deps,
  out: (line: string) => void,
): Promise<LookupResult | 'confirm-failed'>;
```

```text
lookupWithConfirm(spec, building, deps, out):
  first = lookup(spec, buildingAddress(building), deps)
  if first.state === 'more-than-one-address': return 'confirm-failed'     // never pick (Requirement 20.4)
  if first.state !== 'confirm-address': return first
  choice = first.choices[0]
  if asciiUpper(choice) does not contain asciiUpper(building.word): return 'confirm-failed'   // do not type it back (Requirement 20.3)
  out('confirmed: ' + choice)                                            // Requirement 20.2, 20.6
  return lookup(spec, choice, deps)                                      // judged as any answer (Requirement 20.5)
```

The check word test is a plain contains test on the upper-cased Choice. It stands in for a person looking at the line and seeing their own street. A swapped street name has a different check word, so the block fails and the Choice is never typed back. If the confirmed line returns a second Confirm_Result or a Choices_Result, the block is judged on that state as a non-answer and fails; there is no second confirmation. The `confirmed:` line is printed only for the nine public buildings and the two Detroit demo buildings, since `lookupWithConfirm` receives only entries from `BUILDINGS` and `DEMO`, and the privacy scan allows exactly those addresses. A `confirm-failed` result is reported with a fixed kind (`confirm-failed`) and nothing else. Any throw inside the function is caught by the block's existing `try` and printed as a fixed failure kind, never a message or a URL (Requirement 20.7, C3, C40). The same function runs the demo entries, so the demo pass rule of Requirement 15 applies unchanged after a confirmation.

### The threat model and steering text (Requirement 21)

`docs/security/threat-model.md` changes in two places only. Rule C11 is replaced by the text of Requirement 21.1, word for word. In rule C3, the list of non-answer states gains "confirm the address" (Requirement 21.2). Every other rule and sentence stays as it is (Requirement 21.3). Neither text uses "safe" as a claim about a pipe (C4).

`.kiro/steering/safety.md` holds no C11 line at present: its list runs C9, then C20. So that file is left unchanged (Requirement 21.5). If a C11 line is present when the builder gets there, the builder replaces it with one sentence that matches the new C11 (Requirement 21.4). The steering line for C3 is not in the list of changes, so it stays.

### Public exports (`src/index.ts`)

New exports: `matchAddress` (value), `sameLine` (value, from `address.ts`), `rowIdOf` (value, from `feed.ts`), `rowPasses` (value, from `confirm.ts`). New types: `MatchResult`, `RowVerdict`, `MatchDiagnostics`, `CandidateDiagnostic`. `NonAnswer` keeps its name but its shape widens as shown above; existing imports of `NonAnswer` as a plain `{ state }` type still type-check against the narrowed `Exclude<...>` branch for every state but `more-than-one-address`. `DrawFailureReason`, `RowAtOutcome`, `queryRowAt` and `queryRowById` stay internal to the package (used by `scripts/accuracy.ts`), since the accuracy command is not part of the public lookup API.

### Row ids in the saved candidate fixtures

The candidate readers now refuse a reply row with no Row_Id (Requirement 2.5), so every saved candidate reply needs ids. The fixtures are not re-recorded. One method serves all nine cities, and it changes only the id.

Method, per city, for `feed-candidates.json` in the city's fixture folder and for Detroit's `feed-candidates-2-woodward.json`:

1. For each saved candidate reply, read the Row_Id live and read-only from that city's layer. Ask for the id column plus every field the saved rows hold, filtered to the same rows: the same where clause the saved request used, or the address field equal to each saved row's address.
2. Match each saved row to exactly one live row whose every saved field is equal.
3. Write that live row's id into the saved row, in the place and form the dialect's real reply carries it: ArcGIS in `attributes.OBJECTID`, Socrata as `:id`, CKAN as the lead table's `_id` under the name the joined query returns.
4. Change nothing else in any fixture file. Every `manifest.json` stays as it is.
5. If any saved row matches zero live rows, or more than one, stop and report that city and the counts. Do not re-record.

Proof:

1. Before any write, copy the old fixture files to a scratch folder outside the repository.
2. After the write, run a check that loads each old and new file, deletes the added id from the new one, and finds the two deep-equal. Its output is shown to the owner.

The reading and writing is done by a one-off script kept outside the repository. It is not part of the package, and it is not run by any npm script.

`scripts/record-fixtures.ts` is not changed and is not used for this. It keeps refusing `detroit` by name.

### Files that change

- The nine candidate fixture files change: `feed-candidates.json` in each of the eight city fixture folders (denver, philadelphia, dallas, stlouis, dc, akron, nys, pittsburgh), and Detroit's `feed-candidates-2-woodward.json`. Only the added id differs.
- `scripts/record-fixtures.ts` does not change. No `manifest.json` changes.

## Data Models

### `Choices_Result`

```ts
{ state: 'more-than-one-address'; choices: readonly string[]; choicesCut?: true }
```

`choices` holds 1 to 10 `matchedAddress` strings (a Choices_Result is only built when the Geocoder returned 2 or more matches, and exact-duplicate `matchedAddress` strings are removed before the cap is applied, so a Choices_Result could in principle hold exactly 1 string if every match's text was an exact duplicate of another; this still correctly signals that more than one match came back but could not be told apart as text, and the visitor is shown that one string as their only Choice). `choicesCut` is present and `true` only when more than 10 distinct strings existed.

### `Confirm_Result`

```ts
{ state: 'confirm-address'; choices: readonly [string] }
```

`choices` holds exactly one string, the Geocoder's `matchedAddress` for the single match, unchanged. There is no `choicesCut` property, class, record, coordinate or id.

### Feed row with a Row_Id

A `FeedRow` returned by a candidate query now always carries `row[ROW_ID_PROPERTY]` (a non-empty string) alongside its declared fields. `declaredParts(spec)` and every function built on it (`classifyRecord`, `rowAddress`, `buildAnswer`) never iterate this extra key, because they only ever look up the spec's own declared field names and `addressField`/`houseNumberField`, never `Object.keys(row)`.

### `CityCounts` and the accuracy files

Shown above under `scripts/accuracy.ts` and under "Reports".

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system, essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Prework

<prework>
1.1 to 1.9 (the Matcher's shared steps and byte-for-byte Answer equality with 0.7.0): testable as a property. For any typed address and scripted Geocoder/Feed replies, matchAddress and lookup can be run side by side against a reference built from a frozen copy of the 0.7.0 lookup body, and their states and Answers compared.
  Testable: yes - property
2.1 to 2.10 (Row_Id requested, written, never leaked, failure on a missing id): testable as a property over scripted replies with and without a usable id column or value.
  Testable: yes - property
3.1 to 3.12 (Choices_Result shape, cap, dedup, cut flag, re-pick behavior, no self-selection): testable as a property over lists of 0 to 20+ Geocoder matches including duplicates.
  Testable: yes - property
4.1 to 4.11 (CLI argument forms, usage errors, unknown-source, draw reuse, local-only variables): a mix. The two accepted argument forms and their usage and exit-code behavior (4.1, 4.4, 4.5, 4.6, 4.7) are example-based CLI tests, since the input space is a small fixed grammar, not a wide value domain. 4.9 and 4.11 (which fields are read, that they stay local) are structural and checked by a scan test and by the shape of the row object used in the implementation, not a property. 4.8 (drawing with selectIndices and randomInt) reuses the existing sample draw property.
  Testable: 4.1, 4.4 to 4.7: yes - example. 4.8: covered by existing sample properties. 4.9, 4.11: no (structural, scan test).
5.1 to 5.12 (one outcome per row, exclusive, class comparison on Same_Record, counting rules): testable as a property over generated Matcher and row-id combinations.
  Testable: yes - property
6.1 to 6.9 (Row_Test extraction and equivalence, Visitor_Pick behavior, no positional pick): testable as a property. 6.1 (same results as in 0.7.0) is the metamorphic property style already used in the ckan-pittsburgh design. 6.3 (the design decides) is a design narrative, not a test. 6.9 (the only comparison, used by) is a scan/structural check.
  Testable: 6.1, 6.2, 6.4 to 6.8: yes - property. 6.3: no (design decision, not behavior). 6.9: no (structural).
7.1 to 7.9 (Near_Miss_Forms built, typed, counted, capped at 10 rows, skip rule, no inclusion in median, sequential): testable as a property over generated addresses with or without directionals, fractions and letter suffixes.
  Testable: yes - property
8.1 to 8.6 (Address_Shape exclusive first-match classification, Choices street-vs-locality split, printed as names and counts): testable as a property over generated address text and Choice lists.
  Testable: yes - property
9.1 to 9.15 (per-city report line set, verdict rules, exit codes, progress lines, no identifying content): a mix. The verdict-from-counts formula (9.1 to 9.11) is a property over generated count combinations. The exact line text and order (9.1 to 9.4, 9.13, 9.14) is pinned by a golden-text example test, because whether the printed text is exactly this fixed format is checked once per field with representative data, not a varying property. 9.15 (no identifying content in progress lines) is a property over generated keys and counts confirming no other field ever appears.
  Testable: verdict formula, 9.15: yes - property. Exact text and line order: yes - example (golden text).
10.1 to 10.12 (all-cities run order, continuation on a city failure, write gating, file content, exit code): a mix. The rule to run in registry order and continue past a failed city, and to write only when every city finished (10.1, 10.2, 10.4, 10.5), are properties over generated per-city finish and fail patterns. The file content shape (10.6 to 10.9) is an example test against one frozen set of counts. 10.3's total-line arithmetic is a property (sums of generated per-city counts).
  Testable: 10.1, 10.2, 10.3, 10.4, 10.5, 10.12: yes - property. 10.6 to 10.9: yes - example.
11.1 to 11.6 (nothing identifying ever printed or written): testable as a property, following the exact pattern of the existing privacy and C40 property tests in this package (planted address, Row_Id or raw-value text must never survive into output).
  Testable: yes - property
12.1 to 12.9 (Detroit's class maps, unchanged overall class, unlisted NA): a mix. 12.1 to 12.3, 12.6, 12.7, 12.9 are example checks of the specific listed and unlisted keys (a fixed, small set, not a wide input domain: there is no "for all possible new codes" claim, only "for these six codes"). 12.8 (no record's overall or base class changes) is a property over generated records with every combination of material codes, exactly Requirement 12.8's own wording.
  Testable: 12.1 to 12.3, 12.6, 12.7, 12.9: yes - example. 12.8: yes - property. 12.4, 12.5: no (structural: diffing the JSON file; documentation requirement).
13.1 to 13.8 (before/after census and crosscheck totals equal, gate hook behavior): these are one-shot, live, measured comparisons of this specific dataset at two points in time, not a universal property over generated inputs. Not PBT.
  Testable: no (integration/live measurement).
14.1 to 14.7 (demo table shape, exact values, privacy allowance, exclusion from the recorder): fixed data and a structural exclusion rule, not a varying input domain.
  Testable: no (example/structural), except 14.5 (privacy scan allowance) which is covered by extending the existing privacy property test's allowed-location set, no new property needed.
15.1 to 15.10 (prove's demo block behavior, pass or fail, never throwing): a property over generated lookup outcomes (answer with matching or mismatching class, non-answer, thrown error) for each of the two demo entries, checking the pass and fail and m3 formula, following the exact shape of Property 13 in the city-gate design.
  Testable: yes - property
16.1 to 16.15 (test suite meta-requirements: uses Scripted_Fetch, RUNS_HEAVY, run counts, no test removed): these describe the test suite itself, not program behavior, and are covered by the Testing Strategy section, not by a correctness property.
  Testable: no (meta/testing-strategy).
17.1 to 17.9 (release and done checks: version number, build and test outcome, live accuracy run, live prove run, live gate run, file scope): one-shot release checks against this specific codebase and these specific live services, not a property over a value domain.
  Testable: no (integration/release checklist).
1.8 (lookup agrees with 0.7.0 only when sameLine holds, confirm-address otherwise): testable as a property. This replaces the old scope of Property 1, which did not yet distinguish a corrected single match from an exact one.
  Testable: yes - property
18.1 to 18.3 (sameLine exported, defined by the four steps, no other rewriting): testable as a property over pairs of strings, including a string folded against a mutated copy of itself.
  Testable: yes - property
18.4, 18.7, 18.8 (a single match answers only when sameLine is true, confirms otherwise, and a confirmed line is checked the same way): testable as a property over a single scripted Geocoder match and a typed text that is sometimes sameLine-equal to it and sometimes not, including the round trip of typing a Confirm_Result's own choice back in.
  Testable: yes - property
18.5, 18.6: covered by 1.8 and by the existing Choices_Result property (Property 6), unchanged by this feature.
  Testable: yes - property (already covered)
18.9 to 18.14 (Confirm_Result shape, no class/record/coordinate/id, exhaustive single-match result set): testable as a property, same style as the Choices_Result shape claim.
  Testable: yes - property
19.1 to 19.4 (Visitor_Pick on a Confirm_Result's one choice, confirm only on pass, one re-call, no second confirm or pick): testable as a property over a Sampled_Row and a scripted rowPasses/geocode outcome for that one choice.
  Testable: yes - property
19.5, 19.6 (started-as-confirm-address and started-as-more-than-one-address counts): testable as a property over a sequence of first Matcher results.
  Testable: yes - property
19.7, 19.8 (printed and written equal the computed counts): structural plumbing, covered by the existing report and file example tests, not a new property.
  Testable: no (example)
19.9 (these counts never change the verdict): extends the existing verdict property rather than standing alone.
  Testable: yes - property (extends the verdict property)
19.10 (exact legend text): fixed text, golden-text example test.
  Testable: no (example)
19.11 (error line format for an unfinished city): layered on the existing continuation property (every city still runs); the exact line text is an example test.
  Testable: no (example, layered on the continuation property)
19.12 (near-miss-matched above 0 still fails a city): already part of the existing verdict property, restated here to confirm no regression.
  Testable: yes - property (already covered)
20.1 to 20.4 (the proof confirms a Choice only when it contains the check word, prints confirmed, retypes it, and a Choices_Result always fails the block and is never picked): testable as one property over a building's check word and a scripted Confirm_Result or Choices_Result.
  Testable: yes - property
20.5 (a block that answers after confirmation is judged by Requirement 15's rules): already covered by the existing demo-block pass/fail property, which only looks at the final result.
  Testable: yes - property (already covered)
20.6 (confirmed line printed only for allowed buildings): structural, extends the existing privacy allow-list test.
  Testable: no (structural)
20.7 (the proof never throws out of the confirmation step, fixed failure kind only): folded into the same property as 20.1 to 20.4, since the branch table and the throw-safety are one function's one contract.
  Testable: yes - property (folded into the same property)
21.1 to 21.6 (threat model and steering text): fixed prose replacement, checked by an exact-text diff, not a property.
  Testable: no (example/documentation diff)
22.1 to 22.10 (this feature's own test-suite meta-requirements): covered by the Testing Strategy section, except 22.2 which restates sameLine's fold-equality property already listed above.
  Testable: no (meta/testing-strategy)
23.1 to 23.9 (a failed draw is counted by reason, the city keeps going up to the cap, drawn plus failures equals the count, a space-call failure ends the city, the draws-failed line and legend): a mix. The counting, capping and continuation rules (23.1 to 23.6, 23.8, 23.9) are a property over generated sequences of successful and failed draws. The space-call failure (23.7) is its own property, since it is a single immediate-failure case, not an accumulating count. The exact line text and the legend sentence are example/golden-text checks, already covered by the existing report and file example tests.
  Testable: 23.1 to 23.6, 23.8, 23.9: yes - property. 23.7: yes - property (separate). Exact text: no (example, already covered).
23.10 to 23.12 (draws-failed written to both files, no address/Row_Id/raw value in a failure line): 23.10 is structural plumbing covered by the existing report/file example tests. 23.12 is covered by the existing output-privacy property (Property 19), which already generalizes over every printed line including this one.
  Testable: 23.10: no (example). 23.12: yes - property (already covered by Property 19).
24.1 to 24.10 (rowPasses returns one of eight named words, each from one branch, mapped down to keep/unconfirmed/drop unchanged from 0.7.0): this is the same function and the same claim as Property 13, just stated at the finer grain of eight words instead of three; it extends Property 13 rather than standing beside it.
  Testable: yes - property (extends Property 13)
24.11 (the Visitor_Pick treats a Choice as passing only when the Row_Verdict is keep): already covered by the existing Visitor_Pick properties (14 and the Confirm_Result equivalent), which already test "passes" as the keep verdict.
  Testable: yes - property (already covered)
24.12, 24.13 (rowPasses stays the only row-against-address comparison; a Row_Verdict word never appears in a response): 24.12 is structural (a scan/import check). 24.13 is covered by the existing output-privacy property (Property 19) once wrong-record lines are included in its generator, since that property already asserts no internal diagnostic word reaches a response outside the fixed wrong-record vocabulary.
  Testable: 24.12: no (structural). 24.13: yes - property (already covered, extended generator).
24.14 (the Matched_Result carries diagnostics for the accuracy command only, never copied into the Answer): testable as a property, the same shape as the existing Row_Id never-leaked claim (Property 5), just over the new diagnostics field instead of __rowId.
  Testable: yes - property
25.1 to 25.13, 25.15 (the wrong-record line's exact field set, each field's source, the one extra bounded read, and no address/Row_Id/raw value in it): a property over a scripted Matched_Result and a scripted extra-read outcome, checking every field is set from its own documented source and that the line never carries identifying text.
  Testable: yes - property
25.14 (per-route, per-drawn-verdict wrong-record counts in docs/accuracy.json): testable as a property over a generated sequence of Wrong_Record outcomes, summing into the file's counts.
  Testable: yes - property
26.1 to 26.8 (this feature's own test-suite meta-requirements for draw failures and the wrong-record line): covered by the Testing Strategy section, not by a correctness property.
  Testable: no (meta/testing-strategy)
4.9 (the Accuracy_Command reads a drawn row's Row_Id, address, ZIP and classifyRecord fields using the Requirement 27 read): already covered by Property 29 below, since it is the same read described at the level of "what Requirement 4 asks for" rather than "how Requirement 27 builds it".
  Testable: yes - property (covered by Property 29)
27.1 to 27.4, 27.6 to 27.10 (the two-step draw for a Two_Step_Dialect, one request for ArcGIS and CKAN, no deep full-field read for Socrata, each failure named and mapped to a Draw_Failure, the row shape and the sample command unchanged): testable as a property over scripted Id_Step and Row_Step replies (success, each named failure reason, a row with no usable id, no row for the id), checked against the request sequence and the resulting RowAtOutcome.
  Testable: yes - property
27.5 (the timeout, size cap and row limit stay the same for each request the draw makes): covered by the existing C21-bound request-shape checks already made for every other Feed call in this package; not a new property, since it is the same `readJson`/`guardedJson` call path already carrying those limits.
  Testable: no (covered by existing request plumbing)
28.1 to 28.3, 28.5, 28.6 (an unfinished city prints its Draws_Failed_Lines before its error line, in the same words and counting a reason that did not occur as 0, and nothing else prints after the error line): testable as a property over a generated set of Draw_Failure counts per reason, for a city that stops either from the cap or from a failed Space_Call.
  Testable: yes - property
28.4 (an unfinished city still counts as not finished on the `--all` total line): already covered by the existing all-cities continuation property (Property 20); not a new property, since "not finished" is the same flag that property already tracks.
  Testable: yes - property (already covered)
28.7 (the Accuracy_Files are not written for an unfinished city): already covered by the existing write-gating property (Property 21).
  Testable: yes - property (already covered)
29.1 to 29.8 (this feature's own test-suite meta-requirements for the two-step draw and the unfinished-city lines): covered by the Testing Strategy section, not by a correctness property.
  Testable: no (meta/testing-strategy)
30.1 to 30.6 (release and done checks for the draw change): one-shot release checks against this specific codebase and these specific live services, not a property over a value domain.
  Testable: no (integration/release checklist).
</prework>

### Reflection on redundant properties

The Matcher and Lookup equivalence (1.1 to 1.9) and the Row_Test extraction's "same results as 0.7.0" (6.1) are both metamorphic properties comparing new code to a frozen copy of 0.7.0 code; they are kept as two properties because they compare different pairs of functions (`matchAddress`/`lookup` versus a whole 0.7.0 `lookup`, and `rowPasses`-via-`confirmCandidates` versus a frozen 0.7.0 `confirmCandidates`), and a failure in one must not be read as a failure in the other. The Row_Id request, write and leak-prevention criteria (2.1 to 2.9) collapse into one property per dialect behavior plus one property for the never-leaked rule, since "requested," "written" and "never read by classify or answer or the Answer shape" are three independent claims about the same data, each worth its own counterexample. The Choices_Result shape criteria (3.2 to 3.7) collapse into one property, since the whole shape is one invariant; the re-pick behavior (3.9, 3.10) is a second property because it is about a second `matchAddress` call, not the shape of the first result. The Outcome-exclusivity criteria (5.3 to 5.7, 5.11) collapse into one property: every row landing in exactly one of the Outcomes is a single partition claim. The class-comparison criteria (5.8, 5.9) are a second property because they only apply inside the Same_Record branch and need their own generator (a pair of classes plus a kept-row count). The verdict formula (9.6 to 9.10) is one property, following the city-gate design's own precedent (its Property 6). The all-cities continuation and write-gating rules (10.1, 10.2, 10.4, 10.5) are two properties: every city running even if an earlier one failed is about control flow over a list, and the files being written only when every city finished is about a boolean gate on the same list; they are kept separate because a bug in one must not be masked by the other's generator. The near-miss criteria (7.1 to 7.7) stay one property, since they describe one bounded procedure with one invariant: each outcome either counts a match, counts nothing, or is skipped, and the tried count is always the number actually attempted. `sameLine`'s defining equality (18.1 to 18.3) and the single-match branch rule (18.4, 18.7, 18.8) are two properties, not one: the first is a pure claim about two strings, the second is a claim about what the Matcher does with that result, and a bug in the branch logic must not hide behind a bug in the fold function or vice versa. The Confirm_Result's Visitor_Pick rule (19.1 to 19.4) is kept separate from the Choices_Result's Visitor_Pick rule (Property 14), since one choice and several choices are different code paths with different failure modes, even though both bottom out in `rowPasses`. The verdict property (old Property 13) is extended, not duplicated, to cover the new counts that must never affect it (19.9, 19.12), because "these counts never change the outcome" is the same formula already being tested, just fed more fields that should have no weight. The proof's confirmation rule (20.1 to 20.4, 20.7) is one property: the check-word test, the retype, and never throwing past the block are all one function's contract for one input. The Row_Verdict criteria (24.1 to 24.10) extend the existing rowPasses property (Property 13) rather than standing alone, since naming eight reasons and mapping them down to three outcomes is the same function under one more layer of detail, not a second claim. The draw-failure counting and cap (23.1 to 23.6, 23.8, 23.9) are one property, since every rule describes the same running total against the same cap; the space-call failure (23.7) is a second property because it is a different call with a different, immediate consequence, not a count that accumulates. The wrong-record line's field-by-field construction (25.2 to 25.13, 25.15) stays one property, since every field is read from the same two sources (the Matched_Result's diagnostics and the one extra read) under the same input; the privacy claim is folded into it rather than given its own property, because it is the same function's output being checked a second way, not a new behavior. The per-route, per-verdict JSON totals (25.14) are a separate property because they sum across a whole city's run rather than describing one line. The two-step draw's request shape and failure mapping (27.1 to 27.4, 27.6 to 27.10) stay one property: the choice of one request or two, which request each dialect sends, and how a failure of either step becomes a Draw_Failure are all one function's contract for one drawn position, the same way Property 4 already treats a dialect's candidate request as one contract. The unfinished-city line order (28.1 to 28.3, 28.5, 28.6) is a second, separate property from the existing continuation and write-gating properties (20, 21), because it is about what gets printed for one city, not about whether every city still runs or whether a file still gets written.

### Property 1: matchAddress and lookup agree with 0.7.0 only when the typed text already is the Geocoder's line

For any typed address and any scripted Geocoder and Feed replies that produce exactly one Geocoder match whose `matchedAddress` is sameLine-equal to the typed address, `lookup`'s state equals the state a frozen copy of the 0.7.0 `lookup` function gives for the same replies, and when both give an `answer`, the two Answers are deeply equal, field for field. For any typed address and single-match reply where the match is not sameLine-equal to the typed address, `lookup` returns the Confirm_Result instead of whatever 0.7.0 would have returned. For the same inputs, `matchAddress`'s state equals `lookup`'s state whenever that state is not `answer` (in which case `matchAddress` returns `matched` and `lookup` turns it into that `answer` with `buildAnswer`).

**Validates: Requirements 1.2, 1.3, 1.4, 1.5, 1.6, 1.8**

### Property 2: The Matcher never calls the layer date read, and never calls the Geocoder, the Feed or confirmation outside itself

For any spec and any typed address, `matchAddress` makes no call to `queryLayerEditDate`, and the set of Geocoder calls, Feed candidate-query calls and `confirmCandidates`/`rowPasses` calls made during a `lookup` call is exactly the set made during the `matchAddress` call that `lookup` performs; `lookup` itself initiates none of these three kinds of call directly.

**Validates: Requirements 1.6, 1.9**

### Property 3: A thrown error inside any Matcher step becomes source-unavailable

For any step of `matchAddress` (spec validation, the Geocoder call, the where builder, the Feed call, confirmation) replaced with a function that throws, `matchAddress` returns `{ state: 'source-unavailable' }` and no other state, and `lookup` returns the same.

**Validates: Requirements 1.7**

### Property 4: Every dialect requests and writes a usable Row_Id, and a missing one fails closed

For any candidate reply of any dialect in which every returned row carries a well-formed id value for that dialect's id column (a non-negative whole number for ArcGIS and CKAN, a non-empty string for Socrata), every row the Feed returns carries `row[ROW_ID_PROPERTY]` equal to that row's id as text. For any candidate reply in which at least one returned row's id value is missing, not a non-negative whole number (ArcGIS, CKAN) or not a non-empty text (Socrata), the Feed call returns `source-unavailable` and no row, including no Kept_Row, is ever produced from that reply.

**Validates: Requirements 2.1, 2.2, 2.5, 2.6**

### Property 5: The Row_Id never reaches a class, an Answer, or any response

For any kept rows and any spec, `classifyRecord`, `rowAddress` and `buildAnswer` produce identical results whether or not `row[ROW_ID_PROPERTY]` is present on the input rows, and the object `buildAnswer` returns has no property named `ROW_ID_PROPERTY` or any property not already present in the 0.7.0 `Answer` shape.

**Validates: Requirements 2.4, 2.7, 2.9**

### Property 6: Two or more Geocoder matches give a deduplicated, capped Choices_Result and no candidate request, and every other Non_Answer stays a bare state

For any list of 0 to 25 Geocoder matches, `matchAddress` returns `address-not-found` for an empty list, a `Matched_Result` path for exactly one match, and otherwise a `Choices_Result` whose `choices` is that list's `matchedAddress` values in order with exact-string duplicates removed, capped at the first 10, carrying `choicesCut: true` if and only if more than 10 distinct strings existed and otherwise no `choicesCut` property at all; and in this case no Feed request, confirmation call or Geocoder call beyond the first is made. For any match whose `matchedAddress` is missing or empty, the result is `source-unavailable` instead. Every Non_Answer other than the Choices_Result has exactly the one property `state`.

**Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.11**

### Property 7: A chosen Choice is looked up as any typed address would be

For any Choice string and any scripted Geocoder reply to that exact string, passing the Choice back into `lookup` or `matchAddress` as the typed address gives the same result that passing any other string producing that same scripted reply would give: one match answers normally, zero matches gives `address-not-found`, and two or more gives a fresh `Choices_Result`, never a second automatic pick.

**Validates: Requirements 3.9, 3.10**

### Property 8: sameLine is true exactly when the four steps make the two texts equal

For any two strings, `sameLine(typed, matched)` returns `true` if and only if upper-casing both with `asciiUpper`, turning every comma into a space, collapsing each run of white space into one space, and trimming both results gives two equal strings. For any string and a copy of it with its casing changed, its commas changed to spaces, or extra white space inserted or collapsed, `sameLine` still returns `true` against the original. For any string and a copy of it with a letter, digit or word added, removed or reordered (not only white space or casing), `sameLine` returns `false` unless that change happens to produce the same folded text by chance.

**Validates: Requirements 18.1, 18.2, 18.3, 22.2**

### Property 9: A single Geocoder match answers only when sameLine is true, and confirms otherwise, including on a confirmed line typed back

For any typed text and any single Geocoder match, `matchAddress` returns the Confirm_Result holding that match's `matchedAddress`, with no candidate query, when `sameLine(typed, matchedAddress)` is false, and proceeds to the candidate steps when `sameLine` is true. For any Confirm_Result's one choice, typing that choice back as the typed address and geocoding it to a single match whose text is itself, `sameLine` is true and the Matcher proceeds to the candidate steps rather than confirming again. For any confirmed line whose own geocode reply is a different single line, the Matcher returns a new Confirm_Result holding that different line, not the original.

**Validates: Requirements 18.4, 18.7, 18.8**

### Property 10: The Confirm_Result holds exactly one Geocoder string, and a single match yields exactly one of three outcomes

For any single Geocoder match, the Confirm_Result it produces has exactly the properties `state` and `choices`, with `choices` holding exactly one string equal to that match's own `matchedAddress`, no `choicesCut` property, and no class, record, coordinate or id. For any single Geocoder match, `matchAddress` returns exactly one of: a Matched_Result (only when `sameLine` is true), the Confirm_Result, or a Non_Answer from a later step, never two of these and never neither.

**Validates: Requirements 18.9, 18.10, 18.11, 18.12, 18.13, 18.14**

### Property 11: The Visitor_Pick confirms a Confirm_Result's one choice only when the Sampled_Row passes it, with no second confirmation

For any Sampled_Row and a Confirm_Result holding one choice with a scripted locality and row-geocode outcome, the Accuracy_Command types that choice back and calls the Matcher once more only when `rowPasses(spec, row, choiceLocality, choice, deps)` returns `'keep'`, and otherwise assigns `visitor-could-not-pick` with no further call. For any second Matcher result that is itself a Confirm_Result or a Choices_Result, the Accuracy_Command assigns the Outcome of that state and makes no third call.

**Validates: Requirements 19.1, 19.2, 19.3, 19.4**

### Property 12: Every row's first Matcher result is counted as started-as-confirm-address or started-as-more-than-one-address independently of its final Outcome

For any sequence of drawn rows with scripted first Matcher results, the count of rows whose first result was a Confirm_Result equals `startedAsConfirmAddress`, and the count of rows whose first result was a Choices_Result equals `startedAsMoreThanOneAddress`, regardless of what each row's second call, if any, returns.

**Validates: Requirements 19.5, 19.6**

### Property 13: rowPasses names one of eight Row_Verdict words, and maps down to confirmCandidates's 0.7.0 per-row decision exactly

For any spec, home key, target matched address and row, `rowPasses` returns exactly one of the eight named Row_Verdict words, chosen by the single branch in its own body that applies (town differs, ZIP differs, town unusable, ZIP unusable, address unusable, Geocoder match count not one, Geocoder match elsewhere, or keep). For the same inputs, mapping that word through `toConfirmResult` (`keep` to keep, every `unconfirmed-` word to unconfirmed, every `drop-` word to drop) corresponds exactly to whether a frozen copy of the 0.7.0 `confirmCandidates` body would have kept, left unconfirmed, or dropped that row, for every combination of town check, ZIP check and Geocoder reply outcome.

**Validates: Requirements 6.1, 24.1, 24.2, 24.3, 24.4, 24.5, 24.6, 24.7, 24.8, 24.9, 24.10**

### Property 14: The Visitor_Pick keeps a Choice only when the Sampled_Row's own address and locality geocode back to that Choice

For any Sampled_Row and any list of Choices with scripted per-Choice Geocoder replies (own locality and row-geocode outcome), the Visitor_Pick keeps exactly the Choices for which `rowPasses(spec, row, choiceLocality, choice, deps)` returns `'keep'`, never a Choice chosen by its position in the list or because it is first, and the Accuracy_Command resolves to the single kept Choice's re-lookup only when exactly one Choice is kept, to `visitor-could-not-pick` when zero or more than one are kept, and to `more-than-one-address` when the re-lookup is itself a Choices_Result.

**Validates: Requirements 6.2, 6.4, 6.5, 6.6, 6.7, 6.8**

### Property 15: Every drawn row lands in exactly one Outcome, and the class comparison runs only for Same_Record

For any combination of a drawn row's usable-address state, a Matcher or Visitor_Pick result and a Row_Id match, the Accuracy_Command assigns exactly one of `unresolved`, Same_Record, Wrong_Record, a Non_Answer state, or `visitor-could-not-pick`, never two and never none. For any Same_Record Outcome, the Accuracy_Command compares the class of `buildAnswer` over the Matched_Result's Kept_Rows against the row's own `classifyRecord` class and counts exactly one of same, more severe, or less severe, and counts the multi-record case only when that comparison is more-severe and more than one row was kept.

**Validates: Requirements 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 5.11**

### Property 16: Near-miss lookups are tried, capped, and counted only on a true re-match, confirmation or a pick otherwise

For any Same_Record row's own address, `buildNearMissForms` returns at most five forms, skipping any form it cannot build from that address, and the Accuracy_Command tries every form it builds, with no confirmation and no pick. A form whose first lookup returns a `Matched_Result` whose Kept_Rows include the drawn row's own Row_Id counts one `near-miss-matched`. A form whose first lookup returns a `Confirm_Result` or a `Choices_Result` counts one `near-miss shown for confirmation` and nothing against the city. Every form tried is counted once in `near-miss tried`, regardless of its result. Across a city's run, no more than 10 rows ever have their near-miss forms tried.

**Validates: Requirements 7.1, 7.2, 7.4, 7.5, 7.6, 7.7, 19.8**

### Property 17: The Address_Shape classification is exhaustive, exclusive and first-match, and the Choices locality and street split is exact

For any address text, `classifyShape` returns exactly one of the six named shapes, chosen by applying the six rules in their fixed order and returning the first that matches. For any list of two or more Choices, `choicesDifferOnlyByLocality` returns `true` exactly when every Choice's text before its first comma is identical across the whole list, and `false` otherwise.

**Validates: Requirements 8.1, 8.2, 8.3, 8.5**

### Property 18: The verdict is pass exactly when wrong-record, less-severe and near-miss-matched are all zero, and more-severe-one-record never occurs with one record

For any combination of `wrongRecord`, `classLessSevere`, `nearMissMatched` and `classMoreSevereMultiRecord` counts, a city's verdict is `pass` if and only if all four are zero or (for the last) do not occur on a single-record answer, and is otherwise `fail` with the reason chosen by the fixed priority order wrong-record, less-severe, near-miss-matched, more-severe-one-record. A city with `drawn` equal to 0 still reaches a verdict, and a nonzero `unresolved`, `visitor-could-not-pick`, `confirm-address`, `startedAsConfirmAddress`, `startedAsMoreThanOneAddress`, `nearMissShownForConfirmation`, or any other Non_Answer count never changes the verdict.

**Validates: Requirements 9.6, 9.7, 9.8, 9.9, 9.10, 9.11, 19.9, 19.12**

### Property 19: Progress and per-city output never carries an address, a Row_Id or a raw value

For any drawn row's address, Row_Id, raw field values and typed text, and for any sequence of accuracy outcomes, no line printed by the Accuracy_Command and no value written to either Accuracy_File contains that address text, that Row_Id, or any of those raw values, whether as a substring or as a JSON string value.

**Validates: Requirements 9.15, 11.1, 11.2, 11.3, 11.4, 11.5, 11.6**

### Property 20: `--all` runs every city even after an earlier one fails, and totals sum correctly

For any sequence of nine per-city outcomes where any subset does not finish (throws a draw error) and any subset fails its verdict, `main` under `--all` still invokes every city's run in Registry order regardless of an earlier city's outcome, and the printed total line's numeric fields equal the sum of the corresponding fields across the cities that did finish.

**Validates: Requirements 10.1, 10.2, 10.3**

### Property 21: The Accuracy_Files are written only when every city finished, and never otherwise

For any sequence of nine per-city outcomes, `--all --write` writes both `docs/accuracy.md` and `docs/accuracy.json` if and only if every city finished its run (regardless of whether every city passed its verdict), and when any city did not finish, neither file is written and any pre-existing content at those paths is left byte-for-byte unchanged.

**Validates: Requirements 10.4, 10.5**

### Property 22: No Detroit record's class changes under the new material codes

For any Detroit record generated with every possible combination of `PUBLICMATERIAL` and `PRIVATEMATERIAL` values drawn from the full set of codes (the 0.7.0 set, the six newly added codes, `NA`, and any other unlisted text), `classifyRecord`'s `overall` and `base` for that record under the 0.8.0 `detroit.json` equal its `overall` and `base` under a frozen copy of the 0.7.0 `detroit.json`.

**Validates: Requirements 12.8**

### Property 23: The demo block passes and fails exactly as the lookup outcomes dictate, and never throws past it

For any pair of lookup outcomes (an answer with a matching or mismatching class, a Non_Answer, or a thrown error) assigned to the two Demo_Table entries, the Prove_Command's demo block prints `demo: pass` if and only if both entries' lookups returned an answer whose class equals that entry's expected class, prints `demo: fail` otherwise, never raises past the demo block regardless of which entry threw, and the Prove_Command's final line is `m3: pass` if and only if every source block and the demo block each passed. This holds whether the entry's lookup answered directly or after `lookupWithConfirm` confirmed a line, since the rule looks only at the final result.

**Validates: Requirements 15.2, 15.3, 15.5, 15.6, 15.7, 15.8, 15.9, 15.10, 20.5**

### Property 24: The proof confirms a Choice only when it holds the building's check word, and never throws past the confirmation step

For any building's check word and any scripted Confirm_Result or Choices_Result, `lookupWithConfirm` prints `confirmed:` followed by the choice and types that choice back as the next typed address only when the result is a Confirm_Result whose one choice contains the check word (case-insensitive); it fails with `confirm-failed` and does not type anything back when the result is a Confirm_Result whose choice lacks the check word, and it fails with `confirm-failed` and never picks when the result is a Choices_Result. For any step inside `lookupWithConfirm` replaced with a function that throws, the block fails with a fixed failure kind and the throw never reaches the Prove_Command's own block loop.

**Validates: Requirements 20.1, 20.2, 20.3, 20.4, 20.7**

### Property 25: A failed draw is counted by its reason, the city keeps going up to the cap, and drawn plus failures equals the requested count

For any sequence of draw outcomes for one city, where each outcome is a successful row read or a Draw_Failure with a named reason, the Accuracy_Command counts each Draw_Failure under its own reason and continues to the next draw while the running total of Draw_Failures is at or below `Failed_Draw_Cap` (the larger of 3 and 10 percent of the requested count), and stops drawing, prints `error: too-many-failed-draws` and marks the city not finished the first time that total exceeds the cap. For any sequence where the cap is never exceeded, `drawn` equals the number of successful row reads, and `drawn` plus the sum of `drawFailures` equals the requested count. No Draw_Failure is ever counted in any Outcome or in the median time.

**Validates: Requirements 23.1, 23.2, 23.3, 23.4, 23.5, 23.6, 23.8, 23.9**

### Property 26: A failed space read ends the city at once, with no draw and no Draw_Failure counted

For any city whose `querySampleSpace` call fails with a named reason, `runAccuracy` ends that city immediately with `error: <reason>`, makes no draw, counts no Draw_Failure, and marks the city not finished, regardless of the requested count.

**Validates: Requirements 23.7**

### Property 27: The wrong-record line's fields come only from the Matched_Result's diagnostics and one bounded extra read, and never carry an address, a Row_Id or a raw value

For any Wrong_Record built from a scripted Matched_Result (its diagnostics, kept rows and matched address) and a scripted outcome for the one extra read by Row_Id, `buildWrongRecordLine` sets `route` to the Route that produced the result, `candidates`/`kept`/`unconfirmed` to the diagnostics' own counts, `drawn-in-candidates` and `drawn-verdict` to whether and how the drawn Row_Id appears among the diagnostics' candidates, `kept-with-drawn-address-text` to the count of kept rows whose address text equals the drawn row's own address text after trimming and upper-casing only, `drawn-city-field` to whether the spec declares a locality city field and whether the drawn row's value for it is blank, and `drawn-row-still-readable` to whether the extra read by Row_Id returned a row, set to `no` on any failure of that read without counting a Draw_Failure or ending the city. For any such wrong-record line and any underlying address, Row_Id or raw field value, the printed line never contains that address, that Row_Id or any of those raw values, as a substring or otherwise; a Wrong_Record's printing of this line never changes the city's `fail wrong-record` verdict.

**Validates: Requirements 25.2, 25.3, 25.4, 25.5, 25.6, 25.7, 25.8, 25.9, 25.10, 25.11, 25.12, 25.13, 25.15**

### Property 28: Wrong-record counts per Route and per drawn-verdict word in the published files equal the sum of the printed lines

For any sequence of Wrong_Record outcomes across a city's run, each carrying its own Route and its own `drawn-verdict` word (including `not-a-candidate`), the `wrongRecordByRoute` and `wrongRecordByDrawnVerdict` counts written to `docs/accuracy.json` for that city, and summed into the total, equal the counts of `wrong-record:` lines printed with each Route and each `drawn-verdict` word.

**Validates: Requirements 25.14**

### Property 29: The draw read sends one request for ArcGIS and CKAN, and the Id_Step then the Row_Step for Socrata, with no request reading every field at an offset

For any dialect and any drawn position, `queryRowAt` for ArcGIS or CKAN sends exactly one request, built by `dialect.rowAtUrl`, asking for the Row_Id column alongside every accuracy field in that one request. For any drawn position with the Socrata dialect, `queryRowAt` sends exactly two requests in order: first the same Id_Step request `queryAddressAt` would send for that position (selecting only the row id, no accuracy field, at that position's offset), then, only when the Id_Step returns a usable row id, a Row_Step request selecting every accuracy field filtered to that one id, with no request in this sequence selecting every accuracy field at an offset. For any scripted success or named failure of the Id_Step, and any scripted success or named failure of the Row_Step, `queryRowAt`'s result equals the `RowAtOutcome` that a failure of the first failing step alone would produce (a Draw_Failure under that step's own reason when a request fails, `bad-shape` when the Id_Step's row carries no usable id, `bad-shape` when the Row_Step returns no row for that id, and the Row_Step is never sent after a failed or idless Id_Step).

**Validates: Requirements 4.9, 27.1, 27.2, 27.3, 27.4, 27.6, 27.7, 27.8, 27.9, 27.10**

### Property 30: An unfinished city prints its Draws_Failed_Lines, then its error line, and nothing after

For any city whose run stops before finishing, whether from exceeding the Failed_Draw_Cap or from a failed Space_Call, and any combination of Draw_Failure counts per reason including zero Draw_Failures, the Accuracy_Command prints `draws failed: <total>` and one `draws failed <reason>: <n>` line for every named reason (0 when that reason did not occur), followed by exactly one `<key> error: <reason>` line and no further line for that city, with the same label words a finished city's report uses for its own `draws failed` lines.

**Validates: Requirements 28.1, 28.2, 28.3, 28.5, 28.6**

## Error Handling

Every failure stays a named non-answer, a named Outcome, or a fixed error kind, with no class or address riding along (C1, C3, C4, C40).

| Situation | Result |
|---|---|
| Geocoder returns zero matches | `address-not-found` |
| Geocoder returns two or more matches | `Choices_Result`, no candidate request |
| A Geocoder match in that list has no usable `matchedAddress` | `source-unavailable` |
| Geocoder returns one match and `sameLine(typed, matchedAddress)` is false | `Confirm_Result` with that one line, no candidate request |
| The confirmed line geocodes to another single line | `Confirm_Result` again with the new line |
| The Visitor_Pick cannot confirm the one line (the Sampled_Row fails `rowPasses`) | Outcome `visitor-could-not-pick`, no further call |
| The confirmed line comes back as a second `Confirm_Result` or `Choices_Result` | Outcome is that state, no second confirm or pick |
| A near-miss form gets a `Confirm_Result` or `Choices_Result` | Counted as `near-miss shown for confirmation`, no failure |
| A city does not finish in an `--all` run | That city's Draws_Failed_Lines, then `<key> error: <reason>` with the fixed kind only, the other cities still run |
| A Socrata draw's Id_Step fails, or its reply row has no usable id | One Draw_Failure under the Id_Step's own reason (`bad-shape` for a missing id), the Row_Step is not sent |
| A Socrata draw's Row_Step fails, or finds no row for the id | One Draw_Failure under the Row_Step's own reason (`bad-shape` for no row) |
| The proof gets a `Confirm_Result` whose line lacks the building's check word | Block fails with `confirm-failed`, the line is not typed back |
| The proof gets a `Choices_Result` | Block fails with `confirm-failed`, nothing is picked |
| `quoteLiteral`/style refuses a value, or no spec/where can be built | `no-exact-match`, no request |
| Candidate reply missing a usable Row_Id on any row | `source-unavailable` for the whole candidate query |
| Candidate reply incomplete (hit the row cap) | `could-not-confirm-unique-match` |
| No candidate rows, or none kept | `no-exact-match` |
| An unconfirmed row reads more severe than every kept row | `could-not-confirm-unique-match` |
| A thrown error anywhere inside `matchAddress`'s steps | `source-unavailable` |
| The accuracy draw's space read (`querySampleSpace`) fails | `error: <reason>`, that city ends at once, not finished |
| A single row's draw fails (timeout, transport limit, Feed error or a malformed reply) | One Draw_Failure counted under its reason, the city keeps going |
| Draw_Failures for a city exceed `Failed_Draw_Cap` | `error: too-many-failed-draws`, that city not finished |
| The one extra read of a Wrong_Record's own row fails | `drawn-row-still-readable=no` in the wrong-record line, not a Draw_Failure, the city keeps going |
| A drawn row has no usable address or `sampleInput` gives none | Outcome `unresolved`, no Matcher call |
| The Matcher's Choices_Result cannot be resolved by the Visitor_Pick | Outcome `visitor-could-not-pick` |
| A Near_Miss_Form cannot be built from the row's address | Skipped, not counted in `near-miss tried` |
| `--write` without `--all`, or any other unrecognized argument shape | Usage line, exit 2, no network call |
| An unknown or empty source key | `error: unknown-source`, exit 1, no network call |
| Any city did not finish and `--write` was given | Neither Accuracy_File is written, earlier files unchanged |
| A file write fails | `error: write-failed`, exit 1 |
| Detroit's gate reports an unlisted value other than `NA` | Reported to the owner; no key is added without a decision |
| Detroit's before/after census or crosscheck totals differ | Reported with its rows; no map is tuned to remove the difference |
| The demo block's lookup throws or gives a non-answer | That entry marked failed, `demo: fail`, never raises past the block |

## Testing Strategy

**Library**: `fast-check`, matching every existing property test in `packages/sources/test`. Property tests run at `RUNS_HEAVY` (1000 iterations) where a rule has many inputs (Property 1, 4, 6, 8, 9, 13, 14, 15, 18, 22, 25, 27, 29, anything comparing full spec, row or reply combinations) and at `RUNS` (100) for smaller, already-bounded domains (Property 3, 7, 10, 11, 12, 16, 17, 19, 20, 21, 23, 24, 26, 28, 30). Each test is tagged:

**Feature: address-match, Property N: `<property text>`**

**Unit and integration tests** (not properties, following the existing split in this package):

- `lookup.matchAddress.test.ts`: `matchAddress` exported and returning a `Matched_Result` for a known-good scripted reply; `lookup` delegating to it; the exact Choices_Result shape for a hand-built two-match reply; the exact Confirm_Result shape for a hand-built corrected single match; the three `sameLine` examples of Requirement 22.1 run through `lookup` end to end.
- `address.sameLine.test.ts`: the three worked examples of Requirement 22.1, and that `sameLine` holds no table of street types.
- `accuracy.confirm.test.ts`: `started as confirm-address` and `started as more-than-one-address` counted from hand-built first results; the accuracy outcomes of Requirement 19 (confirmation applied only when the Sampled_Row passes, `visitor-could-not-pick` otherwise, no second pick); `near-miss-matched` counting only a first lookup that answers with the drawn record, `near-miss shown for confirmation` counting a first Confirm_Result or Choices_Result, and only the first failing the city; `error: <reason>` printed for an unfinished city inside `--all`.
- `prove.confirm.test.ts`: `lookupWithConfirm` confirming a Choice that holds the check word and printing `confirmed:`, failing a block whose Choice lacks the word, and failing a block that returns a Choices_Result.
- `feed.rowId.test.ts`: the exact candidate request text for each dialect, showing `OBJECTID`, `:id` or `l."_id" AS _id` is requested; the exact written `__rowId` value for a representative row of each dialect.
- `confirm.rowPasses.test.ts`: one example per Row_Verdict word (`drop-town-differs`, `drop-zip-differs`, `drop-geocodes-elsewhere`, `unconfirmed-town-unusable`, `unconfirmed-zip-unusable`, `unconfirmed-address-unusable`, `unconfirmed-geocoder-matches-not-one`, `keep`), and that `toConfirmResult` maps each to the same keep/unconfirmed/drop result as 0.7.0.
- `accuracy.cli.test.ts`: both accepted argument forms; each usage-error shape (0 args, `--write` without `--all`, a non-numeric count, more than 100); `error: unknown-source` with a fetch-call counter at 0; the exact per-city report text for one hand-built `CityCounts`; the exact `docs/accuracy.md` and `.json` content for one hand-built set of nine cities; a city whose `querySampleSpace` call fails ending with `error: <reason>` and no draw.
- `accuracy.drawFailure.test.ts`: a city that hits each `DrawFailureReason` under the cap and still finishes; a city whose Draw_Failures exceed `Failed_Draw_Cap` printing `error: too-many-failed-draws` and not finishing; `drawn` plus `drawFailures` equaling the requested count.
- `accuracy.wrongRecord.test.ts`: one hand-built Wrong_Record for each field of the wrong-record line (each Route, each `drawn-verdict` word including `not-a-candidate`, a readable and an unreadable re-read, each `drawn-city-field` value, each class comparison), checked against the exact printed line and against the `wrongRecordByRoute`/`wrongRecordByDrawnVerdict` counts in `docs/accuracy.json`.
- `prove.demo.test.ts`: the exact demo block lines for one scripted pass and one scripted fail, and that `npm run prove` still runs nine source blocks plus the demo block.
- `detroit.materials.test.ts`: the six new keys read as stated and `NA` still reads unknown, as fixed examples.
- `buildings.demo.test.ts`: `DEMO` is not imported by `record-fixtures.ts` (a scan-style import check); the privacy scan accepts both demo addresses in the same locations as the nine public buildings.
- `feed.queryRowAt.test.ts`: for ArcGIS and CKAN, that `queryRowAt` sends exactly one request; for Socrata, the exact Id_Step request text and the exact Row_Step request text, in that order, with neither request selecting every accuracy field at an offset; one example per named failure of the Id_Step and the Row_Step, and an Id_Step row with no usable id sending no Row_Step request; that `sample.ts`'s own requests are unchanged.
- `accuracy.unfinished.test.ts`: the exact Draws_Failed_Lines and `error:` line, in that order, for an unfinished city stopped by the cap and for one stopped by a failed Space_Call, including the case with zero Draw_Failures; that no further line for that city follows the `error:` line.

**Property tests**: one file per property above, following the one-file-per-concern convention (for example `matchAddress.property.test.ts`, `rowId.property.test.ts`, `choices.property.test.ts`, `sameLine.property.test.ts`, `confirmAddress.property.test.ts`, `rowPasses.property.test.ts`, `visitorPick.property.test.ts`, `visitorPickConfirm.property.test.ts`, `accuracy.outcome.property.test.ts`, `nearMiss.property.test.ts`, `addressShape.property.test.ts`, `accuracy.verdict.property.test.ts`, `accuracy.privacy.property.test.ts`, `accuracy.all.property.test.ts`, `detroit.materials.property.test.ts`, `prove.demo.property.test.ts`, `prove.confirm.property.test.ts`, `accuracy.drawFailure.property.test.ts`, `accuracy.spaceFailure.property.test.ts`, `accuracy.wrongRecordLine.property.test.ts`, `accuracy.wrongRecordTotals.property.test.ts`, `feed.queryRowAt.property.test.ts`, `accuracy.unfinished.property.test.ts`). Generators reuse `test/helpers/generators.ts` (`sourceSpec`/`wideSourceSpec`, `geocoderMatch`, `feedRow`) wherever the shape matches, and add new, narrowly-scoped generators only for Row_Id values, Choice-string lists, Address_Shape text, `CityCounts` combinations, pairs of strings for `sameLine` (one built as a folded-equal mutation of the other, one built as an unrelated string), sequences of draw outcomes mixing successful reads with each `DrawFailureReason`, scripted Id_Step/Row_Step outcome pairs for the Socrata draw, and `MatchDiagnostics` combinations for the wrong-record line.

Every existing test keeps its run count or higher (Requirement 16.14); no existing test is edited beyond the exact-shape updates Property 6 and the Choices_Result addition require (Requirement 16.13).
