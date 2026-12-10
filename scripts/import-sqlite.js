import { DatabaseSync } from 'node:sqlite';
import { readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { withDatabase } from './db.js';
import { createStorage } from './storage.js';
import { bundledPhotos, seeds, imageExtension, productFields, featuredFields, footerFields, bannerFields, bannerFromRow } from '../supabase/functions/_shared/catalog-fields.js';

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
export async function readSnapshot(directory) {
  const db = new DatabaseSync(join(directory, 'catalog.sqlite'), { readOnly: true });
  let snapshot;
  try {
    snapshot = {
      jerseys: db.prepare('SELECT slug,published,details FROM jerseys ORDER BY rowid').all().map((row, i) => ({
        slug: row.slug, position: i+1, published: Boolean(row.published), details: JSON.parse(row.details),
      })),
      removed_jerseys: db.prepare('SELECT slug FROM removed_jerseys ORDER BY slug').all(),
      photos: db.prepare('SELECT filename FROM photos ORDER BY filename').all(),
      store_filters: db.prepare('SELECT id,name,name_key FROM store_filters ORDER BY id').all(),
      homepage_footer: db.prepare('SELECT id,details FROM homepage_footer').all().map((row) => ({ ...row, details: JSON.parse(row.details) })),
      homepage_banner: db.prepare('SELECT id,details FROM homepage_banner').all().map((row) => ({ ...row, details: JSON.parse(row.details) })),
    };
  } finally { db.close(); }
  // node:sqlite rows have a null prototype; normalize them to JSON records for comparison.
  snapshot = JSON.parse(JSON.stringify(snapshot));
  const knownPhotos = new Set(snapshot.photos.map(({ filename }) => `/uploads/${filename}`));
  const filters = new Map(snapshot.store_filters.map((row) => [row.id,row]));
  const publications = new Map(snapshot.jerseys.map((row) => [row.slug,row]));
  for (const row of snapshot.jerseys) {
    const value = row.details;
    if (row.published !== value.published) throw new Error(`Publication mismatch: ${row.slug}`);
    if (snapshot.removed_jerseys.some((removed) => removed.slug === row.slug)) throw new Error(`Reserved slug is in use: ${row.slug}`);
    if (value.pricePaise != null && (!Number.isSafeInteger(value.pricePaise) || value.pricePaise < 0)) throw new Error(`Invalid price: ${row.slug}`);
    productFields({ ...value, price: value.pricePaise == null ? '' : (value.pricePaise / 100).toFixed(2) },
      (photo) => bundledPhotos.has(photo) || knownPhotos.has(photo));
    featuredFields(value, value.gallery, value, seeds.get(row.slug));
    if ((value.filterIds ?? []).some((id) => !filters.has(id))) throw new Error(`Unknown filter in ${row.slug}`);
  }
  for (const row of snapshot.homepage_footer) footerFields(row.details);
  for (const row of snapshot.homepage_banner) bannerFields(row.details, (photo) => knownPhotos.has(photo), publications, filters, bannerFromRow(row));
  const files = [];
  for (const { filename } of snapshot.photos) {
    if (!/^[a-zA-Z0-9_-]+\.(jpeg|png|webp)$/.test(filename)) throw new Error('Unsafe uploaded filename in source catalog.');
    const bytes = await readFile(join(directory, 'uploads', filename));
    if (!bytes.length || bytes.length > 5242880 || imageExtension(bytes) !== filename.split('.').at(-1)) throw new Error(`Invalid source image: ${filename}`);
    files.push({ filename, bytes, checksum: hash(bytes) });
  }
  return { snapshot, files };
}
export async function importSnapshot(db, storage, { snapshot, files }) {
  const tables = Object.keys(snapshot);
  await db.query('BEGIN');
  try {
    await db.query('SELECT pg_advisory_xact_lock(734921)');
    if ((await db.query("SELECT 1 FROM club_retro.imports WHERE name='sqlite-v1'")).rowCount) throw new Error('SQLite import already completed; refusing to overwrite data.');
    for (const table of tables) {
      if ((await db.query(`SELECT 1 FROM club_retro.${table} LIMIT 1`)).rowCount) throw new Error(`Target ${table} is not empty. Import before seeding or editing.`);
    }
    for (const file of files) {
      const mime = `image/${file.filename.split('.').at(-1)}`;
      try { await storage.put(file.filename, file.bytes, mime); }
      catch (error) {
        // Permit a safe retry after a prior partial import, never overwrite existing objects.
        const existing = await storage.download(file.filename);
        if (hash(existing) !== file.checksum) throw new Error(`Storage object conflict: ${file.filename}`, { cause: error });
      }
      if (hash(await storage.download(file.filename)) !== file.checksum) throw new Error(`Photo verification failed: ${file.filename}`);
    }
    for (const table of tables) {
      for (const row of snapshot[table]) {
        const keys = Object.keys(row);
        await db.query(`INSERT INTO club_retro.${table}(${keys.join(',')}) VALUES (${keys.map((_,i) => `$${i+1}`).join(',')})`,
          keys.map((key) => key === 'details' ? JSON.stringify(row[key]) : row[key]));
      }
      const actual = (await db.query(`SELECT * FROM club_retro.${table}`)).rows;
      const sort = (values) => values.toSorted((a,b) => JSON.stringify(a.slug ?? a.filename ?? a.id).localeCompare(JSON.stringify(b.slug ?? b.filename ?? b.id)));
      if (!isDeepStrictEqual(sort(actual), sort(snapshot[table]))) throw new Error(`Record verification failed: ${table}`);
    }
    for (const [table, column] of [['jerseys','position'],['store_filters','id']]) {
      await db.query(`SELECT setval(pg_get_serial_sequence('club_retro.${table}','${column}'),
        COALESCE((SELECT max(${column}) FROM club_retro.${table}),1), EXISTS(SELECT 1 FROM club_retro.${table}))`);
    }
    await db.query('DELETE FROM club_retro.sessions');
    const report = { counts: Object.fromEntries(tables.map((table) => [table,snapshot[table].length])),
      photos: files.map(({ filename, checksum }) => ({ filename, checksum })) };
    await db.query("INSERT INTO club_retro.imports(name,report) VALUES ('sqlite-v1',$1)", [JSON.stringify(report)]);
    await db.query('COMMIT');
    return report;
  } catch (error) { await db.query('ROLLBACK'); throw error; }
}
if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file:').href) {
  const source = await readSnapshot(resolve(process.env.DATA_DIR || './data'));
  if (process.argv.includes('--check')) {
    console.log(JSON.stringify({ counts: Object.fromEntries(Object.entries(source.snapshot).map(([key, rows]) => [key, rows.length])), photos: source.files.length }, null, 2));
  } else {
    const storage = createStorage({ url: process.env.SUPABASE_URL, secretKey: process.env.SUPABASE_SECRET_KEY, bucket: process.env.SUPABASE_STORAGE_BUCKET });
    console.log(JSON.stringify(await withDatabase((db) => importSnapshot(db, storage, source)), null, 2));
  }
}
