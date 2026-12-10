# Club Retro

A React/Vite jersey storefront hosted as static assets on Cloudflare. **Supabase handles the entire backend**: Auth, PostgreSQL/Data API, private Storage, and an owner-only Edge Function. There is no Express server, Cloudflare API Worker, Hyperdrive connection, or payment gateway. Checkout opens WhatsApp.

## Architecture

- Visitors call the narrow `get_catalog()` Data API function for published products, filters, footer, and the active banner.
- The owner signs in with Supabase Auth using email/password. A private database allowlist controls who may edit; an ordinary authenticated account has no admin access.
- The `catalog-admin` Edge Function verifies the access token with Auth, checks the allowlist, validates input, and invokes service-only transactional database functions.
- Image uploads go directly to signed Supabase Storage URLs. The Edge Function checks file size and signature before registering the image. The bucket stays private.
- Existing `/uploads/...` values remain logical image references in the database. React resolves them into five-minute signed URLs for display, refreshing before expiry and when the tab resumes. They are not HTTP routes on Cloudflare and are never replaced by signed URLs in saved records.
- The cart remains in browser localStorage. WhatsApp messages and product routes remain unchanged.

## Frontend performance

The owner editor and Supabase Auth SDK load only on `/admin`. Public catalog and image-signing requests use the Data API and Storage directly with the publishable key. Anonymous access still follows database and Storage policies.

Catalog refreshes share in-flight requests, pause in hidden/offline tabs, and resume when data is stale. Saves supersede older reads. Image signatures are batched and shared across callers, cached for three minutes against a five-minute validity, and renewed on new catalog snapshots and every four minutes for visible editor previews. Auth identity changes invalidate the image cache; token refreshes preserve unsaved editor values. Store filter options and sorted results are memoized.

