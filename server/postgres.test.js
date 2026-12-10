import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { migrate } from '../scripts/migrate.js';
import { seed } from '../scripts/seed.js';
import { importSnapshot, readSnapshot } from '../scripts/import-sqlite.js';
import { openCatalog } from './catalog.js';
import { createApp } from './app.js';
import { openCatalog as openSQLite } from '../test/fixtures/sqlite-catalog.js';
import { makeClient } from '../test/http-client.js';
import { defaultHomeBanner } from '../src/data/home-banner.js';

const connectionString = process.env.TEST_DATABASE_URL;
function memoryStorage() {
  const objects = new Map();
  return {
    objects,
    signUpload: async (filename) => `https://storage.example/upload/${filename}`,
    signDownload: async (filename) => `https://storage.example/download/${filename}?expires=300`,
    download: async (filename) => { if (!objects.has(filename)) throw new Error('Missing storage object'); return objects.get(filename); },
    remove: async (filenames) => filenames.forEach((filename) => objects.delete(filename)),
    put: async (filename, bytes) => { if (objects.has(filename)) throw new Error('Object exists'); objects.set(filename, bytes); },
  };
}

test('PostgreSQL migration, API, authentication, uploads, concurrency and import', { skip: !connectionString }, async (t) => {
  // TEST_DATABASE_URL must point at a disposable database: this suite drops its application schema.
  const db = new pg.Client({ connectionString });
  await db.connect();
  t.after(() => db.end());
  await db.query('DROP SCHEMA IF EXISTS club_retro CASCADE');
  await migrate(db);
  await migrate(db); // versioned migrations are repeatable
  await seed(db);
  await seed(db);
  const storage = memoryStorage();
  const catalog = openCatalog(db, storage);
  const settings = { username: 'owner', password: 'test-password', whatsappBusinessNumber: '919876543210' };
  let request = makeClient(createApp({ catalog, ...settings }).app);
  const initial = (await request('GET','/api/catalog')).json();
  assert.deepEqual(initial.products.map(({ slug }) => slug), ['barcelona','japan-sakura']);
  assert.equal(initial.banner, null);
  assert.equal((await request('POST','/api/admin/photos/sign',{ body: {type:'image/png',size:10} })).status,401);
  assert.equal((await request('GET','/api/missing')).status,404);
  const login = await request('POST','/api/admin/login',{body:{username:settings.username,password:settings.password}});
  assert.equal(login.status,200);
  const headers = { Cookie: login.headers.get('set-cookie').split(';')[0] };
  assert.match(login.headers.get('set-cookie'),/HttpOnly/);
  assert.equal((await request('GET','/api/admin/session',{headers})).json().authenticated,true);
  assert.equal((await request('PUT','/api/admin/footer',{headers:{...headers, Origin:'https://foreign.example'},body:{}})).status,403);
  const footer = { ...initial.footer, ownerName:'New owner', email:'owner@example.com' };
  assert.deepEqual((await request('PUT','/api/admin/footer',{headers,body:footer})).json(),footer);
  assert.equal((await request('POST','/api/admin/filters',{headers,body:{name:'Classic'}})).status,201);
  const filter = (await catalog.filtersForAdmin())[0];
  assert.equal((await request('POST','/api/admin/filters',{headers,body:{name:'CLASSIC'}})).status,409);
  assert.equal((await request('POST','/api/admin/photos/sign',{headers,body:{type:'image/webp',size:5242881}})).status,400);
  const cover = readFileSync(new URL('../public/images/barcelona-catalog.webp',import.meta.url));
  async function upload(bytes, type='image/webp') {
    const signed = await request('POST','/api/admin/photos/sign',{headers,body:{name:'photo.webp',type,size:bytes.length}});
    assert.equal(signed.status,201);
    const data = signed.json();
    storage.objects.set(data.signedUrl.split('/').at(-1),bytes);
    const completed = await request('POST','/api/admin/photos/complete',{headers,body:{uploadId:data.uploadId}});
    return { signed:data, completed };
  }
  const invalid = await upload(Buffer.from('bad image'));
  assert.equal(invalid.completed.status,415);
  assert.equal(storage.objects.size,0);
  const maxImage = Buffer.alloc(5242880);
  maxImage.set([0xff,0xd8,0xff]); maxImage.set([0xff,0xd9],maxImage.length-2);
  assert.equal((await upload(maxImage,'image/jpeg')).completed.status,201);
  const { signed, completed } = await upload(cover);
  assert.equal(completed.status,201);
  const photo = completed.json().url;
  assert.equal((await request('POST','/api/admin/photos/complete',{headers,body:{uploadId:signed.uploadId}})).json().url,photo);
  assert.equal((await request('GET',photo)).status,404);
  assert.equal((await request('GET',photo.replace('/uploads/','/api/admin/photos/'),{headers})).status,302);
  await assert.rejects(catalog.completeUpload(signed.uploadId,'another-session'), /Upload not found/);
  const product = { name:'New jersey', team:'Test FC', season:'2026', edition:'',description:'', price:'1234.56',
    sizes:['M'], gallery:[photo],cover:photo, published:false,filterIds:[filter.id],featured:false,
    sizeGuide:[{size:'M',chestWidthCm:50,lengthCm:70}] };
  const draft = (await request('POST','/api/admin/catalog',{headers,body:product})).json();
  assert.equal(draft.pricePaise,123456);
  assert.equal((await catalog.list()).length,2);
  await catalog.save({...product,published:true},draft.slug);
  assert.equal((await request('GET',photo)).status,302);
  assert.match((await request('GET',photo)).headers.get('location'),/expires=300/);
  assert.equal((await catalog.filters())[0].id,filter.id);
  const banner = { ...defaultHomeBanner,enabled:true,artworkUrl:photo,title:'Drop',jerseySlug:draft.slug };
  assert.deepEqual(await catalog.saveBanner(banner),banner);
  assert.equal((await catalog.activeBanner()).title,'Drop');
  await assert.rejects(catalog.save({...product,filterIds:[999]}),/existing Store filters/);
  // Separate clients reproduce overlapping requests rather than sharing a transaction client.
  const other = new pg.Client({connectionString});
  await other.connect();
  try {
    const created = await Promise.all([catalog.save(product),openCatalog(other,storage).save(product)]);
    assert.equal(new Set(created.map(({slug})=>slug)).size,2);
  } finally { await other.end(); }
  // Recreate API and verify DB-backed session and content survived.
  request = makeClient(createApp({catalog:openCatalog(db,storage),...settings}).app);
  assert.equal((await request('GET','/api/admin/session',{headers})).json().authenticated,true);
  assert.deepEqual((await request('GET','/api/catalog')).json().footer,footer);
  await catalog.unpublish(draft.slug);
  assert.equal(await catalog.activeBanner(),null);
  assert.equal((await request('GET',photo)).status,404);
  await catalog.removeJersey('barcelona');
  await seed(db);
  assert.ok(!(await catalog.listForAdmin()).some(({slug})=>slug==='barcelona'));
  await db.query('UPDATE club_retro.sessions SET expires=0');
  assert.equal((await request('GET','/api/admin/catalog',{headers})).status,401);
  for (let i=0;i<5;i++) assert.equal((await request('POST','/api/admin/login',{body:{username:'wrong',password:'wrong'}})).status,401);
  assert.equal((await request('POST','/api/admin/login',{body:{username:settings.username,password:settings.password}})).status,429);
  await db.query('UPDATE club_retro.login_attempts SET expires=0');
  const relogin = await request('POST','/api/admin/login',{body:{username:settings.username,password:settings.password}});
  const renewed = {Cookie:relogin.headers.get('set-cookie').split(';')[0]};
  assert.equal((await request('POST','/api/admin/logout',{headers:renewed})).status,204);
  assert.equal((await request('GET','/api/admin/catalog',{headers:renewed})).status,401);
  await db.query('DROP SCHEMA club_retro CASCADE');
  await migrate(db);
  const directory = await mkdtemp(join(tmpdir(),'clubretro-import-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const sqlite = openSQLite(directory);
  const path = sqlite.upload(cover,'image/webp');
  sqlite.save({...product,gallery:[path],cover:path,published:true,filterIds:[]});
  sqlite.removeJersey('barcelona');
  sqlite.saveFilter({name:'Imported'});
  sqlite.saveFooter(footer);
  sqlite.close();
  const snapshot = await readSnapshot(directory);
  const importedStorage = memoryStorage();
  const report = await importSnapshot(db,importedStorage,snapshot);
  assert.equal(report.counts.photos,1);
  assert.deepEqual(importedStorage.objects.get(path.split('/').at(-1)),cover);
  await assert.rejects(importSnapshot(db,importedStorage,snapshot),/already completed/);
  await seed(db);
  assert.deepEqual((await catalog.list()).map(({slug})=>slug),['japan-sakura','new-jersey']);
  assert.equal((await catalog.saveFilter({name:'Next'})).id,2);
});
