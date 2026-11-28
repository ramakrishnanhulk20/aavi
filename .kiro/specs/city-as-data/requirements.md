# Requirements Document

## Introduction

This feature is the first part of milestone M5. It makes a city pure data, and it adds the GitHub check that proves a pull request changed nothing else. The package version becomes 0.9.0.

The onboarding agent, built next in the Crew App, adds a city by opening a pull request. Under C32 and C33 that pull request may touch only that city's spec and its recorded test fixtures. Today it cannot stay inside that limit, because a new city also needs edits in `src/specs.ts`, in `scripts/buildings.ts` and in the privacy scan. This feature removes those edits and adds the check that enforces the limit.

- **Part 1, the city list comes from the folder.** Each spec gains a whole-number `order`. A generator reads `packages/sources/sources/*.json` and writes a git-ignored registry file. `src/specs.ts` keeps its public API and builds its Map from that file.
- **Part 2, each city names its own public test building.** Each spec gains a `testBuilding`. `scripts/buildings.ts`, the recorder and the proof command read it from the specs. The privacy scan keeps the nine known buildings pinned in its own source.
- **Part 3, tests do not count cities.** Tests stop asserting that there are exactly nine cities. They iterate the registry instead.
- **Part 4, code owners and the scope check.** A CODEOWNERS file, a script `scripts/agent-scope.ts`, and a workflow `.github/workflows/agent-scope.yml` with two jobs.

- **Part 5, the field list.** The Crew App runs a daily field check that compares each city's current field names with what its spec expects. `src/feed.ts` gains `queryFieldList(spec, deps)`, and each dialect file gains one function that builds the request and reads the reply. It reads metadata only. No lookup, census or gate behaviour changes.
- **Part 6, how the work is planned and delivered.** Rules for the shape of `tasks.md`, so waves can run side by side without two tasks writing one file.

Out of scope: the Crew App's own daily check (this feature only supplies `queryFieldList`), Norfolk itself, the website, and GitHub settings such as branch protection and required checks. No `git push` is run, and no git command changes `main`.

Safety rules that carry through every requirement below. The numbers are those of `docs/security/threat-model.md`.

- C1. A side reads non-lead only when its whole normalized value is on the city's non-lead list. A city spec is data that fills that list, so the scope check shows every key whose class moves toward non-lead and asks the owner to confirm it.
- C2. The overall class is the most severe side, and unknown ranks above non-lead. The scope check orders classes only by the classifier's own `SEVERITY_ORDER`.
- C3. Every failure is a named non-answer with no class in it. A spec that fails validation never loads, so no code path supplies a default class or a default city.
- C8. One normalizer and one classifier, everywhere. The scope check validates with main's own `parseSpec` and orders with main's own `SEVERITY_ORDER`. It holds no second copy.
- C13. A source is published by its own utility. Each spec records a `publisherPage`, and the scope check prints it for the owner to confirm.
- C20. Visitor text reaches a query only as a quoted value. Nothing in this feature changes a query. Spec names stay plain identifiers.
- C21. Every query and response is bounded. The field list uses the same timeouts, size cap and redirect rules as every other feed read, and a limit gives a named non-answer.
- C32. Agent work is a proposal, and the owner's review is the only way to production. CODEOWNERS makes the owner the required reviewer of every path, and of `.github/` by name.
- C33. An agent pull request can change one city's data and nothing else. The scope check fails any agent pull request that goes outside one city's spec and fixtures, and it prints every changed class-map key from code, with each change toward non-lead marked.
- C34. Agent-written code never runs next to secrets it does not need. The workflow holds no secret and no environment, and it runs the pull request's own code only in the `tests` job.
- C40. Addresses are never logged, stored or sent in a URL. The field list is metadata only (column names and types) and carries no home record. The scope check prints field names, raw class-map keys, classes, the test building and URLs from the spec, and no other address.

Assumptions below are approved and final.

1. A spec's `order` is a whole number from 1 to 9999. The nine current cities keep 1 to 9, in today's registry order.
2. A valid spec key is a lower-case letter followed by up to 31 lower-case letters or digits. All nine current keys fit. The generator, the scope check and the registry share one pattern.
3. The scope check reads its four inputs as four command-line arguments, in the order listed in the Glossary. The workflow passes the pull request author through an environment variable, so event text is never joined into shell text.
4. The scope check lists changed files with rename detection off, so a rename shows as one deleted path and one added path, and both are checked.
5. A pull request may delete a fixture file under `packages/sources/test/fixtures/K/`, because a re-recorded city replaces its fixtures. A pull request may not delete the spec file.
6. An entry that is not a regular file (a symbolic link or a submodule) under an allowed path fails the check, because a link could point outside the allowed paths.
7. The privacy scan allows a new city's own building by reading that city's spec in the working tree. The owner's review line (Requirement 16) is the control against a spec that names a family home.
8. `docs/security/threat-model.md` already holds C32 and C33 and gains no new control from this feature.
9. The field list failure kinds are the existing `FeedFailReason` values from `src/feed.ts` (`FailReason` from `src/net.ts` plus `bad-shape`). No new kind is added.
10. For a CKAN spec with an `addressTable`, the alias is the SQL alias the dialect already uses: `l` for the lead table and `a` for the address table.