[Cloudflare's headers configuration](https://developers.cloudflare.com/workers/static-assets/headers/) in `public/_headers` gives fingerprinted `/assets/*` files an immutable one-year browser cache. HTML and unversioned product images do not receive that policy.

## Requirements and configuration

Use Node.js 22.13 or later, npm, a Supabase Free project, and Cloudflare Workers Free. Docker is needed only for the full local Supabase integration tests.

```sh
npm ci
```

Copy `.env.example` to `.env` only if you do not already have one. Otherwise add the new settings without overwriting existing local values.

| Setting | Purpose |
| --- | --- |
| `VITE_SUPABASE_URL` | Public Supabase project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Public publishable key, safe for the browser |
| `VITE_WHATSAPP_BUSINESS_NUMBER` | Country code + number, digits only, no `+` |
| `MIGRATION_DATABASE_URL` | Local maintenance only: schema-owner PostgreSQL connection |
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | Local import/Storage setup/cleanup only; privileged |
| `SUPABASE_STORAGE_BUCKET` | Keep `catalog-images`; access policies use this bucket name |
| `OWNER_USER_ID` | Auth UUID used by the explicit owner-allowlist setup command |
| `DATA_DIR` | Read-only SQLite source directory for an optional one-time import |

Only the `VITE_` settings go into the React build. Never prefix privileged keys/passwords with `VITE_`, commit them, or add them to Cloudflare's static assets. Vite values are substituted **at build time**, so rebuild when they change.

URL-encode database passwords in connection strings. Hosted maintenance connections should use verified TLS (`sslmode=verify-full`); supply the project's CA via `NODE_EXTRA_CA_CERTS` if its certificate chain requires it. Use Supabase's session-pooler URL locally if your network cannot reach the direct IPv6 endpoint. No database connection string is needed in the deployed frontend or Edge Function.

## Set up Supabase

1. Create a **Free** Supabase project and obtain the public project URL/publishable key, privileged secret key, and schema-owner database connection.
2. Back up the current PostgreSQL database and Storage objects before changing an existing installation. Pause old admin writes during the cutover.
3. Apply the repository's versioned migrations and configure Storage:

   ```sh
   npm run db:migrate
   npm run storage:setup
   ```

   Migrations are maintained in the root `migrations/` directory and tracked by checksums in `club_retro.schema_migrations`. Continue using `db:migrate`; do not run `supabase db push` expecting it to apply these files. The original migration stays immutable, and the second migration adds the Supabase backend without changing existing product rows or image references.

4. In **Supabase Auth → Users**, manually add the owner with an email/password and mark the email confirmed. Copy its UUID into local `OWNER_USER_ID`, then run:

   ```sh
   npm run owner:set
   ```

   This sets the single authorized owner and removes any previous owner from the allowlist. It never trusts user-editable metadata. Reset the owner's password through Supabase's dashboard/admin tools when necessary; this storefront does not depend on a custom SMTP service or public signup flow.

5. In hosted Auth settings, **disable new user registration** and anonymous sign-ins; leave email/password login enabled. Set the site URL to the deployed frontend address. Local CLI configuration already disables registration. Existing custom username/password cookies are not migrated; sign in with the confirmed Auth account.
6. Keep `club_retro` out of the Data API's exposed schemas. Expose `public` only for the narrow functions. Private tables have default-deny RLS and no browser table grants. Do not add permissive policies or grant browser roles access to the service-only functions.

The Storage bucket must remain **private**, with JPEG/PNG/WebP restrictions and a 5 MiB maximum. Read policies allow the owner to preview images and visitors to sign/download only validated images referenced by published products or the active banner. There are no direct browser upload/update/delete policies: use the signed-upload workflow.

The second migration changes permissions to the new model; do not expect the previous Express backend to keep working during cutover.

## Preserve existing data

If the previous migration already imported PostgreSQL data, **do not reimport it**. Apply the new migration and keep the existing rows and Storage files.

For a source still using SQLite, stop the old server and back up the entire `data/` directory, including any SQLite WAL files and uploaded images. Before seeding the target:

```sh
npm run db:import -- --check
npm run db:import
```

The check opens SQLite read-only. The import preserves product URLs/order, filter IDs, prices, size guides, photo order, settings, and deleted-slug reservations. It verifies database records and image checksums and refuses to overwrite a non-empty target or repeat a completed import. Partial Storage copies are accepted on retry only when checksums match. The local source is untouched.

After importing, or for a fresh catalog without an import:

```sh
npm run db:seed
```

Seeding is idempotent and respects removed-product reservations. **Do not seed before an intended import.**

## Deploy the Supabase Edge Function

Authenticate the CLI and link your project:

```sh
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
```

Copy `supabase/functions.env.example` to the ignored `supabase/.env.production` and fill in:

```dotenv
CATALOG_SUPABASE_SECRET_KEY=<server-only Supabase secret key>
ALLOWED_ORIGINS=https://YOUR_SITE.YOUR_ACCOUNT.workers.dev
CATALOG_PUBLIC_URL=https://YOUR_PROJECT.supabase.co
```

Use exact frontend origins without trailing slashes. A comma-separated list can include local development origins while testing. CORS is checked separately from token/owner authorization.

Upload the secrets from the file so their values do not appear in shell history:

```sh
npx supabase secrets set --env-file supabase/.env.production
npm run backend:deploy
```

The function is configured with gateway `verify_jwt=false` because it explicitly verifies every access token through Auth before any privileged action. Do not remove the handler's token/owner checks. The function supports POST operations and OPTIONS preflight; no public admin mutation is available.

Service-only database functions have fixed search paths and explicit grants. They recheck photo/filter/publication references under the catalog transaction lock, preventing stale validation snapshots or simultaneous slug creation from breaking integrity.

## Deploy React to Cloudflare Free

Set the three `VITE_` variables locally or in Cloudflare's build environment, then:

```sh
npm test
npm run site:check
npx wrangler login
npm run deploy
```

`site:check` builds React and runs a deployment dry run. The configuration contains static assets and SPA fallback only: no Worker entrypoint, Node compatibility, backend bindings, Hyperdrive, or Cloudflare secrets. Use the free `workers.dev` subdomain; buying a domain is optional.

For Git-based deployment, connect the repository in Cloudflare Workers Builds, use `npm run build` as the build command and `npx wrangler deploy` as the deploy command, and add only the public `VITE_` build variables. Do not connect previews to production owner credentials. Deploy previews against a separate local/test backend, or leave them disabled.

At the deployed address check home/store/product deep links, owner login/logout, catalog edits, filters, banners/footer, image upload/preview/publication, and WhatsApp checkout. Reload and redeploy to confirm persistence. Test both an anonymous visitor and a non-owner Auth account; neither may read drafts or edit.

After the new deployment is verified, retire the former runtime role/custom sessions:

```sh
npm run db:retire-legacy
```

Remove old Hyperdrive configuration and Cloudflare API secrets from your account if you previously created them. The legacy database tables remain inaccessible and unused so the migration is additive. A static-code rollback alone will not restore the previous backend permissions; keep a database backup for recovery and preserve the original migration commit.

## Local development and tests

For a configured hosted test project, `npm run dev` is enough: React talks directly to Supabase. No local Node server is required. `npm run site:preview` previews the built static site through Cloudflare's local tooling.

For isolated testing with Docker:

```sh
npm run backend:start
npm run test:integration
```

The integration runner reads **local** Supabase CLI credentials without printing them, serves the actual Edge Function, and tests Auth, PostgREST, PostgreSQL, Storage, and access policies together. It **drops the local `club_retro` schema and catalog functions**; never point tests at a hosted project. Existing local catalog data must be considered disposable.

The suite covers anonymous/non-owner denial, forged metadata, owner sign-in/out, publication and image privacy, verified 5 MiB uploads, invalid files, completion retries, concurrent slug allocation, filter conflicts, settings, stale-reference checks, and SQLite import/checksums. `npm test` runs unit/regression tests and skips the integration suite when local integration variables are absent.

For manual development against the local stack, apply `db:migrate`/seed against its database, configure a local owner/bucket, and set the public frontend values from `npx supabase status`. Copy `supabase/functions.env.example` to ignored `supabase/.env.local`, set its local secret key and `CATALOG_PUBLIC_URL=http://127.0.0.1:54321`, and run:

```sh
npm run backend:serve
npm run dev
```

Local keys and project settings are separate from production. Stop local services with `npx supabase stop` when finished. Avoid using the CLI's database reset/push commands as a substitute for the repository's checksummed migration runner.

## Free allowances and maintenance

Cloudflare serves static assets without per-request backend execution or a Hyperdrive quota. Supabase Free currently includes a 500 MB database, 1 GB file storage, 50,000 monthly active users, and 500,000 monthly Edge Function invocations, with bandwidth limits. Projects pause after one week of inactivity. Keep both accounts on free plans; exhausted allowances can cause rejected requests or interrupted service rather than unlimited capacity.

Storefront reads use the Data API and Storage directly; Edge invocations are for admin actions. Signed image URLs remain usable for up to five minutes after unpublishing. Inspect Supabase usage/logs after deployment and verify the hosted function's upload behavior.

Periodically run:

```sh
npm run storage:cleanup
```

This removes incomplete uploads older than 24 hours and old pending records for completed uploads; registered photo objects remain. Invalid uploads retain their pending records until cleanup because their original signed upload URL remains valid for two hours. Retrying completion is supported while its pending record exists.

Maintain manual PostgreSQL exports and Storage backups. Future migrations should be backward compatible, and schema changes require explicit deployment. The old SQLite backup cannot contain edits made after the online cutover.

References: [Supabase Auth](https://supabase.com/docs/guides/auth/passwords), [database function security](https://supabase.com/docs/guides/database/functions), [Storage policies](https://supabase.com/docs/guides/storage/security/access-control), [Supabase pricing](https://supabase.com/pricing), [Cloudflare Static Assets](https://developers.cloudflare.com/workers/static-assets/get-started/).
