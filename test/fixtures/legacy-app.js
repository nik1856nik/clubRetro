// Regression fixture for the original synchronous SQLite contract. Production never imports it.
import express from 'express';
import { createApp } from '../../server/app.js';
import { openCatalog } from './sqlite-catalog.js';
import { imageTypes, maxPhotoBytes } from '../../src/data/catalog-format.js';
import { CatalogError } from '../../server/catalog-fields.js';
import { adminAuth, sameOrigin } from '../../server/admin-auth.js';

export function createLegacyApp(options) {
  const catalog = openCatalog(options.dataDirectory);
  const attempts = new Map();
  catalog.takeLoginAttempt = (ip, now, window) => {
    const prior = attempts.get(ip);
    const count = prior?.expires > now ? prior.count+1 : 1;
    attempts.set(ip, { count, expires: prior?.expires > now ? prior.expires : now+window });
    return count <= 5;
  };
  catalog.clearLoginAttempts = (ip) => attempts.delete(ip);
  const auth = adminAuth(options);
  const app = express();
  app.use((req, res, next) => { req.catalog = catalog; next(); });
  app.post('/api/admin/photos', sameOrigin, auth.requireAdmin, express.raw({ type: imageTypes, limit: maxPhotoBytes }), (req,res,next) => {
    try {
      if (!req.is(imageTypes)) throw new CatalogError('Upload one JPEG, PNG or WebP image.', 415);
      res.status(201).json({ url: catalog.upload(req.body, req.get('content-type')) });
    } catch (error) { next(error); }
  });
  app.get('/uploads/:filename', (req,res,next) => { try { res.sendFile(catalog.photoFile(req.params.filename)); } catch (error) { next(error); } });
  app.get('/api/admin/photos/:filename', auth.requireAdmin, (req,res,next) => { try { res.sendFile(catalog.photoFile(req.params.filename,true)); } catch (error) { next(error); } });
  app.use(createApp({ ...options, catalog }).app);
  app.use((error,req,res,next) => res.status(error.status || 500).json({ error: error.message }));
  return { app, close: catalog.close };
}
