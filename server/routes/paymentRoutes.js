import express from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { db, logAudit, createSecurityAlert } from '../config/database.js';
import { requireAuth } from '../middleware/auth.js';
import { verifyFeeProofInvoice } from '../services/feeproofService.js';
import { assessTransactionRisk } from '../services/fraudShieldService.js';
import { verifyAuthAssertion } from '../services/webauthnService.js';
import { getPaymentGateway, getPaymentModeInfo } from '../services/paymentGatewayService.js';

const router = express.Router();

router.get('/mode', requireAuth, (req, res) => {
  res.json(getPaymentModeInfo());
});

router.post('/risk-assess', requireAuth, (req, res) => {
  const { amount, recipient, upiId, description, invoiceId, feeProofStatus, originalRecipient } = req.body;
  const risk = assessTransactionRisk({
    userId: req.user.id,
    amount,
    recipient,
    upiId,
    description,
    invoiceId,
    feeProofStatus,
    originalRecipient,
  });
  res.json({ risk });
});

router.post('/execute', requireAuth, async (req, res) => {
  try {
    const {
      recipient,
      upiId = '',
      amount,
      type = 'Fee Payment',
      note = '',
      invoiceId = null,
      presentedSignature = null,
      presentedStudentId = null,
      originalRecipient = null,
      authMethod = 'NON-BIOMETRIC',
      password = '',
      webauthn = null, // { challengeId, response }
      simulateFailure = false,
      highRiskConfirmed = false,
    } = req.body;

    const numericAmount = Number(amount);
    if (!recipient || !recipient.trim() || !Number.isFinite(numericAmount) || numericAmount <= 0) {
      return res.status(400).json({ error: 'Valid recipient and positive amount are required.' });
    }

    // 1. FeeProof Verification (Cannot be overridden!)
    let feeProofStatus = 'UNSIGNED';
    let verifiedInvoice = null;
    if (invoiceId) {
      const fpResult = verifyFeeProofInvoice({
        invoiceId,
        presentedAmount: numericAmount,
        presentedUpiId: upiId,
        presentedStudentId,
        presentedSignature,
        userId: req.user.id,
      });

      if (fpResult.verdict === 'RED') {
        return res.status(400).json({
          error: fpResult.reason,
          feeProofVerdict: fpResult.verdict,
          feeProofResult: fpResult,
        });
      }
      if (fpResult.verdict === 'YELLOW') {
        return res.status(400).json({
          error: fpResult.reason,
          feeProofVerdict: fpResult.verdict,
          feeProofResult: fpResult,
        });
      }
      feeProofStatus = 'VERIFIED';
      verifiedInvoice = fpResult.invoice;
    }

    // 2. FraudShield Risk Assessment
    const risk = assessTransactionRisk({
      userId: req.user.id,
      amount: numericAmount,
      recipient: recipient.trim(),
      upiId,
      description: note,
      invoiceId: verifiedInvoice?.id || null,
      feeProofStatus,
      originalRecipient,
    });

    if (risk.category === 'HIGH' && !highRiskConfirmed) {
      createSecurityAlert({
        userId: req.user.id,
        alertType: 'HIGH_RISK_TRANSACTION',
        title: 'High-Risk Transaction Intercepted',
        description: `Payment of ₹${numericAmount.toLocaleString('en-IN')} to ${recipient} scored ${risk.score}/100.`,
        reason: risk.reasons.join(' '),
        riskLevel: 'high',
        recommendedAction: risk.recommendedAction,
      });
      return res.status(403).json({
        error: 'High-risk transaction requires explicit confirmation, password re-entry, and device verification.',
        risk,
        requiresHighRiskAuth: true,
      });
    }

    // 3. Authentication Verification (WebAuthn bound to payment details OR Password NON-BIOMETRIC fallback)
    let recordedAuthMethod = 'NON-BIOMETRIC_PASSWORD';
    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    const hasPasskey = db.prepare('SELECT COUNT(*) as cnt FROM webauthn_credentials WHERE user_id = ?').get(req.user.id)?.cnt > 0;

    if (authMethod === 'WEBAUTHN' && webauthn?.challengeId && webauthn?.response) {
      const authRes = await verifyAuthAssertion(
        req.user,
        {
          challengeId: webauthn.challengeId,
          response: webauthn.response,
          paymentDetails: {
            recipient: recipient.trim(),
            upiId,
            amount: numericAmount,
            invoiceId: verifiedInvoice?.id || '',
          },
        },
        req
      );
      recordedAuthMethod = authRes.authMethod;

      // High-risk also requires password re-entry
      if (risk.category === 'HIGH') {
        const pwdValid = password && (await bcrypt.compare(String(password), userRow.password_hash));
        if (!pwdValid) {
          return res.status(401).json({ error: 'High-risk transaction requires valid password re-entry alongside device verification.' });
        }
        recordedAuthMethod = 'WEBAUTHN_AND_PASSWORD';
      }
    } else {
      // NON-BIOMETRIC password fallback
      if (!password) {
        return res.status(401).json({ error: 'Authentication required: verify with WebAuthn passkey or enter your account password (NON-BIOMETRIC fallback).' });
      }
      const pwdValid = await bcrypt.compare(String(password), userRow.password_hash);
      if (!pwdValid) {
        logAudit(req.user.id, 'PAYMENT_PASSWORD_FAILED', 'payment:execute', { recipient, amount: numericAmount }, req.ip);
        return res.status(401).json({ error: 'Invalid account password.' });
      }
      if (risk.category === 'HIGH' && hasPasskey) {
        return res.status(403).json({
          error: 'High-risk transaction requires fresh WebAuthn device verification in addition to password.',
        });
      }
      recordedAuthMethod = 'NON-BIOMETRIC_PASSWORD';
    }

    // 4. Execute through Payment Gateway Interface (Simulated Mode)
    const gateway = getPaymentGateway();
    const gwResult = await gateway.processPayment({
      amount: numericAmount,
      recipient: recipient.trim(),
      upiId,
      simulateFailure,
    });

    const txnId = 'TXN' + Date.now().toString().slice(-8) + crypto.randomBytes(2).toString('hex').toUpperCase();
    const now = new Date().toISOString();

    // 5. Atomic DB Write (prevents duplicate invoice settlement race conditions)
    db.exec('BEGIN IMMEDIATE;');
    try {
      if (verifiedInvoice && gwResult.status === 'successful') {
        const updateInv = db.prepare(`
          UPDATE invoices
          SET status = 'paid', paid_by_user_id = ?, paid_transaction_id = ?, paid_at = ?
          WHERE id = ? AND status = 'unpaid'
        `).run(req.user.id, txnId, now, verifiedInvoice.id);

        if (updateInv.changes === 0) {
          throw new Error('Duplicate payment prevented: invoice was already settled by another transaction.');
        }
      }

      db.prepare(`
        INSERT INTO transactions (
          id, user_id, invoice_id, recipient, upi_id, amount, type,
          payment_mode, status, risk_score, risk_level, risk_reasons,
          auth_method, feeproof_status, gateway_reference, note, is_sample, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
      `).run(
        txnId,
        req.user.id,
        verifiedInvoice?.id || null,
        recipient.trim(),
        upiId.trim().toLowerCase(),
        numericAmount,
        type,
        gwResult.paymentMode,
        gwResult.status,
        risk.score,
        risk.level,
        JSON.stringify(risk.reasons),
        recordedAuthMethod,
        feeProofStatus,
        gwResult.gatewayReference,
        note || (verifiedInvoice ? `FeeProof Invoice ${verifiedInvoice.invoice_number}` : ''),
        now
      );

      db.exec('COMMIT;');
    } catch (txErr) {
      db.exec('ROLLBACK;');
      throw txErr;
    }

    if (gwResult.status === 'failed') {
      createSecurityAlert({
        userId: req.user.id,
        transactionId: txnId,
        alertType: 'PAYMENT_FAILED',
        title: 'Simulated Payment Failed',
        description: `Payment of ₹${numericAmount.toLocaleString('en-IN')} to ${recipient} failed.`,
        reason: gwResult.message,
        riskLevel: risk.level,
        recommendedAction: 'Review failure details before retrying.',
      });
    } else if (risk.level === 'high' || risk.level === 'medium') {
      createSecurityAlert({
        userId: req.user.id,
        transactionId: txnId,
        alertType: risk.level === 'high' ? 'HIGH_RISK_APPROVED' : 'MEDIUM_RISK_PAYMENT',
        title: `${risk.category} Risk Transaction Completed`,
        description: `Simulated payment of ₹${numericAmount.toLocaleString('en-IN')} to ${recipient} (Score: ${risk.score}/100).`,
        reason: risk.reasons.join(' '),
        riskLevel: risk.level,
        recommendedAction: 'Monitor recipient and verify receipt.',
      });
    }

    logAudit(req.user.id, 'PAYMENT_EXECUTED', `transaction:${txnId}`, {
      amount: numericAmount,
      status: gwResult.status,
      feeProofStatus,
      riskScore: risk.score,
      authMethod: recordedAuthMethod,
    }, req.ip);

    const savedTxn = db.prepare(`
      SELECT t.*, i.invoice_number, i.student_id, i.student_name
      FROM transactions t
      LEFT JOIN invoices i ON t.invoice_id = i.id
      WHERE t.id = ?
    `).get(txnId);

    res.status(201).json({
      transaction: formatTransaction(savedTxn),
      gatewayMessage: gwResult.message,
      risk,
    });
  } catch (err) {
    console.error('Execute payment error:', err);
    res.status(400).json({ error: err.message || 'Payment processing failed.' });
  }
});

