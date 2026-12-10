export const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, '');
export const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const configured = Boolean(supabaseUrl && publishableKey);

// Public reads deliberately use anonymous access, independently of owner login.
export async function publicRequest(path, body, signal) {
  if (!configured) throw new Error('Configure the Supabase project URL and publishable key.');
  const response = await fetch(`${supabaseUrl}${path}`, {
    method: 'POST',
    headers: { apikey: publishableKey, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) throw new Error('Supabase could not load the catalog.');
  return response.json();
}
