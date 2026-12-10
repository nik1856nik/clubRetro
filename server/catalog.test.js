import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Duplex } from 'node:stream';
import { test } from 'node:test';
import { jerseyWhatsAppLink } from '../src/data/catalog-format.js';
import { defaultHomeBanner } from '../src/data/home-banner.js';
import { createLegacyApp as createApp } from '../test/fixtures/legacy-app.js';

// Run real HTTP parsing and Express middleware without opening a listening port.
function makeClient(app) {
  const server = createServer(app);

  return (method, path, { body, headers = {} } = {}) => new Promise((resolve, reject) => {
    const chunks = [];
    class TestSocket extends Duplex {
      remoteAddress = '127.0.0.1';
      _read() {}
      _write(chunk, encoding, callback) {
        chunks.push(chunk);
        callback();
      }
      setTimeout() { return this; }
      setNoDelay() { return this; }
      setKeepAlive() { return this; }
    }

    const socket = new TestSocket();
    socket.once('error', reject);
    socket.once('finish', () => {
      const response = Buffer.concat(chunks);
      const end = response.indexOf('\r\n\r\n');
      const [statusLine, ...headerLines] = response.toString('utf8', 0, end).split('\r\n');
      const body = response.subarray(end + 4);
      socket.destroy();
      resolve({
        status: Number(statusLine.split(' ')[1]),
        headers: new Headers(headerLines.map((line) => {
          const colon = line.indexOf(':');
          return [line.slice(0, colon), line.slice(colon + 1).trim()];
        })),
        body,
        json: () => JSON.parse(body.toString()),
      });
    });

    const payload = body === undefined ? Buffer.alloc(0) : Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
    const requestHeaders = {
      Host: 'localhost',
      Connection: 'close',
      ...(body === undefined ? {} : {
        'Content-Type': 'application/json',
        'Content-Length': payload.length,
      }),
      ...headers,
    };
    const head = [
      `${method} ${path} HTTP/1.1`,
      ...Object.entries(requestHeaders).map(([name, value]) => `${name}: ${value}`),
      '', '',
    ].join('\r\n');
    server.emit('connection', socket);
    socket.push(Buffer.concat([Buffer.from(head), payload]));
  });
}