## Glossary

- **Spec**: A city's JSON file `packages/sources/sources/<key>.json`, read as data by reviewed code.
- **Spec_Key**: The `key` field of a Spec. It matches the Key_Pattern and equals the file name without `.json`.
- **Key_Pattern**: The regular expression `^[a-z][a-z0-9]{0,31}$`.
- **Known_Nine**: The nine cities `detroit`, `denver`, `philadelphia`, `dallas`, `stlouis`, `dc`, `akron`, `nys` and `pittsburgh`, with orders 1 to 9 in that sequence.
- **Order_Field**: The required whole-number field `order` of a Spec.
- **Test_Building_Field**: The required field `testBuilding` of a Spec. It holds four text fields: `number`, `typedStreet`, `word` and `tail`, the same split form as the Buildings_Module.
- **Validator**: The function `assertValidSpec` and its wrapper `parseSpec` in `src/spec.ts`. A rejection is a `SpecError` that carries the path of the first failing field.
- **Generator**: The script `scripts/gen-registry.ts`.
- **Sources_Folder**: The folder `packages/sources/sources/`.
- **Generated_Registry**: The file `src/registry.generated.ts` that the Generator writes. It holds one static JSON import per Spec and one ordered list.
- **Spec_Registry**: The module `src/specs.ts`. It exports `specs`, `specFor` and `detroitSpec`.
- **Buildings_Module**: The module `scripts/buildings.ts`. It exports `BUILDINGS`, `DEMO` and `buildingAddress`.
- **Recorder**: The script `scripts/record-fixtures.ts`.
- **Prove_Command**: The script `scripts/prove.ts`, run as `npm run prove`.
- **Privacy_Scan**: The test file `test/privacy.test.ts`.
- **Pinned_Buildings**: The nine known buildings and the two demo buildings that the Privacy_Scan writes in its own source and never reads from a Spec or a fixture.
- **City_Key**: The Spec_Key of a city that is not in the Known_Nine.
- **Scope_Check**: The script `scripts/agent-scope.ts` and the code it runs.
- **Agent_Login**: The bot login `aavi-city-agent[bot]`.
- **Scope_Inputs**: The four values the Scope_Check reads, in this order: the pull request author, the bot login, the path of the Base_Checkout and the path of the Merge_Checkout.
- **Base_Checkout**: A checkout of `main`, in which the Scope_Check was built.
- **Merge_Checkout**: A checkout of the pull request's merge commit with full history.
- **Changed_File**: A path reported by git as added, modified, deleted or type-changed between the Base_Checkout's `main` and the merge commit, with rename detection off.
- **Allowed_Paths**: For one Spec_Key K, the path `packages/sources/sources/K.json` and every path under `packages/sources/test/fixtures/K/`.
- **Class_Part**: A part of a Spec that carries a class map, as listed by `declaredParts` in `src/parts.ts`: the whole-line part and each official or raise-only part of each side.
- **Class_Change_List**: The list the Scope_Check prints of every class-map key added, removed or changed between two versions of a Spec.
- **Toward_Non_Lead**: A change where the new class is less severe than the old class by `SEVERITY_ORDER`, whatever the cause, or a key added with the class non-lead. A removed key reads unknown (C1), so its new class is `unknown (removed)` and it is compared as unknown.
- **Scope_Workflow**: The file `.github/workflows/agent-scope.yml`.
- **Code_Owners_File**: The file `.github/CODEOWNERS`.
- **Fake_Fetch**: The scripted fake `fetch` in `test/helpers/fakeFetch.ts` that tests use in place of the network.
- **Delivery_Report**: The builder's final report to the owner.
- **Field_List**: The list of a city's source fields, each as `{ name, type }`, sorted by `name` in code-point order. It is metadata only.
- **Field_List_Query**: The function `queryFieldList(spec, deps)` exported from `src/feed.ts`.
- **Field_List_Outcome**: The result of the Field_List_Query: `{ kind: 'fields', fields }` or `{ kind: 'failed', reason }`, where `reason` is a `FeedFailReason`.
- **Dialect_Field_Reader**: The pair of functions in a dialect file that build the field request URL and read its reply into a Field_List.
- **Tasks_File**: The file `.kiro/specs/city-as-data/tasks.md`.
- **Wave**: A set of tasks in the Tasks_File's dependency graph that have no dependency on one another and can run at the same time.
- **Checkpoint**: A task in the dependency graph that runs a whole-package command and stops the plan until it passes.
- **Repository_Relative_Path**: A path written from the repository root with forward slashes, such as `packages/sources/src/feed.ts`.

## Requirements

### Requirement 1: Every spec carries a whole-number order

**User Story:** As a maintainer, I want each city to say where it sits in the list, so that the list needs no code edit when a city is added.

#### Acceptance Criteria

