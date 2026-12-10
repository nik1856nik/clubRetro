import pg from 'pg';

export async function withDatabase(action) {
  const connectionString = process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL;
  if (!connectionString) throw new Error('Set MIGRATION_DATABASE_URL (schema owner) or DATABASE_URL.');
  const db = new pg.Client({ connectionString });
  await db.connect();
  try { return await action(db); } finally { await db.end(); }
}
