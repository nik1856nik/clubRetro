import json
import logging
import time
from dataclasses import dataclass
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener
from uuid import uuid4

LOG = logging.getLogger(__name__)
LEASE_SECONDS = 90
RETRY_DELAYS = (30, 120, 600)
RATE_LIMIT_CODES = {4, 17, 613, 80007, 130429, 131056}


@dataclass(frozen=True)
class SendResult:
    status: str
    message_id: str | None = None
    error: str | None = None


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, request, file, code, message, headers, url):
        return None


def format_amount(paise):
    rupees, remainder = divmod(paise, 100)
    return f"INR {rupees:,}.{remainder:02d}"


def build_message(settings, job):
    description = " ".join(job["item_summary"].split())[:200]
    return {
        "messaging_product": "whatsapp",
        "to": settings.whatsapp_to.removeprefix("+"),
        "type": "template",
        "biz_opaque_callback_data": job["attempt_ref"],
        "template": {
            "name": settings.meta_template,
            "language": {"code": settings.meta_language},
            "components": [
                {
                    "type": "body",
                    "parameters": [
                        {"type": "text", "text": job["order_ref"]},
                        {"type": "text", "text": description},
                        {"type": "text", "text": format_amount(job["total_paise"])},
                    ],
                },
                {
                    "type": "button",
                    "sub_type": "url",
                    "index": "0",
                    "parameters": [{"type": "text", "text": job["order_ref"]}],
                },
            ],
        },
    }


def _api_error(response):
    try:
        data = json.loads(response.read(32_768))
        code = data["error"]["code"]
        return code if type(code) is int else None
    except (OSError, ValueError, TypeError, KeyError):
        return None


