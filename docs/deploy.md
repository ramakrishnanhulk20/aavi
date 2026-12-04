# Deploying the site

This guide lists what to enter in Vercel and how to run the database scripts. It holds names only. No real value belongs in this file.

## Vercel project settings

| Setting | Value |
| --- | --- |
| Root Directory | `apps/web` |
| Node.js Version | 24.x |
| Install Command | `npm ci --prefix ../..` |
| Build Command | `npm run build --prefix ../..` |

The install command runs from the repository root, so npm installs every workspace. The build command runs the root `build` script. That script builds `@aavi/sources` first and `@aavi/web` second, so the site never builds against a stale copy of the normalizer and classifier.

Turn on "Include source files outside of the Root Directory in the Build Step", because the site needs `packages/sources`.

## Environment variables

Add these four names. Set each one for Production only. Leave Preview and Development unchecked.

- `DATABASE_URL`
- `KV_REST_API_URL`
- `KV_REST_API_TOKEN`
- `SOCRATA_APP_TOKEN`

`.env.example` in the repository root lists every name the code reads. A variable that holds a secret never gets a `NEXT_PUBLIC_` prefix.

## Run the site locally

You can run the site, its pages and its four routes on your own machine.

1. Run `npm ci` from the repository root.
2. Copy `.env.example` from the repository root to `apps/web/.env.local` (Next.js reads env files only from `apps/web`) and fill in the four names the site reads: `DATABASE_URL`, `KV_REST_API_URL`, `KV_REST_API_TOKEN` and `SOCRATA_APP_TOKEN`. Use the read-only database string, as in Vercel. The file stays out of git.
3. Build the engine once with `npm run build` from the repository root, because the site reads `@aavi/sources` through its built output.
4. From `apps/web`, run `npm run dev`. The site answers at `http://localhost:3000` and the routes at `http://localhost:3000/api/<route>`.

## Ignored Build Step

Set the Ignored Build Step so that only the production branch builds. Any other branch skips the build.

This setting lives in Vercel's project settings, under Git. It is not in a file in this repository. Check it in the Vercel dashboard after any change to the project.

## Database credentials

The site only reads the store. `DATABASE_URL` holds the connection string of the read-only role, `aavi_reader`, that `setup.mjs` creates.

The writer string, for the `aavi_writer` role, never goes in the Vercel project. Only the Crew App's census push uses it.

The Vercel project must never hold an owner-role credential. It must never hold a credential that a Vercel integration created for the database either, because those carry owner rights.

The owner credential is used only from your own terminal, for the two scripts below, and is never saved to a file in the repository.

## Run the setup script

`apps/web/db/setup.mjs` creates the tables, a read-only role and an insert-only role. Run it from the repository root, after `npm ci`.

1. Set `DATABASE_OWNER_URL` in the terminal session to the owner connection string. Do not put it in `.env` and do not paste it into Vercel.
   The owner URL must end with no query or with exactly `?sslmode=verify-full`. `setup.mjs` and `migrate.mjs` refuse any other query.

   Neon's default string ends with a query that carries `sslmode=require` and `channel_binding=require`. Change it in two steps: remove the whole query, then add `?sslmode=verify-full` or leave the end bare. The result looks like this:

   ```
   postgresql://<user>:<password>@<host>/<database>?sslmode=verify-full
   ```

2. Run `node apps/web/db/setup.mjs <readerFile> <writerFile>`, where each file name is a new path outside the repository.
3. The script prints `created` or `exists` and nothing else. It writes the two connection strings to those files, readable by you only.
4. Copy the reader string into `DATABASE_URL` in Vercel. Do not copy the writer string into Vercel. Give it to the Crew App's census push only. Then delete both files.

If a role already exists, the script stops. Run it again with `--rotate` before the two file names to give each role a new password.

## Run the attack script

`apps/web/db/attack.mjs` tries things the database must refuse, such as an update, a delete or a row dated tomorrow. It prints one line per attempt and exits with code 1 if the database accepts any of them.

1. Set `WRITER_URL` and `READER_URL` in the terminal session to the two strings the setup script wrote.
2. Run `node apps/web/db/attack.mjs`.
3. Run it again after every schema change and every `--rotate`.

## Check the live site

After the first production build, run this from the repository root:

```
npm run prove:live -- --base https://<domain>
```

Replace `<domain>` with the production domain. The command makes real requests to the live site and reports each check. A failed check means the deploy is not ready.
