import { createClient } from "@supabase/supabase-js";

export const configured = Boolean(
  import.meta.env.VITE_SUPABASE_URL &&
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
);
let client;
export function getSupabase() {
  if (!configured)
    throw new Error("Configure the Supabase project URL and publishable key.");
  return (client ??= createClient(
    import.meta.env.VITE_SUPABASE_URL,
    import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  ));
}
