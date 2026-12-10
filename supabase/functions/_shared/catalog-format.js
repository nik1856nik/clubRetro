export const imageTypes = ['image/jpeg', 'image/png', 'image/webp'];
export const maxPhotoBytes = 5 * 1024 * 1024;
export const maxPhotos = 8;
export const storeFilterNameLimit = 60;

export function storeProductPath(slug) {
  return `/store/${slug}`;
}

export const availabilityLabels = {
  available: 'Available',
  inquiry: 'Available on inquiry',
  unavailable: 'Currently unavailable',
};

const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

export function formatPrice(paise) {
  return paise == null ? null : inr.format(paise / 100);
}

function whatsAppLink(number, message) {
  if (!/^[1-9]\d{7,14}$/.test(number ?? '')) return null;
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}

export function jerseyWhatsAppLink(number, name, { size, quantity } = {}) {
  const message = [
    `Hi Club Retro, I'd like to know more about the ${name} jersey.`,
    size && `Size: ${size}`,
    quantity != null && `Quantity: ${quantity}`,
  ].filter(Boolean).join('\n');
  return whatsAppLink(number, message);
}

export function cartWhatsAppLink(number, rows) {
  if (!rows.length) return null;
  const lines = rows.map(({ name, size, quantity }) => (
    `${name.replace(/\s+/g, ' ')} | Size: ${size?.replace(/\s+/g, ' ') ?? 'Not specified'} | Quantity: ${quantity}`
  ));
  return whatsAppLink(number, `Hi Club Retro, I'd like to ask about these jerseys:\n\n${lines.join('\n')}`);
}
