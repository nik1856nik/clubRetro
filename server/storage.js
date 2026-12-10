import { createClient } from '@supabase/supabase-js';

export function createStorage({ url, secretKey, bucket = 'catalog-images', fetch: fetcher }) {
  if (!url || !secretKey) throw new Error('SUPABASE_URL and SUPABASE_SECRET_KEY are required.');
  const client = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false }, ...(fetcher ? { global: { fetch: fetcher } } : {}) });
  const files = client.storage.from(bucket);
  function checked(result) {
    if (result.error) throw new Error('Storage operation failed.', { cause: result.error });
    return result.data;
  }
  return {
    signUpload: async (filename) => checked(await files.createSignedUploadUrl(filename, { upsert: false })).signedUrl,
    signDownload: async (filename) => checked(await files.createSignedUrl(filename, 300)).signedUrl,
    download: async (filename) => Buffer.from(await checked(await files.download(filename)).arrayBuffer()),
    remove: async (filenames) => checked(await files.remove(filenames)),
    put: async (filename, bytes, contentType) => checked(await files.upload(filename, bytes, { contentType, upsert: false })),
  };
}
