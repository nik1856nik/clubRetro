import { useEffect, useReducer } from "react";
import { getSupabase } from "./supabase.js";
import { collectPhotos, mapPhotoReferences } from "./photo-references.js";
export { collectPhotos } from "./photo-references.js";
const cache = new Map();
let generation = 0;
const prefix = "/uploads/";
export function clearPhotoCache() {
  generation++;
  cache.clear();
}
export function photoPreview(reference) {
  return reference?.startsWith(prefix)
    ? cache.get(reference)?.url || ""
    : reference;
}
export async function resolvePhotos(value, force = false) {
  const references = collectPhotos(value).filter(
    (ref) => force || !cache.has(ref) || cache.get(ref).expires < Date.now(),
  );
  if (!references.length) return;
  const version = generation;
  const { data, error } = await getSupabase()
    .storage.from("catalog-images")
    .createSignedUrls(
      references.map((ref) => ref.slice(prefix.length)),
      300,
    );
  if (error)
    throw new Error("Product photos could not be loaded.", { cause: error });
  if (version !== generation) return;
  references.forEach((ref, index) => {
    if (data[index]?.signedUrl)
      cache.set(ref, {
        url: data[index].signedUrl,
        expires: Date.now() + 240000,
      });
    else cache.delete(ref);
  });
}
export function displayPhotos(value) {
  return mapPhotoReferences(value, photoPreview);
}
// Refresh previews without replacing unsaved admin form values.
export function usePhotoRefresh(value) {
  const key = JSON.stringify(collectPhotos(value).sort());
  const [, render] = useReducer((n) => n + 1, 0);
  useEffect(() => {
    let alive = true;
    const refresh = (force = true) =>
      resolvePhotos(JSON.parse(key), force)
        .then(() => {
          if (alive) render();
        })
        .catch(() => {});
    void refresh(false);
    const timer = setInterval(refresh, 240000);
    const visible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", visible);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [key]);
}
