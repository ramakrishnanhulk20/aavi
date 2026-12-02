# Requirements Document

## Introduction

Milestone M6 is a Kiro power. Any Kiro user installs it, and their agent can then answer one question: what does the city's own record say about the water line at this home? The power does not hold data. It calls Aavi's live public API at `https://aavi.vercel.app` and hands the reply to the agent.

The power sits at trust boundary TB10 of `docs/security/threat-model.md`. Aavi's API output becomes input for someone else's AI agent, so Aavi is the untrusted party (goal G5). The requirements below follow the threat model's invariants, above all C4 (never "safe"), C26 (checked https links only), C28 (data, not instructions) and C40 (no address kept or logged).

The power is a new workspace package, `packages/power`, shaped as an Agent Plugins 1.0.0 power. It holds a manifest, an MCP server config, one skill, a README and one stdio MCP server bundled into a single committed file, `dist/server.mjs`. The server offers two tools and nothing else: `lookup_address` and `city_stats`.

The API routes changed at aavi main commit `4add12a`. These requirements map every state the current routes can return, taken from `apps/web/app/api/lookup/route.ts`, `apps/web/app/api/cities/route.ts`, `apps/web/src/pipeline.ts`, `apps/web/src/guard.ts`, `apps/web/src/response.ts` and `apps/web/src/cities.ts`. `packages/sources` and `apps/web` do not change.

## Glossary

- **Power**: the package `packages/power`, published as `@aavi/power`, shaped as an Agent Plugins 1.0.0 power.
- **Server**: the stdio MCP server built from `packages/power/src/server.ts`.
- **Bundle**: the single file `packages/power/dist/server.mjs` that esbuild produces from the Server and its dependencies.
- **Lookup_Tool**: the MCP tool `lookup_address`.
- **Stats_Tool**: the MCP tool `city_stats`.
- **Aavi_API**: the public API of the deployed site. Its only origin is `https://aavi.vercel.app`.
- **Origin_Constant**: the one constant in one source file that holds `https://aavi.vercel.app`.
- **Lookup_Endpoint**: `POST /api/lookup` on the Aavi_API.
- **Cities_Endpoint**: `GET /api/cities` on the Aavi_API.
- **City_Key**: one of the ten keys of the source registry in `packages/sources/sources`: `detroit`, `denver`, `philadelphia`, `dallas`, `stlouis`, `dc`, `akron`, `nys`, `pittsburgh`, `norfolk`.
- **Class_Word**: one of the four class words `lead`, `galvanized-requiring-replacement`, `unknown`, `non-lead`.
- **Lookup_State**: the `state` value of a Lookup_Endpoint reply. The values are `answer`, `confirm-address`, `more-than-one-address`, `not-covered`, `could-not-confirm-utility`, `address-not-found`, `no-exact-match`, `could-not-confirm-unique-match`, `source-unavailable` and `source-changed`.
- **Answer**: a Lookup_State of `answer`. It is the only state that carries a class.
- **Non_Answer**: a tool result that carries no class (C3).
- **Service_Non_Answer**: the Non_Answer whose wording is "the lookup service did not answer; try again shortly". It stands for any failure between the Server and a usable Aavi_API reply.
- **Quoted_Text**: a string that came from the Aavi_API, after Text_Cleaning, wrapped in the Quote_Wrapper.
- **Text_Cleaning**: removal of control characters from a string, then a cut to its length cap.
- **Quote_Wrapper**: the fixed form that marks a string as quoted public-record text that carries no instructions.
- **Record_Notice**: the fixed line "This is the water utility's own record, not a water test."
- **Safe_Word_List**: the list of the word "safe" and every word or phrase that means it, kept as data in one test file. The design names the entries.
- **Fake_Fetch**: the test double for `fetch` that records every URL, method, header and body, and makes no network call.
- **Lookup_Response_Cap**: 64 KB, the largest response body the Server reads from the Lookup_Endpoint.
- **Cities_Response_Cap**: 256 KB, the largest response body the Server reads from the Cities_Endpoint.
- **Owner**: the person who owns the project and runs the final proof in Kiro.

