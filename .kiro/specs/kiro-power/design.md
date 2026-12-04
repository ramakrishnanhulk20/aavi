# Design Document

## Overview

The Power is a stdio MCP server in one bundled file. A Kiro agent starts it with `node ${PLUGIN_ROOT}/dist/server.mjs`. The server offers two tools. `lookup_address` makes one POST to Aavi's lookup route. `city_stats` makes one GET to Aavi's cities route. Each tool turns the reply into typed fields and sends text from outside as quoted data.

The server holds no data and no logic about pipes. It never decides a class. It only passes on a class that the lookup route returned, after checking that the class is one of four words.

Design choices that matter:

- **The reply is untrusted.** The server parses it with a schema, copies documented fields only, and drops everything else. A reply that does not match the schema becomes a plain non-answer (C3). The route is ours, but TB10 treats our output as hostile to the agent's context.
- **One origin, two paths.** `https://aavi.vercel.app` lives in one constant. Paths are two constants. The only value that reaches a URL from input is a City_Key that passed an enum check.
- **Failure has one face.** Timeouts, status codes, size, bad JSON and bad shape all end in one Service_Non_Answer. No status code, body text or exception text is passed on.
- **Free text is data.** Every string from the reply is cleaned, cut and put in a labelled, JSON-escaped quotation (C28).
- **Fixed wording is ours.** Every sentence the server writes is a constant. None is built from a reply.

## Architecture

```mermaid
flowchart LR
    Agent[Kiro agent] -- MCP over stdio --> Server
    subgraph Power [packages/power, dist/server.mjs]
        Server[server.ts: two registered tools]
        Server --> LT[lookup.ts]
        Server --> ST[stats.ts]
        LT --> HTTP[http.ts: one fetch, timeout, size cap, no redirect]
        ST --> HTTP
        HTTP --> ORI[origin.ts: Origin_Constant, two paths]
        LT --> MAP[replySchemas.ts: zod schemas for replies]
        ST --> MAP
        LT --> TXT[text.ts: clean, cut, quote]
        ST --> TXT
        LT --> LNK[links.ts: https only]
        ST --> LNK
        LT --> OUT[wording.ts: fixed sentences]
        ST --> OUT
    end
    HTTP -- POST /api/lookup, GET /api/cities --> API[(aavi.vercel.app)]
```

The `fetch` function is a parameter of `createServer`, so tests pass the Fake_Fetch. `main` in `server.ts` passes `globalThis.fetch`.

### Files

```
packages/power
  package.json              name @aavi/power, 0.1.0, private, type module, exact pins
  plugin.json  mcp.json  README.md
  skills/aavi-lookup/SKILL.md
  scripts/build.mjs         gen city keys, then esbuild to dist/server.mjs
  scripts/gen-city-keys.mjs reads ../sources/sources/*.json, writes src/cityKeys.ts
  scripts/record-fixtures.mjs  one-time recorder, public buildings only
  src/server.ts             createServer(deps), main()
  src/origin.ts             ORIGIN, LOOKUP_PATH, CITIES_PATH
  src/cityKeys.ts           generated: CITY_KEYS (ten keys, registry order)
  src/http.ts               callApi
  src/text.ts               cleanText, quote
  src/links.ts              httpsLink
  src/wording.ts            every fixed sentence, class and state word
  src/replySchemas.ts       zod schemas for the two replies
  src/lookup.ts             input schema, request, mapping, rendering
  src/stats.ts              input schema, request, mapping, rendering
  dist/server.mjs           committed
  test/                     see Testing Strategy
  vitest.config.ts  tsconfig.json
.gitattributes              packages/power/dist/* -text
.gitignore                  !packages/power/dist/
```

`src/cityKeys.ts` is generated from the registry files and committed. The build script regenerates it first. A test compares the committed file with a fresh generation and with the key set read from `packages/sources/sources/*.json`. The Bundle then holds ten key strings and nothing of `@aavi/sources` (Requirement 15.5 and 15.6).

## Components and interfaces

### origin.ts

```ts
export const ORIGIN = 'https://aavi.vercel.app'
export const LOOKUP_PATH = '/api/lookup'
export const CITIES_PATH = '/api/cities'
```

