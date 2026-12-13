# Deployment and operations

[Overview](README.md) · [Local development and internals](LOCAL.md) · [Comparison with main](COMPARE.md)

This guide deploys the current application to **Cloudflare Workers Static Assets + Supabase**, using their Free plans. It describes production setup; use `npm run local` for an isolated local test.

## What is actually deployed

| Target | Files/configuration | What it runs |
| --- | --- | --- |
| Cloudflare | `dist/`, built from `src/`, `public/`, and `index.html`; `wrangler.jsonc` | Static React application with SPA fallback |
| Supabase PostgreSQL | Root `migrations/*.sql`, applied by `scripts/migrate.js` | Catalog tables, access rules, and SQL functions |
| Supabase Auth | Account and project settings | Owner email/password authentication |
| Supabase Storage | Private `catalog-images` bucket | Uploaded photos and signed upload/download URLs |
| Supabase Edge Functions | `supabase/functions/catalog-admin/` and imported `_shared/` modules | The owner-only catalog API |

There is no Node server entrypoint, Cloudflare API Worker, Hyperdrive connection, or local upload directory in this production architecture. `npm run deploy` publishes the frontend only. Database changes and Edge Function changes have separate release commands.

## Prerequisites

- Node.js 22.13+ and npm; run all commands from the repository root.
- A Supabase **Free** project and access to its database credentials, API keys, and Auth settings.
- A Cloudflare **Free** account with a `workers.dev` subdomain.
- The WhatsApp business number to use, in international digits without `+`.
- A backup of an existing database and Storage bucket before changing an existing installation.

Install the lockfile versions:

```bash
npm ci
```

If npm reports that install scripts for these build tools are blocked, review and approve those specific tools, then reinstall:

```bash
npm install-scripts ls
npm install-scripts approve esbuild workerd
npm ci
```

## 1. Choose the frontend address

`wrangler.jsonc` currently names the deployment `club-retro`, enables `workers_dev`, and serves `./dist` with `single-page-application` fallback. The default URL will have the form:

```text
https://club-retro.YOUR_ACCOUNT.workers.dev
```

Choose or confirm the Worker name and account subdomain before configuring Auth/CORS. If Cloudflare gives you a different address, use the actual origin in the following steps. A custom domain can be added later; it is not required for free hosting.

## 2. Configure production values locally

If `.env` does not exist, copy `.env.example` to `.env`. If it exists, edit the required entries without replacing unrelated values.

```dotenv
# Public: compiled into the browser JavaScript.
VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<publishable key>
VITE_WHATSAPP_BUSINESS_NUMBER=<country code and number, digits only>
VITE_SITE_URL=https://club-retro.akshaikrishna42.workers.dev

# Privileged: used only by local maintenance commands.
MIGRATION_DATABASE_URL=<schema-owner PostgreSQL connection URI>
SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_SECRET_KEY=<secret key>
SUPABASE_STORAGE_BUCKET=catalog-images
OWNER_USER_ID=<fill after creating the Auth account>
```

| Value | Source and scope |
| --- | --- |
| Project URL and publishable key | Supabase project API settings; safe to include in the frontend |
| Secret key | Supabase project API settings; maintenance commands and Edge Function only |
| Database URI | Supabase Connect dialog; use a schema-owner connection for DDL |
| Owner UUID | The confirmed Auth user's ID; not its email or password |

Use the session-pooler connection if your machine cannot reach the direct database IPv6 address. URL-encode special characters in database passwords. Use verified TLS for hosted maintenance connections (`sslmode=verify-full`); if needed, supply the project's CA with `NODE_EXTRA_CA_CERTS`.

Do not put a database URI, secret key, owner password, or CLI access token in a `VITE_` variable. Do not upload `.env`, `.local/`, or `data/` to Cloudflare. The deployment asset directory is `dist/`.

`VITE_` values are substituted **during the build**. Updating an environment value requires a new frontend build/deployment. `SUPABASE_URL` for maintenance and `VITE_SUPABASE_URL` for the frontend must identify the same intended project.

## 3. Initialize the hosted schema and bucket

```bash
npm run db:migrate
npm run storage:setup
```

The migration runner uses the root `migrations/` directory, checksums, a transaction, and an advisory lock. Applied SQL files are immutable: append a new numbered migration for later changes. `supabase db push` does not apply these root files through this runner and is not the release command for this repository.

On an existing migrated PostgreSQL installation, the runner applies only pending migrations. Do not reimport old data. On a fresh deployment, the same SQL files create the schema; this is initialization, not a requirement to have an old SQLite application.