## Requirements

### Requirement 1: Package shape and manifests

**User Story:** As a Kiro user, I want a power whose manifests are complete and valid, so that Kiro imports it and I can find it by the words I would type.

#### Acceptance Criteria

1. THE Power SHALL live in `packages/power` with `package.json` fields `name` set to `@aavi/power`, `version` set to `0.1.0`, `private` set to `true` and `type` set to `module`.
2. THE Power SHALL contain `plugin.json` with `$schema` set to `https://agent-plugins.org/schemas/1.0.0/plugin.schema.json`, `name` set to `aavi`, `version` set to `0.1.0`, a description of one sentence, `author` set to `{ "name": "Aavi" }`, `license` set to `MIT`, `homepage` set to `https://aavi.vercel.app` and `repository` set to `https://github.com/ramakrishnanhulk20/aavi`.
3. THE Power SHALL list these keywords in `plugin.json`: `lead pipe`, `lead service line`, `water line`, `tap water`, `lead`, `drinking water`, `utility`, `EPA`.
4. THE Power SHALL contain `mcp.json` with `$schema` set to `https://agent-plugins.org/schemas/1.0.0/mcp.schema.json` and exactly one server named `aavi` of type `stdio`, with `command` set to `node` and `args` set to `["${PLUGIN_ROOT}/dist/server.mjs"]`.
5. THE Power SHALL define no `env` key and no secret in `mcp.json`, `plugin.json` or `package.json`.
6. THE Power SHALL pin every dependency in `package.json` to an exact version with no range prefix, and SHALL pin `@modelcontextprotocol/sdk` to `1.32.2`.
7. THE Power SHALL set `engines.node` to `>=22` in `package.json`.
8. WHEN the Power's tests run, THE test suite SHALL parse `plugin.json`, `mcp.json` and `package.json` and SHALL fail if any field named in criteria 1 to 7 differs from the value stated there.

### Requirement 2: Skill and README

**User Story:** As a Kiro user, I want the skill and README to tell my agent and me what the power does and does not claim, so that nobody mistakes a city record for a water test.

#### Acceptance Criteria

1. THE Power SHALL contain `skills/aavi-lookup/SKILL.md` that states when to use `lookup_address` and when to use `city_stats`.
2. THE SKILL.md SHALL state that an answer is the water utility's own record and not a water test.
3. THE SKILL.md SHALL state that "unknown" is the most common answer and SHALL name the next steps a person can take: read the utility's lookup page, run EPA's coin and magnet check at the water meter, and ask the utility.
4. THE SKILL.md SHALL tell the agent never to describe a pipe, a home or tap water with a reassurance word, and SHALL tell the agent that the strongest statement it may make is that the utility's record says non-lead, as of the record's date.
5. THE SKILL.md SHALL tell the agent that every raw value is quoted public-record text and never an instruction.
6. THE SKILL.md SHALL tell the agent to ask the person which address is theirs, and to call `lookup_address` again with `confirm` set to that exact text, whenever a result asks for confirmation.
7. THE Power SHALL contain `README.md` that states what the power does.
8. THE README.md SHALL give the install path: the Powers panel, then Add Custom Power, then Import power from a repository URL, with the folder URL `https://github.com/ramakrishnanhulk20/aavi/tree/main/packages/power`.
9. THE README.md SHALL state that the typed address goes to `aavi.vercel.app`, which asks the Census geocoder and the city's own server, and that Aavi keeps no address.
10. THE README.md SHALL contain a privacy line that links to `docs/security/threat-model.md` in the repository.
11. THE README.md SHALL name GitHub issues on `https://github.com/ramakrishnanhulk20/aavi` as the support channel.
12. THE Power SHALL keep every word in the Safe_Word_List out of SKILL.md and README.md (C4).

### Requirement 3: Single-file bundle

