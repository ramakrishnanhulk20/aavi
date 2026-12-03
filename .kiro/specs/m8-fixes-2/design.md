# Design Document

## Overview

M8 part 2 is a set of independent fixes on top of the 0.11.2 engine and the site that uses it, plus one measurement (Requirement 17) that changes no file. None of them add a feature. Each closes one gap between the code and `docs/security/threat-model.md`. The fixes group into four areas:

- **Structural change detection (Requirements 1, 2, 3).** Today the field-list fingerprint is built from an ad hoc field list (`fingerprintFields`) that is not the same list `checkDuplicateFields` uses, and a coded-value domain is hashed by its codes only, so a city can swap what a code means without changing the hash. This design makes one function list a spec's covered fields, used everywhere a fingerprint is taken, and makes the hash cover each coded value's label as well as its code. The scheme name moves from "fields-v1" to "fields-v2" so a stale cached hash cannot be mistaken for a hash with coded-value labels in it. Detroit's proof number gets the same field check Detroit's lookups already get.
- **Classification correctness (Requirement 4, 5).** A raise-only field whose exact value is not in its class map today reads as doing nothing (the field is dropped from consideration), so a new variant such as "LEAD GOOSENECK" could leave an answer milder than the city's own words say. This design adds a word-level predicate, already written and tested for reporting, as the one used by the classifier itself at run time. Requirement 5 closes a narrow address-matching gap: a fraction or letter suffix on the house number is not compared locally, so a geocoder correction between "123" and "123 1/2" can match the wrong home.
- **Site correctness and hardening (Requirements 6 through 13).** `countDrops` undercounts drops when lead rises while unknown falls, or the reverse, because the current rule sums the two classes before comparing, and it ignores the package version. The rule moves into the engine, so the site and the Crew App share one copy. The scope check for agent pull requests misses structural keys outside the hand-picked list. The per-instance rate limiter can let more than 20 draws through for a label whose own cap is at or below 20, and does not apply a label's own cap when it is at or below 20. The live-site proof script accepts an answer missing most of its keys. Every Postgres client in `apps/web` can be redirected by a `PG`-prefixed environment variable the Env_Module never approved, or by a parameter inside the database URL. The counter-store requester has no hard stop on reading an oversized reply. The onboarding guide names a step, editing `src/specs.ts`, that no longer exists. Finally, the site has no documented way to run locally.
- **Count refresh deadline, leftover files, accuracy version and Norfolk (Requirements 14 to 17).** The two steps of a count refresh each get their own 20 seconds, so a refresh can run for 40. They move to one shared deadline. `.vt.json` is ignored by git and one comment returns to the function it describes. The accuracy files name the engine version that produced them. A measurement of Norfolk's refusals decides whether the cause is Norfolk's server or our code, and changes nothing.
- **Versioning, agent steps and Owner steps (Requirement 18).** The order is: first checkpoint, fingerprints, tests re-run, prove, the version task, the fix tasks (fixes A to G and I, and the Norfolk investigation J), second checkpoint, a fingerprint re-run if fix E changes any shipped spec's covered list, second prove, crosscheck, accuracy, and the change report. The agent runs `npm run fingerprint -- <key>` and copies each printed value into `fieldsHash`, runs `npm run prove`, runs `npm run crosscheck`, runs `npm run accuracy -- --all 100 --write` (Requirement 18.10 changed this from 20 rows per city), and reports every lookup whose answer changed. Only the deploy and `prove:live` are Owner steps. The version task changes no version number before it runs, and it starts only when the Owner says `kiro-power` is done. It sets the engine version to 0.12.0 in `packages/sources/package.json`, changes only the `@aavi/sources` pin in `apps/web/package.json`, and changes only the `@aavi/sources` entries in `package-lock.json`. The version of `apps/web` stays 0.1.0. No task touches `packages/power` or the root `package.json`, runs `npm install`, or runs git. See "Task ordering and ownership" below.
- **Second wave (Requirements 19 to 27).** The Owner added seven more fixes after the first wave ran, and they correct earlier text of this design. A suffix the reader cannot read is no longer "no suffix" (Requirement 19). The word rule splits where a letter meets a digit, and a denial reaches only the next word (Requirement 20). A hedged lead word in a raise-only part lifts the answer to unknown (Requirement 21). One 30-second deadline covers a whole lookup (Requirement 22). Every outside text a command prints is escaped (Requirement 23). `storeSettings` refuses port 0 (Requirement 24). The deploy guide states the owner URL form (Requirement 25). Requirement 26 sets the test rule for these fixes, and the final runs are set by Requirement 27. The sections below that these fixes replace say so in place.

## Architecture

No new module, process or external call is introduced. Every fix sits inside `packages/sources` (the engine) or `apps/web` (the site), each already described in `docs/security/threat-model.md` C8: one normalizer and classifier, imported by the site and never copied.

```mermaid
flowchart TB
    subgraph engine [packages/sources]
        feed[feed.ts: queryFieldList, fieldFingerprint, fingerprintFields]
        spec[spec.ts: checkDuplicateFields]
        parts[parts.ts: declaredParts]
        classify[classify.ts: classifyRecord]
        leadword[leadWordPredicate: namesLead, namesGalvanized]
        addr[address.ts: readSuffix, splitMatched, rowAddress]
        confirm[confirm.ts: rowPasses]
        route[route.ts: checkFields]
        sample[sample.ts: checkSample]
        agentscope[scripts/agent-scope.ts]
        fingerprint[scripts/fingerprint.ts]
        gate[scripts/gate.ts]
        drops[countDrops.ts: countDrops, CountDrop, CountFall]
        deadline[deadline.ts: startDeadline, remaining, stepLimit]
        net[net.ts: guardedFetch]
    end
    subgraph site [apps/web]
        cities[src/cities.ts: shapeCities]
        countroute[app/api/count/route.ts]
        limits[src/limits.ts, src/fallbackLimiter.ts]
        db[src/db.ts]
        provelive[scripts/prove-live.ts]
    end
    spec --> feed
    feed --> parts
    route --> feed
    sample --> route
    countroute --> route
    classify --> leadword
    addr --> confirm
    cities --> drops
    fingerprint --> feed
    gate --> feed
    agentscope --> parts
    net --> deadline
    route --> deadline
```

The one new cross-cutting piece is `fieldCoverage(spec)` (Requirement 1), replacing today's two separate lists (`fingerprintFields` in `feed.ts` and the list `checkDuplicateFields` builds by hand in `spec.ts`). Everything that today calls `fingerprintFields` switches to this one function, imported from the one place it is defined.

## Components and Interfaces

### `fieldCoverage` (new, in `packages/sources/src/feed.ts`)

```typescript
export function fieldCoverage(spec: SourceSpec): string[]
```

Returns the live names a spec's fingerprint must cover, each written the way the dialect's server writes it. The list holds `addressField`, every field named by `declaredParts(spec)`, `exclude.field`, `houseNumberField`, `fractionField`, `unitField`, `cityField`, `zipField`, the `asOf.field` of a row-field spec, and every join key (`addressTable.key` and `leadKey`) of a spec that joins tables (Requirements 1.1, 1.4). It is built once from the Spec_Field_Lister, so the list `checkDuplicateFields` uses and the list the fingerprint uses are the same function.

The function works on pairs of a table and a name, not on bare names. Each field is tagged with the table the spec reads it from, `address` or `lead`, and the pair is turned into a live name by `fieldListPrefix` (below). Duplicates are removed only after the prefix is added. A name that the spec reads from both tables therefore appears twice, once as `a.<name>` and once as `l.<name>`, and is never folded into the address table's entry (Requirement 1.13). The same rule covers every other name read from both tables, and not only the keys. For a spec whose `addressTable.key` equals `leadKey`, the list holds both prefixed names, so a change to the lead table's key field changes the fingerprint (Requirement 1.14). For a spec with no address table, every name is plain and the pair's table is ignored.

`fingerprintFields` is removed; every caller (`checkFields` in `route.ts`, `sample.ts`, `scripts/fingerprint.ts`, `scripts/gate.ts`) switches to `fieldCoverage`.

### `specFingerprint` (new, in `packages/sources/src/feed.ts`)

```typescript
export function specFingerprint(spec: SourceSpec, liveFields: readonly FieldInfo[]): string | 'fields-missing'
```

The one place a spec's covered names are matched against a live field list and hashed. It:

