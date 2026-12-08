import { randomUUID } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { availabilityLabels, maxPhotoBytes, maxPhotos, storeFilterNameLimit } from '../src/data/catalog-format.js';
import {
  bannerButtonPositions, bannerButtonTextLimit, bannerLabelLimit, bannerTitleLimit, bannerWithoutJersey, defaultHomeBanner, maxBannerTimerMs,
} from '../src/data/home-banner.js';
import { defaultHomeFooter, footerEmailLink, footerSocialLink } from '../src/data/home-footer.js';
import { products as seedProducts } from '../src/data/products.js';

const seeds = new Map(seedProducts.map((product) => [product.path.split('/').at(-1), product]));
const bundledPhotos = new Set(seedProducts.flatMap(({ photos }) => Object.values(photos)));

export class CatalogError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function text(value, label, limit, required = false) {
  if (value == null && !required) return '';
  if (typeof value !== 'string' || value.trim().length > limit || (required && !value.trim())) {
    throw new CatalogError(`${label} must ${required ? 'contain 1 to' : 'contain up to'} ${limit} characters.`);
  }
  return value.trim();
}

function readPrice(value) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || !/^(?:0|[1-9]\d{0,6})(?:\.\d{1,2})?$/.test(value)) {
    throw new CatalogError('Enter a valid INR price with up to two decimal places.');
  }
  const [rupees, fraction = ''] = value.split('.');
  return Number(rupees) * 100 + Number(fraction.padEnd(2, '0'));
}

function readSizeGuide(input, sizes) {
  if (input == null) return [];
  if (!Array.isArray(input) || input.length > sizes.length) {
    throw new CatalogError('Provide measurements for listed sizes only.');
  }
  const measurements = new Map();
  for (const row of input) {
    const { size, chestWidthCm = null, lengthCm = null } = row ?? {};
    if (!sizes.includes(size) || measurements.has(size)) {
      throw new CatalogError('Provide one measurement row per listed size.');
    }
    if ([chestWidthCm, lengthCm].some((value) => value !== null && (!Number.isFinite(value) || value <= 0)) ||
      (chestWidthCm === null && lengthCm === null)) {
      throw new CatalogError('Enter a positive chest width or length in centimetres.');
    }
    measurements.set(size, { size, chestWidthCm, lengthCm });
  }
  return sizes.filter((size) => measurements.has(size)).map((size) => measurements.get(size));
}

function productFields(input, photoExists) {
  if (!input || Array.isArray(input) || typeof input !== 'object') {
    throw new CatalogError('A jersey record is required.');
  }

  const name = text(input.name, 'Name', 100, true);
  const team = text(input.team, 'Team', 70, true);
  const season = text(input.season, 'Season', 40);
  const edition = text(input.edition, 'Edition', 60);
  const description = text(input.description, 'Description', 2000);
  const pricePaise = readPrice(input.price);
  const availability = input.availability ?? '';
  if (typeof availability !== 'string' || (availability && !Object.hasOwn(availabilityLabels, availability))) {
    throw new CatalogError('Select a supported availability.');
  }

  if (!Array.isArray(input.sizes) || input.sizes.length > 14) {
    throw new CatalogError('Provide up to 14 sizes.');
  }
  const sizes = [...new Set(input.sizes.map((size) => text(size, 'Size', 20, true)))];
  const sizeGuide = readSizeGuide(input.sizeGuide, sizes);

  if (typeof input.published !== 'boolean') throw new CatalogError('Choose a publication status.');
  if (!Array.isArray(input.gallery) || input.gallery.length > maxPhotos ||
    input.gallery.some((photo) => typeof photo !== 'string' || !photoExists(photo))) {
    throw new CatalogError(`Choose up to ${maxPhotos} uploaded or bundled photos.`);
  }
  const gallery = [...new Set(input.gallery)];
  const cover = input.cover || null;
  if ((gallery.length && !gallery.includes(cover)) || (!gallery.length && cover)) {
    throw new CatalogError('Select a cover from the jersey photos.');
  }
  if (input.published && !cover) throw new CatalogError('Add a cover photo before publishing.');
  if (input.hoverPhoto != null && typeof input.hoverPhoto !== 'string') {
    throw new CatalogError('Select a Store hover photo from the jersey photos.');
  }
  const hoverPhoto = gallery.includes(input.hoverPhoto) ? input.hoverPhoto : null;

  return { name, team, season, edition, description, pricePaise, availability, sizes, sizeGuide, gallery, cover, hoverPhoto, published: input.published };
}

