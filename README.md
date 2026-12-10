# Club Retro

React 19 + Vite storefront with an Express 5 API, Supabase PostgreSQL, and private Supabase Storage. Cloudflare Workers serves the API and static frontend from one address. Checkout opens WhatsApp; no payment gateway is involved.

## Requirements

- Node.js 22.13 or later and npm.
- Cloudflare **Workers Free** and **Supabase Free** accounts.
- An existing Git repository for optional automatic deployment.

The production runtime never opens SQLite or saves uploads to local disk. SQLite is used only by the one-time importer and regression-test fixtures.

## 1. Install and configure

```sh
npm ci
```

If you do not already have `.env`, copy `.env.example` to `.env`. If one exists, add the new settings without replacing your existing owner credentials or WhatsApp number.

Create a Supabase Free project, choose a nearby region, and save its database password. In its Connect dialog, find the database connection strings. Local migration commands can use the session-pooler URL if your network lacks IPv6; Hyperdrive will use the direct endpoint later.

| Setting | Where used |
| --- | --- |
| `MIGRATION_DATABASE_URL` | Local commands only: schema-owner PostgreSQL URL, typically Supabase's `postgres` role |
| `APP_DATABASE_PASSWORD` | Local role provisioning only: unique password, at least 20 characters |
| `DATABASE_URL` | Local Node server: URL for the limited `club_retro_app` database role |
| `SUPABASE_URL` | Project URL, `https://PROJECT.supabase.co` |
| `SUPABASE_SECRET_KEY` | Server-only secret API key from Supabase Settings → API Keys |
| `SUPABASE_STORAGE_BUCKET` | `catalog-images` |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | Existing owner login; both must be configured |
| `WHATSAPP_BUSINESS_NUMBER` | Country code and number, digits only, without `+` |
| `ADMIN_SECURE_COOKIES` | `false` for local HTTP, `true` online |
| `DATA_DIR` | Source SQLite directory for import only; default `./data` |
| `HOST`, `PORT` | Local Node server; defaults `0.0.0.0:3001` |

URL-encode special characters in database passwords. For hosted Node connections use `sslmode=verify-full`; supply your Supabase CA through Node's `NODE_EXTRA_CA_CERTS` if required by your project's certificate chain. Never disable certificate verification. The database connection to Hyperdrive inside the Worker uses its binding; Hyperdrive handles the origin connection and TLS separately.

Never commit `.env` or `.dev.vars`. Never prefix secrets with `VITE_`: that would expose them in the frontend. No Supabase secret key or database password belongs in the browser.

## 2. Create the schema, limited role, and Storage bucket

With the owner connection and Supabase settings in `.env`:

```sh
npm run db:migrate
npm run db:role
npm run storage:setup
```

`db:migrate` applies checksummed, versioned SQL files transactionally. It does not seed products. `db:role` creates/updates `club_retro_app`, granting only runtime table/sequence access. Running it again rotates that role's password to `APP_DATABASE_PASSWORD`; update local/Hyperdrive credentials accordingly.

Application tables are in the private `club_retro` schema. **Do not add this schema to Supabase's exposed Data API schemas**, or grant it to `anon`/`authenticated`. The server accesses it directly as the limited database role. The browser does not query Supabase tables directly.

`storage:setup` creates or updates a **private** `catalog-images` bucket, restricted to JPEG, PNG, and WebP, maximum 5 MiB per image. Do not make it public. There are no anonymous upload/list/download policies; the backend issues scoped signed URLs after checking owner/publication access.

Update local `DATABASE_URL` to use `club_retro_app` and its password. When using Supabase's session pooler locally, follow its username format (`club_retro_app.PROJECT_REF`). Keep the schema-owner credentials out of the deployed Worker.

## 3. Import existing data before seeding

Stop admin edits while making the final backup/import. With the old server stopped, copy the **entire** `data/` directory to a backup location, including uploaded images and any SQLite WAL files. Do not delete or overwrite the original.

Validate the SQLite source without changing it or connecting to Supabase:

```sh
npm run db:import -- --check
```

Import to the empty PostgreSQL schema and copy registered images into Storage:

```sh
npm run db:import
```

The importer preserves product URLs/order, filters and IDs, publication state, price/size data, gallery order, footer/banner settings, and deleted slug reservations. It checks imported records and image checksums, resets ID sequences, and stores a completion report. Old sessions are not imported.

It refuses a non-empty target or a second completed import. If an interrupted import left Storage objects behind, rerunning accepts those objects only when their checksums match; it never overwrites them. PostgreSQL changes roll back on failure. Local source data stays untouched.

After importing, or for a fresh catalog without an import:

```sh
npm run db:seed
```

Seeding is idempotent and respects deleted-product reservations. **Do not seed before an intended import.**

## 4. Run locally

```sh
npm run server
```

In a second terminal:

```sh
npm run dev
```

Vite forwards `/api` and `/uploads` to the Node server. Visit `/admin` to sign in. Alternatively, run `npm run build` then `npm start` to serve the built app locally.

## 5. Configure Cloudflare Workers and Hyperdrive

Keep the Cloudflare account on Workers **Free**; this application requires no paid Workers plan, R2 bucket, or other provider.

Authenticate locally:

```sh
npx wrangler login
```

In Cloudflare's Hyperdrive dashboard, create a configuration:

- Origin: Supabase's **direct** PostgreSQL endpoint, port `5432`, database `postgres`.
- Username: `club_retro_app`; password: the value used by `db:role`.
- Require TLS and validate the origin certificate.
- **Disable query caching**, so sessions, drafts, and publication changes are read immediately.

