<img src="apps/web/app/icon.svg" width="56" alt="Aavi icon">

# Aavi

Aavi reads your water utility's own public record of the pipe to your home and shows it in plain words, with the source and the date, including when the record says unknown.

Aavi (said AH-vee) is Tamil for "ghost" and also for "steam", water's breath: a ghost made of water.

[Live app](https://aavi.vercel.app) · [Docs](https://aavi.vercel.app/docs) · [Crew App](https://github.com/ramakrishnanhulk20/aavi-watch) · [Kiro power](packages/power)

## Live deployments

| Part | Where it runs | Open it |
| --- | --- | --- |
| The site: home, check your pipe, cities, accuracy, for utilities | Vercel, Next.js | https://aavi.vercel.app |
| Four API routes: lookup, check, count, cities | The same Vercel host, under `/api` | https://aavi.vercel.app/api/count |
| The docs, built into the same app | The same Vercel host, at `/docs` | https://aavi.vercel.app/docs |
| The daily census and the city onboarding agent | A Linux server running Kiro Crew, as the Crew App `aavi-watch` | https://github.com/ramakrishnanhulk20/aavi-watch |
| The Kiro power, with one MCP server and two tools | Installed by a Kiro user from this repo | [packages/power](packages/power) |

The daily history that the Cities page reads sits in a hosted Postgres store. The site reads it with a read-only login. Only the Crew App writes to it.

## Overview

A parent mixing formula with tap water gets a letter from the city that says the pipe's lead status is "unknown". Since October 2024 every US water utility has had to keep a public record of what each service line is made of (40 CFR 141.84). Millions of those lines say unknown. The records are public, but they sit in map apps and spreadsheets, one per utility, each with its own words for "lead". Most families never find them.

Aavi is for that parent, and for renters and home buyers with the same question. It is also for utilities, which must resolve every unknown line and otherwise have to dig to find out. A family types an address. Aavi asks the city's own server about that one address, at that moment, and shows what the record says.

| | What a family can do today | With Aavi |
| --- | --- | --- |
| Find the record | Search for the utility's map app or open-data table | One address box, ten utilities behind it |
| Read it | The raw value the utility's staff typed | Both sides of the line in EPA's four classes, next to the raw value, with the source link and the source's own date |
| Record says unknown | The letter stops there | A guided check at the water meter with a coin and a magnet, and a one-page report to send to the utility |
| Trust it | Take the city's word | A page that draws random records and shows the city's value beside Aavi's class, and a public accuracy run |

Aavi never says a pipe is fine. The strongest thing it says is that the utility's record says non-lead, as of a date. A record is not a water test. Aavi has no accounts and keeps no address.

## Features

Look up
- One address box for any US street address. Aavi names which of its sources covers it, and says "not covered" when none does, adding the water system's name when EPA's boundary layer has one.
- The Census geocoder finds the address. When it could be two places, you pick one of its own lines. When it corrects an address to a nearby real one, you confirm that line first.

Understand the record
- The answer shows the whole line, the utility side and the home side in EPA's four classes: lead, galvanized requiring replacement, unknown, non-lead.
- Each part shows the raw value the city published, the source's name and link, and the source's own date, or "date not published".
- Every failure is a named state with no class in it.

Check your own pipe
- A guided check at the meter, one question at a time: find the meter, find the pipe, look at it, scratch it, hold a magnet to it, add photos.
- A one-page PDF report made in your browser. Your answers and photos stay in the tab.

See the cities
- A Cities page with the daily count by class for each utility, the trend, and a mark on any feed that went stale or changed its fields.

Check our work
- A page that draws five random records from a utility and prints the city's raw value beside Aavi's class, with no house number.
- The last full accuracy run, and two attacks to run from the page: the classifier's rules on thousands of random cases, and six hostile addresses sent to the live lookup.

For utilities
- A page that explains what a utility gets: its record in plain words for each customer, the customer's meter check in one format, and a daily watch on its feed.

For builders
- A city is one data file. A Kiro hook gates it on save, and the Crew App's agent can add one through a pull request. See [Add your city with Kiro](#add-your-city-with-kiro).
- A Kiro power that lets any Kiro agent look up an address or read a city's published counts.

## Data sources

Aavi reads these records live from each publisher's own server. For the daily counts, see https://aavi.vercel.app/cities.

| Area covered | Utility or publisher | Feed type |
| --- | --- | --- |
| Akron, OH | City of Akron | ArcGIS |
| Dallas, TX | Dallas Water Utilities | ArcGIS |
| Washington, DC | DC Water | ArcGIS |
| Denver, CO | Denver Water | ArcGIS |
| Detroit, MI | Detroit Water and Sewerage Department | ArcGIS |
| Norfolk, VA | City of Norfolk Department of Utilities | Socrata |
| New York State | New York State Department of Health | Socrata |
| Philadelphia, PA | Philadelphia Water Department | ArcGIS |
| Allegheny County, PA (Pittsburgh) | Western Pennsylvania Regional Data Center, Parcel-level Lead Hazard Data | CKAN |
| St. Louis, MO | St. Louis Water Division | ArcGIS |

Two more services help but never decide a class. The US Census Bureau geocoder matches the address and gives the Census codes that pick the source. EPA's water system boundary layer adds a water system's name when no source covers the point.

Each utility's settings live in one file in [packages/sources/sources](packages/sources/sources), for example [detroit.json](packages/sources/sources/detroit.json).

## Architecture

### 1. System architecture

The site answers from the engine and the city servers directly, while the Crew App counts the same sources every day, stores the counts, and sends an agent to open a pull request when a city changes its fields.

```mermaid
flowchart LR
    browser["Visitor's browser"]

    subgraph vercel["Vercel: Next.js routes in apps/web"]
        lookup["POST /api/lookup"]
        check["GET /api/check"]
        count["GET /api/count"]
        cities["GET /api/cities"]
        pipeline["runPipeline: guard, client key, rate limits, log"]
        engine["@aavi/sources engine, version 0.12.0"]
    end

    subgraph pubdata["Public data"]
        census["Census geocoder"]
        epa["EPA water system boundaries"]
        citysrv["Ten city and state data servers: ArcGIS, Socrata, CKAN"]
    end

    upstash["Upstash Redis: rate limits"]
    store["Hosted Postgres store: sources, census_days, field_days"]

    subgraph crew["Crew server, Linux: the aavi-watch Crew App"]
        censusjob["daily-census job, set for 06:00 UTC, no model credits"]
        data["data files: census.jsonl, fields.jsonl, flags.json"]
        push["census push, systemd timer, 07:30 and 12:30 UTC"]
        fixloop["fix loop, every 10 minutes, backend/autofix.py"]
        agent["aavi-onboarder agent with the onboard-city skill"]
    end

    subgraph github["GitHub"]
        pr["pull request from the aavi-city-agent GitHub App"]
        checks["checks agent-scope and tests, then owner review"]
        repo["aavi repo, main branch"]
    end

    browser -->|"HTTPS"| lookup
    browser -->|"HTTPS"| check
    browser -->|"HTTPS"| count
    browser -->|"HTTPS"| cities
    lookup --> pipeline
    check --> pipeline
    count --> pipeline
    cities --> pipeline
    pipeline -->|"lookup, check, count"| engine
    pipeline -->|"cities, read-only login"| store
    pipeline -->|"limits"| upstash
    engine --> census
    engine --> epa
    engine --> citysrv

    censusjob -->|"counts and field lists, same engine, vendored copy"| citysrv
    censusjob --> data
    push -->|"reads"| data
    push -->|"writer login"| store
    data -->|"flags.json"| fixloop
    fixloop -->|"starts, at most 3 a day"| agent
    agent -->|"read-only requests"| citysrv
    agent -->|"opens one pull request"| pr
    pr --> checks
    checks -->|"owner merges"| repo
```

### 2. One lookup, step by step

A lookup ends in one of ten states, and every state except `answer` is a non-answer with no class in it.

```mermaid
flowchart TD
    typed["Visitor sends a typed address, plus a confirm text when asked"] --> usable{"Text usable, 1 to 100 characters?"}
    usable -->|"no"| notfound["address-not-found"]
    usable -->|"yes"| geocode["Census geocoder, one call"]
    geocode -->|"call failed or over the limit"| unavailable["source-unavailable"]
    geocode --> matches{"Census matches"}
    matches -->|"none"| notfound
    matches -->|"several"| many["more-than-one-address, up to 10 choices"]
    matches -->|"one, but not the line typed"| confirm["confirm-address, one choice"]
    matches -->|"one, same address"| codes{"State, county and place codes found?"}
    codes -->|"no"| noutility["could-not-confirm-utility"]
    codes -->|"yes"| route["Pick cities by Census codes, never by names"]
    route -->|"no city covers it"| epa["EPA water boundary lookup at the point"]
    epa --> notcovered["not-covered"]

    combine{"Combine the city results"}

    subgraph percity["Each chosen city, in parallel, 25 second budget"]
        fields{"Live field list matches the stored fingerprint?"}
        rows["Ask the city server for rows at the matched address"]
        confirmrows["Confirm each row against the Census address line"]
        classify["Classifier reads each kept row: lead, galvanized-requiring-replacement, unknown or non-lead. The overall class is the most severe"]
        fields -->|"yes"| rows
        rows --> confirmrows
        confirmrows -->|"one or more rows confirmed"| classify
    end

    route -->|"one or more cities"| fields
    fields -->|"changed or unreadable"| combine
    rows -->|"server failed, list cut short, or no rows"| combine
    confirmrows -->|"no row confirmed"| combine
    classify -->|"answer built"| combine

    combine -->|"any city unavailable"| unavailable
    combine -->|"only a changed field list"| changed["source-changed"]
    combine -->|"a row could not be confirmed"| unconfirmed["could-not-confirm-unique-match"]
    combine -->|"two cities answer"| noutility
    combine -->|"one city answers"| answer["answer: matched address, class, utility side, home side, source, source date"]
    combine -->|"nothing matched"| noexact["no-exact-match"]
```

### 3. The Crew loop

A changed field list starts the agent, a falling count only raises a flag, and only the owner can merge what the agent opens.

```mermaid
flowchart TD
    daily["daily-census job, set for 06:00 UTC, a command job with no model credits"] --> percity["For each of the ten cities: count the records and read the live field list"]
    percity --> lines["Census and field lines are written to the data files on every run"]
    percity --> fp{"Field fingerprint equals the last good baseline?"}
    percity --> drop{"Lead or unknown count fell by more than 10 percent?"}
    fp -->|"changed"| flagfield["Write a flag in flags.json with the new hash"]
    drop -->|"yes"| flagdrop["Write a count-drop flag: kept for the owner, never replaces a field flag, never starts the agent"]

    flagfield --> round["Fix loop round, every 10 minutes"]
    round --> gates{"All gates pass? Fewer than 3 runs today, no agent job or fix lock, a new flag for a known city, no open pull request for the city, the job is exactly ours"}
    gates -->|"no"| idle["Stay idle until the next round"]
    idle --> round
    gates -->|"yes"| start["Set the job message to FIX plus the city key and run it"]
    start --> agentwork["aavi-onboarder, auto approval, 1 hour limit: read the live fields, edit only that city's spec and fixtures, run the gate and the tests, at most 3 fix rounds"]
    agentwork -->|"nothing needs to change"| nochange["Run record: no-change, no pull request"]
    agentwork -->|"still failing after 3 rounds"| failed["Run record: failed, no pull request"]
    agentwork -->|"gate and tests pass"| branch["Push its own branch crew/fix-KEY, then open-pr.mjs opens one pull request"]
    branch -->|"changes outside the spec and its fixtures, or no spec change"| refused["Pull request refused"]
    branch -->|"spec and fixtures only"| prchecks["GitHub checks agent-scope and tests"]
    prchecks --> review["Owner review, code owner"]
    review -->|"approve"| merge["Owner merges into main"]
    review -->|"reject"| closed["Pull request closed, no change"]
```

## The two-minute judge path

Everything below runs on the live site. You never need to type an address.

1. Open https://aavi.vercel.app. The badge at the top says how many utilities' records Aavi reads, loaded live.
2. Press the first demo button under the address box, in the line "Or try a public building". It is a city-owned building, not a home.
3. If Aavi shows the address line the Census geocoder found and asks you to confirm it, press that line. This is the step that stops Aavi answering for a home you never typed.
4. Read the answer card: the matched address, the class in EPA's words, both sides of the line with the raw value the city published, the source link, and the record's own date or "date not published".
5. Press "Check your pipe" in the panel below the answer, or in the header. The meter page opens with your answer carried over. Walk the eight steps, then press "Download your report (PDF)". The report is made in your browser.
6. Open Cities from the top bar. Each utility has its daily count and its status.
7. Open Accuracy. Pick a utility and draw five records live, then read the last full run. Under "Try to break it", press "Run 3,000 random cases" and then any "Send it" button. The lookup should refuse or find nothing, and never answer with a record.
8. Open Docs from the top bar, then "Crew App on GitHub" in the footer.

To check the live site from your own terminal, run the proof command from a clone of this repo (see [Quick start](#quick-start)):

```text
npm run prove:live -- --base https://aavi.vercel.app
```

It makes real requests to the live site and passes a step only on the exact response shape and content. It counts its own calls to stay under one client's per-minute limits, so wait a minute before running it again. The output has this shape, and the exit code is 0 on a pass:

```text
step 1 count: pass (total <number>)
step 2 lookup: pass (5 lookups)
step 3 cities: pass (10 cities)
step 4 check: pass (5 rows)
step 5 classifier: pass (1000 cases)
m7: pass
```

The five lookups are public buildings: one in Detroit, the city halls of St. Louis, Buffalo and Norfolk, and San Francisco City Hall, which must come back as "not covered". Step 5 runs the classifier on 1,000 generated values, including malformed ones, and fails if any unknown or mixed value ever reads as non-lead.

## Quick start

You need Node 24 and npm. Vercel runs the site on Node 24.x. The test output below was taken on Node 26.7.0, which also works; npm warns that the site asks for 24.x and carries on.

```text
git clone https://github.com/ramakrishnanhulk20/aavi.git
cd aavi
npm install
npm run build
npm test
```

`npm run build` builds the engine first and the site second, so the site never builds against a stale classifier.

To run the site on your machine, copy `.env.example` to `apps/web/.env.local` (Next.js reads env files only from `apps/web`) and fill in the names the site reads, then start the dev server:

```text
npm run dev -w @aavi/web
```

| Variable | What it is | Where to get it |
| --- | --- | --- |
| `SOCRATA_APP_TOKEN` | A free app token sent to Socrata servers (New York State and Norfolk). Optional for the command-line tools. | Sign up on a Socrata data portal such as health.data.ny.gov, open Developer Settings in your profile and create an app token. |
| `DATABASE_URL` | The connection string of the read-only database role `aavi_reader` | Create a Postgres database on a host such as Neon, then run the setup script in [docs/deploy.md](docs/deploy.md) to make the role. |
| `KV_REST_API_URL` | The REST address of an Upstash Redis database | In Upstash, create a Redis database and copy the https address from the REST tab. |
| `KV_REST_API_TOKEN` | The REST token of the same database | Copy it from the same REST tab. |
| `DATABASE_OWNER_URL`, `WRITER_URL`, `READER_URL` | Used only from your own terminal by the database scripts | Never put these in the Vercel project. [docs/deploy.md](docs/deploy.md) says where each comes from. |

With `DATABASE_URL` blank, the pages load and `/api/count` answers, but `/api/cities` answers 503 `store-unavailable` and the Cities page shows that the history is unavailable. If Redis is unreachable, each server instance counts requests itself and keeps a limit. The command-line tools and the tests need no account and no key.

To deploy your own copy to Vercel, follow [docs/deploy.md](docs/deploy.md): Root Directory `apps/web`, Node 24.x, and the four site variables set for Production only. After the first deploy, run the proof command against your domain.

## API

The four routes live under `apps/web/app/api`. Any other key, content type or query parameter is refused, and no response allows another site to read it. A request past the limit gets status 429 with a `Retry-After` header.

| Route | Input | Returns | Limit per client per minute |
| --- | --- | --- | --- |
| `POST /api/lookup` | JSON body with `address`, and `confirm` when confirming. Both strings, body at most 2,048 bytes. | One answer (matched address, class, whole line, utility side, home side, record count, source name and link, source key, source date) or one named non-answer with no class | 10 |
| `GET /api/check` | `?source=<key>` | Five random records from that source, each with the city's raw value beside Aavi's class, and the source date | 5 |
| `GET /api/count` | none | Detroit's live count by class, with `askedAt`, `asOf` and `total`. Cached about ten minutes. | 60 |
| `GET /api/cities` | optional `?source=<key>` | Daily history for each source: status, counts, field-change and count-drop flags. Cached about five minutes. | 60 |

The non-answers are `more-than-one-address`, `confirm-address`, `not-covered`, `could-not-confirm-utility`, `address-not-found`, `no-exact-match`, `could-not-confirm-unique-match`, `source-unavailable` and `source-changed`.

## Tests

```text
npm test
npm run power:test
```

`npm test` runs the engine suite in `packages/sources` and the site suite in `apps/web`. The engine tests refuse any real network call, so a test cannot quietly depend on a live city server. Many tests are property tests written with fast-check: they feed generated values to the classifier and the matcher, for example random strings and malformed city values, and check that nothing malformed ever reads as non-lead. The site suite covers the four routes, the request guard, the limits and the page models. `npm run power:test` type-checks and tests the Kiro power.

Output from 2026-12-04, Windows 11, Node 26.7.0:

```text
npm test, packages/sources
 Test Files  264 passed (264)
      Tests  2741 passed | 1 skipped (2742)

npm test, apps/web
 Test Files  110 passed (110)
      Tests  1543 passed | 5 skipped (1548)

npm run power:test
 Test Files  19 passed (19)
      Tests  303 passed (303)
```

Most skipped site tests check the page copy against the team's private research notes. They run only when `AAVI_RESEARCH_DIR` points at those notes; with them, the site suite reads 1557 passed and 1 skipped.

## What it costs to run

Families pay nothing. The site is free to use, and everything on it is free during the Kiroween 2026 judging. The plan is for utilities, and owners under disclosure rules, to pay for the reports and the daily watch.

Running a copy uses four hosted services: Vercel for the site and routes, a hosted Postgres database for the daily history, an Upstash Redis database for per-minute request counters, and a small Linux server for the Crew App. The daily census is a plain command job, so it spends no model credits. Each lookup is a few calls to public servers.

## Project structure

```text
apps/web              the site, the four API routes, the store scripts in db/, the live proof
packages/sources      the engine: city specs, address matching, the classifier, command-line tools, tests
  sources/<key>.json  one data file per utility, no code
packages/power        the Kiro power: one MCP server, two tools, one skill
docs                  accuracy, deploy guide, power proof, security/threat-model.md
.kiro                 specs, steering and hooks
.github               the agent-scope check and the code owners
```

## Tech stack

| Part | Choice |
| --- | --- |
| Language | TypeScript 7.0.2, ES modules, Node 24.x for the site and Node 22 or newer for the packages |
| Site | Next.js 16.4.6, React 19.3.1, Tailwind CSS 4.3.5 |
| Motion and scroll | motion 14.14.0, lenis 1.3.30 |
| Report | pdf-lib 1.17.1, built in the browser |
| Engine | `@aavi/sources` 0.12.0, no runtime dependencies, built-in `fetch` |
| Store | Postgres through pg 8.23.1, daily counts only. The answer path never reads it. |
| Rate limits | @upstash/ratelimit 2.2.4 and @upstash/redis 1.41.1, with an in-memory fallback |
| Tests | Vitest 5.1.2 in the site, Vitest 5.1.0 in the packages, fast-check 4.10.2 |
| Kiro power | @modelcontextprotocol/sdk 1.32.2, zod 4.6.7, esbuild 0.28.2 |
| Built with | Kiro (specs, steering, hooks, a power) and Kiro Crew, and Claude Code for the parts listed under [What was built outside Kiro](#what-was-built-outside-kiro) |

## How Kiro was used

The full write-up is at https://aavi.vercel.app/docs/kiro. Kiro wrote the engine, the four API routes, the Kiro power and the first build of the Crew App from the specs below. The founder set the direction and checked every result. What was built outside Kiro is listed after the table. This is what Kiro's features did in the repo, with the file that shows each one.

| Kiro feature | What it did in Aavi | Where to look |
| --- | --- | --- |
| Specs, requirements first | Fourteen spec folders, each with requirements, a design and a task list. Each built a slice: the Detroit core, the classifier, source shapes, six ArcGIS cities, the Socrata and CKAN dialects, the city gate, the address matcher, city-as-data, the public routes, two rounds of fixes, and the Kiro power. | [.kiro/specs](.kiro/specs), for example [address-match](.kiro/specs/address-match) |
| Design with correctness properties | The design files hold numbered properties, each a plain statement that a test must keep true. | `design.md` in each spec folder, for example [classifier](.kiro/specs/classifier/design.md) |
| Property-based tests | The classifier and the matcher are tested against generated input with fast-check. Kiro stores each property's last result beside the task list. | `tasks.meta.json` in the spec folders, `packages/sources/test` |
| Steering | Six files: product, safety, structure, tech, writing, and a threat-model file a spec pulls in by reference when it touches lookups. The safety file lists the numbered rules every change must uphold. | [.kiro/steering](.kiro/steering) |
| Hook: the city gate | On every save of a city's settings file, a hook runs the gate against the live city server, then the build and the tests, and writes a report. | [.kiro/hooks/city-gate.json](.kiro/hooks/city-gate.json) |
| Hook: the gate report | A second, agent-kind hook makes Kiro show that report in the chat and stop to ask the owner before it changes the file again after a failure. | [.kiro/hooks/city-gate.json](.kiro/hooks/city-gate.json) |
| Hook: the em-dash guard | A before-write hook refuses any file write that contains an em-dash. | [.kiro/hooks/block-em-dash.json](.kiro/hooks/block-em-dash.json) |
| Custom agent and skill | `aavi-onboarder` follows the `onboard-city` skill to add a city or repair one whose fields changed, and opens one pull request. It may touch one settings file and its recordings, and it cannot merge. Norfolk came in this way. | [aavi-watch](https://github.com/ramakrishnanhulk20/aavi-watch), `agents/onboarder.json` and `skills/onboard-city/SKILL.md` |
| Kiro Crew App | `aavi-watch` counts every source daily as a command job with no model credits, flags field changes, and starts the agent from a fix loop under set limits. | [aavi-watch](https://github.com/ramakrishnanhulk20/aavi-watch) |
| Power with an MCP server | A power any Kiro user can install. One local MCP server gives an agent `lookup_address` and `city_stats`, and a skill says how to word the answer. | [packages/power](packages/power), [docs/power-proof.md](docs/power-proof.md) |
| Bugfix spec workflow | Two specs in the Crew App repo use it: a failing test first, then the fix. | [aavi-watch](https://github.com/ramakrishnanhulk20/aavi-watch), `.kiro/specs` |

One spec, [site-hero](.kiro/specs/site-hero), carries a note that it was superseded on 2026-12-04. Kiro wrote that spec. The logic built to it is still in use.

### What was built outside Kiro

Kiro wrote the engine, the four API routes and the server code behind them, the Kiro power, and the Crew App up to 3 December, from the specs in `.kiro/specs`, with every steering file and hook. From 3 December at about 19:00 UTC the founder moved the rest of the work to Claude Code, another AI coding tool: the website pages, the `/docs` pages, this README, the daily alarm, the Crew App's move to engine 0.12.0, and the fixes since. Claude Code also drafted the prompts the founder gave Kiro, the threat model document and a few one-line fixes before then.

## Add your city with Kiro

A city is one data file. No engine code changes. You need the layer URL of a utility's published inventory (an ArcGIS layer, a Socrata dataset or a CKAN table) and the utility's own page that points to it.

1. Copy the closest existing file in [packages/sources/sources](packages/sources/sources): `detroit.json` for ArcGIS, `norfolk.json` for Socrata, `pittsburgh.json` for CKAN. Name the new file `<key>.json`, with a key of lower case letters and digits that starts with a letter. The fields are defined by `SourceSpec` in `packages/sources/src/types.ts`.
2. Fill it in from the city's own published values. Build each class map only from values the city publishes, and leave an unclear value out so it reads unknown. Set `publisherPage` to the utility's own page. Set `testBuilding` to a public or government building, never a home. Set `locality` from the Census codes of that building.
3. Run `npm run build`. It builds the registry from the folder, so there is no import line to add.
4. Run `npm run fingerprint -- <key>` and paste the hash it prints into `fieldsHash`.
5. In `packages/sources`, run `npm run record-fixtures -- <key>` to record the city's responses for the tests.
6. Run `npm run gate -- <key>`. It lists every raw value the city holds today and the class each one maps to. Read that list: it is the check that no value reads milder than the city meant.
7. Run `npm test`.

With Kiro open on the repo root, the [city gate hook](.kiro/hooks/city-gate.json) runs the build, the gate and the tests each time the agent saves a file in `packages/sources/sources/`, and writes `.city-gate/report.txt`. A second hook has the agent show the report in the chat. If the gate fails, the agent stops and asks you before it changes the spec again. Every raw value in the report reaches the agent as quoted data, cut at 200 characters a line.

Without opening Kiro, the Crew App's onboarding agent does the same work. Its request is `ONBOARD <key> <layer URL>`. It reads the layer's field list and class values, writes the one spec file, records the fixtures, runs the gate and the tests, and opens one pull request. The GitHub check `agent-scope` fails any agent pull request that touches anything but that spec and its fixtures ([workflow](.github/workflows/agent-scope.yml)), and a person reviews and merges.

## Security and privacy

The full model is in [docs/security/threat-model.md](docs/security/threat-model.md). It sets out fifty-two numbered rules, each with the test or attack that proves it. In short:

- No accounts. The address travels in a request body, never a URL, and is never written to a log, the store or the counter. The store holds daily counts and field fingerprints only.
- Non-lead is read only from a positive record. Blanks, typos and spreadsheet error values like "Err:508" read as unknown, and a field that names lead makes the answer lead. The answer is never milder than the city's own class.
- Every failure is a named state with no class. Aavi answers only for an address you typed or confirmed, and only for one exact home.
- Text from cities and from EPA is shown as plain text, with limits on length, and never as markup.
- The site reads the store through a read-only role. The write login lives only on the Crew server. An agent's pull request can change one city's spec and its fixtures, and a person merges it.
- The Kiro power sits at a trust boundary of its own in the threat model: Aavi's API output becomes input for someone else's agent, so the power's wording rules follow the same rule against ever saying a pipe is fine.

## License

MIT. See [LICENSE](LICENSE).

## Acknowledgments

Built for Kiroween 2026, with Kiro and Kiro Crew, and with Claude Code for the parts listed under [What was built outside Kiro](#what-was-built-outside-kiro). The records are public data from the ten utilities and agencies listed under Data sources, which publish them under federal rules. Addresses are matched with the US Census Bureau geocoder, and water system names come from the EPA's water system boundary layer. The guided check follows the EPA's own steps. Next.js, React, Tailwind CSS, Vitest, fast-check, pdf-lib, Upstash and the Model Context Protocol SDK carry the most weight in the code.
