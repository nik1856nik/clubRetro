import pg from 'pg';
import { openCatalog } from './catalog.js';

export async function connectCatalog(connectionString, storage) {
  if (!connectionString) throw new Error('DATABASE_URL or the HYPERDRIVE binding is required.');
  const db = new pg.Client({ connectionString, connectionTimeoutMillis: 10000, query_timeout: 15000 });
  try { await db.connect(); }
  catch (error) { await db.end().catch(() => {}); throw error; }
  return { catalog: openCatalog(db, storage), close: () => db.end() };
}