Keep `catalog-images` **private**, with a 5 MiB maximum and JPEG/PNG/WebP MIME restrictions. The script configures those bucket settings. Database policies permit owner previews and visitor reads of verified images referenced by published catalog content. Browser writes to Storage are not granted; uploads use the verified signed-upload workflow.

Keep `club_retro` out of the Data API's exposed schemas. Expose `public` for the narrow RPCs. The private schema uses RLS and revoked browser table privileges.

### Choose initial content

For a new catalog, or an existing PostgreSQL catalog that does not need an import:

```bash
npm run db:seed
```

This adds missing bundled products while preserving existing edits and recorded removals. It is optional if you want to create your catalog through the editor instead.

**Only if transferring a still-active SQLite installation:** stop its server, back up the full source `data/` directory including WAL files and uploads, and complete the import into an empty target **before seeding or editing**:

```bash
npm run db:import -- --check
npm run db:import
npm run db:seed
```

Set `DATA_DIR` to that source directory. The importer reads SQLite without writing to it, validates records and image signatures, copies/checksums images, preserves IDs/order/slugs/settings, and refuses a non-empty target or a repeated completed import. Auth sessions are not transferred. Skip these commands for ordinary deployment and for local testing.

## 4. Configure the production owner

In the Supabase dashboard:

1. Open **Authentication → Users**.
2. Create the owner's email/password account and mark the email confirmed.
3. Copy the account UUID to `OWNER_USER_ID` in your local maintenance `.env`.
4. Disable new user registration and anonymous sign-ins in the hosted Auth settings. Keep email/password sign-in enabled.
5. Set the Auth site URL to the final frontend origin. Set any required redirect URLs to explicit addresses you control.

Authorize the account:

```bash
npm run owner:set
```

This command validates the confirmed Auth user and replaces the production owner allowlist with that UUID. It removes other owner entries; use it intentionally when changing the owner. Email confirmation or user-editable metadata alone does not grant editing rights.

Use Supabase's account administration tools for password changes. The storefront does not implement signup, email-based recovery screens, or its own SMTP service. The random account generated by `npm run local` belongs only to the local stack and is not your production login.

## 5. Deploy the owner Edge Function

Authenticate and link the intended hosted project:

```bash
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
```

Create an ignored `supabase/.env.production` file using `supabase/functions.env.example` as the template:

```dotenv
CATALOG_SUPABASE_SECRET_KEY=<production Supabase secret key>
CATALOG_PUBLIC_URL=https://YOUR_PROJECT.supabase.co
ALLOWED_ORIGINS=https://club-retro.YOUR_ACCOUNT.workers.dev
```

Use origins without trailing slashes or paths. Add a custom frontend origin as a comma-separated entry if you actually use it. `CATALOG_PUBLIC_URL` is the externally reachable **Supabase** address used for signed upload URLs, not the frontend address.

Upload secrets and deploy:

```bash
npx supabase secrets set --env-file supabase/.env.production
npm run backend:deploy
```

The function receives its platform `SUPABASE_URL` from Supabase. Its privileged client uses `CATALOG_SUPABASE_SECRET_KEY`, falling back to the platform's default secret-key dictionary. Secret values stay in Supabase, not the React build. See [Supabase function secrets](https://supabase.com/docs/guides/functions/secrets).

