import {
  CatalogError,
  text,
  productFields,
  featuredFields,
  footerFields,
  offerStripFields,
  bannerFromRow,
  bannerFields,
  imageExtension,
  seeds,
  bundledPhotos,
  toProduct,
} from "./catalog-fields.js";
import {
  imageTypes,
  maxPhotoBytes,
  storeFilterNameLimit,
} from "./catalog-format.js";
import { defaultHomeFooter } from "./home-footer.js";
import { defaultOfferStrip } from "./offer-strip.js";

function fail(error) {
  if (!error) return;
  const status = {
    42501: 403,
    P0002: 404,
    23505: 409,
    22023: 400,
    "22P02": 400,
  }[error.code];
  if (status)
    throw new CatalogError(
      status === 409 ? "A Store filter already has that name." : error.message,
      status,
    );
  throw new Error("Supabase operation failed.", { cause: error });
}
async function jsonBody(request) {
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    throw new CatalogError("Send JSON.", 415);
  const reader = request.body?.getReader();
  if (!reader) throw new CatalogError("A request body is required.");
  const chunks = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > 24576) {
      await reader.cancel();
      throw new CatalogError("The request is too large.", 413);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new CatalogError("Invalid JSON.");
  }
}

export function createAdminHandler({
  client,
  allowedOrigins,
  bucket = "catalog-images",
  publicUrl,
}) {
  const origins = new Set(
    allowedOrigins
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
  );
  return async (request) => {
    const origin = request.headers.get("origin");
    const headers = {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      Vary: "Origin",
    };
    if (origin && origins.has(origin))
      Object.assign(headers, {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers":
          "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
      });
    const respond = (data, status = 200) =>
      new Response(JSON.stringify(data), { status, headers });
    try {
      if (origin && !origins.has(origin))
        throw new CatalogError("Origin is not allowed.", 403);
      if (request.method === "OPTIONS")
        return new Response(null, { status: 204, headers });
      if (request.method !== "POST") throw new CatalogError("Use POST.", 405);
      const token = request.headers
        .get("authorization")
        ?.match(/^Bearer (.+)$/i)?.[1];
      if (!token) throw new CatalogError("Sign in to manage the catalog.", 401);
      const identity = await client.auth.getUser(token);
      if (identity.error || !identity.data.user)
        throw new CatalogError("Sign in to manage the catalog.", 401);
      const actor = identity.data.user.id;
      const rpc = async (name, params) => {
        const result = await client.rpc(name, params);
        fail(result.error);
        return result.data;
      };
      // The service-only snapshot also checks the private owner allowlist.
      const snapshot = await rpc("catalog_snapshot", { actor });
      const mutate = (action, payload) =>
        rpc("catalog_mutate", { actor, action, payload });
      const body = await jsonBody(request);
      if (!body || typeof body !== "object" || Array.isArray(body))
        throw new CatalogError("Send a catalog operation object.");
      const { action, payload = {} } = body;
      if (!payload || typeof payload !== "object" || Array.isArray(payload))
        throw new CatalogError("Send an operation payload object.");
      const files = client.storage.from(bucket);
      const storage = async (promise) => {
        const result = await promise;
        fail(result.error);
        return result.data;
      };
      if (action === "snapshot")
        return respond({
          products: snapshot.products.map((row) => toProduct(row, true)),
          filters: snapshot.filters,
          footer: snapshot.footer ?? defaultHomeFooter,
          offerStrip: snapshot.offerStrip ?? defaultOfferStrip,
          ...{
            banner: bannerFromRow(
              snapshot.banner ? { details: snapshot.banner } : null,
            ),
            hasBanner: snapshot.hasBanner,
          },
        });
      if (action === "save_product") {
        const slug = payload.slug ?? null;
        if (slug !== null && typeof slug !== "string")
          throw new CatalogError("Invalid jersey slug.");
        const input = payload.input;
        const previous = snapshot.products.find(
          (row) => row.slug === slug,
        )?.details;
        if (slug && !previous) throw new CatalogError("Jersey not found.", 404);
        const photos = new Set(
          snapshot.photos.map((filename) => `/uploads/${filename}`),
        );
        const record = productFields(
          input,
          (path) => bundledPhotos.has(path) || photos.has(path),
        );
        const filterIds =
          input.filterIds === undefined
            ? (previous?.filterIds ?? [])
            : input.filterIds;
        const ids = new Set(snapshot.filters.map(({ id }) => id));
        if (
          !Array.isArray(filterIds) ||
          filterIds.some((id) => !Number.isSafeInteger(id) || !ids.has(id))
        )
          throw new CatalogError(
            "Select existing Store filters for this jersey.",
          );
        record.filterIds = [...new Set(filterIds)];
        Object.assign(
          record,
          featuredFields(input, record.gallery, previous, seeds.get(slug)),
        );
        if (
          previous &&
          input.hoverPhoto === undefined &&
          record.gallery.includes(previous.hoverPhoto)
        )
          record.hoverPhoto = previous.hoverPhoto;
        const baseSlug =
          record.name
            .normalize("NFKD")
            .replace(/\p{M}/gu, "")
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, "")
            .slice(0, 75)
            .replace(/-$/g, "") || "jersey";
        return respond(
          toProduct(await mutate(action, { slug, record, baseSlug }), true),
        );
      }
      if (action === "save_filter") {
        const name = text(
          payload.name,
          "Filter name",
          storeFilterNameLimit,
          true,
        ).replace(/\s+/g, " ");
        if (
          payload.id != null &&
          (!Number.isSafeInteger(payload.id) ||
            !snapshot.filters.some(({ id }) => id === payload.id))
        )
          throw new CatalogError("Store filter not found.", 404);
        return respond(
          await mutate(action, {
            id: payload.id ?? null,
            name,
            nameKey: name.normalize("NFKC").toLowerCase(),
          }),
        );
      }
      if (action === "save_footer")
        return respond(await mutate(action, footerFields(payload)));
      if (action === "save_offer_strip")
        return respond(await rpc("catalog_save_offer_strip", { actor, payload: offerStripFields(payload) }));
      if (action === "save_banner") {
        const photos = new Set(
          snapshot.photos.map((filename) => `/uploads/${filename}`),
        );
        const publications = new Map(
          snapshot.products.map(({ slug, details }) => [slug, details]),
        );
        const filters = new Map(snapshot.filters.map((row) => [row.id, row]));
        const banner = bannerFields(
          payload,
          (path) => photos.has(path),
          publications,
          filters,
          bannerFromRow(snapshot.banner ? { details: snapshot.banner } : null),
        );
        return respond(await mutate(action, banner));
      }
      if (["unpublish", "remove_product", "remove_banner"].includes(action)) {
        if (action !== "remove_banner")
          text(payload.slug, "Jersey slug", 100, true);
        const result = await mutate(action, payload);
        return respond(action === "unpublish" ? toProduct(result, true) : null);
      }
      if (action === "sign_upload") {
        if (
          !imageTypes.includes(payload.type) ||
          !Number.isSafeInteger(payload.size) ||
          payload.size < 1 ||
          payload.size > maxPhotoBytes
        )
          throw new CatalogError(
            "Choose a JPEG, PNG or WebP image, 5 MB or smaller.",
          );
        const id = crypto.randomUUID();
        const filename = `${id}.${payload.type.slice(6)}`;
        await mutate("reserve_upload", {
          id,
          filename,
          mime: payload.type,
          size: payload.size,
        });
        const signed = await storage(
          files.createSignedUploadUrl(filename, { upsert: false }),
        );
        const signedUrl = new URL(signed.signedUrl);
        return respond({
          uploadId: id,
          signedUrl: publicUrl
            ? new URL(signedUrl.pathname + signedUrl.search, publicUrl).href
            : signedUrl.href,
        });
      }
      if (action === "complete_upload") {
        if (
          typeof payload.uploadId !== "string" ||
          !/^[a-f0-9-]{36}$/.test(payload.uploadId)
        )
          throw new CatalogError("Upload not found.", 404);
        const pending = await mutate("upload_info", { id: payload.uploadId });
        if (pending.completed)
          return respond({ url: `/uploads/${pending.filename}` });
        if (Number(pending.created) < Date.now() - 7200000)
          throw new CatalogError(
            "Upload expired. Choose the image again.",
            410,
          );
        const blob = await storage(files.download(pending.filename));
        if (blob.size !== pending.size || blob.size > maxPhotoBytes) {
          await storage(files.remove([pending.filename]));
          throw new CatalogError(
            "The uploaded image size does not match.",
            415,
          );
        }
        const bytes = new Uint8Array(await blob.arrayBuffer());
        if (`image/${imageExtension(bytes)}` !== pending.mime) {
          await storage(files.remove([pending.filename]));
          throw new CatalogError(
            "The uploaded file does not match its image type.",
            415,
          );
        }
        await mutate("complete_upload", { id: payload.uploadId });
        return respond({ url: `/uploads/${pending.filename}` });
      }
      throw new CatalogError("Unknown operation.");
    } catch (error) {
      if (error instanceof CatalogError)
        return respond({ error: error.message }, error.status);
      console.error(
        "Catalog operation failed:",
        error.cause?.code ?? error.name,
      );
      return respond(
        { error: "The catalog could not process that request." },
        500,
      );
    }
  };
}