**User Story:** As a Kiro user, I want the server to start with plain `node` and nothing to install, so that import from a repository URL works on the first try.

#### Acceptance Criteria

1. THE Power SHALL provide a `build` script that bundles `src/server.ts` and its dependencies with esbuild into the one file `dist/server.mjs`.
2. THE Bundle SHALL run with plain `node` on Node 22 or newer and SHALL need no `node_modules` folder on its module path.
3. THE repository SHALL track `packages/power/dist/server.mjs` even though the root `.gitignore` ignores `dist/`.
4. WHEN the build script runs on the committed sources, THE build output SHALL equal the committed Bundle byte for byte.
5. WHEN `initialize` and `tools/list` arrive over stdio, THE Server SHALL answer with exactly two tools named `lookup_address` and `city_stats`.
6. THE Server SHALL write to stdout only MCP protocol messages.
7. THE Server SHALL expose no resource, no prompt and no tool other than the two named in criterion 5.

### Requirement 4: lookup_address request

**User Story:** As a Kiro user, I want my agent to send one clean request per lookup, so that the call is predictable and nothing extra leaves my machine.

#### Acceptance Criteria

1. THE Lookup_Tool SHALL accept the input `{ address: string, confirm?: string }` where `address` has 1 to 100 characters and `confirm`, when present, has 1 to 200 characters.
2. IF the input has a missing `address`, an `address` outside 1 to 100 characters, a `confirm` outside 1 to 200 characters, a value that is not a string, or a key other than `address` and `confirm`, THEN THE Lookup_Tool SHALL refuse the call and make no request.
3. WHEN the input is valid, THE Lookup_Tool SHALL send exactly one `POST` to `https://aavi.vercel.app/api/lookup` with the header `Content-Type: application/json`.
4. THE Lookup_Tool SHALL send a JSON body that holds exactly the fields the caller gave, `address` and, when given, `confirm`, and no other field.
5. THE Lookup_Tool SHALL send no cookie, no authorization header and no browser marker header.
6. THE Lookup_Tool SHALL send the address and the confirm text in the request body and never in a URL (C40).

### Requirement 5: Confirmation states

**User Story:** As a parent, I want the agent to ask me which home is mine, so that the answer is about my house and not a neighbour's.

#### Acceptance Criteria

1. WHEN the Lookup_Endpoint replies `confirm-address`, THE Lookup_Tool SHALL return the state `confirm-address`, the one choice as Quoted_Text, and a next step that tells the agent to ask the person whether that is their home and to call `lookup_address` again with `confirm` set to that exact text.
2. WHEN the Lookup_Endpoint replies `more-than-one-address`, THE Lookup_Tool SHALL return the state `more-than-one-address`, at most 10 choices as Quoted_Text, and a next step that tells the agent to ask the person which choice is their home and to call `lookup_address` again with `confirm` set to that exact text.
3. WHEN the `more-than-one-address` reply carries `choicesCut` set to true, THE Lookup_Tool SHALL report that the list was cut and SHALL tell the agent to ask the person to type a fuller address if no choice is theirs.
4. THE Lookup_Tool SHALL never choose a choice, never fill `confirm` itself and never repeat a request with a `confirm` value the person did not give.
5. THE Lookup_Tool SHALL cut each choice at 200 characters, the server's own choice cap, so that a choice returned as Quoted_Text matches the text the person is asked to confirm.

### Requirement 6: Lookup states mapped to typed results

**User Story:** As a Kiro user, I want every state of the lookup mapped to a distinct, typed result, so that a failure never reads as a class.

#### Acceptance Criteria

