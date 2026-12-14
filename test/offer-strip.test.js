import { test } from 'node:test';
import assert from 'node:assert/strict';
import { offerStripFields } from '../supabase/functions/_shared/catalog-fields.js';
import { defaultOfferStrip, offerStripLink } from '../src/data/offer-strip.js';
import { createAdminHandler } from '../supabase/functions/_shared/admin-handler.js';

test('offer copy starts disabled, retains hidden text, and validates optional links', () => {
  assert.equal(defaultOfferStrip.enabled, false);
  assert.deepEqual(offerStripFields(defaultOfferStrip), defaultOfferStrip);
  const saved = offerStripFields({ ...defaultOfferStrip, enabled: true, message: ' New drop ' });
  assert.equal(saved.message, 'New drop');
  assert.equal(offerStripFields({ ...saved, enabled: false }).message, 'New drop');
  assert.equal(offerStripFields({ ...saved, linkText: '', linkUrl: '' }).linkUrl, '');
  assert.throws(() => offerStripFields({ ...saved, message: '' }), /Offer message/);
  assert.throws(() => offerStripFields({ ...saved, enabled: 'true' }), /whether to show/);
  assert.throws(() => offerStripFields({ ...saved, message: 'a'.repeat(241) }), /240/);
  assert.throws(() => offerStripFields({ ...saved, linkText: '' }), /both link text/);
  for (const linkUrl of ['javascript:alert(1)', 'data:text/html,test', '//foreign.example', '/\\foreign.example', 'https://user:pass@example.com', '/\n/foreign.example']) {
    assert.equal(offerStripLink(linkUrl), null);
    assert.throws(() => offerStripFields({ ...saved, linkUrl }), /HTTP or HTTPS/);
  }
  for (const linkUrl of ['/store', '/store?filter=classics#jerseys', 'https://example.com/sale']) {
    assert.equal(offerStripFields({ ...saved, linkUrl }).linkUrl, linkUrl);
  }
});

test('offer saves use the owner-checked backend and reject invalid copy before writing', async () => {
  let writes = 0;
  const handler = createAdminHandler({
    allowedOrigins: 'http://localhost:5173',
    client: {
      auth: { getUser: async (token) => ({ data: { user: token === 'owner' ? { id: 'owner-id' } : null } }) },
      storage: { from: () => ({}) },
      rpc: async (name, params) => {
        if (name === 'catalog_snapshot') return { data: {} };
        assert.equal(name, 'catalog_save_offer_strip');
        assert.equal(params.actor, 'owner-id');
        writes++;
        return { data: params.payload };
      },
    },
  });
  const request = (payload, token = 'owner') => handler(new Request('http://localhost/admin', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action: 'save_offer_strip', payload }),
  }));
  assert.equal((await request(defaultOfferStrip, 'invalid')).status, 401);
  assert.equal((await request({ ...defaultOfferStrip, linkUrl: 'javascript:alert(1)' })).status, 400);
  assert.equal(writes, 0);
  const response = await request(defaultOfferStrip);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), defaultOfferStrip);
  assert.equal(writes, 1);
});
