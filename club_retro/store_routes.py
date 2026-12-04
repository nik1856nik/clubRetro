from typing import Annotated

from fastapi import Depends, HTTPException, Path, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import Response

from .store import (SLUG, Banner, Collection, Fulfillment, Offer, Product, StoreError, fulfill,
                    get_media, put_media, save_banner, save_collection, save_offer, save_product, view_store)

Slug = Annotated[str, Path(pattern=SLUG)]
MediaID = Annotated[str, Path(pattern=r"^[a-f0-9]{32}$")]
OrderID = Annotated[str, Path(pattern=r"^CR-[A-F0-9]{12}$")]
Placement = Annotated[str, Path(pattern=r"^(home|featured)$")]


def add_store_routes(app, db, require_admin, require_origin):
    staff = [Depends(require_admin)]
    edit = [*staff, Depends(require_origin)]

    @app.exception_handler(StoreError)
    async def store_error(_request, error):
        from fastapi.responses import JSONResponse

        return JSONResponse({"detail": str(error)}, status_code=409)

    @app.get("/api/store")
    def store():
        return {**view_store(db), "shipping_paise": db.settings.shipping_paise}

    @app.get("/api/admin/store", dependencies=staff)
    def admin_store():
        return view_store(db, admin=True)

    @app.put("/api/admin/products/{slug}", dependencies=edit)
    def product(slug: Slug, data: Product):
        save_product(db, slug, data)
        return {"saved": True}

    @app.put("/api/admin/collections/{slug}", dependencies=edit)
    def collection(slug: Slug, data: Collection):
        save_collection(db, slug, data)
        return {"saved": True}

    @app.put("/api/admin/banners/{placement}", dependencies=edit)
    def banner(placement: Placement, data: Banner):
        save_banner(db, placement, data)
        return {"saved": True}

    @app.put("/api/admin/offers/{slug}", dependencies=edit)
    def offer(slug: Slug, data: Offer):
        save_offer(db, slug, data)
        return {"saved": True}

    @app.put("/api/admin/orders/{ref}/fulfillment", dependencies=edit)
    def update_fulfillment(ref: OrderID, data: Fulfillment):
        fulfill(db, ref, data.status)
        return {"status": data.status}

    @app.post("/api/admin/media", dependencies=edit, status_code=201)
    async def upload(request: Request):
        contents = bytearray()
        async for chunk in request.stream():
            if len(chunk) + len(contents) > 4_194_304:
                raise HTTPException(413, "Choose an image under 4 MB.")
            contents.extend(chunk)
        if contents.startswith(b"\x89PNG\r\n\x1a\n"):
            mime = "image/png"
        elif contents.startswith(b"\xff\xd8\xff"):
            mime = "image/jpeg"
        elif contents.startswith(b"RIFF") and contents[8:12] == b"WEBP":
            mime = "image/webp"
        else:
            raise HTTPException(415, "Upload a PNG, JPEG, or WebP image.")
        return {"image": await run_in_threadpool(put_media, db, mime, bytes(contents))}

    def media_response(identifier, staff_only=False):
        image = get_media(db, identifier, staff_only)
        if image is None:
            raise HTTPException(404, "Image was not found.")
        return Response(content=bytes(image["content"]), media_type=image["mime"])

    @app.get("/media/{identifier}")
    def public_media(identifier: MediaID):
        return media_response(identifier)

    @app.get("/api/admin/media/{identifier}", dependencies=staff)
    def private_media(identifier: MediaID):
        return media_response(identifier, True)
