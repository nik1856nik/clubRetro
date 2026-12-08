# Club Retro

Club Retro is a jersey catalog with a React storefront, an Express API, and an admin editor. The catalog uses Node.js's built-in SQLite module.

## Requirements

- Node.js **22.13.0 or later** and npm. Check your versions with `node --version` and `npm --version`.
- A writable data directory for the SQLite database and uploaded photos. This defaults to `./data` and is created on first startup.

## Set up the project

From the repository root, install dependencies and create a local `.env` file from the example. If you already have a `.env` file, keep it and skip the copy command.

```sh
npm ci
cp .env.example .env
```

To use the admin editor, set `ADMIN_USERNAME` and `ADMIN_PASSWORD` in `.env`. The storefront works with both values blank. Set `WHATSAPP_BUSINESS_NUMBER` if you want to enable WhatsApp inquiry links.

## Run locally

Build the frontend and start Express. Express serves both the built storefront and the API on the same address.

```sh
npm run build
npm start
```

With the default host and port, open the [home page](http://127.0.0.1:3001/), [store](http://127.0.0.1:3001/store), or [admin editor](http://127.0.0.1:3001/admin). Press `Ctrl+C` to stop the server. Rebuild after changing the frontend and restart Express after changing `.env`.

## Frontend development

Start Express in one terminal from the repository root.

```sh
npm run server
```

In a second terminal, start Vite.

```sh
npm run dev
```

Open the URL printed by Vite and append `/admin` to use the editor. Vite reloads frontend changes and proxies `/api` and `/uploads` requests to Express. This workflow can run before you build the frontend. If you change the Express address, start Vite with the matching proxy target, for example `CATALOG_PROXY_TARGET=http://127.0.0.1:3002 npm run dev`.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `ADMIN_USERNAME` | Owner username. Admin sign-in stays disabled until both credentials are set. |
| `ADMIN_PASSWORD` | Owner password. Use a strong, unique value and keep it in your local `.env` or the server environment. |
| `WHATSAPP_BUSINESS_NUMBER` | Business number with country code, using digits only, without a leading zero or plus sign. Leave blank to hide WhatsApp inquiry links. |
| `DATA_DIR` | Persistent data directory. Defaults to `./data`. Use the same directory each time you start the server. |
| `HOST` | Bind address. Defaults to `127.0.0.1`. |
| `PORT` | Express port. Defaults to `3001`. |
| `ADMIN_SECURE_COOKIES` | Set to `true` when serving the admin over HTTPS through a TLS proxy. |
| `CATALOG_PROXY_TARGET` | Optional Vite proxy target if Express uses a different address. Set it in the Vite command environment. Defaults to `http://127.0.0.1:3001`. |

## Manage the catalog

Sign in at `/admin` to add or edit jerseys. Upload up to eight JPEG, PNG, or WebP photos at 5 MB each, select a cover, and save the jersey as a draft or publish it. A blank price is hidden in Store and on the detail page. Unpublishing removes the jersey from the public catalog while preserving its record and photos. A jersey's URL stays the same when you edit its name.

Barcelona and Japan Sakura Edition are seeded with their existing artwork and unset prices. Their Featured photos and hero artwork are bundled with the site. The database is stored in `DATA_DIR/catalog.sqlite` and uploaded photos in `DATA_DIR/uploads/`. Preserve the entire data directory when moving the server.

## Run tests

```sh
npm test
```

The tests use temporary data and cover the catalog API, including admin sign-in, uploads, publication, persistence, and WhatsApp links.
