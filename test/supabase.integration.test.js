import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { createClient } from "@supabase/supabase-js";
import { migrate } from "../scripts/migrate.js";
import { seed } from "../scripts/seed.js";
import { importSnapshot, readSnapshot } from "../scripts/import-sqlite.js";
import { createStorage } from "../scripts/storage.js";
import { openCatalog } from "./fixtures/sqlite-catalog.js";
import { defaultHomeBanner } from "../src/data/home-banner.js";
import { defaultOfferStrip } from "../src/data/offer-strip.js";

const url = process.env.TEST_SUPABASE_URL;
const anonKey = process.env.TEST_SUPABASE_KEY;
const secret = process.env.TEST_SUPABASE_SECRET;
const dbUrl = process.env.TEST_DATABASE_URL;
const origin = "http://localhost:5173";
const options = { auth: { persistSession: false, autoRefreshToken: false } };

test(
  "local Supabase Auth, Data API, Storage policies, Edge Function, transactions and import",
  { skip: !url },
  async (t) => {
    assert.equal(
      new URL(url).hostname,
      "127.0.0.1",
      "Use the local stack, never production.",
    );
    assert.equal(new URL(dbUrl).hostname, "127.0.0.1");
    const db = new pg.Client({ connectionString: dbUrl });
    await db.connect();
    t.after(() => db.end());
    async function reset() {
      await db.query(
        "DROP FUNCTION IF EXISTS public.get_catalog(),public.catalog_owner(),public.catalog_snapshot(uuid),public.catalog_mutate(uuid,text,jsonb),public.catalog_save_offer_strip(uuid,jsonb) CASCADE",
      );
      await db.query("DROP SCHEMA IF EXISTS club_retro CASCADE");
      await migrate(db);
    }
    await reset();
    await migrate(db);
    await seed(db);
    await seed(db);
    const service = createClient(url, secret, options);
    const anon = createClient(url, anonKey, options);
    const bucket = await service.storage.getBucket("catalog-images");
    const bucketOptions = {
      public: false,
      fileSizeLimit: 5242880,
      allowedMimeTypes: ["image/jpeg", "image/png", "image/webp"],
    };
    const setup = bucket.data
      ? await service.storage.updateBucket("catalog-images", bucketOptions)
      : await service.storage.createBucket("catalog-images", bucketOptions);
    assert.ifError(setup.error);
    const users = [];
    const filenames = [];
    t.after(async () => {
      if (filenames.length)
        await service.storage.from("catalog-images").remove(filenames);
      for (const id of users) await service.auth.admin.deleteUser(id);
    });
    async function user(label) {
      const email = `${label}-${crypto.randomUUID()}@example.com`;
      const password = "Local-test-password-123!";
      const created = await service.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
      });
      assert.ifError(created.error);
      users.push(created.data.user.id);
      const client = createClient(url, anonKey, options);
      const login = await client.auth.signInWithPassword({ email, password });
      assert.ifError(login.error);
      return {
        id: created.data.user.id,
        client,
        token: login.data.session.access_token,
      };
    }
    const owner = await user("owner");
    const outsider = await user("outsider");
    await db.query("INSERT INTO club_retro.owner_users(user_id) VALUES($1)", [
      owner.id,
    ]);
    const deniedSignup = await anon.auth.signUp({
      email: "not-allowed@example.com",
      password: "Not-allowed-password",
    });
    assert.ok(deniedSignup.error, "public registration must be disabled");
    assert.equal((await owner.client.rpc("catalog_owner")).data, true);
    assert.equal((await outsider.client.rpc("catalog_owner")).data, false);
    await outsider.client.auth.updateUser({
      data: { is_admin: true, role: "owner" },
    });
    assert.equal((await outsider.client.rpc("catalog_owner")).data, false);
    for (const client of [anon, owner.client, outsider.client]) {
      const privateRpc = await client.rpc("catalog_snapshot", {
        actor: owner.id,
      });
      assert.ok(privateRpc.error);
      const mutation = await client.rpc("catalog_mutate", {
        actor: owner.id,
        action: "remove_banner",
        payload: {},
      });
      assert.ok(mutation.error);
      assert.ok((await client.rpc('catalog_save_offer_strip', { actor: owner.id, payload: defaultOfferStrip })).error);
      const table = await client
        .schema("club_retro")
        .from("jerseys")
        .select("*");
      assert.ok(table.error);
    }
    async function call(actor, action, payload = {}, headers = {}) {
      const response = await fetch(url + "/functions/v1/catalog-admin", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: origin,
          apikey: anonKey,
          ...(actor ? { Authorization: `Bearer ${actor.token}` } : {}),
          ...headers,
        },
        body: JSON.stringify({ action, payload }),
      });
      return { status: response.status, body: await response.json() };
    }
    assert.equal((await call(null, "snapshot")).status, 401);
    assert.equal((await call({ token: "invalid" }, "snapshot")).status, 401);
    assert.equal((await call(outsider, "snapshot")).status, 403);
    assert.equal(
      (await call(owner, "snapshot", {}, { Origin: "https://foreign.example" }))
        .status,
      403,
    );
    const initial = await anon.rpc("get_catalog");
    assert.ifError(initial.error);
    assert.equal(initial.data.offerStrip, null);
    assert.equal((await call(outsider, 'save_offer_strip', defaultOfferStrip)).status, 403);
    const offer = { ...defaultOfferStrip, enabled: true };
    assert.deepEqual((await call(owner, 'save_offer_strip', offer)).body, offer);
    assert.deepEqual((await anon.rpc('get_catalog')).data.offerStrip, offer);
    assert.equal((await call(owner, 'save_offer_strip', { ...offer, linkUrl: 'javascript:alert(1)' })).status, 400);
    assert.deepEqual((await call(owner, 'save_offer_strip', { ...offer, enabled: false })).body, { ...offer, enabled: false });
    assert.equal((await anon.rpc('get_catalog')).data.offerStrip, null);
    assert.deepEqual((await call(owner, 'snapshot')).body.offerStrip, { ...offer, enabled: false });
    assert.deepEqual(
      initial.data.products.map(({ slug }) => slug),
      ["barcelona", "japan-sakura"],
    );
    const cover = readFileSync(
      new URL("../public/images/barcelona-catalog.webp", import.meta.url),
    );
    async function upload(bytes, type = "image/webp") {
      const signed = await call(owner, "sign_upload", {
        type,
        size: bytes.length,
      });
      assert.equal(signed.status, 200, JSON.stringify(signed));
      const filename = new URL(signed.body.signedUrl).pathname
        .split("/")
        .at(-1);
      filenames.push(filename);
      const stored = await fetch(signed.body.signedUrl, {
        method: "PUT",
        headers: { "Content-Type": type },
        body: bytes,
      });
      assert.equal(stored.status, 200, await stored.text());
      const complete = await call(owner, "complete_upload", {
        uploadId: signed.body.uploadId,
      });
      return { signed: signed.body, filename, complete };
    }
    assert.equal(
      (await call(owner, "sign_upload", { type: "image/webp", size: 5242881 }))
        .status,
      400,
    );
    const invalid = await upload(Buffer.from("not an image"));
    assert.equal(invalid.complete.status, 415);
    assert.ok(
      (await service.storage.from("catalog-images").download(invalid.filename))
        .error,
    );
    const image = await upload(cover);
    assert.equal(image.complete.status, 200, JSON.stringify(image.complete));
    const photo = image.complete.body.url;
    assert.equal(
      (
        await call(owner, "complete_upload", {
          uploadId: image.signed.uploadId,
        })
      ).body.url,
      photo,
    );
    const foreignOwner = await user("other-owner");
    await db.query("INSERT INTO club_retro.owner_users VALUES($1)", [
      foreignOwner.id,
    ]);
    assert.equal(
      (
        await call(foreignOwner, "complete_upload", {
          uploadId: image.signed.uploadId,
        })
      ).status,
      404,
    );
    await db.query("DELETE FROM club_retro.owner_users WHERE user_id=$1", [
      foreignOwner.id,
    ]);
    assert.ok(
      (
        await anon.storage
          .from("catalog-images")
          .createSignedUrl(image.filename, 300)
      ).error,
    );
    assert.ok(
      (
        await outsider.client.storage
          .from("catalog-images")
          .createSignedUrl(image.filename, 300)
      ).error,
    );
    assert.ifError(
      (
        await owner.client.storage
          .from("catalog-images")
          .createSignedUrl(image.filename, 300)
      ).error,
    );
    const directUpload = await owner.client.storage
      .from("catalog-images")
      .upload("bypass.webp", cover, { contentType: "image/webp" });
    assert.ok(
      directUpload.error,
      "owner must use the verified signed-upload workflow",
    );
    const filter = await call(owner, "save_filter", { name: "Classic" });
    assert.equal(filter.status, 200);
    assert.equal(
      (await call(owner, "save_filter", { name: "CLASSIC" })).status,
      409,
    );
    const product = {
      name: "New jersey",
      team: "Test FC",
      season: "2026",
      edition: "",
      description: "Test",
      price: "1234.56",
      sizes: ["M"],
      gallery: [photo],
      cover: photo,
      published: false,
      filterIds: [filter.body.id],
      featured: false,
      sizeGuide: [{ size: "M", chestWidthCm: 50, lengthCm: 70 }],
    };
    const draft = await call(owner, "save_product", { input: product });
    assert.equal(draft.status, 200, JSON.stringify(draft));
    assert.equal(draft.body.pricePaise, 123456);
    assert.equal((await anon.rpc("get_catalog")).data.products.length, 2);
    assert.equal(
      (
        await call(owner, "save_product", {
          slug: draft.body.slug,
          input: { ...product, published: true },
        })
      ).status,
      200,
    );
    assert.equal((await anon.rpc("get_catalog")).data.products.length, 3);
    // Storefront requests use just the publishable key, without loading Auth.
    const publicHeaders = { apikey: anonKey, 'Content-Type': 'application/json' };
    const publicCatalog = await fetch(`${url}/rest/v1/rpc/get_catalog`, {
      method: 'POST', headers: publicHeaders, body: '{}',
    });
    assert.equal(publicCatalog.status, 200);
    assert.equal((await publicCatalog.json()).products.length, 3);
    const publicPhotos = await fetch(`${url}/storage/v1/object/sign/catalog-images`, {
      method: 'POST', headers: publicHeaders,
      body: JSON.stringify({ paths: [image.filename], expiresIn: 300 }),
    });
    assert.equal(publicPhotos.status, 200);
    const [signedPhoto] = await publicPhotos.json();
    assert.ok(signedPhoto.signedURL.startsWith('/object/sign/'));
    assert.equal((await fetch(`${url}/storage/v1${signedPhoto.signedURL}`)).status, 200);

    assert.ifError(
      (
        await anon.storage
          .from("catalog-images")
          .createSignedUrl(image.filename, 300)
      ).error,
    );
    const concurrent = await Promise.all([
      call(owner, "save_product", { input: product }),
      call(owner, "save_product", { input: product }),
    ]);
    assert.ok(concurrent.every(({ status }) => status === 200));
    assert.notEqual(concurrent[0].body.slug, concurrent[1].body.slug);
    const snapshot = await call(owner, "snapshot");
    assert.equal(snapshot.body.products.length, 5);
    const footer = {
      ...snapshot.body.footer,
      ownerName: "New owner",
      email: "owner@example.com",
    };
    assert.deepEqual((await call(owner, "save_footer", footer)).body, footer);
    assert.equal(
      (
        await call(owner, "save_banner", {
          ...defaultHomeBanner,
          enabled: true,
          artworkUrl: photo,
          title: "Drop",
          jerseySlug: draft.body.slug,
        })
      ).status,
      200,
    );
    assert.equal((await anon.rpc("get_catalog")).data.banner.title, "Drop");
    assert.equal(
      (await call(owner, "unpublish", { slug: draft.body.slug })).status,
      200,
    );
    assert.equal((await anon.rpc("get_catalog")).data.banner, null);
    assert.ok(
      (
        await anon.storage
          .from("catalog-images")
          .createSignedUrl(image.filename, 300)
      ).error,
    );
    const maxImage = Buffer.alloc(5242880);
    maxImage.set([255, 216, 255]);
    maxImage.set([255, 217], maxImage.length - 2);
    assert.equal((await upload(maxImage, "image/jpeg")).complete.status, 200);
    // Simulate a stale Edge snapshot: SQL rechecks cross-record references atomically.
    const invalidRecord = { ...draft.body, filterIds: [9999] };
    delete invalidRecord.slug;
    const stale = await service.rpc("catalog_mutate", {
      actor: owner.id,
      action: "save_product",
      payload: { record: invalidRecord, baseSlug: "stale" },
    });
    assert.ok(stale.error);
    assert.equal(
      (await call(owner, "remove_product", { slug: "barcelona" })).status,
      200,
    );
    await seed(db);
    assert.ok(
      !(await anon.rpc("get_catalog")).data.products.some(
        ({ slug }) => slug === "barcelona",
      ),
    );
    // Database validation and images survive without recreating a server instance.
    assert.equal(
      (await createClient(url, anonKey, options).rpc("get_catalog")).data.footer
        .ownerName,
      "New owner",
    );
    await owner.client.auth.signOut({ scope: "local" });
    assert.equal((await owner.client.rpc("catalog_owner")).error.code, "42501");
    // Import test exercises the same schema without overwriting migrated databases.
    await reset();
    const directory = await mkdtemp(join(tmpdir(), "clubretro-import-"));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const sqlite = openCatalog(directory);
    const importedPhoto = sqlite.upload(cover, "image/webp");
    sqlite.save({
      ...product,
      filterIds: [],
      gallery: [importedPhoto],
      cover: importedPhoto,
      published: true,
    });
    sqlite.removeJersey("barcelona");
    sqlite.close();
    filenames.push(importedPhoto.split("/").at(-1));
    const source = await readSnapshot(directory);
    const storage = createStorage({ url, secretKey: secret });
    const report = await importSnapshot(db, storage, source);
    assert.equal(report.counts.photos, 1);
    await assert.rejects(
      importSnapshot(db, storage, source),
      /already completed/,
    );
    await seed(db);
    assert.deepEqual(
      (await anon.rpc("get_catalog")).data.products.map(({ slug }) => slug),
      ["japan-sakura", "new-jersey"],
    );
    assert.ifError(
      (
        await anon.storage
          .from("catalog-images")
          .createSignedUrl(filenames.at(-1), 300)
      ).error,
    );
  },
);
