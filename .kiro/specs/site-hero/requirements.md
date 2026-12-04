# Requirements Document

> Superseded on 4 December 2026. At the hero review the site owner turned down the night-scene look and asked for a product-style site with light and dark modes. That page was rebuilt outside Kiro in `apps/web/src/site/`, and the scene, camera, ghost, stars, grain, old panels and the old lab pages were deleted. The logic this spec built is still in use: the lookup client (`src/client/`), the answer model, the state copy, the home reducer, the count model, the contrast check, the day text and the lab fixtures with their tests. Read this spec as the record of how that logic was specified and tested.

## Introduction

This spec builds the first screen of the Aavi site and the answer view that replaces it. A visitor types a US street address and sees what the water utility's own record says about the service line to the home, on both sides, with the source and the record date. The first screen is a night street scene with a house, a buried pipe and a pulse of light along the pipe. An answer moves the camera down to the pipe, draws each side in its class colour and shows the answer panel.

The source of truth is `design.md`, section "Brief values (binding)", which holds the fifteen items of the brief this spec was written from. Every number, colour, time and line of copy in those items is binding. Where this document says "as written in the brief" or "item N of the brief", the quoted copy and values of item N of that section apply exactly. The design document also lists each choice the brief did not cover under "Choices not in the brief".

Safety rules C1 to C41 in `.kiro/steering/safety.md` apply. The ones that bind this screen: C3 and C21 (every failure is a named non-answer), C4 (no "safe" wording), C5 (matched address, source and the source's own date on every answer), C25 (outside text is shown as text), C27 (one matched record) and C40 (no address in a log, in storage or in a URL). No fake data: every count, list and status comes from a live source, and test fixtures are saved live replies kept in test folders.

Out of scope: `packages/**`, `apps/web/app/api/**`, `apps/web/db/**`, every other file in `apps/web/src`, `docs/**`, `.kiro/specs/m8-fixes-2/**`, `.kiro/steering/**` and `README.md`. No git command is run by this spec. No navigation links are added to the header.

## Glossary

- **Site**: The Next.js application in `apps/web`.
- **Home**: The React component in `src/ui/Home.tsx` that renders the first screen and the answer view.
- **Scene**: The inline SVG in `src/ui/Scene.tsx`, drawn in world units from x -200 to 1800 and y -600 to 1400.
- **Camera**: The GSAP timeline in `src/ui/camera.ts` that moves the Scene viewBox between framings.
- **Framing**: A viewBox string of the Scene for one of four cases: desktop idle, small idle, desktop answer, small answer.
- **Desktop**: A viewport 1024px wide or more.
- **Small_Screen**: A viewport under 1024px wide.
- **Phone**: A viewport under 640px wide.
- **Lookup_Client**: The modules `src/client/lookup.ts` and `src/client/lookupReply.ts`.
- **Reply_Parser**: The function `parseLookupReply(status, retryAfterHeader, json)` in `src/client/lookupReply.ts`.
- **Route_State**: One of the ten states the lookup route returns, with the shapes in `app/api/lookup/route.ts` `toBody`.
- **Client_State**: A state produced on the client: `refused`, `unreadable` or `offline`.
- **Answer_Model**: The pure module `src/ui/answerModel.ts` that turns an answer reply into everything the answer view shows.
- **State_Copy**: The pure module `src/ui/stateCopy.ts` that maps each non-answer state to one title and one body.
- **State_Card**: The component `src/ui/StateCard.tsx`.
- **Answer_Panel**: The component `src/ui/AnswerPanel.tsx`.
- **Ghost_Module**: The module `src/ui/ghost.ts`, loaded by dynamic import, that draws the ghost, steam wisps and rust flakes on a canvas.
- **Live_Count**: The component `src/ui/LiveCount.tsx` in the billing strip.
- **Credits**: The component `src/ui/Credits.tsx`.
- **Motif**: The valve mark in `src/ui/Motif.tsx`, a bowtie SVG with viewBox `0 0 24 14`.
- **Grain**: The component `src/ui/Grain.tsx`, a fixed film-grain layer.
- **Lab**: The development-only pages `app/lab/page.tsx` and `app/lab/frame/page.tsx`.
- **Lab_Source**: The object `{ lookup(address, confirm?), count(), cities() }` that Home reads in place of the network.
- **Fixture**: A saved live reply in `apps/web/test/fixtures/live/<name>.json`.
- **Fixture_Saver**: The script `apps/web/scripts/save-fixtures.mjs`.
- **Client_Key**: The function in `src/clientKey.ts` that returns the limiter key of a request.
- **Token**: A name and value in the `@theme` block of `app/globals.css`.
- **Class**: One of `lead`, `galvanized-requiring-replacement`, `unknown`, `non-lead`.
- **Segment**: The utility side or the home side of the pipe.
- **Reduced_Motion**: The state where the visitor's system asks for reduced motion, or the Lab forces it.
- **Banned_Words**: The strings "safe", "no lead", "lead-free", "clean", "seamless", "robust", "leverage", "unlock", "empower" and the em-dash character.
- **Privacy_Scan**: The test that scans source and fixtures for house numbers and streets outside its allowlist.
- **Checkpoint**: The final task wave that runs the verification commands and reports.

## Requirements

### Requirement 1: Stack and fonts

**User Story:** As a developer, I want the styling, motion and font stack pinned and wired, so that every later task builds on the same versions.

#### Acceptance Criteria

1. THE Site SHALL list `tailwindcss`, `@tailwindcss/postcss`, `motion`, `gsap` and `lenis` in `apps/web/package.json` at the latest stable version on npm on the day of the task, with no `^` or `~` prefix and no pre-release.
2. THE Site SHALL record each of the five versions in `design.md`.
3. THE Site SHALL load Tailwind v4 through `apps/web/postcss.config.mjs` and an `@import "tailwindcss"` line in `app/globals.css`, with the Tokens in an `@theme` block.
4. THE Site SHALL load Big Shoulders Display as `--font-display`, as the variable font with the `opsz` axis and `font-optical-sizing` left at `auto`, with weights 700, 800 and 900 set by `font-weight` in CSS, Public Sans at weights 400, 500, 600 and 700 as `--font-body`, and IBM Plex Mono at weights 400 and 500 as `--font-mono`, each through `next/font/google` with display swap and a CSS variable.
5. IF `next/font/google` has no `Big_Shoulders_Display` export, THEN THE Site SHALL use `Big_Shoulders` and record that substitution in `design.md`.
6. THE Site SHALL keep `poweredByHeader` false in `next.config.ts` and set `distDir` to `process.env.NEXT_DIST_DIR || '.next'`.
7. THE Site SHALL update `package-lock.json` so that it holds the exact versions of the five packages.

### Requirement 2: Local limiter key under next dev

**User Story:** As a developer, I want a lookup to work under `next dev` where no client address exists, so that I can test the screen locally.

#### Acceptance Criteria

1. WHEN `ipAddress()` gives no address and `process.env.NODE_ENV` is exactly `'development'`, THE Client_Key SHALL return `'dev-local'`.
2. WHEN `ipAddress()` gives no address and `process.env.NODE_ENV` is `'production'` or `'test'`, THE Client_Key SHALL return null.
3. WHEN `ipAddress()` gives an address and `process.env.NODE_ENV` is `'development'`, THE Client_Key SHALL return the key of that address, as before this change.
4. THE `design.md` document SHALL state that under `next dev` every visitor shares one limiter key, which is fine for one developer.
5. THE Client_Key tests SHALL cover the three NODE_ENV values with no address, and the development value with an address.

### Requirement 3: Saved live replies

**User Story:** As a developer, I want fixtures recorded from the live site, so that tests and the Lab use real replies and no typed ones.

#### Acceptance Criteria

1. THE Fixture_Saver SHALL accept the command `node apps/web/scripts/save-fixtures.mjs [origin]` and default the origin to `https://aavi.vercel.app`.
2. IF the origin does not start with `https://`, THEN THE Fixture_Saver SHALL refuse to run.
3. THE Fixture_Saver SHALL read its entries from `apps/web/scripts/fixture-entries.json`, POST `/api/lookup` for each of the fourteen entries in order with the address written there, and wait 7 seconds between calls, because the live site allows 10 lookups a minute per caller.
4. THE Fixture_Saver SHALL send no `Origin` header.
5. IF a call returns 429, THEN THE Fixture_Saver SHALL wait the `Retry-After` seconds once and retry once.
6. WHEN a reply is `confirm-address` or `more-than-one-address`, THE Fixture_Saver SHALL save that reply, post again with `confirm` set to `choices[0]`, and save the second reply under the entry name plus `-confirmed`.
7. THE Fixture_Saver SHALL GET `/api/count` and `/api/cities` and save both replies.
8. THE Fixture_Saver SHALL write each file to `apps/web/test/fixtures/live/<name>.json` holding `{ savedAt, request: { method, path, address?, confirm? }, status, retryAfter?, body }` and no other header.
9. THE Fixture_Saver SHALL print one line per file with the name, the status and the state.
10. THE Site SHALL run the Fixture_Saver once as a task and make no commit.
11. THE Privacy_Scan SHALL scan `apps/web/src`, `apps/web/app`, `apps/web/scripts` and `apps/web/test/fixtures` with a copy of the address shape in `packages/sources/test/helpers/privacyScan.ts`, with no import from that file.
12. IF the Privacy_Scan finds a house number and street that is not in its allowlist, THEN THE Privacy_Scan SHALL fail.
13. THE Privacy_Scan allowlist SHALL hold the fourteen entry addresses of `fixture-entries.json` with their building names, the three chip forms, plus the ZIP-less example forms used in the UI.
14. THE Privacy_Scan SHALL assert that the entry addresses in `fixture-entries.json` equal the entry addresses in its allowlist, so that neither can change alone.
15. NO spec file under `.kiro/specs/site-hero` SHALL hold an address other than the two Detroit demo addresses and the Norfolk chip written in parts in Requirement 8.14, because the engine privacy scan reads every Markdown file under `.kiro/specs`.

### Requirement 4: Design tokens and type scale

**User Story:** As a designer, I want one fixed palette and type scale, so that the screen looks the same everywhere.

#### Acceptance Criteria

1. THE Site SHALL define these colour Tokens: night-0 `#05070B`, night-1 `#0A0F18`, night-2 `#111927`, rule `#223047`, ink `#F2F5F8`, ink-2 `#C5CEDA`, ink-3 `#8A97AB`, aavi `#7FF3E1`, aavi-ink `#04110F`.
2. THE Site SHALL define these status Tokens: lead `#FF4766`, grr `#FF9F43`, unknown `#B8A4FF`, nonlead `#A9BCCB`.
3. THE Site SHALL define the Token ease-poster as `cubic-bezier(0.16, 1, 0.3, 1)`.
4. THE Site SHALL use the status Tokens only to mark a class.
5. THE Site SHALL use no colour outside the Tokens, except the literal values the brief gives for the Scene, the ghost, the grain and the interaction states.
6. THE Site SHALL set the body background to night-0, the body text to ink-2, and the text selection to aavi at 30 percent.
7. THE Site SHALL give buttons, inputs and cards a radius of 8px and use no pill shape.
8. THE Site SHALL define the nine type styles display-hero, display-class, display-number, title, lead-in, body, note, label, record and credits with the family, weight, size, line height and tracking written in item 4 of the brief, using the desktop and under-640px sizes given there.
9. THE Site SHALL set the matched address in record type at 17px.

### Requirement 5: Valve mark

**User Story:** As a designer, I want one repeated mark, so that the screen has a single visual motif.

#### Acceptance Criteria

1. THE Motif SHALL render an SVG with viewBox `0 0 24 14`, the path `M1 1 L12 7 L1 13 Z M23 1 L12 7 L23 13 Z` filled with `currentColor`, and `aria-hidden`.
2. THE Site SHALL use the Motif as the wordmark mark, the separator in the metadata row and the credits, the curb stop in the Scene, the middle of the two-sides row in the answer, the bullet before the notice, and the leading mark of each chip.
3. THE Site SHALL provide `app/icon.svg` at 32 by 32 with a night-0 rounded rectangle of radius 7 and the Motif in aavi at 20 by 12, centred.

### Requirement 6: Scene

**User Story:** As a visitor, I want a drawn street, house and pipe behind the page, so that the answer has a place to land.

#### Acceptance Criteria

1. THE Scene SHALL render as an inline SVG with `aria-hidden` and layers, back to front, with these ids: `#sky`, `#stars`, `#backlight`, `#skyline`, `#ground`, `#house`, `#soil`, `#basement`, `#property-line`, `#curb-box`, `#main`, `#pipe`, `#pulse`, `#overlay-utility`, `#overlay-home`, `#glow-utility`, `#glow-home`, `#curb-stop` and the labels.
2. THE Scene SHALL draw each layer with the geometry, fills, strokes, gradients and opacities written in item 6 of the brief.
3. THE Scene SHALL place 24 stars with a mulberry32 generator seeded with 7, in x -200 to 1800 and y -500 to 380, radius 0.8 to 1.6 and opacity 0.15 to 0.45.
4. THE Scene SHALL twinkle six stars, each between opacity 0.1 and its own opacity, with a period of 3 to 6 seconds, ease-in-out, repeating.
5. THE Scene SHALL draw the pipe as the two segments `#seg-utility` and `#seg-home`, each with `pathLength="1000"`, stroke `#1A2433`, width 10 and round caps, plus the tap glyph.
6. THE Scene SHALL draw `#pulse` as one path joining both segments with `pathLength` 1000, stroke aavi, width 6, dasharray `28 1000`, opacity 0.7 and a glow filter of a 4 unit blur merged with the source.
7. THE Scene SHALL draw `#overlay-utility` and `#overlay-home` as copies of the segment paths at width 8 with `pathLength` 1000 and no stroke before an answer, and `#glow-utility` and `#glow-home` as the same paths at width 16 with a 7 unit blur.
8. THE Scene SHALL draw the labels "WATER MAIN", "UTILITY SIDE", "HOME SIDE", "CURB STOP" and "WHERE OWNERSHIP CHANGES" in label type and ink-3 at the positions in item 6 of the brief.
9. THE Scene SHALL use the preserveAspectRatio `xMidYMax slice` for the desktop idle Framing and `xMidYMid slice` for the other three.
10. THE Scene SHALL support the four Framings: desktop idle `0 0 1520 1050`, small idle `520 470 860 470`, desktop answer `200 450 1160 470`, small answer `560 440 680 480`.
11. THE Scene SHALL fill the Desktop viewport at 100svh behind the hero in the desktop idle Framing.
12. THE Scene SHALL be 360px tall from 640px up and 300px tall under 640px in the small idle Framing, as a block under the text.
13. THE Scene SHALL be 62svh tall on Desktop and 48svh tall on Small_Screen in the answer Framing.

### Requirement 7: Grain

**User Story:** As a visitor, I want a faint film grain, so that the dark screen feels printed and not flat.

#### Acceptance Criteria

1. THE Grain SHALL render a fixed full-viewport layer over all content with `pointer-events: none`.
2. THE Grain SHALL use an SVG `feTurbulence` noise with `baseFrequency` 0.9 and `numOctaves` 2 as a data-URI background at opacity 0.07 with `mix-blend-mode: overlay`.
3. WHILE Reduced_Motion is off, THE Grain SHALL move its background position every 120 ms in a `steps(1)` jitter.
4. WHILE Reduced_Motion is on, THE Grain SHALL hold its background position still.

### Requirement 8: First screen on Desktop

**User Story:** As a parent on a laptop, I want a clear question and one input, so that I can look up my address at once.

#### Acceptance Criteria

1. THE `app/page.tsx` file SHALL render `src/ui/Home.tsx`.
2. WHILE the viewport is a Desktop, THE Home SHALL place a header absolutely at the top, 72px tall with 80px horizontal padding, holding the wordmark on the left and, on the right, the label "AH-VEE", the Motif and "TAMIL FOR GHOST, AND FOR STEAM" in label type and ink-3.
3. THE Home SHALL show no navigation links in the header.
4. WHILE the viewport is a Desktop, THE Home SHALL place a text column on the left from x 80px, with maximum width 640px and top 148px.
5. THE Home SHALL show the metadata row "YOUR UTILITY'S OWN RECORD", "READ LIVE", "FREE", "NOTHING SAVED" in label type and ink-3, with the Motif between items.
6. THE Home SHALL show the headline in display-hero and ink as three lines "IS THERE LEAD", "IN THE PIPE", "TO YOUR HOME?", with the word "LEAD" in transparent fill and a 2px ink `-webkit-text-stroke`.
7. THE Home SHALL show the lead-in "Type your address. Aavi reads your water utility's own public record and shows you what it says about the pipe that carries water from the street into your home." at maximum width 34ch and top margin 28px.
8. THE Home SHALL show a form with a visually hidden label "Your street address", an input and a button "Look it up" joined by an 8px gap, at 32px top margin.
9. THE Home SHALL size the Desktop input 520px wide and 64px tall with background `rgba(10,15,24,0.72)`, a 12px backdrop blur, a 1px rule border, radius 8, 20px horizontal padding, 18px body font and ink text.
10. THE Home SHALL give the input the placeholder "Street address, city, state", `autocomplete="street-address"`, `enterkeyhint="search"` and `maxLength` 200.
11. THE Home SHALL size the button 64px tall with 28px horizontal padding, aavi background, aavi-ink text, Public Sans 700 at 17px and radius 8.
12. THE Home SHALL show the line "Or try a public building:" in note type and ink-3 at 18px top margin, followed by three chip buttons.
13. THE Home SHALL give each chip a height of 40px, 14px horizontal padding, a 1px rule border, radius 8, record type at 14px, ink-2 text and a leading Motif at 12 by 7 in ink-3.
14. THE Home SHALL show the chips "10062 Yosemite St, Detroit", "13651 E McNichols Rd, Detroit" and the Norfolk chip (house number 810, street Union St, then ", Norfolk"), each with the shown text, the submitted address and the aria-label listed under "chips" in `apps/web/scripts/fixture-entries.json`. Home writes them as literals, and a test asserts that they equal that list.
15. WHEN a visitor activates a chip, THE Home SHALL put the chip's full address in the input and submit the form.
16. THE Home SHALL show the privacy note "Your address goes to the US Census and to your utility's record to look it up. Aavi never saves it." in note type and ink-3 at 14px top margin.
17. THE Home SHALL set the page title to "Aavi: is there lead in the pipe to your home?" and the meta description, `lang="en"` and theme-color `#05070B` as written in item 14 of the brief.

### Requirement 9: First screen on Small_Screen

**User Story:** As a parent on a phone, I want the same first screen in a stacked layout, so that I can use it one-handed.

#### Acceptance Criteria

1. WHILE the viewport is a Small_Screen, THE Home SHALL stack the content with nothing over the Scene.
2. WHILE the viewport is a Small_Screen, THE Home SHALL set the header to 56px tall with 20px horizontal padding.
3. WHILE the viewport is a Phone, THE Home SHALL hide the right header label, and WHILE the viewport is 640px or wider, THE Home SHALL show it.
4. WHILE the viewport is a Small_Screen, THE Home SHALL set the text block padding to 20px and its top to 88px, and let the metadata row wrap.
5. WHILE the viewport is a Small_Screen, THE Home SHALL set the input and the button to full width and 56px tall with a 10px gap.
6. WHILE the viewport is a Small_Screen, THE Home SHALL show the chips as one row that scrolls sideways with scroll-snap.
7. WHILE the viewport is a Small_Screen, THE Home SHALL show, in order: the text block, the Scene block, the Live_Count at padding 24px 20px with the number in display-number, and the Credits aligned left.

### Requirement 10: Live count and credits

**User Story:** As a visitor, I want to see how many records are unknown in a real city, so that I understand the problem before I search.

#### Acceptance Criteria

1. WHEN the Home loads, THE Live_Count SHALL send GET `/api/count` and GET `/api/cities`.
2. THE Live_Count SHALL take the city name from the `cities` entry whose key equals `count.source`, and use `count.name` when no entry matches.
3. WHEN the count loads, THE Live_Count SHALL show `round(counts.unknown / total * 100)` followed by "%" in display-number and the unknown colour.
4. WHEN the count loads, THE Live_Count SHALL show beside the number, in body type and ink-2 at maximum width 30ch, the text "of {city}'s {total} service lines are unknown in the utility's own record, and {lead} are lead." with en-US digit grouping.
5. WHEN the count loads, THE Live_Count SHALL show in label type and ink-3 the line "READ LIVE FROM {count.name} AT {askedAt as h:mm a in the visitor's time zone}", and add the date as "MMM d" WHEN `askedAt` is not today.
6. WHEN `asOf` is "date not published", THE Live_Count SHALL show "THE UTILITY PUBLISHES NO DATE FOR ITS RECORD".
7. WHEN `asOf` is "date unavailable", THE Live_Count SHALL show "THE RECORD'S DATE COULD NOT BE READ".
8. WHEN `asOf` is an object with a date and a basis, THE Live_Count SHALL show "RECORD {basis in capitals} {date as MMM d, yyyy}".
9. WHILE the count is loading, THE Live_Count SHALL show the label "READING THE LATEST COUNT" and an empty number area.
10. IF the count request fails, THEN THE Live_Count SHALL show the note "The live count is not available right now." and hide the number.
11. WHEN the count loads and Reduced_Motion is off, THE Live_Count SHALL count the number up from 0 over 1200 ms with ease-out.
12. WHILE Reduced_Motion is on, THE Live_Count SHALL show the final number with no count-up.
13. THE Credits SHALL show "RECORDS FROM" and then every `cities[].name` with the Motif at 8 by 5 between names, in credits type and ink-3, right-aligned at maximum width 520px on Desktop.
14. IF the cities request fails, THEN THE Credits SHALL be hidden.
15. THE Home SHALL show on Desktop the Live_Count and the Credits in a billing strip at the bottom with padding `0 80px 40px` over a scrim that is a linear gradient from night-0 at 0.92 at the bottom to transparent 30svh up.
16. THE Live_Count and the Credits SHALL hold no hardcoded data.

### Requirement 11: Motion on load

**User Story:** As a visitor, I want the screen to arrive in a staged reveal, so that it feels made with care.

#### Acceptance Criteria

1. WHILE Reduced_Motion is off, THE Home SHALL fade `#sky` and `#skyline` in over 600 ms with ease-out.
2. WHILE Reduced_Motion is off, THE Home SHALL fade the metadata row in over 500 ms starting at 100 ms.
3. WHILE Reduced_Motion is off, THE Home SHALL raise each headline line from y 40 to 0 and opacity 0 to 1 over 900 ms with ease-poster, staggered 90 ms, starting at 150 ms.
4. WHILE Reduced_Motion is off, THE Home SHALL move the lead-in from y 16 to 0 with a fade over 700 ms at 450 ms.
5. WHILE Reduced_Motion is off, THE Home SHALL move the form from y 16 to 0 with a fade over 600 ms at 600 ms.
6. WHILE Reduced_Motion is off, THE Home SHALL fade the chips in, staggered 60 ms, from 750 ms.
7. WHILE Reduced_Motion is off, THE Scene SHALL switch `#win-up` on at 1100 ms by going from 0 to 0.22, off, then on, in 120 ms steps.
8. WHILE Reduced_Motion is off, THE Scene SHALL start the pulse at 1300 ms, with dashoffset from 1028 to 0 over 3600 ms, linear, repeating.
9. WHILE Reduced_Motion is off, THE Home SHALL run Lenis smooth scrolling with lerp 0.1.
10. WHILE Reduced_Motion is on, THE Home SHALL show everything at once with a 200 ms fade, stop Lenis, hold the pulse still and hold the stars still.
11. WHEN the primary button is hovered or focused, THE Home SHALL change its background to `#A6F8EC`, raise it by 1px and add a `0 0 0 4px rgba(127,243,225,0.18)` shadow over 160 ms with ease-out.
12. WHEN the primary button is pressed, THE Home SHALL return it to translateY(0) with background `#6BE3D1`.
13. WHILE the primary button is disabled, THE Home SHALL show background `#2A3547` and ink-2 text, which is 7.78:1.
14. WHEN the input has focus, THE Home SHALL change its border to aavi and add a `0 0 0 4px rgba(127,243,225,0.15)` shadow over 160 ms with ease-out.
15. WHEN a chip is hovered or focused, THE Home SHALL change its border to aavi and its text to ink over 160 ms, and rotate its leading Motif 90 degrees over 200 ms.
16. WHEN a link is hovered, THE Home SHALL draw an underline from the left by moving `background-size` from 0 to 100% over 220 ms, and move the trailing arrow "↗" 2px up and right.
17. THE Home SHALL give every focus-visible element a 2px aavi outline with a 3px offset.

### Requirement 12: Lookup client

**User Story:** As a visitor, I want my address sent safely and every reply read with care, so that I never see a wrong or misread answer.

#### Acceptance Criteria

1. WHEN a visitor submits a non-empty address, THE Lookup_Client SHALL POST `/api/lookup` with content type `application/json` and the body `{ address }`, or `{ address, confirm }` where `confirm` is the exact choice text.
2. THE Lookup_Client SHALL end the call with an AbortController at 35 seconds.
3. THE Lookup_Client SHALL keep the address out of the URL, out of storage and out of every log.
4. THE Reply_Parser SHALL return one of the ten Route_States with the shapes in `route.ts` `toBody`, a `refused` state with its reason and `retryAfterSeconds`, or `unreadable`.
5. THE Reply_Parser SHALL set `retryAfterSeconds` to a whole number of 1 or more taken from the header, or to null.
6. IF a reply has any other shape, or has a `sourceUrl` that does not start with `https://`, THEN THE Reply_Parser SHALL return `unreadable`.
7. IF the call has a network error or times out, THEN THE Lookup_Client SHALL return the Client_State `offline`.
8. THE Home SHALL render every text from a reply as React text and never as HTML.
9. WHEN every Fixture in `test/fixtures/live` is parsed, THE Reply_Parser SHALL return the state its body names.
10. WHEN a Fixture body is mutated in shape, THE Reply_Parser SHALL return `unreadable`.
11. WHILE a lookup is running, THE Home SHALL set the button text to "Looking up" in the disabled style of Requirement 11.13 (ink-2 text on `#2A3547`), disable it and ignore repeated submits.
12. WHILE a lookup is running, THE Home SHALL slide a 2px aavi bar along the bottom edge of the input, 30 percent wide, over 1400 ms with ease-in-out, repeating.
13. WHILE a lookup is running, THE Scene SHALL shorten the pulse loop to 1400 ms.
14. WHEN a lookup has run for 2 seconds, THE Home SHALL show under the form, in note type and ink-3 with `aria-live="polite"`, the line "Finding your address with the US Census, then reading your utility's record. This can take up to 30 seconds."
15. IF the visitor submits an empty input, THEN THE Home SHALL send no request and show under the input, in the lead colour and note type, "Type a street address first."

### Requirement 13: Answer view model

**User Story:** As a visitor, I want the answer in plain words with both sides of the pipe, so that I know exactly what the record says.

#### Acceptance Criteria

1. THE Answer_Model SHALL be a pure TypeScript module with no DOM.
2. THE Answer_Model SHALL set the utility Segment class to `utilitySide.class` WHEN `utilitySide` is an object and its class is not null, and to the answer's class otherwise.
3. THE Answer_Model SHALL set the home Segment class by the same rule applied to `homeSide`.
4. THE Answer_Model SHALL show the ghost WHEN the utility class or the home class is `lead`.
5. THE Answer_Model SHALL set the ghost emitter to the meter point (1014, 740) WHEN the home class is `lead`, and to the curb stop (820, 770) otherwise.
6. THE Answer_Model SHALL produce the overline "YOUR UTILITY'S RECORD FOR" followed by the `matchedAddress`.
7. THE Answer_Model SHALL produce the class word "LEAD", "GALVANIZED" with the second line "REQUIRING REPLACEMENT", "UNKNOWN" or "NON-LEAD" for the four Classes.
8. THE Answer_Model SHALL produce the statement, the meaning and the notice for each Class with the text written in item 10 of the brief.
9. WHEN the class is `non-lead` and a record date exists, THE Answer_Model SHALL produce the statement "The utility's record says non-lead, as of {MMM d, yyyy}."
10. WHEN the class is `non-lead` and no record date exists, THE Answer_Model SHALL produce "The utility's record says non-lead. The utility publishes no date for this record."
11. WHEN `recordCount` is greater than 1, THE Answer_Model SHALL produce "The utility lists {n} records at this address. Aavi shows the most serious one."
12. THE Answer_Model SHALL produce the title "BOTH SIDES OF THE LINE" and the explainer text written in item 10 of the brief.
13. THE Answer_Model SHALL produce for each side card its label, its class word in Big Shoulders 800 at 36px in the class colour WHEN `side.class` is set, and one row per part with the field name, the raw value in quotes, a class chip and the note "Official class" or "Extra detail. The chip shows what this value means on its own, not the class of the line. It can make the answer more serious, never less."
14. WHEN `side.class` is null, THE Answer_Model SHALL produce "NOT CLASSIFIED" and the note "The utility does not classify this side on its own. The whole-line class applies."
15. WHEN a side is "not-published", THE Answer_Model SHALL produce "NOT PUBLISHED" and the note "The utility does not publish this part."
16. WHEN a raw value is null or empty, THE Answer_Model SHALL produce "(blank in the record)".
17. WHEN `wholeLine` is not "not-published", THE Answer_Model SHALL produce a card with the label "WHOLE LINE" and one part row.
18. THE Answer_Model SHALL produce the "SOURCE" label and a link with the text `sourceName` followed by " ↗" to `sourceUrl`, opening in a new tab with `rel="noopener noreferrer"`.
19. THE Answer_Model SHALL produce the "RECORD DATE" text for each `asOf` value as written in item 10 of the brief.
20. THE Answer_Model SHALL produce the button text "Look up another address".
21. THE Answer_Model SHALL produce no string that holds a Banned_Word.
22. FOR ALL generated answers, THE Answer_Model SHALL satisfy the segment rule, and the ghost SHALL show only when a Segment is `lead` (property test).
23. WHEN the answer Fixtures are run through the Answer_Model, THE Answer_Model SHALL give for Akron utility non-lead and home unknown, for the Detroit store lead and lead from the whole-line fallback, and for the DC building a blank raw value.
24. THE Answer_Model SHALL never state that a home is safe, and SHALL state only what the utility's record says, as of a date, as safety rule C4 requires.

### Requirement 14: Non-answer states

**User Story:** As a visitor, I want a plain explanation when Aavi cannot answer, so that I know what to do next and never read a guess.

#### Acceptance Criteria

1. THE State_Copy SHALL be a pure TypeScript module that maps each of the ten Route_States other than the answer, and each Client_State, to exactly one title and one body.
2. THE State_Copy SHALL give for each state the title and body written in item 11 of the brief.
3. WHEN the state is `refused` with the reason `too-many-requests`, THE State_Copy SHALL give the body "Wait about {n} seconds and try again.", and "Wait a minute and try again." WHEN `retryAfterSeconds` is null.
4. WHEN the state is `refused` with any other reason, THE State_Copy SHALL give the title "Aavi could not read that request." and the body "Reload the page and try again."
5. WHEN the cities list has loaded, THE State_Copy SHALL give the `not-covered` body line "Aavi reads the public records of {n} water utilities so far.", and the line "Every US community water system must keep a record of its service lines, so your utility can tell you about yours." before it loads.
6. WHEN a non-answer state arrives, THE Home SHALL keep the hero, hold the Scene still, pause the pulse and dim the pipe to opacity 0.06.
7. WHEN a non-answer state arrives, THE State_Card SHALL appear under the form at maximum width 560px with background `rgba(10,15,24,0.86)`, a 10px backdrop blur, a 1px rule border, radius 8 and padding `20px 24px`.
8. THE State_Card SHALL enter with opacity 0 to 1 and y 12 to 0 over 400 ms with ease-poster, and leave over 200 ms.
9. THE State_Card SHALL show the title in title type and ink, and the body in body type at 17px and ink-2.
10. THE State_Card SHALL announce the title in a live region.
11. WHEN the state is `confirm-address`, THE State_Card SHALL show one full-width choice button with the choice in record type at 15px, left-aligned, with minimum height 52px, padding `14px 16px`, a 1px rule border and radius 8, and a text button "No, let me fix it" that focuses the input.
12. WHEN the state is `more-than-one-address`, THE State_Card SHALL show the choice buttons 8px apart, the text button "None of these", and the line "The list was cut short. If your home is not here, add your ZIP code and try again." WHEN `choicesCut` is true.
13. WHEN a visitor hovers a choice button, THE State_Card SHALL change its border to aavi and its background to aavi at 6 percent.
14. WHEN a visitor chooses a choice, THE Home SHALL post again with `confirm` set to the exact choice text.
15. WHEN the state is `not-covered` and `waterSystems` exists, THE State_Card SHALL list "Water systems that may serve this address:" and each name with "EPA ID {id}" in record type and ink-3.
16. WHEN the state is `could-not-confirm-utility`, THE State_Card SHALL show each utility name as a link followed by " ↗".
17. THE State_Copy SHALL give no state a class, and no state SHALL supply a default class, as safety rule C3 requires.
18. THE State_Copy SHALL produce no string that holds a Banned_Word.

### Requirement 15: Answer moment

**User Story:** As a visitor, I want the camera to move down to my pipe and show each side in its colour, so that the answer is clear and memorable.

#### Acceptance Criteria

1. WHEN an answer reply arrives and Reduced_Motion is off, THE Camera SHALL fade the text column, the billing strip and the header right label out from 0 to 450 ms, moving opacity 1 to 0, y 0 to -24 and blur 0 to 6px with ease-poster.
2. WHEN an answer reply arrives, THE Home SHALL scroll Lenis to the top at once.
3. WHEN an answer reply arrives and Reduced_Motion is off, THE Camera SHALL animate from 0 to 1600 ms the scene container height from the idle height to the answer height, the viewBox to the answer Framing with `power3.inOut`, `#skyline` opacity to 0.35, and `#backlight` to (1020, 600).
4. WHEN an answer reply arrives and Reduced_Motion is off, THE Camera SHALL draw `#overlay-utility` and `#glow-utility` in the utility class colour from 900 to 1500 ms, with dasharray 1000 and dashoffset 1000 to 0 with `power2.out`.
5. WHEN an answer reply arrives and Reduced_Motion is off, THE Camera SHALL draw `#overlay-home` and `#glow-home` in the home class colour in the same way, from 1500 to 2100 milliseconds.
6. WHEN an answer reply arrives and Reduced_Motion is off, THE Answer_Panel SHALL enter from 1400 to 2100 ms with opacity 0 to 1 and y 32 to 0 with ease-poster.
7. WHEN the timeline reaches 2100 ms, THE Answer_Panel SHALL move focus to the class word heading, with `tabIndex` -1 and `preventScroll`.
8. WHILE a Segment class is `lead` after 2100 ms, THE Scene SHALL pulse the glow copy opacity from 0.35 to 0.85 over 1800 ms with ease-in-out, alternating, repeating.
9. WHILE a Segment class is `galvanized-requiring-replacement` after 2100 ms, THE Scene SHALL add a second overlay stroke with dasharray `2 10`, dashoffset 0 to -24 over 1200 ms, linear, repeating, at opacity 0.6.
10. WHILE a Segment class is `unknown` after 2100 ms, THE Scene SHALL flicker the overlay with keyframes 0% 1, 8% 0.25, 12% 0.9, 18% 0.3, 24% 1, 70% 1, 74% 0.45, 78% 1, 100% 1 over 2600 ms, linear, repeating.
11. WHILE a Segment class is `non-lead` after 2100 ms, THE Scene SHALL hold the overlay at opacity 0.9 and resume the pulse on a 4800 ms loop.
12. WHEN a key or click occurs from 0 to 2100 ms, THE Camera SHALL jump the timeline to its end.
13. WHILE Reduced_Motion is on, THE Camera SHALL do one 200 ms crossfade, set the Framing and the strokes at once, draw the ghost once at its risen place with no particles or bob, show rust with no flakes, set the `unknown` overlay to a static dasharray `6 8` with no flicker, and hold the pulse still.
14. WHEN a visitor activates "Look up another address", THE Answer_Panel SHALL leave over 300 ms with y 0 to 16, and THE Ghost_Module SHALL fade the ghost out over 400 ms and stop its loop.
15. WHEN a visitor activates "Look up another address", THE Camera SHALL return to the idle Framing over 1000 ms with `power3.inOut`, bring the text column back from 600 to 1100 ms, clear the overlays and resume the idle pulse.
16. WHEN the return finishes, THE Home SHALL keep the input text, focus the input and select its text.
17. WHILE the viewport is a Desktop, THE Answer_Panel SHALL sit under the Scene with 64px top padding, maximum width 1200px and a 12-column grid with a 32px gap, with a gradient 80px tall that fades the Scene into night-0.
18. WHILE the viewport is a Desktop, THE Answer_Panel SHALL place the overline, address, class word, statement, meaning, records line, notice and button in the left 5 columns, and the whole line card, the two side cards in a row with the Motif 28px between them, the source and the record date in the right 7 columns.
19. THE Answer_Panel SHALL style cards with night-1 background, a 1px rule border, radius 8 and 20px padding.
20. THE Answer_Panel SHALL style the secondary button with transparent background, a 1px rule border, ink text, height 52px, 22px horizontal padding and radius 8, with border and text in aavi on hover.
21. WHILE the viewport is a Small_Screen, THE Answer_Panel SHALL use one column with 20px padding, stack the side cards with the Motif turned 90 degrees between them, and set the class word to 72px.

### Requirement 16: Ghost and flakes

**User Story:** As a visitor, I want a lead answer to feel serious and alive, so that I notice it.

#### Acceptance Criteria

1. THE Ghost_Module SHALL draw on a canvas with the same box as the Scene, `pointer-events: none`, `aria-hidden`, a device pixel ratio capped at 2 and a ResizeObserver that tracks the size.
2. THE Home SHALL load the Ghost_Module by dynamic import only when an answer needs it.
3. THE Ghost_Module SHALL convert world points to screen points each frame through `getScreenCTM`, with one world unit equal to `CTM.a` pixels.
4. THE Ghost_Module SHALL run its loop only while there is something to draw and the tab is visible.
5. THE Ghost_Module SHALL draw the ghost with R = 34 world units: a half circle head of radius R, sides flaring to plus and minus 1.08R at y = 1.7R, and a hem of four scallops each a quadratic dip of `0.22R + 0.08R * sin(t * 3.2 + i * 1.3)`.
6. THE Ghost_Module SHALL fill the ghost with a linear gradient from `rgba(236,255,252,0.62)` at y = -R to `rgba(127,243,225,0)` at y = 1.7R, with shadowBlur 24 world units and shadowColor `rgba(127,243,225,0.55)`.
7. THE Ghost_Module SHALL draw two eyes at (plus and minus 0.34R, -0.12R) with rx 0.11R and ry 0.19R in `rgba(5,7,11,0.88)`, and no mouth.
8. THE Ghost_Module SHALL blink at a random interval of 3800 to 6200 ms, taking ry to 0.02R over 70 ms and back over 90 ms.
9. WHEN the ghost starts, THE Ghost_Module SHALL begin at the emitter plus (0, 0.6R) at scale 0.25 and alpha 0, and over 1800 ms with easeOutCubic move to the emitter plus (-10, -210) at scale 1 and alpha 1.
10. WHEN the ghost starts, THE Ghost_Module SHALL burst 40 steam particles from the emitter.
11. WHILE the ghost has risen, THE Ghost_Module SHALL offset y by `7 * sin(2πt / 3.6 s)`, x by `5 * sin(2πt / 5.2 s)` and rotation by `0.05 rad * sin(2πt / 5.2 s)`.
12. WHILE the ghost shows, THE Ghost_Module SHALL emit wisps from the hem at 90 per second, or 45 per second on a Phone, with vy -10 to -24 world units per second, vx plus or minus 6, life 1400 to 2600 ms and radius 1.4 to 3.2.
13. THE Ghost_Module SHALL raise each wisp alpha to 0.4 over the first 20 percent of its life and then lower it to 0, in colour `rgba(220,255,250,a)` with composite "lighter".
14. THE Ghost_Module SHALL keep at most 400 wisps at once, or 180 on a Phone.
15. WHILE a Segment class is `galvanized-requiring-replacement`, THE Ghost_Module SHALL emit rust flakes at 30 per second at random points along the segment path through `getPointAtLength`.
16. THE Ghost_Module SHALL draw each flake as a square of 1.5 to 3 world units in the grr colour with alpha 0.7 falling to 0, vy +8 to +18, vx plus or minus 3, a slow spin and life 1200 to 2200 ms, with at most 120 at once.
17. WHEN a particle reaches the end of its life, THE Ghost_Module SHALL remove it.
18. THE Ghost_Module tests SHALL use a seeded random and cover the particle caps, the removal at end of life, and the emitter choice of Requirement 13.

### Requirement 17: Accessibility

**User Story:** As a visitor who uses a screen reader, a keyboard or low vision settings, I want every fact in text and every control reachable, so that I can use the page.

#### Acceptance Criteria

1. THE Scene and the Ghost_Module canvas SHALL be `aria-hidden`.
2. THE Home SHALL carry every fact shown on screen in text.
3. THE Home SHALL print the class word with every class colour, so that colour is never the only signal.
4. THE Home SHALL give every text and background colour pair a contrast ratio of at least 4.5 to 1.
5. THE `design.md` document SHALL list the contrast ratio of each such pair.
6. THE Home SHALL make every chip, choice and link a button or a link that a keyboard can reach and activate.

### Requirement 18: Lab

**User Story:** As the head chef, I want a development page that plays any saved reply, so that I can tune the screen without hitting live servers.

#### Acceptance Criteria

1. WHEN `NODE_ENV` is `'production'`, THE Lab pages `app/lab/page.tsx` and `app/lab/frame/page.tsx` SHALL call `notFound()`.
2. THE Lab tests SHALL cover the production case for both pages.
3. THE Lab SHALL read `test/fixtures/live/*.json` from `process.cwd()` at request time.
4. THE Lab SHALL show a 280px left rail with night-1 background and a rule right border, the title "Lab" in Big Shoulders 800 at 28px, and the label "SAVED LIVE REPLIES" with the newest `savedAt`.
5. THE Lab rail SHALL show the group "Answers" with each file name in record type at 13px and a dot in its class colour, the group "Other states", the group "Fixed bodies", and the group "No saved reply yet" as grey tiles.
6. THE Lab "Fixed bodies" group SHALL render `source-unavailable`, `source-changed`, `could-not-confirm-unique-match` and `refused` with `too-many-requests` and no `Retry-After`, from their route bodies.
7. THE Lab "No saved reply yet" group SHALL hold only `could-not-confirm-utility`, because no public building produces it with the ten sources of today. The `galvanized-requiring-replacement` answer and `more-than-one-address` come from saved files.
8. THE Lab controls bar SHALL offer "Replay", "Delay" with 0.4 s, 3 s and 12 s, "Motion" with Full and Reduced, and "Frame" with Desktop and 375 × 812.
9. THE Lab stage SHALL be an iframe of `/lab/frame?f=<file>&d=<ms>&m=<full|reduced>`, at 1440 by 900 scaled by a CSS transform to fit for Desktop, and at 375 by 812 at 1:1 for the narrow frame.
10. WHEN a visitor activates "Replay", THE Lab SHALL reload the iframe.
11. THE `/lab/frame` page SHALL render the real Home with a Lab_Source passed as a prop, and Home SHALL default to the network.
12. THE Lab_Source SHALL answer from the Fixtures after the chosen delay, and find the file whose request matches the address and `confirm`.
13. IF no Fixture matches the request, THEN THE Lab_Source SHALL return a Lab-only reply that shows "No saved reply for this request." and invent no other reply.
14. THE Lab_Source SHALL take `count` and `cities` from the saved count and cities files.
15. THE Lab frame SHALL type the Fixture's address into the input at 40 ms per character starting at 600 ms, and submit.
16. WHEN the Fixture name ends in "-confirmed", THE Lab frame SHALL first get the `confirm-address` or `more-than-one-address` reply and click the first choice after 1200 ms.
17. WHEN the frame motion is "reduced", THE Home SHALL take the Reduced_Motion path through a context that it reads alongside `prefers-reduced-motion`.
18. THE Lab SHALL show under the stage a "Type and colour" sheet with every Token as a swatch with its name, hex and contrast ratio on night-0 computed in code, the hero headline, the four class words in their colours, and body, note, label and record specimens.

### Requirement 19: Testing and checkpoint

**User Story:** As the head chef, I want every logic module tested first and a checkpoint report, so that I can trust the result and review it fast.

#### Acceptance Criteria

1. THE Site SHALL keep the logic in plain TypeScript modules with no DOM, so that each can be tested in node.
2. THE Site SHALL write each module's tests first, run them against the code as it is, and record the failing line in the task before writing the module.
3. THE Site SHALL use an oracle for each test that is not the function under test.
4. THE Site SHALL give each task a "Files:" line.
5. THE Site SHALL split the tasks into waves so that no two tasks in one wave write the same file.
6. THE Site SHALL end the task list with the Checkpoint.
7. THE Site SHALL write only to the files the brief allows: `apps/web/package.json`, `package-lock.json`, `apps/web/postcss.config.mjs`, `apps/web/next.config.ts`, `apps/web/app/layout.tsx`, `apps/web/app/page.tsx`, `apps/web/app/globals.css`, `apps/web/app/icon.svg`, `apps/web/app/lab/**`, `apps/web/src/ui/**`, `apps/web/src/client/**`, `apps/web/src/clientKey.ts`, `apps/web/scripts/save-fixtures.mjs`, `apps/web/scripts/fixture-entries.json`, `apps/web/test/**` and `.kiro/specs/site-hero/**`.
8. THE Site tests SHALL include property tests with fast-check for the Answer_Model segment rule and the Ghost_Module caps.
9. WHEN the Checkpoint runs `npm test` in `apps/web`, THE Checkpoint SHALL report the test count.
10. WHEN the Checkpoint runs `npm run test --workspaces`, THE Checkpoint SHALL report no new failures.
11. WHEN the Checkpoint runs `npm run build` in `apps/web` with `NEXT_DIST_DIR=.next-verify`, THE build SHALL pass, the route list SHALL show `/` and `/lab`, and THE Checkpoint SHALL report First Load JS for `/`.
12. THE Checkpoint SHALL list every task's failing-first line.
13. THE Checkpoint SHALL end by listing the tasks with their waves and files, and then stop.
14. THE `design.md` document SHALL list each choice not covered by the brief under the heading "Choices not in the brief".
15. THE file `brief.md` SHALL stay deleted. Its items live in `design.md` under "Brief values (binding)".
