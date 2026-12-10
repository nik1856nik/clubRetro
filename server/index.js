import express from 'express';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { createApp } from './app.js';
import { connectCatalog } from './database.js';
import { createStorage } from './storage.js';

const storage = createStorage({ url: process.env.SUPABASE_URL, secretKey: process.env.SUPABASE_SECRET_KEY,
  bucket: process.env.SUPABASE_STORAGE_BUCKET });
const { app: api } = createApp({
  connectCatalog: async () => {
    const connection = await connectCatalog(process.env.DATABASE_URL, storage);
    return { ...connection, close: () => connection.close().catch((error) => console.error('Database close failed:', error.code)) };
  },
  username: process.env.ADMIN_USERNAME, password: process.env.ADMIN_PASSWORD,
  secureCookies: process.env.ADMIN_SECURE_COOKIES === 'true',
  whatsappBusinessNumber: process.env.WHATSAPP_BUSINESS_NUMBER,
});
const app = express();
app.use((req, res, next) => /^\/(api|uploads)(\/|$)/.test(req.path) ? api(req, res, next) : next());
const build = resolve('dist');
if (existsSync(resolve(build, 'index.html'))) {
  app.use(express.static(build, { index: false }));
  app.get(/^(?!.*\.).*$/, (req, res) => res.sendFile(resolve(build, 'index.html')));
}
const port = Number(process.env.PORT || 3001);
const host = process.env.HOST || '0.0.0.0';
const server = app.listen(port, host, () => console.log(`Club Retro at http://${host}:${server.address().port}`));
for (const signal of ['SIGINT','SIGTERM']) process.once(signal, () => server.close());
