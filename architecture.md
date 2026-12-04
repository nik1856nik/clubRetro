# Club Retro website architecture

One FastAPI codebase serves the storefront, checkout, staff screens, JSON API, and signed WhatsApp webhook. A second process runs the alert worker from the same codebase. PostgreSQL is the production database. Local simulation can use a single SQLite file with WAL and foreign-key checks enabled. The interface uses HTML, CSS, and JavaScript served by FastAPI so the complete website runs from one origin with the existing approved dependencies.

```mermaid
flowchart TD
  C["Customer submits checkout"] --> A["FastAPI validates cart and delivery fields"]
  A --> D["One transaction saves order, stock and alert"]
  D --> R["Return order receipt"]
  D --> W["Worker claims pending alert"]
  W --> M["WhatsApp Cloud API"]
  M --> H["Signed delivery webhook"]
  H --> V["Staff view shows status"]
  W --> V
```

## Storage and consistency

| Table | Purpose |
| --- | --- |
| `products`, `product_variants`, `product_photos`, `stock` | Jersey listing, visibility, gallery, sizes, inventory and base price. |
| `collections`, `collection_products` | Editable stories and ordered jersey membership. |
| `banners`, `offers` | Editorial placements and scheduled discounts. |
| `media` | Staff uploads. Public image access follows the publication status of the record using the image. |
| `fulfillment` | Staff order progress. Older orders without a row start as New. |
| `orders` | Delivery fields, totals, order reference, checkout idempotency key, and request fingerprint. |
| `order_items` | Saved jersey, size, price, and quantity for each line. |
| `order_alerts` | One alert per order with its status, retry timing, attempts, and provider message ID. |

The checkout transaction claims the idempotency key, reduces available stock with conditional updates in stable SKU order, writes order items, and queues the alert. Any stock or price conflict rolls back all of those writes. Active offers apply the largest eligible discount to each unit with a minimum sale price of ₹1. Catalog mutations and checkout share a transaction lock in PostgreSQL. SQLite serializes writers. Staff can move New to Processing or Cancelled, and Processing to Shipped or Cancelled. Eligible cancellations restore stock once and prevent unsent alerts. If identical checkout submissions overlap, the first commit wins and duplicates return its receipt. The same key with different normalized details returns a conflict. The private checkout key can recover only the receipt and payment total. The order reference alone does not grant access to delivery details.

## Worker and webhook

The worker claims due rows using PostgreSQL row locking with `SKIP LOCKED`, or SQLite's serialized write transaction in local mode. It commits the claim before making the HTTP request. The WhatsApp template receives the order reference, a brief item summary, and total due. The URL button opens the corresponding signed-in staff order. The attempt ID goes into Meta's opaque callback field so a webhook can update delivery status even if it arrives before the worker finishes recording the response.

Confirmed rate-limit rejections are retried after 30 seconds, 2 minutes, and 10 minutes. The retry count applies to each retry cycle. Ambiguous transport errors, unconfirmed gateway failures, and expired worker claims move to **Check delivery**. They do not trigger another send. The webhook verifies the request signature, matches the configured sender, and updates the current attempt only. Duplicate or late callbacks do not downgrade a delivery or change a newer attempt.

## HTTP routes

| Method and route | Purpose |
| --- | --- |
| `GET /api/store`, `GET /api/catalog` | Published storefront, checkout stock, effective prices and delivery charge. |
| `GET /api/admin/store` | Staff listings including drafts and archived records. |
| `PUT /api/admin/products/{slug}`, `/collections/{slug}`, `/banners/{placement}`, `/offers/{slug}` | Edit and publish storefront content. |
| `POST /api/admin/media`, `GET /media/{id}` | Staff image upload and public fetch for published media. |
| `POST /api/checkout` | Validate and place an order or replay an identical submission. |
| `POST /api/checkout/receipt` | Recover the receipt using the browser's private checkout key. |
| `POST /api/admin/session`, `DELETE /api/admin/session` | Sign in or out with a time-limited, signed, HTTP-only cookie. |
| `GET /api/admin/orders`, `GET /api/admin/orders/{ref}` | Browse or read orders as staff. |
| `PUT /api/admin/orders/{ref}/fulfillment` | Update fulfillment and restock on allowed cancellation. |
| `POST /api/admin/orders/{ref}/retry-alert` | Requeue a confirmed failed alert. |
| `GET /webhooks/whatsapp`, `POST /webhooks/whatsapp` | Verify the Meta callback URL and receive signed status events. |

