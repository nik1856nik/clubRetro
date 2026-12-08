import { createApp } from './app.js';

const port = Number(process.env.PORT || 3001);
const host = process.env.HOST || '127.0.0.1';
const { app, close } = createApp({
  dataDirectory: process.env.DATA_DIR,
  username: process.env.ADMIN_USERNAME,
  password: process.env.ADMIN_PASSWORD,
  secureCookies: process.env.ADMIN_SECURE_COOKIES === 'true',
  whatsappBusinessNumber: process.env.WHATSAPP_BUSINESS_NUMBER,
});

const server = app.listen(port, host, (error) => {
  if (error) {
    console.error(`Could not start Club Retro at ${host}:${port}: ${error.message}`);
    close();
    process.exitCode = 1;
    return;
  }
  console.log(`Club Retro at http://${host}:${server.address().port}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => close()));
}
