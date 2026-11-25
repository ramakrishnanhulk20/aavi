# Safety rules

A wrong answer about a family's pipe is the worst bug this product can have. These rules come from `docs/security/threat-model.md`, whose numbers they keep. Every change must uphold them.

- C1. A side reads non-lead only when its whole normalized value is on that city's non-lead list. Blanks, typos, "Err:508", "#REF!", and anything unseen are unknown. Never match on a substring.
- C2. The overall class is the most severe side. Unknown always ranks above non-lead.
- C3. Every failure is a named non-answer with no class in it. No code path supplies a default class.
- C4. The product never says "safe". The strongest thing it says is that the utility's record says non-lead, as of a date, and that a record is not a water test.
- C5. Every answer shows the matched address, the source and the source's own date. Our fetch time is never shown as the record's date.
- C7. One home, or no answer. Two records for one home give the most severe class. A list that may be cut short gives no answer.
- C8. One normalizer and one classifier, everywhere.
- C9. A city's filter only narrows. We decide the match ourselves.
- C20. Visitor text reaches a query only as a quoted value, never by joining strings.
- C21. Every query and response is bounded. Hitting a limit gives a non-answer, never a partial class.
- C25. Text from outside is shown as text, never as HTML.
- C27. A response carries the one matched record and nothing about neighbours.
- C40. Addresses and photos are never logged, stored or sent in a URL.
- C41. The city gate report reaches the agent as quoted data, cut at 200 characters a line. The agent asks the owner before changing a spec after a failure.

No fake data, ever. Every number, list and status a person sees comes from a live source. No mocked responses in the product. Test fixtures stay in test folders.

Demos and test lookups use public or commercial buildings, never a family home.
