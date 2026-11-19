# Structure

```
apps/web                the site, with the docs at /docs
packages/sources        city specs, the normalizer, the classifier, property tests
  sources/<city>.json   one data file per city, no code
docs/security           the public threat model
.kiro                   specs, steering, hooks, agents
```

The Crew App lives in its own repo, `aavi-watch`. It installs a packed copy of `packages/sources`, so both always run the same normalizer and classifier.

City specs are data that reviewed code reads. Adding a city means adding its JSON file, its test fixtures, and one import line plus one entry in `src/specs.ts`. The scan test fails if a file in `sources/` is missing from that registry.

Test files open with a short comment saying what the file does not cover.

Test fixtures are recorded from live responses, never typed by hand. They hold public buildings and counts only. No family home's address is ever written to a file in this repo.

Name a thing for what it does. No `Helper`, `Manager`, `Utils`, `Enhanced`, `Advanced`, `New`, `Final` or `V2`.