1. THE Validator SHALL require the Order_Field in every Spec.
2. IF the Order_Field is missing, THEN THE Validator SHALL reject the Spec with a SpecError whose path is `order`.
3. IF the Order_Field is not a number, is not a whole number, is below 1 or is above 9999, THEN THE Validator SHALL reject the Spec with a SpecError whose path is `order`.
4. THE Known_Nine Specs SHALL carry the orders detroit 1, denver 2, philadelphia 3, dallas 4, stlouis 5, dc 6, akron 7, nys 8 and pittsburgh 9.
5. IF two Specs in the Sources_Folder carry the same Order_Field value, THEN THE Generator SHALL fail and SHALL name both file names.
6. FOR ALL values that are not whole numbers from 1 to 9999, including negatives, fractions, zero, text, null, NaN and infinity, THE Validator SHALL reject a Spec that carries the value as its Order_Field.
7. IF the text of a Spec holds an object that writes the same key twice, at any depth, THEN `parseSpec` SHALL reject the Spec with a SpecError whose path is the dotted path of the repeated key, such as `key` or `utilitySide.raiseOnly[0].classMap.PB`. Keys are compared by their decoded value, so `"P\u0042"` and `"PB"` are the same key. The same key in two different objects is allowed. Text that is not valid JSON keeps the SpecError path `spec`.
8. IF a file in the Sources_Folder writes the same key twice in one object, THEN THE Generator SHALL fail, SHALL name the file and the path of the repeated key, and SHALL leave any earlier Generated_Registry unchanged.
9. FOR ALL generated JSON texts, the repeated-key scan SHALL report a repeat exactly when some object in the text writes a key twice, and SHALL name the path of the first repeat in text order, whatever the keys hold, including quotes, backslashes, escapes and non-ASCII characters (invariant).

### Requirement 2: The generator builds the registry from the folder

**User Story:** As a maintainer, I want the registry written from the files in the folder, so that adding a city means adding a file.

#### Acceptance Criteria

1. WHEN the Generator runs, THE Generator SHALL read every file in the Sources_Folder whose name ends in `.json` and SHALL write the Generated_Registry.
2. THE Generated_Registry SHALL hold one static JSON import for each Spec file and one list of those imports sorted by the Order_Field, lowest first.
3. THE Generated_Registry SHALL use static imports only, with no dynamic import and no file system call, so that the web app and the Crew App can bundle the package.
4. THE Generator SHALL write the same Generated_Registry text on every run over the same Sources_Folder, so the output does not depend on the order in which the file system lists files.
5. IF a file name in the Sources_Folder, without `.json`, does not match the Key_Pattern, THEN THE Generator SHALL fail with a message that names the file and the Key_Pattern.
6. IF a Spec's `key` differs from its file name without `.json`, THEN THE Generator SHALL fail with a message that names the file, the file's expected key and the key found.
7. IF a Spec file is not valid JSON, or has no `key` or no Order_Field that the Generator can read, THEN THE Generator SHALL fail with a message that names the file.
8. IF the Generator fails, THEN THE Generator SHALL exit with a non-zero code and SHALL leave any earlier Generated_Registry unchanged.
9. THE Generator SHALL run before `tsc` in the package `build` script and before the type check in the package `test` script.
10. THE `.gitignore` file SHALL list the Generated_Registry, so a pull request never carries it.
11. WHEN the Generator is given a temporary copy of the Sources_Folder that holds one extra valid Spec, THE Generator SHALL include that Spec and SHALL place it by its Order_Field.
12. FOR ALL sets of Specs with distinct orders, THE order of the keys in the Generated_Registry list SHALL equal the keys sorted by Order_Field (invariant), whatever order the files were created in.

### Requirement 3: The registry module keeps its public API

**User Story:** As a developer of the web app and the Crew App, I want `specs`, `specFor` and `detroitSpec` to work as they do today, so that no caller changes.

#### Acceptance Criteria

1. THE Spec_Registry SHALL export `specs` as a Map in the order of the Generated_Registry list, `specFor` and `detroitSpec`, with the same types and the same behavior as before this feature.
2. WHEN the Spec_Registry loads, THE Spec_Registry SHALL validate every Spec with the Validator and SHALL throw if one fails, so a bad Spec is never served (C3).
3. IF a Spec's key differs from the name it is registered under, THEN THE Spec_Registry SHALL throw.
4. WHEN `specFor` receives a name that is not an own key of the Map, including `constructor` and `__proto__`, THE Spec_Registry SHALL return undefined.
5. THE Spec_Registry SHALL name no city by key, and SHALL still export `detroitSpec` by looking up the key `detroit`.
6. FOR ALL Spec files in the Sources_Folder, THE Spec in `specs` under that file's key SHALL equal the result of `parseSpec` over that file's text (round trip from file to registry).

### Requirement 4: No other file names a city

**User Story:** As a maintainer, I want one place per city, so that a pull request for one city touches nothing else.

#### Acceptance Criteria

1. THE files under `packages/sources/src/` and `packages/sources/scripts/` SHALL NOT name a city by key, except `detroit` in `detroitSpec` (Requirement 3.5) and in the Recorder's refusal of Detroit (Requirement 7.2).
2. THE test files SHALL name a city by key only where a test pins known facts about one of the Known_Nine on purpose.
3. A scan test SHALL fail when a file under `src/` or `scripts/`, other than those named in criterion 1, contains a Known_Nine key as a quoted string.
4. WHEN a Spec file is added to the Sources_Folder, THE package SHALL need no edit under `src/` and no edit under `scripts/` for that city to be registered, built, proved and recorded.

