export const defaultHomeFooter = {
  ownerName: 'Nashwan',
  ownerTitle: 'CEO',
  email: 'XXXXXXXX',
  facebookUrl: '',
  instagramUrl: '',
  deliveryPartner: '',
};

export function footerEmailLink(address) {
  const [local, domain, extra] = address.split('@');
  const atom = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+$/i;
  const domainLabel = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i;
  if (!domain || extra !== undefined || local.length > 64 || !local.split('.').every((part) => atom.test(part)) ||
    !domain.includes('.') || !domain.split('.').every((part) => domainLabel.test(part))) return null;
  return `mailto:${encodeURIComponent(local)}@${domain}`;
}

export function footerSocialLink(value) {
  if (!/^https?:\/\//i.test(value)) return null;
  try {
    const url = new URL(value);
    return url.username || url.password ? null : url.href;
  } catch {
    return null;
  }
}