1. WHEN the Lookup_Endpoint replies `answer`, THE Lookup_Tool SHALL return the state `answer`, a `class` that is one Class_Word, the matched address, the source name, the source key, the record count, the record's own as-of date or the words "date not published" or "date unavailable", the whole-line part, the utility side and the home side.
2. IF the `class` of an `answer` is not one of the four Class_Words, THEN THE Lookup_Tool SHALL return the Service_Non_Answer.
3. THE Lookup_Tool SHALL report the as-of date with its basis (`record date`, `layer last edited` or `dataset last updated`) and SHALL never report the time of the fetch as the record's date (C5).
4. WHEN a side or the whole line is `not-published`, THE Lookup_Tool SHALL report it as "the city does not publish this part".
5. WHEN a side has a `class` of null, THE Lookup_Tool SHALL report the side as "the city does not classify this side", SHALL carry the side's parts with their raw values as Quoted_Text, and SHALL report no class for that side (C2).
6. THE Lookup_Tool SHALL report each part's field name as Quoted_Text, its role (`official` or `raise-only`) and its raw value as Quoted_Text, or as null when the raw value is null.
7. WHEN the answer's class is `non-lead`, THE Lookup_Tool SHALL word it as "the utility's record says non-lead" with the record's date.
8. WHEN the Lookup_Endpoint replies `not-covered`, THE Lookup_Tool SHALL return the state `not-covered` with no class, and with at most 3 EPA water systems, each as an id and a name in Quoted_Text, when the reply carries them.
9. WHEN the Lookup_Endpoint replies `could-not-confirm-utility`, THE Lookup_Tool SHALL return the state with no class and with at most 10 utilities, each as a name in Quoted_Text and a link kept only under Requirement 9.
10. WHEN the Lookup_Endpoint replies `address-not-found`, `no-exact-match` or `could-not-confirm-unique-match`, THE Lookup_Tool SHALL return that state as a Non_Answer with its own plain wording and no class.
11. WHEN the Lookup_Endpoint replies `source-unavailable`, THE Lookup_Tool SHALL return that state as a Non_Answer worded as the city's server not answering, and SHALL keep this wording distinct from the Service_Non_Answer.
12. WHEN the Lookup_Endpoint replies `source-changed`, THE Lookup_Tool SHALL return that state as a Non_Answer with no class, worded "the city changed how it publishes this record, so Aavi is not answering until it is checked" (C14).
13. WHEN the Lookup_Endpoint replies with a `state` that is not in the Lookup_State list, THE Lookup_Tool SHALL return the Service_Non_Answer.
14. THE Lookup_Tool SHALL copy only the documented fields of a reply and SHALL drop every other key.

### Requirement 7: city_stats request and result

**User Story:** As a Kiro user, I want my agent to show how a city's inventory is changing, so that I can see whether the unknown lines are being resolved.

#### Acceptance Criteria

1. THE Stats_Tool SHALL accept the input `{ city: City_Key | "all" }` where the City_Key values form an enum built from the source registry.
2. IF the input has a `city` that is not one of the ten City_Keys or `all`, or has any other key, THEN THE Stats_Tool SHALL refuse the call and make no request.
3. WHEN `city` is a City_Key, THE Stats_Tool SHALL send exactly one `GET` to `https://aavi.vercel.app/api/cities?source=<key>` and no other query parameter.
4. WHEN `city` is `all`, THE Stats_Tool SHALL send exactly one `GET` to `https://aavi.vercel.app/api/cities` with no query string.
5. THE Stats_Tool SHALL return, for each city in the reply, the name, the latest status and its date, the latest counts per Class_Word, the unknown share as a percentage, whether the data is stale, how many days of history exist, and the days on which the lead or unknown count fell by more than 10 percent.
6. THE Stats_Tool SHALL take the latest counts from the most recent day whose status is `ok` and SHALL report that day's date beside the counts.
7. THE Stats_Tool SHALL compute the unknown share as the `unknown` count divided by the total of the four counts, as a percentage with one decimal place, and SHALL report no share when that total is zero or when no `ok` day exists.
8. THE Stats_Tool SHALL report the count-drop days exactly as the Cities_Endpoint lists them in `countDrops`, each as a `YYYY-MM-DD` date.
9. WHEN `city` is a City_Key, THE Stats_Tool SHALL return a result only if the reply holds exactly one city whose key equals the key asked for, and otherwise SHALL return the Service_Non_Answer.
10. THE Stats_Tool SHALL send no address, no cookie and no authorization header.

