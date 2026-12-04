import hashlib
import hmac
import json
import os
import tempfile
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from dataclasses import replace
from io import BytesIO
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.parse import parse_qsl, quote, urlencode, urlsplit, urlunsplit
from uuid import uuid4

from fastapi.testclient import TestClient

from club_retro.config import Settings
from club_retro.database import Database
from club_retro.main import create_app
from club_retro.orders import Checkout, OrderConflict, catalog, place_order, recent_orders
from club_retro.whatsapp import SendResult, build_message, claim_alert, finish_alert, send_message, work_once


def request_data(sku="SAKURA-M", price=149900, quantity=1):
    return {
        "checkout_key": str(uuid4()),
        "customer": {
            "name": "Test Customer", "phone": "9876500000", "address": "10 Example Street",
            "city": "Kochi", "state": "Kerala", "pin": "682001",
        },
        "items": [{"sku": sku, "quantity": quantity}],
        "expected_total_paise": price * quantity,
    }


class CheckoutTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        uri = os.getenv("TEST_DATABASE_URL")
        database = self.make_schema(uri) if uri else str(Path(folder.name) / "orders.sqlite3")
        self.settings = Settings(
            database=database, origin="http://testserver", admin_password="local-test-password",
            session_secret="s" * 40, meta_phone_id="12345", meta_app_secret="test-only-secret",
            meta_verify_token="test-verification-code",
        )
        self.db = Database(self.settings)
        self.db.initialize(seed_demo=True)
        self.client = TestClient(create_app(self.settings))
        self.addCleanup(self.client.close)
        self.origin = {"Origin": self.settings.origin}

    def make_schema(self, uri):
        import psycopg
        from psycopg import sql

        parsed = urlsplit(uri)
        schema = "cr_test_" + uuid4().hex
        statement = sql.Identifier(schema)
        with psycopg.connect(uri, autocommit=True) as connection:
            connection.execute(sql.SQL("CREATE SCHEMA {}").format(statement))

        def drop_schema():
            with psycopg.connect(uri, autocommit=True) as connection:
                connection.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(statement))

        self.addCleanup(drop_schema)
        options = dict(parse_qsl(parsed.query))
        options["options"] = f"-c search_path={schema}"
        return urlunsplit(parsed._replace(query=urlencode(options, quote_via=quote)))

    def count(self, table):
        if table not in ("orders", "order_alerts", "order_items"):
            raise ValueError("Unexpected test table")
        with self.db.transaction() as tx:
            return tx.execute(f"SELECT COUNT(*) AS n FROM {table}").fetchone()["n"]

    def available(self, sku="SAKURA-M"):
        return next(item["available"] for item in catalog(self.db) if item["sku"] == sku)

    def place(self, payload=None):
        return self.client.post("/api/checkout", json=payload or request_data(), headers=self.origin)

    def snapshot(self):
        return recent_orders(self.db, 1, 0)[0]

    def meta_event(self, job, state="delivered", message_id="wamid.example", phone_id="12345"):
        return {
            "object": "whatsapp_business_account",
            "entry": [{"changes": [{"field": "messages", "value": {
                "metadata": {"phone_number_id": phone_id},
                "statuses": [{"id": message_id, "status": state,
                              "biz_opaque_callback_data": job["attempt_ref"], "errors": [{"code": 131026}]}],
            }}]}],
        }

    def webhook(self, payload):
        raw = json.dumps(payload).encode()
        signature = hmac.new(self.settings.meta_app_secret.encode(), raw, hashlib.sha256).hexdigest()
        return self.client.post("/webhooks/whatsapp", content=raw,
                                headers={"X-Hub-Signature-256": "sha256=" + signature})

    def sign_in(self):
        return self.client.post("/api/admin/session", json={"password": self.settings.admin_password},
                                headers=self.origin)

    def test_checkout_records_and_replays_once(self):
        payload = request_data(quantity=2)
        original = self.place(payload)
        replay = self.place(payload)
        self.assertEqual(original.status_code, 201)
        self.assertEqual(replay.status_code, 200)
        self.assertEqual(original.json(), replay.json())
        self.assertEqual(self.available(), 10)
        self.assertEqual(self.count("orders"), 1)
        self.assertEqual(self.count("order_alerts"), 1)
        self.assertEqual(self.snapshot()["alert_status"], "pending")
        recovered = self.client.post("/api/checkout/receipt", json={"checkout_key": payload["checkout_key"]},
                                     headers=self.origin).json()
        self.assertEqual(recovered, original.json())
        self.assertNotIn("customer", recovered)

    def test_duplicate_concurrent_requests_share_one_order(self):
        payload = Checkout.model_validate(request_data())
        with ThreadPoolExecutor(4) as pool:
            results = list(pool.map(lambda _index: place_order(self.db, payload), range(4)))
        self.assertEqual(len({result[0]["order_ref"] for result in results}), 1)
        self.assertEqual(sum(result[1] for result in results), 1)
        self.assertEqual(self.available(), 11)

    def test_last_unit_never_oversells(self):
        with self.db.transaction(write=True) as tx:
            tx.execute("UPDATE stock SET available = 1 WHERE sku = ?", ("SAKURA-M",))

        def submit(_index):
            try:
                place_order(self.db, Checkout.model_validate(request_data()))
                return "created"
            except OrderConflict as error:
                return error.code

        with ThreadPoolExecutor(2) as pool:
            self.assertCountEqual(pool.map(submit, range(2)), ["created", "unavailable_stock"])
        self.assertEqual(self.available(), 0)
        self.assertEqual(self.count("order_alerts"), 1)

    def test_reused_key_with_different_customer_is_rejected(self):
        data = request_data()
        self.assertEqual(self.place(data).status_code, 201)
        changed = deepcopy(data)
        changed["customer"]["phone"] = "9876500001"
        self.assertEqual(self.place(changed).json()["detail"]["code"], "checkout_key_reused")
        self.assertEqual(self.count("orders"), 1)

    def test_price_or_later_stock_conflict_rolls_back_everything(self):
        wrong_price = request_data(price=1)
        self.assertEqual(self.place(wrong_price).json()["detail"]["code"], "price_changed")
        unavailable = request_data("BARCELONA-M", 159900)
        unavailable["items"].append({"sku": "SAKURA-L", "quantity": 10})
        response = self.place(unavailable)
        self.assertEqual(response.json()["detail"]["code"], "unavailable_stock")
        self.assertEqual(self.available("BARCELONA-M"), 10)
        for table in ("orders", "order_items", "order_alerts"):
            self.assertEqual(self.count(table), 0)

    def test_shipping_is_included_in_expected_total(self):
        app = create_app(replace(self.settings, shipping_paise=6500))
        with TestClient(app) as client:
            data = request_data()
            self.assertEqual(client.post("/api/checkout", json=data, headers=self.origin).status_code, 409)
            data["expected_total_paise"] += 6500
            saved = client.post("/api/checkout", json=data, headers=self.origin)
            self.assertEqual(saved.json()["shipping_paise"], 6500)
            self.assertEqual(saved.json()["total_paise"], 156400)

    def test_staff_cookie_and_private_address(self):
        ref = self.place().json()["order_ref"]
        url = "/api/admin/orders/" + ref
        self.assertEqual(self.client.get(url).status_code, 401)
        self.assertEqual(self.client.get("/admin/orders/" + ref).status_code, 200)
        signed = self.sign_in()
        self.assertEqual(signed.status_code, 200)
        self.assertIn("HttpOnly", signed.headers["set-cookie"])
        self.assertEqual(self.client.get(url).json()["phone"], "+919876500000")
        self.assertEqual(self.client.get(url).headers["cache-control"], "no-store")
        self.assertEqual(self.client.delete("/api/admin/session", headers=self.origin).status_code, 200)
        self.assertEqual(self.client.get(url).status_code, 401)

    def test_origin_and_customer_validation(self):
        self.assertEqual(self.client.post("/api/checkout", json=request_data()).status_code, 403)
        invalid = request_data()
        invalid["customer"]["pin"] = "abc"
        invalid["customer"]["phone"] = "555"
        response = self.place(invalid)
        self.assertEqual(response.status_code, 422)
        self.assertNotIn("9876500000", response.text)
        self.assertNotIn("input", response.json())
        self.assertEqual(self.count("orders"), 0)

    def test_simulation_processes_one_alert_without_provider_send(self):
        self.place()
        with ThreadPoolExecutor(2) as pool:
            self.assertCountEqual(pool.map(lambda _: work_once(self.db), range(2)), [True, False])
        self.assertEqual(self.snapshot()["alert_status"], "simulated")
        self.assertEqual(self.snapshot()["attempts"], 1)

    def test_bounded_retries_and_manual_retry_for_known_failure(self):
        ref = self.place().json()["order_ref"]
        started = int(time.time())
        reject = lambda _settings, _job: SendResult("retry", error="Meta HTTP 429")
        self.assertTrue(work_once(self.db, reject, lambda: started))
        self.assertFalse(work_once(self.db, reject, lambda: started + 29))
        for elapsed in (30, 150, 750):
            self.assertTrue(work_once(self.db, reject, lambda: started + elapsed))
        self.assertEqual(self.snapshot()["alert_status"], "failed")
        self.assertEqual(self.snapshot()["attempts"], 4)
        self.sign_in()
        response = self.client.post(f"/api/admin/orders/{ref}/retry-alert", headers=self.origin)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.snapshot()["alert_status"], "pending")

    def test_ambiguous_send_and_expired_claim_are_never_resent(self):
        ref = self.place().json()["order_ref"]
        now = int(time.time())
        job = claim_alert(self.db, now)
        self.assertIsNone(claim_alert(self.db, now + 100))
        self.assertEqual(self.snapshot()["alert_status"], "review")
        self.assertFalse(finish_alert(self.db, job, SendResult("accepted", "late-id"), now + 101))
        self.sign_in()
        response = self.client.post(f"/api/admin/orders/{ref}/retry-alert", headers=self.origin)
        self.assertEqual(response.status_code, 409)
        self.assertEqual(self.count("orders"), 1)

    def test_signature_verification_and_out_of_order_delivery(self):
        self.place()
        now = int(time.time())
        job = claim_alert(self.db, now)
        event = self.meta_event(job)
        invalid = self.client.post("/webhooks/whatsapp", json=event)
        self.assertEqual(invalid.status_code, 403)
        self.assertEqual(self.webhook(self.meta_event(job, phone_id="other")).status_code, 200)
        self.assertEqual(self.snapshot()["alert_status"], "sending")
        self.assertEqual(self.webhook(event).status_code, 200)
        self.assertEqual(self.webhook(event).status_code, 200)
        self.assertEqual(self.webhook(self.meta_event(job, state="failed")).status_code, 200)
        self.assertFalse(finish_alert(self.db, job, SendResult("accepted", "wamid.example"), now))
        self.assertEqual(self.snapshot()["alert_status"], "delivered")
        verification = self.client.get("/webhooks/whatsapp", params={
            "hub.mode": "subscribe", "hub.verify_token": self.settings.meta_verify_token, "hub.challenge": "314",
        })
        self.assertEqual(verification.text, "314")

    def test_failure_callback_cannot_promote_a_superseded_attempt(self):
        ref = self.place().json()["order_ref"]
        now = int(time.time())
        old_job = claim_alert(self.db, now)
        self.assertEqual(self.webhook(self.meta_event(old_job, "failed")).status_code, 200)
        self.assertEqual(self.snapshot()["alert_status"], "failed")
        self.sign_in()
        self.assertEqual(
            self.client.post(f"/api/admin/orders/{ref}/retry-alert", headers=self.origin).status_code, 200
        )
        new_job = claim_alert(self.db, now + 2)
        self.assertNotEqual(new_job["attempt_ref"], old_job["attempt_ref"])
        self.assertEqual(self.webhook(self.meta_event(old_job)).status_code, 200)
        self.assertEqual(self.snapshot()["alert_status"], "sending")

    def test_whatsapp_message_uses_configured_recipient_and_omits_customer_details(self):
        self.place()
        job = claim_alert(self.db, int(time.time()))
        message = build_message(replace(self.settings, whatsapp_to="+919876500001"), job)
        self.assertEqual(message["to"], "919876500001")
        self.assertEqual(message["biz_opaque_callback_data"], job["attempt_ref"])
        body, button = message["template"]["components"]
        self.assertEqual(body["parameters"][0]["text"], job["order_ref"])
        self.assertEqual(button["parameters"][0]["text"], job["order_ref"])
        self.assertNotIn("Test Customer", json.dumps(message))
        self.assertNotIn("9876500000", json.dumps(message))

    def test_live_mode_requires_production_and_real_configuration(self):
        with self.assertRaises(ValueError):
            replace(self.settings, whatsapp_mode="live").validate()

    def test_provider_response_classifies_acceptance_rejection_and_uncertainty(self):
        settings = replace(
            self.settings, whatsapp_mode="live", whatsapp_to="+919876500001",
            meta_graph_version="v25.0", meta_access_token="test-only",
        )
        self.place()
        job = claim_alert(self.db, int(time.time()))
        with patch("club_retro.whatsapp.build_opener") as opener:
            send = opener.return_value.open
            send.return_value = BytesIO(b'{"messages":[{"id":"wamid.accepted"}]}')
            self.assertEqual(send_message(settings, job), SendResult("accepted", "wamid.accepted"))
            request = send.call_args.args[0]
            self.assertEqual(request.full_url, "https://graph.facebook.com/v25.0/12345/messages")
            self.assertEqual(request.get_method(), "POST")
            for status, expected in ((429, "retry"), (400, "failed"), (503, "review")):
                with self.subTest(status=status):
                    send.side_effect = HTTPError(
                        request.full_url, status, "test", {}, BytesIO(b'{"error":{"code":100}}'),
                    )
                    self.assertEqual(send_message(settings, job).status, expected)
            send.side_effect = TimeoutError()
            self.assertEqual(send_message(settings, job).status, "review")