The browser and API share an origin. Browser writes check `APP_ORIGIN`. Production requires HTTPS, a PostgreSQL URL, and staff secrets. Keep the production staff interface behind the host's staff access controls or apply sign-in rate limiting at the reverse proxy. Run the app and worker as separate supervised processes and avoid logging request bodies.

## Run locally

Use Python 3.12. Requirements are pinned for Linux and the tests use `unittest`. If the listed packages are unavailable, approve their installation before running the install command.

```bash
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements-dev.txt
```

If the environment already has FastAPI and Uvicorn, the SQLite demo needs no database driver. In the API terminal, initialize a demo database and set a staff password.

```bash
export APP_ORIGIN=http://127.0.0.1:8000
export ADMIN_PASSWORD='local-only-use-a-unique-password'
export SESSION_SECRET="$(python -c 'import secrets; print(secrets.token_hex(32))')"
python -m club_retro init --seed-demo
python -m uvicorn club_retro.main:create_app --factory --host 127.0.0.1 --port 8000
```

Open `http://127.0.0.1:8000/` for the storefront or `/admin` for staff. In a second terminal from the project directory, using the same Python environment, run `python -m club_retro worker`. Open a product, select a size, add it to the bag, place a test order, and open `/admin/orders`. The alert should change from **Pending** to **Simulated**. Use `python -m club_retro worker --once` to process one due alert while debugging.

## Configure real WhatsApp delivery

1. Set `APP_ENV=production`, an HTTPS `APP_ORIGIN`, a PostgreSQL `DATABASE_URL`, and private values for `ADMIN_PASSWORD` and `SESSION_SECRET` in both processes. Set the agreed delivery charge with `SHIPPING_PAISE`.
2. Run `python -m club_retro init` without demo seeding. Use the staff admin to enter and publish the real jerseys, variants, stories, prices and stock. Replace any example copy and confirm the delivery area and charge before launch. Use a production database role appropriate for the schema and application.
3. In the [Meta WhatsApp Business Platform](https://developers.facebook.com/documentation/business-messaging/whatsapp/overview/), prepare the Cloud API sender. Record the store recipient's opt-in. Submit the configured template with three body variables in this order: order reference, item summary, amount due. Set its first button to open the staff URL with a dynamic order reference suffix, for example `https://store.example/admin/orders/{{1}}`. For approval, use sample values without customer details.
4. Set `WHATSAPP_MODE=live` and the `WHATSAPP_TO`, `META_PHONE_NUMBER_ID`, `META_ACCESS_TOKEN`, `META_APP_SECRET`, `META_VERIFY_TOKEN`, `META_GRAPH_VERSION`, `META_TEMPLATE`, and `META_TEMPLATE_LANGUAGE` values shown in [.env.example](.env.example). Use the recipient in international format and a Meta Graph version supported by your app. The example file is a reference. Set the real values in the host's private environment.
5. Subscribe Meta to `messages` at `https://your-store.example/webhooks/whatsapp`. Test one authorized order and verify that Admin shows the matching delivered status before rollout.

## Verification and debugging

```bash
python -m unittest discover -s tests -v
```

Set `TEST_DATABASE_URL` to a disposable PostgreSQL database to run the same test suite against PostgreSQL. Tests create and remove their own isolated schemas and use simulated or controlled WhatsApp responses. For a real order, search by its order reference in staff orders and then check the worker logs for the same reference. The staff detail shows the latest alert error, attempt count, and any provider message ID. An alert failure leaves the order intact.