### Requirement 5: Every spec names its own public test building

**User Story:** As a maintainer, I want each city's test building to live in its spec, so that adding a city never edits a shared table.

#### Acceptance Criteria

1. THE Validator SHALL require the Test_Building_Field in every Spec, as an object with exactly the four fields `number`, `typedStreet`, `word` and `tail`.
2. IF the Test_Building_Field is missing, is not an object, lacks one of the four fields or holds another field, THEN THE Validator SHALL reject the Spec with a SpecError whose path names the Test_Building_Field or the field.
3. IF one of the four fields is not text, is empty, is longer than 64 characters, or holds a character outside printable ASCII, THEN THE Validator SHALL reject the Spec with a SpecError whose path is `testBuilding.<field>`.
4. IF the `number` field holds anything other than one to six ASCII digits, THEN THE Validator SHALL reject the Spec with a SpecError whose path is `testBuilding.number`.
5. IF one of the four fields holds a control character, a double quote, a backslash, an angle bracket, a brace or a line break, THEN THE Validator SHALL reject the Spec with a SpecError whose path is `testBuilding.<field>`, so the field is plain text (C20).
6. THE Known_Nine Specs SHALL carry the nine current `testBuilding` values, moved from the Buildings_Module without change.
7. FOR ALL values outside the rules in criteria 3 to 5, THE Validator SHALL reject a Spec that carries the value in a Test_Building_Field.

### Requirement 6: The buildings module reads the specs

**User Story:** As a maintainer, I want `BUILDINGS` built from the specs, so that the table cannot drift from them.

#### Acceptance Criteria

1. THE Buildings_Module SHALL build `BUILDINGS` from the Test_Building_Field of every Spec in `specs`, keyed by Spec_Key.
2. THE Buildings_Module SHALL keep `DEMO` and `buildingAddress` as they are.
3. THE Buildings_Module SHALL hold no full street address of a Known_Nine city.
4. WHEN `BUILDINGS` is built from the Known_Nine Specs, THE result for each of the nine keys SHALL equal the building it held before this feature, field for field.
5. FOR ALL Specs in `specs`, THE `BUILDINGS` entry for the Spec's key SHALL equal that Spec's Test_Building_Field.
6. THE `BUILDINGS` table SHALL be read-only, and SHALL hold no entry for a key that is not in `specs`.

### Requirement 7: The recorder takes the building from the spec

**User Story:** As a maintainer, I want the recorder to use the spec's own building, so that a new city records without a code edit.

#### Acceptance Criteria

1. WHEN the Recorder is given a key in `specs`, THE Recorder SHALL use the Test_Building_Field of that Spec as the building to look up.
2. IF the key is `detroit`, THEN THE Recorder SHALL refuse with `unknown-source`, make no network call and write nothing, so Detroit's fixtures are never rewritten.
3. IF the key is not in `specs`, THEN THE Recorder SHALL refuse with `unknown-source`, make no network call and write nothing.
4. THE Recorder SHALL write a city's fixtures only under a folder named for its Spec_Key, and the key SHALL be checked against the Key_Pattern before it becomes a path part.
5. THE Recorder's address check SHALL be built from the Spec's `number` and `word` fields, and SHALL keep its existing rule that the word ends at a word edge.
6. THE Recorder SHALL print only file names and failure kinds (C40).

### Requirement 8: The proof command reads the buildings table

**User Story:** As the owner, I want the proof to cover every registered city, so that a new city is proved without a code edit.

#### Acceptance Criteria

1. THE Prove_Command SHALL read its test buildings only through the Buildings_Module's `BUILDINGS`.
2. THE Prove_Command SHALL run one block for each Spec in `specs`, in registry order, and then the demo block.
3. THE Prove_Command SHALL need no change other than reading `BUILDINGS`, and SHALL end with `m3: pass` when every block passes and `m3: fail` otherwise.
4. WHEN `BUILDINGS` has no entry for a key in `specs`, THE Prove_Command SHALL report that source as failed with the kind `no-building`. Requirement 5 makes this state unreachable for a loaded Spec, and the check stays as a second guard (C3).

### Requirement 9: The privacy scan pins the nine and allows a new city its own files

**User Story:** As the owner, I want the scan to stay strict, so that no family home reaches the repository.

#### Acceptance Criteria

1. THE Privacy_Scan SHALL keep the Pinned_Buildings written in its own source, and SHALL NOT read any of them from a Spec or a fixture.
2. IF the Test_Building_Field of a Known_Nine Spec differs from that city's pinned value, THEN THE Privacy_Scan SHALL fail and SHALL name the city.
3. WHERE a Spec belongs to a City_Key, THE Privacy_Scan SHALL allow that Spec's own Test_Building_Field only in `sources/<key>.json` and in files under `test/fixtures/<key>/`.
4. IF a City_Key's building appears in any other file, including another city's folder, a top-level fixture file, `src/`, `scripts/` or a test source, THEN THE Privacy_Scan SHALL fail and SHALL name the file.
5. IF an address-shaped text that is not allowed by criteria 1 and 3 appears in the package or in `.kiro/specs`, THEN THE Privacy_Scan SHALL fail and SHALL name the file, as before this feature.
6. THE Privacy_Scan SHALL keep every allowance it holds today, unchanged, for the Known_Nine, the demo buildings, the Broadway fixture, the Akron layer name, the SQL limit and the where patterns.
7. FOR ALL planted address-shaped lines outside an allowed file, THE Privacy_Scan SHALL report the planted file.

