import express from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { db, logAudit, createSecurityAlert } from '../config/database.js';
import { requireAuth, signAuthToken, setAuthCookie, clearAuthCookie } from '../middleware/auth.js';

const router = express.Router();

function sanitizeUser(user) {
  if (!user) return null;
  const credsCount = db.prepare('SELECT COUNT(*) as cnt FROM webauthn_credentials WHERE user_id = ?').get(user.id)?.cnt || 0;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role,
    status: user.status,
    biometricEnabled: credsCount > 0,
    passkeyCount: credsCount,
    lastLoginAt: user.last_login_at,
    createdAt: user.created_at,
  };
}

router.post('/register', async (req, res) => {
  try {
    const { name, email, phone = '', password, role = 'customer' } = req.body;
    if (!name || !name.trim() || !email || !password) {
      return res.status(400).json({ error: 'Name, email, and password are required.' });
    }
    const cleanEmail = String(email).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }
    if (String(password).length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    // Only allow customer or institution registration publicly; admin cannot be self-assigned
    const assignedRole = role === 'institution' ? 'institution' : 'customer';
    const passwordHash = await bcrypt.hash(String(password), 10);
    const id = 'USR_' + Date.now().toString(36).toUpperCase() + '_' + crypto.randomBytes(2).toString('hex').toUpperCase();
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO users (id, name, email, phone, password_hash, role, status, created_at, last_login_at)
      VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)
    `).run(id, name.trim(), cleanEmail, String(phone).trim(), passwordHash, assignedRole, now, now);

    const newUser = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    const token = signAuthToken(newUser);
    setAuthCookie(res, token);
    logAudit(id, 'USER_REGISTERED', `user:${id}`, { email: cleanEmail, role: assignedRole }, req.ip);

    res.status(201).json({ user: sanitizeUser(newUser), token });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Failed to register user.' });
  }
});

router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail);

    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    if (user.status !== 'active') {
      return res.status(403).json({ error: 'Account is suspended. Contact administrator.' });
    }

    const valid = await bcrypt.compare(String(password), user.password_hash);
    if (!valid) {
      const attempts = (user.failed_login_attempts || 0) + 1;
      db.prepare('UPDATE users SET failed_login_attempts = ? WHERE id = ?').run(attempts, user.id);
      logAudit(user.id, 'LOGIN_FAILED', `user:${user.id}`, { attempts }, req.ip);

      if (attempts >= 3) {
        createSecurityAlert({
          userId: user.id,
          alertType: 'FAILED_AUTH_ATTEMPTS',
          title: 'Repeated Failed Login Attempts',
          description: `${attempts} consecutive failed password attempts on account ${cleanEmail}.`,
          reason: 'Brute-force or credential-stuffing pattern detected.',
          riskLevel: attempts >= 5 ? 'high' : 'medium',
          recommendedAction: 'Verify account activity and consider password reset.',
        });
      }

      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const now = new Date().toISOString();
    db.prepare('UPDATE users SET failed_login_attempts = 0, last_login_at = ? WHERE id = ?').run(now, user.id);
    const updatedUser = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);

    const token = signAuthToken(updatedUser);
    setAuthCookie(res, token);
    logAudit(updatedUser.id, 'USER_LOGIN', `user:${updatedUser.id}`, { role: updatedUser.role }, req.ip);

    res.json({ user: sanitizeUser(updatedUser), token });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Login failed.' });
  }
});

router.post('/logout', (req, res) => {
  clearAuthCookie(res);
  res.json({ message: 'Signed out successfully.' });
});

router.get('/me', requireAuth, (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  res.json({ user: sanitizeUser(user) });
});

router.put('/profile', requireAuth, (req, res) => {
  const { name, phone } = req.body;
  if (!name || !name.trim()) {
    return res.status(400).json({ error: 'Name is required.' });
  }
  db.prepare('UPDATE users SET name = ?, phone = ? WHERE id = ?')
    .run(name.trim(), String(phone || '').trim(), req.user.id);

  logAudit(req.user.id, 'PROFILE_UPDATED', `user:${req.user.id}`, { name: name.trim() }, req.ip);
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  res.json({ user: sanitizeUser(updated) });
});

router.post('/verify-password', requireAuth, async (req, res) => {
  const { password } = req.body;
  if (!password) {
    return res.status(400).json({ error: 'Password is required.' });
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  const valid = await bcrypt.compare(String(password), user.password_hash);
  if (!valid) {
    logAudit(req.user.id, 'PASSWORD_REAUTH_FAILED', `user:${req.user.id}`, {}, req.ip);
    return res.status(401).json({ verified: false, error: 'Incorrect password.' });
  }
  logAudit(req.user.id, 'PASSWORD_REAUTH_VERIFIED', `user:${req.user.id}`, {}, req.ip);
  res.json({ verified: true, method: 'NON-BIOMETRIC_PASSWORD' });
});

export default router;
