export async function requestJSON(path, options = {}) {
  const response = await fetch(path, options);
  if (response.status === 204) return null;
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload) {
    const error = new Error(payload?.error || 'The catalog server could not be reached.');
    error.status = response.status;
    throw error;
  }
  return payload;
}
