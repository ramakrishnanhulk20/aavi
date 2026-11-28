# Test count before

- Passed: 1736
- Failed: 0
- Skipped: 0

# Test count after

Checkpoint 15: 181 test files.

- Passed: 1974
- Failed: 0
- Skipped: 1
- Total: 1975

After the repeated-key check was added (spec files may not repeat a key at any depth): 183 test files.

- Passed: 1991
- Failed: 0
- Skipped: 1
- Total: 1992

The one skip is the symbolic-link case in `packages/sources/test/agentScope.test.ts`. It skips only on Windows, and only when a symbolic link cannot be created. The message is "Windows cannot create a symbolic link here (no symlink privilege)". The owner approved it as a platform skip. It runs and must pass on Linux, where the tests job of CI runs.

# Build result

A clean copy was made without `node_modules`, `packages/sources/dist` and `packages/sources/src/registry.generated.ts`. In that copy `npm ci` exited 0 and `npm run build` exited 0. The build regenerated the registry.

# Proof and gate

- `npm run prove` ended with `m3: pass`.
- `npm run gate -- denver` ended with `gate: pass`.
- Denver gate counts: 311470 rows, 9939 lead, 21555 unknown, 279976 non-lead, 0 galvanized-requiring-replacement.
- Compared with the old classification: 0 more severe, 311470 equal, 0 less severe.

# Generated registry is git-ignored

Output of `git check-ignore -v packages/sources/src/registry.generated.ts`:

```
.gitignore:16:packages/sources/src/registry.generated.ts	packages/sources/src/registry.generated.ts
```

# Version

`packages/sources/package.json` says version 0.9.0.

# Scope check, three local runs

Each run used a temporary repository. The working directory is written as `<temp-repo>`.

1. A pull request by a non-agent author. Exit code 0.

```
agent-scope: not an agent pull request
```

2. An agent pull request that adds `packages/sources/sources/testcity.json` and its fixture. Exit code 0. Only the non-lead line is marked TOWARD NON-LEAD.

```
agent-scope: pass
```

3. The same agent pull request, plus an edit to `packages/sources/src/specs.ts`. Exit code 1.

```
agent-scope: fail outside-allowed
```

The throwaway branches and the `testcity` files were removed after the runs. Nothing was pushed.

# Action versions

Both are pinned to a full commit SHA in `.github/workflows/agent-scope.yml`, with the version in a trailing comment.

| Action | Version | Commit SHA |
|---|---|---|
| actions/checkout | v7.0.1 | 3d3c42e5aac5ba805825da76410c181273ba90b1 |
| actions/setup-node | v7.1.0 | 949feb2413d6458794dcd2491c4babbbce0c15c1 |

Each SHA was verified with `git ls-remote` against the action's repository, checking that the tag points at that commit.

# Where each safety rule is enforced

| Rule | File and function | How this feature carries it |
|---|---|---|
| C1 | `packages/sources/src/classify.ts`, `engineKeyFor` and `classify` | A value not on the class map reads unknown. The scope check's `diffClassMaps` in `packages/sources/scripts/agent-scope.ts` treats a removed key as unknown, printed as "unknown (removed)". |
| C2 | `packages/sources/src/classify.ts`, `overallClass` with `SEVERITY_ORDER` | The most severe side wins, and unknown ranks above non-lead. The scope check marks any key whose new class is less severe than the old one. |
| C3 | `packages/sources/src/spec.ts`, `assertValidSpec`; `packages/sources/src/specs.ts`, `register`; `packages/sources/src/feed.ts`, `queryFieldList` | A spec that fails validation never loads, and there is no default `order` or `testBuilding`. A field list failure is a named failure with no partial list. |
| C8 | `packages/sources/src/spec.ts`, `parseSpec` | One validator. The scope check calls `parseSpec` from the build of `main`, and `packages/sources/scripts/gen-registry.ts` reads the same spec files. |
| C13 | `packages/sources/src/spec.ts`, `assertValidSpec` | A spec must carry `publisherPage` as an https link. The page itself is checked by the owner at review, and the scope check prints that confirmation line without failing. |
| C20 | `packages/sources/src/quote.ts`, `quoteLiteral` and `quoteRowId`; `packages/sources/src/where.ts`, `buildCandidateWhere` | Text reaches a query only as a quoted value. The new field list path sends no visitor text. |
| C32 | `.github/CODEOWNERS` and `.github/workflows/agent-scope.yml` | The owner is the code owner of every file, and of `.github/`. The workflow pins its actions by SHA and sets `persist-credentials: false`. Branch protection is still to be switched on (see below). |
| C33 | `packages/sources/scripts/agent-scope.ts`, `checkScope` and `main` | An agent pull request may change only one city's spec and fixtures. Anything else fails with `agent-scope: fail outside-allowed`. The generated registry is git-ignored, so no pull request carries it. |
| C34 | `packages/sources/scripts/agent-scope.ts`, `main` | The check makes no network call and imports nothing from the merge checkout. It reads the spec as text and validates it with the base build. |
| C40 | `packages/sources/scripts/agent-scope.ts`, `printableLine` | Every printed value is JSON-quoted, ASCII-escaped and cut at 200 characters. Git output is never printed raw. No address is written to this report. |

# New read-only metadata path

`queryFieldList` in `packages/sources/src/feed.ts` returns a city's current field names and types, sorted by name. It is exported from `packages/sources/src/index.ts`. Each dialect file holds one field reader: `packages/sources/src/dialects/arcgis.ts`, `packages/sources/src/dialects/socrata.ts` and `packages/sources/src/dialects/ckan.ts`. It reads metadata only, never a home record. Every call goes through `guardedJson` in `packages/sources/src/net.ts`, so it has a timeout, a size cap, a redirect limit and a field count cap (`MAX_FIELD_COUNT`).

# Owner decisions recorded during the run

- `NYS_HASH` was re-pinned after the owner confirmed with `git diff` that each spec file only gained `order` and `testBuilding`.
- A removed class map key now prints the new class "unknown (removed)". It is marked TOWARD NON-LEAD whenever unknown is less severe than the old class. Any key whose new class is less severe is marked.
- Scan exemptions were added by name for `packages/sources/scripts/gen-registry.ts` (it follows the import rule and runs before the build) and `packages/sources/src/registry.generated.ts` (it is git-ignored and built from the spec files).
- All property tests use `RUNS_HEAVY`.
- City keys in `packages/sources/test/prove.test.ts` and `packages/sources/test/prove.demo.test.ts` stay, under Requirement 4.2.
- Five scripts now use `detroitSpec.key` instead of a quoted key.

# Still for the owner

Switch on branch protection and the required checks in GitHub settings, after the workflow has run once. This is out of scope for this work, so it is not done.