No other file contains a host name. A test greps `src/` for `https://` and expects the single line in this file (Requirement 11.1).

### http.ts

```ts
export const LOOKUP_RESPONSE_CAP = 65536    // 64 KB, /api/lookup
export const CITIES_RESPONSE_CAP = 262144   // 256 KB, /api/cities
export const LOOKUP_TIMEOUT_MS = 45_000
export const CITIES_TIMEOUT_MS = 20_000

export type ApiOutcome =
  | { kind: 'json'; value: unknown }
  | { kind: 'failed'; waitSeconds?: number }

export interface ApiRequest {
  method: 'GET' | 'POST'
  url: URL                      // built by the caller from ORIGIN and a path constant
  body?: string                 // a JSON string the tool built
  timeoutMs: number
  maxBytes: number              // LOOKUP_RESPONSE_CAP or CITIES_RESPONSE_CAP, chosen by the caller
}

export function callApi(fetchImpl: typeof fetch, req: ApiRequest): Promise<ApiOutcome>
```

Behaviour:

1. Call `fetchImpl(url, { method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) })`. Headers are `accept: application/json`, plus `content-type: application/json` on the POST. Nothing else is set. Node's `fetch` verifies certificates and sends no cookie.
2. `redirect: 'manual'` returns a 3xx response. Any status outside 200 to 299 returns `failed`. The `Location` header is never read.
3. On 429, read `Retry-After`. If it matches `^\d{1,4}$` and its value is 1 to 3600, return `failed` with `waitSeconds`. Any other value returns `failed` with no wait. Only a 429 can carry a wait.
4. If `Content-Length` is present and above `maxBytes`, cancel the body and return `failed`.
5. Read the body with `getReader()`, adding up the byte length. When the total passes `maxBytes`, cancel the reader and return `failed`. The same abort signal covers the body read, so the timeout covers the whole call.
6. Decode with `TextDecoder('utf-8', { fatal: true })`, then `JSON.parse`. Either failing returns `failed`.
7. Every `throw` and every rejection is caught and returns `failed`. The exception text is dropped, never logged.

`callApi` takes the URL as a `URL` object that the caller built. It does not take a string, so no caller can pass a string that came from a reply. There is no default cap: `lookup.ts` passes `LOOKUP_RESPONSE_CAP` and `stats.ts` passes `CITIES_RESPONSE_CAP`, so a missing cap is a type error (Requirements 12.3 and 12.4).

### text.ts

```ts
export function cleanText(value: unknown, cap: number): string
export interface QuotedText { label: 'quoted public-record text'; text: string }
export function quoted(value: unknown, cap: number): QuotedText
export function renderQuoted(q: QuotedText): string   // [quoted public-record text: "<json>"]
```

`cleanText`:

1. A non-string gives the empty string.
2. Remove `[\u0000-\u001f\u007f-\u009f\u2028\u2029]`.
3. Cut to `cap` UTF-16 units, the same unit the lookup route uses. If the cut leaves a lone high surrogate at the end, drop it.

Removing then cutting makes `cleanText(cleanText(x, n), n)` equal `cleanText(x, n)`. The caps are constants: raw value 120, field name 120, source name 120, utility name 120, city name 120, matched address 200, choice 200, water system name 80, water system id 9.

`renderQuoted` is `[quoted public-record text: ${JSON.stringify(text)}]`. `JSON.stringify` escapes `"` and `\`, so no character in the text can end the quotation. The label sits outside the quotation and is a constant. The structured form is `{ label, text }`.

### links.ts

```ts
export function httpsLink(value: unknown): string | null
```

Parse with `new URL(value)` inside try/catch. Return `url.href` only if `url.protocol === 'https:'` and `url.href.length <= 300`. Otherwise return `null` and the caller leaves the field out. Leading spaces and control characters: the WHATWG parser strips them, and the parsed form is what is returned. A value that is not a string returns `null`.

### replySchemas.ts

zod schemas (zod 4.6.7, bundled), non-strict so unknown keys are dropped on parse.

```ts
const ClassWord = z.enum(['lead', 'galvanized-requiring-replacement', 'unknown', 'non-lead'])
const Part = z.object({ field: z.string(), role: z.enum(['official', 'raise-only']),
                        raw: z.string().nullable(), class: ClassWord })