test('protects editor writes and keeps jerseys, Featured covers, and footer values across a restart', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'club-retro-test-'));
  const settings = {
    dataDirectory: directory,
    username: 'test-owner',
    password: 'a-local-test-password',
    whatsappBusinessNumber: '919876543210',
  };
  let instance = createApp(settings);
  t.after(() => {
    instance.close();
    rmSync(directory, { recursive: true, force: true });
  });
  let request = makeClient(instance.app);

  const initial = (await request('GET', '/api/catalog')).json();
  assert.deepEqual(initial.products.map(({ name }) => name), ['Barcelona', 'Japan Sakura Edition']);
  assert.ok(initial.products.every(({ pricePaise }) => pricePaise === null));
  assert.ok(initial.products.every(({ sizeGuide }) => sizeGuide.length === 0));
  assert.ok(initial.products.every(({ hoverPhoto }) => hoverPhoto === null));
  assert.deepEqual(initial.products.map(({ featured, photos }) => [featured, photos.featured, photos.hero]), [
    [true, '/images/barcelona-feature-reference.webp', '/images/barcelona-hero-full.webp'],
    [true, '/images/japan-sakura-feature-reference.webp', '/images/japan-sakura-hero-full.webp'],
  ]);
  assert.deepEqual(initial.footer, {
    ownerName: 'Nashwan', ownerTitle: 'CEO', email: 'XXXXXXXX', facebookUrl: '', instagramUrl: '', deliveryPartner: '',
  });

  for (const [method, path] of [
    ['POST', '/api/admin/catalog'],
    ['PUT', '/api/admin/catalog/barcelona'],
    ['DELETE', '/api/admin/catalog/barcelona'],
    ['PUT', '/api/admin/footer'],
    ['DELETE', '/api/admin/banner'],
    ['POST', '/api/admin/catalog/barcelona/unpublish'],
    ['POST', '/api/admin/photos'],
    ['POST', '/api/admin/logout'],
  ]) {
    assert.equal((await request(method, path, { body: {} })).status, 401);
  }

  const login = await request('POST', '/api/admin/login', { body: { username: settings.username, password: settings.password } });
  assert.equal(login.status, 200);
  assert.match(login.headers.get('set-cookie'), /HttpOnly/);
  assert.match(login.headers.get('set-cookie'), /SameSite=Strict/);
  const headers = { Cookie: login.headers.get('set-cookie').split(';')[0] };

  assert.equal((await request('POST', '/api/admin/catalog', {
    headers: { ...headers, Origin: 'https://elsewhere.example' }, body: {},
  })).status, 403);
  assert.equal((await request('PUT', '/api/admin/footer', {
    headers: { ...headers, Origin: 'https://elsewhere.example' }, body: {},
  })).status, 403);
  assert.deepEqual((await request('GET', '/api/admin/catalog', { headers })).json().footer, initial.footer);
  const footer = {
    ownerName: 'Nashwan', ownerTitle: 'Founder', email: 'hello@clubretro.example',
    facebookUrl: 'https://www.facebook.com/clubretro', instagramUrl: 'https://www.instagram.com/clubretro/',
    deliveryPartner: 'Example Delivery',
  };
  assert.equal((await request('PUT', '/api/admin/footer', {
    headers, body: { ...footer, facebookUrl: 'javascript:alert(1)' },
  })).status, 400);
  assert.equal((await request('PUT', '/api/admin/footer', {
    headers, body: { ...footer, email: 'owner@invalid address' },
  })).status, 400);
  assert.deepEqual((await request('GET', '/api/catalog')).json().footer, initial.footer);
  const savedFooter = await request('PUT', '/api/admin/footer', { headers, body: footer });
  assert.equal(savedFooter.status, 200);
  assert.deepEqual(savedFooter.json(), footer);
  assert.equal((await request('POST', '/api/admin/photos', {
    headers: { ...headers, 'Content-Type': 'image/png' }, body: Buffer.from('not an image'),
  })).status, 415);

  const coverImage = readFileSync(new URL('../public/images/barcelona-catalog.webp', import.meta.url));
  const additionalImage = readFileSync(new URL('../public/images/japan-sakura-catalog.webp', import.meta.url));
  const paths = [];
  for (const image of [coverImage, additionalImage]) {
    const upload = await request('POST', '/api/admin/photos', {
      headers: { ...headers, 'Content-Type': 'image/webp' }, body: image,
    });
    assert.equal(upload.status, 201);
    paths.push(upload.json().url);
    assert.equal((await request('GET', paths.at(-1))).status, 404);
  }

  const jersey = {
    name: 'River & Rose #10', team: 'River', season: '2026', edition: '', description: 'Striped match kit.',
    price: '2400.50', availability: 'inquiry', sizes: ['S', 'M'], gallery: paths, cover: paths[1], published: false,
    hoverPhoto: paths[0], featured: true, featuredCover: paths[0],
    sizeGuide: [{ size: 'M', chestWidthCm: 51.5, lengthCm: null }],
  };
  assert.equal((await request('POST', '/api/admin/catalog', {
    headers, body: { ...jersey, sizeGuide: [{ size: 'L', chestWidthCm: 51.5 }] },
  })).status, 400);
  for (const featuredCover of [null, '/images/barcelona-catalog.webp']) {
    assert.equal((await request('POST', '/api/admin/catalog', {
      headers, body: { ...jersey, featuredCover },
    })).status, 400);
  }
  const draftResponse = await request('POST', '/api/admin/catalog', { headers, body: jersey });
  assert.equal(draftResponse.status, 201);
  const draft = draftResponse.json();
  assert.equal(draft.hoverPhoto, paths[0]);
  assert.equal(draft.featured, true);
  assert.equal((await request('GET', '/api/catalog')).json().products.length, 2);

  const saved = await request('PUT', `/api/admin/catalog/${draft.slug}`, { headers, body: { ...jersey, published: true } });
  assert.equal(saved.status, 200);
  assert.equal((await request('GET', '/api/catalog')).json().products.length, 3);

  instance.close();
  instance = createApp(settings);
  request = makeClient(instance.app);

  const afterRestart = (await request('GET', '/api/catalog')).json();
  assert.deepEqual(afterRestart.footer, footer);
  const product = afterRestart.products.find(({ slug }) => slug === draft.slug);
  assert.equal(product.name, jersey.name);
  assert.equal(product.pricePaise, 240050);
  assert.equal(product.photos.catalog, paths[1]);
  assert.equal(product.photos.featured, paths[0]);
  assert.equal(product.photos.hero, paths[0]);
  assert.equal(product.featured, true);
  assert.equal(product.hoverPhoto, paths[0]);
  assert.deepEqual(product.gallery, paths);
  assert.deepEqual(product.sizeGuide, jersey.sizeGuide);
  for (const [index, image] of [coverImage, additionalImage].entries()) {
    const result = await request('GET', paths[index]);
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, image);
  }

  const link = new URL(jerseyWhatsAppLink(afterRestart.whatsappBusinessNumber, product.name));
  assert.equal(link.origin, 'https://wa.me');
  assert.equal(link.pathname, '/919876543210');
  assert.equal(link.searchParams.get('text'), "Hi Club Retro, I'd like to know more about the River & Rose #10 jersey.");
  const withOrder = new URL(jerseyWhatsAppLink(afterRestart.whatsappBusinessNumber, product.name, { size: 'M', quantity: 2 }));
  assert.equal(withOrder.searchParams.get('text'), `${link.searchParams.get('text')}\nSize: M\nQuantity: 2`);
  assert.equal(jerseyWhatsAppLink(undefined, product.name), null);

  const productPath = `/api/admin/catalog/${draft.slug}`;
  const reordered = await request('PUT', productPath, {
    headers, body: { ...jersey, hoverPhoto: undefined, featured: undefined, featuredCover: undefined,
      gallery: [...paths].reverse(), published: true },
  });
  assert.equal(reordered.status, 200);
  assert.equal(reordered.json().hoverPhoto, paths[0]);
  assert.equal(reordered.json().featured, true);
  assert.equal(reordered.json().featuredCover, paths[0]);
  assert.equal(reordered.json().cover, paths[1]);
  const hidden = await request('PUT', productPath, {
    headers, body: { ...jersey, featured: false, published: true },
  });
  assert.equal(hidden.status, 200);
  assert.equal(hidden.json().featured, false);
  assert.equal((await request('GET', '/api/catalog')).json().products.find(({ slug }) => slug === draft.slug).featured, false);
  const removed = await request('PUT', productPath, {
    headers, body: { ...jersey, featured: false, featuredCover: null, gallery: [paths[1]], published: true },
  });
  assert.equal(removed.status, 200);
  assert.equal(removed.json().hoverPhoto, null);
  assert.equal((await request('GET', paths[0])).status, 404);

  assert.equal((await request('POST', `/api/admin/catalog/${draft.slug}/unpublish`, { headers })).status, 200);
  assert.equal((await request('GET', '/api/catalog')).json().products.length, 2);
  assert.equal((await request('GET', paths[1])).status, 404);
  assert.equal((await request('GET', paths[1].replace('/uploads/', '/api/admin/photos/'), { headers })).status, 200);
  const clearedFooter = { ...footer, ownerTitle: '', email: '', facebookUrl: '', deliveryPartner: '' };
  assert.equal((await request('PUT', '/api/admin/footer', { headers, body: clearedFooter })).status, 200);
  assert.deepEqual((await request('GET', '/api/catalog')).json().footer, clearedFooter);
  assert.equal((await request('POST', '/api/admin/logout', { headers })).status, 204);
  assert.equal((await request('GET', '/api/admin/catalog', { headers })).status, 401);
});

