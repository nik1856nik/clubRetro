import express from 'express';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { imageTypes, jerseyWhatsAppLink, maxPhotoBytes } from '../src/data/catalog-format.js';
import { adminAuth, sameOrigin } from './admin-auth.js';
import { CatalogError, openCatalog } from './catalog.js';

export function createApp({
  dataDirectory = './data',
  staticDirectory = './dist',
  username = '',
  password = '',
  secureCookies = false,
  whatsappBusinessNumber = '',
} = {}) {
  const catalog = openCatalog(resolve(dataDirectory));
  const auth = adminAuth(catalog, { username, password, secureCookies });
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    next();
  });

  app.get('/api/catalog', (req, res) => {
    res.set('Cache-Control', 'no-store').json({
      products: catalog.list(),
      filters: catalog.filters(),
      footer: catalog.footer(),
      banner: catalog.activeBanner(),
      whatsappBusinessNumber: jerseyWhatsAppLink(whatsappBusinessNumber, '') ? whatsappBusinessNumber : null,
    });
  });

  app.get('/uploads/:filename', (req, res) => {
    res.set('Cache-Control', 'no-cache').sendFile(catalog.photoFile(req.params.filename));
  });

  const admin = express.Router();
  const json = express.json({ limit: '24kb' });
  admin.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  admin.use(sameOrigin);
  admin.get('/session', (req, res) => {
    res.json({ authenticated: auth.isAuthenticated(req), configured: auth.configured });
  });
  admin.post('/login', json, auth.login);

  admin.use(auth.requireAdmin);
  admin.post('/logout', auth.logout);
  admin.put('/footer', json, (req, res) => res.json(catalog.saveFooter(req.body)));
  admin.put('/banner', json, (req, res) => res.json(catalog.saveBanner(req.body)));
  admin.delete('/banner', (req, res) => {
    catalog.removeBanner();
    res.sendStatus(204);
  });
  admin.get('/catalog', (req, res) => res.json({
    products: catalog.listForAdmin(),
    filters: catalog.filtersForAdmin(),
    footer: catalog.footer(),
    ...catalog.bannerForAdmin(),
  }));
  admin.post('/filters', json, (req, res) => res.status(201).json(catalog.saveFilter(req.body)));
  admin.put('/filters/:id', json, (req, res) => res.json(catalog.saveFilter(req.body, req.params.id)));
  admin.post('/catalog', json, (req, res) => res.status(201).json(catalog.save(req.body)));
  admin.put('/catalog/:slug', json, (req, res) => res.json(catalog.save(req.body, req.params.slug)));
  admin.delete('/catalog/:slug', (req, res) => {
    catalog.removeJersey(req.params.slug);
    res.sendStatus(204);
  });
  admin.post('/catalog/:slug/unpublish', (req, res) => res.json(catalog.unpublish(req.params.slug)));
  admin.post('/photos', express.raw({
    type: imageTypes, limit: maxPhotoBytes, inflate: false,
  }), (req, res) => {
    if (!req.is(imageTypes)) throw new CatalogError('Upload one JPEG, PNG or WebP image.', 415);
    res.status(201).json({ url: catalog.upload(req.body, req.get('content-type').split(';')[0].toLowerCase()) });
  });
  admin.get('/photos/:filename', (req, res) => {
    res.set('Cache-Control', 'no-store').sendFile(catalog.photoFile(req.params.filename, true));
  });
  app.use('/api/admin', admin);

  app.use(['/api', '/uploads'], (req, res) => res.status(404).json({ error: 'Not found.' }));

  const build = resolve(staticDirectory);
  const index = resolve(build, 'index.html');
  if (existsSync(index)) {
    app.use('/admin', (req, res, next) => {
      res.set('X-Robots-Tag', 'noindex');
      next();
    });
    app.use(express.static(build, { index: false }));
    app.get(/^(?!.*\.).*$/, (req, res) => res.sendFile(index));
  }

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.type === 'entity.too.large') {
      return res.status(413).json({ error: req.is(imageTypes) ? 'Each photo must be 5 MB or smaller.' : 'The request is too large.' });
    }
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
    if (error instanceof CatalogError) return res.status(error.status).json({ error: error.message });
    if (error.status === 404) return res.status(404).json({ error: 'Not found.' });
    if (error.status === 415) return res.status(415).json({ error: 'Unsupported request encoding or type.' });
    console.error(error);
    res.status(500).json({ error: 'The catalog could not process that request.' });
  });

  return { app, close: catalog.close };
}
