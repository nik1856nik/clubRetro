import { availabilityLabels, maxPhotoBytes, maxPhotos } from './catalog-format.js';
import {
  bannerButtonPositions, bannerButtonTextLimit, bannerLabelLimit, bannerTitleLimit, defaultHomeBanner, maxBannerTimerMs,
} from './home-banner.js';
import { defaultHomeFooter, footerEmailLink, footerSocialLink } from './home-footer.js';
import { offerStripLimits, offerStripLink } from './offer-strip.js';
import { products as seedProducts } from './products.js';

export const seeds = new Map(seedProducts.map((product) => [product.path.split('/').at(-1), product]));
export const bundledPhotos = new Set(seedProducts.flatMap(({ photos }) => Object.values(photos)));

export class CatalogError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export function text(value, label, limit, required = false) {
  if (value == null && !required) return '';
  if (typeof value !== 'string' || value.trim().length > limit || (required && !value.trim())) {
    throw new CatalogError(`${label} must ${required ? 'contain 1 to' : 'contain up to'} ${limit} characters.`);
  }
  return value.trim();
}

export function offerStripFields(input) {
  if (typeof input?.enabled !== 'boolean') throw new CatalogError('Choose whether to show the offer strip.');
  const result = { enabled: input.enabled };
  for (const [key, limit] of Object.entries(offerStripLimits)) {
    result[key] = text(input[key], `Offer ${key}`, limit, key === 'message' && input.enabled);
  }
  if (Boolean(result.linkText) !== Boolean(result.linkUrl)) {
    throw new CatalogError('Enter both link text and destination, or leave both empty.');
  }
  if (result.linkUrl && !offerStripLink(result.linkUrl)) {
    throw new CatalogError('Use a site path starting with / or a valid HTTP or HTTPS link.');
  }
  return result;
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

export function productFields(input, photoExists) {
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

export function featuredFields(input, gallery, previous, originalArtwork) {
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

export function footerFields(input) {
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

export function bannerFromRow(row) {
  return row ? { ...defaultHomeBanner, ...(typeof row.details === 'string' ? JSON.parse(row.details) : row.details) } : defaultHomeBanner;
}

export function bannerFields(input, isUpload, findPublication, findFilter, previous) {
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

export function imageExtension(bytes) {
  const ascii = (start, end) => String.fromCharCode(...bytes.subarray(start, end));
  const uint32 = (offset, littleEndian = false) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(offset, littleEndian);
  if (bytes.length >= 24 && [137,80,78,71,13,10,26,10].every((value,i) => bytes[i] === value) &&
    ascii(12,16) === 'IHDR' && uint32(16) && uint32(20)) return 'png';
  if (bytes.length >= 8 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 &&
    bytes.at(-2) === 255 && bytes.at(-1) === 217) return 'jpeg';
  if (bytes.length >= 20 && ascii(0,4) === 'RIFF' && ascii(8,12) === 'WEBP' &&
    uint32(4,true)+8 === bytes.length && ['VP8 ','VP8L','VP8X'].includes(ascii(12,16))) return 'webp';
  return null;
}

export function toProduct(row, admin) {
    const record = (typeof row.details === 'string' ? JSON.parse(row.details) : row.details);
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