1. Builds `covered = fieldCoverage(spec)`. For a joined CKAN spec each entry already carries its `a.` or `l.` prefix, so a name read from both tables is two entries.
2. Looks up each covered entry in `liveFields` under exactly that name. The prefix was chosen once, in `fieldCoverage`, with the same rule `ckan.ts`'s `column()` applies to queries (Requirement 1.5).
3. If any prefixed name is missing from `liveFields`, returns `'fields-missing'`, never a hash, so a caller can never mistake a short list for a real fingerprint (Requirement 1.6, 1.7, 1.8; C3's "no code path supplies a default class" extends here to "no code path supplies a default fingerprint").
4. Otherwise returns `fieldFingerprint(liveFields.filter(f => covered.includes(f.name)))`.

`checkFields` (`route.ts`), `fingerprint.ts`, and `gate.ts` each switch from their own ad hoc "filter the live list by a covered-names set, then hash" to calling `specFingerprint` once. This is the only change to each of those three call sites; their surrounding control flow (what a `'source-changed'` or `fields-changed` result does) is unchanged.

```typescript
// route.ts, after the change
export async function checkFields(spec: SourceSpec, deps: Deps = {}): Promise<'ok' | 'source-unavailable' | 'source-changed'> {
  const read = await cachedFieldList(spec, deps);
  if (read.kind !== 'fields') return 'source-unavailable';
  const live = specFingerprint(spec, read.fields);
  if (live === 'fields-missing') return 'source-changed';
  return live === spec.fieldsHash ? 'ok' : 'source-changed';
}
```

A field missing from the live list and a field present but changed are both `'source-changed'` to the caller, matching C14's existing wording ("a covered field missing from the live list counts as a change"), so this is not a new outward state, only a new named reason inside `specFingerprint` that the two existing paths (`'fields-missing'` and "hash differs") both collapse to.

### CKAN prefixed lookup (ties into `fieldCoverage` and `specFingerprint`, Requirement 1.5)

`ckan.ts` exports no column-prefix helper today; `column(spec, field)` is file-private. `fieldCoverage` needs the same rule without duplicating it, so `ckan.ts` gains one small exported helper that takes the table the field is read from:

```typescript
// ckan.ts
export type SpecTable = 'address' | 'lead';

export function fieldListPrefix(spec: SourceSpec, table: SpecTable, field: string): string {
  if (spec.addressTable === undefined) return field;
  return table === 'address' ? `a.${field}` : `l.${field}`;
}
```

The caller names the table. The helper no longer guesses it by comparing the field name with the address fields, because that guess puts a name read from both tables under the address prefix only, which is the bug in Requirement 1.13. `fieldCoverage` calls the helper once per (table, name) pair. `column()` in `ckan.ts` also calls it with the table of the field it is quoting, so the query and the fingerprint share one rule (`column` becomes a thin wrapper that quotes the result, a refactor of an existing private function and not a behavior change to any query). ArcGIS and Socrata specs have no address table, and the function is the identity for them.

### Coded values: code and label together (Requirement 2)

`arcgis.ts`'s `codesOf` currently returns `string[]` of codes alone. It changes to return the code and label pair:

```typescript
// arcgis.ts
interface CodedValue { code: string; label: string }
function codesOf(domain: unknown): CodedValue[] | undefined
```

A coded value with no label (`value.name` absent or not a string) returns `{ code, label: '' }` (Requirement 2.2). `FieldInfo.codes` changes shape from `readonly string[]` to `readonly CodedValue[]` in `feed.ts`'s exported type; `queryFieldList`'s shared validation (today: "codes is an array of strings") becomes "codes is an array of `{code, label}` objects, each field a string", and the stable sort by code point now sorts `CodedValue[]` by `code` (ties broken by `label`, so sort order is deterministic when two codes collide, which `codesOf`'s own de-duplication by code makes impossible today but the sort comparator should not assume).

`fieldFingerprint` hashes each `FieldInfo` as `[name, type, codes]`, where `codes` becomes `[[code, label], ...]` instead of `[code, ...]` (Requirement 2.4).

`censusRow.ts`'s `fieldEntriesOk`/`codesOk` (used to validate a `FieldsDayRow` the Crew App wrote) changes alongside: the stored shape only needs to accept whatever `fieldFingerprint` was fed, so `codesOk` loosens from "array of strings" to "array of `{code: string, label: string}` objects, each with exactly those two string keys", matching the new wire shape the Crew App will send once it is built against 0.12.0. `censusRow.ts` is not itself under test for the new coded-value hashing: it just needs to accept the new field shape without widening what it accepts beyond that shape.

### `FINGERPRINT_SCHEME` (Requirement 2.5, 2.6)

```typescript
// feed.ts
export const FINGERPRINT_SCHEME = 'fields-v2';
```

A plain exported constant, bumped from the implicit "fields-v1" behavior of 0.11 (coded values hashed by code alone) to "fields-v2" (coded values hashed by code and label). Nothing reads this constant at run time in this design: it exists so a future change to `fieldFingerprint`'s inputs has a name to bump, and so a test can pin today's sample hash against today's scheme name (Requirement 2.9). The design does not use it to gate behavior, because within one version there is only one scheme.

### Lead words raise the answer at run time (Requirement 4)

`namesLead` and `namesGalvanized` already exist, in `packages/sources/test/leadWordPredicate.property.test.ts`, written as the oracle a test applies to the live specs. They move to `packages/sources/src/leadWord.ts` and are exported from `src/index.ts`. The move changes one rule, the denial rule below. The test file imports them back from `src` instead of defining them (Requirement 4.1, 4.2); `leadWordHit`, used only by `specs.leadWordHits.test.ts`'s reporting, stays in the test file since it is a test-only convenience, not an engine rule.

`classify.ts`'s `readPart`/`applyRaise` path changes for a raise-only part whose raw value's key is not in its `classMap`. Today `readValue` returns `'unknown'` for any value not listed, and `applyRaise` only reacts to `'lead'` or `'galvanized-requiring-replacement'` already present in the raise list, so an unlisted raise-only value of `'unknown'` never raises anything. The fix adds one more raise reason, decided from the raw value itself rather than from the classified value:

```typescript
// classify.ts
// The Word_Rule_Class of a raise-only value (Requirements 20 and 21). A hedged lead name is unknown and
// the galvanized word in the same value does not also apply. It applies listed or not.
function wordRuleClass(raw: unknown): 'lead' | 'unknown' | 'galvanized-requiring-replacement' | null {
  const key = engineKeyFor(raw);
  if (key === null) return null;
  if (hedgedLead(key)) return 'unknown';
  if (namesLead(key)) return 'lead';
  if (namesGalvanized(key)) return 'galvanized-requiring-replacement';
  return null;
}
```

`readPart` for a raise-only part computes both `class` (from the class map, as today, Requirement 4.5 unchanged for official parts) and, separately, the Word_Rule_Class of the raw text. The class the part reports is the more severe of the two, whether or not the class map lists the value (Requirement 21.5). `applyRaise` takes the raise list's classes plus this text-derived reason:

```typescript
function applyRaise(base: Class, raiseClasses: readonly Class[], raiseText: readonly (Class | null)[]): Class {
  const fromText = raiseText.filter((c): c is Class => c !== null);
  const reasons = [...raiseClasses, ...fromText];
  if (reasons.includes('lead')) return 'lead';
  if (base === 'unknown' && reasons.includes('galvanized-requiring-replacement')) return 'galvanized-requiring-replacement';
  // Only a text-derived unknown lifts the base. A listed value whose class is unknown still raises nothing,
  // as before (Requirement 21). The lift changes no base at or above unknown.
  if (severityOf(base) < severityOf('unknown') && fromText.includes('unknown')) return 'unknown';
  return base;
}
```

A raise-only value that is listed in its class map keeps today's behavior unchanged (its listed class already flows into `raiseClasses`; Requirement 4.3's "as it does for a listed value" phrasing is satisfied because a listed lead value and an unlisted-but-lead-naming value now take the same path into `reasons`). A raise-only value absent from the map and naming neither lead nor galvanized leaves the base class untouched and the raw text is shown exactly as read, because `readPart` already carries `raw` through unchanged (Requirement 4.6). An official part absent from its map is untouched by this change: `readValue` still returns `'unknown'` for it, with no text-based override (Requirement 4.5), because C1 and C2 both key non-lead strictly off the spec's own list for official fields, and widening that would let the engine, not the city's published record, decide a positive class.

**Word rule and denial rule (Requirements 4.10, 4.12, 20 and 21).** This replaces the first version, which took runs of letters and digits and let a Denial_Word anywhere in the value stop the name. The predicate splits the normalized value into words at every change between a letter and a digit and at every other character. "PB1" is the words PB and 1. "3/4LEAD" is 3, 4 and LEAD. "GSLRR2" is GSLRR and 2.

- A value names lead when it holds a LEAD or PB word that has no Denial_Word directly before it. The Denial_Words are NON, NOT, NO, UNLIKELY and UNLILKELY. A Denial_Word stops only the one LEAD or PB word that follows it. "NOT LEAD OR PB" names lead through PB. "LEAD - NOT REPLACED" and "PB, NO GOOSENECK" name lead, because the denial word sits after the lead word or before a word that is not lead.
- Galvanized has no denial. A value names galvanized when it holds a word that matches `GALVANIZED_WORD`, which goes back to letters only, so "GIP1", "1GALV" and "GSLRR2" name galvanized and "NO LEAD, GALVANIZED" on an unknown base answers galvanized requiring replacement.
- This is the C2 direction. The word split and the narrower denial keep every name that the city's text carried, and a denial no longer reaches past the next word, so these two changes never make a value read milder than the first version did.

```typescript
// leadWord.ts
const DENIAL_WORDS: ReadonlySet<string> = new Set(['NON', 'NOT', 'NO', 'UNLIKELY', 'UNLILKELY']);
const HEDGE_WORDS: ReadonlySet<string> = new Set(['LIKELY', 'COULD', 'UNKNOWN']);

// Split at every letter-digit change and at every other character, so "PB1" and "3/4LEAD" keep their word.
function words(key: string): string[] {
  return key.match(/[A-Z]+|[0-9]+/g) ?? [];
}

// A denial reaches only the lead word directly after it.
function leadIndexes(w: readonly string[]): number[] {
  const at: number[] = [];
  w.forEach((x, i) => {
    if ((x === 'LEAD' || x === 'PB') && !(i > 0 && DENIAL_WORDS.has(w[i - 1] as string))) at.push(i);
  });
  return at;
}

export function namesLead(key: string): boolean {
  return leadIndexes(words(key)).length > 0;
}

export function hedgedLead(key: string): boolean {
  const w = words(key);
  return leadIndexes(w).length > 0 && w.some((x) => HEDGE_WORDS.has(x));
}
```

`namesLead` answers one question, whether the value names lead. The hedge list exists in this file only, and only `hedgedLead` reads it. Every code path and test that decides whether a value names lead calls these two functions and keeps no word list of its own (Requirements 4.12, 20.11). On the St. Louis spec with a non-lead base, "LIKELY LEAD", "LEAD, STATUS UNKNOWN" and "COULD BE LEAD" give unknown (Requirement 21), and "NON-LEAD", "NOT LEAD" and "NO LEAD" raise nothing and leave the answer unchanged (Requirements 4.13 and 21.14). The three St. Louis raise-only values "LIKELY LEAD", "LEAD, STATUS UNKNOWN" and "COULD BE LEAD" on a non-lead base give unknown, never lead. The three raising cases fail on today's code.

Crosscheck effect to expect. Under the new word split, some live values name lead or galvanized that did not under task 23, and a Denial_Word no longer cancels a distant lead word. Both raise the class. Requirement 21 is the one change that can give a lower class than task 23 gave: a hedged raise-only value that named lead under task 23 now gives unknown. The Owner chose that on 3 December. The comparison that matters for C2 is against what the Class_Map alone gives, and a hedged value is never below that. The crosscheck lists every row whose class changed under Requirements 20 and 21, by city, value and count, so the Owner sees each change (Requirement 27).

**Raw value as written (Requirement 4.11).** `readPart` carries the raw text through to the answer exactly as the city wrote it, whether or not the value raised the class. The normalized key is used only to decide the raise.

**Exception list (Requirements 4.7, 4.15 and 21.7, 21.8).** The Class_Map spec test imports the predicate from `src` and applies it to the official keys of every Spec. It flags every official key that names lead and is not in the lead class. For each flagged key the task either moves the key to the lead class or adds it to the reviewed `EXCEPTIONS` list in `specs.leadWordHits.test.ts` with a one-line reason, for example an official "Lead Status Unknown" that the city's own category maps to unknown. The list may hold only keys of official parts, and the test refuses a key of a raise-only part. The first version of this section kept every entry that existed on 18 November. That is replaced: the 3 official entries stay (detroit `FEDERALCLASSIFICATION` "Lead Status Unknown", the denver `lsli_final_lead_cat` key, nys `sl_category` "Unknown - Lead Status Unknown"), because the city's official class decides. Every raise-only entry leaves, whatever the count. The known parts are dallas `utilmaterial` and `custmaterial` and nys `current_public_side_sl` and `customer_sl_material`, and any other raise-only key goes with them. A raise-only key needs no exception because the word rule reads it at run time: the part's class is the more severe of its map class and its word-rule class, so a listed value that maps to non-lead and names lead still lifts the answer. For the raise-only keys the test checks the run-time answer instead: for each listed raise-only key that names lead, the classifier given a non-lead base answers at least unknown. The task reads the list before it edits and removes every raise-only key it finds, whatever the count. It does not stop at a fixed number. The list keeps only official-part keys, and its test refuses a raise-only key. Official-field behavior at run time does not change (Requirement 4.5).

**Crosscheck report (Requirement 4.16).** After the change the agent runs `npm run crosscheck` and reports how many live rows change class and in which direction. No row may become milder. If any row becomes milder, the agent stops and reports it, because a milder row is a C2 break.

### Fraction and suffix matched locally (Requirement 5)

This requirement names a class of bug: a fraction or suffix that one side reads and the other side misses. The design fixes the class with one function, not one more special case.

Today two paths read part of the answer. `splitMatched` (`address.ts`) takes the Matched_Address's first token as the house number and reads only a numeric second token. `rowAddress` reads a row's fraction from `spec.fractionField`, and only for a split-pattern address string. Neither reads a letter suffix such as the "A" in 123A or 123-A, and neither reads a fraction out of a whole-line address text. The city's own `UPPER(...) LIKE` filter only narrows (C9), so the local comparison in `rowPasses` (`confirm.ts`) is the only place a mismatch can be caught, and it has nothing to compare.

The fix adds one function in `address.ts`, the Suffix_Reader, and removes every other code path that reads a fraction or suffix from an address line (Requirement 5.7). That includes the matched-side read of a numeric second token and the proposed `HomeKey.fraction` extraction, which the Suffix_Reader replaces.

```typescript
// address.ts
// null is no suffix, a string is a suffix, UNREADABLE is unreadable. Keeping null and string as they are means
// every existing HomeKey literal with `suffix: null` stays valid, so no other test file is renamed.
export const UNREADABLE: unique symbol = Symbol('unreadable suffix');
export type SuffixReading = string | null | typeof UNREADABLE;

export function readSuffix(addressLine: string): SuffixReading
```

The first version returned `string | null`, so text the reader could not read came back as `null`, the same as "no suffix". Requirement 19 replaces that. The Suffix_Reader takes any address line, the Matched_Address or the address text of a candidate row, and returns one of three answers. It looks only at what comes directly after the leading house number:

- A numeric fraction, such as the "1/2" in a house number such as 123 1/2, is a suffix.
- Letters joined to the house number, with or without a hyphen, such as 123A or 123-A, are a suffix.
- A single letter directly after the house number is a suffix, unless it is a Direction_Letter.
- A Direction_Letter (N, S, E, W, NE, NW, SE, SW) is never a suffix. The reader decides on the whole token after the house number, so only a token that is exactly one of the eight is excluded.
- Unreadable: a first token that starts with the house number's digits and carries anything else that is not a readable suffix ("414-1/2", "123-307"); or a second token that holds a digit, a slash or a fraction character such as "½" and is not a readable suffix. An ordinal is a street word and is not unreadable: a second token of digits followed by ST, ND, RD or TH and nothing else (14TH, 2ND, 3RD, 1ST), so a line made of house number 1500, the ordinal 14TH, then ST and NW reads as no suffix. Any other second token that holds a digit stays unreadable, such as "2B" or "14-TH" (see the decision below).
- No suffix: anything else. A second token of two or more letters is a street word. This is a known limit: a line made of a house number, the word REAR, then ST reads as no suffix, because the reader cannot tell a street word such as REAR from a suffix word. The fraction column covers the Pittsburgh case, where REAR sits in the column and reads as unreadable.

Decision (Owner kept the carve-out): ordinal street words. The rule as the Owner first gave it makes any second token that holds a digit and is not a readable suffix unreadable. A street such as "14TH ST" would then read as unreadable on both sides and no home on a numbered street could be confirmed. This design therefore reads an ordinal (digits followed by ST, ND, RD or TH and nothing else) as a street word, and the Owner has confirmed it. A second token that is a bare number, such as the digit nine standing before the street words MILE and RD in a line that starts with a house number, stays unreadable, which gives a non-answer and never a milder one.

`rowAddress` calls the Suffix_Reader on the row's address text. Where a spec has a `fractionField`, the column is read through the same function, by passing the house number joined to the column's trimmed text with no space, so a column value of "A" and a house number such as 123 give the same reading the Matched_Address gives for "123A", and a blank column reads as no suffix (Requirements 5.2, 5.12, 19.7). A non-empty column that does not read as a suffix, such as "-307", "A-B", "REAR", "E", "N", "AB", "½" or "1/2A", is unreadable. The first version fell back to the row text in that case (`readSuffix(...) ?? fromText`), which is the bug of Requirement 19. A spec with no fraction column and no suffix in its address text reads no suffix for its rows.

`HomeKey` keeps its house number, street part, ZIP and town, and carries one more value, the reading the Suffix_Reader gave for the Matched_Address. `splitMatched` calls the Suffix_Reader and never reads a second token itself. When the first token is a house number joined to a letter such as "123A", `houseNumber` holds the digits, "123", and `suffix` holds the reading for "A". This is the instance in `address.ts` that Requirement 19.9 names. The first version put the whole first token, "123A", into `houseNumber`, so the split filter asked for a house number that no parcel holds.

```typescript
// address.ts
export interface HomeKey {
  houseNumber: string;      // digits only when the first token is a number joined to a suffix
  suffix: SuffixReading;    // from readSuffix(matchedAddress)
  streetPart: string;
  zip: string;
  town: string;
}
```

`where.ts` builds the split-pattern filter from `houseNumber` alone. For a home whose house number is written as 123 with the letter A joined to it, the filter asks for house number 123 only, with no suffix clause and no fraction column in the query, the same query as for a plain house number 123. The local comparison below then keeps the rows whose suffix reads A. Every record at 123 stays in view, so a duplicate written another way is still compared and still counts toward the record count (C7). The house number reaches the query only as a quoted value (C20). The filter only narrows (C9): the local comparison below decides the match. For a whole-line pattern the filter keeps asking for the matched line's own first token as written, so a matched line with the letter joined to the house number still finds a row written the same way. The task reads `where.ts` and keeps each pattern's behavior for every home that has no suffix. An unreadable reading for the home gives the same filter on the house number alone, and the local comparison then drops every row. The filter never depends on the home's suffix reading.

```typescript
// confirm.ts, inside rowPasses, before the Geocoder round trip
const row = rowSuffixOf(spec, rowRow, address);          // includes the fraction column, no fallback
if (!sameSuffix(row, home.suffix)) {
  return 'drop-fraction-differs';
}

// sameSuffix: none equals none, a suffix equals the same suffix, unreadable equals nothing.
function sameSuffix(a: SuffixReading, b: SuffixReading): boolean {
  if (a === UNREADABLE || b === UNREADABLE) return false;
  return a === b;
}
```

The comparison is exact on the normalized values, so no suffix on both sides is kept (Requirement 5.5), a suffix on one side only drops the row in either direction (Requirements 5.8, 5.10), and an unreadable reading on either side drops the row, even against another unreadable reading (Requirement 19.6). The verdict stays `'drop-fraction-differs'`, including for an unreadable reading, so that a drop is counted as a suffix that differs and not as a fraction-free unknown: the row is proven not to match locally, which is a drop and not an unconfirmed row. The comparison runs locally, on normalized text, and never relies on the city's filter or on the geocoder's correction (Requirement 5.6). The geocoder may tidy a row's address to the target's; the check reads the row's own text, so it still drops a row that carries a suffix the Matched_Address lacks (Requirement 5.8).

The task fixes the class, not one value. It searches `packages/sources/src`, `scripts` and `test` for every other place that reads a house number or a suffix and turns unreadable text into "none", and removes the one-letter-street exclusion that task 22 added to `helpers/generators.ts` and `lookup.timeout.property.test.ts`, since a lettered street (house number 1500, the single letter K, then ST and NW) reads as the suffix K on the matched side and on the row side alike, and is kept because the two readings are equal. The same holds for the numbered street (house number 1500, the ordinal 14TH, then ST and NW), which reads as no suffix on both sides. A second token "2B" is the matching drop case: it holds a digit, is not an ordinal and is not a readable suffix, so it reads as unreadable and the row is dropped.

Every test of this requirement builds its home and its rows through `readSuffix`, `splitMatched` and `rowAddress`. A fixture never sets a suffix by hand to a value the reader cannot produce, and the existing tests that do are deleted (Requirement 5.15). Each new test of Requirement 5.8 to 5.14 is run against the code before the fix and must fail there (Requirement 5.16). The tests of Requirement 19 add two rules. Property 14 joins the fraction column to the house number exactly as the code does, with no space. Property 7 takes its expected reading from a table written in the test, never from `readSuffix`, so the function under test is not its own oracle.

Printing rule. The reader's three-way result (a string, `null` or the `UNREADABLE` symbol) is accepted. A symbol cannot be written to JSON and prints as a symbol description, so no reader result is ever written to JSON or printed as is. One small function, `suffixText`, in `packages/sources/scripts/printable.ts` beside the one `printable()`, turns a reading into text: `null` is "none", a string is the string passed through `printable()`, and `UNREADABLE` is the word "unreadable". The prove, crosscheck and accuracy commands and the accuracy writers (`docs/accuracy.md` and `docs/accuracy.json`) call it wherever a suffix is printed or written, so an unreadable suffix is the word "unreadable" in every output. The task searches `scripts` for every place that prints or writes a `suffix`, `HomeKey` or reader result, including `choiceLocality` in `scripts/accuracy.ts`.

`RowVerdict` gains `'drop-fraction-differs'`, grouped with the other `'drop-*'` verdicts in `toConfirmResult` (a drop, not unconfirmed, since the mismatch is a proven, locally-checked fact, matching how `'drop-town-differs'` and `'drop-zip-differs'` are already handled).

### `countDrops` compares lead and unknown independently (Requirement 6)

Today's `countDrops` (`apps/web/src/cities.ts`) sums `lead + unknown`, compares the sum against the previous day's sum times 0.9, and ignores the package version. The fix moves the rule into the engine, in `packages/sources/src/countDrops.ts`, so the site and the Crew App call one function (C15, C8). The function compares each class on its own. A day is listed when either class fell by more than 10% from the same class's value on its base day.

The base for a day is the Version_Base: the nearest earlier Count_Day with status `ok` and the same package version as the day (Requirement 6.5). The function keeps one base per package version, in a map from version to the latest `ok` day of that version. A non-ok day is never listed and never becomes a base. A version seen for the first time has no base, so its first day is not listed (6.6). When an earlier version returns, its own entry in the map is still there, so the day is compared with the nearest earlier `ok` day of that version and not discarded because a different version came between. A day with no base is never listed (6.8). A base count of zero is never compared, class by class (6.7). A day that follows a non-ok day is compared with the nearest earlier `ok` day of its version, so a fall across a gap of failed days is still listed (6.18).

Example (Requirement 6.21): version 0.11.2 with lead 17,126, then version 0.12.0, then version 0.11.2 with lead 0. The second day has no base. The third day takes the first day as its base, and is listed with `baseDay` the first day and `fell` holding lead from 17,126 to 0. The earlier single-base rule lost the first day when the second day replaced it, and listed nothing.

```typescript
// packages/sources/src/countDrops.ts
export interface CountDayInput {
  day: string;
  status: string;
  version: string;
  counts: { lead: number; unknown: number } | null;
}

export interface CountFall {
  count: 'lead' | 'unknown';
  before: number;   // the count on baseDay
  after: number;    // the count on day
}

export interface CountDrop {
  day: string;
  baseDay: string;
  fell: CountFall[];   // exactly the counts that fell by more than 10 percent
}

export function countDrops(days: readonly CountDayInput[]): CountDrop[] {
  const drops: CountDrop[] = [];
  type Base = CountDayInput & { counts: NonNullable<CountDayInput['counts']> };
  const baseByVersion = new Map<string, Base>();   // one base per package version
  for (const d of days) {
    if (d.status !== 'ok' || d.counts === null) continue;
    const base = baseByVersion.get(d.version);
    if (base !== undefined) {
      const fell: CountFall[] = [];
      for (const count of ['lead', 'unknown'] as const) {
        const before = base.counts[count];
        const after = d.counts[count];
        if (before > 0 && after * 10 < before * 9) fell.push({ count, before, after });
      }
      if (fell.length > 0) drops.push({ day: d.day, baseDay: base.day, fell });
    }
    baseByVersion.set(d.version, { ...d, counts: d.counts });
  }
  return drops;
}
```

`index.ts` exports `countDrops`, `CountDrop` and `CountFall` (Requirement 6.1), and `CountDayInput` so the site can type its call. `fell` lists lead before unknown, and holds only the counts whose own rule fired, so the Crew App builds its count-drop flag from the output and does not recompute the rule (6.11). The comparison `after * 10 < before * 9` is strict integer arithmetic, so a fall of exactly 10 percent is not listed (6.9). Each class's rule is independent: a zero lead base never triggers a lead listing even when unknown fell, and the two checks do not interact.

The site keeps no copy of the rule (Requirement 6.13). `CityDay` in `apps/web/src/cities.ts` gains a `version: string` field, filled from each stored row. The query in `db.ts` already selects `version`, so no query changes. `cities.ts` builds the `CountDayInput` list from its `CityDay` list and maps the result to the day strings it shows today:

```typescript
// apps/web/src/cities.ts
import { countDrops, type CountDayInput } from '@aavi/sources';

function dropDays(days: readonly CityDay[]): readonly string[] {
  const input: CountDayInput[] = days.map((d) => ({
    day: d.day, status: d.status, version: d.version, counts: d.counts,
  }));
  return countDrops(input).map((drop) => drop.day);
}
```

The city entry shape, and the day strings it carries, stay the same (6.14). `shapeCities` calls `dropDays` where it called its own `countDrops` before. The Crew App (out of this repository) picks up the same rule by depending on the bumped `@aavi/sources` package.

### Scope check walks the whole spec (Requirement 7)

`diffMatchFields` in `agent-scope.ts` currently builds its comparison from a fixed list, `TOP_LEVEL_MATCH_FIELDS`, plus `declaredParts` paths, `endpoint host`, and `fieldsHash`. The fix replaces the fixed top-level list with a walk of every key in the spec object except `classMap` objects (which `diffClassMaps` already reports), at any depth, printing the full key path for each differing leaf.

```typescript
// agent-scope.ts
function walkMatchValues(spec: SourceSpec | 'none', path: string[] = []): Map<string, string> {
  const values = new Map<string, string>();
  if (spec === 'none') return values;
  const visit = (value: unknown, at: string[]): void => {
    if (isPlainObject(value) && !Array.isArray(value)) {
      if (at[at.length - 1] === 'classMap') return; // reported separately by diffClassMaps
      for (const key of Object.keys(value)) visit((value as Record<string, unknown>)[key], [...at, key]);
      return;
    }
    const text = stable(value);
    if (text !== undefined) values.set(at.join('.'), text);
  };
  visit(spec, path);
  return values;
}
```

This replaces `matchValues`'s hand-built field list entirely (Requirement 7.4: "decide what to print by walking the changed Spec and SHALL NOT use a fixed list of key names"). The `declaredParts`-based printing for a part's `field`/`role`, the `endpoint host` special case, and the top-level `fieldsHash` line are subsumed: `walkMatchValues` already visits `wholeLine.field`, `utilitySide.official.field`, `endpoint` (the raw string, not just its host), `addressField`, `addressPattern`, `resource`, `addressTable`, `dialect`, and any key the code has never named, because it has no allow-list to miss one (Requirement 7.3, 7.7). `endpoint`'s special "same host, different path" exemption (today: an endpoint change is ignored if the host is unchanged) is dropped, because the point of Requirement 7 is that a reviewer sees every changed key; a changed path with an unchanged host is still printed as an `endpoint` change, which is strictly more visible than before, not a narrowing. A key added or removed (present on only one side) is printed as a change from `'none'` to its value or the reverse, exactly as the existing diff functions already do for their own fields (Requirement 7.5).

`diffClassMaps` is unchanged: it already walks every `classMap` object and marks a move toward non-lead.

### Fallback limiter caps each label at its own cap (Requirement 8)

`createFallbackLimiter` (`fallbackLimiter.ts`) takes one fixed `LABEL_LIMIT = 20` for every label, regardless of that label's real cap (`census: 300, epa: 30, count-refresh: 6`). The fix passes each label's own cap, capped at 20, through from `limits.ts`'s `labelCap` function:

```typescript
// fallbackLimiter.ts
export function fallbackCap(ownCap: number): number {
  return Math.min(20, ownCap);
}
```

`allowLabel` changes from `take(key, LABEL_LIMIT)` to `take(key, fallbackCap(labelCapOf(label)))`. Since `fallbackLimiter.ts` does not import `limits.ts` (and should not, to avoid a cycle, because `limits.ts` already imports `fallbackLimiter.ts`), `allowLabel`'s signature gains the cap as a caller-supplied argument:

```typescript
export interface FallbackLimiter {
  allowLabel(label: string, ownCap: number): boolean;
  allowClient(route: ClientRoute, client: string): boolean;
}
```

`limits.ts`'s `beforeRequest` already calls `labelCap(label)` to build the real limiter; it passes that same value to `fallback.allowLabel(label, labelCap(label))` on the catch path. The Count_Refresh_Label (cap 6) now gets a `Fallback_Cap` of `min(20, 6) = 6` (Requirement 8.2); a label whose own cap exceeds 20 (today, `census` at 300) keeps the existing ceiling of 20 (Requirement 8.4), unchanged from before for that one label, changed for every label whose own cap is at or below 20.

### Prove_Live checks the whole answer shape (Requirement 9)

`prove-live.ts`'s `answerKeyProblem` currently checks only that no undocumented key is present and that four required keys (`state`, `source`, `class`, `matchedAddress`) exist; the four-key answer in Requirement 9.4's example already passes today's check. The fix replaces `answerKeyProblem`'s key logic with the same `hasExactKeys` helper the file already defines and uses for `/api/count` and `/api/cities`, applied to the full `ANSWER_KEYS` list:

```typescript
function answerKeyProblem(body: Json): string | null {
  if (!hasExactKeys(body, ANSWER_KEYS)) {
    const missing = ANSWER_KEYS.filter((k) => !Object.hasOwn(body, k));
    const extra = Object.keys(body).filter((k) => !ANSWER_KEYS.includes(k));
    if (missing.length > 0) return `answer is missing the key ${missing[0]}`;
    return `answer carries an undocumented key ${printable(extra[0])}`;
  }
  return null;
}
```

`runLookupCase` additionally checks `sourceUrl` with the WHATWG `URL` parser, requiring the `https:` protocol (Requirement 9.2; the lookup route already sends `sourceUrl` only as a checked https href via `httpsHref`, so this is a second, independent check on the wire reply, not a change to the route), and checks `asOf` through the file's own existing `validAsOf` (Requirement 9.3, already called for `/api/count` and `/api/check`; it is now also called for the lookup `answer` state).

`ANSWER_KEYS` (eleven entries: `state, matchedAddress, class, wholeLine, utilitySide, homeSide, recordCount, sourceName, sourceUrl, source, asOf`) is already defined in the file and already equal to the Lookup_Route's actual key list in `lookup/route.ts`'s `toBody`'s `'answer'` case (both lists are checked against each other by a new test, Requirement 9.6, rather than by a shared import, because `prove-live.ts` intentionally makes no network or source call to the route module: it tests the route's real HTTP contract, not its TypeScript shape).