router.get('/transactions', requireAuth, (req, res) => {
  const { status, riskLevel, search, includeSample } = req.query;
  let query = `
    SELECT t.*, i.invoice_number, i.student_id, i.student_name, u.name AS user_name, u.email AS user_email
    FROM transactions t
    LEFT JOIN invoices i ON t.invoice_id = i.id
    LEFT JOIN users u ON t.user_id = u.id
    WHERE 1=1
  `;
  const params = [];

  if (req.user.role !== 'admin') {
    if (includeSample === 'true') {
      query += ' AND (t.user_id = ? OR t.is_sample = 1)';
      params.push(req.user.id);
    } else {
      query += ' AND t.user_id = ? AND t.is_sample = 0';
      params.push(req.user.id);
    }
  }

  if (status && status !== 'all') {
    query += ' AND t.status = ?';
    params.push(status);
  }
  if (riskLevel && riskLevel !== 'all') {
    query += ' AND t.risk_level = ?';
    params.push(riskLevel);
  }
  if (search) {
    const term = `%${search.trim().toLowerCase()}%`;
    query += ' AND (LOWER(t.recipient) LIKE ? OR LOWER(t.id) LIKE ? OR LOWER(t.upi_id) LIKE ? OR LOWER(COALESCE(i.invoice_number, "")) LIKE ?)';
    params.push(term, term, term, term);
  }

  query += ' ORDER BY t.created_at DESC';
  const rows = db.prepare(query).all(...params);
  res.json({ transactions: rows.map(formatTransaction) });
});

