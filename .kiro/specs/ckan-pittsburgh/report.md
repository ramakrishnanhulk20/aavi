# ckan-pittsburgh live verification report (task 9)

Run on 2026-11-24 from the repository root `d:\Projects\Kiroween\aavi`. No file in the product was changed: no class map, rule, threat model, website, Crew App or city gate. The only test change is the timeout fix described under "npm test". The only addresses used are the public buildings named in the task.

## Result in one line

Build passed. Every one of the 36 live commands and `npm pack` exited 0. `npm test` passed twice in a row: 1,114 of 1,114 tests, 0 failed, 0 skipped.

## Exit codes

| # | Command | Exit | Time |
|---|---------|------|------|
| 1 | `npm run build` | 0 | |
| 2 | `npm test` (run twice, after the timeout fix) | 0 | 61.6 s, 40.8 s |
| 3 | `npm run lookup -- pittsburgh "414 Grant St, Pittsburgh, PA 15219"` | 0 | 7.6 s |
| 4 | `npm run census -- pittsburgh` | 0 | 1.6 s |
| 5 | `npm run crosscheck -- pittsburgh` | 0 | 1.3 s |
| 6 | `npm run sample -- pittsburgh 20` | 0 | 40.5 s |
| 7 | `npm run lookup -- "2 Woodward Ave, Detroit, MI 48226"` | 0 | 4.7 s |
| 8 | `npm run census` | 0 | 2.5 s |
| 9 | `npm run crosscheck` | 0 | 1.9 s |
| 10 | `npm run sample -- 20` | 0 | 44.7 s |
| 11 | `npm run lookup -- denver "10 W 14th Ave Pkwy, Denver, CO 80204"` | 0 | 4.1 s |
| 12 | `npm run census -- denver` | 0 | 1.7 s |
| 13 | `npm run crosscheck -- denver` | 0 | 1.1 s |
| 14 | `npm run sample -- denver 20` | 0 | 39.8 s |
| 15 | `npm run lookup -- philadelphia "1400 John F Kennedy Blvd, Philadelphia, PA 19107"` | 0 | 15.5 s |
| 16 | `npm run census -- philadelphia` | 0 | 2.3 s |
| 17 | `npm run crosscheck -- philadelphia` | 0 | 1.5 s |
| 18 | `npm run sample -- philadelphia 20` | 0 | 48.5 s |
| 19 | `npm run lookup -- dallas "1500 Marilla St, Dallas, TX 75201"` | 0 | 4.2 s |
| 20 | `npm run census -- dallas` | 0 | 4.2 s |
| 21 | `npm run crosscheck -- dallas` | 0 | 1.7 s |
| 22 | `npm run sample -- dallas 20` | 0 | 39.8 s |
| 23 | `npm run lookup -- stlouis "1200 Market St, St. Louis, MO 63103"` | 0 | 4.0 s |
| 24 | `npm run census -- stlouis` | 0 | 4.4 s |
| 25 | `npm run crosscheck -- stlouis` | 0 | 0.9 s |
| 26 | `npm run sample -- stlouis 20` | 0 | 71.0 s |
| 27 | `npm run lookup -- dc "2000 14th St NW, Washington, DC 20009"` | 0 | 4.2 s |
| 28 | `npm run census -- dc` | 0 | 4.9 s |
| 29 | `npm run crosscheck -- dc` | 0 | 2.0 s |
| 30 | `npm run sample -- dc 20` | 0 | 41.4 s |
| 31 | `npm run lookup -- akron "166 S High St, Akron, OH 44308"` | 0 | 5.6 s |
| 32 | `npm run census -- akron` | 0 | 1.6 s |
| 33 | `npm run crosscheck -- akron` | 0 | 0.9 s |
| 34 | `npm run sample -- akron 20` | 0 | 39.0 s |
| 35 | `npm run lookup -- nys "65 Niagara Sq, Buffalo, NY 14202"` | 0 | 5.9 s |
| 36 | `npm run census -- nys` | 0 | 10.0 s |
| 37 | `npm run crosscheck -- nys` | 0 | 63.4 s |
| 38 | `npm run sample -- nys 20` | 0 | 60.8 s |
| 39 | `npm pack -w @aavi/sources` | 0 | 0.9 s |

