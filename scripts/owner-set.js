import { withDatabase } from "./db.js";
const id = process.env.OWNER_USER_ID;
if (!id || !/^[a-f0-9-]{36}$/i.test(id))
  throw new Error(
    "Set OWNER_USER_ID to the confirmed Supabase Auth user UUID.",
  );
await withDatabase(async (db) => {
  await db.query("BEGIN");
  try {
    const user = (
      await db.query("SELECT email_confirmed_at FROM auth.users WHERE id=$1", [
        id,
      ])
    ).rows[0];
    if (!user?.email_confirmed_at)
      throw new Error("Create and confirm the owner in Supabase Auth first.");
    await db.query("DELETE FROM club_retro.owner_users WHERE user_id<>$1", [
      id,
    ]);
    await db.query(
      "INSERT INTO club_retro.owner_users(user_id) VALUES($1) ON CONFLICT DO NOTHING",
      [id],
    );
    await db.query("COMMIT");
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  }
  console.log("Owner allowlist updated.");
});