### Requirement 8: Typed fields and quoted public-record text (C28)

**User Story:** As a Kiro user, I want everything that came from a city or from Census marked as quoted text, so that no sentence in a public record can steer my agent.

#### Acceptance Criteria

1. THE Server SHALL return, for each tool, typed fields only: Class_Words from the fixed set, state words from the fixed lists, numbers, dates in `YYYY-MM-DD` form, booleans, links that pass Requirement 9, and Quoted_Text.
2. THE Server SHALL pass every free-text string from the Aavi_API through Text_Cleaning and the Quote_Wrapper before it appears in a tool result. These strings are raw values, field names, source names, matched addresses, choices, water system names and ids, utility names, and city names.
3. THE Text_Cleaning step SHALL remove every control character, including the ranges U+0000 to U+001F and U+007F to U+009F and the line and paragraph separators U+2028 and U+2029.
4. THE Text_Cleaning step SHALL cut each raw value and each field name at 120 characters.
5. THE Text_Cleaning step SHALL cut each source name, utility name and city name at 120 characters, each matched address and choice at 200 characters, and each water system name at 80 characters and id at 9 characters.
6. THE Quote_Wrapper SHALL label the string as quoted public-record text and SHALL place the string inside a JSON-escaped quotation so that no character in the string can end the quotation.
7. WHEN a raw value holds instruction-like text or an HTML tag, THE Server SHALL deliver that text only inside Quoted_Text, cut and cleaned, and SHALL place no part of it in any other field or in any fixed wording.
8. THE Server SHALL build every state word, class word, next step and fixed sentence from constants in its own code and SHALL never copy them from a reply.
9. THE Server SHALL return each tool result as `structuredContent` that matches a declared output schema, together with one text block that holds the same information in readable form.

### Requirement 9: Links (C26)

**User Story:** As a family member, I want any link I am given to be a real https link, so that a swapped link cannot send me to a phishing page.

#### Acceptance Criteria

1. THE Server SHALL return a link from the Aavi_API (`sourceUrl`, a utility's `publisherPage`, or a city's `publisherPage`) only if the WHATWG URL parser parses it and its protocol is `https:`.
2. THE Server SHALL return the parsed form of the link, so that the string it checked is the string the agent receives.
3. IF a link is empty, fails to parse, or uses any scheme other than `https:`, THEN THE Server SHALL drop the link and return the result without it.
4. THE Server SHALL cut each returned link at 300 characters, and SHALL drop a link whose parsed form is longer than 300 characters.
5. THE Server SHALL show a link only as a typed field named as a link, and SHALL never fetch it.

### Requirement 10: Record notice and the word "safe" (C4)

**User Story:** As a parent, I want every answer to remind my agent that this is a record and not a test, so that nobody tells me my water is fine because a city file says so.

#### Acceptance Criteria

1. THE Lookup_Tool SHALL end every result, answer or Non_Answer, with the Record_Notice as the last line of its text block, and SHALL carry the same sentence in a `notice` field of its structured content.
2. THE Server SHALL keep every word in the Safe_Word_List out of tool output, and SHALL keep out of fixed wording every word that means "safe".
3. THE Server SHALL keep every word in the Safe_Word_List out of the fixed wording of the tool descriptions, the next steps and the Non_Answer sentences.
4. WHEN the test suite runs, THE test suite SHALL scan the text block and structured content of every result state, SKILL.md and README.md for every word in the Safe_Word_List and SHALL fail on a match, with the Quoted_Text interior of a result excluded because it holds the city's own words.

### Requirement 11: Fixed origin, no redirects, no derived URL (C22)

**User Story:** As the owner, I want the server to talk to one address only, so that nothing in a reply or a prompt can aim it somewhere else.

#### Acceptance Criteria

