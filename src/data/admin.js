import { getSupabase, configured } from "./supabase.js";
import { setPhotoSigner, resolvePhotos } from "./photos.js";
function check(error) {
  if (!error) return;
  const failure = new Error(
    error.message || "Supabase could not process the request.",
  );
  failure.status = error.status || (error.code === "42501" ? 403 : 500);
  throw failure;
}
export async function ownerSession() {
  if (!configured) return { configured: false, authenticated: false };
  const client = getSupabase();
  const { data, error } = await client.auth.getSession();
  check(error);
  if (!data.session) return { configured: true, authenticated: false };
  const owner = await client.rpc("catalog_owner");
  check(owner.error);
  return { configured: true, authenticated: owner.data === true, userId: data.session.user.id };
}
export function watchOwnerSession(callback, onError) {
  if (!configured) {
    callback({ configured: false, authenticated: false });
    return () => {};
  }
  let alive = true;
  let revision = 0;
  let lastIdentity;
  const emit = (result, userId = null) => {
    const identity = `${userId}:${result.authenticated}`;
    if (identity !== lastIdentity) { lastIdentity = identity; callback(result); }
  };
  const { data } = getSupabase().auth.onAuthStateChange((event, session) => {
    const current = ++revision;
    setPhotoSigner(session?.user.id ?? null, async (references) => {
      const { data, error } = await getSupabase().storage.from('catalog-images')
        .createSignedUrls(references.map((ref) => ref.slice('/uploads/'.length)), 300);
      check(error);
      return data.map((item) => item.signedUrl);
    });
    if (!session) {
      emit({ configured: true, authenticated: false });
      return;
    }
    // Keep async Supabase calls outside the SDK's auth-event lock.
    setTimeout(() => {
      void ownerSession()
        .then((result) => {
          if (alive && revision === current) emit(result, session.user.id);
        })
        .catch((error) => {
          if (alive && revision === current) onError(error);
        });
    }, 0);
  });
  return () => {
    alive = false;
    data.subscription.unsubscribe();
  };
}
export async function adminRequest(action, payload = {}, { signal } = {}) {
  const result = await getSupabase().functions.invoke("catalog-admin", {
    body: { action, payload },
    signal,
  });
  if (result.error) {
    const response = result.error.context;
    const body =
      response instanceof Response
        ? await response.json().catch(() => null)
        : null;
    const error = new Error(body?.error || result.error.message);
    error.status = response?.status || 500;
    throw error;
  }
  await resolvePhotos(result.data);
  signal?.throwIfAborted();
  return result.data;
}

export async function signInOwner(credentials) {
  check((await getSupabase().auth.signInWithPassword(credentials)).error);
  const session = await ownerSession();
  if (!session.authenticated) {
    await signOutOwner();
    const error = new Error('This account is not authorized to edit the catalog.');
    error.status = 403;
    throw error;
  }
  return session;
}
export async function signOutOwner() {
  check((await getSupabase().auth.signOut({ scope: 'local' })).error);
  setPhotoSigner(null);
}