### Every store client takes its settings from our code (Requirement 10)

This fix names a class of bug: a setting that node-postgres reads from the environment or from the URL's query when the code did not give it. It applies to every Pg_Client in `apps/web`, not only the reader pool. A search of `apps/web` today finds four: the reader pool in `src/db.ts` and the clients in `db/attack.mjs`, `db/migrate.mjs` and `db/setup.mjs`. The task searches again for `new pg.Pool`, `new pg.Client` and every other import of `pg` before it edits, and applies the rules below to each hit (Requirement 10.6).

**How `pg` finds a setting.** The installed `node_modules/pg/lib/connection-parameters.js` has three ways in that the code does not control today:

1. A `connectionString` is parsed and its query parameters overwrite the config, so a URL carrying `host=`, `ssl=no-verify` or `options=` changes the connection.
2. `val(key, config)` returns the config value only when it is truthy. An empty string, `0` or `false` falls through to `process.env['PG' + KEY]`. The same file reads `PGSSLNEGOTIATION` and `PGAPPNAME` by name.
3. When `ssl` is undefined it reads `PGSSLMODE`, and when `connectionTimeoutMillis` is undefined it reads `PGCONNECT_TIMEOUT`.

**The rules.**

- No Pg_Client is given a connection string (Requirement 10.1).
- One function, `storeSettings(text, variable)`, parses the URL text itself. It lives in one plain JavaScript module, `apps/web/db/storeSettings.mjs`, with a type declaration beside it, so `db.ts` and the three `.mjs` scripts import the same copy.
- `storeSettings` refuses the URL with a startup error unless the scheme is `postgres:` or `postgresql:`, the host, user, password and database are all non-empty, and the query is empty or exactly `sslmode=verify-full`, the form `apps/web/db/setup.mjs` writes (Requirement 10.5). An empty password or user is refused because `val` would otherwise fill it from `PGPASSWORD` or `PGUSER`. The error names the variable (`DATABASE_URL`, `DATABASE_OWNER_URL`) and prints no part of the URL, so a password never reaches a log (C23).
- `storeSettings` returns host, port (5432 when the URL has none), user, password and database as separate values, with user, password and database percent-decoded (Requirement 10.2), and `ssl: { rejectUnauthorized: true }` (Requirement 10.3).
- `storeSettings` also pins every other setting `pg` would read from a `PG` variable, except `options`, each to a truthy value so that `val` never reaches the environment (Requirement 10.4). Because only a truthy value counts, the pinned values are the server's own defaults written out: `client_encoding: 'UTF8'`, `application_name: 'aavi'`, `replication: 'false'` and `sslnegotiation: 'postgres'`. A numeric `connectionTimeoutMillis` is always set, so `PGCONNECT_TIMEOUT` is never read. The reader pool adds its `statement_timeout` and `max`.
- `storeSettings` sets no `options`. Neon's pooler refuses any `-c` setting in the `options` startup parameter with error 08P01 "unsupported startup parameter in options", so a pinned value would break the connection. Instead, `storeSettings` reads `PGOPTIONS` once, and when it is anything but the empty string it refuses to start with an error that names only `PGOPTIONS` and never its value. This is the only `PG`-prefixed read in the Site.
- `binary: false` is passed in the settings. No subclass and no stop-and-report step is needed. In the installed `pg`, `Client` takes `binary` from its own config and its fixed default. `PGBINARY` reaches only `ConnectionParameters.binary`, which nothing reads.
- The list above is not trusted by memory. The test reads every `PG`-prefixed name the installed `connection-parameters.js` uses and fails when a name other than `PGOPTIONS` and `PGBINARY` is left unpinned, so a future `pg` upgrade that reads a new variable breaks the test.