def send_message(settings, job):
    if settings.whatsapp_mode == "simulate":
        return SendResult("simulated")

    payload = json.dumps(build_message(settings, job)).encode()
    endpoint = f"https://graph.facebook.com/{settings.meta_graph_version}/{settings.meta_phone_id}/messages"
    request = Request(
        endpoint,
        data=payload,
        headers={"Authorization": f"Bearer {settings.meta_access_token}", "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with build_opener(NoRedirect()).open(request, timeout=10) as response:
            data = json.loads(response.read(65_536))
            message_id = data["messages"][0]["id"]
            if not isinstance(message_id, str) or not message_id or len(message_id) > 512:
                return SendResult("review", error="Meta responded without a valid message ID")
            return SendResult("accepted", message_id)
    except HTTPError as error:
        with error:
            code = _api_error(error)
        detail = f"Meta HTTP {error.code}" + (f", error {code}" if code is not None else "")
        if error.code == 429 or (400 <= error.code < 500 and code in RATE_LIMIT_CODES):
            return SendResult("retry", error=detail)
        if 400 <= error.code < 500 and error.code != 408 and code is not None:
            return SendResult("failed", error=detail)
        return SendResult("review", error=detail + "; acceptance could not be confirmed")
    except (URLError, OSError, ValueError, TypeError, KeyError, IndexError):
        return SendResult("review", error="Meta response unavailable; acceptance could not be confirmed")


def claim_alert(db, now):
    with db.transaction(write=True) as tx:
        tx.execute(
            """UPDATE order_alerts SET status = 'review', last_error = ?
            WHERE status = 'sending' AND last_attempt_at <= ?""",
            ("Worker stopped before recording the outcome; check WhatsApp before sending again", now - LEASE_SECONDS),
        )
        lock = " FOR UPDATE SKIP LOCKED" if tx.postgres else ""
        row = tx.execute(
            """SELECT order_ref, retry_count FROM order_alerts
            WHERE status = 'pending' AND available_at <= ?
                AND NOT EXISTS (SELECT 1 FROM fulfillment
                    WHERE fulfillment.order_ref = order_alerts.order_ref AND fulfillment.status = 'cancelled')
            ORDER BY available_at, order_ref LIMIT 1""" + lock,
            (now,),
        ).fetchone()
        if row is None:
            return None

        ref = row["order_ref"]
        attempt = uuid4().hex
        tx.execute(
            """UPDATE order_alerts SET status = 'sending', attempts = attempts + 1,
            last_attempt_at = ?, attempt_ref = ?, message_id = NULL, last_error = NULL WHERE order_ref = ?""",
            (now, attempt, ref),
        )
        order = tx.execute("SELECT subtotal_paise, shipping_paise FROM orders WHERE ref = ?", (ref,)).fetchone()
        lines = [
            f"{line['jersey']} · {line['size']} × {line['quantity']}"
            for line in tx.execute(
                "SELECT jersey, size, quantity FROM order_items WHERE order_ref = ? ORDER BY sku", (ref,)
            )
        ]
        return {
            **dict(row),
            "attempt_ref": attempt,
            "total_paise": order["subtotal_paise"] + order["shipping_paise"],
            "item_summary": ", ".join(lines),
        }


def finish_alert(db, job, result, now):
    status = result.status
    next_attempt = now
    retry_count = job["retry_count"]
    if status == "retry":
        if retry_count < len(RETRY_DELAYS):
            status = "pending"
            next_attempt += RETRY_DELAYS[retry_count]
            retry_count += 1
        else:
            status = "failed"
    with db.transaction(write=True) as tx:
        if status == "pending" and tx.execute(
            "SELECT 1 FROM fulfillment WHERE order_ref = ? AND status = 'cancelled'", (job["order_ref"],)
        ).fetchone():
            status = "failed"
        updated = tx.execute(
            """UPDATE order_alerts SET status = ?, message_id = ?, last_error = ?,
                available_at = ?, retry_count = ?
            WHERE attempt_ref = ? AND status = 'sending'""",
            (status, result.message_id, result.error, next_attempt, retry_count, job["attempt_ref"]),
        )
        return updated.rowcount == 1


def work_once(db, sender=send_message, clock=time.time):
    job = claim_alert(db, int(clock()))
    if job is None:
        return False
    result = sender(db.settings, job)
    changed = finish_alert(db, job, result, int(clock()))
    LOG.info(
        "order=%s whatsapp_result=%s recorded=%s", job["order_ref"], result.status, changed
    )
    return True


def retry_failed(db, ref):
    with db.transaction(write=True) as tx:
        update = tx.execute(
            """UPDATE order_alerts SET status = 'pending', available_at = ?, retry_count = 0,
                last_error = NULL, message_id = NULL, attempt_ref = NULL
            WHERE order_ref = ? AND status = 'failed'
                AND NOT EXISTS (SELECT 1 FROM fulfillment
                    WHERE fulfillment.order_ref = order_alerts.order_ref AND fulfillment.status = 'cancelled')""",
            (int(time.time()), ref),
        )
        return update.rowcount == 1


def _events(payload, sender_id):
    if payload.get("object") != "whatsapp_business_account":
        return
    for entry in payload.get("entry", []):
        for change in entry.get("changes", []):
            if change.get("field") != "messages":
                continue
            value = change.get("value", {})
            if value.get("metadata", {}).get("phone_number_id") == sender_id:
                yield from value.get("statuses", [])


def record_statuses(db, payload):
    states = {"sent": "accepted", "delivered": "delivered", "read": "delivered", "failed": "failed"}
    with db.transaction(write=True) as tx:
        for event in _events(payload, db.settings.meta_phone_id):
            state = states.get(event.get("status"))
            message_id = event.get("id")
            if not state or not isinstance(message_id, str) or not 1 <= len(message_id) <= 512:
                continue
            attempt = event.get("biz_opaque_callback_data")
            if attempt is not None and (not isinstance(attempt, str) or len(attempt) != 32):
                continue
            error = None
            if state == "failed":
                errors = event.get("errors") or []
                code = errors[0].get("code") if errors and isinstance(errors[0], dict) else None
                error = f"Meta delivery error {code}" if type(code) is int else "Meta reported delivery failure"
            # The current attempt only. Slow events from an old attempt cannot affect a retry.
            identity = "(attempt_ref = ? AND (message_id IS NULL OR message_id = ?))" if attempt else "message_id = ?"
            target = (attempt, message_id) if attempt else (message_id,)
            predecessor = {
                "accepted": ("sending", "review", "accepted"),
                "delivered": ("sending", "review", "accepted", "failed"),
                "failed": ("sending", "review", "accepted"),
            }[state]
            marks = ",".join("?" for _ in predecessor)
            tx.execute(
                f"""UPDATE order_alerts SET status = ?, message_id = ?, last_error = ?
                WHERE {identity} AND status IN ({marks})""",
                (state, message_id, error, *target, *predecessor),
            )
