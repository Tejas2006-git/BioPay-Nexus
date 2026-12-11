import express from 'express';
import { db, logAudit } from '../config/database.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { formatTransaction } from './paymentRoutes.js';
import { resetAndSeedDemoData } from '../seed/seedData.js';

const router = express.Router();

// All routes in adminRoutes require admin role
router.use(requireAuth, requireRole('admin'));

router.get('/stats', (req, res) => {
  const totalUsers = db.prepare('SELECT COUNT(*) as cnt FROM users').get().cnt;
  const totalInstitutions = db.prepare('SELECT COUNT(*) as cnt FROM institutions').get().cnt;
  const pendingInstitutions = db.prepare("SELECT COUNT(*) as cnt FROM institutions WHERE status = 'pending'").get().cnt;
  const totalTransactions = db.prepare('SELECT COUNT(*) as cnt FROM transactions').get().cnt;
  const totalVolume = db.prepare("SELECT COALESCE(SUM(amount), 0) as sum FROM transactions WHERE status = 'successful'").get().sum;
  const highRiskTransactions = db.prepare("SELECT COUNT(*) as cnt FROM transactions WHERE risk_level = 'high'").get().cnt;
  const openAlerts = db.prepare("SELECT COUNT(*) as cnt FROM security_alerts WHERE status = 'open'").get().cnt;
  const signedInvoices = db.prepare('SELECT COUNT(*) as cnt FROM invoices').get().cnt;

  res.json({
    stats: {
      totalUsers,
      totalInstitutions,
      pendingInstitutions,
      totalTransactions,
      totalVolume,
      highRiskTransactions,
      openAlerts,
      signedInvoices,
    },
  });
});

router.get('/users', (req, res) => {
  // Never return password_hash!
  const users = db.prepare(`
    SELECT u.id, u.name, u.email, u.phone, u.role, u.status, u.failed_login_attempts, u.last_login_at, u.created_at,
      (SELECT COUNT(*) FROM webauthn_credentials wc WHERE wc.user_id = u.id) AS passkey_count
    FROM users u
    ORDER BY u.created_at DESC
  `).all();
  res.json({ users });
});

router.patch('/users/:id/status', (req, res) => {
  const { status } = req.body;
  if (!['active', 'suspended'].includes(status)) {
    return res.status(400).json({ error: 'Invalid status. Allowed: active, suspended.' });
  }
  if (req.params.id === req.user.id) {
    return res.status(400).json({ error: 'Administrators cannot suspend their own account.' });
  }

  const result = db.prepare('UPDATE users SET status = ? WHERE id = ?').run(status, req.params.id);
  if (result.changes === 0) {
    return res.status(404).json({ error: 'User not found.' });
  }
  logAudit(req.user.id, 'ADMIN_USER_STATUS_CHANGED', `user:${req.params.id}`, { status }, req.ip);
  res.json({ message: `User status updated to ${status}.` });
});

router.get('/institutions', (req, res) => {
  // Never return private_key_pem!
  const institutions = db.prepare(`
    SELECT id, name, code, upi_id, email, owner_user_id, status, public_key_pem, verified_by, verified_at, created_at
    FROM institutions
    ORDER BY created_at DESC
  `).all();
  res.json({ institutions });
});

router.patch('/institutions/:id/verify', (req, res) => {
  const { status } = req.body;
  if (!['verified', 'pending', 'rejected'].includes(status)) {
    return res.status(400).json({ error: 'Invalid institution status. Allowed: verified, pending, rejected.' });
  }

  const now = new Date().toISOString();
  const result = db.prepare(`
    UPDATE institutions SET status = ?, verified_by = ?, verified_at = ? WHERE id = ?
  `).run(status, req.user.id, status === 'verified' ? now : null, req.params.id);

  if (result.changes === 0) {
    return res.status(404).json({ error: 'Institution not found.' });
  }

  logAudit(req.user.id, 'ADMIN_INSTITUTION_VERIFIED', `institution:${req.params.id}`, { status }, req.ip);
  const updated = db.prepare(`
    SELECT id, name, code, upi_id, email, owner_user_id, status, public_key_pem, verified_by, verified_at, created_at
    FROM institutions WHERE id = ?
  `).get(req.params.id);

  res.json({ institution: updated });
});

router.get('/transactions', (req, res) => {
  const rows = db.prepare(`
    SELECT t.*, i.invoice_number, i.student_id, i.student_name, u.name AS user_name, u.email AS user_email
    FROM transactions t
    LEFT JOIN invoices i ON t.invoice_id = i.id
    LEFT JOIN users u ON t.user_id = u.id
    ORDER BY t.created_at DESC
  `).all();
  res.json({ transactions: rows.map(formatTransaction) });
});

router.post('/reset-demo', async (req, res) => {
  try {
    await resetAndSeedDemoData();
    logAudit(req.user.id, 'ADMIN_DEMO_RESET', 'system:database', {}, req.ip);
    res.json({ message: 'Demo database reset and re-seeded successfully.' });
  } catch (err) {
    console.error('Reset demo error:', err);
    res.status(500).json({ error: 'Failed to reset demo data.' });
  }
});

export default router;
