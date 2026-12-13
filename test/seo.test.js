import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageSeo, renderSeo, siteOrigin, defaultSiteUrl } from '../src/data/seo.js';
import { crawlerFiles, readPublicProducts, seoBuild } from '../scripts/seo-build.js';

const origin = 'https://clubretro.example';
const products = [{ slug: 'sakura', name: 'Japan Sakura', featured: true,
  description: 'Cream and pink football jersey.', cover: '/images/japan-sakura-catalog.webp' },
{ slug: 'classic', name: 'Classic', featured: false, cover: '/uploads/private.webp' }];
const attribute = (nodes, key, value) => nodes.find(({ attrs }) => attrs?.[key] === value)?.attrs;

test('SEO uses validated, replaceable origins and consolidates query/trailing slash variants', () => {
  assert.equal(siteOrigin(`${origin}/`), origin);
  assert.equal(siteOrigin(), defaultSiteUrl);
  for (const value of ['javascript:alert(1)', `${origin}/store`, `${origin}?a=1`, 'https://user:pass@example.com']) {
    assert.throws(() => siteOrigin(value));
  }
  assert.equal(attribute(pageSeo('/store/', { origin }), 'rel', 'canonical').href, `${origin}/store`);
  assert.equal(attribute(pageSeo('/jerseys/classic', { origin, products }), 'rel', 'canonical').href, `${origin}/store/classic`);
});

test('admin/cart and missing products are noindex; loading/errors do not permanently exclude products', () => {
  for (const path of ['/admin', '/cart', '/missing', '/store/missing']) {
    assert.equal(attribute(pageSeo(path), 'name', 'robots').content, 'noindex, follow');
  }
  for (const state of [{ loading: true }, { error: 'Unavailable' }]) {
    assert.match(attribute(pageSeo('/store/sakura', state), 'name', 'robots').content, /^index/);
  }
  assert.equal(attribute(pageSeo('/missing'), 'rel', 'canonical'), undefined);
});

test('sitemap lists public canonical pages and featured stories without carts, drafts or fabricated dates', () => {
  const files = crawlerFiles(origin, products);
  assert.match(files['sitemap.xml'], /https:\/\/clubretro.example\/store\/sakura/);
  assert.match(files['sitemap.xml'], /https:\/\/clubretro.example\/jerseys\/sakura/);
  assert.doesNotMatch(files['sitemap.xml'], /admin|cart|lastmod|priority|changefreq|jerseys\/classic/);
  assert.match(files['robots.txt'], /User-agent: \*\nAllow: \//);
  assert.match(files['robots.txt'], /Sitemap: https:\/\/clubretro.example\/sitemap.xml/);
  assert.equal(files['llm.txt'], files['llms.txt']);
  assert.match(files['llms.txt'], /^# Club Retro\n\n> /);
});

test('metadata escapes catalog HTML and structured data cannot terminate its script element', () => {
  const hostile = { ...products[0], name: '</script><script>alert("x")</script>', description: 'A "quoted" jersey & more' };
  const html = renderSeo(pageSeo('/store/sakura', { origin, products: [hostile] }));
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /&lt;\/script&gt;/);
  const json = pageSeo('/store/sakura', { origin, products: [hostile] }).find(({ tag }) => tag === 'script').text;
  assert.equal(JSON.parse(json)['@graph'][0].name, hostile.name);
  assert.doesNotMatch(json, /</);
  const privateNodes = pageSeo('/store/classic', { origin, products });
  assert.doesNotMatch(renderSeo(privateNodes), /uploads\/private/);
  assert.equal(JSON.parse(privateNodes.find(({ tag }) => tag === 'script').text)['@graph'][0].image, undefined);
});

test('build reads the anonymous public RPC, tolerates unconfigured offline builds and fails on catalog outages', async () => {
  assert.equal(await readPublicProducts({}), null);
  const env = { VITE_SUPABASE_URL: 'https://backend.example', VITE_SUPABASE_PUBLISHABLE_KEY: 'public-key' };
  const result = await readPublicProducts(env, async (url, options) => {
    assert.equal(url, 'https://backend.example/rest/v1/rpc/get_catalog');
    assert.equal(options.headers.apikey, 'public-key');
    assert.equal(options.headers.Authorization, undefined);
    return Response.json({ products: [{ slug: 'sakura', details: { ...products[0], published: true } }] });
  });
  assert.equal(result[0].slug, 'sakura');
  await assert.rejects(readPublicProducts(env, async () => new Response('', { status: 503 })), /503/);
  await assert.rejects(readPublicProducts(env, async () => Response.json({ products: [{ slug: '../admin' }] })), /slug/);
});

test('build emits route HTML with its own metadata using the same compiled app assets', async () => {
  const plugin = seoBuild({ VITE_SITE_URL: origin });
  const template = plugin.transformIndexHtml('<html><head><!-- SEO --></head><body><script src="/assets/app.js"></script></body></html>');
  const files = {};
  await plugin.generateBundle.call({ warn() {}, emitFile({ fileName, source }) { files[fileName] = source; } }, {}, {
    'index.html': { source: template },
  });
  assert.match(files['store.html'], /Football Jersey Collection/);
  assert.match(files['store.html'], /href="https:\/\/clubretro.example\/store"/);
  assert.doesNotMatch(files['store.html'], /href="https:\/\/clubretro.example\/"/);
  assert.match(files['admin.html'], /noindex, follow/);
  assert.match(files['store.html'], /src="\/assets\/app.js"/);
});