test('saves one homepage banner and only publishes its artwork while its linked jersey is published', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'club-retro-banner-test-'));
  const settings = { dataDirectory: directory, username: 'test-owner', password: 'a-local-test-password' };
  let instance = createApp(settings);
  t.after(() => {
    instance.close();
    rmSync(directory, { recursive: true, force: true });
  });
  let request = makeClient(instance.app);
  const publicBanner = async () => (await request('GET', '/api/catalog')).json().banner;

  assert.equal(await publicBanner(), null);
  assert.equal((await request('PUT', '/api/admin/banner', { body: defaultHomeBanner })).status, 401);
  const login = await request('POST', '/api/admin/login', { body: { username: settings.username, password: settings.password } });
  const headers = { Cookie: login.headers.get('set-cookie').split(';')[0] };
  assert.deepEqual((await request('GET', '/api/admin/catalog', { headers })).json().banner, defaultHomeBanner);

  const artwork = readFileSync(new URL('../public/images/japan-sakura-hero-full.webp', import.meta.url));
  const upload = () => request('POST', '/api/admin/photos', {
    headers: { ...headers, 'Content-Type': 'image/webp' }, body: artwork,
  });
  const { url: artworkUrl } = (await upload()).json();
  const { url: replacementUrl } = (await upload()).json();
  const save = (body) => request('PUT', '/api/admin/banner', { headers, body });
  const banner = {
    ...defaultHomeBanner, enabled: true, artworkUrl, campaignLabel: 'Limited-Time Drop',
    title: 'Japan Sakura', jerseySlug: 'japan-sakura', logoHoldSeconds: 5,
  };
  assert.equal((await request('GET', artworkUrl)).status, 404);
  const preview = await request('GET', artworkUrl.replace('/uploads/', '/api/admin/photos/'), { headers });
  assert.deepEqual(preview.body, artwork);

  for (const invalid of [
    { artworkUrl: '/images/japan-sakura-hero-full.webp' },
    { jerseySlug: 'missing-jersey' },
    { logoHoldSeconds: -1 },
    { fadeDurationMs: 3.5 },
    { buttonText: ' ' },
    { buttonPosition: 'middle' },
  ]) {
    assert.equal((await save({ ...banner, ...invalid })).status, 400);
  }
  const legacyInput = { ...banner, buttonText: undefined, buttonPosition: undefined };
  assert.deepEqual((await save(legacyInput)).json(), banner);
  const customized = { ...banner, buttonText: 'Shop the drop', buttonPosition: 'bottom-right' };
  assert.deepEqual((await save(customized)).json(), customized);
  assert.deepEqual(await publicBanner(), customized);
  assert.deepEqual((await request('GET', artworkUrl)).body, artwork);

  instance.close();
  instance = createApp(settings);
  request = makeClient(instance.app);
  assert.deepEqual(await publicBanner(), customized);
  assert.deepEqual((await request('GET', artworkUrl)).body, artwork);
  assert.deepEqual((await request('GET', '/api/admin/catalog', { headers })).json().banner, customized);

  const replacement = { ...customized, artworkUrl: replacementUrl };
  assert.deepEqual((await save({ ...legacyInput, artworkUrl: replacementUrl })).json(), replacement);
  assert.equal((await request('GET', artworkUrl)).status, 404);
  assert.equal((await request('GET', replacementUrl)).status, 200);
  assert.equal((await save({ ...replacement, enabled: false })).status, 200);
  assert.equal(await publicBanner(), null);
  assert.equal((await request('GET', replacementUrl)).status, 404);
  assert.equal((await save(replacement)).status, 200);
  assert.equal((await request('POST', '/api/admin/catalog/japan-sakura/unpublish', { headers })).status, 200);
  assert.equal(await publicBanner(), null);
  assert.equal((await request('GET', replacementUrl)).status, 404);
  assert.equal((await save(replacement)).status, 400);
  assert.equal((await save({ ...replacement, enabled: false })).status, 200);
});