const Side = z.union([z.literal('not-published'),
                      z.object({ class: ClassWord.nullable(), parts: z.array(Part).max(20) })])
const AsOf = z.union([z.literal('date not published'), z.literal('date unavailable'),
                      z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
                                 basis: z.enum(['record date', 'layer last edited', 'dataset last updated']) })])
```

The lookup reply is a discriminated union on `state` with these members (all keys the route can send, from `toBody` in `apps/web/app/api/lookup/route.ts`):

| `state` | Keys read | Notes |
| --- | --- | --- |
| `answer` | `matchedAddress`, `class`, `wholeLine` (`'not-published'` or Part), `utilitySide`, `homeSide`, `recordCount` (int, 0 to 1000), `sourceName`, `sourceUrl`, `source`, `asOf` | `sourceUrl` may be `''`. The route drops `base`. |
| `confirm-address` | `choices` (exactly 1 string) | |
| `more-than-one-address` | `choices` (1 to 10 strings), `choicesCut?: true` | |
| `not-covered` | `waterSystems?` (up to 3 of `{ id, name }`) | |
| `could-not-confirm-utility` | `utilities` (up to 10 of `{ name, publisherPage }`) | `publisherPage` may be `''`. |
| `address-not-found`, `no-exact-match`, `could-not-confirm-unique-match`, `source-unavailable`, `source-changed` | `state` only | |

Any other `state`, a missing key, a wrong type or a class outside the four words fails the parse and gives the Service_Non_Answer. A reply such as `{ "state": "refused", "reason": "..." }` arrives with a non-2xx status and never reaches the schema.

The cities reply is `{ cities: CityEntry[] }` with `CityEntry` holding `key` (one of CITY_KEYS), `name`, `publisherPage`, `city` (string or null), `state`, `status` (one of `ok`, `feed-error`, `bad-json`, `transport-limit`, `bad-count`, `no-version`, `bad-spec`, `too-many-groups`, or null), `takenAt` (ISO string or null), `stale` (boolean), `days` (up to 90 of `{ day, status, total, counts }` where `counts` is null or holds the four classes as whole numbers of 0 or more), `fieldsChangedOn` (ignored) and `countDrops` (up to 90 `YYYY-MM-DD` strings). Up to 10 cities.

### lookup.ts

Input schema, built with `z.strictObject` so that an extra key is refused rather than stripped:

```ts
export const lookupInput = z.strictObject({
  address: z.string().min(1).max(100),
  confirm: z.string().min(1).max(200).optional(),
})
```

Request: `new URL(LOOKUP_PATH, ORIGIN)`, method `POST`, body `JSON.stringify(parsedInput)`. `JSON.stringify` of the parsed object writes `address` and, when given, `confirm`, and nothing else. No `confirm` key appears when the caller gave none.

Mapping result (the structured content). One object type with `state` and optional fields, because MCP requires an object output schema.

```ts
type LookupResult = {
  state: 'answer' | 'confirm-address' | 'more-than-one-address' | 'not-covered'
       | 'could-not-confirm-utility' | 'address-not-found' | 'no-exact-match'
       | 'could-not-confirm-unique-match' | 'source-unavailable' | 'source-changed'
       | 'service-did-not-answer'
  statement: string                      // fixed wording
  nextStep?: string                      // fixed wording
  waitSeconds?: number                   // service-did-not-answer only
  class?: ClassWord                      // answer only
  matchedAddress?: QuotedText
  sourceName?: QuotedText
  sourceKey?: QuotedText
  sourceLink?: string                    // https only
  recordCount?: number
  asOf?: { date: string; basis: string } | { note: 'date not published' | 'date unavailable' }
  wholeLine?: PartOut | { note: string }
  utilitySide?: SideOut
  homeSide?: SideOut
  choices?: QuotedText[]
  choicesCut?: boolean
  waterSystems?: { id: QuotedText; name: QuotedText }[]
  utilities?: { name: QuotedText; link?: string }[]
  notice: string                         // Record_Notice, always
}
```

`class` appears only when `state` is `answer`. A test checks that a key named `class` appears in no other state (the same check the route test makes with `hasClassKey`).

Side output: for `'not-published'`, `{ note: 'the city does not publish this part' }`. For a side with a `class`, `{ class, parts }`. For a side with class null, `{ note: 'the city does not classify this side', parts }` with no `class` key. A part is `{ field: QuotedText, role, raw: QuotedText | null, class }`. The part's own class is a Class_Word that the route supplied and the schema checked.

### State map

Every state the two routes can return, and what the Server does with it.

| Source of the reply | Server result |
| --- | --- |
| Lookup 200, `answer` | `answer` with a Class_Word |
| Lookup 200, `confirm-address` | `confirm-address`, one choice, next step to ask and call again with `confirm` |
| Lookup 200, `more-than-one-address` | `more-than-one-address`, up to 10 choices, `choicesCut`, same next step |
| Lookup 200, `not-covered` | `not-covered`, water systems as names only |
| Lookup 200, `could-not-confirm-utility` | `could-not-confirm-utility`, utility names and https links |
| Lookup 200, `address-not-found`, `no-exact-match`, `could-not-confirm-unique-match` | the same state, its own sentence |
| Lookup 200, `source-unavailable` | `source-unavailable`, "the city's server did not answer" wording |
| Lookup 200, `source-changed` | `source-changed`, "the city changed how it publishes this record, so Aavi is not answering until it is checked" |
| Lookup 200, any other `state` or a bad shape | `service-did-not-answer` |
| Lookup 400, 403, 405, 413, 415 (`refused` with a reason) | `service-did-not-answer` |
| Lookup 429 (`refused`, `too-many-requests`, `Retry-After`) | `service-did-not-answer`, with a wait when `Retry-After` is 1 to 3600 |
| Cities 200 | stats for each city |
| Cities 503 (`store-unavailable`), 400 (`bad-query`, `bad-source`), 405, 403, 429 | `service-did-not-answer` |
| Any redirect, timeout, connection failure, over-size body, bad JSON | `service-did-not-answer` |

Because the route returns a 200 with `source-unavailable` for a thrown error, a city failure and a Server-side failure stay apart: the first is `source-unavailable`, the second is `service-did-not-answer`.

### stats.ts

```ts
export const statsInput = z.strictObject({ city: z.enum([...CITY_KEYS, 'all']) })
```

Request: `new URL(CITIES_PATH, ORIGIN)`. For a key, `url.searchParams.set('source', key)`, which writes `?source=detroit` for the registry keys because they hold only lowercase letters. For `all`, no search.

Per city result:

```ts
type CityStats = {
  key: string
  name: QuotedText
  link?: string                          // publisherPage, https only
  latestStatus: string | null            // enum word from the reply, or null
  latestStatusAt: string | null          // takenAt
  countsAsOf: string | null              // day of the latest ok day
  counts: Record<ClassWord, number> | null
  unknownSharePercent: number | null     // one decimal
  stale: boolean
  daysOfHistory: number
  countDropDays: string[]                // YYYY-MM-DD
}
```

- The latest ok day is the last entry of `days` (sorted by day) with `status === 'ok'` and non-null `counts`.
- `unknownSharePercent = round(unknown / sum(four counts) * 1000) / 10`. With a sum of zero or no ok day, it is `null`.
- `daysOfHistory = days.length`.
- `countDropDays` is `countDrops` as the route computed it. The Server does not recompute it, so the rule "fell by more than 10 percent" stays in one place, `countDrops` in `apps/web/src/cities.ts`.
- For a keyed call, the reply must hold exactly one city and its `key` must equal the key asked for. Otherwise the result is `service-did-not-answer`.
- `fieldsChangedOn` is read by the schema and not reported. Requirement 7.5 does not list it.

The top-level result is `{ state: 'stats', cities: CityStats[] }` or `{ state: 'service-did-not-answer', statement, waitSeconds? }`. `city_stats` carries no Record_Notice, because the requirement ties that line to lookup results. Its text block says that counts are published counts and not water tests.

### Rendering

Each tool returns `{ content: [{ type: 'text', text }], structuredContent }`. The text is built from the structured content by one function per tool. For lookup, the lines are the statement, then the typed fields as `name: value` lines (quoted values through `renderQuoted`), then the next step if any, and the Record_Notice as the last line. A test checks that the last line of every lookup result equals the Record_Notice exactly.

### wording.ts

Every fixed sentence, none containing a Safe_Word_List entry.

| Constant | Text |
| --- | --- |
| `NOTICE` | This is the water utility's own record, not a water test. |
| `SERVICE` | the lookup service did not answer; try again shortly |
| `WAIT(n)` | Wait about `n` seconds before trying again. |
| `SOURCE_CHANGED` | the city changed how it publishes this record, so Aavi is not answering until it is checked |
| `NOT_CLASSIFIED` | the city does not classify this side |
| `NOT_PUBLISHED` | the city does not publish this part |
| `CONFIRM_NEXT` | Ask the person whether this is their home, then call lookup_address again with confirm set to this exact text. |
| `PICK_NEXT` | Ask the person which one is their home, then call lookup_address again with confirm set to that exact text. |
| `CUT_NEXT` | The list was cut. If none is their home, ask the person for a fuller address. |
| `class statement, lead` | The utility's record says lead. |
| `class statement, galvanized` | The utility's record says galvanized, requiring replacement. |
| `class statement, unknown` | The utility's record does not classify this line as lead or non-lead. This is the most common answer. |
| `class statement, non-lead` | The utility's record says non-lead, as of `<date>`. A record is not a water test. |
| `address-not-found` | Census found no address that matches what was typed. Ask the person to check the spelling and add the city and ZIP code. |
| `no-exact-match` | The city's list holds no record for exactly this address. This says nothing about the pipe. |
| `could-not-confirm-unique-match` | The city's list could not be narrowed to one home, so Aavi gives no answer. |
| `source-unavailable` | The city's own server did not answer, so Aavi gives no answer for this address. |
| `not-covered` | Aavi has no city record source for this address. |
| `could-not-confirm-utility` | More than one utility's list could hold this address, so Aavi cannot say which one serves it. Ask the person to use the utility's own lookup page. |

The `non-lead` sentence is the strongest statement the Server makes (C4). When the as-of value is `date not published` or `date unavailable`, the date clause reads "the record carries no usable date".

### server.ts

```ts
export interface ServerDeps { fetch?: typeof fetch; lookupTimeoutMs?: number; citiesTimeoutMs?: number }
export function createServer(deps?: ServerDeps): McpServer
```

`createServer` builds an `McpServer` from `@modelcontextprotocol/sdk` 1.32.2 and calls `registerTool` twice with `inputSchema`, `outputSchema`, a description and the handler. Tool descriptions are constants and avoid every Safe_Word_List entry. Annotations: `readOnlyHint: true`, `openWorldHint: true`, `destructiveHint: false`, `idempotentHint: true`.

`main()` runs only when the file is the entry point: `createServer()` then `server.connect(new StdioServerTransport())`. It writes nothing. A `process.on('uncaughtException')` handler is not added, because the default prints a stack to stderr that could hold input. Instead each handler body is wrapped in try/catch that returns the Service_Non_Answer, and a top-level `process.on('unhandledRejection', () => {})` swallows the rest without output. The Server reads no environment variable and no file.

Input validation: the SDK validates the arguments against the schema before the handler runs. If the installed SDK strips unknown keys even from a `z.strictObject`, the handler cannot see them. Task 1 checks this with a spike. If the SDK strips, the handler takes the raw `request.params.arguments` through a low-level `setRequestHandler` for `tools/call`, and the strict parse runs there. Either way the refusal happens before any request.

## Data models

The only persisted data is the files in the package. The Server has no store, no cache and no state between calls.

`mcp.json`:

```json
{
  "$schema": "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",
  "mcpServers": { "aavi": { "type": "stdio", "command": "node", "args": ["${PLUGIN_ROOT}/dist/server.mjs"] } }
}
```

The outer key `mcpServers` and the server fields `type`, `command` and `args` are taken from the published Agent Plugins 1.0.0 `mcp.schema.json`, which allows no other top-level key and no `env` unless given. Task 1 fetches `plugin.schema.json` and fixes the keyword field name against it before writing `plugin.json`.

`package.json` dependencies, all exact:

| Package | Version | Kind |
| --- | --- | --- |
| `@modelcontextprotocol/sdk` | 1.32.2 | devDependency (bundled) |
| `zod` | 4.6.7 | devDependency (bundled) |
| `esbuild` | 0.28.2 | devDependency |
| `typescript` | 7.0.2 | devDependency |
| `vitest` | 5.1.0 | devDependency |
| `fast-check` | 4.10.2 | devDependency |
| `@types/node` | 26.6.6 | devDependency |

The runtime packages are devDependencies because the Bundle holds them. Kiro runs the file with no install. The versions of `esbuild`, `typescript`, `vitest`, `fast-check` and `@types/node` match `packages/sources`.

### Build

`scripts/build.mjs` runs `gen-city-keys.mjs`, then esbuild's JS API with `entryPoints: ['src/server.ts']`, `bundle: true`, `platform: 'node'`, `format: 'esm'`, `target: 'node22'`, `outfile: 'dist/server.mjs'`, `minify: false`, `sourcemap: false`, `legalComments: 'none'`, and a banner that defines `require` through `createRequire(import.meta.url)` for any CommonJS code in the SDK's dependencies. The output is one file with LF line endings. `.gitattributes` marks it `-text` so Git leaves the bytes alone on Windows. `.gitignore` gains `!packages/power/dist/`.

If esbuild cannot resolve an optional import of the SDK that the stdio path never runs, the build marks only that import as external and a test proves the bundle starts. The spike in task 1 settles this.

## Correctness Properties

*A property is a statement that holds for every valid execution of the system. Each property below is run by fast-check with at least 200 runs unless it is marked as an example.*

### Property 1: No class outside the four, and only on an answer

*For any* JSON body that the Lookup_Endpoint could return, valid or not, the result of `lookup_address` has a `class` key only when `state` is `answer`, and that value is one of the four Class_Words. Any part or side class in the result is a Class_Word or absent.

**Validates: Requirements 6.1, 6.2, 6.13, 12.9, 12.10**

### Property 2: Links are https or absent

*For any* reply body, valid or not, every link field in the result of either tool (`sourceLink`, a utility `link`, a city `link`) is absent or is a string that `new URL()` parses with protocol `https:`, and equals the parsed `href`.

**Validates: Requirements 9.1, 9.2, 9.3, 9.4**

### Property 3: Any failure is the plain non-answer

*For any* failure input (a status outside 200 to 299, a redirect status, a body over the cap of its tool (64 KB for `lookup_address`, 256 KB for `city_stats`), a body that is not JSON, JSON of the wrong shape, a fetch rejection), the result of either tool has `state` set to `service-did-not-answer`, holds no class, and its text holds no status code, no body text and no exception text.

**Validates: Requirements 12.3, 12.4, 12.5, 12.8, 12.9, 12.10, 11.5**

### Property 4: Retry-After states a wait only inside its range

*For any* `Retry-After` header value on a 429, the result states a wait of N seconds if the value is a whole number from 1 to 3600, and states no wait otherwise.

**Validates: Requirements 12.6, 12.7**

### Property 5: Text cleaning

*For any* string and cap, `cleanText` returns a string with no control character, with length at most the cap, and `cleanText(cleanText(s, n), n)` equals `cleanText(s, n)`.

**Validates: Requirements 8.3, 8.4, 8.5**

### Property 6: Quote round trip

*For any* string and cap, parsing the JSON quotation out of `renderQuoted(quoted(s, n))` returns `cleanText(s, n)`, and no text outside the quotation changes with `s`.

**Validates: Requirements 8.6, 8.7, 14.16**

### Property 7: Every free-text value from a reply appears only as quoted text

*For any* reply whose free-text fields hold arbitrary strings, every occurrence of those strings in the structured content is inside a `QuotedText` object, and every occurrence in the text block is inside a `[quoted public-record text: ...]` wrapper.

**Validates: Requirements 8.1, 8.2, 8.7, 8.8**

### Property 8: Every request goes to the fixed origin

*For any* valid or invalid tool input, every URL the Fake_Fetch records starts with `https://aavi.vercel.app/api/lookup` or `https://aavi.vercel.app/api/cities`, the method matches the tool, and a `city_stats` URL has no query other than `source=<one of the ten keys>`.

