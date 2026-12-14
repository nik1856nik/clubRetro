export const defaultOfferStrip = {
  enabled: false,
  title: 'Flash Deal',
  message: '25% off selected jerseys',
  linkText: 'Shop Now',
  linkUrl: '/store',
};

export const offerStripLimits = { title: 80, message: 240, linkText: 60, linkUrl: 2048 };

export function offerStripLink(value) {
  if (typeof value !== 'string' || /[\s\\\u0000-\u001f\u007f]/.test(value)) return null;
  if (value.startsWith('/') && !value.startsWith('//')) return value;
  if (!/^https?:\/\//i.test(value)) return null;
  try {
    const url = new URL(value);
    return url.username || url.password ? null : url.href;
  } catch {
    return null;
  }
}