test('persists a filtered deal and excludes unpublished jerseys from its public selection', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'club-retro-deal-test-'));
  const settings = { dataDirectory: directory, username: 'test-owner', password: 'a-local-test-password' };
  let instance = createApp(settings);
  t.after(() => {
    instance.close();
    rmSync(directory, { recursive: true, force: true });
  });
  let request = makeClient(instance.app);
  const publicBanner = async () => (await request('GET', '/api/catalog')).json().banner;
  const login = await request('POST', '/api/admin/login', { body: { username: settings.username, password: settings.password } });
  const headers = { Cookie: login.headers.get('set-cookie').split(';')[0] };
  const artwork = readFileSync(new URL('../public/images/japan-sakura-hero-full.webp', import.meta.url));
  const upload = await request('POST', '/api/admin/photos', {
    headers: { ...headers, 'Content-Type': 'image/webp' }, body: artwork,
  });
  const { url: artworkUrl } = upload.json();
  const save = (body) => request('PUT', '/api/admin/banner', { headers, body });
  const deal = {
    ...defaultHomeBanner, enabled: true, artworkUrl, title: 'Limited-Time Deal', linkType: 'store-filter',
    dealJerseySlugs: ['japan-sakura', 'barcelona'],
  };
  for (const invalid of [
    { linkType: 'unknown' },
    { dealJerseySlugs: null },
    { dealJerseySlugs: [] },
    { dealJerseySlugs: ['japan-sakura', 'missing-jersey'] },
  ]) {
    assert.equal((await save({ ...deal, ...invalid })).status, 400);
  }
  assert.deepEqual((await save(deal)).json(), deal);
  assert.deepEqual(await publicBanner(), deal);

  instance.close();
  instance = createApp(settings);
  request = makeClient(instance.app);
  assert.deepEqual(await publicBanner(), deal);

  const unpublish = (slug) => request('POST', `/api/admin/catalog/${slug}/unpublish`, { headers });
  assert.equal((await unpublish('barcelona')).status, 200);
  assert.deepEqual((await publicBanner()).dealJerseySlugs, ['japan-sakura']);
  assert.deepEqual((await request('GET', '/api/admin/catalog', { headers })).json().banner, deal);
  assert.equal((await request('GET', artworkUrl)).status, 200);
  assert.equal((await save(deal)).status, 400);
  assert.equal((await unpublish('japan-sakura')).status, 200);
  assert.equal(await publicBanner(), null);
  assert.equal((await request('GET', artworkUrl)).status, 404);
});