```javascript
// db/storeSettings.mjs, shape only
export function storeSettings(text, variable) {
  // throws "<variable> is not an accepted database URL" and prints no part of the text
  // throws an error naming only PGOPTIONS when PGOPTIONS is not the empty string
  return {
    host, port, user, password, database,
    ssl: { rejectUnauthorized: true },
    connectionTimeoutMillis,
    client_encoding: 'UTF8', application_name: 'aavi',
    replication: 'false', sslnegotiation: 'postgres',
    binary: false,
  };
}
```

```typescript
// db.ts
const pool = new pg.Pool({
  ...storeSettings(databaseUrl(), 'DATABASE_URL'),
  statement_timeout: STATEMENT_TIMEOUT_MS,
  max: 5,
});
```

**Tests.** The tests use the real `pg` connection-parameter code and mock nothing (Requirement 10.7). One case sets `PGHOST`, `PGPORT` to 6543, `PGUSER`, `PGPASSWORD`, `PGDATABASE`, `PGAPPNAME`, `PGCLIENT_ENCODING`, `PGREPLICATION`, `PGSSLNEGOTIATION`, `PGSSLMODE` and `PGCONNECT_TIMEOUT`, leaves `PGOPTIONS` unset, builds each client through `storeSettings`, and asserts that none of the values reaches the client (Requirement 10.8). A separate case sets `PGOPTIONS` to a non-empty value and expects `storeSettings` to refuse, with an error that names `PGOPTIONS` and holds none of its value (Requirement 10.8a). A third case sets `PGBINARY` to true and asserts that `new pg.Client(storeSettings(...)).binary` is false (Requirement 10.8b). A property test (Property 16) covers every `PG` variable the installed `connection-parameters.js` reads (Requirement 10.8c). Refusal cases: a URL with `ssl=no-verify`, `ssl=0`, `host=` or any other query is refused, and the error text holds no part of the URL. A URL with no port gives 5432, and a URL with `sslmode=verify-full` or no query is accepted with the strict `ssl` object (Requirements 10.9, 10.10). A scan test reads every file in `apps/web` that imports `pg` and fails when a `new pg.Pool` or `new pg.Client` is not built from `storeSettings` output or is given a `connectionString` (Requirements 10.1, 10.6). The env Proxy test loads `db.ts`, fails when any `PG`-prefixed key other than `PGOPTIONS` is read, and keeps its check that the Site reads no variable beyond its own (Requirement 10.11). That test can pass because every setting is a truthy value, so `val` returns before it reads the environment, and `PGOPTIONS` is the only `PG` name `storeSettings` reads itself. Each new test of Requirements 10.8 to 10.10 and 10.8a to 10.8c is run against the code as it is today and must fail there (Requirement 10.12).

### `Store_Requester` stops at its cap while streaming (Requirement 11)

`limits.ts`'s `storeRequester` today reads the whole response with `response.text()` and only checks `text.length > MAX_STORE_RESPONSE_CHARS` after the full body has been buffered in memory; the cap exists but does not bound memory use while reading, only after. The fix switches to a streamed read, matching the pattern `prove-live.ts`'s `readCapped` already uses for the same purpose:

```typescript
// limits.ts
async function readCapped(response: Response, maxChars: number): Promise<string> {
  if (response.body === null) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
    if (text.length > maxChars) {
      await reader.cancel().catch(() => undefined);
      throw new Error('store response too large');
    }
  }
  return text;
}
```

