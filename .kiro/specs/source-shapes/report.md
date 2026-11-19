# source-shapes final report (task 10.1)

Run from the repository root. No git command was run. The only address used is the public test address 2 Woodward Ave, Detroit.

| # | Command | Exit | Result |
|---|---------|------|--------|
| 1 | `npm run build` | 0 | `tsc` ran with no errors. |
| 2 | `npm test` | 0 | 40 test files passed, 413 tests passed, 0 failed. No skipped count was printed. |
| 3 | `npm run crosscheck` | 0 | rows total 253950, more-severe 0, equal 253950, less-severe 0. |
| 4 | `npm run lookup -- "2 Woodward Ave, Detroit, MI 48226"` | 0 | State `answer`. See below. |
| 5 | `npm run census` | 0 | `basis` "city class", `version` "0.3.0", total 253950. See below. |
| 6 | `npm pack -w @aavi/sources` | 0 | One new file, `aavi-sources-0.3.0.tgz` (21417 bytes, 50 files, version 0.3.0). |

An older `aavi-sources-0.2.0.tgz` is also at the repository root. It was there before this task and was not touched.

## Crosscheck
Printed 94 group lines, then the four totals above. The group lines hold only city class text and material codes, no addresses. Zero rows were more or less severe, so there is nothing to report on the rule or the maps.

## Lookup
- matchedAddress: `2 WOODWARD AVE, DETROIT, MI, 48226`
- class: unknown, base: unknown
- wholeLine: field FEDERALCLASSIFICATION, role official, raw "Lead Status Unknown", class unknown
- utilitySide: class unknown, part PUBLICMATERIAL (raise-only), raw null, class unknown
- homeSide: class unknown, part PRIVATEMATERIAL (raise-only), raw null, class unknown
- recordCount: 3
- sourceName: Detroit Water and Sewerage Department
- sourceUrl: https://detroitmi.gov/LSLR
- asOf: `date not published`

Note for the owner: Detroit's spec declares `asOf.kind` as `none`, so the source publishes no record date and the answer says so. The task text asked for the source's own `asOf`. The field is present and is the honest value for this source. It is not a date.

## Census
```
source: detroit
takenAt: 2026-11-19T11:42:23.293Z
version: 0.3.0
basis: city class
total: 253950
counts: lead 17217, galvanized-requiring-replacement 1775, unknown 203504, non-lead 31454
rawCounts: "Non-Lead" 31454, "Galvanized" 1775, "" 8, "Lead Status Unknown" 203496, "Lead" 17217
returnCountOnly total equals census total: yes
```

## Property test files
Each `fc.assert` uses `numRuns: RUNS_HEAVY` (1000 runs). The count of assertions per file is below, so runs per file is the assertion count times 1000. Vitest did not print per-property run counts, so these are derived from the source, not from the output.

| File | fc.assert | Runs |
|------|-----------|------|
| address.property.test.ts | 2 | 2000 |
| answer.property.test.ts | 2 | 2000 |
| asof.property.test.ts | 1 | 1000 |
| census.property.test.ts | 5 | 5000 |
| classify.property.test.ts | 14 | 14000 |
| crosscheck.property.test.ts | 4 | 4000 |
| feed.property.test.ts | 1 | 1000 |
| lookup.answer.property.test.ts | 2 | 2000 |
| lookup.failures.property.test.ts | 5 | 5000 |
| lookup.localmatch.property.test.ts | 4 | 4000 |
| lookup.unconfirmed.property.test.ts | 3 | 3000 |
| net.property.test.ts | 2 | 2000 |
| overall.property.test.ts | 6 | 6000 |
| quote.property.test.ts | 2 | 2000 |
| reader.property.test.ts | 4 | 4000 |
| record.property.test.ts | 5 | 5000 |
| sample.property.test.ts | 3 | 3000 |
| spec.property.test.ts | 3 | 3000 |
| where.property.test.ts | 2 | 2000 |

## Credits
Not available to this agent. No figure is stated.