test('reuses renamed Store filters for new jerseys and a saved banner destination', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'club-retro-store-filters-test-'));
  const settings = { dataDirectory: directory, username: 'test-owner', password: 'a-local-test-password' };
  let instance = createApp(settings);
  t.after(() => {
    instance.close();
    rmSync(directory, { recursive: true, force: true });
  });
  let request = makeClient(instance.app);
  const getCatalog = async () => (await request('GET', '/api/catalog')).json();
  const login = await request('POST', '/api/admin/login', { body: { username: settings.username, password: settings.password } });
  const headers = { Cookie: login.headers.get('set-cookie').split(';')[0] };
  const writer = (method, path, body) => request(method, '/api/admin' + path, { headers, body });
  assert.equal((await request('POST', '/api/admin/filters', { body: { name: 'Deal' } })).status, 401);
  const created = await writer('POST', '/filters', { name: 'Limited-Time Deal' });
  assert.equal(created.status, 201);
  const filter = created.json();
  assert.equal((await writer('POST', '/filters', { name: 'limited-time deal' })).status, 409);
  assert.deepEqual((await getCatalog()).filters, []);
  assert.deepEqual((await writer('GET', '/catalog')).json().filters, [filter]);

  const artwork = readFileSync(new URL('../public/images/japan-sakura-hero-full.webp', import.meta.url));
  const upload = await request('POST', '/api/admin/photos', {
    headers: { ...headers, 'Content-Type': 'image/webp' }, body: artwork,
  });
  const { url: artworkUrl } = upload.json();
  const banner = { ...defaultHomeBanner, enabled: true, artworkUrl, title: 'Deal', linkType: 'saved-filter', filterId: filter.id };
  assert.equal((await writer('PUT', '/banner', { ...banner, filterId: filter.id + 1 })).status, 400);
  assert.deepEqual((await writer('PUT', '/banner', banner)).json(), banner);
  assert.equal((await getCatalog()).banner, null);

  const jersey = {
    name: 'Deal Jersey', team: 'Club Retro', sizes: [], gallery: [artworkUrl], cover: artworkUrl,
    published: true, filterIds: [filter.id],
  };
  assert.equal((await writer('POST', '/catalog', { ...jersey, filterIds: ['unknown'] })).status, 400);
  const product = (await writer('POST', '/catalog', jersey)).json();
  assert.deepEqual(product.filterIds, [filter.id]);
  assert.deepEqual((await getCatalog()).banner, banner);
  const renamed = (await writer('PUT', `/filters/${filter.id}`, { name: 'Weekend Deal' })).json();
  assert.deepEqual(renamed, { id: filter.id, name: 'Weekend Deal' });

  instance.close();
  instance = createApp(settings);
  request = makeClient(instance.app);
  const catalog = await getCatalog();
  assert.deepEqual(catalog.filters, [renamed]);
  assert.deepEqual(catalog.banner, banner);
  assert.deepEqual(catalog.products.filter(({ filterIds }) => filterIds.includes(filter.id)).map(({ slug }) => slug), [product.slug]);
  assert.deepEqual((await writer('PUT', `/catalog/${product.slug}`, { ...jersey, filterIds: undefined })).json().filterIds, [filter.id]);
  assert.equal((await writer('POST', `/catalog/${product.slug}/unpublish`)).status, 200);
  assert.deepEqual((await getCatalog()).filters, []);
  assert.equal((await getCatalog()).banner, null);
});