`storeRequester`'s `request` calls `readCapped(response, MAX_STORE_RESPONSE_CHARS)` instead of `response.text()`, and the existing length check moves inside the loop so the reader is actively cancelled mid-stream once the cap is passed, rather than only failing after assembling the whole oversized string (Requirement 11.1, 11.2). A body cut off mid-multi-byte-character is accepted by `TextDecoder`'s `{ stream: true }` mode, which buffers a trailing partial sequence to the next chunk; since the function throws on overflow without a final non-streaming decode call, a partial trailing sequence at the cancel point is simply dropped, which is fine because the value is about to be discarded as "too large" anyway.

### Builder instructions match the generated Registry (Requirement 12)

`structure.md` currently says: "Adding a city means adding its JSON file, its test fixtures, and one import line plus one entry in `src/specs.ts`." This no longer matches the generated-registry design the `city-as-data` spec already shipped (`src/specs.ts` is generated by `scripts/gen-registry.ts` from every file in `sources/*.json`; there is no hand-written import line). The fix rewrites that one sentence:

> City specs are data that reviewed code reads. Adding a city means adding its JSON file and its test fixtures; the Registry in `src/specs.ts` is generated from every file in `sources/*.json`, so no import line is needed. Run `npm run fingerprint -- <key>` and paste the printed value into the new spec's `fieldsHash`. The scan test fails if a file in `sources/` is missing a working spec.

`UNKNOWN_SOURCE_HINT` in `.kiro/hooks/scripts/city-gate.mjs` changes from `"hint: add the spec's import line and its entry in src/specs.ts"` to `"hint: add the spec's JSON file to packages/sources/sources and run npm run fingerprint -- <key>"`. The one test file that pins the old hint text, `packages/sources/test/hooks/cityGate.test.ts` (line 207, `expect(result.message).toContain("hint: add the spec's import line and its entry in src/specs.ts")`), is updated to assert the new text.

### `dev` script and local-run docs (Requirement 13)

`apps/web/package.json` gains one script:

```json
"dev": "next dev"
```

alongside the existing `build`, `test` and `prove:live` scripts. `docs/deploy.md` gains one new section (placed after "Environment variables", before "Ignored Build Step") describing how to run the four routes locally using `.env.example`'s names, pointing out that the two owner-only variables (`DATABASE_OWNER_URL` and friends) are not needed for `next dev` because the four routes read only the four names documented for Vercel. No new page, layout, or middleware file is added (`routes.list.test.ts` already pins the exact four-route-file, no-page, no-middleware shape and needs no change); no new environment variable is introduced, except the one read of `PGOPTIONS` that `storeSettings` uses to refuse a start (Requirement 10.4).

### One deadline covers a whole count refresh (Requirement 14)

`refresh` in `app/api/count/route.ts` runs two outside steps in a row: `checkFields`, then the census with `sourceAsOf`. Each is wrapped in `withBudget(work, REFRESH_BUDGET_MS)`, so each gets its own 20 seconds and a refresh can run for 40. The fix sets one deadline when the refresh starts and gives each step only what remains. `budget.ts` gains one small pair of functions, and `withBudget` is unchanged:

```typescript
// budget.ts
export function startDeadline(ms: number, now: () => number = Date.now): Deadline  // fixes the end time
export function remaining(deadline: Deadline): number                              // 0 or more, never negative
```

```typescript
// route.ts, inside refresh, as the first line
const deadline = startDeadline(REFRESH_BUDGET_MS);
// before each outside step:
if (remaining(deadline) <= 0) return nonAnswer(503);   // starts no further call
fieldCheck = await withBudget(checkFields(spec, deps), remaining(deadline));
// the census step is guarded the same way and gets whatever remains
```

The deadline starts before the `count-refresh` draw, so the draw is inside the 20 seconds too. When the first step uses all the time, the second step is never started, and the answer is `source-unavailable` with no number and the existing 30-second cache override (Requirement 14.4). A late reply from a step that timed out is dropped as it is today; `withBudget` cannot cancel work, and the field-list and census calls already carry their own timeouts (C21). The `now` parameter exists so a test can move time without a real wait.

The task fixes the whole class (Requirement 14.6). It reads `app/api/lookup/route.ts`, `app/api/check/route.ts` and `app/api/cities/route.ts`, and gives any route that runs more than one outside step in sequence the same single deadline. A route with one outside step is left alone.

Tests: a slow first step leaves the second step only the remaining time, checked by the budget the second `withBudget` receives, and a first step that uses the whole deadline means the second step is never called. Both fail on the code as it is today (Requirement 14.7). The deadline arithmetic (`remaining` is never negative and never larger than the starting budget) is a candidate for a property test over the start time, the clock reading and the budget.

### Leftover files and one comment (Requirement 15)

`.gitignore` gains the line `.vt.json`, the vitest report file at the repository root, next to the existing `.vitest/` entry. The comment in `packages/sources/src/parts.ts` that says the field order is written down in one place currently sits at line 10, above the helpers that precede `declaredParts` (line 43). It moves back to sit directly above `declaredParts`, with its text unchanged. A small test reads `.gitignore` and checks that it lists `.vt.json` (Requirement 15.3). No test pins the comment position, because its place is a matter of reading order and not of behavior.

### The accuracy table names the engine version (Requirement 16)

`scripts/accuracy.ts` writes `docs/accuracy.md` and `docs/accuracy.json` through `formatAccuracyMarkdown(finished, runAt, count)` and `formatAccuracyJson(finished, runAt, count)`. Both gain the engine version, read at run time from `packages/sources/package.json`, never held as a constant in the script (Requirement 16.2). The JSON file gets a top-level `version` key next to `run` and `command`. The Markdown file prints it in its header line, beside the run time. The version is passed to both formatters from one read at the start of the write, so the two files cannot disagree.

The test calls the script's write path with a temporary docs directory, which the script already accepts as `docsDir`, and a temporary copy of `package.json` holding a made-up version. It asserts both files carry that version, then changes the version and asserts both files change. It fails today because neither file carries a version (Requirement 16.3). The test uses stubbed city results, so it makes no network call.

### Find where Norfolk's refusals come from (Requirement 17)

This is a measurement and a report. It changes no file. It is one of the fix tasks and runs before the second checkpoint.

1. The agent runs a fresh sample of Norfolk lookups for a public or commercial building, never a family home (C40).
2. For each request our code sends to Norfolk's server, it records the time taken, and compares it with the time budget our code gives that request (the timeout, any retry, and the step's own limit).
3. It sorts each refusal into one of two causes. Norfolk's server: a timeout, an error status or a refused connection on Norfolk's side. Our code: a budget set too low, a retry that adds time, or a step that ends before Norfolk replies.
4. The report states the count of refusals, the median and slowest request time, the budget, and the cause of each refusal.
5. If every refusal comes from Norfolk's server, the agent changes no file and reports the finding. If any refusal comes from our code, the agent changes no file, reports the cause, and stops for the Owner.
6. The measurement logs no address and writes no address to a file (C40). Only the building's own public name may appear in the report, never its full address.

Nothing here is tested, because nothing is built.

### One deadline covers a whole lookup (Requirement 22)