## Build

`tsc` for `@aavi/sources@0.6.0` printed no errors.

## npm test

The type check (`tsc --noEmit -p tsconfig.test.json`) passed. Vitest 5.1.0 then printed this on each of two full runs in a row (61.6 s and 40.8 s), both with exit code 0:

```
Test Files  65 passed (65)
     Tests  1114 passed (1114)
```

0 failed, 0 skipped, so Requirement 22.1 is met.

Timeout fix: property tests that ran longer than about 2.5 s under full-suite load, including the two that had timed out (`test/sample.ckan.property.test.ts` Property 17 and `test/token.property.test.ts` Property 21, which is Property 19 in this spec's numbering), now carry an explicit 120,000 ms timeout, as `test/dialect.ckan.reply.property.test.ts` already did, and no run count was lowered.

The earlier failures were timeouts only: no assertion failed and no counterexample was produced.

## Pittsburgh answer

`npm run lookup -- pittsburgh "414 Grant St, Pittsburgh, PA 15219"` gave:

- state: `answer`
- matchedAddress: `414 GRANT ST, PITTSBURGH, PA, 15219`
- class: `unknown`, base: `unknown`
- wholeLine: `not-published`
- utilitySide: class `unknown`, part `public_status` (official), raw `"UNKNOWN"`, class `unknown`
- homeSide: class `unknown`, part `private_status` (official), raw `"UNKNOWN"`, class `unknown`
- recordCount: 2
- sourceName: Western Pennsylvania Regional Data Center, Parcel-level Lead Hazard Data
- sourceUrl: https://data.wprdc.org/dataset/lead-risk
- asOf: date `2025-09-23`, basis `dataset last updated`

## Pittsburgh census

Basis `combined sides`, total 582,184, version 0.6.0, takenAt 2026-11-24T07:07:48.764Z. The script printed `returnCountOnly total equals census total: yes`.

| Class | Measured | Reference (22.7) | Difference |
|-------|----------|------------------|------------|
| lead | 20,656 | 20,656 | 0 |
| galvanized requiring replacement | 0 | 0 | 0 |
| unknown | 457,603 | 457,603 | 0 |
| non-lead | 103,925 | 103,925 | 0 |
| total | 582,184 | 582,184 | 0 |

Raw counts by `[public_status, private_status]`:

```
["LEAD","LEAD"]          4864
["LEAD","NOT LEAD"]      2973
["LEAD","UNKNOWN"]       1440
["NOT LEAD","LEAD"]      6469
["NOT LEAD","NO LINE"]   31
["NOT LEAD","NOT LEAD"]  103925
["NOT LEAD","UNKNOWN"]   50044
["UNKNOWN","LEAD"]       4910
["UNKNOWN","NOT LEAD"]   7442
["UNKNOWN","UNKNOWN"]    19127
[null,null]              380959
```

## Pittsburgh Crosscheck

Eleven group lines, then the totals:

```
group "LEAD"     "LEAD"      lead      4864
group "LEAD"     "NOT LEAD"  lead      2973
group "LEAD"     "UNKNOWN"   lead      1440
group "NOT LEAD" "LEAD"      lead      6469
group "NOT LEAD" "NO LINE"   unknown   31
group "NOT LEAD" "NOT LEAD"  non-lead  103925
group "NOT LEAD" "UNKNOWN"   unknown   50044
group "UNKNOWN"  "LEAD"      lead      4910
group "UNKNOWN"  "NOT LEAD"  unknown   7442
group "UNKNOWN"  "UNKNOWN"   unknown   19127
group null       null        unknown   380959
rows total 582184
rows lead 20656
rows galvanized-requiring-replacement 0
rows unknown 457603
rows non-lead 103925
```

Every class matches the reference, difference 0 in each row. `"NO LINE"` on the home side reads unknown, because it is not on the non-lead list.

Rows less severe: not measured. Pittsburgh publishes no whole-line class, so `scripts/crosscheck.ts` has no city class to compare against and prints class totals instead of more, equal and less. This is the same output shape as St. Louis, DC and Akron. It is not a zero.

## Pittsburgh sample

```
selected: 20
answer: 12
address-not-found: 7
more-than-one-address: 0
no-exact-match: 1
could-not-confirm-unique-match: 0
source-unavailable: 0
median ms per lookup: 1586
```

Unresolved: 8 of 20 (7 address not found, 1 no exact match). Median time 1,586 ms per lookup.

## The eight earlier sources

All 32 commands exited 0. Every lookup returned state `answer` for its public building. Each census printed `returnCountOnly total equals census total: yes`. No Crosscheck with a city class printed a less-severe row.

| Source | Lookup class | Census basis | Census total | Crosscheck | Sample (answer / unresolved, median ms) |
|--------|--------------|--------------|--------------|------------|------------------------------------------|
| detroit | unknown | city class | 253,953 | total 253,953; more 0, equal 253,953, less 0 | 11 / 9, 1,259 |
| denver | non-lead | city class | 311,470 | total 311,470; more 0, equal 311,470, less 0 | 17 / 3, 1,372 |
| philadelphia | non-lead | city class | 530,791 | total 530,791; more 0, equal 530,791, less 0 | 19 / 1, 1,230 |
| dallas | unknown | city class | 325,950 | total 325,950; more 102, equal 325,848, less 0 | 19 / 1, 1,230 |
| stlouis | lead | combined sides | 112,950 | lead 10,640, galv 724, unknown 53,477, non-lead 48,109 | 17 / 3, 1,946 |
| dc | non-lead | combined sides | 128,169 | lead 10,444, galv 551, unknown 8,772, non-lead 108,402 | 20 / 0, 1,274 |
| akron | unknown | combined sides | 89,059 | lead 1,683, galv 7,486, unknown 5,481, non-lead 74,409 | 20 / 0, 1,144 |
| nys | unknown | city class | 5,863,097 | total 5,863,097; more 135,274, equal 5,727,823, less 0 | 13 / 7, 1,541 |

Census counts by class:

| Source | lead | galvanized requiring replacement | unknown | non-lead |
|--------|------|----------------------------------|---------|----------|
| detroit | 17,139 | 1,776 | 203,385 | 31,653 |
| denver | 9,939 | 0 | 21,555 | 279,976 |
| philadelphia | 22,500 | 1,709 | 226,092 | 280,490 |
| dallas | 0 | 22 | 252,336 | 73,592 |
| stlouis | 10,640 | 724 | 53,477 | 48,109 |
| dc | 10,444 | 551 | 8,772 | 108,402 |
| akron | 1,683 | 7,486 | 5,481 | 74,409 |
| nys | 418,101 | 48,066 | 2,013,403 | 3,383,527 |

Unresolved breakdown in the samples:

| Source | address not found | more than one address | no exact match | could not confirm unique match | source unavailable |
|--------|------|------|------|------|------|
| detroit | 1 | 6 | 2 | 0 | 0 |
| denver | 0 | 0 | 3 | 0 | 0 |
| philadelphia | 0 | 0 | 1 | 0 | 0 |
| dallas | 1 | 0 | 0 | 0 | 0 |
| stlouis | 0 | 0 | 0 | 3 | 0 |
| dc | 0 | 0 | 0 | 0 | 0 |
| akron | 0 | 0 | 0 | 0 | 0 |
| nys | 2 | 0 | 5 | 0 | 0 |

Lookup details for the earlier sources:

- detroit: `2 WOODWARD AVE, DETROIT, MI, 48226`, whole line `FEDERALCLASSIFICATION` "Lead Status Unknown", both sides unknown (raw null), recordCount 3, asOf `date not published`.
- denver: `10 W 14TH AVE, DENVER, CO, 80204`, whole line non-lead, sides not published, recordCount 2, asOf 2026-11-10 (record date).
- philadelphia: `1400 JOHN F KENNEDY BLVD, PHILADELPHIA, PA, 19107`, whole line and both sides non-lead, recordCount 5, asOf 2026-11-14 (layer last edited).
- dallas: `1500 MARILLA ST, DALLAS, TX, 75201`, whole line unknown, both sides unknown, recordCount 2, asOf 2026-11-23 (layer last edited).
- stlouis: `1200 MARKET ST, SAINT LOUIS, MO, 63103`, both sides lead (status 1, material 109), recordCount 1, asOf 2026-11-23 (layer last edited).
- dc: `2000 14TH ST NW, WASHINGTON, DC, 20009`, both sides non-lead, a blank `POEServiceMaterialType` part reads unknown, recordCount 1, asOf `date not published`.
- akron: `166 S HIGH ST, AKRON, OH, 44308`, utility side non-lead (`OT`), home side unknown (`MU`), overall unknown, recordCount 2, asOf 2024-10-16 (layer last edited).
- nys: `65 NIAGARA SQ, BUFFALO, NY, 14202`, whole line and both sides unknown, recordCount 1, asOf 2026-10-06 (dataset last updated).

What "unchanged" rests on: the commands run, exit 0, print the same output shape as before, and give no less-severe row. The offline checks that the code is unchanged are Property 22 (`test/dialect.unchanged.property.test.ts`, earlier dialects compared with the 0.5.0 builders) and the recorded replays in `test/cities.replay.test.ts`. Both passed in the full run. The live counts move as cities edit their data. For example, Detroit was 253,950 on 2026-11-19 in the source-shapes report and is 253,953 today. That is the source changing, not the code. Earlier reports for the other seven sources are not in this repository, so I cannot compare their live numbers line by line.

## npm pack

`npm pack -w @aavi/sources` wrote `aavi-sources-0.6.0.tgz`: name `@aavi/sources`, version 0.6.0, package size 39.0 kB, unpacked 183.7 kB, 76 files, shasum `3a39677cf2f7c7ef3666107d5a0b04348bf58760`. The tarball was then deleted. The older `aavi-sources-0.2.0.tgz` and `aavi-sources-0.3.0.tgz` at the root were there before and were not touched.

## Property tests and run counts

Every `fc.assert` in the suite uses `numRuns: RUNS_HEAVY`, which is 1,000 (`test/helpers/propertyConfig.ts`). Vitest does not print per-property run counts, so the counts below come from the source: assertions times 1,000. The suite has 41 property test files, 203 assertions, 203,000 runs in total.

This spec's properties:

| Property | File | fc.assert in file | Runs | Result |
|----------|------|-------------------|------|--------|
| 1, 2, 3 | spec.ckan.property.test.ts | 12 | 12,000 | passed |
| 4, 5, 6 | where.split.property.test.ts | 8 | 8,000 | passed |
| 7, 8 | dialect.ckan.property.test.ts | 2 | 2,000 | passed |
| 9, 10, 11, 12, 13 | dialect.ckan.reply.property.test.ts | 10 | 10,000 | passed |
| 10, 11 (lookup timeouts and faults) | lookup.timeout.property.test.ts | 11 | 11,000 | passed |
| 13 | crosscheck.property.test.ts | 7 | 7,000 | passed |
| 14 | asof.ckan.property.test.ts | 2 | 2,000 | passed |
| 15 | address.rowaddress.property.test.ts | 4 | 4,000 | passed |
| 16, 20 | lookup.ckan.property.test.ts | 4 | 4,000 | passed |
| 17, 18 | sample.ckan.property.test.ts | 5 | 5,000 | passed |
| 19 | token.property.test.ts | 7 | 7,000 | passed |
| 21 | feed.timeout.property.test.ts | 5 | 5,000 | passed |
| 22 | dialect.unchanged.property.test.ts | 4 | 4,000 | passed |
| 23 | recorder.property.test.ts | 1 | 1,000 | passed |

Shared files hold assertions from earlier specs too, so "fc.assert in file" counts all of them.

## Credits used

Not visible to this agent. No figure is stated.
