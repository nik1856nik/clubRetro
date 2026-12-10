import express from 'express';
import { jerseyWhatsAppLink } from '../src/data/catalog-format.js';
import { adminAuth, sameOrigin } from './admin-auth.js';
import { CatalogError } from './catalog-fields.js';

export function createApp({ catalog, connectCatalog, username = '', password = '', secureCookies = false,
  whatsappBusinessNumber = '', trustedClientIp } = {}) {
  if (!catalog && !connectCatalog) throw new Error('A catalog connection factory is required.');
  const auth = adminAuth({ username, password, secureCookies });
  const app = express();
  app.disable('x-powered-by');
  app.use(async (req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Cache-Control', 'no-store');
    if (trustedClientIp) req.trustedClientIp = trustedClientIp;
    if (catalog) req.catalog = catalog;
    else {
      const connection = await connectCatalog();
      req.catalog = connection.catalog;
      let closed = false;
      const close = () => { if (!closed) { closed = true; connection.close(); } };
      res.once('finish', close);
      res.once('close', close);
    }
    next();
  });
  app.get('/api/catalog', async (req, res) => {
    // One client per request: sequential reads avoid concurrent transactions on it.
    res.json({ products: await req.catalog.list(), filters: await req.catalog.filters(),
      footer: await req.catalog.footer(), banner: await req.catalog.activeBanner(),
      whatsappBusinessNumber: jerseyWhatsAppLink(whatsappBusinessNumber, '') ? whatsappBusinessNumber : null });
  });
  app.get('/uploads/:filename', async (req, res) => res.redirect(302, await req.catalog.photoUrl(req.params.filename)));
  const admin = express.Router();
  const json = express.json({ limit: '24kb' });
  admin.use(sameOrigin);
  admin.get('/session', async (req, res) => res.json({ authenticated: await auth.isAuthenticated(req), configured: auth.configured }));
  admin.post('/login', json, auth.login);
  admin.use(auth.requireAdmin);
  admin.post('/logout', auth.logout);
  admin.put('/footer', json, async (req, res) => res.json(await req.catalog.saveFooter(req.body)));
  admin.put('/banner', json, async (req, res) => res.json(await req.catalog.saveBanner(req.body)));
  admin.delete('/banner', async (req, res) => { await req.catalog.removeBanner(); res.sendStatus(204); });
  admin.get('/catalog', async (req, res) => res.json({ products: await req.catalog.listForAdmin(),
    filters: await req.catalog.filtersForAdmin(), footer: await req.catalog.footer(), ...await req.catalog.bannerForAdmin() }));
  admin.post('/filters', json, async (req, res) => res.status(201).json(await req.catalog.saveFilter(req.body)));
  admin.put('/filters/:id', json, async (req, res) => res.json(await req.catalog.saveFilter(req.body, req.params.id)));
  admin.post('/catalog', json, async (req, res) => res.status(201).json(await req.catalog.save(req.body)));
  admin.put('/catalog/:slug', json, async (req, res) => res.json(await req.catalog.save(req.body, req.params.slug)));
  admin.delete('/catalog/:slug', async (req, res) => { await req.catalog.removeJersey(req.params.slug); res.sendStatus(204); });
  admin.post('/catalog/:slug/unpublish', async (req, res) => res.json(await req.catalog.unpublish(req.params.slug)));
  admin.post('/photos/sign', json, async (req, res) => res.status(201).json(await req.catalog.signUpload(req.body, req.adminSession)));
  admin.post('/photos/complete', json, async (req, res) => res.status(201).json(await req.catalog.completeUpload(req.body?.uploadId, req.adminSession)));
  admin.get('/photos/:filename', async (req, res) => res.redirect(302, await req.catalog.photoUrl(req.params.filename, true)));
  app.use('/api/admin', admin);
  app.use((req, res) => res.status(404).json({ error: 'Not found.' }));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.type === 'entity.too.large') return res.status(413).json({ error: 'The request is too large.' });
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
    if (error instanceof CatalogError) return res.status(error.status).json({ error: error.message });
    console.error('Catalog request failed:', error.code || error.name);
    res.status(500).json({ error: 'The catalog could not process that request.' });
  });
  return { app, close: () => catalog?.close?.() };
}
