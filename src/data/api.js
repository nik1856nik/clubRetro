import { getSupabase, configured } from "./supabase.js";
import { clearPhotoCache, resolvePhotos, displayPhotos } from "./photos.js";
import { toProduct } from "../../supabase/functions/_shared/catalog-fields.js";
import { defaultHomeFooter } from "./home-footer.js";
import { defaultHomeBanner } from "./home-banner.js";
import { jerseyWhatsAppLink } from "./catalog-format.js";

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
  return { configured: true, authenticated: owner.data === true };
}
export function watchOwnerSession(callback, onError) {
  if (!configured) {
    callback({ configured: false, authenticated: false });
    return () => {};
  }
  let alive = true;
  let revision = 0;
  const { data } = getSupabase().auth.onAuthStateChange((event, session) => {
    const current = ++revision;
    clearPhotoCache();
    if (!session) {
      callback({ configured: true, authenticated: false });
      return;
    }
    // Keep async Supabase calls outside the SDK's auth-event lock.
    setTimeout(() => {
      void ownerSession()
        .then((result) => {
          if (alive && revision === current) callback(result);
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
async function invoke(action, payload, signal) {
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
  return result.data;
}
// Compatibility facade for the existing admin form operations. These are SDK
// calls, never relative HTTP requests or Cloudflare function invocations.
export async function requestJSON(path, options = {}) {
  const method = options.method || "GET";
  const payload = options.body ? JSON.parse(options.body) : {};
  if (options.signal?.aborted) throw options.signal.reason;
  if (path === "/api/catalog") {
    let query = getSupabase().rpc("get_catalog");
    if (options.signal) query = query.abortSignal(options.signal);
    const { data, error } = await query;
    if (options.signal?.aborted) throw options.signal.reason;
    check(error);
    const number = import.meta.env.VITE_WHATSAPP_BUSINESS_NUMBER;
    const catalog = {
      ...data,
      products: data.products.map((row) => toProduct(row, false)),
      footer: data.footer ?? defaultHomeFooter,
      banner: data.banner ? { ...defaultHomeBanner, ...data.banner } : null,
      whatsappBusinessNumber: jerseyWhatsAppLink(number, "") ? number : null,
    };
    await resolvePhotos(catalog);
    return displayPhotos(catalog);
  }
  const route = path.replace(/^\/api\/admin/, "");
  if (route === "/session") return ownerSession();
  if (route === "/login") {
    const result = await getSupabase().auth.signInWithPassword({
      email: payload.email,
      password: payload.password,
    });
    check(result.error);
    const session = await ownerSession();
    if (!session.authenticated) {
      await getSupabase().auth.signOut({ scope: "local" });
      const error = new Error(
        "This account is not authorized to edit the catalog.",
      );
      error.status = 403;
      throw error;
    }
    return session;
  }
  if (route === "/logout") {
    check((await getSupabase().auth.signOut({ scope: "local" })).error);
    clearPhotoCache();
    return null;
  }
  let action;
  let input = payload;
  if (route === "/catalog" && method === "GET") action = "snapshot";
  else if (route === "/catalog" && method === "POST") {
    action = "save_product";
    input = { input: payload };
  } else if (/^\/catalog\/[^/]+\/unpublish$/.test(route)) {
    action = "unpublish";
    input = { slug: route.split("/")[2] };
  } else if (/^\/catalog\/[^/]+$/.test(route)) {
    action = method === "DELETE" ? "remove_product" : "save_product";
    input = { slug: route.split("/")[2], input: payload };
  } else if (route === "/footer") action = "save_footer";
  else if (route === "/banner")
    action = method === "DELETE" ? "remove_banner" : "save_banner";
  else if (/^\/filters(?:\/\d+)?$/.test(route)) {
    action = "save_filter";
    input = {
      ...payload,
      id: route.split("/")[2] ? Number(route.split("/")[2]) : null,
    };
  } else if (route === "/photos/sign") action = "sign_upload";
  else if (route === "/photos/complete") action = "complete_upload";
  else throw new Error("Unknown catalog operation.");
  const data = await invoke(action, input, options.signal);
  await resolvePhotos(data);
  if (options.signal?.aborted) throw options.signal.reason;
  return data;
}