### Requirement 10: Tests iterate the registry

**User Story:** As a maintainer, I want tests that survive a tenth city, so that adding a city never breaks a count.

#### Acceptance Criteria

1. THE test suite SHALL NOT assert that `specs` holds exactly nine entries, nor compare it with a fixed key list, outside the one test in criterion 2.
2. THE test suite SHALL hold one test that asserts the Known_Nine keys are present in `specs` and are its first nine keys, in the order of Requirement 1.4.
3. THE per-city tests, including `cities.replay`, the prove tests and the accuracy tests, SHALL iterate the registry, and every registered Spec SHALL have a fixture folder and pass the same checks as the nine.
4. THE test suite SHALL hold one test that copies the Sources_Folder to a temporary folder, drops one extra valid Spec with an unused order into the copy, runs the Generator over the copy, and asserts that the Spec is included and sorted by its Order_Field.
5. THE test suite SHALL hold Generator tests for a file name that fails the Key_Pattern, a key that differs from its file name, and a duplicate order, each failing with a message that names the file.
6. THE test suite SHALL hold Validator tests for the Order_Field and the Test_Building_Field, covering missing, wrong type, lower and upper bounds, and non-plain text.
7. THE test suite SHALL hold Privacy_Scan tests for a changed pinned building, a City_Key's own building in its own files only, and a planted address elsewhere.
8. THE `npm test` run SHALL report at least as many tests as the run before this feature, with 0 failed and 0 skipped.

### Requirement 11: Code owners

**User Story:** As the owner, I want my review required on every path, so that no agent pull request merges without me.

#### Acceptance Criteria

1. THE Code_Owners_File SHALL hold exactly two lines: `* @ramakrishnanhulk20` and `/.github/ @ramakrishnanhulk20`.
2. A test SHALL read the Code_Owners_File and assert those two lines and no other line.

### Requirement 12: The scope check ignores pull requests that are not the agent's

**User Story:** As the owner, I want the check to pass for my own pull requests, so that it blocks only the agent.

#### Acceptance Criteria

1. THE Scope_Check SHALL read the four Scope_Inputs from its command-line arguments, in the order given in the Glossary.
2. IF the Scope_Check receives fewer or more than four arguments, or an argument is empty, THEN THE Scope_Check SHALL print a usage line and exit with code 2, and SHALL run no git command.
3. WHEN the pull request author differs from the bot login, THE Scope_Check SHALL print `agent-scope: not an agent pull request`, run no git command and exit with code 0.
4. THE Scope_Check SHALL compare the author with the bot login as exact, case-sensitive text.
5. THE Scope_Check SHALL run from a build of `main` and SHALL NOT import or run any file from the Merge_Checkout, other than reading the changed Spec as text.

### Requirement 13: The scope check keeps an agent pull request to one city's files

**User Story:** As the owner, I want the agent's pull request limited to one city's spec and fixtures, so that I review data and nothing else (C33).

#### Acceptance Criteria

1. WHEN the author is the bot, THE Scope_Check SHALL list the Changed_Files between `main` and the merge commit in the Merge_Checkout.
2. THE Scope_Check SHALL pass this step only when every Changed_File belongs to the Allowed_Paths of exactly one Spec_Key K, and K matches the Key_Pattern.
3. IF a Changed_File is outside the Allowed_Paths of K, including a file under `src/`, `scripts/`, `.github/`, `packages/sources/test/` outside `fixtures/K/`, any `package.json`, any lockfile, `docs/` or any other path, THEN THE Scope_Check SHALL fail and SHALL print each offending path on its own line.
4. IF the Changed_Files belong to more than one Spec_Key, THEN THE Scope_Check SHALL fail and SHALL print each path that does not belong to the first key found in sorted order, so the output names each offending path.
5. IF `packages/sources/sources/K.json` is deleted, THEN THE Scope_Check SHALL fail and SHALL print that path.
6. IF a Changed_File under an Allowed_Path is not a regular file in the merge commit, THEN THE Scope_Check SHALL fail and SHALL print that path.
7. IF the pull request changes no file, THEN THE Scope_Check SHALL fail with the message `agent-scope: no changed files`.
8. IF a git command fails, times out, or prints more than 1 MiB, THEN THE Scope_Check SHALL fail with a named kind and SHALL print no partial result (C21).
9. THE Scope_Check SHALL print the path of a Changed_File as JSON-quoted, ASCII-escaped text, cut at 200 characters.
10. FOR ALL sets of Changed_Files that include a path outside the Allowed_Paths of a single key, THE Scope_Check SHALL fail (invariant).

### Requirement 14: The scope check validates the pull request's spec with main's validator

**User Story:** As the owner, I want the agent's spec checked by the rules on `main`, so that the agent cannot change the rules it is checked by.

#### Acceptance Criteria

