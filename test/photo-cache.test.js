import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPhotoCache } from '../src/data/photo-cache.js';

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

test('overlapping image requests share pending signatures and reuse fresh URLs', async () => {
  const batches = [];
  const first = deferred();
  const cache = createPhotoCache((refs) => {
    batches.push(refs);
    return batches.length === 1 ? first.promise : refs.map((ref) => `${ref}-signed`);
  });
  const a = cache.resolve(['a', 'b', 'a']);
  const b = cache.resolve(['b', 'c']);
  await Promise.resolve();
  assert.deepEqual(batches, [['a', 'b'], ['c']]);
  first.resolve(['a-signed', 'b-signed']);
  await Promise.all([a, b]);
  assert.equal(cache.get('c'), 'c-signed');
  assert.equal(await cache.resolve(['a', 'b', 'c']), false);
  assert.equal(batches.length, 2);
});

test('URLs renew before their five-minute validity ends', async () => {
  let time = 0;
  let calls = 0;
  const cache = createPhotoCache(async () => [`signed-${++calls}`], () => time);
  await cache.resolve(['a']);
  time = 179999;
  assert.equal(await cache.resolve(['a']), false);
  time = 240000;
  await cache.resolve(['a']);
  assert.equal(cache.get('a'), 'signed-2');
});

test('clearing identity discards stale responses without disturbing new requests', async () => {
  const old = deferred();
  const next = deferred();
  let calls = 0;
  const cache = createPhotoCache(() => ++calls === 1 ? old.promise : next.promise);
  const oldRequest = cache.resolve(['a']);
  await Promise.resolve();
  cache.clear();
  const newRequest = cache.resolve(['a']);
  old.resolve(['private-old']);
  assert.equal(await oldRequest, false);
  assert.equal(cache.get('a'), '');
  next.resolve(['public-new']);
  await newRequest;
  assert.equal(cache.get('a'), 'public-new');
});

test('failed signatures can be retried', async () => {
  let calls = 0;
  const cache = createPhotoCache(async () => {
    if (++calls === 1) throw new Error('offline');
    return ['signed'];
  });
  await assert.rejects(cache.resolve(['a']), /offline/);
  await cache.resolve(['a']);
  assert.equal(cache.get('a'), 'signed');
});

test('scheduled refresh renews still-cached URLs and shares concurrent renewal work', async () => {
  let calls = 0;
  const cache = createPhotoCache(async () => [`signed-${++calls}`]);
  await cache.resolve(['a']);
  await Promise.all([cache.resolve(['a'], true), cache.resolve(['a'], true)]);
  assert.equal(calls, 2);
  assert.equal(cache.get('a'), 'signed-2');
});