function featuredFields(input, gallery, previous, originalArtwork) {
  const featured = input.featured === undefined ? previous?.featured ?? Boolean(originalArtwork) : input.featured;
  if (typeof featured !== 'boolean') throw new CatalogError('Choose whether to show the jersey in Featured.');

  const previousCover = previous?.featuredCover;
  const featuredCover = input.featuredCover === undefined
    ? (gallery.includes(previousCover) ? previousCover : null)
    : input.featuredCover;
  if ((featuredCover !== null && !gallery.includes(featuredCover)) || (featured && !featuredCover && !originalArtwork)) {
    throw new CatalogError('Select a Featured cover from the jersey photos.');
  }
  return { featured, featuredCover };
}

function footerFields(input) {
  if (!input || Array.isArray(input) || typeof input !== 'object') throw new CatalogError('Homepage footer fields are required.');

  const email = text(input.email, 'Contact email', 254);
  if (email && email !== defaultHomeFooter.email && !footerEmailLink(email)) {
    throw new CatalogError('Enter a valid contact email.');
  }
  const facebookUrl = text(input.facebookUrl, 'Facebook URL', 2048);
  const instagramUrl = text(input.instagramUrl, 'Instagram URL', 2048);
  if (facebookUrl && !footerSocialLink(facebookUrl)) throw new CatalogError('Enter a Facebook URL starting with https:// or http://.');
  if (instagramUrl && !footerSocialLink(instagramUrl)) throw new CatalogError('Enter an Instagram URL starting with https:// or http://.');

  return {
    ownerName: text(input.ownerName, 'Owner name', 100),
    ownerTitle: text(input.ownerTitle, 'Owner title', 80),
    email,
    facebookUrl,
    instagramUrl,
    deliveryPartner: text(input.deliveryPartner, 'Delivery partner name', 100),
  };
}

function bannerFromRow(row) {
  return row ? { ...defaultHomeBanner, ...JSON.parse(row.details) } : defaultHomeBanner;
}

