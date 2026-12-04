# Design Document

> Superseded on 4 December 2026. At the hero review the site owner turned down the night-scene look and asked for a product-style site with light and dark modes. That page was rebuilt outside Kiro in `apps/web/src/site/`, and the scene, camera, ghost, stars, grain, old panels and the old lab pages were deleted. The logic this spec built is still in use: the lookup client (`src/client/`), the answer model, the state copy, the home reducer, the count model, the contrast check, the day text and the lab fixtures with their tests. Read this spec as the record of how that logic was specified and tested.

## Overview

This design covers the first screen of the Aavi site and the answer view that replaces it: the night street scene, the address form, the lookup round trip, the non-answer states, and the signature answer moment where the camera moves down to the pipe. Everything here follows `requirements.md` and the fifteen items of the brief, which are kept word for word in the last section of this document, "Brief values (binding)".

The screen has two faces. Idle, it is a question: a drawn house with a buried pipe pulsing under it, and a form. Answered, it is a record: both sides of the pipe drawn in their class colour, with the source and the date next to them. The code that decides what the record says has no DOM. The code that draws it does nothing else.

## Pinned versions

Looked up on npm today with `npm view <package> version`:

| Package | Version |
|---|---|
| tailwindcss | 4.3.5 |
| @tailwindcss/postcss | 4.3.5 |
| motion | 14.14.0 |
| gsap | 3.15.1 |
| lenis | 1.3.30 |

These five go into `apps/web/package.json` with no `^` or `~`, and `package-lock.json` is updated so the lockfile holds these exact versions.

`next` in `apps/web/package.json` is already `16.4.6`. Its bundled `@next/font/google` font metadata (`font-data.json` in the installed package) lists the family as **"Big Shoulders"**, not "Big Shoulders Display". There is no `Big_Shoulders_Display` export. Per Requirement 1.5, the Site uses `Big_Shoulders` from `next/font/google` and this substitution is recorded here: the design calls for Big Shoulders Display; the installed `next/font/google` only ships the variable family "Big Shoulders" (weights 100 to 900, opsz axis 10 to 72), so `--font-display` is loaded as `Big_Shoulders`. It is loaded as the variable font: `weight: 'variable'` (no static weight list) and `axes: ['opsz']`, with `font-optical-sizing` left at `auto`. The large type (hero, class word, live number) then takes the display cut near opsz 72, and the 13px credits take the text cut. Weights 700, 800 and 900 are set with `font-weight` in CSS. `layout.fonts.test.ts` checks that the call passes `axes: ['opsz']` and no static weight list for Big Shoulders. "Public Sans" and "IBM Plex Mono" both exist under those exact names in the same metadata, so Requirements 1.4's other two families need no substitution. Both keep their static weight lists (Public Sans 400, 500, 600 and 700; IBM Plex Mono 400 and 500).

## Local limiter key under next dev

Under `next dev` every visitor shares one limiter key (`'dev-local'`), which is fine for one developer testing alone, and is never reached in `production` or `test`.

## Architecture

```mermaid
graph TD
    A[Home.tsx] --> B[lookup.ts]
    B --> C[lookupReply.ts]
    A --> D[Scene.tsx]
    A --> E[camera.ts]
    E --> D
    A --> F[AnswerPanel.tsx]
    F --> G[answerModel.ts]
    A --> H[StateCard.tsx]
    H --> I[stateCopy.ts]
    E -.dynamic import.-> J[ghost.ts]
    A --> K[LiveCount.tsx]
    A --> L[Credits.tsx]
    A --> M[Grain.tsx]
    A --> N[Motif.tsx]
    O[app/lab/page.tsx] --> P[lab source]
    O --> Q[fixture loading]
    P --> A
```

`Home.tsx` is the one component that owns state: the current Route_State or Client_State, the in-flight request, and the reduced-motion flag. Everything else is either a pure function it calls or a presentational component it renders.

## Components and Interfaces

### Pure modules (no DOM, tested in node)

| Module | Signature | Responsibility |
|---|---|---|
| `src/clientKey.ts` | `clientKey(request: Request): string \| null` | Already exists; gets the `'dev-local'` branch added for Requirement 2. |
| `src/client/lookupReply.ts` | `parseLookupReply(status: number, retryAfterHeader: string \| null, json: unknown): ParsedReply` | Turns a raw HTTP reply into one of the ten Route_States, `refused`, or `unreadable`. |
| `src/ui/answerModel.ts` | `buildAnswerView(answer: AnswerBody): AnswerView` | Turns an `answer` reply into every string and class the Answer_Panel shows. |
| `src/ui/stateCopy.ts` | `stateCopy(state: NonAnswerState \| ClientState, context: StateContext): { title: string; body: string }` | Maps every non-answer state to one title and one body. |
| `src/ui/ghostMath.ts` | pure geometry and particle-stepping functions, e.g. `stepWisp`, `stepFlake`, `ghostBodyPath(r: number)`, `ghostRisePosition(t, emitter)` | The math behind the ghost, wisps and rust flakes, with no canvas calls. |
| `src/ui/cameraPlan.ts` | `buildCameraPlan(reduceMotion: boolean): CameraStep[]` | The ordered, timed list of what the answer timeline does; `camera.ts` reads this plan and drives GSAP, but the plan itself is data. |
| `src/ui/contrast.ts` | `contrastRatio(fg: string, bg: string): number` | WCAG relative luminance and contrast ratio, used by the Lab's "Type and colour" sheet and by the tests behind the table below. |
| `src/ui/labSource.ts` | `createLabSource(fixtures: FixtureSet): LabSource` | Matches a request to a saved Fixture, or returns the Lab-only "no saved reply" reply. |
| `src/ui/loadFixtures.ts` | `loadFixtures(dir: string): FixtureSet` | Reads `test/fixtures/live/*.json` from disk and parses them; thin, but kept out of the page component so the Lab page stays a thin wrapper. |
| `apps/web/scripts/save-fixtures.mjs` | script, not a module others import | Records fixtures from a live origin. |

### React / DOM components

