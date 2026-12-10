import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { withDatabase } from './db.js';

export async function migrate(db) {
  await db.query('BEGIN');
  try {
    await db.query('SELECT pg_advisory_xact_lock(734922)');
    await db.query('CREATE SCHEMA IF NOT EXISTS club_retro');
    await db.query('REVOKE ALL ON SCHEMA club_retro FROM PUBLIC');
    await db.query('CREATE TABLE IF NOT EXISTS club_retro.schema_migrations(name text PRIMARY KEY, checksum text NOT NULL)');
    const directory = new URL('../migrations/', import.meta.url);
    for (const name of (await readdir(directory)).filter((name) => name.endsWith('.sql')).sort()) {
      const sql = await readFile(new URL(name, directory), 'utf8');
      const checksum = createHash('sha256').update(sql).digest('hex');
      const prior = (await db.query('SELECT checksum FROM club_retro.schema_migrations WHERE name=$1', [name])).rows[0];
      if (prior) {
        if (prior.checksum !== checksum) throw new Error(`Applied migration changed: ${name}`);
        continue;
      }
      await db.query(sql);
      await db.query('INSERT INTO club_retro.schema_migrations VALUES ($1,$2)', [name, checksum]);
      console.log(`Applied ${name}`);
    }
    await db.query('COMMIT');
  } catch (error) { await db.query('ROLLBACK'); throw error; }
}
if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file:').href) await withDatabase(migrate);
