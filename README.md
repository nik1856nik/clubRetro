# Club Retro

Club Retro is a jersey catalog with a React storefront and a single-server Express backend. The backend uses Node's built-in SQLite module. Use Node.js 22.13 or later.

## Run locally

```sh
npm ci
cp .env.example .env
# Edit .env and set your own ADMIN_USERNAME and ADMIN_PASSWORD.
npm run build
npm start
```

Open http://127.0.0.1:3001/store for the catalog and http://127.0.0.1:3001/admin for the editor.

For frontend development, run `npm run server` in one terminal and `npm run dev` in another. The Vite server proxies catalog and image requests to Express. Open the URL Vite prints.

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

Barcelona and Japan Sakura Edition are seeded with their existing artwork and unset prices. Their Featured photos and hero artwork are bundled with the site. SQLite records and uploaded photos live together in `DATA_DIR`. Preserve this directory when restarting or moving the server.

Run `npm test` for catalog authentication, upload validation, persistence, publication, and WhatsApp link checks.