| Component | Role |
|---|---|
| `src/ui/Home.tsx` | Owns state. Renders the header, text column, form, Scene, LiveCount, Credits, StateCard or AnswerPanel, Grain. Defaults its data source to the network; the Lab passes a `Lab_Source`. |
| `src/ui/Scene.tsx` | The inline SVG street/house/pipe. Receives the current Framing and the draw state of each overlay as props; owns no fetch and no timers of its own beyond what `camera.ts` drives through refs. |
| `src/ui/AnswerPanel.tsx` | Renders the `AnswerView` produced by `answerModel.ts`. |
| `src/ui/StateCard.tsx` | Renders the `{ title, body }` produced by `stateCopy.ts`, plus choice buttons for `confirm-address` and `more-than-one-address`. |
| `src/ui/LiveCount.tsx` | Fetches `/api/count` and `/api/cities` (or the Lab source's `count()`/`cities()`) and renders the billing-strip count. |
| `src/ui/Credits.tsx` | Renders the city name list from `/api/cities`. |
| `src/ui/Motif.tsx` | The bowtie valve mark. |
| `src/ui/Grain.tsx` | The fixed film-grain overlay. |
| `src/ui/camera.ts` | A thin GSAP driver that reads the plan from `cameraPlan.ts` and applies it to real DOM refs (the scene container, the SVG viewBox, `#overlay-*`, `#glow-*`). This file touches the DOM and is covered by the pure `cameraPlan.ts` tests plus a small number of integration checks, not property tests. |
| `src/ui/ghost.ts` | The canvas loop. Calls into `ghostMath.ts` for every number it draws; owns the canvas context, the ResizeObserver, and the animation frame loop. |
| `app/lab/page.tsx`, `app/lab/frame/page.tsx` | Thin pages: call `notFound()` in production, otherwise load fixtures with `loadFixtures`, build a `Lab_Source` with `createLabSource`, and render the rail/stage or the real `Home`. |

### Route states, read from `apps/web/app/api/lookup/route.ts`

`toBody` (lines 59 to 124 of `route.ts`) returns one of ten states. The Reply_Parser models each body shape as written there:

1. **`answer`**: `{ state: 'answer', matchedAddress: string, class: Class, wholeLine: PartBody | 'not-published', utilitySide: SideBody | 'not-published', homeSide: SideBody | 'not-published', recordCount: number, sourceName: string, sourceUrl: string, source: string, asOf: AsOfBody }`, where `PartBody = { field: string, role: 'official' | 'raise-only', raw: string | null, class: Class }`, `SideBody = { class: Class | null, parts: PartBody[] }`, and `AsOfBody` is either the string `'date not published'` / `'date unavailable'`, or `{ date: string, basis: 'record date' | 'layer last edited' | 'dataset last updated' }`.
2. **`more-than-one-address`**: `{ state, choices: string[] (<= 10), choicesCut?: true }`. `choicesCut` is present only when true.
3. **`confirm-address`**: `{ state, choices: [string] }`, exactly one choice.
4. **`not-covered`**: `{ state, waterSystems?: { id: string, name: string }[] (<= 3) }`.
5. **`could-not-confirm-utility`**: `{ state, utilities: { name: string, publisherPage: string }[] (<= 10) }`.
6. **`address-not-found`**: `{ state }`, no other field.
7. **`no-exact-match`**: `{ state }`.
8. **`could-not-confirm-unique-match`**: `{ state }`.
9. **`source-unavailable`**: `{ state }`. Also the fallback body `toBody`'s `default` branch returns when `result.state` is not one of the known cases, and whatever `handle()` returns when `lookupAddress` throws (`unavailable()` at line 128).
10. **`source-changed`**: `{ state }`.

Every string field everywhere in these bodies has already passed through `plain()` (control characters stripped, length capped) and every URL through `httpsHref()` (empty string unless the parsed URL's protocol is exactly `https:`). The Reply_Parser still re-checks `sourceUrl` itself (Requirement 12.6): an empty string or anything not starting with `https://` makes the whole reply `unreadable`, because an empty `sourceUrl` on an `answer` is itself a malformed shape the client must not render as a link.

The client additionally produces `refused` (from a non-2xx status the route's rate limiter returns, carrying a reason and `retryAfterSeconds`) and `unreadable` (any body that matches none of the above), and the lookup transport layer produces the Client_State `offline` (network error or 35 second timeout). These three plus the ten Route_States are the full set `stateCopy.ts` maps over, except `answer`, which `answerModel.ts` handles.

## Data Models

```typescript
// src/client/lookupReply.ts
type RouteState =
  | { state: 'answer'; /* AnswerBody, see table above */ }
  | { state: 'more-than-one-address'; choices: string[]; choicesCut?: true }
  | { state: 'confirm-address'; choices: [string] }
  | { state: 'not-covered'; waterSystems?: { id: string; name: string }[] }
  | { state: 'could-not-confirm-utility'; utilities: { name: string; publisherPage: string }[] }
  | { state: 'address-not-found' | 'no-exact-match' | 'could-not-confirm-unique-match'
      | 'source-unavailable' | 'source-changed' }

type ParsedReply =
  | RouteState
  | { state: 'refused'; reason: string; retryAfterSeconds: number | null }
  | { state: 'unreadable' }

type ClientState = { state: 'offline' } | { state: 'unreadable' } | { state: 'refused'; reason: string; retryAfterSeconds: number | null }
```

```typescript
// src/ui/answerModel.ts
type Segment = { class: Class } // from the rule in Requirement 13.2/13.3

interface AnswerView {
  overline: string            // "YOUR UTILITY'S RECORD FOR"
  matchedAddress: string
  classWord: { primary: string; secondary?: string } // e.g. GALVANIZED / REQUIRING REPLACEMENT
  classColor: 'lead' | 'grr' | 'unknown' | 'nonlead'
  statement: string
  meaning: string
  notice: string
  recordsLine?: string
  sides: { label: 'UTILITY SIDE' | 'HOME SIDE'; classWord: string | null; note: string; rows: PartRow[] }[]
  wholeLine?: PartRow
  sourceName: string
  sourceUrl: string
  recordDateText: string
  ghost: { show: boolean; emitter: [number, number] } | null
  buttonText: string
}

interface PartRow {
  field: string
  rawText: string           // quoted value, or "(blank in the record)"
  classChip: Class
  note: 'Official class' | 'Extra detail. The chip shows what this value means on its own, not the class of the line. It can make the answer more serious, never less.'
}
```

```typescript
// src/ui/stateCopy.ts
interface StateContext {
  retryAfterSeconds?: number | null
  citiesCount?: number
  waterSystems?: { id: string; name: string }[]
  utilities?: { name: string; publisherPage: string }[]
  choicesCut?: boolean
}
```

```typescript
// src/ui/ghostMath.ts
interface Wisp { x: number; y: number; vx: number; vy: number; bornAt: number; lifeMs: number; radius: number }
interface Flake { x: number; y: number; vx: number; vy: number; bornAt: number; lifeMs: number; size: number; spin: number }
```

```typescript
// src/ui/labSource.ts
interface LabSource {
  lookup(address: string, confirm?: string): Promise<ParsedReply>
  count(): Promise<CountBody>
  cities(): Promise<CitiesBody>
}
```

## Choices not in the brief

The brief tells us to pick the more cinematic option wherever it is silent, and to list each such choice here. The head chef has accepted every choice in this section, and the modules, test conventions and guards that tasks.md adds beyond the brief (`stars.ts`, `countModel.ts`, `homeState.ts`, `labFrameScript.ts`, `networkSource.ts`, `types.ts`, `answerArb.ts`, `.ts` tests that render with `react-dom/server`, `@types/react-dom` pinned as a dev dependency, the Lab production guard before dynamic imports, the fixture script stopping to ask when the live site does not answer, and Requirement 13.24 kept as a negative).

1. **Camera plan as data (`cameraPlan.ts`) separate from the GSAP driver (`camera.ts`).** The brief describes a single timeline. Splitting the timed steps (pure data) from the GSAP calls (DOM driver) is not mentioned, but it is the only way to property-test the timeline's ordering and durations without a browser.
2. **`ghostMath.ts` as a module distinct from `ghost.ts`.** Same reasoning: the brief describes one file, `src/ui/ghost.ts`; this design keeps that file as the public module per the requirements, but factors its pure stepping functions into `ghostMath.ts` so the particle caps and lifecycle can be property-tested without a canvas. `ghost.ts` re-exports what `Home.tsx` dynamically imports, so the public contract in Requirement 16 is unchanged.
3. **`contrast.ts` as a standalone module.** The brief asks for contrast ratios computed in code in the Lab's swatch sheet, and for design.md to list them. This design promotes that computation to a small shared module so the same function backs both the Lab sheet and the ratios recorded in this document, rather than two implementations drifting apart.
4. **`loadFixtures.ts` as a standalone module.** Needed by both `save-fixtures.mjs`'s companion reader paths (the Lab and any future test helper) and the Lab pages; kept pure and file-system-only so it is easy to point at a temp directory in tests.
5. **Exact wording of the Choices-not-in-the-brief items for Requirements 8 and 9 layout gaps.** The brief gives most spacing numbers; where a specific gap between two stacked Small_Screen elements is not named (for example the gap between the Scene block and the Live_Count on a phone), this design uses the nearest named padding value already given for that element (24px top padding on the Live_Count row itself, per brief item 7) rather than inventing a new token.
6. **Lab rail scroll behavior.** The brief does not say what happens when the fixture list is taller than the viewport. This design makes the left rail independently scrollable (`overflow-y: auto`) so the controls bar and stage stay visible, the more usable and more cinematic choice for a tool the head chef will use daily.
7. **Order of camera cleanup vs. ghost fade-out on return.** Brief item 12 lists the panel leaving, the ghost fading, and the camera returning as parallel bullets without a strict order. This design starts the ghost fade-out and the panel leave at the same tick (time 0 of the return), and starts the camera's 1000 ms return 100ms later, so the pipe is not seen to lose its color before the ghost begins to go, which reads better than all three starting in strict lockstep.
8. **`StateCard` leave animation trigger.** The brief gives the card a 200 ms leave but does not say what triggers it for `confirm-address` and `more-than-one-address` beyond "choosing posts again." This design treats "a new request started" as the leave trigger for every non-answer state, including the implicit case of re-submitting the form from a fixed state like `offline`.

Added during the build (4 December 2026):

9. **Desktop hero flow.** The hero is a column with the text at the top and the billing strip at the bottom in normal flow, so the two never overlap on a short screen. The load reveal is CSS animation with the brief's delays, so nothing flashes before scripts run.
10. **Shared types live in `src/client/types.ts`**, not in `lookupReply.ts`, and add four the brief does not name: `LabMiss` (the Lab's own "no saved reply" state, outside the route states and with no class), `LookupOutcome`, `NonAnswer`, and `CityName.city`, the city's own name for the live count sentence (the credits keep the utility's name).
11. **Extra modules.** `dayText.ts` prints a record day as "MMM d, yyyy" with no time zone shift. `app/lab/tokens.ts` reads the colour tokens out of `globals.css` for the Lab sheet, so the Lab never holds a second copy of them. `test/helpers/` holds `answerArb.ts`, `stateArb.ts`, `liveFixtures.ts` and `seeded.ts`.
12. **The reply parser is strict.** Unknown extra keys give `unreadable`. Retry-After counts only as 1 to 9 plain digits. A timeout that lands while the body is being read is `offline`, not `unreadable`. `parseCountBody`, `parseCitiesBody`, `readAsOf` and `readRetryAfter` are exported, so the Lab reads saved bodies through the same checks as the network.
13. **Answer view fields beyond the brief.** The view carries the source link's target and rel, the record date label, the two segment classes and the ghost, so the panel and the camera read one object. A non-lead answer whose date could not be read says "The utility's record says non-lead. The record's date could not be read just now." (a third case beside "date given" and "no date published").
14. **Copy the brief leaves open.** Singular forms: "Wait about 1 second" and "1 water utility". `confirm-address` and `more-than-one-address` have no body paragraph (the choices are the body), except the cut-short line. The Lab miss reads "No saved reply for this request." with the body "The Lab only replays replies saved from the live site." In the live count, the basis "record date" reads "RECORD DATE {day}", because "RECORD {basis}" would print "RECORD RECORD DATE".
15. **Privacy scan allowances.** The entry list, the live proof script and the saved replies may hold the fourteen entry addresses, with the spellings the Census gave back. `src` and `app` may hold only the three chips. SVG path data is not read as an address. Prose may carry an entry followed by more words only when the entry ends in a street type.
16. **Scene extras.** `#fx-utility` and `#fx-home` copy the two segments with no `pathLength`, so the galvanized second stroke, the reduced-motion unknown dash and the rust flakes are measured in world units. The scene and the ghost canvas stay hidden until the page hydrates, so a phone never shows the desktop framing from the server render, and the scene's load motion starts when it first shows.
17. **Camera details.** At the answer start the camera swaps `xMidYMax` for `xMidYMid` using the visible rectangle of the current framing (`visibleRect`), so the picture does not jump. It keeps its inline styles in the answer view (heights in svh) and owns `data-camera` on the root. Home loads `camera.ts` and Lenis with dynamic imports inside effects, so GSAP and Lenis stay out of the first-load script, and the camera receives the ghost loader from Home. A non-answer pauses the pulse and dims the pulse light to 0.06; the pipe body stays.
18. **Class word size.** On desktop the class word is sized by its column and its letter count, because GALVANIZED, NON-LEAD and UNKNOWN at 11vw overflow five columns. On small screens 72px is the largest size, not a fixed one, for the same reason.
19. **Ghost drawing.** The 40 burst wisps start faster than hem wisps (vx times 3, vy times 2.2), so the burst reads as a puff. The glow's `shadowBlur` is multiplied by the canvas pixel ratio, because canvas shadows ignore the transform. Flakes share one field, stepped once per frame at 30 per second per galvanized segment.
20. **Accessibility details.** The status line's live region is always in the page and the line is inserted at 2 seconds, so it is announced. The live count's final value is in screen-reader text while the number counts up, and the strip waits for the cities list so the city name never changes after the number shows. A side card's second line has a real space before it, so it is read as two words.
21. **Lab details.** The frame query's delay must be exactly 400, 3000 or 12000. An answer file with no readable class is listed under "Other states", so the rail never shows a class a file does not hold. Home takes an `onControls` prop, so the Lab frame types into the real form through the reducer, not through the DOM, and the Lab pages are split into `LabShell.tsx`, `TypeSheet.tsx` and `FrameDriver.tsx`.
22. **Tuned in the Lab (4 December 2026).** The small answer framing moved from `640 440 680 480` to `560 440 680 480`: at 375 by 812 the old one cut "WHERE OWNERSHIP CHANGES" at the left edge and showed almost none of the utility's side. The class word's 0.58em per letter is a little over the widest average measured in Big Shoulders 900 (UNKNOWN, 0.557em). On desktop the brief's text column is 934px tall at 1440 wide and 983px at 1920, taller than a laptop window, so its privacy note and chips sat on the water main and the utility-side label, and the live count covered the "WATER MAIN" label. The column now has a 220px bottom padding, a band where the pipe and its labels show with no text over them, and the desktop idle framing moved from `0 0 1600 1000` to `0 0 1520 1050`, deeper so the band clears the count and centred a little left so the water main stays in view. Measured clearances (text to first label, text to pipe, lowest label to the count), in px: 1280x720 54, 95, 50; 1440x820 39, 80, 61; 1536x730 32, 75, 64; 1920x960 24, 67, 70; 2560x1300 125, 13, 125. Under about 1366 wide the "WATER MAIN" label touches the left edge. The return's target height on desktop is the saved hero height, not the window's, because the hero is now taller than the window.
23. **Return and failure paths.** "Look up another address" jumps the page to the top before the return, as the answer does on arrival, because the button sits at the foot of the answer and the camera's return would otherwise play off-screen. If the camera code fails to load, the answer panel is shown at once and the class word takes focus, so a failed download costs the motion and never the answer.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system, essentially a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Segment class rule and ghost visibility

For all answer bodies, the utility segment's class equals `utilitySide.class` when `utilitySide` is an object with a non-null `class`, and equals the answer's `class` otherwise; the home segment's class follows the same rule against `homeSide`; and the ghost shows if and only if the utility segment's class or the home segment's class is `lead`.

**Validates: Requirements 13.2, 13.3, 13.4, 13.22**

### Property 2: Ghost emitter choice

For all answer bodies, the ghost's emitter is the meter point `(1014, 740)` when the home segment's class is `lead`, and the curb stop `(820, 770)` otherwise.

**Validates: Requirements 13.5**

### Property 3: Blank and quoted raw values

For all generated part rows, a raw value of `null` or the empty string produces the text `"(blank in the record)"`, and any other raw value produces that value inside quotes, unchanged.

**Validates: Requirements 13.16**

### Property 4: Non-lead statement depends only on date presence

For all answer bodies with class `non-lead`, the statement equals `"The utility's record says non-lead, as of {MMM d, yyyy}."` when a record date is present, and equals `"The utility's record says non-lead. The utility publishes no date for this record."` when it is absent, and never produces any other statement for this class.

**Validates: Requirements 13.9, 13.10**

### Property 5: Records line threshold

For all answer bodies, the records line is present and equal to `"The utility lists {n} records at this address. Aavi shows the most serious one."` when `recordCount > 1`, and absent when `recordCount` is 1 or less.

**Validates: Requirements 13.11**

### Property 6: Side classification labels

For all side results, a `side.class` that is a set `Class` produces that class's word in the side card; `side.class === null` on an object side produces `"NOT CLASSIFIED"` and the matching note; the literal `"not-published"` side produces `"NOT PUBLISHED"` and its note.

**Validates: Requirements 13.13, 13.14, 13.15**

### Property 7: No banned word in generated text

For all answer bodies and for all non-answer states with all context shapes, no string produced by `answerModel.ts` or `stateCopy.ts` contains any Banned_Word (`"safe"`, `"no lead"`, `"lead-free"`, `"clean"`, `"seamless"`, `"robust"`, `"leverage"`, `"unlock"`, `"empower"`, or an em-dash character), matched case-insensitively for the word list.

**Validates: Requirements 13.21, 14.18**

### Property 8: State copy totality and no default class

For all ten Route_States other than `answer` and all three Client_States, `stateCopy.ts` returns exactly one `{ title, body }` pair, and no returned value carries any field named `class` or any `Class` value.

**Validates: Requirements 14.1, 14.17**

### Property 9: Retry-after wording

For all `refused` states with reason `too-many-requests`, the body equals `"Wait about {n} seconds and try again."` when `retryAfterSeconds` is a positive integer `n`, and equals `"Wait a minute and try again."` when `retryAfterSeconds` is `null`.

**Validates: Requirements 14.3**

### Property 10: Reply parser totality and shape rejection

For all values that are either a real Fixture body or a structurally mutated copy of one (a field renamed, removed, retyped, or a `sourceUrl` rewritten to not start with `https://`), `parseLookupReply` returns the state the unmutated Fixture names when unmutated, and returns `unreadable` whenever the shape does not match any of the ten Route_States, `refused`, or a valid `sourceUrl`.

**Validates: Requirements 12.4, 12.6, 12.9, 12.10**

### Property 11: retryAfterSeconds normalization

For all `Retry-After` header values, `parseLookupReply` returns a whole number of 1 or more when the header parses to a positive integer, and `null` for every other header value (absent, zero, negative, or non-numeric).

**Validates: Requirements 12.5**

### Property 12: clientKey development fallback

For all requests where `ipAddress()` gives no address, `clientKey` returns `'dev-local'` when `process.env.NODE_ENV` is exactly `'development'`, and returns `null` for every other `NODE_ENV` value; and for all requests where `ipAddress()` gives an address, `clientKey` returns that address's key regardless of `NODE_ENV`.

**Validates: Requirements 2.1, 2.2, 2.3**

### Property 13: Wisp and flake population caps

For all sequences of simulated animation frames with any emission rate and any starting population, the number of live wisps never exceeds 400 (180 on a Phone viewport) and the number of live rust flakes never exceeds 120, and every particle whose age has reached its assigned lifetime is absent from the next frame's population.

**Validates: Requirements 16.12, 16.14, 16.16, 16.17**

### Property 14: Contrast ratio symmetry and known values

For all colour pairs, `contrastRatio(a, b) === contrastRatio(b, a)`, the ratio is always 1 when `a === b`, and for the fixed token pairs in the contrast table below, the computed ratio matches the value recorded in that table to two decimal places.

**Validates: Requirements 17.4, 17.5**

### Property 15: Camera plan ordering and reduced-motion collapse

For all values of Reduced_Motion, `buildCameraPlan` returns steps whose start times are non-decreasing and whose `[start, start + duration]` windows match the brief's timing for the active class's effect; under Reduced_Motion the plan collapses to the single 200 ms crossfade step with no repeating step.

**Validates: Requirements 15.1, 15.3, 15.4, 15.5, 15.8, 15.9, 15.10, 15.11, 15.13**

### Redundancy check across properties

Properties 1 and 2 both read the segment/emitter rule from the same answer shape; they stay separate because Property 1 is about classification and ghost visibility (a boolean), while Property 2 is about a position choice that only applies once Property 1 says the ghost shows, so one does not subsume the other, but the test implementation shares one generator for answer bodies. Property 6 absorbs what would otherwise be three separate properties (one per side-class case) since they are three branches of one rule over the same input type. Property 10 absorbs the separate "fixtures parse to their named state" and "mutated shapes give unreadable" cases from Requirement 12.9 and 12.10 into one property with a generator that sometimes mutates and sometimes does not, because both are instances of "the parser's output is fully determined by the shape of its input."

## Contrast table

Ratios computed with the sRGB relative-luminance formula (WCAG 2.x), `contrastRatio(fg, bg) = (L1 + 0.05) / (L2 + 0.05)` where `L1` is the lighter colour's luminance. Minimum required is 4.5:1 for body text; UI text at 18px/700 weight such as the primary button label is held to the same 4.5:1 bar here rather than the lower 3:1 large-text allowance, to keep one rule for every pair. Backgrounds that are a translucent layer over the Scene (the input, the state card, the billing-strip scrim) are composited against the Scene's `#sky` gradient top colour `#0C1424`, which is the darkest realistic backdrop and therefore the worst case for contrast. Every text pair in the table passes at 4.5:1 or more, with no exception.

| Text / foreground | Background | Ratio | Pass (>= 4.5) |
|---|---|---|---|
| ink `#F2F5F8` | night-0 `#05070B` | 18.42 | yes |
| ink-2 `#C5CEDA` | night-0 `#05070B` | 12.69 | yes |
| ink-3 `#8A97AB` | night-0 `#05070B` | 6.81 | yes |
| aavi `#7FF3E1` | night-0 `#05070B` | 15.18 | yes |
| ink `#F2F5F8` | night-1 `#0A0F18` | 17.54 | yes |
| ink-2 `#C5CEDA` | night-1 `#0A0F18` | 12.07 | yes |
| ink-3 `#8A97AB` | night-1 `#0A0F18` | 6.48 | yes |
| ink `#F2F5F8` | night-2 `#111927` | 16.10 | yes |
| ink-2 `#C5CEDA` | night-2 `#111927` | 11.08 | yes |
| ink-3 `#8A97AB` | night-2 `#111927` | 5.95 | yes |
| lead `#FF4766` (class word) | night-0 `#05070B` | 6.09 | yes |
| lead `#FF4766` | night-1 `#0A0F18` | 5.80 | yes |
| lead `#FF4766` | night-2 `#111927` | 5.32 | yes |
| grr `#FF9F43` | night-0 `#05070B` | 9.88 | yes |
| grr `#FF9F43` | night-1 `#0A0F18` | 9.40 | yes |
| grr `#FF9F43` | night-2 `#111927` | 8.63 | yes |
| unknown `#B8A4FF` | night-0 `#05070B` | 9.40 | yes |
| unknown `#B8A4FF` | night-1 `#0A0F18` | 8.95 | yes |
| unknown `#B8A4FF` | night-2 `#111927` | 8.21 | yes |
| nonlead `#A9BCCB` | night-0 `#05070B` | 10.31 | yes |
| nonlead `#A9BCCB` | night-1 `#0A0F18` | 9.82 | yes |
| nonlead `#A9BCCB` | night-2 `#111927` | 9.01 | yes |
| aavi-ink `#04110F` (button text) | aavi `#7FF3E1` (button, rest) | 14.47 | yes |
| aavi-ink `#04110F` | `#A6F8EC` (button, hover) | 15.80 | yes |
| aavi-ink `#04110F` | `#6BE3D1` (button, active) | 12.39 | yes |
| ink-2 `#C5CEDA` | `#2A3547` (button, disabled and busy) | 7.78 | yes |
| aavi `#7FF3E1` (secondary button, hover text) | night-1 `#0A0F18` | 14.45 | yes |
| ink-3 `#8A97AB` | `#0C1424` (sky top, worst-case scene backdrop) | 6.22 | yes |
| ink `#F2F5F8` | input background `#0B101B` (night-1 at 72% over sky) | 17.38 | yes |
| ink-3 `#8A97AB` (placeholder) | input background `#0B101B` | 6.43 | yes |
| ink `#F2F5F8` | state card background `#0A101A` (night-1 at 86% over sky) | 17.42 | yes |
| ink-2 `#C5CEDA` | state card background `#0A101A` | 11.99 | yes |
| ink-3 `#8A97AB` | state card background `#0A101A` | 6.44 | yes |
| aavi `#7FF3E1` (choice button hover text) | state card background `#0A101A` | 14.35 | yes |
| ink-2 `#C5CEDA` | billing-strip scrim `#06080D` (night-0 at 92% over sky) | 12.61 | yes |
| ink-3 `#8A97AB` | billing-strip scrim `#06080D` | 6.77 | yes |
| unknown `#B8A4FF` (live-count percentage) | billing-strip scrim `#06080D` | 9.34 | yes |
| lead `#FF4766` (empty-submit note) | night-0 `#05070B` | 6.09 | yes |
| lead `#FF4766` (empty-submit note) | sky top `#0C1424` | 5.56 | yes |

The disabled and busy button keeps the background `#2A3547` and uses ink-2 text. The busy button shows "Looking up" and people read it, so its text must pass. ink-2 on `#2A3547` is 7.78:1.

Non-text contrast (borders, decorative strokes) is checked against the 3:1 non-text minimum where it matters for a boundary a visitor must perceive: the `rule` border `#223047` on night-0 is 1.52:1, below 3:1, but `rule` is used only as a 1px decorative hairline alongside a background-colour change (card vs. page) that itself carries the boundary, never as the sole signal of an interactive edge, so it is not held to the 3:1 bar.

## Error Handling

- **Network and timeout**: `lookup.ts` wraps its `fetch` in an `AbortController` that fires at 35 seconds (Requirement 12.2). Any thrown error, including the abort, becomes the Client_State `offline`. No partial reply is ever surfaced.
- **Malformed reply shape**: `parseLookupReply` is total. Anything it does not recognize, including a non-`https://` `sourceUrl` on an `answer`, becomes `unreadable` rather than throwing. This satisfies safety rule C3 (every failure is a named non-answer with no class in it): `unreadable` carries no `class` field.
- **Rate limiting**: a non-2xx status becomes `refused` with a reason and a normalized `retryAfterSeconds`. `stateCopy.ts` has no fallback branch that invents a reason; an unrecognized reason still renders through the "any other reason" case in Requirement 14.4, which names a fixed title and body, not a guess.
- **Lab fixture miss**: `createLabSource` never invents a reply. A request with no matching Fixture returns a Lab-only sentinel reply whose rendered text is exactly "No saved reply for this request." (Requirement 18.13), kept structurally separate from the ten real Route_States so it can never be mistaken for one in a test.
- **Cities/count fetch failure on the live page**: `LiveCount` and `Credits` each handle their own fetch failure locally (Requirements 10.10, 10.14); one failing does not block the other, and neither failure blocks the lookup form.
- **Checkpoint-time build and test failures**: reported verbatim per Requirement 19, not summarized away.

## Testing Strategy

**Unit tests** (vitest) cover specific examples and edge cases:
- `clientKey.test.ts`: the three `NODE_ENV` values with no address, and development with an address (Requirement 2.5).
- `lookupReply` fixture tests: every file in `test/fixtures/live` parses to the state its body names (Requirement 12.9).
- `answerModel` fixture tests: Akron gives utility `non-lead` and home `unknown`; the Detroit store gives `lead`/`lead` from the whole-line fallback; the DC building has a blank raw value (Requirement 13.23).
- `stateCopy` example tests: each of the thirteen states (ten Route_States minus `answer`, plus `refused`, `unreadable`, `offline`) maps to its exact title and body string from brief item 11.
- `ghost.ts` integration-style tests with a seeded random: blink interval bounds, rise timing, and the emitter choice, run against a minimal stub `getScreenCTM`.
- Lab production-guard tests: both `/lab` and `/lab/frame` call `notFound()` when `NODE_ENV` is `'production'` (Requirement 18.2).
- `save-fixtures.mjs` tests: origin validation (refuses non-`https://`), 429 retry-once behavior, and the `-confirmed` double-save, run against a mocked fetch (an oracle distinct from the script).
- Privacy scan test: the allowlist from brief item 3, scanning `src`, `app`, `scripts` and `test/fixtures` with a copy (not an import) of the address-shape regex from `packages/sources/test/helpers/privacyScan.ts`.
- Contrast table test: each pair in the table above is asserted against its recorded ratio via `contrast.ts`, and every pair is asserted to be 4.5:1 or more, with no exception, so a future colour change that fails is caught.

**Property tests** (fast-check, minimum 100 runs each, tagged with the format `Feature: site-hero, Property {n}: {property text}`) implement the fifteen properties above. Each test's oracle is a hand-written reference distinct from the function under test:

| Property | Oracle |
|---|---|
| 1, 2 | A reference implementation of the segment/emitter rule written directly from the requirement text in the test file, not by calling `answerModel.ts` internals. |
| 3 | A reference quoting function (`raw == null || raw === '' ? '(blank in the record)' : '"' + raw + '"'`). |
| 4, 5 | Reference string templates built from the same generated input, compared to the model's output. |
| 6 | A reference three-way branch mirroring Requirement 13.13 to 13.15, independent of the model's internal side-handling code path. |
| 7 | A fixed-string scanner (`includes`/regex) applied to every generated string, independent of how the string was built. |
| 8 | A check that the returned object's keys are exactly `{ title, body }` and that `JSON.stringify` contains no `"class"` key, run against the full enumerated state list rather than a sample. |
| 9 | A reference template string keyed only on whether `retryAfterSeconds` is `null`. |
| 10 | A mutation oracle: a shape-mutator independent of the parser decides whether a given mutated object still matches any known schema; the test asserts the parser's `unreadable` output agrees with the mutator's independent "still valid" boolean. |
| 11 | A reference `parseInt`-based normalizer applied to the same generated header string. |
| 12 | A reference three-branch function over `(hasAddress, nodeEnv)` written independently of `clientKey.ts`. |
| 13 | A reference population simulator that applies the stated emission rate and lifetime rule with plain arithmetic, not by calling the module's internal frame-stepping function. |
| 14 | The mathematical WCAG formula recomputed directly from hex strings in the test, not via `contrast.ts`. |
| 15 | A reference timeline built from the brief's written times (section 12 of the brief), compared to the plan's step list. |

**Why PBT applies here**: the pure modules above are deterministic functions over a large structured input space (answer bodies with four classes and many side/part combinations, arbitrary strings for the banned-word scan, arbitrary colour pairs, arbitrary particle-frame sequences). Each has a universal property that should hold for every input in that space, which is exactly what PBT is for. The DOM-touching files (`Scene.tsx`, `Home.tsx`, `camera.ts`'s GSAP calls, `AnswerPanel.tsx`, `StateCard.tsx`) are not property-tested; they are covered by the unit and integration tests above, because their correctness is about wiring and rendering, not about a universal input/output rule.

## Brief values (binding)

These fifteen items are the values this spec was written from. Every number, colour, time and line of copy in them is binding. Where `requirements.md` or `tasks.md` says "item N of the brief" or "brief item N", it means item N of this section.

Where `requirements.md` already differs from these items (the busy and disabled button text in ink-2, and Big_Shoulders loaded as the variable font with axes opsz), `requirements.md` wins.

No address is written here except the two Detroit demo addresses already in `requirements.md`. The addresses the fixture saver sends and the three chips live in `apps/web/scripts/fixture-entries.json`.

1. Stack.
   - Add, pinned to exact versions (no ^ or ~): tailwindcss and @tailwindcss/postcss (v4), motion, gsap and lenis, each the latest stable on npm today. Record each version in design.md.
   - Tailwind v4 is wired through postcss.config.mjs and `@import "tailwindcss"` in globals.css, with the tokens in an `@theme` block (item 4).
   - Fonts come through next/font/google with display swap and CSS variables:
     - Big Shoulders Display at weights 700, 800 and 900 (--font-display). If next/font/google has no Big_Shoulders_Display export, use Big_Shoulders and record that.
     - Public Sans at 400, 500, 600 and 700 (--font-body).
     - IBM Plex Mono at 400 and 500 (--font-mono).
   - next.config.ts keeps poweredByHeader false and adds `distDir: process.env.NEXT_DIST_DIR || '.next'`, so a verification build never touches the dev server's folder.

2. A local key for next dev only. In src/clientKey.ts, when ipAddress() gives no address and process.env.NODE_ENV is exactly 'development', return 'dev-local'. Every other case is unchanged: no address under 'production' or 'test' still returns null.
   Tests:
   - the three NODE_ENV values with no address give 'dev-local' only for development;
   - development with an address returns that address's key, as before.
   Add one line to design.md: under next dev every visitor shares one limiter key, which is fine for one developer.

3. Saved live replies (fixtures). Write apps/web/scripts/save-fixtures.mjs.
   - Usage: `node apps/web/scripts/save-fixtures.mjs [origin]`. The origin defaults to https://aavi.vercel.app, and the script refuses any origin that is not https.
   - It reads its entries from apps/web/scripts/fixture-entries.json and POSTs /api/lookup for each one in order, waiting 7 seconds between calls (the live site allows 10 lookups a minute per caller). It sends no Origin header.
   - On a 429 it waits the Retry-After seconds once and retries once.
   - When a reply is confirm-address or more-than-one-address, it saves that reply, then posts again with confirm set to choices[0] and saves the second reply under the name plus "-confirmed".
   - It also GETs /api/count and /api/cities.
   - Each file is apps/web/test/fixtures/live/<name>.json and holds { savedAt, request: { method, path, address?, confirm? }, status, retryAfter?, body }. It saves no other header.
   - It prints one line per file: name, status, state.
   Entries, in this order (name; building). Each address is in fixture-entries.json and never in a spec file:
   - lead-detroit-store; a city-owned store
   - unknown-detroit-library; a library parcel
   - unknown-detroit-caymc; the city's municipal center
   - unknown-buffalo-cityhall; Buffalo City Hall
   - split-akron-cityhall; Akron City Hall
   - stlouis-cityhall; St. Louis City Hall
   - nonlead-norfolk-cityhall; Norfolk City Hall
   - nonlead-dc-wilson; the city's government building
   - nonlead-philadelphia-msb; the city's municipal services building
   - nomatch-denver-cityhall; the Denver City and County Building
   - sf-cityhall; San Francisco City Hall
   - notfound-detroit; an address that does not exist
   - galvanized-detroit-alumni-house; Tierney Alumni House, Wayne State University
   - more-than-one-philadelphia-carpenter; two School District of Philadelphia schools, one on Carpenter Ln and one on Carpenter St
   Run the script once as a task and commit nothing (the head chef commits).
   Add a privacy test that does three things:
   - It scans apps/web/src, apps/web/app, apps/web/scripts and apps/web/test/fixtures with the same address shape as packages/sources/test/helpers/privacyScan.ts, copied, not imported.
   - It fails on any house number and street that are not in an allowlist written in the test. The allowlist holds the fourteen entry addresses with their building names, the three chip forms, plus the ZIP-less example forms used in the UI.
   - It asserts that the entry addresses in fixture-entries.json equal the entry addresses in the allowlist, so neither can change alone.
4. Design tokens (globals.css @theme). Never use a colour outside these.
   - night-0 #05070B (page)
   - night-1 #0A0F18 (street, cards)
   - night-2 #111927 (raised)
   - rule #223047 (borders)
   - ink #F2F5F8
   - ink-2 #C5CEDA
   - ink-3 #8A97AB
   - aavi #7FF3E1 (the one accent: water, glow, the ghost, the primary button)
   - aavi-ink #04110F (text on aavi)
   - Status family, used only for a class and never as decoration:
     - lead #FF4766
     - grr #FF9F43
     - unknown #B8A4FF
     - nonlead #A9BCCB
   - ease-poster cubic-bezier(0.16, 1, 0.3, 1).
   - Body background night-0, text ink-2, selection aavi at 30 percent.
   - Radius 8px for buttons, inputs and cards, never pills.
   Type scale (desktop, then under 640px):
   - display-hero: Big Shoulders 900, uppercase, clamp(3.25rem, 8.4vw, 8.75rem), line-height 0.86, tracking -0.005em.
   - display-class: Big Shoulders 900, uppercase, clamp(4.5rem, 11vw, 10rem), line-height 0.85.
   - display-number: Big Shoulders 800, clamp(4rem, 7vw, 6.5rem), line-height 0.9.
   - title: Public Sans 600, 22px/1.3 (20px).
   - lead-in: Public Sans 400, 20px/1.5 (17px).
   - body: Public Sans 400, 16px/1.6.
   - note: Public Sans 400, 15px/1.5.
   - label: IBM Plex Mono 500, 12px/1.4, tracking 0.16em, uppercase.
   - record: IBM Plex Mono 400, 15px/1.5. Matched addresses use 17px.
   - credits: Big Shoulders 600, 13px/1.3, tracking 0.08em, uppercase.

5. The motif: a valve mark, the bowtie that plumbing drawings use for a valve.
   - src/ui/Motif.tsx is an SVG with viewBox 0 0 24 14 and path "M1 1 L12 7 L1 13 Z M23 1 L12 7 L23 13 Z" in currentColor. It is aria-hidden.
   - It is used as the wordmark mark, the separator in the metadata row and the credits, the curb stop in the scene, the middle of the two-sides row in the answer, the bullet before the notice, and the chips' leading mark.
   - app/icon.svg: 32x32, a night-0 rounded rect (rx 7) with the mark in aavi, 20x12, centred.

6. The scene (src/ui/Scene.tsx). An inline SVG drawn in code, aria-hidden.
   The world spans x -200 to 1800 and y -600 to 1400, so no framing ever shows an edge. Coordinates are world units. Layers, back to front, each a <g> with this id:
   - #sky: a rect over the whole world, linear gradient from #05070B at y -600 to #0C1424 at y 640.
   - #stars: 24 dots, placed by a seeded generator (mulberry32, seed 7) in x -200..1800 and y -500..380, r 0.8 to 1.6, opacity 0.15 to 0.45. Six of them twinkle (opacity to 0.1 and back, 3 to 6 s each, ease-in-out, infinite).
   - #backlight: a circle at (1130, 380), r 520, radial gradient from aavi at opacity 0.12 to 0.
   - #skyline: flat-roof blocks, each 140 wide, from x -200, base y 640, heights in order 70, 110, 85, 140, 95, 60, 120, 100, 75, 130, 90, 65, 115, 80, fill #0B1220.
     Plus a water tower, fill #0E1628:
     - tank rect (262, 420, 68, 52) rx 6;
     - roof polygon (256,420) (296,394) (336,420);
     - legs from (268,472) to (258,640) and from (324,472) to (334,640), stroke 4;
     - one cross brace.
   - #ground:
     - street rect x -200..760, y 640..664, #0A0F18;
     - sidewalk x 760..900, y 634..664, #151E2B;
     - lawn x 900..1800, y 640..664, #0B1411.
   - #house:
     - body rect (960, 430, 320, 210), fill #0D1420, stroke #1C2738 1.5;
     - roof polygon (940,430) (1120,318) (1300,430), fill #0A1019, stroke #1C2738;
     - chimney (1210, 345, 26, 55);
     - ground windows (1000,520,56,64) and (1184,520,56,64), fill #0A1019, stroke #1C2738;
     - the upstairs window #win-up (1094,452,52,46), filled aavi at opacity 0, lit to 0.22 on load;
     - door (1108,560,40,80), #111A28;
     - step (1096,636,64,4), #1C2738.
   - #soil: rect x -200..1800, y 664..1400, #070A10, with a hatch pattern (14x14 tile, one line from 0,14 to 14,0, white at opacity 0.035).
   - #basement: rect (960, 664, 320, 140), fill #080C13, stroke #1C2738, dashed 4 4. The meter is a rect (1000, 730, 28, 20), stroke ink-3 1.5, no fill.
   - #property-line: a dashed vertical at x 820 from y 600 to 980, white at opacity 0.15.
   - #curb-box: a dashed thin line from (820,770) up to (820,640).
   - #main: circle (300, 800), r 38, fill #0A0F18, stroke #2A3547 3; an inner circle r 30 in aavi at opacity 0.15.
   - #pipe: the two segments as the pipe body, stroke #1A2433, width 10, round caps, each with pathLength="1000":
     - #seg-utility "M 338 800 C 430 800 450 770 540 770 L 820 770"
     - #seg-home "M 820 770 L 900 770 C 935 770 940 740 975 740 L 1030 740 L 1030 600"
     - A tap glyph "M1030 600 L1030 590 L1046 590 L1046 596", stroke ink-3 2.
   - #pulse: one path joining both, "M 338 800 C 430 800 450 770 540 770 L 900 770 C 935 770 940 740 975 740 L 1030 740 L 1030 600", with pathLength 1000, stroke aavi, width 6, dasharray "28 1000", opacity 0.7, and a glow filter (feGaussianBlur 4 merged with the source).
   - #overlay-utility and #overlay-home: copies of the segment paths, width 8, with pathLength 1000 and no stroke until an answer. #glow-utility and #glow-home are the same paths at width 16 with feGaussianBlur 7.
   - #curb-stop: the motif at (820, 770), 28x16, fill ink.
   - Labels, in label type, fill ink-3:
     - "WATER MAIN" centred under the main at y 862;
     - "UTILITY SIDE" centred above the utility segment at (600, 745);
     - "HOME SIDE" above the home segment at (900, 728);
     - "CURB STOP" at (820, 812), with a second line "WHERE OWNERSHIP CHANGES" at y 830.
   Framings, as viewBox strings, with preserveAspectRatio "xMidYMax slice" for the desktop idle framing and "xMidYMid slice" for the rest. These are starting values. The lab is where they get tuned.
   - desktop idle (1024px and up), scene full-bleed behind the hero at 100svh: "0 0 1520 1050"
   - small idle (under 1024px), scene block under the text, 360px tall from 640px up and 300px under 640px: "520 470 860 470"
   - desktop answer, scene 62svh tall: "200 450 1160 470"
   - small answer, scene 48svh tall: "560 440 680 480"
   Grain (src/ui/Grain.tsx): a fixed full-viewport layer over everything, pointer-events none. It uses an SVG feTurbulence noise (baseFrequency 0.9, numOctaves 2) as a data-URI background at opacity 0.07, mix-blend-mode overlay. It jitters its background position every 120 ms (steps(1)). The jitter is static under reduced motion.

7. The first screen (app/page.tsx renders src/ui/Home.tsx).
   Desktop, 1024px and up: the scene fills 100svh behind everything.
   - Header: absolute top, 72px tall, padding-x 80.
     - Left: the wordmark, the motif 20x12 in aavi, a 10px gap, then "AAVI" in Big Shoulders 800 22px, tracking 0.1em, ink.
     - Right, in label type, ink-3: "AH-VEE", motif, "TAMIL FOR GHOST, AND FOR STEAM".
     - No nav links yet: each page's own spec adds its link.
   - Text column: left, x from 80px, max-width 640px, top 148px.
     - Metadata row (label type, ink-3, the motif between items): "YOUR UTILITY'S OWN RECORD", "READ LIVE", "FREE", "NOTHING SAVED"
     - Headline (display-hero, ink), three lines: "IS THERE LEAD" / "IN THE PIPE" / "TO YOUR HOME?". The word "LEAD" is outline text: fill transparent, -webkit-text-stroke 2px ink.
     - Lead-in (lead-in type, ink-2, max-width 34ch, margin-top 28): "Type your address. Aavi reads your water utility's own public record and shows you what it says about the pipe that carries water from the street into your home."
     - The form (margin-top 32):
       - A visually hidden label: "Your street address".
       - Input: 64px tall, 520px wide, background rgba(10,15,24,0.72) with backdrop-blur 12px, 1px border rule, radius 8, padding-x 20, body font 18px, ink. Placeholder "Street address, city, state". autocomplete "street-address", enterkeyhint "search", maxLength 200.
       - Button, joined to the right with an 8px gap: "Look it up", aavi background, aavi-ink text, Public Sans 700 17px, 64px tall, padding-x 28, radius 8.
     - Examples (margin-top 18): the note "Or try a public building:" (note type, ink-3), then three chip buttons. Each chip is 40px tall, padding-x 14, 1px border rule, radius 8, record type 14px, ink-2, with a leading motif 12x7 in ink-3. Shown text, then the address it submits:
       - The three chips, in this order (the Detroit store, the Detroit library, Norfolk City Hall), are listed under "chips" in apps/web/scripts/fixture-entries.json, each with its shown text, the address it submits and its aria-label. Home.tsx writes them as literals, and a test asserts they equal that list.
       A chip puts its full address in the input, then submits.
     - Privacy note (note type, ink-3, margin-top 14): "Your address goes to the US Census and to your utility's record to look it up. Aavi never saves it."
   - The billing strip: absolute bottom, padding 0 80 40, over a scrim, a linear gradient from night-0 at 0.92 at the bottom to transparent 30svh up.
     - Left, the live count (src/ui/LiveCount.tsx): GET /api/count and GET /api/cities. The city's name comes from the cities entry whose key equals count.source, else count.name.
       - The number is display-number in unknown colour: round(counts.unknown / total * 100) followed by "%".
       - Beside it, max-width 30ch, body type, ink-2: "of {city}'s {total} service lines are unknown in the utility's own record, and {lead} are lead." Numbers use en-US grouping.
       - Under it, in label type, ink-3: "READ LIVE FROM {count.name} AT {askedAt as h:mm a in the visitor's time zone}". If askedAt is not today, add the date "MMM d".
       - Then the record date:
         - asOf "date not published": "THE UTILITY PUBLISHES NO DATE FOR ITS RECORD"
         - asOf "date unavailable": "THE RECORD'S DATE COULD NOT BE READ"
         - asOf {date, basis}: "RECORD {basis in capitals} {date as MMM d, yyyy}"
       - While loading: the label "READING THE LATEST COUNT" with the number area empty.
       - On failure: the note "The live count is not available right now." The number is hidden.
       - On load, the number counts up from 0 over 1200 ms, ease-out. There is no count-up under reduced motion.
     - Right, the credits (src/ui/Credits.tsx), max-width 520, right-aligned, credits type, ink-3: "RECORDS FROM", then every cities[].name, with the motif (8x5) between names. It is hidden on failure. Nothing in the strip is hardcoded data.
   Under 1024px, stacked, with nothing over the scene:
   - The header is 56px tall, padding-x 20. The right label is shown from 640px up and hidden under 640px.
   - The text block has padding 20 and top 88.
   - The metadata row wraps.
   - The input and the button are full width, 56px tall, with a 10px gap.
   - The chips are one row that scrolls sideways, with scroll-snap.
   - Then the scene block (item 6, small idle).
   - Then the live count (number at display-number), padding 24 20.
   - Then the credits, left-aligned.

8. Motion on load (motion allowed):
   - #sky and #skyline fade in over 600 ms, ease-out.
   - The metadata row fades in over 500 ms, starting at 100 ms.
   - Each headline line rises y 40 to 0 and opacity 0 to 1 over 900 ms, ease-poster, staggered 90 ms, starting at 150 ms.
   - The lead-in: y 16 to 0 and a fade, 700 ms, at 450 ms.
   - The form: y 16 to 0 and a fade, 600 ms, at 600 ms.
   - The chips: a fade, staggered 60 ms, from 750 ms.
   - #win-up switches on at 1100 ms: 0 to 0.22, off, then on, in 120 ms steps.
   - The pulse starts at 1300 ms: dashoffset from 1028 to 0 over 3600 ms, linear, infinite.
   Lenis runs on the page (lerp 0.1), and is off under reduced motion. Under reduced motion everything appears at once with a 200 ms fade, the pulse does not run, and the stars do not twinkle.
   Hover and focus, each over 160 ms, ease-out:
   - The primary button: background #A6F8EC, translateY(-1px), box-shadow 0 0 0 4px rgba(127,243,225,0.18). Active: back to translateY(0), background #6BE3D1. Disabled: background #2A3547, text ink-3.
   - The input on focus: border aavi, box-shadow 0 0 0 4px rgba(127,243,225,0.15).
   - The chips: border aavi, text ink, the leading motif rotates 90 degrees over 200 ms.
   - Links: an underline draws from the left (background-size 0 to 100%, 220 ms), and a trailing arrow "↗" moves 2px up and right.
   - Every focus-visible gets a 2px aavi outline with a 3px offset.

9. The lookup (src/client/lookup.ts, src/client/lookupReply.ts).
   - POST /api/lookup with a JSON body of { address } or { address, confirm }, where confirm is the exact choice text, and content-type application/json.
   - An AbortController ends the call at 35 s.
   - Never put the address in the URL, in storage, or in any log.
   - parseLookupReply(status, retryAfterHeader, json) returns one of:
     - the ten route states, with the shapes in route.ts toBody;
     - refused, with its reason and retryAfterSeconds (a whole number of 1 or more, from the header, or null);
     - unreadable, for any other shape. That includes a sourceUrl that does not start with "https://".
   - A network error or timeout is the client state offline.
   - Every text from a reply is rendered as React text, never as HTML.
   Tests: every file in test/fixtures/live parses to the state its body names; mutated shapes give unreadable; a non-https sourceUrl gives unreadable.
   While the call runs:
   - The button reads "Looking up" and is disabled, and repeated submits are ignored.
   - A 2px aavi bar slides along the input's bottom edge: 30 percent wide, 1400 ms, ease-in-out, infinite.
   - The pulse loop shortens to 1400 ms.
   - After 2 s, a status line appears under the form, note type, ink-3, aria-live polite: "Finding your address with the US Census, then reading your utility's record. This can take up to 30 seconds."
   - An empty submit sends nothing and shows under the input, in the lead colour, note type: "Type a street address first."

10. The answer view model (src/ui/answerModel.ts). It is pure, with no DOM, and turns an answer reply into everything the screen shows.
   Segment classes:
   - utility = utilitySide.class if utilitySide is an object and its class is not null, else the answer's class;
   - home is the same rule with homeSide.
   - The ghost shows when utility or home is lead. Its emitter is the meter point (1014, 740) when home is lead, else the curb stop (820, 770).
   Text, word for word:
   - Overline: "YOUR UTILITY'S RECORD FOR". Then the matchedAddress in record type 17px.
   - Class word (display-class, in the class colour):
     - lead: "LEAD"
     - galvanized-requiring-replacement: "GALVANIZED", with a second line in label type, same colour, "REQUIRING REPLACEMENT"
     - unknown: "UNKNOWN"
     - non-lead: "NON-LEAD"
   - Statement (lead-in type, ink):
     - lead: "The utility's record says lead."
     - galvanized-requiring-replacement: "The utility's record says galvanized, requiring replacement."
     - unknown: "The utility's record does not classify this line as lead or non-lead. This is the most common answer."
     - non-lead with a date: "The utility's record says non-lead, as of {MMM d, yyyy}." Without a date: "The utility's record says non-lead. The utility publishes no date for this record."
   - Meaning (body type, ink-2):
     - lead: "A lead service line can put lead into the water that reaches your tap."
     - galvanized-requiring-replacement: "Galvanized pipe that is, or once was, downstream of a lead pipe can hold lead and release it into your water. That is why the federal rule counts it as needing replacement."
     - unknown: "Unknown means the utility has not confirmed what this line is made of, even where its record lists a material. Some or all of it could be lead. You can often find out yourself at the water meter."
     - non-lead: "Old faucets and solder inside a home can still add lead."
   - Notice (note type, ink-3, motif bullet): "This is the water utility's own record, not a water test."
   - Records, when recordCount > 1: "The utility lists {n} records at this address. Aavi shows the most serious one."
   - Both sides: the title "BOTH SIDES OF THE LINE" (label type). Then the explainer (note type, ink-3): "The record splits the pipe in two: the part the utility owns, from the water main, and the part the property owner owns, into the home. Where one ends depends on the city."
     Each side card holds:
     - its label, "UTILITY SIDE" or "HOME SIDE";
     - its class word in Big Shoulders 800 36px in the class colour, when side.class is set.
       - When side.class is null: "NOT CLASSIFIED" in ink-3 22px and the note "The utility does not classify this side on its own. The whole-line class applies."
       - When the side is "not-published": "NOT PUBLISHED" and the note "The utility does not publish this part."
     - then one row per part:
       - the field name in record type, ink-3;
       - the raw value in quotes in record type, ink, or "(blank in the record)" when raw is null or empty;
       - a class chip: label type in the class colour, 1px border in the same colour at 40 percent, radius 6, padding 2 8;
       - under the row, note type, ink-3: for official, "Official class"; for raise-only, "Extra detail. The chip shows what this value means on its own, not the class of the line. It can make the answer more serious, never less."
   - The whole line card, when wholeLine is not "not-published": label "WHOLE LINE", one part row.
   - Source: the label "SOURCE", then a link with the text sourceName + " ↗" to sourceUrl. It opens in a new tab with rel "noopener noreferrer".
   - The label "RECORD DATE", then:
     - for {date, basis}: basis "record date" gives "{date}, the date on the record"; "layer last edited" gives "{date}, when the utility last edited its map layer"; "dataset last updated" gives "{date}, when the utility last updated its dataset";
     - "date not published" gives "The utility publishes no date for this record.";
     - "date unavailable" gives "The record's date could not be read just now."
   - Button: "Look up another address".
   Tests:
   - every answer fixture gives the expected segment classes. Akron is utility non-lead and home unknown. The Detroit store is lead and lead, from the whole-line fallback. The DC building has a blank raw value;
   - a property over generated answers: the segment rule holds and the ghost shows only when a segment is lead;
   - a scan of every string the model and the state copy can produce: none contains "safe", "no lead", "lead-free", "clean", "seamless", "robust", "leverage", "unlock", "empower", or an em-dash.

11. Non-answer states (src/ui/stateCopy.ts, pure, and src/ui/StateCard.tsx).
   The hero stays and the scene does not move. The pulse pauses and the pipe dims to opacity 0.06. A card appears under the form: max-width 560, background rgba(10,15,24,0.86), backdrop blur 10, 1px border rule, radius 8, padding 20 24. Title in title type, ink; body in body type 17px, ink-2. It enters with opacity 0 to 1 and y 12 to 0 over 400 ms, ease-poster, and leaves over 200 ms. Title, then body, per state:
   - confirm-address: "Is this your address?"
     - One choice button: the choice in record type 15px, full width, left-aligned, min-height 52, padding 14 16, 1px border rule, radius 8. On hover: border aavi, background aavi at 6 percent.
     - A text button "No, let me fix it", which focuses the input.
     - Choosing posts again with confirm.
   - more-than-one-address: "Which one is your home?"
     - The choice buttons as above, 8px apart.
     - If choicesCut: "The list was cut short. If your home is not here, add your ZIP code and try again."
     - The text button "None of these".
   - not-covered: "Aavi does not read a record for this address yet."
     - Body: "Every US community water system must keep a record of its service lines, so your utility can tell you about yours."
     - When the cities list has loaded, before that: "Aavi reads the public records of {n} water utilities so far."
     - If waterSystems: "Water systems that may serve this address:", then each name with "EPA ID {id}" in record type, ink-3.
   - could-not-confirm-utility: "More than one utility could serve this address."
     - Body: "Aavi will not guess which record is yours. Each utility's own page:"
     - Then each utility name as a link with " ↗".
   - address-not-found: "The US Census could not find that address." Body: "Check the spelling, and add the city, state and ZIP code."
   - no-exact-match: "Your utility's list has no record for exactly this address." Body: "That says nothing about the pipe, either way. Your utility can look it up for you."
   - could-not-confirm-unique-match: "Aavi could not narrow the record down to one home." Body: "Rather than risk showing you a neighbor's record, Aavi gives no answer. Your utility can look it up for you."
   - source-unavailable: "Your utility's server did not answer." Body: "Aavi gives no answer rather than a guess. Try again in a minute."
   - source-changed: "Your utility changed how it publishes this record." Body: "Aavi stops answering for this utility until a person checks the change, so you never see a misread record."
   - refused with too-many-requests: "Too many lookups from your connection." Body: "Wait about {n} seconds and try again." When retryAfterSeconds is null: "Wait a minute and try again."
   - refused with any other reason: "Aavi could not read that request." Body: "Reload the page and try again."
   - offline: "Aavi's server did not answer." Body: "Check your connection and try again."
   - unreadable: "Aavi got an answer it could not read." Body: "Try again. If it keeps happening, reload the page."
   The live region announces the title. Test: every state maps to exactly one title and body, with the banned-word scan from item 10.

12. The signature moment, for an answer (src/ui/camera.ts, a GSAP timeline, and src/ui/AnswerPanel.tsx). Times in ms from the reply.
   - 0 to 450: the text column, the billing strip and the header's right label leave: opacity 1 to 0, y 0 to -24, blur 0 to 6px, ease-poster. Lenis scrolls to the top at once.
   - 0 to 1600: the camera moves.
     - The scene container's height animates from its idle height to the answer height (62svh desktop, 48svh small).
     - The SVG viewBox tweens to the answer framing (gsap attr), power3.inOut.
     - #skyline fades to opacity 0.35, and #backlight moves to (1020, 600).
   - 900 to 1500: #overlay-utility and #glow-utility draw in the utility colour: dasharray 1000, dashoffset 1000 to 0, power2.out.
   - 1500 to 2100: #overlay-home and #glow-home draw the same way in the home colour.
   - 1400 to 2100: the answer panel enters, opacity 0 to 1 and y 32 to 0, ease-poster. At 2100, focus moves to the class word heading (tabIndex -1, preventScroll).
   - From 2100, each segment runs the effect of its class:
     - lead: the glow copy pulses opacity 0.35 to 0.85, 1800 ms, ease-in-out, alternate, infinite. The ghost rises (item 13).
     - galvanized-requiring-replacement: the overlay gets a second stroke, dasharray "2 10", dashoffset 0 to -24 over 1200 ms, linear, infinite, opacity 0.6. Rust flakes fall (item 13).
     - unknown: the overlay flickers with keyframes 0% 1, 8% 0.25, 12% 0.9, 18% 0.3, 24% 1, 70% 1, 74% 0.45, 78% 1, 100% 1, over 2600 ms, linear, infinite.
     - non-lead: the overlay holds at opacity 0.9, and the pulse resumes on a 4800 ms loop.
   - Any key or click during 0 to 2100 jumps the timeline to its end.
   - Under reduced motion: one 200 ms crossfade. The framing and the strokes are set at once, the ghost is drawn once at its risen place with no particles or bob, rust shows with no flakes, unknown is a static dasharray "6 8" instead of the flicker, and the pulse does not run.
   "Look up another address" reverses it:
   - the panel leaves over 300 ms (y 0 to 16);
   - the ghost fades out over 400 ms and its loop stops;
   - the camera returns over 1000 ms, power3.inOut;
   - the text column comes back from 600 to 1100;
   - the overlays clear and the idle pulse resumes;
   - the input keeps its text and is focused with the text selected.
   The answer panel layout:
   - Desktop: a section under the 62svh scene, padding-top 64, max-width 1200, a 12-column grid with a 32px gap. A gradient 80px tall fades the scene into night-0.
     - Left, 5 columns: the overline, the address, the class word, the statement, the meaning, the records line, the notice, the button.
     - Right, 7 columns: the whole line card, then the two side cards in a row with the motif 28px between them, then the source and the record date.
     - Cards: night-1, 1px border rule, radius 8, padding 20.
     - The secondary button: transparent background, 1px border rule, ink text, 52px tall, padding-x 22, radius 8. On hover: border and text in aavi.
   - Small screens: one column, padding 20. The side cards stack, with the motif turned 90 degrees between them, and the class word is 72px.

13. The ghost and the flakes (src/ui/ghost.ts).
   - A canvas over the scene with the same box, pointer-events none, aria-hidden. Device pixel ratio is capped at 2, and a ResizeObserver tracks the size.
   - The module is loaded with a dynamic import only when an answer needs it.
   - World points become screen points each frame through the SVG's getScreenCTM. One world unit equals CTM.a pixels.
   - The loop runs only while there is something to draw and the tab is visible.
   Ghost, with R = 34 world units:
   - Body path around the head centre:
     - a half circle of radius R for the head;
     - sides flaring to plus and minus 1.08R at y = 1.7R;
     - a hem of four scallops, each a quadratic dip of 0.22R + 0.08R * sin(t * 3.2 + i * 1.3).
   - Fill: a linear gradient from y = -R, rgba(236,255,252,0.62), to y = 1.7R, rgba(127,243,225,0). shadowBlur 24 world units, shadowColor rgba(127,243,225,0.55).
   - Eyes: ellipses at (plus and minus 0.34R, -0.12R), rx 0.11R, ry 0.19R, rgba(5,7,11,0.88). They blink at a random interval of 3800 to 6200 ms: ry goes to 0.02R over 70 ms and back over 90 ms. No mouth.
   - Rise:
     - It starts at the emitter plus (0, 0.6R), at scale 0.25 and alpha 0.
     - Over 1800 ms, easeOutCubic, it moves to the emitter plus (-10, -210), at scale 1 and alpha 1.
     - At the start, 40 steam particles burst from the emitter.
   - After the rise, the idle motion:
     - y offset 7 * sin(2πt / 3.6 s);
     - x offset 5 * sin(2πt / 5.2 s);
     - rotation 0.05 rad * sin(2πt / 5.2 s).
   - Wisps:
     - 90 per second from the hem, 45 per second under 640px;
     - vy -10 to -24 world units per second, vx plus or minus 6;
     - life 1400 to 2600 ms, radius 1.4 to 3.2;
     - alpha rises to 0.4 over the first 20 percent of life, then falls to 0;
     - colour rgba(220,255,250,a), composite "lighter";
     - at most 400 at once, 180 under 640px.
   Rust flakes, on each galvanized segment:
   - 30 per second at random points along the path (getPointAtLength);
   - squares of 1.5 to 3 world units in grr colour;
   - alpha 0.7 falling to 0, vy +8 to +18, vx plus or minus 3, a slow spin;
   - life 1200 to 2200 ms, at most 120 at once.
   Tests (pure functions with a seeded random): the particle caps hold, life ends remove particles, and the emitter choice follows item 10.

14. Head and accessibility.
   - Title "Aavi: is there lead in the pipe to your home?".
   - Description "Type a US address. Aavi reads the water utility's own public record and shows what it says about the service line to your home, on both sides, with the source and the date."
   - lang en, theme-color #05070B.
   - The scene and the canvas are aria-hidden. Every fact on screen is in the text.
   - Colour is never the only signal, because the class word is always printed.
   - Every pair of text and background colour meets 4.5:1. design.md lists each ratio.
   - Keyboard: every chip, choice and link is a button or a link.

15. The lab (app/lab/page.tsx and app/lab/frame/page.tsx). Both call notFound() when NODE_ENV is 'production'. Test that.
   - /lab reads test/fixtures/live/*.json from process.cwd() at request time.
   - Left rail: 280px, night-1, border-right rule.
     - Title "Lab" in Big Shoulders 800 28px.
     - The label "SAVED LIVE REPLIES" with the newest savedAt.
     - Group "Answers": each file's name in record type 13px and a dot in its class colour.
     - Group "Other states".
     - Group "Fixed bodies": source-unavailable, source-changed and could-not-confirm-unique-match, rendered from their route bodies, which hold no values. Plus refused too-many-requests with no Retry-After.
     - Group "No saved reply yet", as a grey tile: could-not-confirm-utility. No public building produces it with today's ten sources.
   - The controls bar:
     - "Replay";
     - "Delay" with 0.4 s, 3 s and 12 s;
     - "Motion" with Full and Reduced;
     - "Frame" with Desktop and 375 × 812.
   - The stage is an iframe of /lab/frame?f=<file>&d=<ms>&m=<full|reduced>.
     - Desktop is 1440x900, scaled with a CSS transform to fit the stage.
     - 375 is 375x812 at 1:1.
     - Replay reloads the iframe.
   - /lab/frame renders the real Home with a lab source passed as a prop. The prop is an object with lookup(address, confirm?), count() and cities(). Home's default is the network.
     - The lab source answers from the fixtures after the chosen delay. It finds the file whose request matches the address and confirm. Where none matches, it returns a lab-only reply that shows "No saved reply for this request." No invented reply.
     - count and cities come from the saved count and cities files.
     - The frame types the fixture's address into the input, 40 ms per character, starting at 600 ms, and submits.
     - For a "-confirmed" file, it first gets the confirm-address or more-than-one-address reply, then clicks the first choice after 1200 ms.
     - A "reduced" frame forces the reduced-motion path through a context that Home reads alongside prefers-reduced-motion.
   - Under the stage, a "Type and colour" sheet:
     - every token as a swatch with its name, its hex and its contrast ratio on night-0, computed in code;
     - the hero headline, the four class words in their colours, body, note, label and record specimens.