router.get('/transactions/:id', requireAuth, (req, res) => {
  const txn = db.prepare(`
    SELECT t.*, i.invoice_number, i.student_id, i.student_name
    FROM transactions t
    LEFT JOIN invoices i ON t.invoice_id = i.id
    WHERE t.id = ?
  `).get(req.params.id);

  if (!txn) {
    return res.status(404).json({ error: 'Transaction not found.' });
  }
  if (req.user.role !== 'admin' && txn.user_id !== req.user.id && !txn.is_sample) {
    return res.status(403).json({ error: 'Access denied.' });
  }

  res.json({ transaction: formatTransaction(txn) });
});

export function formatTransaction(row) {
  if (!row) return null;
  let parsedReasons = [];
  try {
    parsedReasons = JSON.parse(row.risk_reasons || '[]');
  } catch {
    parsedReasons = [];
  }
  return {
    id: row.id,
    userId: row.user_id,
    userName: row.user_name,
    userEmail: row.user_email,
    invoiceId: row.invoice_id,
    invoiceNo: row.invoice_number || 'N/A',
    studentId: row.student_id || null,
    studentName: row.student_name || null,
    recipient: row.recipient,
    upiId: row.upi_id,
    amount: row.amount,
    type: row.type,
    paymentMode: row.payment_mode,
    status: row.status,
    riskScore: row.risk_score,
    riskLevel: row.risk_level,
    riskReasons: parsedReasons,
    authMethod: row.auth_method,
    feeProofStatus: row.feeproof_status,
    gatewayReference: row.gateway_reference,
    note: row.note,
    isSample: Boolean(row.is_sample),
    date: row.created_at,
  };
}

export default router;
