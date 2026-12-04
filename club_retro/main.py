import hashlib
import hmac
import json
import secrets
import time
from pathlib import Path
from typing import Annotated
from uuid import UUID

from fastapi import Depends, FastAPI, HTTPException, Path as RoutePath, Query, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field

from .config import Settings
from .database import Database
from .orders import Checkout, OrderConflict, catalog, order_detail, place_order, receipt_for_key, recent_orders
from .whatsapp import record_statuses, retry_failed
from .store_routes import add_store_routes

STATIC = Path(__file__).with_name("static")
COOKIE = "club_retro_staff"
SESSION_SECONDS = 8 * 3600
OrderRef = Annotated[str, RoutePath(pattern="^CR-[A-F0-9]{12}$")]


class Login(BaseModel):
    model_config = ConfigDict(extra="forbid")
    password: str = Field(min_length=1, max_length=256)


class ReceiptLookup(BaseModel):
    model_config = ConfigDict(extra="forbid")
    checkout_key: UUID


def create_app(settings=None):
    settings = (settings or Settings.from_env()).validate()
    db = Database(settings)
    app = FastAPI(title="Club Retro", docs_url=None,
                  redoc_url=None, openapi_url=None if settings.production else "/openapi.json")
    app.mount("/static", StaticFiles(directory=STATIC), name="static")

    @app.middleware("http")
    async def security_headers(request, call_next):
        response = await call_next(request)
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
        )
        if not request.url.path.startswith("/static/"):
            response.headers["Cache-Control"] = "no-store"
        return response

    @app.exception_handler(RequestValidationError)
    async def validation_error(_request, error):
        errors = [{"field": ".".join(str(part) for part in item["loc"][1:]), "message": item["msg"]}
                  for item in error.errors()]
        return JSONResponse(status_code=422, content={"detail": "Check the highlighted information.", "errors": errors})

    def require_origin(request: Request):
        if request.headers.get("origin") != settings.origin:
            raise HTTPException(403, "Request origin was not allowed.")

    def signature(value):
        # Password rotation also invalidates outstanding staff cookies.
        signing_key = f"{settings.session_secret}\0{settings.admin_password}".encode()
        return hmac.new(signing_key, value.encode(), hashlib.sha256).hexdigest()

    def require_admin(request: Request):
        raw = request.cookies.get(COOKIE, "")
        if settings.admin_password and len(raw) <= 140:
            parts = raw.split(".")
            if len(parts) == 3 and parts[0].isascii() and parts[0].isdecimal() and parts[2].isascii():
                value = ".".join(parts[:2])
                now = int(time.time())
                if now < int(parts[0]) <= now + SESSION_SECONDS and hmac.compare_digest(signature(value), parts[2]):
                    return
        raise HTTPException(401, "Staff sign-in is required.")

    add_store_routes(app, db, require_admin, require_origin)

    @app.get("/", include_in_schema=False)
    @app.get("/shop", include_in_schema=False)
    @app.get("/featured", include_in_schema=False)
    @app.get("/featured/{slug}", include_in_schema=False)
    @app.get("/collections", include_in_schema=False)
    @app.get("/collections/{slug}", include_in_schema=False)
    @app.get("/products/{slug}", include_in_schema=False)
    @app.get("/about", include_in_schema=False)
    @app.get("/cart", include_in_schema=False)
    @app.get("/saved", include_in_schema=False)
    @app.get("/search", include_in_schema=False)
    def storefront(slug: str | None = None):
        return FileResponse(STATIC / "storefront.html")

    @app.get("/admin", include_in_schema=False)
    @app.get("/admin/jerseys", include_in_schema=False)
    @app.get("/admin/collections", include_in_schema=False)
    @app.get("/admin/banners", include_in_schema=False)
    @app.get("/admin/offers", include_in_schema=False)
    def staff_store():
        return FileResponse(STATIC / "staff.html")

    @app.get("/checkout", include_in_schema=False)
    def checkout_page():
        return FileResponse(STATIC / "checkout.html")

    @app.get("/admin/orders", include_in_schema=False)
    @app.get("/admin/orders/{ref}", include_in_schema=False)
    def admin_page(ref: OrderRef | None = None):
        return FileResponse(STATIC / "admin.html")

    @app.get("/api/catalog")
    def get_catalog():
        return {"items": catalog(db), "shipping_paise": settings.shipping_paise}

    @app.post("/api/checkout", dependencies=[Depends(require_origin)])
    def checkout(payload: Checkout, response: Response):
        try:
            receipt, created = place_order(db, payload)
        except OrderConflict as error:
            raise HTTPException(409, {"code": error.code, "message": str(error)}) from error
        response.status_code = 201 if created else 200
        return receipt

    @app.post("/api/checkout/receipt", dependencies=[Depends(require_origin)])
    def lookup_receipt(payload: ReceiptLookup):
        receipt = receipt_for_key(db, payload.checkout_key)
        if receipt is None:
            raise HTTPException(404, "No order was found for this checkout.")
        return receipt

    @app.post("/api/admin/session", dependencies=[Depends(require_origin)])
    def login(payload: Login, response: Response):
        password = settings.admin_password.encode()
        if not password or not hmac.compare_digest(password, payload.password.encode()):
            raise HTTPException(401, "The staff password was not accepted.")
        expires = int(time.time()) + SESSION_SECONDS
        value = f"{expires}.{secrets.token_hex(12)}"
        response.set_cookie(
            COOKIE, f"{value}.{signature(value)}", max_age=SESSION_SECONDS, path="/api/admin",
            secure=settings.origin.startswith("https://"), httponly=True, samesite="strict",
        )
        return {"signed_in": True}

    @app.delete("/api/admin/session", dependencies=[Depends(require_origin)])
    def logout(response: Response):
        response.delete_cookie(
            COOKIE, path="/api/admin", secure=settings.origin.startswith("https://"),
            httponly=True, samesite="strict",
        )
        return {"signed_in": False}

    @app.get("/api/admin/orders", dependencies=[Depends(require_admin)])
    def list_orders(limit: Annotated[int, Query(ge=1, le=50)] = 20,
                    offset: Annotated[int, Query(ge=0, le=100_000)] = 0):
        return {"orders": recent_orders(db, limit, offset)}

    @app.get("/api/admin/orders/{ref}", dependencies=[Depends(require_admin)])
    def get_order(ref: OrderRef):
        order = order_detail(db, ref)
        if order is None:
            raise HTTPException(404, "Order was not found.")
        return order

    @app.post("/api/admin/orders/{ref}/retry-alert", dependencies=[Depends(require_admin), Depends(require_origin)])
    def retry_alert(ref: OrderRef):
        if not retry_failed(db, ref):
            raise HTTPException(409, "Only a confirmed failed alert can be retried.")
        return {"alert_status": "pending"}

    @app.get("/webhooks/whatsapp", include_in_schema=False)
    def verify_whatsapp(request: Request):
        params = request.query_params
        supplied = params.get("hub.verify_token", "").encode()
        expected = settings.meta_verify_token.encode()
        if expected and params.get("hub.mode") == "subscribe" and hmac.compare_digest(expected, supplied):
            return PlainTextResponse(params.get("hub.challenge", ""))
        raise HTTPException(403, "Webhook verification failed.")

    @app.post("/webhooks/whatsapp", include_in_schema=False)
    async def whatsapp_status(request: Request):
        header = request.headers.get("x-hub-signature-256", "")
        if not settings.meta_app_secret or not header.isascii() or len(header) != 71:
            raise HTTPException(403, "Webhook signature was not accepted.")
        data = bytearray()
        async for chunk in request.stream():
            if len(data) + len(chunk) > 1_048_576:
                raise HTTPException(413, "Webhook body is too large.")
            data.extend(chunk)
        expected = "sha256=" + hmac.new(settings.meta_app_secret.encode(), data, hashlib.sha256).hexdigest()
        if not hmac.compare_digest(expected, header):
            raise HTTPException(403, "Webhook signature was not accepted.")
        try:
            payload = json.loads(data)
            if not isinstance(payload, dict):
                raise ValueError("Expected an object")
            await run_in_threadpool(record_statuses, db, payload)
        except (AttributeError, ValueError, TypeError) as error:
            raise HTTPException(400, "Malformed webhook payload.") from error
        return {"received": True}

    return app
