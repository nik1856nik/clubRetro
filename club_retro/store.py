import time
from datetime import datetime
from typing import Annotated
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field, model_validator

SLUG = r"^[a-z0-9][a-z0-9-]{0,59}$"
SIZES = ("S", "M", "L", "XL", "XXL")
STATUS = r"^(draft|published|archived)$"
IMAGE = r"^$|^/media/[a-f0-9]{32}$|^/static/assets/[a-z0-9-]+\.(png|jpg|jpeg|webp)$"
TARGET = r"^/(shop|collections|featured|about|products/[a-z0-9-]+|featured/[a-z0-9-]+|collections/[a-z0-9-]+)$"


class StoreError(Exception):
    pass


class Record(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Variant(Record):
    size: str = Field(pattern=r"^(S|M|L|XL|XXL)$")
    available: int = Field(strict=True, ge=0, le=100_000)


class Product(Record):
    name: str = Field(min_length=1, max_length=100)
    team: str = Field(min_length=1, max_length=80)
    season: str = Field(pattern=r"^(19|20)[0-9]{2}$")
    kit: str = Field(min_length=1, max_length=50)
    description: str = Field(max_length=3000)
    image: str = Field(pattern=IMAGE)
    price_paise: int = Field(strict=True, ge=100, le=1_000_000)
    status: str = Field(pattern=STATUS)
    variants: list[Variant] = Field(max_length=5)
    photos: list[Annotated[str, Field(pattern=IMAGE)]] = Field(default_factory=list, max_length=3)

    @model_validator(mode="after")
    def sizes_are_unique(self):
        if len({item.size for item in self.variants}) != len(self.variants):
            raise ValueError("Each size may appear once.")
        if self.status == "published" and not self.variants:
            raise ValueError("Set up at least one size before publishing.")
        if len({self.image, *self.photos}) != 1 + len(self.photos) or "" in self.photos:
            raise ValueError("Choose distinct gallery images.")
        return self


class Collection(Record):
    name: str = Field(min_length=1, max_length=100)
    synopsis: str = Field(max_length=240)
    story: str = Field(max_length=4000)
    image: str = Field(pattern=IMAGE)
    status: str = Field(pattern=STATUS)
    products: list[str] = Field(max_length=100)


class Banner(Record):
    headline: str = Field(min_length=1, max_length=100)
    button: str = Field(min_length=1, max_length=40)
    target: str = Field(pattern=TARGET)
    image: str = Field(pattern=IMAGE)
    status: str = Field(pattern=STATUS)


class Offer(Record):
    name: str = Field(min_length=1, max_length=100)
    kind: str = Field(pattern=r"^(percent|fixed)$")
    amount: int = Field(strict=True, ge=1, le=1_000_000)
    product_slug: str | None = Field(default=None, pattern=SLUG)
    collection_slug: str | None = Field(default=None, pattern=SLUG)
    starts_at: datetime
    ends_at: datetime
    status: str = Field(pattern=STATUS)

    @model_validator(mode="after")
    def check_offer(self):
        if bool(self.product_slug) == bool(self.collection_slug):
            raise ValueError("Choose one jersey or collection.")
        if self.starts_at.utcoffset() is None or self.ends_at.utcoffset() is None or self.starts_at >= self.ends_at:
            raise ValueError("Supply an end time after the start and include time zones.")
        if self.kind == "percent" and self.amount > 99:
            raise ValueError("Percentage discounts range from 1 to 99.")
        return self


class Fulfillment(Record):
    status: str = Field(pattern=r"^(processing|shipped|cancelled)$")


def lock_catalog(tx):
    if tx.postgres:
        tx.execute("SELECT pg_advisory_xact_lock(?)", (2038300171,))


def _save(tx, table, key, value, fields):
    columns = ", ".join([key, *fields])
    marks = ", ".join("?" for _ in range(len(fields) + 1))
    updates = ", ".join(f"{name} = excluded.{name}" for name in fields)
    tx.execute(f"INSERT INTO {table} ({columns}) VALUES ({marks}) ON CONFLICT ({key}) DO UPDATE SET {updates}",
               (value, *fields.values()))


def product_variants(tx, slug, include_disabled=False):
    return [dict(row) for row in tx.execute(
        """SELECT stock.* FROM stock JOIN product_variants ON stock.sku = product_variants.sku
        WHERE product_slug = ? AND (enabled = 1 OR ? = 1) ORDER BY CASE size WHEN 'S' THEN 1 WHEN 'M' THEN 2
            WHEN 'L' THEN 3 WHEN 'XL' THEN 4 ELSE 5 END""", (slug, int(include_disabled)))]


def _price_rules(tx, now):
    rows = tx.execute(
        """SELECT offers.kind, offers.amount, offers.product_slug, collection_products.product_slug AS member
        FROM offers LEFT JOIN collections ON collections.slug = offers.collection_slug
        LEFT JOIN collection_products ON collection_products.collection_slug = collections.slug
        WHERE offers.status = 'published' AND starts_at <= ? AND ends_at > ?
            AND (offers.product_slug IS NOT NULL OR collections.status = 'published')""", (now, now))
    rules = {}
    for row in rows:
        slug = row["product_slug"] or row["member"]
        if slug:
            rules.setdefault(slug, []).append((row["kind"], row["amount"]))
    return rules


def effective_price(price, rules):
    return min([price] + [max(100, price - (price * amount // 100 if kind == "percent" else amount))
                          for kind, amount in rules])


def checkout_rules(tx, now):
    products = {row["sku"]: (row["slug"], row["status"] == "published" and bool(row["enabled"]))
                for row in tx.execute(
                    "SELECT sku, slug, status, enabled FROM product_variants JOIN products ON product_slug = slug")}
    return products, _price_rules(tx, now)


def view_store(db, admin=False):
    visibility = "" if admin else " WHERE status = 'published'"
    tables = ("products", "collections", "banners", "offers") if admin else ("products", "collections", "banners")
    with db.transaction() as tx:
        data = {table: [dict(row) for row in tx.execute(f"SELECT * FROM {table}" + visibility + " ORDER BY 1")]
                for table in tables}
        rules = _price_rules(tx, int(time.time()))
        names = {item["slug"] for item in data["products"]}
        for item in data["products"]:
            variants = product_variants(tx, item["slug"])
            item["price_paise"] = min((row["price_paise"] for row in variants), default=0)
            item["variants"] = [
                dict(row, price_paise=effective_price(row["price_paise"], rules.get(item["slug"], [])))
                if not admin else row for row in variants
            ]
            item["photos"] = [row["image"] for row in tx.execute(
                "SELECT image FROM product_photos WHERE product_slug = ? ORDER BY position", (item["slug"],))]
        if not admin:
            data["products"] = [product for product in data["products"] if product["variants"]]
            names = {item["slug"] for item in data["products"]}
        for item in data["collections"]:
            item["products"] = [row["product_slug"] for row in tx.execute(
                "SELECT product_slug FROM collection_products WHERE collection_slug = ? ORDER BY position", (item["slug"],))
                if row["product_slug"] in names]
        if not admin:
            collection_names = {item["slug"] for item in data["collections"]}
            data["banners"] = [item for item in data["banners"]
                               if _active_target(item["target"], names, collection_names)]
        return data


def _active_target(target, products, collections):
    path = target.strip("/").split("/")
    return len(path) == 1 or path[1] in (products if path[0] == "products" else collections)


def _check_image(tx, path):
    if path.startswith("/media/") and tx.execute("SELECT id FROM media WHERE id = ?", (path[7:],)).fetchone() is None:
        raise StoreError("Upload the image before saving.")


def save_product(db, slug, values):
    with db.transaction(write=True) as tx:
        lock_catalog(tx)
        for image in (values.image, *values.photos):
            _check_image(tx, image)
        _save(tx, "products", "slug", slug, values.model_dump(exclude={"variants", "price_paise", "photos"}))
        tx.execute("DELETE FROM product_photos WHERE product_slug = ?", (slug,))
        for position, image in enumerate(values.photos):
            tx.execute("INSERT INTO product_photos VALUES (?, ?, ?)", (slug, position, image))
        previous = {row["size"]: row["sku"] for row in product_variants(tx, slug, include_disabled=True)}
        variants = {item.size: item.available for item in values.variants}
        for size in previous.keys() | variants.keys():
            sku = previous.get(size) or f"CR-{uuid4().hex.upper()}"
            _save(tx, "stock", "sku", sku, {"jersey": values.name, "size": size,
                                          "price_paise": values.price_paise, "available": variants.get(size, 0)})
            _save(tx, "product_variants", "sku", sku, {"product_slug": slug, "enabled": int(size in variants)})


def save_collection(db, slug, values):
    with db.transaction(write=True) as tx:
        lock_catalog(tx)
        _check_image(tx, values.image)
        products = {row["slug"] for row in tx.execute("SELECT slug FROM products")}
        if len(set(values.products)) != len(values.products) or not set(values.products) <= products:
            raise StoreError("Select valid jerseys and include each only once.")
        _save(tx, "collections", "slug", slug, values.model_dump(exclude={"products"}))
        tx.execute("DELETE FROM collection_products WHERE collection_slug = ?", (slug,))
        for index, product in enumerate(values.products):
            tx.execute("INSERT INTO collection_products VALUES (?, ?, ?)", (slug, product, index))


def save_banner(db, placement, values):
    with db.transaction(write=True) as tx:
        lock_catalog(tx)
        _check_image(tx, values.image)
        if values.status == "published":
            path = values.target.strip("/").split("/")
            if len(path) == 2:
                table = "products" if path[0] == "products" else "collections"
                if tx.execute(f"SELECT slug FROM {table} WHERE slug = ? AND status = 'published'",
                              (path[1],)).fetchone() is None:
                    raise StoreError("Publish the destination before using it on a banner.")
        _save(tx, "banners", "placement", placement, values.model_dump())


def save_offer(db, slug, values):
    with db.transaction(write=True) as tx:
        lock_catalog(tx)
        table, target = ("products", values.product_slug) if values.product_slug else ("collections", values.collection_slug)
        if tx.execute(f"SELECT slug FROM {table} WHERE slug = ?", (target,)).fetchone() is None:
            raise StoreError("The selected offer destination does not exist.")
        fields = values.model_dump()
        fields.update(starts_at=int(values.starts_at.timestamp()), ends_at=int(values.ends_at.timestamp()))
        if fields["starts_at"] >= fields["ends_at"]:
            raise StoreError("Use an end time at least one second after the start.")
        _save(tx, "offers", "slug", slug, fields)


def put_media(db, mime, contents):
    identifier = uuid4().hex
    with db.transaction(write=True) as tx:
        tx.execute("INSERT INTO media VALUES (?, ?, ?)", (identifier, mime, contents))
    return "/media/" + identifier


def get_media(db, identifier, staff=False):
    with db.transaction() as tx:
        if not staff:
            path = "/media/" + identifier
            usage = any(tx.execute(f"SELECT 1 FROM {table} WHERE status = 'published' AND image = ? LIMIT 1",
                                   (path,)).fetchone() for table in ("products", "collections", "banners"))
            if not usage and not tx.execute(
                """SELECT 1 FROM product_photos JOIN products ON products.slug = product_slug
                WHERE products.status = 'published' AND product_photos.image = ? LIMIT 1""", (path,)
            ).fetchone():
                return None
        row = tx.execute("SELECT mime, content FROM media WHERE id = ?", (identifier,)).fetchone()
        return dict(row) if row else None


def fulfill(db, ref, new_status):
    with db.transaction(write=True) as tx:
        lock_catalog(tx)
        row = tx.execute(
            """SELECT COALESCE(fulfillment.status, 'new') AS status FROM orders
            LEFT JOIN fulfillment ON orders.ref = fulfillment.order_ref WHERE orders.ref = ?""", (ref,)).fetchone()
        if row is None:
            raise StoreError("Order was not found.")
        current = row["status"]
        if current == new_status:
            return
        if new_status not in {"new": ("processing", "cancelled"), "processing": ("shipped", "cancelled")}.get(current, ()):
            raise StoreError("That fulfillment transition is unavailable.")
        if new_status == "cancelled":
            tx.execute("""UPDATE stock SET available = available + (
                SELECT quantity FROM order_items WHERE order_ref = ? AND order_items.sku = stock.sku)
                WHERE sku IN (SELECT sku FROM order_items WHERE order_ref = ?)""", (ref, ref))
            tx.execute("""UPDATE order_alerts SET status = 'failed', last_error = 'Order cancelled before alert was sent'
                WHERE order_ref = ? AND status = 'pending'""", (ref,))
        _save(tx, "fulfillment", "order_ref", ref, {"status": new_status})
