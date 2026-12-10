import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { CatalogError } from './catalog-fields.js';

const cookieName = 'club_retro_admin';
const cookiePath = '/api/admin';
const sessionLifetime = 8 * 60 * 60 * 1000;
const attemptWindow = 15 * 60 * 1000;

function digest(value) {
  return createHash('sha256').update(value).digest();
}

export function adminAuth({ username, password, secureCookies }) {
  const configured = Boolean(username && password);
  const sessionNamespace = digest(`${username}\0${password}`).toString('hex');
  const sessionKey = (token) => digest(sessionNamespace + token).toString('hex');
  const cookieOptions = (req) => ({
    path: cookiePath,
    httpOnly: true,
    sameSite: 'strict',
    secure: secureCookies || req.secure,
  });

  function tokenFrom(req) {
    const cookies = (req.get('cookie') || '').split(';');
    const value = cookies.find((cookie) => cookie.trimStart().startsWith(`${cookieName}=`))?.trim().slice(cookieName.length + 1);
    return value && /^[a-f0-9]{64}$/.test(value) ? value : null;
  }

  async function isAuthenticated(req) {
    const token = tokenFrom(req);
    return configured && Boolean(token && await req.catalog.hasSession(sessionKey(token)));
  }

  return {
    configured,
    isAuthenticated,
    async requireAdmin(req, res, next) {
      if (!await isAuthenticated(req)) return next(new CatalogError('Sign in to manage the catalog.', 401));
      req.adminSession = sessionKey(tokenFrom(req));
      next();
    },
    async login(req, res) {
      if (!configured) throw new CatalogError('Admin credentials are not configured.', 503);
      const now = Date.now();
      const ip = req.trustedClientIp || req.ip;
      if (!await req.catalog.takeLoginAttempt(ip, now, attemptWindow)) throw new CatalogError('Too many sign-in attempts. Try again in a few minutes.', 429);

      const suppliedName = typeof req.body?.username === 'string' ? req.body.username : '';
      const suppliedPassword = typeof req.body?.password === 'string' ? req.body.password : '';
      const userMatches = timingSafeEqual(digest(suppliedName), digest(username));
      const passwordMatches = timingSafeEqual(digest(suppliedPassword), digest(password));
      if (!userMatches || !passwordMatches) {
        throw new CatalogError('Incorrect username or password.', 401);
      }

      await req.catalog.clearLoginAttempts(ip);
      const previous = tokenFrom(req);
      if (previous) await req.catalog.revokeSession(sessionKey(previous));
      const token = randomBytes(32).toString('hex');
      await req.catalog.createSession(sessionKey(token), now + sessionLifetime);
      res.cookie(cookieName, token, { ...cookieOptions(req), maxAge: sessionLifetime });
      res.json({ authenticated: true });
    },
    async logout(req, res) {
      const token = tokenFrom(req);
      if (token) await req.catalog.revokeSession(sessionKey(token));
      res.clearCookie(cookieName, cookieOptions(req)).status(204).end();
    },
  };
}

export function sameOrigin(req, res, next) {
  const origin = req.get('origin');
  if (!['GET', 'HEAD'].includes(req.method) && origin) {
    const host = req.get('host');
    // A TLS terminator may forward HTTPS requests to the local HTTP listener.
    if (origin !== `http://${host}` && origin !== `https://${host}`) {
      return next(new CatalogError('Cross-origin admin requests are not allowed.', 403));
    }
  }
  next();
}
