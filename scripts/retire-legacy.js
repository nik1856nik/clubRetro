import { withDatabase } from "./db.js";
await withDatabase(async (db) => {
  await db.query("BEGIN");
  try {
    if (
      (await db.query("SELECT 1 FROM pg_roles WHERE rolname='club_retro_app'"))
        .rowCount
    ) {
      await db.query(
        "REVOKE ALL ON ALL TABLES IN SCHEMA club_retro FROM club_retro_app",
      );
      await db.query(
        "REVOKE ALL ON ALL SEQUENCES IN SCHEMA club_retro FROM club_retro_app",
      );
      await db.query("REVOKE ALL ON SCHEMA club_retro FROM club_retro_app");
      await db.query("ALTER ROLE club_retro_app NOLOGIN");
    }
    await db.query("DELETE FROM club_retro.sessions");
    await db.query("DELETE FROM club_retro.login_attempts");
    await db.query("COMMIT");
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  }
  console.log("Legacy runtime credentials and custom sessions retired.");
});
