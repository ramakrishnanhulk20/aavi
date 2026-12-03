# Structure

```
apps/web                the site, with the docs at /docs
packages/sources        city specs, the normalizer, the classifier, property tests
  sources/<city>.json   one data file per city, no code
docs/security           the public threat model
.kiro                   specs, steering, hooks, agents
```

The Crew App lives in its own repo, `aavi-watch`. It installs a packed copy of `packages/sources`, so both always run the same normalizer and classifier.

City specs are data that reviewed code reads. Adding a city means adding its JSON file and its test fixtures. The registry in `src/specs.ts` is generated from every file in `sources/*.json`, so nothing is added to it by hand. Run `npm run fingerprint -- <key>` and paste the printed value into the new spec's `fieldsHash`. The scan test fails if a file in `sources/` is missing a working spec.

Test files open with a short comment saying what the file does not cover.

Test fixtures are recorded from live responses, never typed by hand. They hold public buildings and counts only. No family home's address is ever written to a file in this repo.

Name a thing for what it does. No `Helper`, `Manager`, `Utils`, `Enhanced`, `Advanced`, `New`, `Final` or `V2`.
