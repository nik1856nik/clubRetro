import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { CatalogError } from './catalog.js';

const cookieName = 'club_retro_admin';
const cookiePath = '/api/admin';
const sessionLifetime = 8 * 60 * 60 * 1000;
const attemptWindow = 15 * 60 * 1000;

function digest(value) {
  return createHash('sha256').update(value).digest();
}

export function adminAuth(catalog, { username, password, secureCookies }) {
  const configured = Boolean(username && password);
  const attempts = new Map();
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

  function isAuthenticated(req) {
    const token = tokenFrom(req);
    return configured && Boolean(token && catalog.hasSession(sessionKey(token)));
  }

  return {
    configured,
    isAuthenticated,
    requireAdmin(req, res, next) {
      if (!isAuthenticated(req)) return next(new CatalogError('Sign in to manage the catalog.', 401));
      next();
    },
    login(req, res) {
      if (!configured) throw new CatalogError('Admin credentials are not configured.', 503);
      const now = Date.now();
      for (const [ip, entry] of attempts) {
        if (entry.expires <= now) attempts.delete(ip);
      }
      const ip = req.ip;
      const attempt = attempts.get(ip);
      if (attempt?.count >= 5) throw new CatalogError('Too many sign-in attempts. Try again in a few minutes.', 429);

      const suppliedName = typeof req.body?.username === 'string' ? req.body.username : '';
      const suppliedPassword = typeof req.body?.password === 'string' ? req.body.password : '';
      const userMatches = timingSafeEqual(digest(suppliedName), digest(username));
      const passwordMatches = timingSafeEqual(digest(suppliedPassword), digest(password));
      if (!userMatches || !passwordMatches) {
        attempts.set(ip, { count: (attempt?.count ?? 0) + 1, expires: attempt?.expires ?? now + attemptWindow });
        throw new CatalogError('Incorrect username or password.', 401);
      }

      attempts.delete(ip);
      const previous = tokenFrom(req);
      if (previous) catalog.revokeSession(sessionKey(previous));
      const token = randomBytes(32).toString('hex');
      catalog.createSession(sessionKey(token), now + sessionLifetime);
      res.cookie(cookieName, token, { ...cookieOptions(req), maxAge: sessionLifetime });
      res.json({ authenticated: true });
    },
    logout(req, res) {
      const token = tokenFrom(req);
      if (token) catalog.revokeSession(sessionKey(token));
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
