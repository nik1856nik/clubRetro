import hashlib
import json
import re
import time
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from .store import checkout_rules, effective_price, lock_catalog


def clean_text(value):
    if any(ord(character) < 32 or 127 <= ord(character) <= 159 for character in value):
        raise ValueError("Enter this field on one line")
    return value


class Customer(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    name: str = Field(min_length=2, max_length=100)
    phone: str = Field(min_length=8, max_length=24)
    address: str = Field(min_length=5, max_length=240)
    city: str = Field(min_length=2, max_length=80)
    state: str = Field(min_length=2, max_length=80)
    pin: str = Field(pattern=r"^[1-9][0-9]{5}$")

    @field_validator("name", "address", "city", "state")
    @classmethod
    def single_line(cls, value):
        return clean_text(value)

    @field_validator("phone")
    @classmethod
    def phone_number(cls, value):
        number = re.sub(r"[ ()-]", "", value)
        if re.fullmatch(r"[6-9][0-9]{9}", number):
            number = "+91" + number
        if not re.fullmatch(r"\+[1-9][0-9]{7,14}", number):
            raise ValueError("Use an Indian mobile number or include a country code")
        return number


class Line(BaseModel):
    model_config = ConfigDict(extra="forbid")

    sku: str = Field(pattern=r"^[A-Z0-9][A-Z0-9_-]{0,49}$")
    quantity: int = Field(strict=True, ge=1, le=10)


class Checkout(BaseModel):
    model_config = ConfigDict(extra="forbid")

    checkout_key: UUID
    customer: Customer
    items: list[Line] = Field(min_length=1, max_length=10)
    expected_total_paise: int = Field(strict=True, ge=1, le=100_000_000)

    @model_validator(mode="after")
    def unique_items(self):
        if len({line.sku for line in self.items}) != len(self.items):
            raise ValueError("Each size and jersey may appear only once")
        return self


class OrderConflict(Exception):
    def __init__(self, code, message):
        self.code = code
        super().__init__(message)


def catalog(db):
    with db.transaction() as tx:
        products, rules = checkout_rules(tx, int(time.time()))
        result = []
        for row in tx.execute("SELECT * FROM stock ORDER BY jersey, size"):
            slug, visible = products.get(row["sku"], (None, True))
            if visible:
                result.append(dict(row, price_paise=effective_price(row["price_paise"], rules.get(slug, []))))
        return result


def _receipt(row):
    return {
        "order_ref": row["ref"],
        "subtotal_paise": row["subtotal_paise"],
        "shipping_paise": row["shipping_paise"],
        "total_paise": row["subtotal_paise"] + row["shipping_paise"],
        "payment_method": "cash_on_delivery",
    }


def receipt_for_key(db, key):
    with db.transaction() as tx:
        row = tx.execute("SELECT * FROM orders WHERE checkout_key = ?", (str(key),)).fetchone()
        return _receipt(row) if row else None


def place_order(db, request):
    lines = sorted(request.items, key=lambda line: line.sku)
    data = request.model_dump(mode="json", exclude={"checkout_key"})
    data["items"] = [line.model_dump() for line in lines]
    fingerprint = hashlib.sha256(json.dumps(data, sort_keys=True).encode()).hexdigest()
    key = str(request.checkout_key)
    shipping = db.settings.shipping_paise
    ref = "CR-" + uuid4().hex[:12].upper()
    now = int(time.time())
    customer = request.customer

    with db.transaction(write=True) as tx:
        lock_catalog(tx)
        products, rules = checkout_rules(tx, now)
        # Claim the checkout key before touching stock. A conflicting insert waits for its result.
        inserted = tx.execute(
            """INSERT INTO orders (
                ref, checkout_key, request_hash, customer_name, phone, address, city,
                state, pin, subtotal_paise, shipping_paise, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (checkout_key) DO NOTHING RETURNING ref""",
            (ref, key, fingerprint, customer.name, customer.phone, customer.address, customer.city,
             customer.state, customer.pin, request.expected_total_paise, shipping, now),
        ).fetchone()
        if not inserted:
            existing = tx.execute("SELECT * FROM orders WHERE checkout_key = ?", (key,)).fetchone()
            if existing["request_hash"] != fingerprint:
                raise OrderConflict("checkout_key_reused", "This checkout reference belongs to a different order.")
            return _receipt(existing), False

        subtotal = 0
        for line in lines:
            slug, visible = products.get(line.sku, (None, True))
            if not visible:
                raise OrderConflict("unavailable_stock", "A selected jersey size is no longer available.")
            item = tx.execute(
                """UPDATE stock SET available = available - ?
                WHERE sku = ? AND available >= ? RETURNING jersey, size, price_paise""",
                (line.quantity, line.sku, line.quantity),
            ).fetchone()
            if item is None:
                raise OrderConflict("unavailable_stock", "A selected jersey size is no longer available.")
            price = effective_price(item["price_paise"], rules.get(slug, []))
            subtotal += price * line.quantity
            tx.execute(
                "INSERT INTO order_items VALUES (?, ?, ?, ?, ?, ?)",
                (ref, line.sku, item["jersey"], item["size"], line.quantity, price),
            )

        if subtotal + shipping != request.expected_total_paise:
            raise OrderConflict("price_changed", "The order total changed. Review the updated summary and try again.")
        order = tx.execute(
            "UPDATE orders SET subtotal_paise = ? WHERE ref = ? RETURNING *", (subtotal, ref)
        ).fetchone()
        tx.execute(
            "INSERT INTO order_alerts (order_ref, status, available_at) VALUES (?, 'pending', ?)",
            (ref, now),
        )
        return _receipt(order), True


def recent_orders(db, limit, offset):
    with db.transaction() as tx:
        rows = tx.execute(
            """SELECT orders.ref, orders.created_at, orders.subtotal_paise, orders.shipping_paise,
                order_alerts.status AS alert_status, order_alerts.attempts, order_alerts.last_error,
                COALESCE(fulfillment.status, 'new') AS fulfillment_status
            FROM orders JOIN order_alerts ON order_alerts.order_ref = orders.ref
            LEFT JOIN fulfillment ON fulfillment.order_ref = orders.ref
            ORDER BY orders.created_at DESC, orders.ref DESC LIMIT ? OFFSET ?""",
            (limit, offset),
        )
        return [dict(row) for row in rows]


def order_detail(db, ref):
    with db.transaction() as tx:
        order = tx.execute(
            """SELECT orders.ref, orders.created_at, orders.subtotal_paise, orders.shipping_paise,
                customer_name, phone, address, city, state, pin,
                order_alerts.status AS alert_status, order_alerts.attempts, order_alerts.last_error,
                order_alerts.message_id, order_alerts.last_attempt_at,
                COALESCE(fulfillment.status, 'new') AS fulfillment_status
            FROM orders JOIN order_alerts ON order_alerts.order_ref = orders.ref
            LEFT JOIN fulfillment ON fulfillment.order_ref = orders.ref
            WHERE orders.ref = ?""",
            (ref,),
        ).fetchone()
        if not order:
            return None
        lines = tx.execute(
            """SELECT jersey, size, quantity, unit_paise FROM order_items
            WHERE order_ref = ? ORDER BY sku""", (ref,)
        )
        return {**dict(order), "items": [dict(line) for line in lines]}
