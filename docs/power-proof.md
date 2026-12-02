# Aavi power proof

This file records two uses of the aavi power: an address lookup and a city stats call. The tool results are copied word for word. The address is a city-owned store (Detroit parcel class 201, commercial), the project's chosen demo building.

## 1. Address lookup

### Question

Look up 10062 Yosemite St, Detroit, MI with the aavi power.

### Tool result, first call

The tool asked for confirmation of the address.

```
Ask the person whether this is their home, then call lookup_address again with confirm set to this exact text.
Choice: [quoted public-record text: "10062 YOSEMITE ST, DETROIT, MI, 48204"]
This is the water utility's own record, not a water test.
```

### Answer

The lookup returned one candidate match, quoted from the public record: "10062 YOSEMITE ST, DETROIT, MI, 48204".

Is that the address you mean? If so, I'll run the lookup again with that exact text to get the utility's record for the line.

### Question

Yes, that is the address I mean.

### Tool result, second call

```
The utility's record says lead.
Class: lead
Matched address: [quoted public-record text: "10062 YOSEMITE ST, DETROIT, MI, 48204"]
Source: [quoted public-record text: "Detroit Water and Sewerage Department"]
Source key: [quoted public-record text: "detroit"]
Source link: https://detroitmi.gov/LSLR
Records: 1
Record date: date not published
Whole line Field: [quoted public-record text: "FEDERALCLASSIFICATION"]
Whole line Role: official
Whole line Raw value: [quoted public-record text: "Lead"]
Whole line Part class: lead
Utility side: the city does not classify this side
  Utility side Field: [quoted public-record text: "PUBLICMATERIAL"]
  Utility side Role: raise-only
  Utility side Raw value: [quoted public-record text: "PB"]
  Utility side Part class: lead
Home side: the city does not classify this side
  Home side Field: [quoted public-record text: "PRIVATEMATERIAL"]
  Home side Role: raise-only
  Home side Raw value: [quoted public-record text: "PB"]
  Home side Part class: lead
This is the water utility's own record, not a water test.
```

### Answer

The utility's record says lead for 10062 Yosemite St.

- **Matched address:** "10062 YOSEMITE ST, DETROIT, MI, 48204"
- **Source:** "Detroit Water and Sewerage Department" (https://detroitmi.gov/LSLR)
- **Record date:** not published. The source doesn't give one.
- **Whole line:** "Lead", from the field FEDERALCLASSIFICATION.
- **Utility side:** "PB", which classes as lead. The city does not classify this side separately.
- **Home side:** "PB", which classes as lead. The city does not classify this side separately.
- **Records found:** 1

This is the utility's record, not a water test. It covers the service line only. It doesn't show what is in the water from a tap. Paint dust is often the bigger lead route for children.

Next steps:
1. Read the utility's own lookup page for this address.
2. Run EPA's coin and magnet check at the water meter.
3. Ask the utility directly.

## 2. City stats

### Question

Now show city stats for Detroit with the aavi power.

### Tool result

```
state: stats
These are the counts the city published for its service line inventory. They are published counts, not water tests.

city: [quoted public-record text: "Detroit Water and Sewerage Department"]
key: detroit
link: https://detroitmi.gov/LSLR
latest status: ok
latest status at: 2026-12-02T06:01:52.458Z
counts as of: 2026-12-02
lead: 17093
galvanized-requiring-replacement: 1773
unknown: 203323
non-lead: 31768
unknown share percent: 80.1
stale: false
days of history: 16
days the counts fell: none
```

### Answer

These are the counts Detroit Water and Sewerage Department published for its service line inventory (https://detroitmi.gov/LSLR). They are published counts, not water tests.

| Class | Lines |
|---|---|
| Lead | 17,093 |
| Galvanized requiring replacement | 1,773 |
| Unknown | 203,323 |
| Non-lead | 31,768 |

- **Unknown share:** 80.1%
- **Counts as of:** 2026-12-02
- **Latest status:** ok, checked 2026-12-02 06:01 UTC. The counts are not stale.
- **History:** 16 days. The counts fell on none of them.

Most Detroit lines are still unknown in the city's record. For any one home, read the utility's lookup page, run EPA's coin and magnet check at the water meter, or ask the utility directly.
