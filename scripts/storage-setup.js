import { createClient } from '@supabase/supabase-js';

const client = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'catalog-images';
const options = { public: false, fileSizeLimit: 5242880, allowedMimeTypes: ['image/jpeg','image/png','image/webp'] };
const current = await client.storage.getBucket(bucket);
const result = current.data ? await client.storage.updateBucket(bucket, options) : await client.storage.createBucket(bucket, options);
if (result.error) throw result.error;
console.log(`Private bucket configured: ${bucket}`);
