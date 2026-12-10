import { AsyncLocalStorage } from 'node:async_hooks';
import { createServer } from 'node:http';
import { httpServerHandler } from 'cloudflare:node';
import { createApp } from './app.js';
import { connectCatalog } from './database.js';
import { createStorage } from './storage.js';

const requests = new AsyncLocalStorage();
createServer((req, res) => {
  const { env, ctx, clientIp } = requests.getStore();
  const { app } = createApp({
    username: env.ADMIN_USERNAME, password: env.ADMIN_PASSWORD,
    secureCookies: env.ADMIN_SECURE_COOKIES !== 'false',
    whatsappBusinessNumber: env.WHATSAPP_BUSINESS_NUMBER,
    trustedClientIp: clientIp,
    connectCatalog: async () => {
      const storage = createStorage({ url: env.SUPABASE_URL, secretKey: env.SUPABASE_SECRET_KEY,
        bucket: env.SUPABASE_STORAGE_BUCKET });
      const connection = await connectCatalog(env.HYPERDRIVE?.connectionString, storage);
      return { catalog: connection.catalog, close: () => ctx.waitUntil(connection.close()) };
    },
  });
  app(req, res);
}).listen(3000);
const handler = httpServerHandler({ port: 3000 });
export default {
  fetch(request, env, ctx) {
    const path = new URL(request.url).pathname;
    if (!/^\/(api|uploads)(\/|$)/.test(path)) return env.ASSETS.fetch(request);
    return requests.run({ env, ctx, clientIp: request.headers.get('CF-Connecting-IP') || 'unknown' },
      () => handler.fetch(request, env, ctx));
  },
};
