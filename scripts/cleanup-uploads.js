import { withDatabase } from './db.js';
import { createStorage } from '../server/storage.js';

const storage = createStorage({ url: process.env.SUPABASE_URL, secretKey: process.env.SUPABASE_SECRET_KEY,
  bucket: process.env.SUPABASE_STORAGE_BUCKET });
await withDatabase(async (db) => {
  // Signed upload URLs expire after two hours; wait 24h so no active URL can recreate the object.
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  const rows = (await db.query('SELECT id,filename,completed FROM club_retro.pending_uploads WHERE created<$1', [cutoff])).rows;
  for (const row of rows) {
    if (!row.completed) await storage.remove([row.filename]);
    await db.query('DELETE FROM club_retro.pending_uploads WHERE id=$1', [row.id]);
  }
  await db.query('DELETE FROM club_retro.sessions WHERE expires<$1', [Date.now()]);
  await db.query('DELETE FROM club_retro.login_attempts WHERE expires<$1', [Date.now()]);
  console.log(`Cleaned ${rows.length} expired upload records.`);
});
