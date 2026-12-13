# Local setup and codebase guide

[Overview](README.md) · [Production deployment](DEPLOY.md) · [Comparison with main](COMPARE.md)

This is the developer reference for the current React/Cloudflare/Supabase application. The source map below covers application entrypoints, pages, components, data helpers, backend functions, SQL, scripts, tests, assets, and generated local state.

## Contents

- [Run the complete final setup](#run-the-complete-final-setup)
- [Startup flow](#startup-flow)
- [Development with hot reload](#development-with-hot-reload)
- [Frameworks and execution environments](#frameworks-and-execution-environments)
- [Repository and entrypoints](#repository-and-entrypoints)
- [Routes and page logic](#routes-and-page-logic)
- [Components and presentation](#components-and-presentation)
- [Frontend data modules](#frontend-data-modules)
- [Read, edit, upload, and cart flows](#read-edit-upload-and-cart-flows)
- [Backend source and API contract](#backend-source-and-api-contract)
- [PostgreSQL model and permissions](#postgresql-model-and-permissions)
- [Scripts and configuration](#scripts-and-configuration)
- [Tests and verification](#tests-and-verification)
- [Making changes](#making-changes)
- [Troubleshooting](#troubleshooting)

## Run the complete final setup

Requirements: Node.js **22.13+**, npm, and a running Docker daemon. Run commands from the repository root.

```bash
npm ci
npm run local
```

No hosted Supabase project, manual key copying, old SQLite database, or production owner account is required. The first run downloads Docker images and can take several minutes.

| Address | Purpose |
| --- | --- |
| http://localhost:5173 | Built React website served by local Wrangler |
| http://localhost:5173/admin | Owner editor |
| http://localhost:54323 | Supabase Studio, the separate database/Auth/Storage dashboard |
| http://127.0.0.1:54321 | Supabase API gateway, including Data API, Auth, Storage, and functions |
| `127.0.0.1:54322` | PostgreSQL TCP connection |
| `127.0.0.1:54320` | Reserved shadow database port; not the application database |
| `127.0.0.1:8083` | Configured Edge runtime inspector port |

The launcher prints an automatically generated, confirmed owner account and stores it in ignored `.local/owner.json`. Use that account at `/admin`. It belongs to the local Auth instance. Keep the credential file private; service logs may also contain local keys.

The launcher preserves existing catalog edits, removed-slug reservations, uploaded files, and existing owner accounts. On a fresh database it creates the application schema from the versioned SQL and adds sample products. That initialization is automatic; there is no legacy data transfer or database reset.

**Ctrl+C** stops the launcher's website and function processes. Supabase's Docker services remain available, including Studio. Stop them separately when finished:

```bash
npx supabase stop
```

Do not use `supabase db reset` as a normal start/stop operation. `npm run local` serves a production build without hot reload: restart it after code changes.

## Startup flow

`npm run local` runs [scripts/local.js](scripts/local.js):

1. Creates ignored `.local/` for local credentials and service logs; checks whether a website already occupies port 5173.
2. Starts the repository's Supabase stack using the locally installed CLI.
3. Reads `supabase/config.jsonc`. If Studio is enabled but unavailable, stops/restarts the local stack while preserving its saved data. A running stack does not automatically pick up a later Studio enablement.
4. Reads local API keys and the database URI from `supabase status -o env`. It checks the expected loopback API address and database host before provisioning.
5. Opens PostgreSQL with `pg`, applies only pending checksummed SQL, and runs the idempotent sample-product seed.
6. Creates or updates the private `catalog-images` bucket with the expected image types and 5 MiB limit.
7. Reuses the generated owner in `.local/owner.json`, or creates a confirmed local Auth user if needed. Adds its UUID to `club_retro.owner_users` without deleting other local owner entries.
8. Writes a temporary, restricted-permission function environment file outside the repository with local server credentials and the two localhost frontend origins.
9. Serves the real `catalog-admin` function and waits for its CORS preflight to respond.
10. Builds React with the local URL/publishable key injected through the build process environment, overriding any hosted values for those two settings in `.env`.
11. Starts `wrangler dev --local --port 5173`, waits for the website, and prints the URLs/login.
12. Handles shutdown by terminating its child process groups and deleting the temporary function environment file.

The script does not overwrite `.env` or require `supabase/.env.local`. Its generated credentials and logs stay outside `dist/`. It uses Docker for Supabase and Node for orchestration; Node is not a deployed application server.

| Log file | Diagnoses |
| --- | --- |
| `.local/supabase-start.log` | Docker startup, image downloads, and CLI errors |
| `.local/supabase-stop.log` | A restart needed to activate Studio |
| `.local/edge.log` | Local function serving, dependency loading, and handler errors |
| `.local/site.log` | Wrangler/static preview startup |

## Development with hot reload

Use the launcher first to provision the local backend. Stop it with Ctrl+C; leave Docker/Supabase running. Then run Vite and the function separately when editing the frontend frequently.

1. Run `npx supabase status` to obtain **local** keys and the database URI.
2. Add these local values to your root `.env` without discarding other settings:

   ```dotenv
   VITE_SUPABASE_URL=http://127.0.0.1:54321
   VITE_SUPABASE_PUBLISHABLE_KEY=<local publishable key>
   VITE_WHATSAPP_BUSINESS_NUMBER=<your test/inquiry number, digits only>
   ```

3. Create the ignored `supabase/.env.local` from `supabase/functions.env.example` if it does not exist, and set:

   ```dotenv
   CATALOG_SUPABASE_SECRET_KEY=<local secret key>
   CATALOG_PUBLIC_URL=http://127.0.0.1:54321
   ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
   ```

4. In one terminal, run `npm run backend:serve`. In another, run `npm run dev`.
5. Use the generated login from `.local/owner.json` and open http://localhost:5173.

Stop any existing process occupying port 5173 first. Vite may otherwise choose another port that is not in the function's allowed origins. Restart Vite after environment-variable changes. Re-serve the function after backend changes when necessary; keep schema changes under the migration runner.

`npm run preview` previews a Vite build, and `npm run site:preview` builds/previews through Wrangler. Neither provisions the backend or automatically replaces hosted keys with local ones. `npm run local` is the complete, automatically configured path.

## Frameworks and execution environments

| Technology | Current use |
| --- | --- |
| React 19 + React DOM | Functional JSX components, hooks, client rendering, and lazy owner editor |
| React Router 7 | Browser history routes, links, params, and Store query parameters |
| Vite 6 + React plugin | Hot reload and production bundling; no server rendering |
| JavaScript ES modules | Frontend, shared validation, Node scripts, and tests |
| CSS | Global themes/layout/motion and Store/Cart styles; no CSS framework |
| Supabase JS 2 | Owner Auth/session handling, owner function calls, and privileged Node scripts |
| Native `fetch` | Lightweight public Data API and Storage signing requests, and direct image uploads |
| PostgreSQL | Catalog persistence, JSONB records, transactions, RPCs, and access rules; local config uses PostgreSQL 17 |
| Supabase Edge runtime / Deno | Runs the owner function; its small entrypoint is TypeScript |
| Supabase CLI 3 | Docker-backed local services and hosted function deployment |
| `pg` | Direct PostgreSQL access in Node maintenance/development/test scripts only |
| Wrangler 4 | Cloudflare static deployment and local production-like preview |
| Node built-in test runner | Unit and integration tests; no Jest/Vitest dependency |
| Node `node:sqlite` | Optional legacy import and migration fixtures only |

Version ranges and scripts are in `package.json`; `package-lock.json` fixes install resolutions. The Edge entrypoint separately pins its Deno npm import of Supabase JS. There is no ORM, Express runtime, customer session backend, Realtime subscription, or payment processor in this architecture.

## Repository and entrypoints

```text
index.html -> src/main.jsx -> src/App.jsx -> pages/components/data helpers
                                  |
                                  +-> Supabase Data API / Auth / Storage
                                  +-> catalog-admin Edge Function -> SQL RPCs

scripts/local.js -> local Supabase + schema/bucket/owner setup
                 -> Vite build -> Wrangler serves dist/
```

| Path | Role |
| --- | --- |
| `README.md`, `DEPLOY.md`, `LOCAL.md`, `COMPARE.md` | Overview, production guide, developer reference, and migration comparison |
| `index.html` | HTML shell, viewport/theme metadata, favicon, root element, and module entry |
| `src/main.jsx` | `createRoot`, `BrowserRouter`, `App`, and global CSS import |
| `src/App.jsx` | Shared catalog/cart state, header/footer, routes, titles, page transitions, and lazy admin import |
| `src/pages/` | Seven route-level React screens and Store/Cart CSS |
| `src/components/` | Shared interface and animation components/hooks |
| `src/data/` | Browser transports, hooks, image cache, and shared-data re-exports |
| `supabase/functions/` | Deployable Deno function and platform-independent shared modules |
| `supabase/config.jsonc` | Local Supabase services/ports/Auth settings and function gateway configuration |
| `supabase/functions.env.example` | Server-only function environment template |
| `supabase/.gitignore` | Ignores CLI state and local environment files |
| `migrations/` | Ordered, checksummed SQL; source of truth for database setup |
| `scripts/` | Local launch, direct database maintenance, import, Storage, and integration runner |
| `test/` | Unit tests, backend integration tests, and SQLite fixture |
| `public/` | Files Vite copies directly into the static build |
| `reference/` | Original design images and prompts retained from `main`; not served as application assets |
| `review/` | Original comparison screenshots and prompts retained from `main`; not runtime code |
| `package.json`, `package-lock.json` | Scripts, dependency ranges, Node requirement, and install lockfile |
| `vite.config.js` | React plugin; no legacy `/api` or `/uploads` development proxy |
| `wrangler.jsonc` | Static `dist/` deployment, Worker name, compatibility date, and SPA fallback |
| `.env.example` | Public build and privileged maintenance variable names |
| `.gitignore` | Excludes generated builds, dependencies, credentials, data, and caches |

### Generated and ignored paths

| Path | Purpose and handling |
| --- | --- |
| `node_modules/` | Installed dependencies; recreate with `npm ci` |
| `dist/` | Current build output; recreated by build/local/deploy commands |
| `.wrangler/` | Wrangler's generated local state/cache; not source or database storage |
| `.local/` | Generated local owner credentials/logs; reused on later local starts |
| `supabase/.temp/`, `supabase/.branches/` | CLI-generated state; not application source |
| `.env`, `supabase/.env.local`, `supabase/.env.production` | Local/hosted environment values; never commit |
| `.dev.vars*` | Ignored Wrangler environment files; not needed for the static application |
| `data/` | Optional old SQLite source/backup and uploads; not used by the current runtime |
| `.git/` | Repository history and references |

Deleting `.local/owner.json` is not a password reset; it makes the launcher create another local test account. Use Auth administration if you need to deliberately change an existing user's password. Docker-managed Supabase database/Storage volumes, not `dist/`, hold the current local backend data.

### Static asset map

`public/_headers` caches fingerprinted `/assets/*` for a year with `immutable`. Vite generates those fingerprinted JavaScript/CSS assets. This rule does not give unversioned `/images/*` files permanent caching.

`public/fonts/` contains the Barlow Condensed TTFs, three admin mono WOFF2 weights, and their license files. `src/index.css` declares/uses them.

`public/images/` contains the logo/home collage and mobile collage, hero logo, archive fragment, paper/parchment backgrounds, and bundled Barcelona/Japan Sakura catalog/featured/hero artwork. Seed metadata refers to `/images/...` paths. These files ship with the frontend. Uploaded catalog images go to Supabase Storage and do not become files under `public/`.

`reference/` holds source mockups, jersey photographs, and image-generation briefs. `review/` holds desktop/mobile and hero comparison captures. They predate this migration and remain design references; neither is copied into `dist/` by Vite.

## Routes and page logic

| Route / module | Behavior |
| --- | --- |
| `/` — `HomePage.jsx` | Home collage/logo entrance, capability-based ink/fade effect, reduced-motion handling, image readiness, timed banner handoff, and contact/footer navigation |
| `/featured` — `CollectionPage.jsx` | Filters the public products to featured entries, reverses their display order, preloads story hero images at low priority, and renders story cards |
| `/jerseys/:slug` — `JerseyPage.jsx` | Editorial hero/story view; retains bespoke artwork for bundled jerseys and links to the purchasable detail page |
| `/store` — `StorePage.jsx` | Full public catalog, saved filter/deal scoping, facet choices, sorting, and result count |
| `/store/:slug` — `StoreProductPage.jsx` | Gallery, price/availability, size choices, measurements dialog, quantity, cart add, and individual WhatsApp inquiry |
| `/cart` — `CartPage.jsx` | Refreshes the catalog, joins stored cart rows to current products, marks missing/unavailable sizes/products, selects eligible rows, and builds a combined inquiry |
| `/admin` — `AdminPage.jsx` | Email/password sign-in, owner snapshot, product draft editing, uploads, filters, banner/footer editors, save/publish/unpublish/remove actions |
| Other paths — `App.jsx` fallback | Page-not-found view with a Store link |

Store query parameters are `/store?deal=homepage` for an active banner's explicit product set and `/store?filter=ID` for a saved filter. Facets include Store filters, team, season/edition, and size. Sorting supports featured/original order, name, and ascending/descending price; unpriced products sort after priced products. Scoped product lists, facet options, and sorted results are memoized across unrelated UI state changes.

`App` owns the catalog and cart for the lifetime of the routed site. It sets route-aware classes and coordinates transitions. `Seo` updates titles, descriptions, canonical/social metadata and JSON-LD from the current route and public catalog. Public pages remain eagerly available for the existing animations; `AdminPage` and its SDK dependency load through `React.lazy`/`Suspense` only when needed.

Admin form state keeps canonical photo references. Standard/custom sizes are normalized for editing, measurements are converted to numbers, and server errors remain visible. Logging out clears the loaded private editor state. Snapshot loading depends on owner identity/authentication, so routine token refresh does not reload the form over unsaved edits. Destructive actions use a confirmation dialog.

## Components and presentation

All modules below are under `src/components/`:

| File | Responsibility |
| --- | --- |
| `Header.jsx` | Main navigation, current-route styling, logo, and cart count |
| `HomeFooter.jsx` | Homepage contact/owner/social/delivery presentation with validated link helpers |
| `HomeBanner.jsx` | Poster layout, configurable title/button placement, jersey or filtered-Store destination, and editor preview |
| `HomeInkMask.jsx` | SVG mask geometry used by the homepage entrance |
| `PageTransition.jsx` | Keeps incoming/outgoing page layers during directional transitions and cleans up on completion/timeouts |
| `useFeaturedJerseyNavigation.js` | Coordinates Featured-to-story navigation, return scroll position, focus, and reduced-motion behavior |
| `jerseyPhotoTransition.js` | Measures matching photo elements, animates an overlay between their bounds, and cleans up on scroll/resize/cancel |
| `ProductCard.jsx` | Shared Store/story cards, cover and lazy hover image, priority for the first visible card, and links |
| `ProductGallery.jsx` | Selected product image, thumbnails, previous/outgoing layers, and reduced-motion-aware transitions |
| `QuantityStepper.jsx` | Reusable quantity controls |
| `ConfirmDialog.jsx` | Native modal `<dialog>`, accessible labels, focused cancel button, and confirmation/cancel handling |

`src/index.css` owns global typography, themes, page/card layouts, home and story effects, and admin/confirmation styles. `src/pages/StorePage.css` and `CartPage.css` own their respective layouts. Preserve reduced-motion behavior, keyboard focus, alt text, and image dimensions/priority when adjusting presentation.

## Frontend data modules

All paths below are under `src/data/`:

| Module | API / responsibility |
| --- | --- |
| `supabase-config.js` | Reads public Vite values, exports `configured`, and performs anonymous JSON POST requests with the publishable key |
| `catalog.js` | Calls `get_catalog`, maps rows with `toProduct`, applies defaults/WhatsApp configuration, renews image signatures, and returns display-ready data |
| `useCatalog.js` | Catalog/loading/error state, shared in-flight refresh, forced reload after writes, abort/late-result protection, and background scheduling |
| `supabase.js` | Lazily creates one Supabase SDK client when owner functionality first needs it |
| `admin.js` | `ownerSession`, `watchOwnerSession`, `signInOwner`, `signOutOwner`, and `adminRequest`; owner RPC check, Auth events, function calls, and error normalization |
| `photo-references.js` | Collects/maps canonical image references only in image-bearing fields, preserving descriptive text and original records |
| `photo-cache.js` | Pure, injectable-clock signing cache; deduplicates batches and overlapping requests, handles expiry, rejects stale identity-generation results, and permits retries |
| `photos.js` | Public/authenticated signing adapters, preview lookup, display transformation, identity cache switching, and `usePhotoRefresh` |
| `useCart.js` | Validated localStorage rows, size/product keys, add/update/remove operations, storage errors, and cross-tab storage-event synchronization |
| `catalog-format.js` | Re-exports shared image limits, money formatting, availability labels, product routes, and WhatsApp URL/message helpers |
| `home-banner.js` | Re-exports shared banner defaults, destination query value, limits, positions, and removal helper |
| `home-footer.js` | Re-exports shared footer defaults and email/social link helpers |
| `products.js` | Re-exports bundled product/story metadata; this is seed/presentation metadata, not the live catalog database |

The re-exports point into `supabase/functions/_shared/`. That directory is the common source of truth so Node scripts, Deno handlers, and browser presentation helpers agree on field behavior.

### Refresh and image-cache behavior

The catalog loads on mount. While visible and online, a four-minute interval checks for refresh; visibility/online events also refresh if the last successful load is at least a minute old. Ordinary callers share the in-flight request. An explicit reload after a mutation aborts/supersedes an older read so it cannot overwrite newer state. A failed refresh retains existing products and reports an error.

Uploaded photos have two representations:

```text
Stored/editor reference: /uploads/<uuid>.webp
Storage object key:      <uuid>.webp in catalog-images
Display URL:             https://<supabase>/storage/v1/object/sign/...?...token=...
```

The first value is a logical ID, not a Cloudflare route. Persisting the third value would save an expiring token, so the mapper keeps display URLs separate from canonical records.

Signatures last five minutes. Incidental preview reads reuse the in-memory cache for three minutes. New public snapshots force signature renewal, and visible/online editor previews renew on their four-minute timer and resume events. Concurrent requests share pending signatures. Identity changes clear the cache and invalidate old in-flight results; token renewal for the same user retains it. There is no persistent catalog/image cache, service worker, offline application mode, or live Realtime feed.

## Read, edit, upload, and cart flows

### Public catalog read

```text
App -> useCatalog -> loadCatalog
    -> POST /rest/v1/rpc/get_catalog on Supabase, with public apikey
    -> PostgreSQL returns published rows, usable filters, footer, active banner
    -> toProduct adds route/story presentation fields
    -> batch sign uploaded photo keys through Storage's read policy
    -> map logical photo IDs to signed display URLs -> render
```

Public transport uses anonymous access independently of any owner login. Drafts are excluded by the SQL function, not merely hidden in React. A disabled/invalid banner is filtered out in PostgreSQL, including references to unpublished or removed content.

### Owner sign-in and save

```text
/admin -> Supabase Auth signInWithPassword
       -> getSession + catalog_owner() allowlist check
       -> POST /functions/v1/catalog-admin { action, payload }, with owner JWT
       -> auth.getUser verifies JWT and supplies actor UUID
       -> service-only catalog_snapshot(actor) verifies owner
       -> shared validation normalizes the submitted fields
       -> service-only catalog_mutate(actor, action, normalized payload)
       -> PostgreSQL rechecks references inside transaction/advisory lock
       -> normalized response updates editor -> public catalog reload
```

Async owner checks are deferred outside the SDK Auth-event callback lock. The function's CORS check and its user/owner checks serve different purposes; knowing the frontend origin or having any Auth account is insufficient to write.

### Image upload and publication

1. Admin rejects unsupported MIME types, empty files, or files over 5 MiB.
2. `sign_upload` creates an owner-bound pending record with a random filename, MIME, and expected byte count; returns a signed upload URL.
3. The browser PUTs the bytes directly to that Storage URL with a two-minute request timeout.
4. `complete_upload` loads the pending record for the verified actor, downloads the object on the backend, checks actual size and image format signature, and rejects/removes invalid content.
5. Successful completion registers the filename in `photos`, marks the pending record completed, and returns `/uploads/<filename>`.
6. The editor puts that logical reference in the product's gallery/cover/hover/featured fields or banner artwork. A completed upload alone does not publish a product.
7. A save with `published: true` makes the product visible through `get_catalog`. Storage reads become available for its verified gallery images or active banner artwork.

Supported formats are JPEG, PNG, and WebP; up to eight unique gallery images. Signed upload validity and completion expiry are two hours. A completion retry returns the existing reference while the completed pending record remains. The handler verifies file signatures, not a full image decode/re-encoding pipeline.

### Cart and WhatsApp

The cart key is `clubretro:cart`. Rows contain `productId` (slug), `size` (string or null), and positive integer `quantity`. Their identity is the JSON pair `[productId, size]`; adding the same pair increases quantity. The hook reads the latest stored state before writes and listens for cross-tab changes.

The cart page joins these IDs against refreshed published products, so saved display prices/images are not authoritative. Missing products, unavailable items, and obsolete sizes cannot be selected for inquiry. An invalid/missing configured number disables the WhatsApp action. The helper builds a `wa.me` URL with encoded item details; there is no order/payment/database write when it opens.

## Backend source and API contract

### Source files

| Path under `supabase/functions/` | Responsibility |
| --- | --- |
| `catalog-admin/index.ts` | Deno entrypoint; creates privileged SDK client, reads secrets/origins/public URL, and calls `Deno.serve` |
| `_shared/admin-handler.js` | Portable request handler, CORS, bounded JSON body reader, verified user/owner, action dispatch, uploads, and error responses |
| `_shared/catalog-fields.js` | Product/footer/banner normalization, numeric prices/measurements, featured defaults, file signature checks, `CatalogError`, and `toProduct` presentation mapping |
| `_shared/catalog-format.js` | Image limits/types, price/availability display, product path, and WhatsApp helpers |
| `_shared/home-banner.js` | Banner defaults, title/button/timer limits, destination constants, and deleted-product adjustment |
| `_shared/home-footer.js` | Footer defaults and allowed contact/social URL generation |
| `_shared/products.js` | Original Barcelona and Japan Sakura product artwork/story metadata |

The function accepts POST JSON and OPTIONS preflight. JSON input is limited to 24 KiB. Responses are JSON with `Cache-Control: no-store`; successful operations use status 200, including null-returning deletions. The error body is `{ "error": "message" }`. Expected validation/auth/not-found/conflict errors have appropriate status codes; unexpected failures return a generic 500 without exposing database details.

### Browser-facing admin actions

Endpoint: `${VITE_SUPABASE_URL}/functions/v1/catalog-admin`

Request shape: `{ "action": "...", "payload": { ... } }`. The SDK attaches the signed-in user's token. All actions require an owner, including upload signing and snapshot.

| Action | Payload | Result / effect |
| --- | --- | --- |
| `snapshot` | `{}` | All products including drafts, filters, footer, banner, and `hasBanner` |
| `save_product` | `{ slug: existingSlugOrNull, input: formFields }` | Validated product; new slugs are allocated transactionally |
| `unpublish` | `{ slug }` | Updated product with publication disabled |
| `remove_product` | `{ slug }` | Null; removes row, reserves slug, and adjusts banner references |
| `save_filter` | `{ id: existingIdOrNull, name }` | New/updated filter; normalized names are unique |
| `save_footer` | Footer field object | Normalized footer object |
| `save_banner` | Banner field object | Normalized banner object |
| `remove_banner` | `{}` | Null; removes saved banner settings |
| `sign_upload` | `{ type, size, name }` | `{ uploadId, signedUrl }`; original filename is not trusted as an object key |
| `complete_upload` | `{ uploadId }` | `{ url: '/uploads/...' }` after verification |

Database `reserve_upload` and `upload_info` are internal mutation actions, not accepted browser action names. There is no custom `/api/admin/login`, `/api/catalog`, or `/uploads/:filename` HTTP service in the current frontend deployment.

## PostgreSQL model and permissions

The private `club_retro` schema contains the application tables. Auth identities live in Supabase's `auth` schema; Storage object metadata is managed in its `storage` schema.

| Table | Key/data and purpose |
| --- | --- |
| `jerseys` | `slug` primary key, identity `position`, `published` boolean, JSONB `details` |
| `removed_jerseys` | Reserved deleted slugs; seed and new-product allocation respect these |
| `photos` | Registered/verified uploaded filenames |
| `store_filters` | Identity `id`, display `name`, unique normalized `name_key` |
| `homepage_footer` | Singleton `id = 1` plus JSONB settings |
| `homepage_banner` | Singleton `id = 1` plus JSONB settings |
| `owner_users` | Auth UUID primary key/foreign key; the owner allowlist |
| `pending_uploads` | UUID, unique filename, actor UUID as text, MIME, expected size, creation milliseconds, completion flag |
| `imports` | One-time import marker and JSONB verification report |
| `schema_migrations` | Migration filename primary key and SHA-256 checksum; created by the Node runner |
| `sessions` | Legacy custom-session tokens/expiry; unused by current Auth and retained for compatibility/cleanup |
| `login_attempts` | Legacy custom login data; unused by current sign-in and retained for cleanup |

Typical persisted product `details`:

```json
{
  "name": "Example Jersey",
  "team": "Example FC",
  "season": "2026",
  "edition": "Retro",
  "description": "Product description",
  "pricePaise": 249900,
  "availability": "available",
  "sizes": ["M", "L"],
  "sizeGuide": [{ "size": "M", "chestWidthCm": 52, "lengthCm": 72 }],
  "gallery": ["/uploads/example.webp"],
  "cover": "/uploads/example.webp",
  "hoverPhoto": null,
  "featured": true,
  "featuredCover": "/uploads/example.webp",
  "filterIds": [1],
  "published": false
}
```

The example photo/filter must exist before an actual save. The editor submits a decimal **string** as `price`; the backend stores integer paise as `pricePaise` to avoid floating-point currency calculations. Empty prices are null. Published products require a valid cover from the gallery. Measurement rows refer to listed sizes and contain positive numeric values. Featured covers use valid gallery references; original seeded stories can fall back to bundled artwork.

Footer fields are `ownerName`, `ownerTitle`, `email`, `facebookUrl`, `instagramUrl`, and `deliveryPartner`. Banner fields cover enabled state, verified artwork, label/title, destination type (`jersey`, `store-filter`, `saved-filter`), jersey/deal/filter references, button text/position, logo hold seconds, and fade milliseconds.

### SQL functions and access boundaries

| Function | Caller / purpose |
| --- | --- |
| `public.get_catalog()` | `anon`/`authenticated`; returns the published public catalog projection |
| `public.catalog_owner()` | `authenticated`; checks the current Auth UUID |
| `public.catalog_snapshot(actor)` | `service_role` only; owner-checks and returns editable/private catalog data |
| `public.catalog_mutate(actor, action, payload)` | `service_role` only; owner-checks, locks, revalidates, and writes atomically |
| `club_retro.is_owner(candidate)` | Internal allowlist helper |
| `club_retro.active_banner()` | Internal valid/enabled/publicly usable banner projection |
| `club_retro.can_read_photo(filename)` | Storage SELECT policy helper; owner or verified public reference |

The browser roles have no direct table CRUD grants, and the application tables have RLS enabled. Narrow security-definer functions use fixed search paths. The internal schema is not an exposed Data API schema. The backend derives `actor` from verified Auth; callers cannot select another owner by changing request JSON.

`catalog_mutate` uses a transaction-scoped advisory lock for catalog writes, slug allocation, and reference checks. Deleted slugs remain reserved; concurrent new names receive suffixes rather than overwrite existing products. Banner publication/reference validity is checked again inside the database, not just against the handler's earlier snapshot.

### SQL files

- `migrations/001_catalog.sql`: original PostgreSQL tables, including legacy-compatible session/import/upload structures.
- `migrations/002_supabase_backend.sql`: Auth owner allowlist, public/service-only RPCs, banner/public projections, Storage read policy, RLS/grants, and PostgREST schema reload notification.

Do not edit an applied file. Add `003_...sql` for the next change. The runner uses a separate migration advisory lock, checks SHA-256 digests, and rolls back on failure. The root migrations are deliberately independent of Supabase CLI's conventional `supabase/migrations/` workflow.

### Inspect local data

Studio's SQL editor can query the private schema as the local administrator:

```sql
SELECT slug, position, published, details FROM club_retro.jerseys ORDER BY position;
SELECT id, name FROM club_retro.store_filters ORDER BY id;
SELECT name FROM club_retro.schema_migrations ORDER BY name;
SELECT filename FROM club_retro.photos;
SELECT id, completed, created FROM club_retro.pending_uploads;
```

For a desktop SQL client, use the database URI shown by `npx supabase status`. Inspect Auth users and the `catalog-images` bucket in their Studio sections. A successful administrator query does not demonstrate that a browser user has those privileges.

## Scripts and configuration

### Every Node script

| File | Purpose |
| --- | --- |
| `scripts/local.js` | Complete local production-like launcher described above |
| `scripts/db.js` | `withDatabase`; opens/closes `pg` using `MIGRATION_DATABASE_URL`, with `DATABASE_URL` fallback |
| `scripts/migrate.js` | Exported `migrate(db)` and maintenance CLI; ordered SQL/checksum/transaction runner |
| `scripts/seed.js` | Exported `seed(db)` and CLI; inserts missing bundled products without overwriting edits/removal reservations |
| `scripts/owner-set.js` | Confirms the supplied Auth UUID and replaces the single hosted owner allowlist |
| `scripts/storage-setup.js` | Creates/updates the private bucket's limits/types |
| `scripts/storage.js` | Shared privileged upload/download/sign/remove wrapper for maintenance/import |
| `scripts/import-sqlite.js` | Optional read-only SQLite snapshot, validation, checked Storage copy, transactional PostgreSQL import, and completion report |
| `scripts/cleanup-uploads.js` | Removes expired pending uploads/records after 24 hours and old legacy session/login records |
| `scripts/retire-legacy.js` | Disables the optional old runtime role and clears obsolete custom sessions/login attempts |
| `scripts/test-supabase.js` | Reads local CLI credentials, serves the real function, runs the integration test with local-only settings, and terminates its process group |

The importer verifies records, image checksums and signatures, filter IDs, price/size/gallery details, and reserved slugs. It refuses populated targets and completed repeats. It is a maintained transfer tool for original `main` deployments, not a dependency of `npm run local` or the deployed runtime.

### Every npm command

| Command | What it does |
| --- | --- |
| `npm run local` | Full local stack with automatic local configuration and built Cloudflare preview |
| `npm run dev` | Vite hot reload using the configured frontend environment |
| `npm run build` | Compiles the static frontend into `dist/` |
| `npm run preview` | Vite preview of an existing build; no backend provisioning |
| `npm run site:preview` | Builds, then runs Wrangler locally; no backend provisioning |
| `npm run site:check` | Builds, then `wrangler deploy --dry-run`; no publication |
| `npm run deploy` | Builds and publishes static assets to Cloudflare |
| `npm test` | Node unit/regression tests; backend integration is skipped without test settings |
| `npm run test:integration` | Full local backend test through the local CLI stack; destructive to its catalog schema |
| `npm run backend:start` | Starts configured Supabase containers |
| `npm run backend:serve` | Serves the owner Edge Function using `supabase/.env.local` |
| `npm run backend:deploy` | Publishes that function to the linked hosted Supabase project |
| `npm run db:migrate` | Applies pending root SQL against configured maintenance database |
| `npm run db:seed` | Inserts missing bundled products |
| `npm run db:import -- --check` | Validates a legacy source without importing |
| `npm run db:import` | Imports that source into an empty target |
| `npm run owner:set` | Updates the confirmed owner allowlist |
| `npm run storage:setup` | Configures the private bucket |
| `npm run storage:cleanup` | Cleans expired pending uploads and legacy records |
| `npm run db:retire-legacy` | Retires the intermediate runtime's role/sessions |

Maintenance commands load the root `.env` using Node's `--env-file-if-exists`. They can target a hosted project, so inspect the intended configuration before running them. The local launcher/integration runner instead obtain local settings from the CLI.

### Environment ownership

| Variable | Consumer / meaning |
| --- | --- |
| `VITE_SUPABASE_URL` | Browser build: project API URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Browser build: public API key |
| `VITE_WHATSAPP_BUSINESS_NUMBER` | Browser build: international digits, no plus sign; valid length 8–15 digits with nonzero first digit |
| `MIGRATION_DATABASE_URL` | Maintenance scripts: schema-owner PostgreSQL URI |
| `DATABASE_URL` | Fallback URI understood by `scripts/db.js`; not needed by the browser |
| `SUPABASE_URL` | Maintenance SDK URL; platform supplies its own value inside hosted functions |
| `SUPABASE_SECRET_KEY` | Maintenance SDK privileged key |
| `SUPABASE_STORAGE_BUCKET` | Maintenance bucket name; keep `catalog-images` to match policies/function |
| `OWNER_USER_ID` | Confirmed Auth UUID for `owner:set` |
| `DATA_DIR` | Optional old SQLite source directory, default `./data` |
| `CATALOG_SUPABASE_SECRET_KEY` | Function's privileged key; custom name avoids reserved platform variable names |
| `CATALOG_PUBLIC_URL` | Function's externally reachable Supabase base URL for signed upload responses |
| `ALLOWED_ORIGINS` | Function's explicit comma-separated frontend origins |
| `SUPABASE_SECRET_KEYS` | Platform-provided secret dictionary; function entrypoint can use its default key |

Only `VITE_` variables belong in the client build. The local launcher automatically injects its local URL/public key and creates a temporary function environment; the WhatsApp number can still be set through the usual build environment/root `.env`. If it is absent, inquiry actions remain unavailable.

`supabase/config.jsonc` enables API, PostgreSQL, Storage, Auth, Studio, and Edge runtime. It disables Realtime, local SMTP, analytics, S3 protocol, and CLI automatic seeding. Email/password Auth is enabled; public/anonymous signup is disabled and the minimum password length is 12. Hosted project settings must be configured separately; local config alone does not update the hosted Auth dashboard settings.

## Tests and verification

### Non-destructive code/build checks

```bash
npm test
npm run site:check
```

`npm test` runs unit/regression and SEO checks and skips the full backend integration case unless its test variables are present. `site:check` compiles React, generates SEO assets from the public catalog when configured, and validates a static Cloudflare upload without deploying it. It needs network access to the configured Supabase API. There is no checked-in lint, TypeScript-wide typecheck, frontend component test framework, or browser automation workflow.

| Test source | Coverage |
| --- | --- |
| `test/catalog.test.js` | Shared field/file validation, read-only SQLite import preservation, Edge authorization, normalized writes/actor rejection, and canonical image references |
| `test/photo-cache.test.js` | Overlapping signing requests, fresh URL reuse/expiry, identity-generation invalidation, retry after failure, and forced renewal deduplication |
| `test/seo.test.js` | Public origin validation, canonical/noindex handling, crawler files, safe metadata escaping, public catalog reads and generated route metadata |
| `test/supabase.integration.test.js` | Actual local PostgreSQL/Auth/Data API/Storage/Edge calls, permissions, publication, upload verification, transactional/reference behavior, import/checksums, and public-key-only REST/signing |
| `test/fixtures/sqlite-catalog.js` | Isolated SQLite fixture for producing/checking old-format catalog data; never imported by runtime pages/functions |
| `scripts/test-supabase.js` | Local service setup and lifecycle for that integration test |

### Full backend integration suite

**This suite drops/recreates the local `club_retro` schema and catalog RPCs. Treat the local catalog as disposable before running it.** Stop `npm run local` or a separately running function server first.

```bash
npm run backend:start
npm run test:integration
```

The runner reads local credentials, checks the loopback stack address, creates a temporary function environment, starts the real Edge Function, and invokes Node's test runner. It does not use arbitrary production values from `.env`. The test creates temporary users/uploads and resets its schema as part of verification. Do not run two reset-based fixtures or a browser fixture that resets the same database concurrently.

Run `npm run local` afterwards to check the resulting stack and restore generated owner access if the suite replaced its catalog schema. Seeding respects removal reservations, including ones left by import fixtures, so it does not promise to recreate every original example product.

### Manual end-to-end check

1. Run `npm run local`; check the website and Studio are different working addresses.
2. Sign in at `/admin` with the generated account and save a new draft with price, sizes, and measurements.
3. Upload a small supported image, select it as cover, and save. Reload the editor to check persistence.
4. In an incognito browser confirm the draft is absent; then publish and verify the Store/product image appears.
5. Exercise filters, price/name sorting, featured story links, gallery controls, cart quantity/selection, and inquiry links.
6. Test footer/banner destinations; unpublish/remove the test product and confirm the public view updates after refresh.
7. Log out and confirm private editor values clear. A non-owner Auth user must not obtain the editable snapshot or upload authorization.
8. Leave a tab hidden and resume it; check refresh resumes and signed images remain usable. Respect reduced-motion settings and keyboard navigation.
9. Restart the launcher; confirm existing products and the saved local account are retained.

## Making changes

### Pick the correct layer

| Intended change | Start here |
| --- | --- |
| New route or navigation | `src/App.jsx`, `Header.jsx`, and a page under `src/pages/` |
| Catalog UI, sort, or facets | `StorePage.jsx`, `ProductCard.jsx`, and relevant CSS |
| Product detail/cart behavior | `StoreProductPage.jsx`, `CartPage.jsx`, `useCart.js`, shared format helpers |
| Owner form field | `AdminPage.jsx` plus `_shared/catalog-fields.js`; update SQL validation/projection if necessary |
| New privileged operation | `_shared/admin-handler.js`, service-only `catalog_mutate`, and `admin.js` caller |
| Public response shape | `get_catalog` in a new SQL migration and `src/data/catalog.js`/`toProduct` |
| Image policy or upload rules | Handler, shared image helpers, bucket configuration, Storage policy, and cache tests |
| Shared banner/footer behavior | `_shared/home-banner.js` / `home-footer.js`, field validation, consuming pages, and SQL projection |
| Bundled artwork/story defaults | `_shared/products.js` and `public/images/` |
| Deployment behavior | `wrangler.jsonc`, public headers, hosted settings, and `DEPLOY.md` |
| Local orchestration | `scripts/local.js` and the startup section of this guide |

For a new product field, follow it end to end: editor draft/default -> request payload -> shared normalization -> stored JSONB -> database constraints/reference checks -> `toProduct`/public projection -> rendered UI -> meaningful validation tests. An editor-only change may otherwise appear to save but be discarded by the backend's explicit record construction.

For SQL, append a migration and test it against a local stack before production. Do not change an already-applied checksum. For shared modules imported by both the browser and Deno, keep platform-specific APIs in adapters. Release shared behavior changes to both the function and frontend when they affect their contract.

### Improve performance with evidence

Current optimizations are split admin/SDK loading, direct public REST calls, shared signing work, visibility/online-aware refresh, stale-read protection, memoized Store derivations, image priority/lazy loading, and immutable caching of fingerprinted assets.

Use production `npm run build` output and browser Network/Performance tools when evaluating a change. Compare compressed initial download, request count, image bytes, main-thread time, and visible interactions under the same conditions. Do not label the development-server payload as production size.

The public catalog and owner snapshot currently fetch all relevant rows; there is no pagination or server search. If the catalog grows, measure payload/CPU before adding pagination and indexes, and design stable filtering/sorting contracts across both layers. Upload validation does not resize/compress photos; appropriately sized WebP/JPEG assets can reduce bandwidth substantially. Avoid permanent caching of signed URLs or static-only assumptions about catalog content.

Add tests for behavioral boundaries such as authorization, race conditions, cache expiry, reference validity, and money representation. Avoid tests that merely duplicate trivial implementation steps. Use a browser for transitions, focus, responsive layouts, and actual upload/publication flows.

## Troubleshooting

| Symptom | Check / resolution |
| --- | --- |
| Nothing at `localhost:54323` | That is Studio. Confirm Docker is running and Studio is enabled; the launcher restarts an old stack to activate it. Inspect `.local/supabase-start.log`. |
| Dashboard works but no website | Run `npm run local`; starting Supabase alone does not start React/Wrangler. |
| Launcher reports port 5173 occupied | Stop the previous Vite/Wrangler/site process, then retry. |
| Docker cannot start services | Check Docker daemon, disk/memory availability, container logs, and first-run image downloads. |
| Catalog temporarily unavailable | Check local API health and Data API response; standalone Vite needs the correct local public values. The launcher supplies them automatically. |
| Function CORS error | Verify the exact frontend origin, including port. Use `localhost:5173` or `127.0.0.1:5173`; re-serve after environment edits. |
| Login works but editor is denied | Auth identity exists but may not be allowlisted. The launcher restores its generated local UUID; hosted owners need intentional `owner:set`. |
| Generated password no longer works | Check `.local/owner.json` and whether that Auth account's password was changed outside the launcher. The launcher does not reset an existing user's password on every start. |
| Photos blank/broken | Check upload completion, publication, private bucket policy, signed URL expiry, and actual Supabase URL. `/uploads/...` is not a local HTTP file route. |
| MIME/type or size rejection | Choose JPEG/PNG/WebP at most 5 MiB; actual bytes must match the declared format/size. |
| Saved field disappears | Trace explicit shared field normalization and the returned/stored record, not only React state. |
| Applied migration changed | Restore the original SQL file from Git and create a new migration for the intended change. |
| PostgreSQL permission error | Maintenance needs the schema-owner URI; browser keys are not database administrator credentials. |
| SQLite import in a test trace | It belongs to the optional legacy import/fixture coverage; the live database is PostgreSQL. |
| `node-domexception` deprecation | It is an indirect Wrangler dependency; inspect with `npm explain node-domexception`. It is not a runtime SQLite/database error. |
| npm blocks build-tool install scripts | Review `npm install-scripts ls`; approve `esbuild`/`workerd` specifically if needed, rerun `npm ci`, then build/check. |
| Changes absent after local edit | `npm run local` serves a built snapshot. Restart it or use the hot-reload workflow. |
| Deployment reaches localhost backend | Rebuild with hosted `VITE_` values via `npm run deploy`; do not upload the launcher's local `dist/` unchanged. |

Keep generated keys/passwords out of screenshots, Git, and issue logs. When reporting a failure, include the command, relevant redacted log/error, and which local URL failed.
