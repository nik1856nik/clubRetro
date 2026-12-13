// One origin for canonical links, crawler files and social previews. Override at build time.
export const defaultSiteUrl = 'https://club-retro.akshaikrishna42.workers.dev';
export const publicPages = ['/', '/featured', '/store'];

export function indexablePaths(products) {
  return [...publicPages, ...products.flatMap(({ slug, featured }) => [
    `/store/${slug}`, ...(featured ? [`/jerseys/${slug}`] : []),
  ])];
}

export function siteOrigin(value = defaultSiteUrl) {
  const url = new URL(value);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) {
    throw new Error('VITE_SITE_URL must be an HTTP(S) origin without a path, credentials, query or fragment.');
  }
  return url.origin;
}

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

export function stableImage(image, origin) {
  // Uploaded photos have expiring private Storage URLs; never publish those in static metadata.
  return typeof image === 'string' && image.startsWith('/images/') && !image.includes('?')
    ? new URL(image, origin).href : null;
}

export function pageSeo(pathname, { origin = defaultSiteUrl, products = [], loading = false, error = '' } = {}) {
  origin = siteOrigin(origin);
  const path = pathname.replace(/\/+$/, '').toLowerCase() || '/';
  const match = /^\/(store|jerseys)\/([a-z0-9-]+)$/.exec(path);
  const product = match && products.find(({ slug }) => slug === match[2]);
  const pages = {
    '/': ['Club Retro | Football Jerseys', 'Explore football jerseys and curated jersey stories at Club Retro. Browse the collection, choose your size and inquire through WhatsApp.'],
    '/featured': ['Featured Football Jersey Stories | Club Retro', 'Discover the featured football jersey collection at Club Retro, where football meets art, culture and time.'],
    '/store': ['Football Jersey Collection | Club Retro', 'Browse football jerseys at Club Retro. Explore jersey details, available sizes and size guides, then send your inquiry through WhatsApp.'],
    '/cart': ['Your Cart | Club Retro', 'Review your selected jerseys and sizes before sending a WhatsApp inquiry.'],
    '/admin': ['Catalog Editor | Club Retro', 'Owner sign-in and catalog management for Club Retro.'],
  };
  const pending = Boolean(match && !product && (loading || error));
  const known = Boolean(pages[path] || product || pending);
  let [title, description] = pages[path] || [
    pending ? 'Football Jersey | Club Retro' : 'Page Not Found | Club Retro',
    pending ? 'Explore the football jersey collection at Club Retro.' : 'This page could not be found. Explore the current Club Retro jersey collection.',
  ];
  if (product) {
    title = `${product.name}${match[1] === 'jerseys' ? ' | Jersey Story' : ''} | Club Retro`;
    description = (product.description || `Explore ${product.name} at Club Retro. View jersey details, available sizes and send an inquiry through WhatsApp.`)
      .replace(/\s+/g, ' ').trim().slice(0, 180);
  }
  // Store filters and campaign parameters consolidate to the unfiltered route.
  const canonicalPath = product && match[1] === 'jerseys' && !product.featured ? `/store/${product.slug}` : path;
  const canonical = known ? new URL(canonicalPath, origin).href : null;
  const noindex = ['/admin', '/cart'].includes(path) || !known;
  const image = stableImage(product?.cover, origin) || new URL('/images/club-retro-logo.webp', origin).href;
  const nodes = [
    { tag: 'title', text: title },
    { tag: 'meta', attrs: { name: 'description', content: description } },
    { tag: 'meta', attrs: { name: 'robots', content: noindex ? 'noindex, follow' : 'index, follow, max-image-preview:large' } },
    ...Object.entries({ 'og:type': 'website', 'og:site_name': 'Club Retro', 'og:title': title,
      'og:description': description, 'og:image': image, 'og:image:alt': product ? product.name : 'Club Retro',
      ...(canonical ? { 'og:url': canonical } : {}),
    }).map(([property, content]) => ({ tag: 'meta', attrs: { property, content } })),
    ...Object.entries({ 'twitter:card': 'summary', 'twitter:title': title, 'twitter:description': description,
      'twitter:image': image, 'twitter:image:alt': product ? product.name : 'Club Retro',
    }).map(([name, content]) => ({ tag: 'meta', attrs: { name, content } })),
    ...(canonical ? [{ tag: 'link', attrs: { rel: 'canonical', href: canonical } }] : []),
  ];
  const graph = [];
  if (path === '/') {
    graph.push({ '@type': 'Organization', '@id': `${origin}/#organization`, name: 'Club Retro',
      url: `${origin}/`, logo: new URL('/images/club-retro-logo.webp', origin).href });
    graph.push({ '@type': 'WebSite', '@id': `${origin}/#website`, name: 'Club Retro', url: `${origin}/`,
      publisher: { '@id': `${origin}/#organization` } });
  }
  if (product && match[1] === 'store') {
    graph.push({ '@type': 'Product', name: product.name, description, url: canonical,
      ...(stableImage(product.cover, origin) ? { image: stableImage(product.cover, origin) } : {}) });
    graph.push({ '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Store', item: `${origin}/store` },
      { '@type': 'ListItem', position: 2, name: product.name, item: canonical },
    ] });
  }
  if (graph.length) nodes.push({ tag: 'script', attrs: { type: 'application/ld+json' },
    text: JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c') });
  return nodes;
}

export function renderSeo(nodes) {
  return nodes.map(({ tag, attrs = {}, text = '' }) => {
    const attributes = Object.entries(attrs).map(([key, value]) => ` ${key}="${escapeHtml(value)}"`).join('');
    const start = `<${tag} data-seo${attributes}>`;
    return ['meta', 'link'].includes(tag) ? start : `${start}${tag === 'script' ? text : escapeHtml(text)}</${tag}>`;
  }).join('\n    ');
}
