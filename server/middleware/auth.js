import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';
import { db } from '../config/database.js';

export function signAuthToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
    },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn }
  );
}

export function setAuthCookie(res, token) {
  const isProd = config.nodeEnv === 'production';
  res.cookie('biopay_token', token, {
    httpOnly: true,
    sameSite: isProd ? 'none' : 'lax',
    secure: isProd,
    maxAge: 24 * 60 * 60 * 1000,
    path: '/',
  });
}

export function clearAuthCookie(res) {
  const isProd = config.nodeEnv === 'production';
  res.clearCookie('biopay_token', {
    httpOnly: true,
    sameSite: isProd ? 'none' : 'lax',
    secure: isProd,
    path: '/',
  });
}

export function requireAuth(req, res, next) {
  try {
    let token = req.cookies?.biopay_token;
    if (!token && req.headers.authorization?.startsWith('Bearer ')) {
      token = req.headers.authorization.slice(7);
    }

    if (!token) {
      return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    }

    const decoded = jwt.verify(token, config.jwtSecret);
    const user = db.prepare('SELECT id, name, email, phone, role, status, created_at FROM users WHERE id = ?').get(decoded.sub);

    if (!user) {
      return res.status(401).json({ error: 'User account not found.' });
    }
    if (user.status !== 'active') {
      return res.status(403).json({ error: 'Account is suspended. Contact administrator.' });
    }

    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: `Access denied. Required role: ${roles.join(' or ')}.` });
    }
    next();
  };
}

export function csrfOriginCheck(req, res, next) {
  const safeMethods = ['GET', 'HEAD', 'OPTIONS'];
  if (safeMethods.includes(req.method)) return next();

  const origin = req.headers.origin;
  if (origin && !config.frontendOrigins.includes(origin)) {
    try {
      const parsed = new URL(origin);
      const isVercel = parsed.protocol === 'https:' && parsed.hostname.endsWith('.vercel.app');
      const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
      if (!isVercel && !isLocal) {
        return res.status(403).json({ error: 'CSRF protection: untrusted origin.' });
      }
    } catch {
      return res.status(403).json({ error: 'CSRF protection: untrusted origin.' });
    }
  }
  next();
}
