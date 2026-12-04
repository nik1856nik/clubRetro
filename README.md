# Club Retro

Football jersey storefront, guest checkout, and private staff administration.
Browse products and collections, manage a shopping bag and saved jerseys, and
place cash-on-delivery orders. Staff can manage inventory, galleries, banners,
scheduled offers, and fulfillment. A database-backed worker handles WhatsApp
alerts. The Python application lives at the repository root; no frontend build
is needed.

## Local setup

Use Python 3.12 and GNU Make. Review the pinned runtime and test packages in
`requirements-dev.txt`, then run:

```bash
make setup
make serve
```

`make setup` creates `.venv`, creates a private `.env` with generated local staff
credentials if none exists, and initializes SQLite with demo jerseys. Existing
configuration and stock are preserved. Open <http://127.0.0.1:8000/>.
In a second terminal, start the simulated alert worker:

```bash
make worker
```

Select a jersey and size, add it to the bag, and continue to checkout. Open
<http://127.0.0.1:8000/admin> to manage the store or `/admin/orders` for orders. Use the
`ADMIN_PASSWORD` saved in your local `.env` to sign in. The worker changes the
alert from **Pending** to **Simulated** without contacting WhatsApp.

| Command | Purpose |
| --- | --- |
| `make test` | Run storefront, checkout, staff, fulfillment, and alert tests against SQLite. |
| `make worker-once` | Process one due alert and exit. |
| `make init` | Create missing tables and seed missing demo SKUs. |
| `make serve` | Load `.env` and run the local API on port 8000. |

The application itself reads exported environment variables, not `.env` files.
The Make targets load `.env` for local commands. If running Python directly,
export the settings first (see [architecture.md](architecture.md)). Keep
`APP_ORIGIN` aligned with the browser URL, including its port.

## Verification

When upgrading an existing installation, stop the API and worker, back up the
database, and run `python -m club_retro init` with the configured environment to
create the new storefront tables before restarting both processes. For the local
demo, `make init` also adds the demo storefront without resetting existing stock
or orders.

```bash
make test
TEST_DATABASE_URL=postgresql://user:password@localhost/disposable_db make test
```

PostgreSQL tests create and clean up isolated schemas; use a disposable database
and a role allowed to create schemas. GitHub Actions runs the suite against both
SQLite and PostgreSQL. All provider sends in the suite are simulated or mocked.

## Production configuration

Set the environment using [.env.example](.env.example) and follow the
[deployment and WhatsApp setup](architecture.md#configure-real-whatsapp-delivery).
Production needs PostgreSQL, an HTTPS origin, private staff credentials, actual
inventory, and separate supervised API and worker processes. Initialize with
`python -m club_retro init` without demo seeding. Configure Meta credentials and
the opted-in store recipient before enabling live alerts. Local setup does not
configure or send real WhatsApp messages.

See [design.md](design.md) for interface behavior and [architecture.md](architecture.md)
for transaction guarantees, API routes, and delivery reconciliation.
