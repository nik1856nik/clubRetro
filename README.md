# Club Retro

Club Retro is a football jersey storefront with an owner editor. Visitors browse the collection, choose sizes, save a cart, and send an inquiry through WhatsApp. The owner manages products, images, filters, and homepage content from `/admin`.

Live website: **https://shop.clubretro.workers.dev**

## Documentation

| File | Read it for |
| --- | --- |
| [README.md](README.md) | Product overview, architecture, and reasons for the setup |
| [USAGE.md](USAGE.md) / [PDF manual](output/pdf/Club-Retro-Usage-Manual.pdf) | Everyday owner instructions, free-plan limits, and troubleshooting |
| [DEPLOY.md](DEPLOY.md) | Production deployment, releases, operations, and future CI/CD |
| [LOCAL.md](LOCAL.md) | Full local setup, source map, data flows, development, and testing |
| [COMPARE.md](COMPARE.md) | A direct comparison with the pinned GitHub `main` commit |

## Overall architecture

```mermaid
flowchart LR
  Visitor[Visitor or owner] --> Frontend[React website on Cloudflare]
  Frontend --> Reads[Supabase Data API]
  Frontend --> Auth[Supabase Auth]
  Frontend --> Storage[Supabase private Storage]
  Frontend --> Function[Supabase catalog-admin Edge Function]
  Reads --> Database[(Supabase PostgreSQL)]
  Function --> Database
  Function --> Storage
  Frontend --> WhatsApp[WhatsApp inquiry]
```

| Component | Responsibility |
| --- | --- |
| React + React Router | Pages, product galleries, cart, and owner editor |
| Vite | Development tooling and the static production build |
| Cloudflare Workers Static Assets | Hosts the built website and handles direct links to React routes |
| Supabase PostgreSQL + Data API | Stores catalog content and exposes the public catalog |
| Supabase Auth | Signs in the owner |
| Supabase Storage | Stores uploaded images in a private bucket |
| Supabase Edge Function | Authorizes owner operations, validates edits, and verifies uploads |
| Browser localStorage | Keeps the visitor's cart on that browser |

Cloudflare serves the frontend. Supabase runs the backend. There is application backend code in the Edge Function and SQL functions, but no separate Express server to host. Wrangler is the Cloudflare command-line tool used for local previews and deployment.

## How the website is used

Visitors start at the homepage, explore curated stories at `/featured`, or browse and filter all published jerseys at `/store`. Product pages show photos, pricing when provided, sizes, and measurements. The cart at `/cart` can combine selected items into a WhatsApp inquiry.

The owner signs in at `/admin` with a confirmed Supabase Auth email/password. The account must also be on the database's owner allowlist. The editor supports drafts, publishing, photo galleries, cover and hover photos, featured selections, Store filters, and homepage banner/footer settings. Product changes persist in Supabase without rebuilding the frontend.

Checkout opens WhatsApp. This application does not collect payments, create order records, reserve inventory, or provide customer accounts. Carts stay on the visitor's browser; they do not sync between devices.

## Why this setup

- A static frontend is straightforward to publish and cache on Cloudflare.
- Supabase keeps the database, authentication, file storage, and backend functions together.
- Managed PostgreSQL removes the need to host or back up a live SQLite file on a web server.
- Public catalog reads go directly to Supabase; privileged work stays behind owner authorization.
- The owner editor and Auth SDK load separately so visitors download less JavaScript.
- The deployment is designed for Cloudflare Free and Supabase Free, using a free `workers.dev` address. A purchased domain is optional.

Free hosting has usage limits and availability tradeoffs. Supabase Free projects can pause after inactivity; review [deployment limits and maintenance](DEPLOY.md#free-plan-operation) before publishing. Free does not mean unlimited traffic or storage.

## Try the complete setup locally

Install Node.js **22.13+**, npm, and Docker. Start Docker, then run from the repository root:

```bash
npm ci
npm run local
```

Open **http://localhost:5173** for the website and **http://localhost:5173/admin** for the editor. The launcher prints a generated local owner login. With Studio enabled, the database dashboard is at **http://localhost:54323**.

This runs the built frontend through Cloudflare's local runtime and the backend in local Supabase containers. The launcher configures local keys automatically and preserves existing local catalog data. It does not import an old SQLite database. See [LOCAL.md](LOCAL.md) for startup details, logs, hot reload, and tests.

## Publish it

Follow [DEPLOY.md](DEPLOY.md). Production setup creates the Supabase schema, owner account, bucket, and Edge Function, then builds and deploys the React assets to Cloudflare. Only public configuration belongs in the frontend build.

Production builds also generate `robots.txt`, `sitemap.xml`, `llms.txt` (with a `llm.txt` alias), and route-specific search/social metadata. The public URL defaults to the current workers.dev address and can be changed with `VITE_SITE_URL`. See [SEO setup and recommendations](DEPLOY.md#seo-files-and-search-visibility), including when to rebuild after catalog edits.

For contributors coming from the original Express/SQLite application, start with [COMPARE.md](COMPARE.md).
