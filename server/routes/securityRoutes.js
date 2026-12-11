import express from 'express';
import { db, logAudit } from '../config/database.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = express.Router();

// Security alerts (customer sees their own; admin sees all)
router.get('/alerts', requireAuth, (req, res) => {
  const { status, riskLevel } = req.query;
  let query = `
    SELECT a.*, u.name AS user_name, u.email AS user_email
    FROM security_alerts a
    LEFT JOIN users u ON a.user_id = u.id
    WHERE 1=1
  `;
  const params = [];

  if (req.user.role !== 'admin') {
    query += ' AND a.user_id = ?';
    params.push(req.user.id);
  }
  if (status && status !== 'all') {
    query += ' AND a.status = ?';
    params.push(status);
  }
  if (riskLevel && riskLevel !== 'all') {
    query += ' AND a.risk_level = ?';
    params.push(riskLevel);
  }

  query += ' ORDER BY a.created_at DESC';
  const alerts = db.prepare(query).all(...params);
  res.json({ alerts });
});

// Admin resolves a security alert
router.patch('/alerts/:id/resolve', requireAuth, requireRole('admin'), (req, res) => {
  const alert = db.prepare('SELECT * FROM security_alerts WHERE id = ?').get(req.params.id);
  if (!alert) {
    return res.status(404).json({ error: 'Security alert not found.' });
  }

  const now = new Date().toISOString();
  db.prepare(`
    UPDATE security_alerts SET status = 'resolved', resolved_by = ?, resolved_at = ? WHERE id = ?
  `).run(req.user.id, now, alert.id);

  logAudit(req.user.id, 'SECURITY_ALERT_RESOLVED', `alert:${alert.id}`, { title: alert.title }, req.ip);
  const updated = db.prepare('SELECT * FROM security_alerts WHERE id = ?').get(alert.id);
  res.json({ alert: updated });
});

// Audit logs (customer sees their own; admin sees all)
router.get('/audit-logs', requireAuth, (req, res) => {
  let logs;
  if (req.user.role === 'admin') {
    logs = db.prepare(`
      SELECT l.*, u.email AS user_email, u.name AS user_name
      FROM audit_logs l LEFT JOIN users u ON l.user_id = u.id
      ORDER BY l.created_at DESC LIMIT 100
    `).all();
  } else {
    logs = db.prepare(`
      SELECT l.*, u.email AS user_email, u.name AS user_name
      FROM audit_logs l LEFT JOIN users u ON l.user_id = u.id
      WHERE l.user_id = ?
      ORDER BY l.created_at DESC LIMIT 50
    `).all(req.user.id);
  }
  res.json({ logs });
});

// Account security status & device auth status
router.get('/overview', requireAuth, (req, res) => {
  const passkeys = db.prepare('SELECT id, device_name, created_at FROM webauthn_credentials WHERE user_id = ?').all(req.user.id);
  const openAlerts = db.prepare(
    req.user.role === 'admin'
      ? "SELECT COUNT(*) as cnt FROM security_alerts WHERE status = 'open'"
      : "SELECT COUNT(*) as cnt FROM security_alerts WHERE user_id = ? AND status = 'open'"
  ).get(...(req.user.role === 'admin' ? [] : [req.user.id]))?.cnt || 0;

  const highRiskCount = db.prepare(
    req.user.role === 'admin'
      ? "SELECT COUNT(*) as cnt FROM transactions WHERE risk_level = 'high'"
      : "SELECT COUNT(*) as cnt FROM transactions WHERE user_id = ? AND risk_level = 'high'"
  ).get(...(req.user.role === 'admin' ? [] : [req.user.id]))?.cnt || 0;

  const recentLogins = db.prepare(`
    SELECT action, details, ip_address, created_at FROM audit_logs
    WHERE user_id = ? AND action IN ('USER_LOGIN', 'LOGIN_FAILED', 'WEBAUTHN_AUTH_VERIFIED')
    ORDER BY created_at DESC LIMIT 10
  `).all(req.user.id);

  res.json({
    accountStatus: req.user.status,
    passkeyCount: passkeys.length,
    passkeys,
    openAlerts,
    highRiskCount,
    recentLogins,
  });
});

export default router;