The Lookup_Route runs the Census geocode (`geocode.ts` through `net.ts`, 10 seconds), then either the candidate calls (`feed.ts` through `timeoutFor`, then `route.ts`'s `runCandidates` on a fresh 25-second timer) or EPA (`epa.ts`, 8 seconds), and for a Spec whose date comes from the layer, one more call after the answer is built (`asof.ts`). The own limits add up to about 35 seconds before the layer read. Task 27 read this route, saw no `withBudget`, and recorded that it needed no change. It did need one, and this wave corrects that record.

The route creates the deadline when it starts, before the geocode, and passes it down. `guardedFetch` in `net.ts` is the only function in the package that calls `fetch`, so a deadline that it receives and checks reaches every step, including steps added later. `guardedFetch` never creates a deadline of its own: a call that created one would restart the clock at 30 seconds.

```typescript
// packages/sources/src/deadline.ts (new), exported from index.ts
export interface Deadline { at: number; ms: number }
export function startDeadline(ms: number, now: number = Date.now()): Deadline {
  return { at: now + ms, ms };
}
// Never below zero, and never above the starting budget even if the clock moves backwards.
export function remaining(deadline: Deadline, now: number = Date.now()): number {
  return Math.min(deadline.ms, Math.max(0, deadline.at - now));
}
// The lesser of a step's own limit and the time that remains. Without a deadline, the own limit.
export function stepLimit(deadline: Deadline | undefined, ownMs: number): number {
  return deadline === undefined ? ownMs : Math.min(ownMs, remaining(deadline));
}
```

```typescript
// net.ts, at the top of guardedFetch. The deadline arrives in deps and is never created here.
const limit = stepLimit(deps.deadline, timeoutMs);
if (limit <= 0) return { ok: false, reason: 'timeout' };   // no further call starts
// the existing timer then uses `limit` in place of `timeoutMs`
```

`Deps` in `types.ts` gains `deadline?: Deadline`. A timeout reason is already a named non-answer path in every caller, so a passed deadline reaches the visitor as the existing could-not-answer reply, `source-unavailable`, with no class (C3). `runCandidates` in `route.ts` takes `Math.min(options.budgetMs ?? TIME_BUDGET_MS, remaining(deadline))` as its race timer. The Site's `budget.ts` stops holding its own copy of `startDeadline` and `remaining` and re-exports the engine's, so the Count_Route and the Lookup_Route share one piece of arithmetic (Requirement 22.5). The Count_Route's own code does not change.

```typescript
// apps/web/app/api/lookup/route.ts, handle(), first line
const deadline = startDeadline(LOOKUP_BUDGET_MS);   // 30_000, before the geocode, passed down
// deps gets { deadline }, and the wrapped beforeRequest refuses when remaining(deadline) is 0
```

Two points the Owner may want to check. First, the rate-limit draw (`beforeRequest`) is an outside call to the counter store, so the wrapper refuses it when no time remains, and the answer is the same non-answer. Second, the layer date read happens after an answer is built. If the deadline has passed by then, the answer keeps its existing "date unavailable" state, as it does today when that read fails. That is not a class change, and an answer is not thrown away because a date came late.

The task fixes the class, which is a chain of outside calls that each get a fresh limit. It searches `apps/web` and `packages/sources` for every sequence of outside calls that one request or one command runs: `guardedFetch`, `guardedJson`, `withBudget`, `beforeRequest`, `cachedFieldList`, `checkFields`, `epaSystemsAt`, `layerEditAsOf` and `runCandidates`, in `src`, `app`, `scripts` and the route files. `app/api/check/route.ts` and `app/api/cities/route.ts` are read again. Each chain found gets the same deadline, and each file found is added to the task's `Files:` line first.

Tests. A fake clock moves time, so no test waits for real seconds. A geocode that takes 9.5 seconds followed by a candidate call that never answers ends by 30 seconds. A geocode that uses the whole deadline starts no candidate call. A route whose first call starts 29 seconds after entry gives that call 1 second, not 30. A property test over any geocode time and any candidate time shows that the lookup ends by 30 seconds plus one tick, and that no call starts after the remaining time reaches zero.

### Outside text goes through `printable()` in every command (Requirement 23)

`prove.ts` prints part values through `printable()` and prints the Census matched line raw (`matched address` at line 79, and the `confirmed:` line at line 106, which holds a Census choice). A matched line comes from Census and can hold a bidirectional control character, which can rewrite what the reader sees (C49). The class is an outside value printed without the escape. The search finds more than one copy of `printable()` today: `prove.ts`, `gate.ts` and `crosscheck.ts` each hold one, and `agent-scope.ts` holds `printableLine`. The task keeps one `printable()` in a new file `packages/sources/scripts/printable.ts`, escaping every character outside printable ASCII as the `prove.ts` copy does, and makes `prove`, `crosscheck`, `gate`, `accuracy` and `census` import it (C8). `agent-scope.ts` keeps `printableLine`, which quotes a value for a different purpose, and the task checks that it still escapes the same characters. The search term for the task is every `io.out(`, `out(`, `console.log` and template line in `scripts/` that holds a value from a city, Census or EPA. Each print site gets the escape, and a site that prints only counts or fixed words is left alone.

Tests. A Census line holding a bidirectional control character prints escaped through `prove`. A property test over any outside text shows the printed line holds no character outside printable ASCII. The test's oracle is a character-range scan written in the test, not `printable()`.

### `storeSettings` refuses a port that node-postgres treats as unset (Requirement 24)

`storeSettings` builds `port` as `Number(url.port)`, or 5432 when the URL has no port. `new URL` accepts port 0, and node-postgres treats 0 as unset, so `PGPORT` reaches the client. The fix checks the port after parsing: it must be a whole number from 1 to 65535, or the URL is refused with the same error that names only the variable. `new URL` already refuses a port above 65535, and the test pins that so a future change cannot loosen it. Every text setting is already required non-empty (host, user, password and database); the task keeps that check and adds the port check beside it. The class is a setting that node-postgres reads as unset: the task re-reads every value `storeSettings` returns and checks each is truthy to node-postgres, which includes `connectionTimeoutMillis`, a number above zero.

Tests. Port 0 and port 65536 are refused. With `PGPORT` set, the client built from the settings uses the URL's port. A property test over any integer port shows the URL is accepted if and only if the port is from 1 to 65535, and the error text holds no part of the URL.

### The deploy guide states the owner URL form (Requirement 25)

`docs/deploy.md` gains a short passage in the section that covers the owner URL. It says the owner URL must end with no query or with exactly `?sslmode=verify-full`, because `setup.mjs` and `migrate.mjs` refuse any other query through `storeSettings`. It says how to change Neon's default connection string: remove the `channel_binding` parameter and any other query parameter, and end the string with `?sslmode=verify-full`. It uses a placeholder for the user, password, host and database. A test reads the file and checks it names `sslmode=verify-full`.

### The test rule for the second wave (Requirement 26)

Every fix task of the second wave follows the same order, so that "fails before, passes after" is shown by a real failure.

1. Write the tests. A test's oracle is never the function under test: Property 7 reads its expected values from a table in the test, Property 14 builds the joined text itself, and the word-rule property scans words with its own regular expression.
2. Run them against the code as it is. Record the failing line in the task before any code edit. A test that fails only because a name, a signature or a test seam is new does not count. If a test needs a seam, the agent adds the bare seam with no change of behavior, runs the tests again, and records the line that fails for the right reason.
3. Make the fix. It fixes every instance of the class the task names, found by the search the task opens with.
4. Run the tests again and confirm they pass.

Tests that guard a rule which already holds, for example the keep case for the lettered DC street, may pass before and after. The task says so beside the test.

### Task ordering and ownership (Requirement 18)

The task list runs in this order. The version task is not among the fix tasks: it comes before them, at step 5.

1. A first checkpoint.
2. The fingerprint step. The agent runs `npm run fingerprint -- <key>` for each of the ten source keys and writes into that source's `fieldsHash` exactly the value the command printed, copied from the output. If the command refuses a key, the agent stops, reports the refusal and the printed missing names, and leaves that source file unedited.
3. A re-run of the tests.
4. `npm run prove`, run by the agent, with its result reported.
5. The version task, marked "STOP: start only when the owner says kiro-power is done". The agent does it by hand, and only after the Owner says so. It sets the engine version to 0.12.0 in `packages/sources/package.json`, changes only the `@aavi/sources` pin in `apps/web/package.json`, and changes only the `@aavi/sources` entries in `package-lock.json` (the dependency line under the `apps/web` package and the `packages/sources` package entry). It also updates every test that pins 0.11.2. The version of `apps/web` stays 0.1.0. The fix tasks and every step after it wait for this task.
6. The fix tasks: fixes A to G and I, and the Norfolk investigation J of Requirement 17. They are grouped in waves, and no two tasks in one wave write the same file. The Norfolk investigation changes no file, and it stops for the Owner if a refusal comes from our code.
7. A second checkpoint.
8. A re-run of the fingerprint step, only if fix E changes the covered list of any shipped spec. It runs for each such source key, with the same copy-exactly and refusal rules as step 2. It comes before the second prove step, the crosscheck and the accuracy run.
9. A second `npm run prove`, run by the agent, with its result reported.
10. `npm run crosscheck`, run by the agent, with the count of rows that change class and their direction reported. If any row becomes milder, the agent stops (Requirement 4.16).
11. `npm run accuracy -- --all 20 --write`, run by the agent after steps 7 to 10, and so after the version task (task 35). The published table covers all ten cities, Norfolk included. Requirement 18.10 now sets 100 rows per city, and the final run uses `--all 100` (see the second wave below). The 20-row run of task 35 stays as it was run. If an accuracy run already happened before this point in the plan, a task after the second checkpoint runs it again, because the fixes change what the table holds and Requirement 16 adds the version to it.
12. The report step. The agent compares the new Accuracy_Table with the previous one and reports every lookup whose answer changed, with the reason for each change. It runs after step 11, including its repeat, and before the deploy.
Second wave (Requirements 19 to 27). Between step 12 and step 13 a final wave of fixes runs. It is not renumbered into this list, so that the two OWNER steps keep their numbers. In order: the seven fix tasks 37 to 43, one per fix; a checkpoint, 44; `npm run prove`, 45; `npm run crosscheck` for each of the ten cities, 46, which lists the rows whose class changed under Requirements 20 and 21 by city, value and count and stops if any row is less severe; and `npm run accuracy -- --all 100 --write`, 47, which reports the wrong-record, less-severe and more-severe counts and says for every more-severe answer whether it is multi-record. The fix tasks are placed in waves so that no two tasks in one wave write the same file, and the engine is rebuilt once, between the engine edits and the site edits that read it.

13. OWNER: deploy.
14. OWNER: `prove:live`.

Only steps 13 and 14 are marked OWNER, in that order. No task before step 5 changes a version number. No task changes anything under `packages/power` or the root `package.json`, runs `npm install`, or runs git.

Each checkpoint confirms that nothing under `docs/security/` has changed, except `docs/security/threat-model.md`. That one file is being edited in another chat while this spec runs, so the check does not count it and this spec never edits it. Every other file under `docs/security/` must be unchanged.

The three extra tests of this spec stay in the suite: the scheme pairing test (Requirement 2.9), the test that the Prove_Live key list equals the Lookup_Route key list (9.6), and the test for `structure.md` and the city-gate hint text (12.4). No fixture holds a family home's address. Fixtures use public or commercial buildings only (C40).

### The candidate filter asks for the house number and the core word (Requirement 28)

The first accuracy run gave one wrong-record answer in one city: the route was confirmed, one candidate was fetched and kept, the drawn row was not among the candidates, and no kept row held the drawn row's address text. In `scripts/accuracy.ts` the visitor confirms a choice only when `rowPasses` says the drawn row's own address geocodes to that line, so the matcher would have kept the drawn row. `buildCandidateWhere` in `packages/sources/src/where.ts` asked only for rows whose text starts with the geocoder's spelling of the street: direction word, name and street type. A record of the same home written another way, for example the number and the name with no street type, or with or without a direction word, passes the matcher and is never fetched. The answer then comes from the other record alone. If the unfetched record holds the lead class, the answer reads milder than the home's records (C2, C7).

The class of bug is a filter narrower than the matcher. `where.ts` already states the rule (C9): the filter may only narrow, and the exact match is decided later. The fix makes the filter ask for less, not more.

**Core word.** `where.ts` gains one function that takes `key.streetPart`, splits it into words, drops every Direction_Word (N, S, E, W, NE, NW, SE, SW, NORTH, SOUTH, EAST, WEST) and every Street_Type_Word, and keeps the longest word left, the first one on a tie. If no word is left, it returns the whole street part, as the filter used today. The street types sit in one list in `where.ts`: ST, STREET, AVE, AV, AVENUE, RD, ROAD, DR, DRIVE, LN, LANE, BLVD, BOULEVARD, CT, COURT, PL, PLACE, WAY, TER, TERRACE, CIR, CIRCLE, PKWY, PARKWAY, HWY, HIGHWAY, TRL, TRAIL, SQ, SQUARE. No other file holds a second copy (C8).

**Filter text.**

| Pattern | Today | After |
| --- | --- | --- |
| split | house number field equals `<n>` AND UPPER(address field) LIKE `'<street>%'` | house number field equals `<n>` AND the whole-word group with nothing in front |
| spaced | UPPER(address field) LIKE `'<lineNumber> %<street>%'` | the whole-word group with `<lineNumber>` and a space in front |
| plain | UPPER(address field) LIKE `'<lineNumber> <street>%'` | the whole-word group with `<lineNumber>` and a space in front |

**Whole-word group.** The group is four LIKE alternatives joined with OR inside one pair of brackets. With `<lead>` for the text in front, they are `'<lead><core>'`, `'<lead><core> %'`, `'<lead>% <core>'` and `'<lead>% <core> %'`: the core word alone, first, last, or in the middle. The first version of this fix asked for the core word anywhere in the text (`'%<core>%'`). The accuracy run then showed one city refusing 14 of 100 homes with could-not-confirm-unique-match, up from none in the run before: a one-letter street matched every street holding that letter, a numbered street matched every longer number ending the same way, and the same street in each quadrant came back, so the candidate list filled and the answer was refused (C7, C21). The answers were never wrong, but a refusal the home did not need is a failure of its own. Asking for the whole word keeps every case of Requirement 28.10 and drops the look-alike streets (Requirements 28.18 to 28.20, Property 26).

The spaced and plain patterns now build the same text. The town clause, the ZIP clause, the exclusion clause, the quoting through `quoteLiteral` and the refusal of `%` and `_` do not change (C20). The core word is quoted like every other value, and every `%` is written after the quote accepted the text. A street part with no word left uses the whole street part, which is quoted the same way.

**Joined letter.** The filter text for a home written with a joined letter ("123A") still equals the filter text for the digits ("123"), and never names the fraction column (Requirement 19.8, Property 18). The core word change touches only the street clause.

**Why this is safe.** The filter now asks for rows that hold the house number and one word of the street. That is a wider set than before, so it can only add rows. The local comparison (`rowPasses`, the suffix reader, the town and ZIP checks) still decides which rows are kept, so a wider fetch cannot keep another home's row. The fetch limits and the "cut short gives no answer" rule (C7, C21) are unchanged. A wider set can reach the row limit more often, and a limit hit still gives a non-answer, never a partial class.

**Residual limit.** A record written with a different street word is still not fetched. Two examples in words: an abbreviation of a long street name used in place of the full name, and a spelled-out ordinal where the geocoder writes digits. The core word cannot match those, and the design does not try to. The limit is stated here so the Owner can decide later whether a name table is worth its risk.

**Tests (tasks 47.1 and 47.2).** The property test in Property 25 uses a small LIKE evaluator written in the test file with its own regular expression: `%` becomes any run of characters, the rest is matched as literal text, and the match is anchored at both ends. It never calls `buildCandidateWhere` to decide a match. The end-to-end case of task 47.2 uses a fake feed with two records for one home and a fake geocoder that maps both record texts and the typed address to one matched line. Before the fix, the filter text from the old rule does not match the second record in the evaluator, so the feed would return one record and the answer would read non-lead. Addresses in tests and in this text are shapes: they use only the forms `packages/sources/test/privacy.test.ts` allows (pinned public buildings and their allowed variants, or text built from parts). No test invents a house number on a real street.

## Data Models

No stored schema changes. `FieldInfo.codes` changes its element type from `string` to `{ code: string; label: string }` (Requirement 2.3) inside `packages/sources`'s own in-memory type; nothing in `censusRow.ts`'s stored row shapes or `schema.sql`'s columns changes, because `fields_hash` is already stored as an opaque 64-character hex string and `field_count` as a plain integer, both unaffected by what went into computing the hash.

```typescript
// feed.ts, changed
export interface FieldInfo {
  name: string;
  type: string;
  codes?: readonly { code: string; label: string }[];
}

export function fieldCoverage(spec: SourceSpec): string[];
export function specFingerprint(spec: SourceSpec, liveFields: readonly FieldInfo[]): string | 'fields-missing';
export const FINGERPRINT_SCHEME: 'fields-v2';

// address.ts, changed
export const UNREADABLE: unique symbol;
export type SuffixReading = string | null | typeof UNREADABLE;   // suffix, no suffix, unreadable
export function readSuffix(addressLine: string): SuffixReading;
export interface HomeKey {
  houseNumber: string;     // digits only when the first token is a number joined to a suffix
  suffix: SuffixReading;   // read by readSuffix, the one Suffix_Reader
  streetPart: string;
  zip: string;
  town: string;
}

// confirm.ts, changed
export type RowVerdict =
  | 'keep'
  | 'drop-town-differs'
  | 'drop-zip-differs'
  | 'drop-fraction-differs'
  | 'drop-geocodes-elsewhere'
  | 'unconfirmed-town-unusable'
  | 'unconfirmed-zip-unusable'
  | 'unconfirmed-address-unusable'
  | 'unconfirmed-unit-present'
  | 'unconfirmed-geocoder-matches-not-one';

// leadWord.ts, new, exported from index.ts
export function namesLead(key: string): boolean;
export function namesGalvanized(key: string): boolean;
export function hedgedLead(key: string): boolean;   // Requirement 21, read only by the classifier

// packages/sources/src/deadline.ts, new, exported from index.ts (Requirement 22)
export interface Deadline { at: number; ms: number }
export function startDeadline(ms: number, now?: number): Deadline;
export function remaining(deadline: Deadline, now?: number): number;      // 0 or more, never above ms
export function stepLimit(deadline: Deadline | undefined, ownMs: number): number;  // min(ownMs, remaining)

// fallbackLimiter.ts, changed
export interface FallbackLimiter {
  allowLabel(label: string, ownCap: number): boolean;
  allowClient(route: ClientRoute, client: string): boolean;
}
export function fallbackCap(ownCap: number): number;

// packages/sources/src/countDrops.ts, new, exported from index.ts
export interface CountDayInput { day: string; status: string; version: string; counts: { lead: number; unknown: number } | null }
export interface CountFall { count: 'lead' | 'unknown'; before: number; after: number }
export interface CountDrop { day: string; baseDay: string; fell: CountFall[] }
export function countDrops(days: readonly CountDayInput[]): CountDrop[];

// apps/web/src/cities.ts, changed: CityDay carries the stored row's version,
// and the local countDrops is removed in favour of the engine's
export interface CityDay { /* existing fields */ version: string }
```

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system, essentially a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: `specFingerprint` refuses a live list missing a covered name

*For any* spec shape (ArcGIS, Socrata, or CKAN with or without an address table) and any live field list that is missing at least one name `fieldCoverage(spec)` requires, `specFingerprint(spec, liveFields)` returns `'fields-missing'`, never a hash string.

**Validates: Requirements 1.6, 1.12**

### Property 2: A joined field is looked up under its prefixed name, in every table that reads it

*For any* joined CKAN spec shape and any live field list that holds every entry of `fieldCoverage(spec)` under its `a.` or `l.` prefix, `specFingerprint` returns a hash, not `'fields-missing'`. *For any* such list with one prefixed entry renamed or dropped, it returns `'fields-missing'`. *For any* joined spec shape and any name the spec reads from both tables, `fieldCoverage(spec)` holds both `a.<name>` and `l.<name>`, and a live list that holds only one of the two is refused. *For any* joined spec whose `addressTable.key` equals `leadKey`, the two prefixed key names are both in `fieldCoverage(spec)`, and a change to the live `l.` key entry changes the fingerprint.

**Validates: Requirements 1.5, 1.11, 1.13, 1.14**

### Property 3: A coded value's label is part of its fingerprint

*For any* two field lists that are identical except that one coded value's label differs between them, with codes unchanged, `fieldFingerprint` of the two lists differs.

**Validates: Requirements 2.3, 2.4, 2.7**

### Property 4: `fieldFingerprint` is independent of field and code order

*For any* field list, reordering its fields, and independently reordering the codes within any coded field, leaves `fieldFingerprint`'s result unchanged.

**Validates: Requirements 2.4, 2.8**

### Property 5: A raise-only value that names lead or galvanized never leaves the answer milder

*For any* base class, any raise-only raw value absent from its class map, and any class map, if the value's normalized text names lead with no Hedge_Word, the overall class is `lead`, and the raw value shown is exactly the value the city wrote; if it names galvanized, is not a Hedged_Lead_Name, and the base class is `unknown`, the overall class is `galvanized-requiring-replacement`; if it is a Hedged_Lead_Name and the base ranks below unknown, the overall class is `unknown`; otherwise the overall class equals the base class unchanged. The Hedged_Lead_Name case replaces the first version of this property, which gave `lead` for every value that named lead (Requirement 21). Property 21 states the hedge cases on their own.

**Validates: Requirements 4.3, 4.4, 4.6, 4.9, 4.11, 21.1, 21.2, 21.3**

### Property 6: An official value absent from its class map always reads unknown

*For any* official-part raw value absent from its class map, `classify` returns `unknown`, regardless of whether the value's text names lead or galvanized.

**Validates: Requirements 4.5**

### Property 7: A kept row's fraction or suffix always matches the matched address's

*For any* set of candidate rows and any matched address, no row in the kept set has a suffix that differs from the matched address's own suffix, a row and a matched address that both read as no suffix are kept, and a row or a matched address that reads as unreadable is never kept. The expected reading of each generated address line and fraction column comes from a table written in the test, and `readSuffix` is never its own oracle. The home and the rows are built through the parser, never by setting a suffix by hand. Property 17 states the unreadable case on its own.

**Validates: Requirements 5.1, 5.2, 5.5, 5.6, 5.7, 5.8, 5.10, 5.13, 5.14, 5.15, 19.6, 19.11**

### Property 8: `countDrops` lists exactly the days where lead or unknown each independently fell more than 10% from the base day

This property replaces Property 26 of `m8-fixes` and its test. *For any* sequence of `CountDayInput` days (any statuses, versions and non-negative counts), `countDrops` returns one entry for exactly those `ok` days that have a Version_Base and for which the lead count, or the unknown count, compared on its own to the Version_Base's same count, fell strictly more than 10%. The Version_Base of a day is the nearest earlier `ok` day with the same package version as that day. A day has no base, and is not listed, when no earlier `ok` day of its version exists. A different version between the base and the day does not remove the base. A comparison whose base count is zero is skipped. A non-ok day is never listed and never acts as a base. For the sequence 0.11.2 with lead 17,126, then 0.12.0, then 0.11.2 with lead 0, the third day is listed with the first day as its base.

**Validates: Requirements 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.16**

### Property 9: The scope check prints a line for any two specs that differ outside their class maps

*For any* two valid specs that differ at any key path outside a `classMap` object, `walkMatchValues`'s diff between them is non-empty.

**Validates: Requirements 7.1, 7.4, 7.5, 7.8**

### Property 10: The fallback limiter never allows more draws in one window than a label's own cap

*For any* label cap from 1 to 1000, the fallback limiter allows at most `min(20, cap)` draws for that label within one sliding window.

**Validates: Requirements 8.1, 8.2, 8.4, 8.5**

### Property 11: The `Store_Requester`'s read never holds more than one chunk past the cap

*For any* streamed body whose total length exceeds `MAX_STORE_RESPONSE_CHARS`, delivered in chunks of any size, `readCapped` throws once the accumulated length passes the cap, and the number of characters it has decoded at that point exceeds the cap by at most the size of one chunk.

**Validates: Requirements 11.1, 11.2, 11.3**

### Property 12: `fell` holds exactly the counts whose own rule fired, measured from the base day

*For any* sequence of `CountDayInput` days and any `CountDrop` that `countDrops` returns for it, `baseDay` is the day of the nearest earlier `ok` day of the same package version as the listed day, and `fell` contains an entry for a count (`lead` or `unknown`) if and only if that count's base value is above zero and the day's value is strictly more than 10% below it. Each entry's `before` equals that count on the base day and its `after` equals that count on the listed day. `fell` is never empty and never holds the same count twice.

**Validates: Requirements 6.10, 6.11, 6.19**

### Property 13: Only a Denial_Word stops a lead name from raising

*For any* value that holds the word LEAD or the token PB with no Denial_Word (NON, NOT, NO, UNLIKELY, UNLILKELY) directly before it, with any other words added before, after or between, including LIKELY, COULD, POSSIBLE, SUSPECTED, UNKNOWN and UNKNOW, `namesLead` is true. *For any* value in which a Denial_Word sits directly before every LEAD and PB word, `namesLead` is false. Words are split at every change between a letter and a digit and at every other character. This replaces the first version, in which any Denial_Word anywhere in the value made `namesLead` false (Requirement 20). Property 19 states the old-split comparison.

**Validates: Requirements 4.10, 4.12, 4.14, 20.1, 20.2, 20.3**

### Property 14: The suffix reader never reads a direction letter and reads the same value on both sides

*For any* house number and any token directly after it that is exactly one of N, S, E, W, NE, NW, SE or SW, `readSuffix` returns no suffix. *For any* house number and any suffix form (a numeric fraction, letters joined to the number with or without a hyphen, or a single non-direction letter), `readSuffix` gives the same suffix for the Matched_Address and for a row's address text or fraction column that carries the same suffix, and no suffix for an address line that carries none. The test joins the fraction column to the house number exactly as the code does, with no space. This replaces the first version, which returned `null` for both "none" and "unreadable" (Requirement 19).

**Validates: Requirements 5.1, 5.2, 5.3, 5.4, 5.11, 5.12, 19.1, 19.7, 19.10**

### Property 15: One base per version, and a returning version keeps its own base

*For any* sequence of `CountDayInput` days in which package versions alternate, the base of each listed day is the nearest earlier `ok` day of the same version, never a day of another version, and the first `ok` day of each version is never listed. Reordering days of other versions between two days of one version does not change whether the second of those two days is listed.

**Validates: Requirements 6.5, 6.6, 6.21**

### Property 16: The store client takes nothing from the PG environment

*For any* values of the `PG` variables that the installed `connection-parameters.js` reads, `storeSettings` refuses to start when `PGOPTIONS` is non-empty, with an error that holds none of its value. Otherwise, the client built from its output has `binary` false, and every field of `client.connectionParameters` except `binary` equals the same field of a client built with an empty environment.

**Validates: Requirements 10.4, 10.8**

### Property 17: Unreadable text is never kept

*For any* home and any candidate row, if the row's reading is unreadable (a non-empty fraction column that is not a readable suffix, a first token that starts with the house number's digits and carries other text, or a second token that holds a digit, a slash or a fraction character and is not a readable suffix or an ordinal), or the home's reading is unreadable, `rowPasses` does not keep the row, including when both sides are unreadable. The expected reading of each generated value comes from a table written in the test.

