import { randomUUID } from 'node:crypto';
import { maxPhotoBytes, imageTypes, storeFilterNameLimit } from '../src/data/catalog-format.js';
import { defaultHomeFooter } from '../src/data/home-footer.js';
import { bannerWithoutJersey } from '../src/data/home-banner.js';
import {
  CatalogError, text, productFields, featuredFields, footerFields, bannerFromRow,
  bannerFields, imageExtension, seeds, bundledPhotos, toProduct,
} from './catalog-fields.js';
export { CatalogError } from './catalog-fields.js';

// Each instance belongs to one connected PostgreSQL client, never a shared pool.
export function openCatalog(db, storage) {
  const rows = async (sql, values = []) => (await db.query(sql, values)).rows;
  const one = async (sql, values = []) => (await rows(sql, values))[0];
  async function transaction(action) {
    await db.query('BEGIN');
    try {
      // Serialize catalog edits, including slug allocation and banner references.
      await db.query('SELECT pg_advisory_xact_lock(734921)');
      const result = await action();
      await db.query('COMMIT');
      return result;
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    }
  }
  const footer = async () => (await one('SELECT details FROM club_retro.homepage_footer WHERE id = 1'))?.details ?? defaultHomeFooter;
  const bannerRow = () => one('SELECT details FROM club_retro.homepage_banner WHERE id = 1');
  const writeBanner = (banner) => db.query(`INSERT INTO club_retro.homepage_banner(id, details) VALUES (1,$1)
    ON CONFLICT(id) DO UPDATE SET details = excluded.details`, [JSON.stringify(banner)]);
  const list = async (admin = false) => (await rows(`SELECT slug, details FROM club_retro.jerseys
    ${admin ? '' : 'WHERE published'} ORDER BY position`)).map((row) => toProduct(row, admin));
  const filtersForAdmin = () => rows('SELECT id, name FROM club_retro.store_filters ORDER BY name_key');
  async function filters() {
    return rows(`SELECT id, name FROM club_retro.store_filters f WHERE EXISTS (
      SELECT 1 FROM club_retro.jerseys j WHERE j.published
      AND COALESCE(j.details->'filterIds','[]'::jsonb) @> jsonb_build_array(f.id)) ORDER BY name_key`);
  }
  async function activeBanner() {
    const banner = bannerFromRow(await bannerRow());
    if (!banner.enabled) return null;
    if (banner.linkType === 'saved-filter') {
      return (await filters()).some(({ id }) => id === banner.filterId)
        ? { ...banner, jerseySlug: '', dealJerseySlugs: [] } : null;
    }
    const published = new Set((await rows('SELECT slug FROM club_retro.jerseys WHERE published')).map(({ slug }) => slug));
    if (banner.linkType === 'store-filter') {
      const dealJerseySlugs = banner.dealJerseySlugs.filter((slug) => published.has(slug));
      return dealJerseySlugs.length ? { ...banner, jerseySlug: '', dealJerseySlugs, filterId: null } : null;
    }
    return published.has(banner.jerseySlug) ? { ...banner, dealJerseySlugs: [], filterId: null } : null;
  }
  async function photoSet() {
    return new Set((await rows('SELECT filename FROM club_retro.photos')).map(({ filename }) => `/uploads/${filename}`));
  }
  async function ownedUpload(id, owner, lock = false) {
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) throw new CatalogError('Upload not found.', 404);
    const row = await one(`SELECT * FROM club_retro.pending_uploads WHERE id = $1 AND owner = $2 ${lock ? 'FOR UPDATE' : ''}`, [id, owner]);
    if (!row) throw new CatalogError('Upload not found.', 404);
    return row;
  }
  return {
    list: () => list(false), listForAdmin: () => list(true), filters, filtersForAdmin, footer, activeBanner,
    async saveFilter(input, key) {
      const name = text(input?.name, 'Filter name', storeFilterNameLimit, true).replace(/\s+/g, ' ');
      const nameKey = name.normalize('NFKC').toLowerCase();
      const id = Number(key);
      if (key !== undefined && (!Number.isSafeInteger(id) || String(id) !== key)) throw new CatalogError('Store filter not found.', 404);
      try {
        const saved = key === undefined
          ? await one('INSERT INTO club_retro.store_filters(name,name_key) VALUES ($1,$2) RETURNING id,name', [name, nameKey])
          : await one('UPDATE club_retro.store_filters SET name=$1,name_key=$2 WHERE id=$3 RETURNING id,name', [name, nameKey, id]);
        if (!saved) throw new CatalogError('Store filter not found.', 404);
        return saved;
      } catch (error) {
        if (error.code === '23505') throw new CatalogError('A Store filter already has that name.', 409);
        throw error;
      }
    },
    async saveFooter(input) {
      const value = footerFields(input);
      await db.query(`INSERT INTO club_retro.homepage_footer(id,details) VALUES (1,$1)
        ON CONFLICT(id) DO UPDATE SET details=excluded.details`, [JSON.stringify(value)]);
      return value;
    },
    async bannerForAdmin() {
      const row = await bannerRow();
      return { banner: bannerFromRow(row), hasBanner: Boolean(row) };
    },
    saveBanner: (input) => transaction(async () => {
      const photos = await photoSet();
      const products = new Map((await rows('SELECT slug,published FROM club_retro.jerseys')).map((row) => [row.slug, row]));
      const filterMap = new Map((await filtersForAdmin()).map((row) => [row.id, row]));
      const banner = bannerFields(input, (path) => photos.has(path), products, filterMap, bannerFromRow(await bannerRow()));
      await writeBanner(banner);
      return banner;
    }),
    removeBanner: () => transaction(() => db.query('DELETE FROM club_retro.homepage_banner')),
    save: (input, slug) => transaction(async () => {
      const photos = await photoSet();
      const record = productFields(input, (path) => bundledPhotos.has(path) || photos.has(path));
      const previous = slug ? (await one('SELECT details FROM club_retro.jerseys WHERE slug=$1', [slug]))?.details : null;
      if (slug && !previous) throw new CatalogError('Jersey not found.', 404);
      const filterIds = input.filterIds === undefined ? previous?.filterIds ?? [] : input.filterIds;
      const ids = new Set((await filtersForAdmin()).map(({ id }) => id));
      if (!Array.isArray(filterIds) || filterIds.some((id) => !Number.isSafeInteger(id) || !ids.has(id))) throw new CatalogError('Select existing Store filters for this jersey.');
      record.filterIds = [...new Set(filterIds)];
      Object.assign(record, featuredFields(input, record.gallery, previous, seeds.get(slug)));
      if (slug) {
        if (input.hoverPhoto === undefined && record.gallery.includes(previous.hoverPhoto)) record.hoverPhoto = previous.hoverPhoto;
        await db.query('UPDATE club_retro.jerseys SET published=$1,details=$2 WHERE slug=$3', [record.published, JSON.stringify(record), slug]);
      } else {
        const base = record.name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
          .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0,75).replace(/-$/g,'') || 'jersey';
        const taken = new Set((await rows(`SELECT slug FROM club_retro.jerseys
          UNION ALL SELECT slug FROM club_retro.removed_jerseys`)).map(({ slug: value }) => value));
        slug = base;
        for (let suffix = 2; taken.has(slug); suffix++) slug = `${base}-${suffix}`;
        await db.query('INSERT INTO club_retro.jerseys(slug,published,details) VALUES ($1,$2,$3)', [slug, record.published, JSON.stringify(record)]);
      }
      return toProduct({ slug, details: record }, true);
    }),
    unpublish: (slug) => transaction(async () => {
      const row = await one(`UPDATE club_retro.jerseys SET published=false,
        details=jsonb_set(details,'{published}','false') WHERE slug=$1 RETURNING slug,details`, [slug]);
      if (!row) throw new CatalogError('Jersey not found.', 404);
      return toProduct(row, true);
    }),
    removeJersey: (slug) => transaction(async () => {
      if (!(await db.query('DELETE FROM club_retro.jerseys WHERE slug=$1', [slug])).rowCount) return;
      await db.query('INSERT INTO club_retro.removed_jerseys(slug) VALUES ($1) ON CONFLICT DO NOTHING', [slug]);
      const banner = bannerFromRow(await bannerRow());
      const next = bannerWithoutJersey(banner, slug);
      if (next !== banner) await writeBanner(next);
    }),
    async signUpload(input, owner) {
      if (!imageTypes.includes(input?.type) || !Number.isSafeInteger(input?.size) || input.size < 1 || input.size > maxPhotoBytes) {
        throw new CatalogError('Choose one JPEG, PNG or WebP image, 5 MB or smaller.');
      }
      const id = randomUUID();
      const filename = `${id}.${input.type.slice(6)}`;
      await db.query(`INSERT INTO club_retro.pending_uploads(id,filename,owner,mime,size,created)
        VALUES ($1,$2,$3,$4,$5,$6)`, [id, filename, owner, input.type, input.size, Date.now()]);
      const signedUrl = await storage.signUpload(filename);
      return { uploadId: id, signedUrl };
    },
    async completeUpload(id, owner) {
      const pending = await ownedUpload(id, owner);
      if (pending.completed) return { url: `/uploads/${pending.filename}` };
      if (Number(pending.created) < Date.now() - 2 * 60 * 60 * 1000) throw new CatalogError('Upload expired. Choose the image again.', 410);
      const bytes = await storage.download(pending.filename);
      if (bytes.length !== pending.size || bytes.length > maxPhotoBytes || `image/${imageExtension(bytes)}` !== pending.mime) {
        await storage.remove([pending.filename]);
        // Retain the pending record until cleanup: its signed URL can still recreate the object.
        throw new CatalogError('The uploaded file must match its declared image type and size.', 415);
      }
      return transaction(async () => {
        await ownedUpload(id, owner, true);
        await db.query('INSERT INTO club_retro.photos(filename) VALUES ($1) ON CONFLICT DO NOTHING', [pending.filename]);
        await db.query('UPDATE club_retro.pending_uploads SET completed=true WHERE id=$1', [id]);
        return { url: `/uploads/${pending.filename}` };
      });
    },
    async photoUrl(filename, admin = false) {
      if (!await one('SELECT filename FROM club_retro.photos WHERE filename=$1', [filename])) throw new CatalogError('Photo not found.', 404);
      const path = `/uploads/${filename}`;
      if (!admin && !await one(`SELECT 1 FROM club_retro.jerseys WHERE published
        AND COALESCE(details->'gallery','[]'::jsonb) @> jsonb_build_array($1::text) LIMIT 1`, [path]) && (await activeBanner())?.artworkUrl !== path) {
        throw new CatalogError('Photo not found.', 404);
      }
      return storage.signDownload(filename);
    },
    async createSession(token, expires) {
      await db.query('DELETE FROM club_retro.sessions WHERE expires <= $1', [Date.now()]);
      await db.query('INSERT INTO club_retro.sessions(token,expires) VALUES ($1,$2)', [token, expires]);
    },
    hasSession: async (token) => Boolean(await one('SELECT 1 FROM club_retro.sessions WHERE token=$1 AND expires>$2', [token, Date.now()])),
    revokeSession: (token) => db.query('DELETE FROM club_retro.sessions WHERE token=$1', [token]),
    async takeLoginAttempt(ip, now, window) {
      const attempt = await one(`INSERT INTO club_retro.login_attempts(ip,count,expires) VALUES ($1,1,$2)
        ON CONFLICT(ip) DO UPDATE SET count=CASE WHEN club_retro.login_attempts.expires <= $3 THEN 1 ELSE club_retro.login_attempts.count+1 END,
        expires=CASE WHEN club_retro.login_attempts.expires <= $3 THEN $2 ELSE club_retro.login_attempts.expires END RETURNING count`, [ip, now+window, now]);
      return attempt.count <= 5;
    },
    clearLoginAttempts: (ip) => db.query('DELETE FROM club_retro.login_attempts WHERE ip=$1', [ip]),
  };
}
