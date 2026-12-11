import express from 'express';
import { db, logAudit } from '../config/database.js';
import { requireAuth } from '../middleware/auth.js';
import {
  createRegistrationOptions,
  verifyAndSaveRegistration,
  createAuthOptions,
  verifyAuthAssertion,
} from '../services/webauthnService.js';

const router = express.Router();

router.get('/credentials', requireAuth, (req, res) => {
  const creds = db.prepare(`
    SELECT id, credential_id, device_name, counter, transports, created_at
    FROM webauthn_credentials WHERE user_id = ? ORDER BY created_at DESC
  `).all(req.user.id);
  res.json({ credentials: creds });
});

router.delete('/credentials/:id', requireAuth, (req, res) => {
  const result = db.prepare('DELETE FROM webauthn_credentials WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  if (result.changes === 0) {
    return res.status(404).json({ error: 'Credential not found.' });
  }
  logAudit(req.user.id, 'WEBAUTHN_CREDENTIAL_REMOVED', `credential:${req.params.id}`, {}, req.ip);
  res.json({ message: 'Credential removed.' });
});

router.post('/register/options', requireAuth, async (req, res) => {
  try {
    const result = await createRegistrationOptions(req.user, req);
    res.json(result);
  } catch (err) {
    console.error('WebAuthn register options error:', err);
    res.status(500).json({ error: err.message || 'Failed to generate WebAuthn registration options.' });
  }
});

router.post('/register/verify', requireAuth, async (req, res) => {
  try {
    const { challengeId, response, deviceName } = req.body;
    if (!challengeId || !response) {
      return res.status(400).json({ error: 'challengeId and response are required.' });
    }
    const result = await verifyAndSaveRegistration(req.user, { challengeId, response, deviceName }, req);
    res.json(result);
  } catch (err) {
    console.error('WebAuthn register verify error:', err);
    res.status(400).json({ error: err.message || 'WebAuthn registration verification failed.' });
  }
});

router.post('/auth/options', requireAuth, async (req, res) => {
  try {
    const { recipient, upiId, amount, invoiceId } = req.body;
    const result = await createAuthOptions(req.user, { recipient, upiId, amount, invoiceId }, req);
    res.json(result);
  } catch (err) {
    console.error('WebAuthn auth options error:', err);
    res.status(500).json({ error: err.message || 'Failed to generate WebAuthn authentication options.' });
  }
});

router.post('/auth/verify', requireAuth, async (req, res) => {
  try {
    const { challengeId, response, paymentDetails } = req.body;
    if (!challengeId || !response || !paymentDetails) {
      return res.status(400).json({ error: 'challengeId, response, and paymentDetails are required.' });
    }
    const result = await verifyAuthAssertion(req.user, { challengeId, response, paymentDetails }, req);
    res.json(result);
  } catch (err) {
    console.error('WebAuthn auth verify error:', err);
    res.status(400).json({ error: err.message || 'WebAuthn authentication failed.' });
  }
});

export default router;
