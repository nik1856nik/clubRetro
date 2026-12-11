import { spawn, execFileSync } from 'node:child_process';
import { openSync, closeSync } from 'node:fs';
import { mkdir, readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { createClient } from '@supabase/supabase-js';
import { migrate } from './migrate.js';
import { seed } from './seed.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const local = join(root, '.local');
const children = new Set();
let temporary;
let closing = false;
function start(name, args, env = {}, log) {
  const logFile = log ? openSync(join(local, log), 'w', 0o600) : null;
  const child = spawn(join(root, 'node_modules', '.bin', name), args, {
    cwd: root, env: { ...process.env, ...env }, detached: true,
    stdio: log ? ['ignore', logFile, logFile] : 'inherit',
  });
  children.add(child);
  if (logFile !== null) closeSync(logFile);
  const done = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => {
      children.delete(child);
      if (code === 0 || closing) resolve();
      else reject(new Error(`${name} exited (${code}).${log ? ` See .local/${log}` : ''}`));
    });
  });
  // Long-running services are also checked while waiting for readiness.
  done.catch(() => {});
  return { child, done };
}
async function run(name, args, env, log) { await start(name, args, env, log).done; }
async function available(url, options) {
  try { return (await fetch(url, { ...options, signal: AbortSignal.timeout(1500) })).ok; }
  catch { return false; }
}
async function ready(url, service, options) {
  for (let i = 0; i < 90; i++) {
    if (await available(url, options)) return;
    if (service.child.exitCode !== null || closing) {
      await service.done;
      throw new Error('Local service stopped before becoming ready.');
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Local service did not become ready: ${url}`);
}
async function close() {
  closing = true;
  for (const child of children) {
    try { process.kill(-child.pid, 'SIGTERM'); } catch {}
  }
  if (temporary) await rm(temporary, { recursive: true, force: true });
}
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
  void close().finally(() => process.exit(0));
});
try {
  await mkdir(local, { recursive: true, mode: 0o700 });
  if (await available('http://localhost:5173')) throw new Error('Port 5173 is already serving a website. Stop it before running npm run local.');
  console.log('Starting local Supabase (Docker must be running)… Logs: .local/supabase-start.log');
  await run('supabase', ['start'], {}, 'supabase-start.log');
  const config = JSON.parse((await readFile(join(root, 'supabase/config.jsonc'), 'utf8')).replace(/^\s*\/\/.*$/gm, ''));
  // The CLI keeps an already-running stack unchanged after Studio is enabled.
  if (config.studio?.enabled && !await available(`http://localhost:${config.studio.port || 54323}`)) {
    console.log('Restarting the local stack to activate Studio; saved data is preserved…');
    await run('supabase', ['stop'], {}, 'supabase-stop.log');
    await run('supabase', ['start'], {}, 'supabase-start.log');
  }
  const output = execFileSync(join(root, 'node_modules/.bin/supabase'), ['status', '-o', 'env'], {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
  });
  const settings = Object.fromEntries([...output.matchAll(/^([A-Z_]+)="(.*)"$/gm)].map(([, key, value]) => [key, value]));
  const url = settings.API_URL;
  if (url !== 'http://127.0.0.1:54321' || new URL(settings.DB_URL).hostname !== '127.0.0.1') {
    throw new Error('This command only supports the repository’s local Supabase stack.');
  }
  const secret = settings.SECRET_KEY;
  const publicKey = settings.PUBLISHABLE_KEY;
  if (!secret || !publicKey) throw new Error('Local Supabase did not provide its API keys.');
  const client = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
  const db = new pg.Client({ connectionString: settings.DB_URL });
  await db.connect();
  let owner;
  try {
    console.log('Checking local schema, sample products, Storage, and owner account…');
    await migrate(db); // Initializes fresh databases; never imports SQLite or resets data.
    await seed(db); // Existing edits and recorded removals are preserved.
    const bucket = await client.storage.getBucket('catalog-images');
    const options = { public: false, fileSizeLimit: 5242880, allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'] };
    const storage = bucket.data ? await client.storage.updateBucket('catalog-images', options) : await client.storage.createBucket('catalog-images', options);
    if (storage.error) throw storage.error;
    const ownerFile = join(local, 'owner.json');
    try { owner = JSON.parse(await readFile(ownerFile, 'utf8')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (!owner) owner = { email: `local-${randomBytes(4).toString('hex')}@clubretro.test`, password: randomBytes(18).toString('base64url') };
    const existing = owner.id ? await client.auth.admin.getUserById(owner.id) : null;
    if (!existing?.data?.user) {
      const created = await client.auth.admin.createUser({ email: owner.email, password: owner.password, email_confirm: true });
      if (created.error) throw created.error;
      owner.id = created.data.user.id;
      await writeFile(ownerFile, JSON.stringify(owner, null, 2) + '\n', { mode: 0o600 });
    }
    await db.query('INSERT INTO club_retro.owner_users(user_id) VALUES($1) ON CONFLICT DO NOTHING', [owner.id]);
  } finally { await db.end(); }
  temporary = await mkdtemp(join(tmpdir(), 'clubretro-local-'));
  const functionEnv = join(temporary, 'function.env');
  await writeFile(functionEnv, `CATALOG_SUPABASE_SECRET_KEY=${secret}\nCATALOG_PUBLIC_URL=${url}\nALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173\n`, { mode: 0o600 });
  const edge = start('supabase', ['functions', 'serve', 'catalog-admin', '--env-file', functionEnv], {}, 'edge.log');
  await ready(`${url}/functions/v1/catalog-admin`, edge, { method: 'OPTIONS', headers: { Origin: 'http://localhost:5173' } });
  console.log('Building the frontend with local public keys…');
  await run('vite', ['build'], { VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: publicKey });
  const site = start('wrangler', ['dev', '--local', '--port', '5173'], {}, 'site.log');
  await ready('http://localhost:5173', site);
  console.log(`\nWebsite: http://localhost:5173\nEditor:  http://localhost:5173/admin\n${config.studio?.enabled ? `Studio:  http://localhost:${config.studio.port || 54323}\n` : ''}\nLocal test login only:\nEmail: ${owner.email}\nPassword: ${owner.password}\n\nCredentials are saved in ignored .local/owner.json.\nCtrl+C stops the website/function. Stop Docker services with npx supabase stop.\n`);
  await Promise.race([edge.done, site.done]);
} catch (error) {
  console.error(`Local setup failed: ${error.message}`);
  process.exitCode = 1;
} finally { await close(); }
