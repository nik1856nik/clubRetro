const imageFields = new Set([
  "cover",
  "hoverPhoto",
  "featuredCover",
  "originalFeaturedCover",
  "artworkUrl",
  "url",
]);
// Preserve logical image IDs separately from expiring presentation URLs. Text
// fields may contain arbitrary strings, including strings beginning /uploads/.
export function mapPhotoReferences(value, transform, key = "") {
  if (typeof value === "string")
    return (key === "" ||
      key === "gallery" ||
      key === "photos" ||
      imageFields.has(key)) &&
      value.startsWith("/uploads/")
      ? transform(value)
      : value;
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
  mapPhotoReferences(value, (reference) => {
    found.add(reference);
    return reference;
  });
  return [...found];
}