Hyperdrive provides pooling; do not put the Supabase transaction/session pooler in front of it. Copy the resulting configuration ID into the `hyperdrive[0].id` placeholder in `wrangler.jsonc`.

Set the following non-secret values in `wrangler.jsonc` under `vars`:

```json
{
  "SUPABASE_URL": "https://YOUR_PROJECT.supabase.co",
  "SUPABASE_STORAGE_BUCKET": "catalog-images",
  "WHATSAPP_BUSINESS_NUMBER": "YOUR_COUNTRY_CODE_AND_NUMBER",
  "ADMIN_SECURE_COOKIES": "true"
}
```

Save each secret using the interactive prompt, so it does not appear in command history:

```sh
npx wrangler secret put SUPABASE_SECRET_KEY
npx wrangler secret put ADMIN_USERNAME
npx wrangler secret put ADMIN_PASSWORD
```

Do not deploy `MIGRATION_DATABASE_URL`, `APP_DATABASE_PASSWORD`, or your schema-owner credentials. The deployed Worker uses the Hyperdrive binding instead of `DATABASE_URL`.

The Worker configuration routes `/api`, `/api/*`, `/uploads`, and `/uploads/*` to Express; other routes/assets use static asset serving with React's SPA fallback. Requests for missing API endpoints return JSON 404s, not HTML.

## 6. Check and deploy

```sh
npm test
npm run worker:check
npm run deploy
```

`worker:check` builds and bundles without publishing. `deploy` publishes the app and assets to the free `workers.dev` address printed by Wrangler. A custom domain is optional and not included in the zero-cost setup.

For automatic deployment, connect the Git repository in Cloudflare Workers Builds, use `npm run build` as the build command and `npx wrangler deploy` as the deploy command. Keep production secrets in the production Worker. Leave automatic preview deployments disabled until a separate test database/bucket and credentials are configured.

At the deployed address verify:

- Home, Store, direct product URLs, and `/admin` open correctly.
- Owner login, editing, filters, footer/banner updates, and logout work.
- A photo up to 5 MiB uploads and previews correctly; drafts are not public.
- Publishing exposes its photos; unpublishing prevents new public download links.
- Cart/product inquiry links open the expected WhatsApp number and message.
- After another deploy, catalog changes and uploaded photos persist.

The browser uploads directly to a signed Supabase URL. The completion endpoint verifies the image before it can be saved. Public/admin image routes redirect to signed download URLs valid for five minutes; existing signed URLs can remain usable until expiration after unpublishing. Do not use these URLs to store permanent external references.

## Tests and local Worker verification

`npm test` runs the original SQLite behavioral regression suite and Storage SDK tests. The PostgreSQL integration suite runs only when `TEST_DATABASE_URL` is set. It **drops the `club_retro` schema**: point it only at a disposable test database, never production.

Example isolated database:

```sh
docker run --detach --rm --name clubretro-pg-test -e POSTGRES_PASSWORD=clubretro-test -p 127.0.0.1:55432:5432 postgres:17-alpine
TEST_DATABASE_URL=postgresql://postgres:clubretro-test@127.0.0.1:55432/postgres npm test
docker stop clubretro-pg-test
```

Integration tests use real PostgreSQL with an in-memory Storage double, covering migrations, import/checksums, persistence, authorization, uploads, filters, publication, and concurrent slug allocation. Live Supabase Storage must also be checked after credentials are configured.

To run the Worker locally, set `hyperdrive[0].localConnectionString` to a disposable/local database URL and put runtime settings in an ignored `.dev.vars` file (Supabase URL/key, admin credentials, WhatsApp number, and `ADMIN_SECURE_COOKIES=false`). Never put a hosted password in tracked configuration. Run:

```sh
npm run worker:dev
```

This checks the real Workers runtime and routing. Local timings do not establish production CPU usage: after deploying, inspect Cloudflare's CPU metrics for catalog, login, save, and upload completion requests. Workers Free has a 10 ms CPU budget per request; network wait time is separate.

## Free limits and maintenance

- Cloudflare static asset requests are free/unlimited; Worker invocations have a 100,000/day free allowance and a 10 ms CPU budget.
- Hyperdrive Free allows 100,000 database statements/day; one API request can execute multiple statements.
- Supabase Free includes a 500 MB database, 1 GB file storage, and limited egress. Projects pause after a week of inactivity. Images and downloads consume Supabase allowances.
- Free plans can reject requests or pause service after limits are reached. No automatic paid upgrade is required by this setup. Monitor the dashboards rather than assuming free means unlimited.

Periodically remove abandoned pending uploads and expired session/throttle records:

```sh
npm run storage:cleanup
```

Incomplete uploads older than 24 hours are removed from Storage. Completed files remain; only their old pending-upload records are pruned. Retrying completion is supported while the pending record exists. Catalog photo records and referenced images are preserved.

Keep manual PostgreSQL exports and Storage file backups. Before schema changes, back up and apply migrations explicitly. A Cloudflare code rollback does not roll back database changes; make future migrations backward compatible. The original SQLite backup can restore the old local application, but will not contain edits made after switching online.

Official references: [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [static assets](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/), [Hyperdrive pricing](https://developers.cloudflare.com/hyperdrive/platform/pricing/), [Hyperdrive + Supabase](https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/postgres-database-providers/supabase/), [Supabase pricing](https://supabase.com/pricing), [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys).