`supabase/config.jsonc` sets `catalog-admin.verify_jwt` to `false`. This is deliberate: the handler verifies each bearer token with `auth.getUser()`, derives the actor from that verified identity, and checks the owner allowlist before privileged operations. It does not trust a browser-supplied actor ID. Keep those handler checks intact. See [Supabase function authorization](https://supabase.com/docs/guides/functions/auth).

## 6. Deploy the frontend

Check that the public `VITE_` values in your build environment target production, then run:

```bash
npm test
npm run site:check
npx wrangler login
npm run deploy
```

`site:check` rebuilds the site and performs a Cloudflare deployment dry run. `deploy` rebuilds again and uploads the static assets using `wrangler.jsonc`. `workers.dev` supplies the public address; Cloudflare's SPA fallback lets direct visits to `/store/:slug` and `/admin` load React.

`public/_headers` gives fingerprinted `/assets/*` files an immutable one-year browser cache. HTML and unversioned product images do not use that long-lived rule. See [Cloudflare static headers](https://developers.cloudflare.com/workers/static-assets/headers/).

Always rebuild after `npm run local`: the local launcher writes a build configured for the local Supabase stack into `dist/`. Use `npm run deploy`, rather than uploading that local build unchanged.

### Optional Git-connected frontend deployment

Cloudflare Workers Builds can build/deploy after a push. Connect the repository, select the production branch, use the repository root, and set:

| Setting | Value |
| --- | --- |
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy` |
| Node version | A supported version satisfying `>=22.13.0` |
| Build variables | Production `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_WHATSAPP_BUSINESS_NUMBER`, and `VITE_SITE_URL` only |

Choose `supabase-migration` while testing this branch, or `main` after the migration is merged and verified. Keep the configured Worker name consistent with `wrangler.jsonc`. These Git connection settings live in Cloudflare, not in the repository. See [Workers Builds configuration](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/).

This automates only frontend delivery. It does not apply database migrations or deploy Supabase functions. Keep branch previews disabled until a test backend and explicit allowed origins are configured; a preview must not be able to edit the production catalog by accident.

### SEO files and search visibility

Every Vite production build generates these files in `dist/`; do not edit generated copies:

| Output | Purpose |
| --- | --- |
| `robots.txt` | Allows crawling public content and assets; advertises the absolute sitemap URL |
| `sitemap.xml` | Lists Home, Featured, Store, published product pages, and featured story pages |
| `llms.txt`, `llm.txt` | Concise public site overview and useful links; the singular filename is a compatibility alias |
| Route `.html` files | Unique titles, descriptions, canonical links, Open Graph/Twitter metadata and applicable JSON-LD before JavaScript runs |

The default origin is `https://club-retro.akshaikrishna42.workers.dev`. Set `VITE_SITE_URL` to an origin without a path, query, or fragment when changing domains. It controls crawler files and metadata together. Update Supabase Auth/CORS origins as described above, rebuild, and deploy. When moving domains, also redirect the old public URLs to their equivalents on the new domain.

The build fetches the anonymous `get_catalog` RPC using only the public Supabase configuration. It never uses owner/database/service credentials. With no public Supabase settings, an offline build emits only the three main public URLs and warns; with configured but unreachable/invalid settings, the build fails rather than silently publishing an incomplete product sitemap. Use production Supabase settings for a production build. Local Supabase settings generate a local catalog snapshot and must not be deployed to production.

**Rebuild and redeploy after publishing, removing, or editing products** to refresh the sitemap and static metadata. The visible catalog still updates live without a deployment. Generated product metadata can retain previously public details until the next build; it contains no expiring signed image URLs. Only bundled stable `/images/` assets appear in static image metadata. The sitemap deliberately omits fabricated modification dates, cart/admin pages, and non-featured duplicate story URLs.

Cart and admin receive `noindex, follow` in their HTML metadata and Cloudflare `X-Robots-Tag` headers. They remain crawlable so search engines can read the exclusion. This is an indexing preference, not authentication. The React metadata component refreshes metadata during navigation and marks confirmed missing pages `noindex`; loading/network failures do not permanently mark real product pages as missing.

This remains a client-rendered application: generated route HTML contains metadata and the app shell, not pre-rendered product content. New product URLs published since the last build rely on JavaScript until rebuilt. Unknown URLs retain the SPA's HTTP 200 fallback, so genuine HTTP 404 responses and full static rendering/SSR are future SEO improvements.

After deploying:

1. Verify the site in Google Search Console using a URL-prefix property and the provided HTML verification file (placed in `public/`). Submit `https://club-retro.akshaikrishna42.workers.dev/sitemap.xml`, or the equivalent on the configured domain. Inspect representative product URLs and their rendered content.
2. Add unique, accurate product descriptions, descriptive product names, size/fit information and clear photos with useful alt text. Publish visible shipping, returns, seller/contact and authenticity information before adding corresponding structured data claims.
3. Expand featured stories with useful original content and link them to relevant products. Earn relevant links from real football communities and social profiles.
4. Measure mobile performance and image weight. Consider full static rendering or SSR for public pages if indexing is weak; keep live price/availability freshness in mind.

`llms.txt` is a [proposal](https://llmstxt.org/), not a ranking guarantee. Google says it does not use special AI text files for Search inclusion; normal [search and AI visibility practices](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide) apply. Product JSON-LD currently describes the product and breadcrumbs without inventing reviews, prices or availability; it does not guarantee product rich results. See [JavaScript SEO](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics) and [sitemap guidance](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap).

## 7. Verify the deployed application

- Open home, Featured, Store, cart, and product URLs directly; refresh each deep link.
- In a signed-out/incognito browser, check that published content and images load, and drafts do not appear.
- Sign in as the owner; save a draft, upload an image, publish it, and check the visitor view.
- Test filters, featured/hover covers, homepage banner destinations, footer links, unpublish, and remove confirmations.
- Sign out; confirm the editor clears private content. A confirmed non-owner account must still be denied editing.
- Check WhatsApp messages use the intended phone number, sizes, and quantities; no order should be submitted merely by opening the link.
- Reload and redeploy the frontend; confirm catalog edits remain in Supabase.

Do not run `test:integration` against production. That suite is for the local CLI stack and resets its test catalog schema.

## Releases, rollback, and maintenance

| Change | Release action |
| --- | --- |
| React, CSS, public assets, public build settings | Build and deploy Cloudflare |
| Shared modules used by React and Edge Functions | Deploy both the frontend and the function |
| `catalog-admin` handler or function entrypoint | `npm run backend:deploy` against the intended linked project |
| SQL schema/RPC/policy changes | Add a migration and run `npm run db:migrate` against the intended database |
| Catalog content edited in `/admin` | No code deployment |
| Edge secrets/origins | Update hosted function secrets and verify behavior |

For releases that change contracts, apply a backward-compatible database addition first, deploy the compatible function, and then publish the frontend. Remove old fields only in a later release after callers have moved. A frontend rollback restores code/assets, not database content or permissions. Restore compatible function code separately; use backups and an explicit SQL recovery plan for database rollback.

Maintain manual PostgreSQL exports and Storage object backups on your own machine. Git contains code, not uploaded photos, Auth users, production catalog edits, or browser carts. Verify that a backup can actually be restored. Free hosting should not be assumed to include paid backup/PITR features.

Periodically inspect usage and run the existing cleanup command with the intended project's maintenance configuration:

```bash
npm run storage:cleanup
```

It removes incomplete uploads older than 24 hours and old pending records for completed uploads; it does not garbage-collect registered product photos. Signed download URLs can remain usable for up to five minutes after unpublishing. Invalid/pending upload objects are handled with the original two-hour signed-upload validity in mind.

If you deployed the intermediate PostgreSQL/Express version, retire its old database runtime credentials only after verifying the new deployment:

```bash
npm run db:retire-legacy
```

This disables the optional old `club_retro_app` role and clears custom sessions/login attempts. Remove any old Cloudflare Hyperdrive bindings or API secrets from your account separately. Those intermediate components are absent from the current app; a fresh installation needs none of this retirement work.

## Free-plan operation

Keep both providers on Free and use the supplied `workers.dev` address. Static asset requests are currently free and unlimited under [Cloudflare's static asset billing rules](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/); build and platform limits still apply.

Supabase Free currently lists a 500 MB database, 1 GB file storage, and 50,000 monthly active users, with egress/function limits and inactive-project pausing. Review the current [Supabase plan limits](https://supabase.com/pricing) and [pausing policy](https://supabase.com/docs/guides/platform/free-project-pausing). A Free project can pause after a week of low activity. Check provider usage dashboards before capacity becomes a problem; this setup does not guarantee uninterrupted availability or unlimited capacity at zero cost.

Avoid paid add-ons, purchased domains, and automatic plan upgrades if the requirement is strictly free. Optimize image sizes and delete obsolete content deliberately rather than relying on a paid increase in capacity.

## Future CI/CD plan — not implemented yet

There are no checked-in GitHub Actions workflows or combined backend/frontend release pipeline today. Workers Builds is an optional account-level frontend integration. Implement automation in stages:

1. **Pull-request checks:** use a standard Linux runner, the chosen Node version, `npm ci`, `npm test`, and `npm run site:check`. Run a separate Docker-backed local Supabase integration job, with no production credentials. Cache npm packages; avoid caching live databases or secret files.
2. **Controlled releases:** protect the production branch. Run database migrations as a deliberate schema-owner step, deploy the Edge Function, then deploy the frontend after checks pass. Serialize production releases so migrations/deployments cannot race.
3. **Environment isolation:** use a local stack for tests and, if the account's free project allowance permits, a separate hosted test project. Keep its keys/origins separate. Never run destructive integration fixtures against a hosted project.
4. **Credentials:** store scoped Cloudflare deployment credentials and Supabase CLI credentials in the release environment. Keep the database URI and function secret there as privileged values. Only public `VITE_` configuration enters the browser build. Do not expose deployment secrets to untrusted pull requests.
5. **Release evidence:** record the Git SHA, migration names, frontend/function deployment IDs, and smoke-check results. Retain only small, short-lived build artifacts to limit free storage usage.
6. **Cost control:** choose one automatic frontend deployer, rather than deploying the same push through both Workers Builds and Actions. Use standard runners and remain within included minutes/storage. Public-repository standard runners are free; private repositories have included allowances and possible additional charges. See [GitHub Actions billing](https://docs.github.com/en/actions/concepts/billing-and-usage).

Until that pipeline exists, use the explicit release steps above and keep database, function, and frontend compatibility under review.