function bannerFields(input, isUpload, findPublication, findFilter, previous) {
  if (!input || typeof input.enabled !== 'boolean') {
    throw new CatalogError('Choose whether to enable the homepage banner.');
  }

  const { enabled, artworkUrl = null, logoHoldSeconds = defaultHomeBanner.logoHoldSeconds,
    fadeDurationMs = defaultHomeBanner.fadeDurationMs, buttonText = previous.buttonText,
    buttonPosition = previous.buttonPosition, linkType = previous.linkType,
    jerseySlug: linkedJersey = previous.jerseySlug, dealJerseySlugs = previous.dealJerseySlugs,
    filterId = previous.filterId } = input;
  if ((artworkUrl !== null && (typeof artworkUrl !== 'string' || !isUpload(artworkUrl))) ||
    (enabled && artworkUrl === null)) {
    throw new CatalogError('Upload a poster image for the homepage banner.');
  }

  if (!['jersey', 'store-filter', 'saved-filter'].includes(linkType)) {
    throw new CatalogError('Select a homepage banner destination.');
  }
  if (filterId === null ? enabled && linkType === 'saved-filter' : !Number.isSafeInteger(filterId) || !findFilter.get(filterId)) {
    throw new CatalogError('Select a saved Store filter for the homepage banner.');
  }
  const requiresLinkedJersey = enabled && linkType === 'jersey';
  const jerseySlug = text(linkedJersey, 'Linked jersey', 100, requiresLinkedJersey);
  const jersey = jerseySlug ? findPublication.get(jerseySlug) : null;
  if ((jerseySlug && !jersey) || (requiresLinkedJersey && !jersey?.published)) {
    throw new CatalogError('Select a published jersey for the homepage banner.');
  }
  if (!Array.isArray(dealJerseySlugs)) throw new CatalogError('Select jerseys for the filtered Store.');
  const dealSlugs = [...new Set(dealJerseySlugs.map((slug) => text(slug, 'Deal jersey', 100, true)))];
  const requiresDealJerseys = enabled && linkType === 'store-filter';
  if ((requiresDealJerseys && !dealSlugs.length) || dealSlugs.some((slug) => {
    const jersey = findPublication.get(slug);
    return !jersey || (requiresDealJerseys && !jersey.published);
  })) {
    throw new CatalogError('Select one or more published jerseys for the filtered Store.');
  }
  if (!Number.isFinite(logoHoldSeconds) || logoHoldSeconds < 0 || logoHoldSeconds * 1000 > maxBannerTimerMs) {
    throw new CatalogError('Enter a valid non-negative logo hold time in seconds.');
  }
  if (!Number.isInteger(fadeDurationMs) || fadeDurationMs < 0 || fadeDurationMs > maxBannerTimerMs) {
    throw new CatalogError('Enter a valid non-negative fade duration in whole milliseconds.');
  }
  if (typeof buttonPosition !== 'string' || !Object.hasOwn(bannerButtonPositions, buttonPosition)) {
    throw new CatalogError('Select a homepage banner button position.');
  }
  return {
    enabled,
    artworkUrl,
    campaignLabel: text(input.campaignLabel, 'Campaign label', bannerLabelLimit),
    title: text(input.title, 'Title', bannerTitleLimit, enabled),
    linkType,
    jerseySlug,
    dealJerseySlugs: dealSlugs,
    filterId,
    buttonText: text(buttonText, 'Button text', bannerButtonTextLimit, true),
    buttonPosition,
    logoHoldSeconds,
    fadeDurationMs,
  };
}

function imageExtension(bytes) {
  if (bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) &&
    bytes.toString('ascii', 12, 16) === 'IHDR' && bytes.readUInt32BE(16) && bytes.readUInt32BE(20)) return 'png';
  if (bytes.length >= 8 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff &&
    bytes.at(-2) === 0xff && bytes.at(-1) === 0xd9) return 'jpeg';
  if (bytes.length >= 20 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' &&
    bytes.readUInt32LE(4) + 8 === bytes.length && ['VP8 ', 'VP8L', 'VP8X'].includes(bytes.toString('ascii', 12, 16))) return 'webp';
  return null;
}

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

  function toProduct(row, admin) {
    const record = JSON.parse(row.details);
    const legacy = seeds.get(row.slug);
    const featuredCover = record.featuredCover ?? null;
    const featuredPhoto = featuredCover ?? legacy?.photos.featured ?? record.cover;
    const product = {
      ...record,
      sizeGuide: record.sizeGuide ?? [],
      hoverPhoto: record.hoverPhoto ?? null,
      filterIds: record.filterIds ?? [],
      slug: row.slug,
      path: `/jerseys/${row.slug}`,
      featured: record.featured ?? Boolean(legacy),
      featuredCover,
      theme: legacy?.theme ?? 'catalog',
      tagline: legacy?.tagline ?? '',
      design: legacy?.design ?? '',
      heroDimensions: legacy?.heroDimensions,
      photos: {
        catalog: record.cover,
        featured: featuredPhoto,
        hero: legacy?.photos.hero ?? featuredPhoto,
      },
      photoAlt: {
        catalog: legacy?.photos.catalog === record.cover ? legacy.photoAlt.catalog : record.name,
        hero: legacy?.photoAlt.hero ?? record.name,
      },
    };
    if (admin) return { ...product, originalFeaturedCover: legacy?.photos.featured ?? null };
    const { published, ...publishedProduct } = product;
    return publishedProduct;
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