**Validates: Requirements 19.2, 19.3, 19.4, 19.6, 19.11, 19.13**

### Property 18: A home written with a joined letter asks the split filter for its digits only

*For any* house number and any single non-direction letter, a home built from the matched line "<digits><letter> <street>" gives a split-pattern filter text equal to the text built for the plain house number, which names no suffix clause and never names the fraction column, and gives no filter clause that holds the joined text as a house number. The expected filter text is built in the test from the parts. The end-to-end keep case for "123A" against Pittsburgh's split row still passes, because the local comparison keeps the row whose suffix reads A.

**Validates: Requirements 19.8, 19.9, 19.14**

### Property 19: A value that named lead under the old word split still names lead

*For any* value that holds a LEAD or PB word when scanned with the old split (runs of letters and digits), `namesLead` is true unless a Denial_Word sits directly before every LEAD and PB word of the new split. The old scan is written in the test with its own regular expression and does not call `namesLead`.

**Validates: Requirements 20.1, 20.2, 20.3, 20.4, 20.8, 20.10**

### Property 20: Galvanized has no denial

*For any* value that holds a galvanized word (GALV, GIP, GSLRR or a misspelling `GALVANIZED_WORD` accepts) as a word of the new split, with any Denial_Word anywhere in the value, `namesGalvanized` is true.