1. WHEN the Changed_Files pass Requirement 13, THE Scope_Check SHALL read the pull request's `packages/sources/sources/K.json` as text from the Merge_Checkout and SHALL validate it with `parseSpec` from its own build of `main`.
2. IF `parseSpec` throws, THEN THE Scope_Check SHALL fail and SHALL print the SpecError's path, and SHALL NOT print the Spec's text.
3. IF the Spec's `key` differs from K, THEN THE Scope_Check SHALL fail and SHALL print the path `key`.
4. IF the pull request changes fixture files under `fixtures/K/` but not `K.json`, THEN THE Scope_Check SHALL validate the `K.json` already in the Merge_Checkout the same way.
5. THE Scope_Check SHALL NOT make a network call.

### Requirement 15: The scope check prints every class change from code

**User Story:** As the owner, I want a list of every raw value whose class changed, made by code, so that I do not depend on the agent's description (C33, C1).

#### Acceptance Criteria

1. WHEN the checks of Requirements 13 and 14 pass, THE Scope_Check SHALL print the Class_Change_List for K.
2. THE Scope_Check SHALL build the Class_Change_List from two Spec versions: the Spec K in `main`, if it exists, and the pull request's Spec K.
3. THE Scope_Check SHALL compare the class map of every Class_Part of both versions, matching parts by their path from `declaredParts`.
4. FOR EACH raw key added, removed or changed, THE Scope_Check SHALL print one line that names the part path, the raw key, the old class or `none` for an added key, and the new class or `unknown (removed)` for a removed key.
5. WHEN K does not exist in `main`, THE Scope_Check SHALL print every raw key of every Class_Part as added.
6. WHEN a part exists in only one version, THE Scope_Check SHALL print every key of that part as added or as removed.
7. IF a change is Toward_Non_Lead by `SEVERITY_ORDER`, whatever the cause, or a key is added with the class non-lead, THEN THE Scope_Check SHALL end that line with `TOWARD NON-LEAD: the owner must confirm this from the city's own documentation`. For a removed key, the comparison uses unknown against the old class, so removing a lead key or a galvanized-requiring-replacement key is marked and removing a non-lead key is not.
8. THE Scope_Check SHALL print each raw key JSON-quoted, ASCII-escaped and cut at 200 characters, so a value from a city is shown as data (C41).
9. THE Scope_Check SHALL print the lines in a fixed order: by part path as the Spec declares it, then by raw key in code-point order.
10. WHEN the two versions have identical class maps, THE Scope_Check SHALL print `class changes: none`.
11. THE Class_Change_List SHALL never fail the check.
12. FOR ALL pairs of class maps, THE set of printed keys SHALL equal the keys whose class differs between the two maps, including keys present in one map only (metamorphic property over a reference diff).
13. FOR ALL pairs of class maps, THE lines marked Toward_Non_Lead SHALL be exactly the keys whose new class has a lower severity than the old class, with a removed key read as unknown, plus the keys added as non-lead.

### Requirement 16: The scope check prints the lines the owner must confirm

**User Story:** As the owner, I want the test building and the publisher page put in front of me, so that I confirm the two things code cannot judge (C13, C40).

#### Acceptance Criteria

