import { pageSeo, renderSeo, siteOrigin, indexablePaths, escapeHtml } from '../src/data/seo.js';
import { toProduct } from '../supabase/functions/_shared/catalog-fields.js';

export function crawlerFiles(origin, products) {
  const paths = indexablePaths(products);
  const urls = [...new Set(paths)].map((path) => new URL(path, origin).href);
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((url) => `  <url><loc>${escapeHtml(url)}</loc></url>`).join('\n')}\n</urlset>\n`;
  const llms = `# Club Retro\n\n> Club Retro is a football jersey storefront with a curated collection and jersey stories.\n\nBrowse jersey details, sizes and size guides on the website. Visitors can save a cart in their browser and send an inquiry through WhatsApp. The site does not take online payments or reserve inventory. Prices and availability should be confirmed on the current product page or with the seller.\n\n## Public pages\n\n- [Home](${origin}/): Club Retro introduction and current highlights.\n- [Store](${origin}/store): Current published jersey collection, filters and product details.\n- [Featured](${origin}/featured): Curated football jersey stories.\n\n## Optional\n\n- [Sitemap](${origin}/sitemap.xml): Public page URLs at the last website build.\n\nCatalog content can change between website builds. Product pages and the seller are the source for current details. The owner editor and browser-specific cart are not public catalog resources.\n`;
  return {
    'robots.txt': `# Allow public content and assets. Admin/cart are excluded using noindex headers.\nUser-agent: *\nAllow: /\n\nSitemap: ${origin}/sitemap.xml\n`,
    'sitemap.xml': sitemap,
    'llms.txt': llms,
    'llm.txt': llms,
  };
}

export async function readPublicProducts(env, fetcher = fetch) {
  const url = env.VITE_SUPABASE_URL;
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!url && !key) return null;
  if (!url || !key) throw new Error('Set both public Supabase build values to generate product SEO.');
  const response = await fetcher(`${url.replace(/\/$/, '')}/rest/v1/rpc/get_catalog`, {
    method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: '{}',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`Public catalog SEO request failed (${response.status}). Check the public build configuration.`);
  const data = await response.json();
  if (!Array.isArray(data.products)) throw new Error('Invalid public catalog response for SEO.');
  return data.products.map((row) => {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(row.slug)) throw new Error('Invalid product slug in public catalog.');
    return toProduct(row, false);
  });
}

export function seoBuild(env) {
  const origin = siteOrigin(env.VITE_SITE_URL);
  return {
    name: 'club-retro-seo',
    enforce: 'post',
    transformIndexHtml(html) {
      return html.replace('<!-- SEO -->', `<!-- SEO:start -->\n    ${renderSeo(pageSeo('/', { origin }))}\n    <!-- SEO:end -->`);
    },
    async generateBundle(_options, bundle) {
      const template = bundle['index.html'];
      if (!template || typeof template.source !== 'string') throw new Error('SEO build requires index.html.');
      const products = await readPublicProducts(env);
      if (products === null) this.warn('No public Supabase configuration: sitemap includes only Home, Featured and Store. Set public build values for product URLs.');
      const catalog = products || [];
      const files = crawlerFiles(origin, catalog);
      const paths = [...indexablePaths(catalog).slice(1), '/admin', '/cart'];
      for (const path of paths) {
        files[`${path.slice(1)}.html`] = template.source.replace(/<!-- SEO:start -->[\s\S]*?<!-- SEO:end -->/,
          `<!-- SEO:start -->\n    ${renderSeo(pageSeo(path, { origin, products: catalog }))}\n    <!-- SEO:end -->`);
      }
      for (const [fileName, source] of Object.entries(files)) this.emitFile({ type: 'asset', fileName, source });
    },
  };
}
