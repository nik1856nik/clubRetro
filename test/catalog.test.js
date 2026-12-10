import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openCatalog } from "./fixtures/sqlite-catalog.js";
import { readSnapshot } from "../scripts/import-sqlite.js";
import {
  productFields,
  imageExtension,
} from "../supabase/functions/_shared/catalog-fields.js";
import {
  collectPhotos,
  mapPhotoReferences,
} from "../src/data/photo-references.js";
import { createAdminHandler } from "../supabase/functions/_shared/admin-handler.js";

const image = readFileSync(
  new URL("../public/images/barcelona-catalog.webp", import.meta.url),
);
const product = {
  name: "Test Jersey",
  team: "Test FC",
  season: "2026",
  edition: "",
  description: "",
  price: "2400.50",
  sizes: ["M"],
  gallery: [],
  cover: null,
  published: false,
};

test("shared validation preserves integer prices and rejects bad measurements and unknown photos", () => {
  const value = productFields(
    { ...product, sizeGuide: [{ size: "M", chestWidthCm: 51.5 }] },
    () => false,
  );
  assert.equal(value.pricePaise, 240050);
  assert.equal(value.sizeGuide[0].chestWidthCm, 51.5);
  assert.throws(
    () => productFields({ ...product, price: "1.001" }, () => false),
    /valid INR price/,
  );
  assert.throws(
    () =>
      productFields(
        { ...product, sizeGuide: [{ size: "L", lengthCm: 10 }] },
        () => false,
      ),
    /listed size/,
  );
  assert.throws(
    () =>
      productFields(
        { ...product, gallery: ["/uploads/unknown.webp"] },
        () => false,
      ),
    /uploaded or bundled/,
  );
  assert.equal(imageExtension(new Uint8Array(image)), "webp");
  assert.equal(imageExtension(new Uint8Array([1, 2, 3])), null);
});

test("read-only SQLite import keeps edits, reserved slugs, filters, and image references", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "clubretro-source-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const db = openCatalog(directory);
  const photo = db.upload(image, "image/webp");
  const filter = db.saveFilter({ name: "Classic" });
  const saved = db.save({
    ...product,
    gallery: [photo],
    cover: photo,
    published: true,
    filterIds: [filter.id],
  });
  db.removeJersey("barcelona");
  db.close();
  const source = await readSnapshot(directory);
  assert.equal(
    source.snapshot.jerseys.find(({ slug }) => slug === saved.slug).details
      .pricePaise,
    240050,
  );
  assert.deepEqual(source.snapshot.removed_jerseys, [{ slug: "barcelona" }]);
  assert.equal(source.snapshot.store_filters[0].id, filter.id);
  assert.deepEqual(source.files[0].bytes, image);
  assert.deepEqual((await readSnapshot(directory)).snapshot, source.snapshot);
});

function request(body, token = "valid", origin = "http://localhost:5173") {
  return new Request("https://project.supabase.co/functions/v1/catalog-admin", {
    method: "POST",
    headers: {
      Origin: origin,
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
}
test("Edge authorization rejects missing/invalid JWTs, disallowed origins, and authenticated non-owners", async () => {
  let privileged = 0;
  const client = {
    auth: {
      getUser: async (token) =>
        token === "valid"
          ? {
              data: {
                user: { id: "non-owner", user_metadata: { is_admin: true } },
              },
            }
          : { data: { user: null }, error: {} },
    },
    rpc: async () => {
      privileged++;
      return { error: { code: "42501", message: "Owner access required" } };
    },
  };
  const handler = createAdminHandler({
    client,
    allowedOrigins: "http://localhost:5173",
  });
  assert.equal(
    (await handler(request({ action: "snapshot" }, null))).status,
    401,
  );
  assert.equal(
    (await handler(request({ action: "snapshot" }, "invalid"))).status,
    401,
  );
  assert.equal(
    (
      await handler(
        request({ action: "snapshot" }, "valid", "https://foreign.example"),
      )
    ).status,
    403,
  );
  assert.equal(privileged, 0);
  assert.equal((await handler(request({ action: "snapshot" }))).status, 403);
  assert.equal(privileged, 1);
});

test("Edge writes normalize input and never trust browser-provided actor or publication records", async () => {
  let mutation;
  const client = {
    storage: { from: () => ({}) },
    auth: {
      getUser: async () => ({ data: { user: { id: "verified-owner" } } }),
    },
    rpc: async (name, params) => {
      if (name === "catalog_snapshot")
        return {
          data: {
            products: [],
            filters: [],
            photos: [],
            footer: null,
            banner: null,
            hasBanner: false,
          },
        };
      mutation = params;
      return { data: { slug: "test-jersey", details: params.payload.record } };
    },
  };
  const handler = createAdminHandler({
    client,
    allowedOrigins: "http://localhost:5173",
  });
  const response = await handler(
    request({
      action: "save_product",
      actor: "forged",
      payload: { input: product },
    }),
  );
  assert.equal(response.status, 200);
  assert.equal(mutation.actor, "verified-owner");
  assert.equal(mutation.payload.record.pricePaise, 240050);
  assert.equal(
    (
      await handler(
        request({
          action: "save_product",
          payload: { input: { ...product, price: "-1" } },
        }),
      )
    ).status,
    400,
  );
  assert.equal((await handler(request({ action: "unknown" }))).status, 400);
});

test("signed display URLs never replace persistent photo IDs or descriptive text", () => {
  const value = {
    description: "/uploads/keep-this-text",
    gallery: ["/uploads/a.webp"],
    cover: "/uploads/a.webp",
    photos: { hero: "/uploads/b.webp" },
  };
  assert.deepEqual(collectPhotos(value), [
    "/uploads/a.webp",
    "/uploads/b.webp",
  ]);
  const display = mapPhotoReferences(
    value,
    (reference) =>
      "https://storage.example/signed/" + reference.split("/").at(-1),
  );
  assert.equal(display.description, value.description);
  assert.equal(display.gallery[0], "https://storage.example/signed/a.webp");
  assert.equal(value.gallery[0], "/uploads/a.webp");
});
