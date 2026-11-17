# Tech

- TypeScript in strict mode, ES modules, Node 22 or newer.
- npm workspaces. Exact versions in the lockfile, latest stable, no pre-release.
- `packages/sources`: the one normalizer and classifier. The site and the Crew App both use it and never copy it.
- Tests: vitest and fast-check. Property tests are required, never optional.
- Site: Next.js on Vercel. Server routes only for outside calls.
- Crew App: its own repo, `aavi-watch`, runs on Linux. Scheduled work that needs no reasoning is a `command` job, so it spends no credits.
- No runtime dependencies in `packages/sources`. It uses the built-in `fetch`.
- Store: hosted Postgres, daily counts only. The answer path never reads it.

## Outside services
- ArcGIS REST: always send `f=json`, `inSR=4326` and `units=esriSRUnit_Meter`. Enterprise servers default to feet.
- Socrata: `/resource/<id>.json` (SODA 2.1). Send `X-App-Token` when one is set.
- CKAN datastore: Pittsburgh only.
- Census geocoder: server side only, no CORS, about 1.3 seconds a call. `matchedAddress` is our address normalizer, on both sides of every comparison.
- EPA water system boundaries: to find which utility serves a point.

Every call has a timeout, a size cap and a row limit. Certificates are always checked. A redirect to another host is refused.

Secrets live in `.env` on the server. `.env.example` lists every name. Nothing secret ever gets a `NEXT_PUBLIC_` prefix.
