const imageFields = new Set([
  "cover",
  "hoverPhoto",
  "featuredCover",
  "originalFeaturedCover",
  "artworkUrl",
  "url",
]);
function isPhotoReference(value, key) {
  return typeof value === 'string' && value.startsWith('/uploads/') &&
    (key === '' || key === 'gallery' || key === 'photos' || imageFields.has(key));
}
// Preserve logical image IDs separately from expiring presentation URLs. Text
// fields may contain arbitrary strings, including strings beginning /uploads/.
export function mapPhotoReferences(value, transform, key = "") {
  if (typeof value === "string")
    return isPhotoReference(value, key) ? transform(value) : value;
  if (Array.isArray(value))
    return value.map((item) => mapPhotoReferences(item, transform, key));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([name, item]) => [
        name,
        mapPhotoReferences(item, transform, key === "photos" ? "photos" : name),
      ]),
    );
  return value;
}
export function collectPhotos(value) {
  const found = new Set();
  // Collect without cloning the entire catalog on every preview render.
  function visit(item, key = '') {
    if (isPhotoReference(item, key)) found.add(item);
    else if (Array.isArray(item)) item.forEach((child) => visit(child, key));
    else if (item && typeof item === 'object') {
      for (const [name, child] of Object.entries(item)) visit(child, key === 'photos' ? key : name);
    }
  }
  visit(value);
  return [...found];
}