**Validates: Requirements 20.5, 20.6, 20.7**

### Property 21: A hedged lead name lifts to unknown and lowers nothing

*For any* base class, any class map and any raise-only value that names lead and holds LIKELY, COULD or UNKNOWN, the overall class is `unknown` when the base ranks below unknown, and equals the base class when the base is unknown, galvanized requiring replacement or lead. A galvanized word in the same value changes nothing. The expected class comes from a table written in the test. For any raise-only value that names lead with no such word, the overall class is `lead`.

**Validates: Requirements 21.1, 21.2, 21.3, 21.4, 21.5, 21.6, 21.12**

### Property 22: One deadline bounds a whole lookup

*For any* geocode duration and any candidate-call duration, on a fake clock, the lookup ends by 30 seconds plus one scheduling tick, no outside call starts once the remaining time is zero, and the limit given to each call is the lesser of the call's own limit and the time that remains. `remaining` is never negative and never above the starting budget.

**Validates: Requirements 22.1, 22.2, 22.3, 22.6, 22.7, 22.8**

### Property 23: A command prints no raw outside text

*For any* text that comes from a city, from Census or from EPA, the line a command prints for it holds no character outside printable ASCII. For any suffix reading, the printed and the JSON form is a string, and an unreadable reading is the word "unreadable". The scan is a character-range check written in the test, and it does not call `printable()`.

**Validates: Requirements 23.1, 23.2, 23.5, 23.6**

### Property 24: A store URL is accepted only with a port from 1 to 65535

*For any* integer port, `storeSettings` accepts a URL with that port if and only if the port is from 1 to 65535, the client built from the settings uses the URL's port even when `PGPORT` is set, and the error text for a refused URL holds no part of the URL.

**Validates: Requirements 24.1, 24.3, 24.5**

### Property 25: A record of the same home written another way is always matched by the filter

*For any* street name, any Direction_Word (or none), any Street_Type_Word (or none) and any of the three address patterns, a row text made from the home's number and the Core_Word, with any direction word and any street type around it, matches the built filter. *For any* confirmed line and any row text that differs from it only by a missing street type, the other spelling of the type, a missing direction word, or an extra direction word, the row text matches the built filter for each of the split, spaced and plain patterns. *For any* home written with a joined letter, the filter text equals the filter text for its digits and never names the fraction column. The matching is done by a small LIKE evaluator written in the test with its own regular expression, and the test never calls the code under test to decide a match. The generators build every text from parts, and no test text is a real address.

**Validates: Requirements 28.1, 28.2, 28.5, 28.6, 28.8, 28.10, 28.12**

### Property 26: A street whose name only contains the core word is not fetched

*For any* street name, any letters added before it, after it or on both sides, and any of the three address patterns, the row text of the longer name does not match the built filter, and the row text of the name alone does. *For any* one-letter street, the filter matches that street and no street whose name only holds the letter. *For any* numbered street, the filter does not match a longer number that ends the same way.

**Validates: Requirements 28.18, 28.19, 28.20**

## Error Handling

Every new or changed failure path returns an existing non-answer shape or a narrowly new internal signal that a caller immediately maps to an existing non-answer, never a thrown error that reaches a client:

| Failure | Where | Result |
|---|---|---|
| A covered field is missing from a live field list | `specFingerprint` | `'fields-missing'` (internal), which `checkFields`, `fingerprint.ts`, and `gate.ts` each map to their own existing failure shape (`source-changed`, a non-zero exit printing the missing names, or `fail('fields-changed')` printing the missing names) |
| Detroit's field check fails before a census call | `app/api/count/route.ts` | `source-changed` or `source-unavailable` with no number and no census call, same shape the lookup path already returns |
| A row's fraction or suffix differs from the matched address's | `confirm.ts`'s `rowPasses` | `'drop-fraction-differs'`, a drop, not an answer and not unconfirmed |
| The store response stream passes its character cap | `limits.ts`'s `readCapped` | throws; the existing `catch` in `createLimits`'s `beforeRequest`/`allowClient` already treats any thrown error from the store path as a failure and falls back to the local limiter |
| `countDrops`, scope check, or fallback cap given malformed input | respective pure functions | these are pure functions over already-validated internal data (a `CountDayInput[]` built from parsed `CityDay` rows, a parsed `SourceSpec`, a number); no new external input reaches them, so no new error path is introduced |
| A database URL has a query other than `sslmode=verify-full`, an empty user, password or database, or a bad scheme | `storeSettings` | a startup error naming only the variable, never any part of the URL; no client is built |
| `PGOPTIONS` is set to anything but the empty string | `storeSettings` | a startup error that names only `PGOPTIONS` and never its value; no client is built |
| The count refresh deadline has passed before a step starts | `app/api/count/route.ts` | `source-unavailable` with no number, no further call, and the 30-second cache override |
| The lookup deadline has passed before an outside call starts | `net.ts`'s `guardedFetch`, `route.ts`'s `runCandidates`, and the Lookup_Route's `beforeRequest` wrapper | the call is not made and reads as a timeout, so the lookup gives the existing `source-unavailable` with no class |
| A row or the matched line reads as an unreadable suffix | `confirm.ts`'s `rowPasses` | `'drop-fraction-differs'`, so the row is not kept and no class comes from it |
| A database URL has port 0 or a port above 65535 | `storeSettings` | a startup error naming only the variable |
| `prove-live.ts`'s answer-shape check fails | `prove-live.ts`'s `answerKeyProblem`, `sourceUrl` check, `validAsOf` check | the existing step-level `{ pass: false, detail }` shape; the script already exits non-zero on any failed step |

No new error class is introduced. `RowVerdict` gains one member (`'drop-fraction-differs'`), following the file's existing pattern of a fixed, named verdict carrying no address text (C40).

## Testing Strategy

**Unit and integration tests** cover the concrete scenarios each requirement names: the Dallas-shaped and St. Louis-shaped coded-value label swap (Requirement 2.7), the `countDrops` scenarios of Requirement 6.17 to 6.20 (Detroit lead falling from 17,126 to 0 with unknown unchanged, lead rising while unknown falls 11 percent, a day after a non-ok day, a day after a version change, a zero base, a first day, and the `fell` contents), including the site-path case below, the one case per scope-check key named in Requirement 7.3, the Count_Refresh_Label 7th-draw refusal (Requirement 8.3), the four-key Prove_Live answer and each single-field failure (Requirement 9.5), the `PGHOST`/`PGSSLMODE` override test (Requirement 10.5), the exactly-at-cap `Store_Requester` body (Requirement 11.4), the `structure.md`/hint-text wording tests (Requirement 12.4), and the `dev` script value test (Requirement 13.6). Requirements 10, 14, 15 and 16 add their own example tests, described in their sections above: the real-`pg` connection-parameter tests and the scan of every `pg` client, the shared-deadline tests, the `.gitignore` test, and the accuracy-version test. The Norfolk measurement of Requirement 17 has no test. Each fix's test is written and run against the pre-fix code to confirm it fails, then against the fix to confirm it passes, per Requirement 18.15; this is a task-execution discipline, not something encoded in a test file.

**Property-based tests**, using `fast-check` (already a dependency in both `packages/sources` and `apps/web`) and `vitest`, implement the 24 properties above. Every property test:

- Runs a minimum of 100 iterations, using the existing `RUNS = 100` and `RUNS_HEAVY = 1000` constants in `packages/sources/test/helpers/propertyConfig.ts`.
- Is tagged with a comment referencing its design property number, in the format: **Feature: m8-fixes-2, Property N: \<property text\>**.
- Implements exactly one correctness property per test file or `describe` block, matching the existing one-property-per-file convention.

**Required test files, by component** (new unless noted; naming follows the existing `<module>.<aspect>.property.test.ts` and `<module>.test.ts` convention):

- `packages/sources/test/feed.specFingerprint.property.test.ts`: Property 1.
- `packages/sources/test/dialect.ckan.fieldPrefix.property.test.ts`: Property 2, including the spec whose `addressTable.key` equals `leadKey`.
- Extend `packages/sources/test/feed.fieldFingerprint.property.test.ts`: Properties 3, 4.
- `packages/sources/test/classify.raiseOnlyText.property.test.ts`: Properties 5, 6.
- `packages/sources/test/leadWord.denial.property.test.ts`: Property 13, plus the St. Louis cases of Requirement 4.13.
- `packages/sources/test/address.readSuffix.property.test.ts`: Property 14. Every address test builds its home and rows through `readSuffix`.
- `packages/sources/test/address.fraction.property.test.ts` (extends the existing fraction fixture coverage in `address.rowaddress.fraction.property.test.ts`): Property 7.
- `packages/sources/test/countDrops.property.test.ts` (new): Properties 8, 12 and 15, plus the example cases of Requirement 6.17 to 6.19 and the sequence 0.11.2 lead 17,126, 0.12.0, 0.11.2 lead 0 of Requirement 6.21.
- `apps/web/test/cities.countDrops.property.test.ts` (existing file, rewritten): checks that `cities.ts` keeps no copy of the rule and maps `CountDrop` to the same day strings as before, and holds the site-path example of Requirement 6.20. That example builds stored rows through `shapeCities` where the day after a version change would have fallen more than 10 percent against the earlier version, and asserts the day is not listed. The Property 8 text is the rule this file's old Property 26 test pinned. The file also runs the sequence 0.11.2 lead 17,126, 0.12.0, 0.11.2 lead 0 from stored rows through `shapeCities`, and expects the third day listed (Requirement 6.21).
- `packages/sources/test/agentScope.matchFieldWalk.property.test.ts`: Property 9.
- `apps/web/test/limits.countRefresh.property.test.ts` (existing file, extended for the fallback-cap rule): Property 10.
- `apps/web/test/limits.storeRequesterCap.property.test.ts`: Property 11.
- `apps/web/test/db.pgEnv.property.test.ts`: Property 16. It uses the real `pg` connection-parameter code and mocks nothing.

Every property test must be shown failing against the pre-fix code and passing after the fix, per Requirement 18.15.

**Second wave test files** (Requirements 19 to 25, run under the test rule of Requirement 26; names follow the same convention):

- `packages/sources/test/address.readSuffix.property.test.ts` (existing): Property 14, rewritten for three answers.
- `packages/sources/test/address.fraction.property.test.ts` (existing): Properties 7 and 17, with the expected readings in a table.
- `packages/sources/test/confirm.suffixDiffers.test.ts` (existing): the drop cases for "E", "N", "AB", "REAR", "-307", "A-B", "½" and "1/2A", the drop case for a second token "2B", the keep cases for the lettered DC street and the numbered DC street (both with house number 1500) on both sides, and the end-to-end "123A" case against a Pittsburgh split row.
- `packages/sources/test/where.splitSuffix.property.test.ts` (new): Property 18. Its description now says the built filter text for "123A" equals the built filter text for "123" and never names the fraction column.
- `packages/sources/test/leadWord.denial.property.test.ts` (existing): Properties 13, 19 and 20, with every value of Requirement 20 shown with its answer before and after.
- `packages/sources/test/classify.hedgedLead.property.test.ts` (new): Property 21, plus the Dallas and nys cases of Requirement 21.
- `packages/sources/test/specs.leadWordHits.test.ts` (existing): the Exception_List holds only official keys and refuses a raise-only key.
- `packages/sources/test/lookup.deadline.property.test.ts` (new): Property 22, the 9.5-second geocode case and the case of a first call starting 29 seconds after entry that gets 1 second, on a fake clock.
- `packages/sources/test/scripts.printable.property.test.ts` (new): Property 23, the bidirectional-control case through `prove`, and a check that the printed and JSON form of an unreadable suffix is "unreadable".
- `apps/web/test/storeSettings.port.property.test.ts` (new): Property 24, with port 0, port 65536 and the `PGPORT` case.
- `apps/web/test/deploy.ownerUrl.test.ts` (new): `docs/deploy.md` names `sslmode=verify-full`.

Each of these is shown failing for the right reason on the code as it is, before any fix, and passing after (Requirement 26). A test that guards a rule that already holds says so beside the test.