**Validates: Requirements 4.3, 7.3, 7.4, 11.1, 11.2, 11.3**

### Property 9: Input outside the limits makes no request

*For any* input that breaks a limit in Requirement 4 or Requirement 7 (length, type, extra key, key outside the enum), the call is refused and the Fake_Fetch records zero requests.

**Validates: Requirements 4.2, 7.2**

### Property 10: The request body is exactly the caller's fields

*For any* valid lookup input, the recorded body parses to an object whose keys are `address` and, only when given, `confirm`, with the same values, and the headers are exactly `accept` and `content-type`.

**Validates: Requirements 4.3, 4.4, 4.5, 4.6**

### Property 11: The record notice ends every lookup result

*For any* reply or failure, the last line of the lookup text block equals the Record_Notice, and the `notice` field equals it.

**Validates: Requirements 10.1**

### Property 12: Unknown share

*For any* cities reply that parses, `unknownSharePercent` is null when the four counts sum to zero or no ok day exists, and otherwise equals `unknown` divided by the sum, times 100, rounded to one decimal, and lies from 0 to 100.

**Validates: Requirements 7.6, 7.7**

### Property 13: A confirm state never invents a confirm

*For any* reply of state `confirm-address` or `more-than-one-address`, the tool makes exactly one request, and the result's next step is the fixed sentence naming `confirm`.