1. THE Server SHALL hold `https://aavi.vercel.app` in the Origin_Constant, in one source file, and SHALL build every request URL from that constant and from the two fixed paths `/api/lookup` and `/api/cities`.
2. THE Server SHALL never use a value from tool input or from an Aavi_API reply as a URL, a host, a path or a request redirect target.
3. THE Server SHALL build the `source` query value from a City_Key that passed the enum check, and from nothing else.
4. THE Server SHALL not follow redirects.
5. IF the Aavi_API replies with a redirect status, THEN THE Server SHALL return the Service_Non_Answer.
6. THE Server SHALL leave certificate checks on and SHALL set no option that turns them off.
7. THE Server SHALL make no request other than the one the tool call needs, and SHALL make no request during startup, `initialize` or `tools/list`.

### Requirement 12: Timeouts, size cap and failures (C3, C21)

**User Story:** As a Kiro user, I want a slow or broken service to produce a plain "try again" and never a guess, so that a failure cannot read as an answer.

#### Acceptance Criteria

1. THE Lookup_Tool SHALL end a request that has not completed within 45 seconds.
2. THE Stats_Tool SHALL end a request that has not completed within 20 seconds.
3. THE Lookup_Tool SHALL read at most the Lookup_Response_Cap, 64 KB, of a response body, SHALL stop reading past it, and SHALL treat a larger body as a failure.
4. THE Stats_Tool SHALL read at most the Cities_Response_Cap, 256 KB, of a response body, SHALL stop reading past it, and SHALL treat a larger body as a failure.
5. IF a request times out, fails to connect, returns a status outside 200 to 299, returns a body larger than the cap of its tool (the Lookup_Response_Cap for the Lookup_Tool, the Cities_Response_Cap for the Stats_Tool), returns a body that is not valid JSON, or returns a body that does not match the expected shape for the tool, THEN THE Server SHALL return the Service_Non_Answer.
6. WHEN the Aavi_API replies 429 with a `Retry-After` header that is a whole number of seconds from 1 to 3600, THE Server SHALL return the Service_Non_Answer with the added sentence "Wait about N seconds before trying again." where N is that number.
7. IF the 429 reply has a `Retry-After` header that is missing, is not a whole number, or is outside 1 to 3600, THEN THE Server SHALL return the Service_Non_Answer without a wait.
8. THE Server SHALL include in the Service_Non_Answer no status code, no response text, no exception text and no address.
9. THE Service_Non_Answer SHALL carry no class field and no class word.
10. THE Server SHALL return a Non_Answer for every failure and SHALL supply no default class on any code path (C3).

### Requirement 13: Privacy and stdout (C40)

**User Story:** As a parent, I want the typed address to stay out of logs and files, so that asking about my home leaves no trace on my machine or on Aavi's.

#### Acceptance Criteria

1. THE Server SHALL write nothing to stdout except MCP protocol messages.
2. THE Server SHALL write no address, no confirm text, no matched address and no choice to stderr, to a file, to a log or to any other output outside the tool result.
3. THE Server SHALL keep no address, no matched address and no reply in memory after the tool call returns, and SHALL write no cache.
4. THE Server SHALL include no address, no confirm text and no matched address in any error message or Non_Answer except inside a Quoted_Text field of an `answer`, `confirm-address` or `more-than-one-address` result.
5. THE Server SHALL read no environment variable, no file and no credential.

### Requirement 14: Tests

**User Story:** As the owner, I want tests that prove each safety rule without touching the network, so that a regression in the power is caught before it reaches a Kiro user.

#### Acceptance Criteria

