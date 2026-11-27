# Accuracy

Run: 2026-11-27T17:28:02.745Z
Command: npm run accuracy -- --all 100 --write
Rows per city: 100

| City | Drawn | Unresolved | Answered | Same record | Wrong record | Class same | More severe | More severe (multi-record) | Less severe | Refused | Visitor could not pick | Started as confirm-address | Started as more-than-one-address | Near-miss tried | Near-miss matched | Near-miss shown for confirmation | Draws failed | Median ms | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| detroit | 100 | 0 | 67 | 67 | 0 | 67 | 0 | 0 | 0 | 8 | 25 | 73 | 25 | 41 | 0 | 41 | 0 | 2410 | pass |
| denver | 100 | 0 | 89 | 89 | 0 | 89 | 0 | 0 | 0 | 10 | 1 | 99 | 1 | 50 | 0 | 50 | 0 | 2407 | pass |
| philadelphia | 100 | 0 | 84 | 84 | 0 | 82 | 2 | 2 | 0 | 14 | 2 | 96 | 1 | 49 | 0 | 49 | 0 | 2408 | pass |
| dallas | 100 | 0 | 90 | 90 | 0 | 90 | 0 | 0 | 0 | 10 | 0 | 98 | 0 | 50 | 0 | 50 | 0 | 2218 | pass |
| stlouis | 100 | 0 | 84 | 84 | 0 | 84 | 0 | 0 | 0 | 16 | 0 | 97 | 0 | 50 | 0 | 50 | 0 | 3057 | pass |
| dc | 100 | 0 | 94 | 94 | 0 | 94 | 0 | 0 | 0 | 5 | 1 | 100 | 0 | 40 | 0 | 40 | 0 | 2207 | pass |
| akron | 100 | 0 | 96 | 96 | 0 | 96 | 0 | 0 | 0 | 4 | 0 | 99 | 0 | 50 | 0 | 50 | 0 | 2422 | pass |
| nys | 100 | 0 | 65 | 65 | 0 | 52 | 13 | 13 | 0 | 35 | 0 | 90 | 0 | 49 | 0 | 49 | 0 | 2347 | pass |
| pittsburgh | 100 | 0 | 82 | 82 | 0 | 82 | 0 | 0 | 0 | 18 | 0 | 86 | 0 | 50 | 0 | 49 | 0 | 2421 | pass |
| **Total** | 900 | 0 | 751 | 751 | 0 | 736 | 15 | 15 | 0 | 120 | 29 | 838 | 27 | 429 | 0 | 428 | 0 | 2408 | pass |

## What these numbers mean

- **Same record**: the matcher found the very record the accuracy check drew, by its own row id.
- **Wrong record**: the matcher found a record, but not the one that was drawn.
- **Near-miss**: a slightly altered address (a changed house number, an added letter, a swapped direction or suffix) that the matcher still matched to the drawn record. That is a failure: a typo must never land on the drawn home's record. An altered address that matches a different real home is that home's own answer, and is fine. Only an altered address that matched the drawn record is counted as a near-miss.
- **Near-miss shown for confirmation**: a slightly altered address that the matcher did not answer for, and instead showed the geocoder's line to confirm. That is the expected result and never fails a city.
- **Started as confirm-address** and **started as more-than-one-address**: rows whose first lookup asked the visitor to confirm one line, or to pick from several. They are counts only and never fail a city.
- **Refused** (a non-answer, or a visitor who could not pick a choice) is the correct outcome when an address cannot be matched with certainty. Refusing is not a failure, and this report never marks a city failed for refusing.
- When a typed address does not exist, the geocoder may suggest the nearest real one. We show it and ask the visitor to confirm, and never answer for it on our own.
- A draw the city's server did not return in time is skipped and counted; it says nothing about matching.
- This measures whether the matcher finds the right record and the right class. It is not a water test, and a record is not a test result.