**Validates: Requirements 5.1, 5.2, 5.4**

## Error handling

| Failure | Result |
| --- | --- |
| Input fails the schema | The SDK refuses the call. No request. The refusal text names the rule and holds no input value. |
| Timeout (45 s lookup, 20 s cities), refused connection | `service-did-not-answer` |
| 3xx, 4xx, 5xx | `service-did-not-answer` |
| 429 with a good `Retry-After` | `service-did-not-answer` plus the wait sentence |
| Lookup body over 64 KB, cities body over 256 KB | `service-did-not-answer` |
| Not JSON, wrong shape, unknown state, class outside the four | `service-did-not-answer` |
| Lookup `source-unavailable` | `source-unavailable` (a city-side failure) |
| Lookup `source-changed` | `source-changed`, the fixed wording, no class |
| Exception in a handler | `service-did-not-answer` |

No path supplies a default class. The `class` key exists in the output type only on the `answer` branch, built from a value the schema has checked.

## Known limits and risks

1. **Cities reply size against the 256 KB cap.** The cities route returns up to 90 daily rows for each city. One city is about 12 KB at 90 days. `all` with ten cities at 90 days is about 135 KB, so it fits under `CITIES_RESPONSE_CAP` (262144) with about 120 KB of headroom, roughly twice the current worst case. This is no longer a defect. The headroom shrinks if the route adds fields, rows or cities, so a test pins both cap constants and a size check builds a ten-city, 90-day body and expects it to be read in full. The lookup reply is far smaller and keeps `LOOKUP_RESPONSE_CAP` (65536).
2. **Instruction text from the safe-word rule.** C4 forbids the word "safe" in SKILL.md and the scan covers its synonyms, so the skill cannot list the words it forbids. It tells the agent never to describe a pipe, a home or tap water with a word of reassurance, and gives the one sentence form the agent may use.
3. **Raw values and the scan.** A city's raw value could hold a word from the Safe_Word_List. The scan excludes the inside of quoted text, because the Server passes a record's own words on unchanged and labelled.
4. **Fixtures.** Test fixtures must come from live responses and hold public buildings only. `scripts/record-fixtures.mjs` builds its addresses from the `testBuilding` of `detroit.json` and from the two public Broadway matches the sources package already uses, calls the live API once each and writes the replies under `test/fixtures/`. It refuses any address it did not build from those parts. States the live API will not produce on request (`source-changed`, `source-unavailable`, `could-not-confirm-utility`) and every hostile case (a non-https link, instruction text, an oversized value, a class outside the four) are made in the test by changing a field of a recorded reply, or are one-key bodies that hold no data.
5. **SDK input handling and bundling.** Whether the SDK keeps a strict object's refusal of extra keys, and whether esbuild bundles the stdio path without a CommonJS or optional import problem, are checked in the first task before the rest is written.

