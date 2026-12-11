# GitHub main versus the current setup

[Overview](README.md) · [Deployment](DEPLOY.md) · [Local internals](LOCAL.md)

This is a direct comparison for someone who knows the original Express/SQLite application. It compares the final current setup with GitHub `main`, not with an intermediate migration implementation.

## Exact comparison baseline

| Side | Reference |
| --- | --- |
| GitHub repository | [nik1856nik/clubRetro](https://github.com/nik1856nik/clubRetro) |
| Fetched `main` tip | [`4c7fdbb4b2f9ff68c3673f43e71804566f875927`](https://github.com/nik1856nik/clubRetro/commit/4c7fdbb4b2f9ff68c3673f43e71804566f875927) — `readme update` |
| Baseline author date | 2026-12-08, as recorded in Git |
| Current branch | `supabase-migration` |
| Current committed starting point for this document | `3fa71bd` — `Supabase migration-Testing Stage 1` |
| Additional current work included here | Local launcher, enabled local Studio, and the four-document rewrite in the working tree |

The remote was fetched on **2026-12-10**. A later push to `main` will not change the pinned comparison above. Local Git `HEAD` is on `supabase-migration`; “main HEAD” here means the fetched tip of the remote `main` branch.

To inspect or refresh the comparison yourself:

```bash
git fetch origin main
git log -1 --oneline origin/main
git diff --name-status origin/main
git diff origin/main -- package.json src server scripts migrations supabase
git ls-files --others --exclude-standard
```

`git diff` includes tracked working-tree edits but does not list untracked new files; the last command catches those. Use the full pinned SHA instead of `origin/main` to reproduce this document's original baseline after `main` moves.

## Architecture, one responsibility at a time

| Responsibility | GitHub main | Current setup |
| --- | --- | --- |
| Frontend | React 19 + Router 7 + Vite 6 | Same frameworks and major versions |
| Production frontend host | Express serves the built `dist/` files and SPA fallback | Cloudflare Workers Static Assets serves `dist/` with configured SPA fallback |
| Application server | Persistent Node/Express process | Supabase-managed Data API and an owner Edge Function |
| Database | `node:sqlite` opens `data/catalog.sqlite` in the server process | Supabase PostgreSQL; browser accesses narrow RPCs, backend uses service-only RPCs |
| Database setup | `openCatalog()` creates SQLite tables and seeds on server start | Checksummed SQL migrations plus explicit seed/provisioning scripts; local launcher runs them automatically |
| Uploaded bytes | Files under `data/uploads/` on server disk | Objects in private Supabase `catalog-images` bucket |
| Public catalog | Relative `GET /api/catalog` | Supabase `POST /rest/v1/rpc/get_catalog` |
| Owner credentials | `ADMIN_USERNAME` / `ADMIN_PASSWORD` environment strings | Confirmed Supabase Auth email/password account plus private owner UUID allowlist |
| Owner session | Custom random token in an HttpOnly cookie; hashed token stored in SQLite | Supabase Auth SDK session and bearer JWT verification |
| Login throttling | Express auth helper tracks attempts in process memory | Sign-in is handled by Supabase Auth; no custom application login endpoint |
| Owner writes | REST-style `/api/admin/*` routes and catalog methods | `catalog-admin` action dispatch plus transactional PostgreSQL functions |
| Image privacy | Express checks publication/owner cookie before sending local files | Storage SELECT policy checks owner or verified public references before signing/downloading |
| Local development | Vite proxy forwards `/api` and `/uploads` to Node on port 3001 | One launcher starts local Supabase, real Edge Function, build, and Wrangler on port 5173 |
| Cart | Browser localStorage and WhatsApp inquiry | Same user model and storage key |
| Payments/orders | No payment gateway or order backend | Same; checkout still opens WhatsApp |

The backend still contains application logic. Supabase manages its execution, authentication service, database, and file service; it does not infer validation or ownership rules automatically.

## Old endpoint → current operation

The old endpoints below are removed. Do not add new frontend requests to them.

| Old Express endpoint | Current replacement |
| --- | --- |
| `GET /api/catalog` | `loadCatalog()` → public `get_catalog()` RPC |
| `GET /api/admin/session` | `ownerSession()` / Auth subscription + authenticated `catalog_owner()` RPC |
| `POST /api/admin/login` | `signInOwner({ email, password })` → Supabase Auth |
| `POST /api/admin/logout` | `signOutOwner()` → SDK local sign-out and photo-cache scope reset |
| `GET /api/admin/catalog` | `adminRequest('snapshot')` |
| `POST /api/admin/catalog` | `adminRequest('save_product', { slug: null, input })` |
| `PUT /api/admin/catalog/:slug` | `adminRequest('save_product', { slug, input })` |
| `POST /api/admin/catalog/:slug/unpublish` | `adminRequest('unpublish', { slug })` |
| `DELETE /api/admin/catalog/:slug` | `adminRequest('remove_product', { slug })` |
| `POST /api/admin/filters` | `adminRequest('save_filter', { id: null, name })` |
| `PUT /api/admin/filters/:id` | `adminRequest('save_filter', { id, name })` |
| `PUT /api/admin/footer` | `adminRequest('save_footer', footer)` |
| `PUT /api/admin/banner` | `adminRequest('save_banner', banner)` |
| `DELETE /api/admin/banner` | `adminRequest('remove_banner')` |
| `POST /api/admin/photos` with raw bytes | `sign_upload` → direct Storage PUT → `complete_upload` |
| `GET /api/admin/photos/:filename` | Owner-authenticated Storage signing and signed image download |
| `GET /uploads/:filename` | Anonymous Storage signing for a verified public image, then signed image download |

Every `adminRequest` operation goes to the same Supabase function endpoint with `{ action, payload }`. Deletions return JSON null rather than the old HTTP 204. Public reads do not invoke the owner Edge Function.

Example adaptation:

```js
// main: relative HTTP request to the Node application.
await requestJSON(`/api/admin/catalog/${slug}`, {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(input),
});

// current: action contract; SDK supplies the owner's bearer token.
await adminRequest('save_product', { slug, input });
```

A browser cannot call `catalog_mutate` directly: its execute grant belongs to `service_role`. The Edge Function derives its actor from verified Auth, never from the request payload.

## Database and data compatibility

| Concept | main representation | Current representation / compatibility |
| --- | --- | --- |
| Product identity | Slug primary key | Same stable slug; new allocation/reserved-slug checks happen under PostgreSQL lock |
| Ordering | SQLite row order (`rowid`) | Explicit identity `position`; importer preserves the original order |
| Product fields | JSON text in `jerseys.details` | JSONB with the same domain fields, normalized by shared helpers |
| Publication | Integer column and boolean in JSON | Boolean column and boolean in JSON, written together |
| Price | Integer paise in JSON | Same integer paise; decimal-string form input remains |
| Sizes/measurements | JSON sizes and `sizeGuide` | Same structure and positive-measurement validation |
| Cover/gallery/hover/featured | Bundled paths or `/uploads/...` logical paths | Same saved references; uploaded ones are resolved to signed URLs for display |
| Deleted products | `removed_jerseys` reserves their slugs | Same purpose; seed/import/new-slug logic preserves reservations |
| Store filters | IDs, names, normalized uniqueness | PostgreSQL identity IDs and unique normalized key; importer preserves IDs |
| Banner/footer | Singleton rows containing JSON text | Singleton rows containing JSONB; same editor concepts/destinations |
| Photo registration | SQLite filenames linked to local files | Verified filenames linked to private Storage objects |
| Owner identity | Not an Auth user; environment-defined credentials | `owner_users` UUID references Supabase `auth.users` |
| Sessions | Application cookie + SQLite token/expiry | Supabase Auth; old session tables are retained but not used for sign-in |
| Schema history | Inline create-if-not-exists SQL | `schema_migrations` filenames/checksums |
| Upload lifecycle | Bytes validated and written in one server request | Owner-bound `pending_uploads`, signed PUT, backend verification, then registration |
| Import history | Not needed | `imports` records completed transfer/checksum reports |

The optional SQLite importer transfers catalog content and image bytes, not Auth identities or cookies. Existing owner credentials must be replaced with a confirmed Supabase account and allowlist entry. A previously imported PostgreSQL catalog must not be imported again.

`/uploads/...` is retained as a stored logical photo reference for compatibility. It no longer means “fetch this relative path from the app server.” Signed display URLs expire and must never replace those IDs in saved data. Already-issued download URLs can remain valid for five minutes after an unpublish action.

## File-by-file migration map

### Server responsibilities moved

| Original file / code | Current home |
| --- | --- |
| `server/index.js` persistent listener and signal handling | Removed; hosted platforms run the site/backend, and `scripts/local.js` orchestrates local processes |
| `server/app.js` public catalog route | `src/data/catalog.js` + SQL `public.get_catalog()` |
| `server/app.js` admin routes | `supabase/functions/_shared/admin-handler.js` action handler |
| `server/app.js` static serving and SPA fallback | `wrangler.jsonc` static assets configuration |
| `server/app.js` file upload/download routes | Signed Storage workflow and SQL Storage read policy |
| `server/admin-auth.js` username/password/cookie auth | `src/data/admin.js`, Supabase Auth, `catalog_owner`, and Edge `auth.getUser` checks |
| `server/catalog.js` field validation/presentation | `supabase/functions/_shared/catalog-fields.js` |
| `server/catalog.js` synchronous database methods | `migrations/002_supabase_backend.sql` RPCs plus Node maintenance scripts |
| `server/catalog.js` SQLite database creation | `migrations/001_catalog.sql` plus `scripts/migrate.js` for PostgreSQL |
| Original SQLite data model needed for migration tests | Adapted `test/fixtures/sqlite-catalog.js`; no deployed import of it |
| `server/catalog.test.js` | Replaced by `test/catalog.test.js`, `test/photo-cache.test.js`, and `test/supabase.integration.test.js` |

The production `server/` directory is gone. The SQLite fixture and importer remain intentionally because main deployments may still need a verified data transfer.

### Existing frontend files changed

| File/group | Current change |
| --- | --- |
| `src/App.jsx` | Lazy-loads `AdminPage` with an accessible loading fallback |
| `src/data/api.js` | Removed; split into lightweight public `catalog.js`/`supabase-config.js` and SDK-backed `admin.js`/`supabase.js` |
| `src/data/useCatalog.js` | Direct Supabase reads, visible/online refresh scheduling, shared in-flight work, and stale-response protection |
| `src/data/products.js` | Re-export of shared bundled story/seed metadata |
| `src/data/catalog-format.js` | Re-export of shared limits, display, routes, and inquiry helpers |
| `src/data/home-banner.js`, `home-footer.js` | Re-exports of their shared definitions |
| `src/pages/AdminPage.jsx` | Auth email login, direct action calls, signed upload/preview refresh, identity-aware loading/clearing, and confirmation dialogs; obsolete server-version fallback checks removed |
| `src/pages/StorePage.jsx` | Memoized scoped catalog/facet/sort calculations and first-card image priority |
| `src/pages/CollectionPage.jsx` | Marks first featured card as priority |
| `src/components/ProductCard.jsx` | Eager/high-priority first cover, lazy remaining covers, low-priority hover image |
| `src/components/ProductGallery.jsx` | Lazy thumbnail image loading |
| `src/index.css` | Adds native confirmation-dialog styles |
| `vite.config.js` | Removes the Express `/api` and `/uploads` proxy |

New image modules are `src/data/photo-references.js`, `photo-cache.js`, and `photos.js`. New UI module `src/components/ConfirmDialog.jsx` replaces blocking browser confirmations with an accessible native dialog. See [LOCAL.md](LOCAL.md) for each module's contract.

### New backend/tooling files

| Added path/group | Why it exists |
| --- | --- |
| `migrations/001_catalog.sql`, `002_supabase_backend.sql` | Versioned PostgreSQL schema, access rules, and RPCs |
| `supabase/functions/catalog-admin/index.ts` | Deployable Deno entrypoint |
| `supabase/functions/_shared/admin-handler.js` | Owner API and upload verification |
| `supabase/functions/_shared/catalog-fields.js` | Shared field validation and product presentation |
| `supabase/functions/_shared/catalog-format.js`, `home-banner.js`, `home-footer.js`, `products.js` | Shared browser/backend definitions moved from frontend-only modules |
| `supabase/config.jsonc`, `.gitignore`, `functions.env.example` | Local services, function settings, ignored CLI state, and environment template |
| `scripts/local.js` | Complete final-stack local launcher; automatic local keys, owner, schema/bucket setup, build, and Wrangler |
| `scripts/db.js`, `migrate.js`, `seed.js` | Direct database lifecycle and sample initialization |
| `scripts/owner-set.js` | Explicit confirmed owner provisioning |
| `scripts/storage.js`, `storage-setup.js`, `cleanup-uploads.js` | Storage maintenance and pending-upload cleanup |
| `scripts/import-sqlite.js` | Optional verified transfer from original main's data directory |
| `scripts/retire-legacy.js` | Optional cleanup for the intermediate PostgreSQL runtime role/custom sessions |
| `scripts/test-supabase.js` | Real local backend integration runner |
| `test/catalog.test.js`, `photo-cache.test.js`, `supabase.integration.test.js`, `fixtures/sqlite-catalog.js` | Current regression/integration coverage and legacy-data fixture |
| `wrangler.jsonc`, `public/_headers` | Cloudflare static deployment/SPA fallback and fingerprinted-asset cache rule |
| `DEPLOY.md`, `LOCAL.md`, `COMPARE.md` | Deployment, internals/local guide, and this pinned comparison |

`README.md` is rewritten as the overview. `package.json`/lockfile add Supabase and maintenance/deployment tooling and remove Express; `.env.example` and `.gitignore` follow the new environment/storage boundaries.

### What is intentionally unchanged

The seven public/editor route locations, overall visual identity, bundled public artwork/fonts, editorial stories, Store concept, size guides, featured/hover image selection, saved filters, banner/footer editing, localStorage cart, and WhatsApp checkout were already features of `main`. They are not all new features of the migration.

`src/main.jsx`, the homepage/story/product/cart screens, shared header/footer/banner/transition/quantity components, and their existing layout assets largely retain the original rendering logic. Public page data now arrives through the new catalog layer. `reference/` and `review/` already exist on `main` and remain design evidence.

## Environment and command changes

| Old setting / command | Current equivalent |
| --- | --- |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | Supabase Auth user + `OWNER_USER_ID` for provisioning; no environment-stored production login password |
| `ADMIN_SECURE_COOKIES` | Removed with custom cookie auth; hosted HTTPS and SDK/Auth sessions apply |
| `HOST`, `PORT` | No production Node listener; local/hosted platform addresses are configured by tooling |
| `WHATSAPP_BUSINESS_NUMBER` | `VITE_WHATSAPP_BUSINESS_NUMBER`, compiled into the frontend |
| `CATALOG_PROXY_TARGET` | Removed; frontend calls the configured Supabase URL directly |
| `DATA_DIR` as runtime database/uploads | Optional importer source only; current data lives in PostgreSQL/Storage |
| `npm run server` / `npm start` | Removed; use `npm run local` for complete local setup |
| `npm run dev` alongside Express | Vite still exists, but must target a configured Supabase backend; see LOCAL's hot-reload flow |
| `npm run build` then deploy Node + writable data directory | Separate Supabase backend setup/deploy and Cloudflare static deploy |
| `npm test` (`node --test`) | Scoped current test files; local integration has its own runner |

New public settings are `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, and the WhatsApp number. Privileged maintenance settings are `MIGRATION_DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, bucket name, and owner UUID. The Edge Function separately receives its custom secret, allowed origins, and public Supabase URL. Full ownership rules are in [DEPLOY.md](DEPLOY.md#2-configure-production-values-locally).

## Performance and operational tradeoffs

| Topic | main | Current |
| --- | --- | --- |
| Initial owner code | Admin screen is eagerly imported with public pages | Owner screen/SDK are split into a deferred chunk |
| Public transport | Same-origin Node hop to SQLite | Direct Data API and Storage calls; no application Node hop |
| Photo URLs | Stable relative paths mediated on every request by Express | Expiring signed URLs with shared in-memory batch signing/renewal |
| Catalog refresh | Mount and explicit reload | Also checks periodically and after visible/online resume, with deduplication/stale-read protection |
| Storage dependency | Server filesystem availability and persistent disk required | Supabase Storage availability, policy correctness, and egress limits |
| Hosting responsibility | Keep Node process and writable persistent storage online | Manage provider settings, schema/function/frontend releases, backups, and free allowances |
| Scaling boundary | Synchronous SQLite/process/filesystem | Managed PostgreSQL/services, but public snapshots still fetch the whole catalog |

The measured initial JavaScript reduction from approximately 566 kB to 310 kB belongs to the optimization pass on this migration branch, **not a benchmark against `main`**. Those numbers should not be presented as a main-versus-current speed result. Build size is also not a measured page-load-time guarantee.

Supabase adds managed-service quotas and possible Free project pausing. Owner token handling now uses the SDK's persisted browser session rather than the old HttpOnly app cookie; token storage and script hygiene deserve attention when modifying Auth. This is a different trust boundary, not simply a renamed API.

## Cleanup and current boundaries

The empty, untracked `supabase/snippets/` directory was removed during this documentation pass. The redundant nested Supabase README was consolidated into the root guides. Remaining added directories are used: `migrations/`, `scripts/`, `supabase/functions/`, and `test/` support the final setup; `.local/`, `.wrangler/`, `dist/`, and CLI state folders are generated working state. Original design folders and the old local data backup were preserved.

Intermediate commits experimented with Express/PostgreSQL and a Cloudflare API Worker/Hyperdrive. None is a required runtime of the current architecture. The current code uses Cloudflare only for static hosting and Supabase for Auth, SQL/Data API, Storage, and the owner Edge Function.

No complete CI/CD workflow is checked in. Optional Cloudflare Git-connected frontend builds and the planned database/function/frontend pipeline are described separately in [DEPLOY.md](DEPLOY.md#future-cicd-plan--not-implemented-yet).

## Suggested reading path for a main contributor

1. Run `npm ci` and `npm run local`; use its printed owner login.
2. Follow `src/data/catalog.js` and `useCatalog.js` to see the new public read path.
3. Follow `src/data/admin.js` → function entrypoint → `_shared/admin-handler.js` for owner operations.
4. Read `migrations/002_supabase_backend.sql` for service-only writes, Storage visibility, and public projections.
5. Use the relevant old/new mapping above to choose the correct layer for your change.
6. Read [LOCAL.md](LOCAL.md#making-changes) before adding fields, and [DEPLOY.md](DEPLOY.md) before releasing shared/schema changes.
