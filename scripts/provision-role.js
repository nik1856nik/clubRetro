import pg from 'pg';
import { withDatabase } from './db.js';

const password = process.env.APP_DATABASE_PASSWORD;
if (!password || password.length < 20) throw new Error('Set APP_DATABASE_PASSWORD to a unique password of at least 20 characters.');
await withDatabase(async (db) => {
  await db.query('BEGIN');
  try {
    const exists = (await db.query("SELECT 1 FROM pg_roles WHERE rolname='club_retro_app'")).rowCount;
    if (!exists) await db.query('CREATE ROLE club_retro_app LOGIN');
    await db.query(`ALTER ROLE club_retro_app PASSWORD ${pg.escapeLiteral(password)}`);
    await db.query('GRANT USAGE ON SCHEMA club_retro TO club_retro_app');
    for (const table of ['jerseys','removed_jerseys','photos','sessions','homepage_footer','homepage_banner','store_filters','login_attempts','pending_uploads']) {
      await db.query(`GRANT SELECT,INSERT,UPDATE,DELETE ON club_retro.${table} TO club_retro_app`);
    }
    await db.query('GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA club_retro TO club_retro_app');
    await db.query('COMMIT');
  } catch(error) { await db.query('ROLLBACK'); throw error; }
  console.log('Provisioned club_retro_app. Its password was not printed.');
});