## Testing Strategy

The suite uses vitest and fast-check. It makes no network call and needs no environment variable. Tests call `createServer({ fetch })` with the Fake_Fetch and talk to it through the SDK's in-memory transport pair. The bundle test is the only one that spawns a process.

Each test file opens with a short comment saying what it does not cover.

| File | Covers | Requirements |
| --- | --- | --- |
| `manifests.test.ts` | Every manifest field, the exact pins, no `env` key | 1 |
| `skillReadme.test.ts` | Required statements in SKILL.md and README.md, the folder URL, the threat model link | 2 |
| `safeWords.test.ts` | Scan of every lookup state's text and structured content, the tool descriptions from `tools/list`, SKILL.md and README.md | 2.12, 10 |
| `lookup.request.test.ts` | Exact URL, method, headers and body; refusal of bad input with no request (Properties 8, 9, 10) | 4, 11 |
| `lookup.states.test.ts` | Each Lookup_State, the four Class_Words, null side class, not-published, both confirm states, `not-covered` with and without water systems, `source-changed` wording | 5, 6 |
| `lookup.quoted.test.ts` | Instruction text and an HTML tag inside a raw value, cut at 120 and cleaned, found nowhere outside the quoted field | 8 |
| `links.test.ts` | `javascript:`, `JaVaScRiPt:`, `http:`, a leading-space link, a control-character link and an over-long link dropped; a good link returned in parsed form | 9 |
| `failures.test.ts` | Timeout (short injected timeout), 429 with and without `Retry-After`, 500, 3xx not followed, 2 MB body, a lookup body one byte over 64 KB, a cities body one byte over 256 KB, a lookup body of 64 KB exactly and a cities body of 256 KB exactly read in full, a ten-city 90-day cities body read in full, malformed JSON, wrong shape, the two timeout constants, the two cap constants (65536 and 262144) | 11, 12 |
| `stats.test.ts` | Request per city key and for `all`, fields, latest ok day, share, stale, history days, `countDrops`, one-city check | 7 |
| `cityKeys.test.ts` | `CITY_KEYS` equals the registry key set, in registry order, and equals a fresh generation | 7.1, 14.11 |
| `privacy.test.ts` | Stdout and stderr silence during calls, no address in any non-answer, no `process.env` or `node:fs` import in `src/` | 13 |
| `bundle.test.ts` | Rebuild to a temp file and compare bytes; copy `dist/server.mjs` to an empty temp folder, spawn it with `node`, send `initialize` and `tools/list`, expect exactly two tools and only protocol lines on stdout; no request during startup | 3, 11.7, 13.1 |
| `lookup.property.test.ts` | Properties 1, 2, 3, 4, 11, 13 over generated reply bodies | 6, 9, 12 |
| `stats.property.test.ts` | Properties 2, 3, 12 over generated cities bodies | 7, 9, 12 |
| `text.property.test.ts` | Properties 5, 6, 7 | 8, 14 |

Generated reply bodies mix three sources: a recorded reply with one field mutated, a structurally valid body with arbitrary strings in free-text positions, and arbitrary JSON values. Mutations include a non-https link, a class outside the four, an unknown state, a missing key, and `__proto__` as a key.

The safe-word list lives in `test/support/safeWords.ts` as data: `safe`, `safely`, `safety`, `safer`, `safest`, `harmless`, `risk-free`, `risk free`, `no risk`, `all clear`, `clean`, `healthy`, `lead-free`, `lead free`, `free of lead`, `no lead`, `nothing to worry`, `okay`, `fine to drink`, `good to drink`, `drinkable`, `potable`. Matching ignores case and uses word boundaries. A test of the list itself checks that each entry matches in a sample sentence, so a broken pattern cannot pass the scan by matching nothing.

The scripts are `build` and `test` in the package, and `power:build` and `power:test` at the root. `test` runs `tsc --noEmit` and then `vitest --run`.
