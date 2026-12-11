import express from 'express';
import crypto from 'node:crypto';
import { db, logAudit } from '../config/database.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  generateInstitutionKeyPair,
  createSignedInvoice,
  generateFeeProofQRDataUrl,
  verifyFeeProofInvoice,
  sanitizeInvoice,
} from '../services/feeproofService.js';

const router = express.Router();

function sanitizeInstitution(inst) {
  if (!inst) return null;
  const { private_key_pem, ...safe } = inst;
  return safe;
}

// Get institutions (verified list for all authenticated users, or owned/all for institution/admin)
router.get('/institutions', requireAuth, (req, res) => {
  let rows;
  if (req.user.role === 'admin') {
    rows = db.prepare('SELECT * FROM institutions ORDER BY created_at DESC').all();
  } else if (req.user.role === 'institution') {
    rows = db.prepare(`
      SELECT * FROM institutions WHERE owner_user_id = ? OR status = 'verified' ORDER BY created_at DESC
    `).all(req.user.id);
  } else {
    rows = db.prepare(`SELECT * FROM institutions WHERE status = 'verified' ORDER BY name ASC`).all();
  }
  res.json({ institutions: rows.map(sanitizeInstitution) });
});

// Register a new institution (starts as 'pending' until admin verifies!)
router.post('/institutions', requireAuth, requireRole('institution', 'admin'), (req, res) => {
  try {
    const { name, code, upiId, email } = req.body;
    if (!name || !code || !upiId || !email) {
      return res.status(400).json({ error: 'Institution name, code, UPI ID, and email are required.' });
    }

    const cleanCode = String(code).trim().toUpperCase();
    const existing = db.prepare('SELECT id FROM institutions WHERE code = ?').get(cleanCode);
    if (existing) {
      return res.status(409).json({ error: 'Institution code already registered.' });
    }

    const { publicKeyPem, privateKeyPem } = generateInstitutionKeyPair();
    const id = 'INST_' + Date.now().toString(36).toUpperCase() + '_' + crypto.randomBytes(2).toString('hex').toUpperCase();
    const now = new Date().toISOString();

    // Admin-created institutions can be verified immediately if desired, otherwise pending
    const initialStatus = req.user.role === 'admin' ? 'verified' : 'pending';

    db.prepare(`
      INSERT INTO institutions (
        id, name, code, upi_id, email, owner_user_id, status,
        public_key_pem, private_key_pem, verified_by, verified_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      name.trim(),
      cleanCode,
      upiId.trim().toLowerCase(),
      email.trim().toLowerCase(),
      req.user.id,
      initialStatus,
      publicKeyPem,
      privateKeyPem,
      initialStatus === 'verified' ? req.user.id : null,
      initialStatus === 'verified' ? now : null,
      now
    );

    logAudit(req.user.id, 'INSTITUTION_REGISTERED', `institution:${id}`, { name: name.trim(), status: initialStatus }, req.ip);
    const created = db.prepare('SELECT * FROM institutions WHERE id = ?').get(id);
    res.status(201).json({ institution: sanitizeInstitution(created) });
  } catch (err) {
    console.error('Register institution error:', err);
    res.status(500).json({ error: 'Failed to register institution.' });
  }
});

// List invoices (with optional QR dataUrl if requested)
router.get('/invoices', requireAuth, async (req, res) => {
  try {
    const { institutionId, status } = req.query;
    let query = `
      SELECT i.*, inst.name AS institution_name, inst.status AS institution_status
      FROM invoices i
      JOIN institutions inst ON i.institution_id = inst.id
      WHERE 1=1
    `;
    const params = [];

    if (req.user.role === 'institution') {
      query += ' AND inst.owner_user_id = ?';
      params.push(req.user.id);
    } else if (req.user.role === 'customer') {
      // Customers can view public demo/unpaid FeeProof sample invoices for easy demo testing
      query += " AND inst.status = 'verified'";
    }

    if (institutionId) {
      query += ' AND i.institution_id = ?';
      params.push(institutionId);
    }
    if (status) {
      query += ' AND i.status = ?';
      params.push(status);
    }

    query += ' ORDER BY i.created_at DESC';
    const invoices = db.prepare(query).all(...params).map(sanitizeInvoice);

    const enriched = await Promise.all(
      invoices.map(async (inv) => ({
        ...inv,
        qrDataUrl: await generateFeeProofQRDataUrl(inv.qr_payload),
      }))
    );

    res.json({ invoices: enriched });
  } catch (err) {
    console.error('List invoices error:', err);
    res.status(500).json({ error: 'Failed to load invoices.' });
  }
});

// Create & cryptographically sign a FeeProof invoice
router.post('/invoices', requireAuth, requireRole('institution', 'admin'), async (req, res) => {
  try {
    const { institutionId, invoiceNumber, studentId, studentName, amount, dueDate, description, upiId } = req.body;
    if (!institutionId || !invoiceNumber || !studentId || !studentName || !amount || !dueDate) {
      return res.status(400).json({ error: 'All invoice fields (institution, invoice number, student ID, student name, amount, due date) are required.' });
    }
    if (Number(amount) <= 0) {
      return res.status(400).json({ error: 'Invoice amount must be greater than 0.' });
    }

    const inst = db.prepare('SELECT * FROM institutions WHERE id = ?').get(institutionId);
    if (!inst) {
      return res.status(404).json({ error: 'Institution not found.' });
    }
    if (req.user.role === 'institution' && inst.owner_user_id !== req.user.id) {
      return res.status(403).json({ error: 'You can only issue invoices for your own institution.' });
    }

    const existingInv = db.prepare('SELECT id FROM invoices WHERE invoice_number = ?').get(invoiceNumber.trim());
    if (existingInv) {
      return res.status(409).json({ error: 'An invoice with this invoice number already exists.' });
    }

    const invoice = createSignedInvoice({
      institutionId,
      invoiceNumber,
      studentId,
      studentName,
      amount,
      dueDate,
      description,
      upiId: upiId || inst.upi_id,
    });

    const qrDataUrl = await generateFeeProofQRDataUrl(invoice.qr_payload);
    logAudit(req.user.id, 'FEEPROOF_INVOICE_CREATED', `invoice:${invoice.id}`, { invoiceNumber: invoice.invoice_number, amount: invoice.amount }, req.ip);

    res.status(201).json({ invoice: { ...sanitizeInvoice(invoice), qrDataUrl } });
  } catch (err) {
    console.error('Create invoice error:', err);
    res.status(500).json({ error: err.message || 'Failed to create signed invoice.' });
  }
});

// Cancel or expire an invoice
router.patch('/invoices/:id/status', requireAuth, requireRole('institution', 'admin'), (req, res) => {
  const { status } = req.body;
  if (!['cancelled', 'expired', 'unpaid'].includes(status)) {
    return res.status(400).json({ error: 'Invalid status. Allowed: cancelled, expired, unpaid.' });
  }

  const inv = db.prepare(`
    SELECT i.*, inst.owner_user_id FROM invoices i
    JOIN institutions inst ON i.institution_id = inst.id
    WHERE i.id = ?
  `).get(req.params.id);

  if (!inv) {
    return res.status(404).json({ error: 'Invoice not found.' });
  }
  if (req.user.role === 'institution' && inv.owner_user_id !== req.user.id) {
    return res.status(403).json({ error: 'Access denied.' });
  }
  if (inv.status === 'paid') {
    return res.status(400).json({ error: 'Paid invoices cannot be cancelled or expired.' });
  }

  db.prepare('UPDATE invoices SET status = ? WHERE id = ?').run(status, inv.id);
  logAudit(req.user.id, 'FEEPROOF_INVOICE_STATUS_CHANGED', `invoice:${inv.id}`, { status }, req.ip);

  const updated = db.prepare(`
    SELECT i.*, inst.name AS institution_name, inst.status AS institution_status
    FROM invoices i JOIN institutions inst ON i.institution_id = inst.id WHERE i.id = ?
  `).get(inv.id);

  res.json({ invoice: sanitizeInvoice(updated) });
});

// Verify a FeeProof QR / invoice payload
router.post('/verify', requireAuth, (req, res) => {
  const { invoiceId, amount, upiId, studentId, signature } = req.body;
  const result = verifyFeeProofInvoice({
    invoiceId,
    presentedAmount: amount,
    presentedUpiId: upiId,
    presentedStudentId: studentId,
    presentedSignature: signature,
    userId: req.user.id,
  });

  logAudit(req.user.id, 'FEEPROOF_VERIFICATION', `invoice:${invoiceId || 'unknown'}`, { verdict: result.verdict }, req.ip);
  res.json(result);
});

export default router;
