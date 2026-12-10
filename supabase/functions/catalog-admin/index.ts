import { createClient } from "npm:@supabase/supabase-js@2.120.0";
import { createAdminHandler } from "../_shared/admin-handler.js";

// verify_jwt=false in config.jsonc: every invocation explicitly verifies the user
// with Auth and checks the immutable owner allowlist before privileged calls.
const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
const secret =
  Deno.env.get("CATALOG_SUPABASE_SECRET_KEY") || secretKeys.default;
if (!secret) throw new Error("Configure CATALOG_SUPABASE_SECRET_KEY.");
const client = createClient(Deno.env.get("SUPABASE_URL")!, secret, {
  auth: { persistSession: false, autoRefreshToken: false },
});
Deno.serve(
  createAdminHandler({
    client,
    allowedOrigins: Deno.env.get("ALLOWED_ORIGINS") || "",
    bucket: "catalog-images",
    publicUrl:
      Deno.env.get("CATALOG_PUBLIC_URL") || Deno.env.get("SUPABASE_URL"),
  }),
);
