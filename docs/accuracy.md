# Accuracy

Run: 2026-12-03T20:23:41.218Z
Engine version: 0.12.0
Command: npm run accuracy -- --all 100 --write
Rows per city: 100

| City | Drawn | Unresolved | Answered | Same record | Wrong record | Class same | More severe | More severe (multi-record) | Less severe | Refused | Visitor could not pick | Started as confirm-address | Started as more-than-one-address | Near-miss tried | Near-miss matched | Near-miss shown for confirmation | Draws failed | Median ms | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| detroit | 100 | 0 | 82 | 82 | 0 | 82 | 0 | 0 | 0 | 1 | 17 | 83 | 17 | 43 | 0 | 43 | 0 | 2880 | pass |
| denver | 100 | 0 | 97 | 97 | 0 | 97 | 0 | 0 | 0 | 3 | 0 | 98 | 0 | 50 | 0 | 49 | 0 | 2986 | pass |
| philadelphia | 100 | 0 | 92 | 92 | 0 | 92 | 0 | 0 | 0 | 2 | 6 | 98 | 1 | 49 | 0 | 49 | 0 | 2933 | pass |
| dallas | 100 | 0 | 92 | 92 | 0 | 91 | 1 | 1 | 0 | 8 | 0 | 99 | 0 | 50 | 0 | 50 | 0 | 2828 | pass |
| stlouis | 100 | 0 | 90 | 90 | 0 | 90 | 0 | 0 | 0 | 10 | 0 | 98 | 0 | 49 | 0 | 49 | 0 | 3236 | pass |
| dc | 100 | 0 | 97 | 97 | 0 | 97 | 0 | 0 | 0 | 3 | 0 | 98 | 0 | 40 | 0 | 40 | 0 | 2924 | pass |
| akron | 100 | 0 | 100 | 100 | 0 | 100 | 0 | 0 | 0 | 0 | 0 | 100 | 0 | 50 | 0 | 50 | 0 | 3081 | pass |
| nys | 94 | 0 | 57 | 57 | 0 | 50 | 7 | 7 | 0 | 17 | 20 | 84 | 3 | 47 | 0 | 47 | 6 | 2829 | pass |
| pittsburgh | 100 | 0 | 79 | 79 | 0 | 79 | 0 | 0 | 0 | 14 | 7 | 87 | 1 | 50 | 0 | 50 | 0 | 2678 | pass |
| norfolk | 100 | 0 | 92 | 92 | 0 | 91 | 1 | 1 | 0 | 6 | 2 | 97 | 2 | 49 | 0 | 49 | 0 | 2433 | pass |
| **Total** | 994 | 0 | 878 | 878 | 0 | 869 | 9 | 9 | 0 | 64 | 52 | 942 | 24 | 477 | 0 | 476 | 6 | 2902 | pass |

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
