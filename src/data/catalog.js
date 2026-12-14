import { publicRequest } from './supabase-config.js';
import { resolvePhotos, displayPhotos } from './photos.js';
import { toProduct } from '../../supabase/functions/_shared/catalog-fields.js';
import { defaultHomeFooter } from './home-footer.js';
import { defaultHomeBanner } from './home-banner.js';
import { jerseyWhatsAppLink } from './catalog-format.js';

export async function loadCatalog(signal) {
  const data = await publicRequest('/rest/v1/rpc/get_catalog', {}, signal);
  const number = import.meta.env.VITE_WHATSAPP_BUSINESS_NUMBER;
  const catalog = {
    ...data,
    products: data.products.map((row) => toProduct(row, false)),
    footer: data.footer ?? defaultHomeFooter,
    offerStrip: data.offerStrip ?? null,
    banner: data.banner ? { ...defaultHomeBanner, ...data.banner } : null,
    whatsappBusinessNumber: jerseyWhatsAppLink(number, '') ? number : null,
  };
  // Every new catalog snapshot needs URLs valid through the next refresh.
  await resolvePhotos(catalog, true);
  signal?.throwIfAborted();
  return displayPhotos(catalog);
}