test('removes jerseys and the homepage banner without restoring seeded jerseys on restart', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'club-retro-removal-test-'));
  const settings = { dataDirectory: directory, username: 'test-owner', password: 'a-local-test-password' };
  let instance = createApp(settings);
  t.after(() => {
    instance.close();
    rmSync(directory, { recursive: true, force: true });
  });
  let request = makeClient(instance.app);
  const login = await request('POST', '/api/admin/login', { body: { username: settings.username, password: settings.password } });
  const headers = { Cookie: login.headers.get('set-cookie').split(';')[0] };
  const write = (method, path, body) => request(method, '/api/admin' + path, { headers, body });
  const adminCatalog = async () => (await write('GET', '/catalog')).json();
  const publicCatalog = async () => (await request('GET', '/api/catalog')).json();
  assert.equal((await adminCatalog()).hasBanner, false);

  const artwork = readFileSync(new URL('../public/images/japan-sakura-hero-full.webp', import.meta.url));
  const upload = await request('POST', '/api/admin/photos', {
    headers: { ...headers, 'Content-Type': 'image/webp' }, body: artwork,
  });
  const { url: artworkUrl } = upload.json();
  const banner = {
    ...defaultHomeBanner, enabled: true, artworkUrl, title: 'Weekend Deal', linkType: 'store-filter',
    jerseySlug: 'barcelona', dealJerseySlugs: ['barcelona', 'japan-sakura'],
  };
  assert.equal((await write('PUT', '/banner', banner)).status, 200);
  assert.equal((await adminCatalog()).hasBanner, true);
  assert.equal((await write('DELETE', '/catalog/barcelona')).status, 204);
  assert.equal((await write('DELETE', '/catalog/barcelona')).status, 204);
  const afterJerseyRemoval = await adminCatalog();
  assert.deepEqual(afterJerseyRemoval.products.map(({ slug }) => slug), ['japan-sakura']);
  assert.equal(afterJerseyRemoval.banner.jerseySlug, '');
  assert.deepEqual(afterJerseyRemoval.banner.dealJerseySlugs, ['japan-sakura']);
  assert.deepEqual((await publicCatalog()).banner.dealJerseySlugs, ['japan-sakura']);

  assert.equal((await write('PUT', '/banner', { ...afterJerseyRemoval.banner, linkType: 'jersey', jerseySlug: 'japan-sakura' })).status, 200);
  assert.equal((await write('DELETE', '/catalog/japan-sakura')).status, 204);
  assert.equal((await publicCatalog()).banner, null);
  assert.equal((await adminCatalog()).hasBanner, true);
  assert.equal((await write('DELETE', '/banner')).status, 204);
  assert.equal((await write('DELETE', '/banner')).status, 204);
  assert.equal((await request('GET', artworkUrl)).status, 404);

  instance.close();
  instance = createApp(settings);
  request = makeClient(instance.app);
  assert.deepEqual((await publicCatalog()).products, []);
  assert.equal((await publicCatalog()).banner, null);
  const afterRestart = await adminCatalog();
  assert.equal(afterRestart.hasBanner, false);
  assert.deepEqual(afterRestart.banner, defaultHomeBanner);
  const replacement = await write('POST', '/catalog', {
    name: 'Barcelona', team: 'Barcelona', sizes: [], gallery: [], published: false,
  });
  assert.equal(replacement.status, 201);
  assert.equal(replacement.json().slug, 'barcelona-2');
});
