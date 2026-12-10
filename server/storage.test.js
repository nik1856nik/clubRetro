import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStorage } from './storage.js';

test('Supabase Storage SDK produces scoped upload/download URLs and never allows overwrite', async () => {
  const calls = [];
  const storage = createStorage({ url:'https://project.supabase.co', secretKey:'test-server-secret',
    fetch: async (url, options) => {
      const path = new URL(url).pathname;
      calls.push({path,options});
      if (options.method === 'POST' && path.includes('/upload/sign/')) return Response.json({url:'/object/upload/sign/catalog-images/example.webp?token=test'});
      if (options.method === 'POST' && path.includes('/object/sign/')) return Response.json({signedURL:'/object/sign/catalog-images/example.webp?token=test'});
      if (options.method === 'GET') return new Response(new Uint8Array([1,2,3]));
      return Response.json({Key:'catalog-images/example.webp'});
    },
  });
  assert.match(await storage.signUpload('example.webp'),/^https:\/\/project.supabase.co\/storage\/v1\/object\/upload\/sign\/catalog-images\/example.webp\?token=test$/);
  assert.match(await storage.signDownload('example.webp'),/\/object\/sign\/catalog-images\/example.webp/);
  assert.deepEqual(await storage.download('example.webp'),Buffer.from([1,2,3]));
  await storage.put('example.webp',Buffer.from([1,2,3]),'image/webp');
  await storage.remove(['example.webp']);
  assert.equal(calls[0].options.headers['x-upsert'], undefined);
  assert.equal(JSON.parse(calls[1].options.body).expiresIn,300);
  const upload = calls.find(({options})=>new Headers(options.headers).get('content-type')==='image/webp');
  assert.equal(new Headers(upload.options.headers).get('x-upsert'),'false');
});

test('Storage errors retain their cause and do not return broken URLs', async () => {
  const storage = createStorage({url:'https://project.supabase.co',secretKey:'test-server-secret',
    fetch: async ()=>Response.json({message:'Storage unavailable',statusCode:'503'},{status:503}),
  });
  await assert.rejects(storage.signDownload('example.webp'), (error)=>error.message==='Storage operation failed.' && Boolean(error.cause));
});