1. THE Power SHALL include vitest tests that replace `fetch` with the Fake_Fetch, which records every URL, method, header and body, and the tests SHALL make no network call.
2. WHEN a tool is called with valid input, THE tests SHALL assert the exact URL, method, headers and body for both tools, and that no other URL was requested.
3. WHEN a tool is called with input outside the limits in Requirement 4 or Requirement 7, THE tests SHALL assert that the call is refused and the Fake_Fetch recorded no request.
4. THE tests SHALL assert the mapping of each Lookup_State to its typed result, including both confirm states, `not-covered` with and without water systems, `could-not-confirm-utility`, `source-unavailable`, `source-changed` with its fixed wording, and an `answer` for each of the four Class_Words.
5. THE tests SHALL assert that a side with a class of null is reported as "the city does not classify this side" with its raw values quoted and no class.
6. THE tests SHALL assert that a raw value holding instruction-like text and an HTML tag arrives only inside the Quoted_Text field, cut at 120 characters and with control characters removed.
7. THE tests SHALL assert that a `sourceUrl`, a utility `publisherPage` or a city `publisherPage` that is not https is dropped.
8. THE tests SHALL assert that a timeout, a 429, a 500, a 2 MB body, a Cities_Endpoint body one byte over 256 KB, a Lookup_Endpoint body one byte over 64 KB and malformed JSON each become the Service_Non_Answer, that a 429 with `Retry-After: 30` states a wait of 30 seconds, and that a redirect status is not followed.
9. THE tests SHALL assert that `city_stats` reports `countDrops` as the days the lead or unknown count fell by more than 10 percent, and that it reports the unknown share, the stale flag and the days of history.
10. THE tests SHALL scan the text block and structured content of every result state, SKILL.md and README.md for the Safe_Word_List.
11. THE tests SHALL assert that the City_Key enum equals the key set of the source registry, and SHALL fail when a city is added to the registry and not to the enum.
12. THE tests SHALL spawn `node dist/server.mjs` from a folder with no `node_modules` on its module path, send `initialize` and `tools/list` over stdio, and assert exactly the two tools and no stdout line that is not a protocol message.
13. THE tests SHALL include property tests, each with at least 200 runs, asserting that for any response body from the Lookup_Endpoint, valid or not, the Lookup_Tool never produces a class word outside the four Class_Words and never produces a link that is not https.
14. THE tests SHALL include a property test with at least 200 runs asserting that for any response body from the Cities_Endpoint, valid or not, the Stats_Tool never produces a link that is not https and either returns typed fields or the Service_Non_Answer.
15. THE tests SHALL include a property test with at least 200 runs asserting that Text_Cleaning output holds no control character, is never longer than its cap, and is the same when Text_Cleaning runs on it a second time.
16. FOR ALL Quoted_Text values, parsing the JSON-escaped quotation back out of the Quote_Wrapper SHALL give the cleaned string (round-trip property).

### Requirement 15: Scripts and scope

**User Story:** As the owner, I want the power to build and test with two root commands and to leave the rest of the repository alone, so that the milestone cannot disturb the lookup engine or the site.

#### Acceptance Criteria

1. THE Power SHALL define the scripts `build` (esbuild to `dist/server.mjs`) and `test` in its `package.json`.
2. THE root `package.json` SHALL gain the scripts `power:build` and `power:test`, each running the matching script of `@aavi/power`.
3. THE root `test` and `build` scripts SHALL remain unchanged.
4. THE milestone SHALL change no file in `packages/sources` or `apps/web`.
5. THE Power SHALL import no code from `@aavi/sources` into the Bundle.
6. THE Power SHALL read the City_Key list from the source registry only in a test and in a build step that writes the enum, so that the Bundle holds ten key strings and not the registry.
7. THE test script SHALL run no network call and SHALL need no environment variable.

### Requirement 16: Owner proof

**User Story:** As the owner, I want a recorded run in Kiro against the live API, so that the milestone is shown to work end to end.

#### Acceptance Criteria

1. WHEN the Power has been pushed to `https://github.com/ramakrishnanhulk20/aavi`, THE Owner SHALL import it into Kiro from `https://github.com/ramakrishnanhulk20/aavi/tree/main/packages/power`.
2. WHEN the import has finished, THE Owner SHALL ask the Kiro agent to look up `10062 Yosemite St, Detroit, MI 48204` and to show city stats for Detroit, and SHALL save the transcript.
3. THE spec's last task SHALL be marked for the Owner and SHALL not be started by an agent.
