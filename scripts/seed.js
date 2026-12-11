import { seeds } from '../supabase/functions/_shared/catalog-fields.js';
import { withDatabase } from './db.js';

export async function seed(db) {
  await db.query('BEGIN');
  try {
    await db.query('SELECT pg_advisory_xact_lock(734921)');
    for (const [slug, product] of seeds) {
      const details = { name: product.name, team: product.team, season: '', edition: product.edition ?? '',
        description: product.description ?? '', pricePaise: null, availability: '', sizes: product.sizes,
        gallery: Object.values(product.photos), cover: product.photos.catalog, published: true };
      await db.query(`INSERT INTO club_retro.jerseys(slug,published,details)
        SELECT $1,true,$2 WHERE NOT EXISTS(SELECT 1 FROM club_retro.removed_jerseys WHERE slug=$1)
        ON CONFLICT(slug) DO NOTHING`, [slug, JSON.stringify(details)]);
    }
    await db.query('COMMIT');
  } catch (error) { await db.query('ROLLBACK'); throw error; }
}
if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file:').href) await withDatabase(seed);
