import { useLayoutEffect } from 'react';
import { pageSeo, siteOrigin } from '../data/seo.js';

export default function Seo({ pathname, catalog }) {
  useLayoutEffect(() => {
    const nodes = pageSeo(pathname, { ...catalog, origin: siteOrigin(import.meta.env.VITE_SITE_URL) });
    document.head.querySelectorAll('[data-seo]').forEach((node) => node.remove());
    for (const { tag, attrs = {}, text = '' } of nodes) {
      const element = document.createElement(tag);
      element.setAttribute('data-seo', '');
      for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
      element.textContent = text;
      document.head.append(element);
    }
  }, [pathname, catalog.products, catalog.loading, catalog.error]);
  return null;
}
