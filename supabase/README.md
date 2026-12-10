# Supabase backend

`functions/catalog-admin` is the owner-only Edge Function. Shared validation, product presentation, and seed data live in `functions/_shared`; the frontend re-exports the public data helpers.

The root `migrations/` directory and `npm run db:migrate` remain the source of truth for schema migrations, including installations migrated before this backend change. Do not use `supabase db push` for these files.

See the repository README for Auth provisioning, secrets, deployment, local integration tests, and free-plan limits. Local CLI state and secret environment files are ignored.