1. WHEN the checks of Requirements 13 and 14 pass, THE Scope_Check SHALL print the Spec's Test_Building_Field as one line, the fields joined as `number typedStreet, tail`, followed by `the owner must confirm this is a public or commercial building, not a home`.
2. WHEN the checks of Requirements 13 and 14 pass, THE Scope_Check SHALL print the Spec's `publisherPage`, followed by `the owner must confirm this page is the utility's own (C13)`.
3. THE Scope_Check SHALL print the test building line and the publisher page line for review only, and neither SHALL cause a failure.

### Requirement 17: The scope check's output and exit codes

**User Story:** As the owner, I want a clear pass or fail and no leaked data, so that the check log is safe to read and to hand to an agent.

#### Acceptance Criteria

1. IF any step of Requirement 13 or 14 fails, THEN THE Scope_Check SHALL exit with code 1 and SHALL print a final line that starts with `agent-scope: fail`.
2. WHEN every step of Requirement 13 and 14 passes, THE Scope_Check SHALL exit with code 0 and SHALL print a final line `agent-scope: pass`.
3. THE Scope_Check SHALL print only: field names, the raw class-map keys, the class names, the Spec's Test_Building_Field line, the Spec's `publisherPage`, the SpecError path, changed file paths and fixed message text (C40).
4. THE Scope_Check SHALL print no address other than the Spec's own Test_Building_Field line, and no fetch time, token, environment value or file content.
5. THE Scope_Check SHALL cut every printed line at 200 characters.
6. THE Scope_Check SHALL bound every git command by a timeout of 60 seconds and an output cap of 1 MiB (C21).
7. FOR ALL runs, THE output SHALL contain no line that holds an address, other than the Test_Building_Field line, when the pull request's fixture files hold addresses.
8. THE Scope_Check tests SHALL build their git repositories in a temporary folder and SHALL remove it afterwards.

### Requirement 18: The workflow runs two jobs without secrets

**User Story:** As the owner, I want the check to run on every pull request without secrets and without the pull request's own code in the check, so that an agent branch cannot reach production (C34).

#### Acceptance Criteria

1. THE Scope_Workflow SHALL define two jobs, named `agent-scope` and `tests`.
2. THE Scope_Workflow SHALL trigger on `pull_request` with the default activity types, SHALL NOT use `pull_request_target`, and SHALL NOT set a `paths` or `branches` filter.
3. THE Scope_Workflow SHALL NOT set an `if` condition on either job or any step.
4. THE Scope_Workflow SHALL set top-level `permissions` to `contents: read`.
5. THE Scope_Workflow SHALL NOT reference `secrets`, SHALL NOT set an `environment`, and SHALL NOT set a `permissions` entry that raises any scope.
6. THE `agent-scope` job SHALL check out `main` into `base/` and the pull request merge commit into `pr/` with `fetch-depth: 0`, set up Node 22, run `npm ci` and `npm run build` in `base/`, and run the built Scope_Check from `base/` with the pull request author taken from `github.event.pull_request.user.login`.
7. THE `agent-scope` job SHALL pass the author to the Scope_Check through an environment variable and a quoted shell expansion, and SHALL NOT join event text into shell script text.
8. THE `agent-scope` job SHALL run no code from `pr/`.
9. THE `tests` job SHALL check out the merge commit, set up Node 22, run `npm ci`, `npm run build` and `npm test`, with no secret.
10. THE `tests` job SHALL run no test that needs the network, and the tests SHALL keep using the Fake_Fetch.
11. A test SHALL parse the Scope_Workflow and assert criteria 1 to 5, 7, 8 and 12, including that the file text holds neither `pull_request_target` nor `secrets`.
12. THE Scope_Workflow SHALL set `persist-credentials: false` on every `actions/checkout` step, in both jobs, so no step leaves GitHub's token in a checkout.

### Requirement 19: Action versions are pinned

**User Story:** As the owner, I want every action pinned to a commit, so that a moved tag cannot change what runs.

#### Acceptance Criteria

1. THE Scope_Workflow SHALL pin every `uses` entry to a full 40-character commit SHA.
2. THE Scope_Workflow SHALL place the action's version in a comment on the same line as the pinned SHA.
3. A test SHALL assert that every `uses` entry in `.github/workflows/` matches criteria 1 and 2.

### Requirement 20: Build, ignore rules and version

**User Story:** As a maintainer, I want one build that always regenerates the registry, so that a fresh clone builds.

#### Acceptance Criteria

1. THE package `build` script SHALL run the Generator before `tsc`, and THE package `test` script SHALL run the Generator before the type check.
2. THE `.gitignore` file SHALL ignore `packages/sources/src/registry.generated.ts`.
3. WHEN a clean clone runs `npm ci` and `npm run build`, THE build SHALL succeed with no Generated_Registry present before it starts.
4. THE package version SHALL be 0.9.0 in `packages/sources/package.json`, in the lockfile entries for the package, and in every test that pins the version.
5. THE package SHALL still pack with `dist` and `sources` and without the recorder, as before, and the Generated_Registry's compiled form SHALL be inside `dist`.
6. THE Scope_Check script SHALL ship in `dist/scripts`, as the other scripts do, and SHALL be run by the package script `node --dns-result-order=ipv4first dist/scripts/agent-scope.js`.

### Requirement 21: Delivery and verification

**User Story:** As the owner, I want the facts behind "done", so that I can review without re-running everything.

#### Acceptance Criteria

1. WHEN the work is done, THE Delivery_Report SHALL state the counts from `npm run build` and `npm test`, with 0 failed and 0 skipped, and the test count before and after.
2. WHEN the work is done, `npm run prove` SHALL end with `m3: pass`, and `npm run gate -- denver` SHALL print `gate: pass`.
3. WHEN the work is done, THE Delivery_Report SHALL state that the Generated_Registry is git-ignored, with the output of `git check-ignore` for it.
4. THE Delivery_Report SHALL show the Scope_Check's output for three local runs: a pull request with a non-bot author; a pull request by the bot that adds a fake key `testcity` as one Spec and one fixture file, on a throwaway branch that is deleted afterwards; and a pull request by the bot that also edits `src/specs.ts`.
5. THE builder SHALL NOT run `git push` and SHALL NOT run a git command that changes `main`.
6. THE builder SHALL delete every branch it created for the local runs, and SHALL remove the fake `testcity` files from the working tree.
7. THE Delivery_Report SHALL name the file and function that enforces each of C1, C2, C3, C8, C13, C20, C32, C33, C34 and C40 as this feature carries them.
8. THE Delivery_Report SHALL list the action versions and their commit SHAs, and how each SHA was verified.
9. THE Delivery_Report SHALL hold no local path: no drive letter, no user folder name and no absolute path. THE Delivery_Report SHALL write every path as a Repository_Relative_Path.
10. WHEN the Delivery_Report quotes command output, including the three Scope_Check runs and `git check-ignore`, THE Delivery_Report SHALL replace any absolute path in that output with its Repository_Relative_Path before quoting it.

### Requirement 22: The field list for the Crew App's daily field check

**User Story:** As the Crew App's daily field check, I want one call that returns a city's current field names and types, so that a renamed or dropped column is found before a visitor gets a wrong answer.

#### Acceptance Criteria

1. THE Feed module in `src/feed.ts` SHALL export the Field_List_Query, which takes a spec and `deps` and returns a Field_List_Outcome.
2. WHEN the Field_List_Query succeeds, THE Field_List_Query SHALL return `{ kind: 'fields', fields }` with each field as `{ name, type }`, both text, sorted by `name` in code-point order.
3. THE Field_List_Query SHALL pick the Dialect_Field_Reader by the spec's dialect, and each dialect file SHALL hold exactly one Dialect_Field_Reader.
4. WHEN the spec's dialect is ArcGIS, THE ArcGIS Dialect_Field_Reader SHALL request the layer URL with `f=json` and SHALL read `name` and `type` from each entry of the reply's `fields` array.
5. WHEN the spec's dialect is Socrata, THE Socrata Dialect_Field_Reader SHALL request `/api/views/<id>.json` on the spec's own host, where `<id>` is the dataset id taken from the spec's endpoint, and SHALL read `fieldName` and `dataTypeName` from each entry of the reply's `columns` array.
6. WHEN the spec's dialect is CKAN and the spec has no `addressTable`, THE CKAN Dialect_Field_Reader SHALL call `datastore_search` for the spec's `resource` with `limit=0` and SHALL read `id` and `type` from each entry of `result.fields`.
7. WHEN the spec's dialect is CKAN and the spec has an `addressTable`, THE Field_List_Query SHALL read both the lead resource and the address resource, each with `limit=0`, and SHALL prefix each field name with its table's alias and a dot (`l.` or `a.`, Assumption 10) before sorting the combined list.
8. IF either of the two CKAN reads in criterion 7 fails, THEN THE Field_List_Query SHALL return that read's failure and no partial Field_List (C21).
9. THE Field_List_Query SHALL read each reply through the same guarded JSON read, with the same timeout from `timeoutFor`, the same size cap, the same redirect rule and the same certificate checks as the other feed reads (C21).
10. IF the guarded read fails, THEN THE Field_List_Query SHALL return `{ kind: 'failed', reason }` with the `FailReason` from `src/net.ts` unchanged (`scheme`, `timeout`, `too-large`, `tls`, `redirect-host`, `http-status`, `network`, `bad-json` and the rest of that type).
11. IF the reply has no `fields` or `columns` list, the list is not an array, an entry is not an object, an entry has no text `name`, or an entry has a `type` that is not text, THEN THE Field_List_Query SHALL return `{ kind: 'failed', reason: 'bad-shape' }` and no partial Field_List (C3).
12. IF two entries in one table carry the same name, THEN THE Field_List_Query SHALL return `{ kind: 'failed', reason: 'bad-shape' }`.
13. IF a list holds more than 2000 entries, THEN THE Field_List_Query SHALL return `{ kind: 'failed', reason: 'bad-shape' }`, so the list is bounded (C21).
14. THE Field_List_Query SHALL send no visitor text, no address and no row id, and SHALL return no home record. The Field_List is metadata only (C40).
15. THE Field_List_Query SHALL send the Socrata app token only to the spec's own host, as the other feed reads do.
16. THE Field_List_Query and the Dialect_Field_Readers SHALL change no behaviour of lookup, census, the gate or any other existing function.
17. THE tests for the Field_List_Query SHALL use the scripted Fake_Fetch, and SHALL cover each dialect's good reply, a CKAN spec with an `addressTable`, a reply missing `fields` or `columns`, a non-array list, an entry with no `name`, an oversized reply, a duplicate name, and a transport failure.
18. FOR ALL lists of valid fields in any order, THE Field_List_Query SHALL return the same fields sorted by `name`, and returning the list again SHALL give an identical result (idempotence and order invariant).
19. FOR ALL replies that are not valid for the dialect, THE Field_List_Query SHALL return a `failed` outcome and never a `fields` outcome (error condition property).

### Requirement 23: The shape of the tasks file

**User Story:** As the owner, I want a task list that can run in waves without file clashes and that proves itself as it goes, so that I can review each step and trust the checkpoints.

#### Acceptance Criteria

1. THE Tasks_File SHALL give every task and every sub-task a line `- Files: ...` that lists every file the task writes, each as an exact Repository_Relative_Path, or the line `- Files: none` when the task writes no file.
2. THE Tasks_File SHALL order its tasks in a dependency graph, and no two tasks in the same Wave SHALL list the same path in their `- Files:` lines.
3. THE Tasks_File SHALL place every test task after the task that writes the source files it tests.
4. THE Tasks_File SHALL end every test task with a step that runs the task's own test file with `npx vitest run <file>`, and SHALL treat the task as done only when that file passes.
5. THE Tasks_File SHALL keep the type-checked `npm test` for the Checkpoints, and SHALL NOT use it as a per-task completion step.
6. THE Tasks_File SHALL place its Checkpoints inside the dependency graph: one where `npm run build` compiles with no error, and one right before the final task where `npm test` passes with 0 failed and 0 skipped.
7. THE Tasks_File SHALL mark every property test and every example test as a required task, and SHALL NOT mark any task optional.
8. THE Tasks_File SHALL write every path as a Repository_Relative_Path.
