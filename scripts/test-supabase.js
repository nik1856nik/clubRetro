import { execFileSync, spawn } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Use only the local CLI stack, never arbitrary hosted credentials from .env.
const output = execFileSync("npx", ["supabase", "status", "-o", "env"], {
  encoding: "utf8",
  stdio: ["ignore", "pipe", "pipe"],
});
const settings = Object.fromEntries(
  [...output.matchAll(/^([A-Z_]+)="(.*)"$/gm)].map(([, key, value]) => [
    key,
    value,
  ]),
);
const url = settings.API_URL;
const publishable = settings.PUBLISHABLE_KEY || settings.ANON_KEY;
const secret = settings.SECRET_KEY || settings.SERVICE_ROLE_KEY;
if (!url?.startsWith("http://127.0.0.1:54321") || !secret || !publishable)
  throw new Error("Start the local Supabase stack first.");
const directory = await mkdtemp(join(tmpdir(), "clubretro-edge-"));
const envFile = join(directory, "function.env");
await writeFile(
  envFile,
  `CATALOG_SUPABASE_SECRET_KEY=${secret}\nALLOWED_ORIGINS=http://localhost:5173\nCATALOG_PUBLIC_URL=${url}\n`,
  { mode: 0o600 },
);
const edge = spawn(
  "npx",
  ["supabase", "functions", "serve", "catalog-admin", "--env-file", envFile],
  { stdio: ["ignore", "pipe", "pipe"], detached: true },
);
let logs = "";
edge.stdout.on("data", (chunk) => {
  logs += chunk;
});
edge.stderr.on("data", (chunk) => {
  logs += chunk;
});
try {
  let ready = false;
  for (let attempt = 0; attempt < 90; attempt++) {
    try {
      const r = await fetch(url + "/functions/v1/catalog-admin", {
        method: "OPTIONS",
        headers: { Origin: "http://localhost:5173" },
      });
      if (r.status === 204) {
        ready = true;
        break;
      }
    } catch {}
    if (edge.exitCode !== null) break;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  if (!ready)
    throw new Error(
      "Local Edge Function failed to start. " +
        logs.replaceAll(secret, "[redacted]"),
    );
  const test = spawn(
    process.execPath,
    ["--test", "--test-reporter=spec", "test/supabase.integration.test.js"],
    {
      stdio: "inherit",
      env: {
        ...process.env,
        TEST_SUPABASE_URL: url,
        TEST_SUPABASE_KEY: publishable,
        TEST_SUPABASE_SECRET: secret,
        TEST_DATABASE_URL: settings.DB_URL,
      },
    },
  );
  process.exitCode = await new Promise((resolve) =>
    test.once("exit", (code) => resolve(code ?? 1)),
  );
} finally {
  try {
    process.kill(-edge.pid, "SIGTERM");
  } catch {}
  await rm(directory, { recursive: true, force: true });
}
