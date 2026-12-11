import { useEffect, useReducer } from 'react';
import { publicRequest, supabaseUrl } from './supabase-config.js';
import { createPhotoCache } from './photo-cache.js';
import { collectPhotos, mapPhotoReferences } from './photo-references.js';
export { collectPhotos } from './photo-references.js';
const prefix = '/uploads/';
async function publicSigner(references) {
  const data = await publicRequest('/storage/v1/object/sign/catalog-images', {
    paths: references.map((ref) => ref.slice(prefix.length)), expiresIn: 300,
  });
  return data.map((item) => item.signedURL ? encodeURI(`${supabaseUrl}/storage/v1${item.signedURL}`) : '');
}
let scope = null;
let signer = publicSigner;
const cache = createPhotoCache((references) => signer(references));
export function setPhotoSigner(userId, sign) {
  if (scope === userId) return;
  scope = userId;
  signer = sign || publicSigner;
  cache.clear();
}
export function photoPreview(reference) {
  return reference?.startsWith(prefix) ? cache.get(reference) : reference;
}
export function resolvePhotos(value, force = false) {
  return cache.resolve(collectPhotos(value), force);
}
export function displayPhotos(value) {
  return mapPhotoReferences(value, photoPreview);
}
// Refresh previews without replacing unsaved admin form values.
export function usePhotoRefresh(value) {
  const key = JSON.stringify(collectPhotos(value).sort());
  const [, render] = useReducer((n) => n + 1, 0);
  useEffect(() => {
    if (key === '[]') return;
    let alive = true;
    const refresh = (force = true) => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;
      void resolvePhotos(JSON.parse(key), force).then((changed) => {
        if (alive && changed) render();
      }).catch(() => {});
    };
    refresh(false);
    const timer = setInterval(refresh, 240000);
    const resume = () => refresh();
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('online', resume);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('online', resume);
    };
  }, [key]);
}
