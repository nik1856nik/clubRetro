import { randomUUID } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { availabilityLabels, maxPhotoBytes, maxPhotos, storeFilterNameLimit } from '../../src/data/catalog-format.js';
import {
  bannerButtonPositions, bannerButtonTextLimit, bannerLabelLimit, bannerTitleLimit, bannerWithoutJersey, defaultHomeBanner, maxBannerTimerMs,
} from '../../src/data/home-banner.js';
import { defaultHomeFooter, footerEmailLink, footerSocialLink } from '../../src/data/home-footer.js';
import { products as seedProducts } from '../../src/data/products.js';

import { CatalogError, text, productFields, featuredFields, footerFields, bannerFromRow,
  bannerFields, imageExtension, seeds, bundledPhotos, toProduct } from '../../supabase/functions/_shared/catalog-fields.js';
export function openCatalog(directory) {
  const uploads = join(directory, 'uploads');
  mkdirSync(uploads, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(directory, 'catalog.sqlite'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS jerseys (
      slug TEXT PRIMARY KEY,
      published INTEGER NOT NULL CHECK (published IN (0, 1)),
      details TEXT NOT NULL CHECK (json_valid(details))
    );
    CREATE TABLE IF NOT EXISTS removed_jerseys (
      slug TEXT PRIMARY KEY
    );
    CREATE TABLE IF NOT EXISTS photos (
      filename TEXT PRIMARY KEY
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS homepage_footer (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      details TEXT NOT NULL CHECK (json_valid(details))
    );
    CREATE TABLE IF NOT EXISTS homepage_banner (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      details TEXT NOT NULL CHECK (json_valid(details))
    );
    CREATE TABLE IF NOT EXISTS store_filters (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      name_key TEXT NOT NULL UNIQUE
    );
  `);

  const insert = db.prepare('INSERT INTO jerseys (slug, published, details) VALUES (?, ?, ?)');
  const seed = db.prepare(`
    INSERT OR IGNORE INTO jerseys (slug, published, details)
    SELECT ?, 1, ? WHERE NOT EXISTS (SELECT 1 FROM removed_jerseys WHERE slug = ?)
  `);
  const find = db.prepare('SELECT details FROM jerseys WHERE slug = ?');
  const slugTaken = db.prepare('SELECT 1 FROM jerseys WHERE slug = ? UNION ALL SELECT 1 FROM removed_jerseys WHERE slug = ?');
  const update = db.prepare('UPDATE jerseys SET published = ?, details = ? WHERE slug = ?');
  const deleteJersey = db.prepare('DELETE FROM jerseys WHERE slug = ?');
  const reserveRemovedSlug = db.prepare('INSERT OR IGNORE INTO removed_jerseys (slug) VALUES (?)');
  const photoExists = db.prepare('SELECT 1 FROM photos WHERE filename = ?');
  const photoIsPublic = db.prepare(`
    SELECT 1 FROM jerseys, json_each(jerseys.details, '$.gallery') AS gallery
    WHERE jerseys.published = 1 AND gallery.value = ? LIMIT 1
  `);

  for (const [slug, product] of seeds) {
    seed.run(slug, JSON.stringify({
      name: product.name,
      team: product.team,
      season: '',
      edition: product.edition ?? '',
      description: product.description ?? '',
      pricePaise: null,
      availability: '',
      sizes: product.sizes,
      gallery: Object.values(product.photos),
      cover: product.photos.catalog,
      published: true,
    }), slug);
  }

  function transaction(action) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = action();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function isUpload(path) {
    return path.startsWith('/uploads/') && Boolean(photoExists.get(path.slice('/uploads/'.length)));
  }

  function isKnownPhoto(path) {
    return bundledPhotos.has(path) || isUpload(path);
  }

  const publicList = db.prepare('SELECT slug, details FROM jerseys WHERE published = 1 ORDER BY rowid');
  const adminList = db.prepare('SELECT slug, details FROM jerseys ORDER BY rowid');
  const addPhoto = db.prepare('INSERT INTO photos (filename) VALUES (?)');
  const saveSession = db.prepare('INSERT INTO sessions (token, expires) VALUES (?, ?)');
  const findSession = db.prepare('SELECT 1 FROM sessions WHERE token = ? AND expires > ?');
  const removeSession = db.prepare('DELETE FROM sessions WHERE token = ?');
  const pruneSessions = db.prepare('DELETE FROM sessions WHERE expires <= ?');
  const readFooter = db.prepare('SELECT details FROM homepage_footer WHERE id = 1');
  const writeFooter = db.prepare(`
    INSERT INTO homepage_footer (id, details) VALUES (1, ?)
    ON CONFLICT (id) DO UPDATE SET details = excluded.details
  `);
  const readBanner = db.prepare('SELECT details FROM homepage_banner WHERE id = 1');
  const deleteBanner = db.prepare('DELETE FROM homepage_banner WHERE id = 1');
  const findPublication = db.prepare('SELECT published FROM jerseys WHERE slug = ?');
  const findFilter = db.prepare('SELECT id, name FROM store_filters WHERE id = ?');
  const listFilters = db.prepare('SELECT id, name FROM store_filters ORDER BY name_key');
  const publishedFilterIds = db.prepare(`
    SELECT DISTINCT membership.value AS id
    FROM jerseys, json_each(jerseys.details, '$.filterIds') AS membership
    WHERE jerseys.published = 1
  `);
  const publishedFilterMember = db.prepare(`
    SELECT 1 FROM jerseys, json_each(jerseys.details, '$.filterIds') AS membership
    WHERE jerseys.published = 1 AND membership.value = ? LIMIT 1
  `);
  const addFilter = db.prepare('INSERT OR IGNORE INTO store_filters (name, name_key) VALUES (?, ?) RETURNING id, name');
  const updateFilter = db.prepare('UPDATE OR IGNORE store_filters SET name = ?, name_key = ? WHERE id = ? RETURNING id, name');
  const writeBanner = db.prepare(`
    INSERT INTO homepage_banner (id, details) VALUES (1, ?)
    ON CONFLICT (id) DO UPDATE SET details = excluded.details
  `);

  function activeBanner() {
    const banner = bannerFromRow(readBanner.get());
    if (!banner.enabled) return null;
    if (banner.linkType === 'saved-filter') {
      return publishedFilterMember.get(banner.filterId) ? { ...banner, jerseySlug: '', dealJerseySlugs: [] } : null;
    }
    if (banner.linkType === 'store-filter') {
      const dealJerseySlugs = banner.dealJerseySlugs.filter((slug) => findPublication.get(slug)?.published);
      return dealJerseySlugs.length ? { ...banner, jerseySlug: '', dealJerseySlugs, filterId: null } : null;
    }
    return findPublication.get(banner.jerseySlug)?.published ? { ...banner, dealJerseySlugs: [], filterId: null } : null;
  }

  return {
    list: () => publicList.all().map((row) => toProduct(row, false)),
    listForAdmin: () => adminList.all().map((row) => toProduct(row, true)),
    filters() {
      const published = new Set(publishedFilterIds.all().map(({ id }) => id));
      return listFilters.all().filter(({ id }) => published.has(id));
    },
    filtersForAdmin: () => listFilters.all(),
    saveFilter(input, key) {
      const name = text(input?.name, 'Filter name', storeFilterNameLimit, true).replace(/\s+/g, ' ');
      const nameKey = name.normalize('NFKC').toLowerCase();
      const id = Number(key);
      const updating = key !== undefined;
      if (updating && (!Number.isSafeInteger(id) || String(id) !== key || !findFilter.get(id))) {
        throw new CatalogError('Store filter not found.', 404);
      }
      const saved = updating ? updateFilter.get(name, nameKey, id) : addFilter.get(name, nameKey);
      if (!saved) throw new CatalogError('A Store filter already has that name.', 409);
      return saved;
    },
    footer() {
      const row = readFooter.get();
      return row ? JSON.parse(row.details) : defaultHomeFooter;
    },
    saveFooter(input) {
      const footer = footerFields(input);
      writeFooter.run(JSON.stringify(footer));
      return footer;
    },
    activeBanner,
    bannerForAdmin() {
      const row = readBanner.get();
      return { banner: bannerFromRow(row), hasBanner: Boolean(row) };
    },
    saveBanner(input) {
      return transaction(() => {
        const banner = bannerFields(input, isUpload, findPublication, findFilter, bannerFromRow(readBanner.get()));
        writeBanner.run(JSON.stringify(banner));
        return banner;
      });
    },
    removeBanner() {
      deleteBanner.run();
    },
    save(input, slug) {
      const record = productFields(input, isKnownPhoto);
      const row = slug ? find.get(slug) : null;
      if (slug && !row) throw new CatalogError('Jersey not found.', 404);
      const previous = row ? JSON.parse(row.details) : null;
      const filterIds = input.filterIds === undefined ? previous?.filterIds ?? [] : input.filterIds;
      if (!Array.isArray(filterIds) || filterIds.some((id) => !Number.isSafeInteger(id) || !findFilter.get(id))) {
        throw new CatalogError('Select existing Store filters for this jersey.');
      }
      record.filterIds = [...new Set(filterIds)];
      Object.assign(record, featuredFields(input, record.gallery, previous, seeds.get(slug)));
      if (slug) {
        if (input.hoverPhoto === undefined && record.gallery.includes(previous.hoverPhoto)) {
          record.hoverPhoto = previous.hoverPhoto;
        }
        update.run(Number(record.published), JSON.stringify(record), slug);
      } else {
        const base = record.name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
          .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 75).replace(/-$/g, '') || 'jersey';
        slug = base;
        for (let suffix = 2; slugTaken.get(slug, slug); suffix++) slug = `${base}-${suffix}`;
        insert.run(slug, Number(record.published), JSON.stringify(record));
      }
      return toProduct({ slug, details: JSON.stringify(record) }, true);
    },
    unpublish(slug) {
      const row = find.get(slug);
      if (!row) throw new CatalogError('Jersey not found.', 404);
      const details = JSON.stringify({ ...JSON.parse(row.details), published: false });
      update.run(0, details, slug);
      return toProduct({ slug, details }, true);
    },
    removeJersey(slug) {
      transaction(() => {
        if (!deleteJersey.run(slug).changes) return;
        reserveRemovedSlug.run(slug);
        const banner = bannerFromRow(readBanner.get());
        const nextBanner = bannerWithoutJersey(banner, slug);
        if (nextBanner !== banner) writeBanner.run(JSON.stringify(nextBanner));
      });
    },
    upload(bytes, mimeType) {
      if (!Buffer.isBuffer(bytes) || !bytes.length) throw new CatalogError('Upload one JPEG, PNG or WebP image.');
      if (bytes.length > maxPhotoBytes) throw new CatalogError('Each photo must be 5 MB or smaller.', 413);
      const extension = imageExtension(bytes);
      if (!extension || mimeType !== `image/${extension}`) {
        throw new CatalogError('The file must be a valid JPEG, PNG or WebP image.', 415);
      }
      const filename = `${randomUUID()}.${extension}`;
      const destination = join(uploads, filename);
      writeFileSync(destination, bytes, { flag: 'wx', mode: 0o600 });
      try {
        addPhoto.run(filename);
      } catch (error) {
        rmSync(destination, { force: true });
        throw error;
      }
      return `/uploads/${filename}`;
    },
    photoFile(filename, admin = false) {
      const path = `/uploads/${filename}`;
      if (!photoExists.get(filename) ||
        (!admin && !photoIsPublic.get(path) && activeBanner()?.artworkUrl !== path)) {
        throw new CatalogError('Photo not found.', 404);
      }
      return join(uploads, filename);
    },
    createSession(token, expires) {
      pruneSessions.run(Date.now());
      saveSession.run(token, expires);
    },
    hasSession: (token) => Boolean(findSession.get(token, Date.now())),
    revokeSession: (token) => removeSession.run(token),
    close: () => db.close(),
  };
}
