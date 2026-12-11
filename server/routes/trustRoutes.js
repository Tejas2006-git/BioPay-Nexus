import express from 'express';
import crypto from 'node:crypto';
import { db, logAudit, createSecurityAlert } from '../config/database.js';
import { config } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { assessTransactionRisk } from '../services/fraudShieldService.js';

const router = express.Router();

function signIntentPayload(payloadObj) {
  const canonical = JSON.stringify({
    amount: Number(Number(payloadObj.amount).toFixed(2)),
    createdAt: payloadObj.createdAt,
    expiresAt: payloadObj.expiresAt,
    invoiceRef: payloadObj.invoiceRef || '',
    recipientName: payloadObj.recipientName,
    transactionRef: payloadObj.transactionRef,
    upiId: String(payloadObj.upiId).toLowerCase(),
  });
  return crypto.createHmac('sha256', config.jwtSecret).update(canonical).digest('hex');
}

// 1. PAYEE IDENTITY PASSPORT
router.get('/passports', requireAuth, (req, res) => {
  const passports = db.prepare('SELECT id, merchant_name, upi_id, category, verification_status, verification_source, notes FROM payee_passports ORDER BY merchant_name ASC').all();
  res.json({ passports });
});

router.post('/passport/lookup', requireAuth, (req, res) => {
  const { upiId = '', displayedName = '' } = req.body;
  const cleanUpi = String(upiId).trim().toLowerCase();
  const cleanDisplay = String(displayedName).trim();

  if (!cleanUpi && !cleanDisplay) {
    return res.status(400).json({ error: 'Provide a UPI ID or recipient name to verify.' });
  }

  // Check universal payee_passports and verified institutions
  let passport = db.prepare('SELECT * FROM payee_passports WHERE LOWER(upi_id) = ?').get(cleanUpi);
  if (!passport) {
    const inst = db.prepare("SELECT id, name, upi_id, status FROM institutions WHERE LOWER(upi_id) = ? AND status = 'verified'").get(cleanUpi);
    if (inst) {
      passport = {
        id: inst.id,
        merchant_name: inst.name,
        upi_id: inst.upi_id,
        category: 'Verified Organization',
        verification_status: 'verified',
        verification_source: 'BioPay Organization Registry',
        notes: 'Verified organization payee',
      };
    }
  }

  let mismatch = false;
  let mismatchReason = '';

  if (passport && cleanDisplay) {
    const expected = passport.merchant_name.toLowerCase();
    const actual = cleanDisplay.toLowerCase();
    if (!expected.includes(actual) && !actual.includes(expected)) {
      mismatch = true;
      mismatchReason = `Payee mismatch detected: QR/request displays "${cleanDisplay}", but UPI ID "${cleanUpi}" belongs to "${passport.merchant_name}".`;
      createSecurityAlert({
        userId: req.user.id,
        alertType: 'PAYEE_IDENTITY_MISMATCH',
        title: 'Payee Identity Mismatch Detected',
        description: mismatchReason,
        reason: 'Displayed merchant name does not match verified UPI destination.',
        riskLevel: 'high',
        recommendedAction: 'Do not pay until you verify the destination UPI ID directly with the recipient.',
      });
    }
  } else if (!passport && cleanDisplay) {
    // Check if displayed name belongs to a known verified merchant with a DIFFERENT UPI ID!
    const nameMatch = db.prepare('SELECT * FROM payee_passports WHERE LOWER(merchant_name) = ?').get(cleanDisplay.toLowerCase());
    if (nameMatch && nameMatch.upi_id.toLowerCase() !== cleanUpi) {
      mismatch = true;
      mismatchReason = `Impersonation warning: "${cleanDisplay}" is registered to "${nameMatch.upi_id}", NOT "${cleanUpi}".`;
      createSecurityAlert({
        userId: req.user.id,
        alertType: 'PAYEE_IMPERSONATION_WARNING',
        title: 'Merchant UPI Impersonation Warning',
        description: mismatchReason,
        reason: 'Displayed business name maps to a different verified UPI ID.',
        riskLevel: 'high',
        recommendedAction: 'Cancel payment and report suspicious QR/request to Evidence Vault.',
      });
    }
  }

  res.json({
    found: Boolean(passport),
    passport: passport || null,
    verificationStatus: passport ? passport.verification_status : 'unverified',
    mismatch,
    mismatchReason,
    disclaimer: passport
      ? `Identity checked against ${passport.verification_source}.`
      : 'Unverified UPI ID: No trusted registry source confirms this recipient.',
  });
});

// 2. INVOICE CHANGE DETECTIVE
router.post('/invoice-compare', requireAuth, (req, res) => {
  const { original = {}, updated = {} } = req.body;
  const fields = [
    { key: 'amount', label: 'Amount' },
    { key: 'recipient', label: 'Recipient / Business Name' },
    { key: 'upiId', label: 'Destination UPI ID' },
    { key: 'invoiceNo', label: 'Invoice Number' },
    { key: 'dueDate', label: 'Date / Due Date' },
    { key: 'description', label: 'Billing Details' },
  ];

  const changes = [];
  for (const f of fields) {
    const origVal = String(original[f.key] ?? '').trim();
    const updVal = String(updated[f.key] ?? '').trim();
    const isNumeric = f.key === 'amount';
    const different = isNumeric
      ? Number(origVal || 0) !== Number(updVal || 0)
      : origVal.toLowerCase() !== updVal.toLowerCase();

    if (different && (origVal || updVal)) {
      changes.push({
        field: f.key,
        label: f.label,
        originalValue: origVal || '(empty)',
        updatedValue: updVal || '(empty)',
        severity: ['amount', 'upiId', 'recipient'].includes(f.key) ? 'high' : 'medium',
      });
    }
  }

  if (changes.some((c) => c.severity === 'high')) {
    logAudit(req.user.id, 'INVOICE_CHANGE_DETECTED', 'invoice:compare', { changesCount: changes.length }, req.ip);
  }

  res.json({
    hasChanges: changes.length > 0,
    changes,
    summary: changes.length > 0
      ? `${changes.length} field(s) modified between original and updated invoice.`
      : 'No changes detected between the two invoices. Note: OCR alone does not prove issuer authenticity without a digital signature.',
  });
});

// 3. PAYMENT INTENT LOCK
router.post('/intent/lock', requireAuth, (req, res) => {
  const { recipientName, upiId, amount, invoiceRef = '' } = req.body;
  const numericAmount = Number(amount);

  if (!recipientName || !upiId || !Number.isFinite(numericAmount) || numericAmount <= 0) {
    return res.status(400).json({ error: 'Valid recipientName, upiId, and positive amount are required to lock a payment intent.' });
  }

  const id = 'INT_' + Date.now().toString(36).toUpperCase() + '_' + crypto.randomBytes(2).toString('hex').toUpperCase();
  const transactionRef = 'BPN' + Date.now().toString().slice(-8) + crypto.randomBytes(2).toString('hex').toUpperCase();
  const createdAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString(); // 10 min expiry

  const signature = signIntentPayload({
    transactionRef,
    recipientName: recipientName.trim(),
    upiId: upiId.trim().toLowerCase(),
    amount: numericAmount,
    invoiceRef: String(invoiceRef || '').trim(),
    createdAt,
    expiresAt,
  });

  db.prepare(`
    INSERT INTO payment_intents (
      id, user_id, transaction_ref, recipient_name, upi_id, amount,
      invoice_ref, signature, status, expires_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'locked', ?, ?)
  `).run(
    id,
    req.user.id,
    transactionRef,
    recipientName.trim(),
    upiId.trim().toLowerCase(),
    Number(numericAmount.toFixed(2)),
    String(invoiceRef || '').trim(),
    signature,
    expiresAt,
    createdAt
  );

  logAudit(req.user.id, 'PAYMENT_INTENT_LOCKED', `intent:${id}`, { transactionRef, amount: numericAmount, upiId }, req.ip);

  res.status(201).json({
    intent: {
      id,
      transactionRef,
      recipientName: recipientName.trim(),
      upiId: upiId.trim().toLowerCase(),
      amount: Number(numericAmount.toFixed(2)),
      invoiceRef: String(invoiceRef || '').trim(),
      signature,
      status: 'locked',
      expiresAt,
      createdAt,
    },
  });
});

router.post('/intent/verify', requireAuth, (req, res) => {
  const { intentId, recipientName, upiId, amount } = req.body;
  const intent = db.prepare('SELECT * FROM payment_intents WHERE id = ? AND user_id = ?').get(intentId, req.user.id);

  if (!intent) {
    return res.status(404).json({ valid: false, reason: 'Payment intent not found.' });
  }
  if (intent.status === 'invalidated') {
    return res.json({ valid: false, reason: 'Payment intent was invalidated because details changed.' });
  }
  if (intent.status === 'used') {
    return res.json({ valid: false, reason: 'Payment intent has already been used (duplicate blocked).' });
  }
  if (new Date(intent.expires_at) < new Date() || intent.status === 'expired') {
    db.prepare("UPDATE payment_intents SET status = 'expired' WHERE id = ?").run(intent.id);
    return res.json({ valid: false, reason: 'Payment intent has expired. Please create and lock a new payment request.' });
  }

  // Check if details changed
  const detailsChanged =
    Number(Number(amount).toFixed(2)) !== Number(Number(intent.amount).toFixed(2)) ||
    String(upiId || '').trim().toLowerCase() !== intent.upi_id.toLowerCase() ||
    String(recipientName || '').trim().toLowerCase() !== intent.recipient_name.toLowerCase();

  if (detailsChanged) {
    db.prepare("UPDATE payment_intents SET status = 'invalidated' WHERE id = ?").run(intent.id);
    createSecurityAlert({
      userId: req.user.id,
      alertType: 'PAYMENT_INTENT_INVALIDATED',
      title: 'Locked Payment Intent Modified',
      description: `Locked intent ${intent.transaction_ref} (₹${intent.amount} to ${intent.upi_id}) was altered.`,
      reason: 'Payment amount, recipient, or UPI ID changed after locking.',
      riskLevel: 'high',
      recommendedAction: 'Confirm a brand new payment intent before launching any UPI app.',
    });
    return res.json({
      valid: false,
      invalidated: true,
      reason: 'Payment details changed after locking. Existing signed intent invalidated — confirm a new payment request.',
    });
  }

  const expectedSig = signIntentPayload({
    transactionRef: intent.transaction_ref,
    recipientName: intent.recipient_name,
    upiId: intent.upi_id,
    amount: intent.amount,
    invoiceRef: intent.invoice_ref,
    createdAt: intent.created_at,
    expiresAt: intent.expires_at,
  });

  if (expectedSig !== intent.signature) {
    return res.json({ valid: false, reason: 'Payment intent HMAC signature mismatch.' });
  }

  res.json({ valid: true, intent });
});

// 4. SCAM MESSAGE DETECTIVE
router.post('/scam-analyze', requireAuth, (req, res) => {
  const { message = '', url = '', upiId = '' } = req.body;
  const combined = `${message} ${url} ${upiId}`.trim();

  if (!combined) {
    return res.status(400).json({ error: 'Please paste a message, payment link, or UPI ID to analyze.' });
  }

  let score = 0;
  const reasons = [];
  const suspiciousTokens = [];

  const urgentTerms = [
    'urgent', 'immediately', 'account blocked', 'kyc expire', 'suspended',
    'disconnect', 'electricity cut', 'within 10 min', 'within 30 min', 'penalty',
    'lottery', 'congratulations', 'won prize', 'claim reward', 'cashback fee',
    'refund charge', 'verify pin', 'share otp'
  ];
  const impersonationTerms = ['rbi', 'sbi support', 'hdfc kyc', 'icici care', 'customs', 'income tax', 'trai', 'police'];
  const shortUrlDomains = ['bit.ly', 'tinyurl.com', 't.co', 'rb.gy', 'cutt.ly', 'is.gd', 'ow.ly'];

  const lower = combined.toLowerCase();

  urgentTerms.forEach((t) => {
    if (lower.includes(t)) {
      score += 18;
      suspiciousTokens.push(t);
    }
  });
  if (suspiciousTokens.length > 0) {
    reasons.push(`Urgent, threatening, or baiting language detected (${suspiciousTokens.slice(0, 4).join(', ')}).`);
  }

  const impHits = impersonationTerms.filter((t) => lower.includes(t));
  if (impHits.length > 0) {
    score += 25;
    suspiciousTokens.push(...impHits);
    reasons.push(`Possible authority or bank impersonation pattern (${impHits.join(', ')}).`);
  }

  // URL checks
  const urlMatches = combined.match(/https?:\/\/[^\s]+/gi) || [];
  urlMatches.forEach((u) => {
    try {
      const parsed = new URL(u);
      if (shortUrlDomains.some((d) => parsed.hostname.includes(d))) {
        score += 25;
        suspiciousTokens.push(parsed.hostname);
        reasons.push(`Shortened/masked URL detected (${parsed.hostname}) — destination is hidden.`);
      }
      if (parsed.protocol === 'http:') {
        score += 15;
        reasons.push(`Insecure HTTP link (${parsed.hostname}) instead of HTTPS.`);
      }
      if (/upi|pay|kyc|refund|claim/i.test(parsed.hostname) && !parsed.hostname.endsWith('.gov.in')) {
        score += 15;
        reasons.push(`Suspicious payment/KYC domain (${parsed.hostname}).`);
      }
    } catch {
      score += 10;
    }
  });

  if (lower.includes('upi://pay') && lower.includes('am=')) {
    score += 15;
    reasons.push('Contains a direct UPI collect/pay deep link — verify the recipient UPI ID before opening.');
  }

  if (upiId && /unknown|temp|fake|prize|refund|kyc|support/i.test(upiId)) {
    score += 25;
    suspiciousTokens.push(upiId);
    reasons.push(`UPI ID "${upiId}" matches suspicious naming patterns.`);
  }

  score = Math.min(score, 100);
  const riskLevel = score >= 61 ? 'HIGH' : score >= 31 ? 'MEDIUM' : 'LOW';

  if (reasons.length === 0) {
    reasons.push('No strong scam indicators found, but insufficient evidence does not guarantee safety. Always verify the payee independently.');
  }

  const recommendedActions = riskLevel === 'HIGH'
    ? [
        'Do NOT click the link or authorize any UPI PIN/payment.',
        'Save this message to the BioPay Fraud Evidence Vault.',
        'Contact the official organization directly via their verified website or helpline.',
      ]
    : riskLevel === 'MEDIUM'
    ? [
        'Verify the sender identity through an independent official channel.',
        'Run the recipient UPI ID through Payee Identity Passport before paying.',
      ]
    : [
        'Proceed carefully and confirm recipient details inside your UPI app before entering your UPI PIN.',
      ];

  logAudit(req.user.id, 'SCAM_MESSAGE_ANALYZED', 'scam:detective', { riskLevel, score }, req.ip);

  res.json({
    score,
    riskLevel,
    suspiciousTokens: [...new Set(suspiciousTokens)],
    reasons,
    recommendedActions,
    disclaimer: 'Rule-based indicator analysis. Absence of indicators does not prove a message is safe.',
  });
});

// 5. FRAUD EVIDENCE VAULT
router.get('/evidence', requireAuth, (req, res) => {
  const rows = req.user.role === 'admin'
    ? db.prepare('SELECT * FROM fraud_evidence ORDER BY created_at DESC').all()
    : db.prepare('SELECT * FROM fraud_evidence WHERE user_id = ? ORDER BY created_at DESC').all(req.user.id);

  res.json({
    evidence: rows.map((r) => ({
      ...r,
      warnings: JSON.parse(r.warnings_json || '[]'),
    })),
  });
});

router.post('/evidence', requireAuth, (req, res) => {
  const { title, incidentType, recipient = '', upiId = '', amount = 0, transactionRef = '', warnings = [], qrSnapshot = '', notes = '' } = req.body;
  if (!title || !incidentType) {
    return res.status(400).json({ error: 'Incident title and type are required.' });
  }

  const id = 'EVD_' + Date.now().toString(36).toUpperCase() + '_' + crypto.randomBytes(2).toString('hex').toUpperCase();
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO fraud_evidence (
      id, user_id, title, incident_type, recipient, upi_id, amount,
      transaction_ref, warnings_json, qr_snapshot, notes, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    req.user.id,
    title.trim(),
    incidentType.trim(),
    recipient.trim(),
    upiId.trim(),
    Number(amount) || 0,
    transactionRef.trim(),
    JSON.stringify(warnings),
    String(qrSnapshot || '').slice(0, 50000),
    notes.trim(),
    now
  );

  logAudit(req.user.id, 'FRAUD_EVIDENCE_SAVED', `evidence:${id}`, { incidentType, upiId }, req.ip);
  res.status(201).json({
    id,
    message: 'Incident evidence saved securely. Note: Storing evidence aids reporting but does not guarantee recovery of lost funds.',
  });
});

router.delete('/evidence/:id', requireAuth, (req, res) => {
  const row = db.prepare('SELECT id, user_id, title FROM fraud_evidence WHERE id = ?').get(req.params.id);
  if (!row) {
    return res.status(404).json({ error: 'Evidence record not found.' });
  }
  if (req.user.role !== 'admin' && row.user_id !== req.user.id) {
    return res.status(403).json({ error: 'Access denied.' });
  }
  db.prepare('DELETE FROM fraud_evidence WHERE id = ?').run(row.id);
  logAudit(req.user.id, 'FRAUD_EVIDENCE_DELETED', `evidence:${row.id}`, { title: row.title }, req.ip);
  res.json({ message: 'Evidence record deleted.' });
});

// MERCHANT / VPA REPUTATION (based on actual SQLite records)
router.get('/reputation', requireAuth, (req, res) => {
  const upi = String(req.query.upiId || '').trim().toLowerCase();
  if (!upi) {
    return res.status(400).json({ error: 'upiId query parameter is required.' });
  }

  const evidenceCount = db.prepare('SELECT COUNT(*) as cnt FROM fraud_evidence WHERE LOWER(upi_id) = ?').get(upi)?.cnt || 0;
  const txnRows = db.prepare('SELECT status, risk_level FROM transactions WHERE LOWER(upi_id) = ?').all(upi);
  const highRiskCount = txnRows.filter((t) => t.risk_level === 'high').length;
  const passport = db.prepare('SELECT verification_status FROM payee_passports WHERE LOWER(upi_id) = ?').get(upi);

  let reputationStatus = 'No History Available';
  if (evidenceCount > 0 || passport?.verification_status === 'flagged') {
    reputationStatus = 'Reported Suspicious';
  } else if (highRiskCount > 0) {
    reputationStatus = 'Caution';
  } else if (txnRows.length > 0) {
    reputationStatus = 'Limited History';
  }

  res.json({
    upiId: upi,
    reputationStatus,
    evidenceReports: evidenceCount,
    recordedTransactions: txnRows.length,
    highRiskFlags: highRiskCount,
    note: 'Derived strictly from local BioPay Nexus records. Not a real-world bank rating.',
  });
});

// 6. SMART SUBSCRIPTION WATCHDOG
router.get('/subscriptions', requireAuth, (req, res) => {
  const subs = db.prepare('SELECT * FROM subscriptions WHERE user_id = ? ORDER BY next_renewal_date ASC').all(req.user.id);
  const today = new Date();

  // Detect duplicates, price hikes, and upcoming renewals
  const nameCounts = {};
  subs.forEach((s) => {
    if (s.status === 'active') {
      const k = s.merchant_name.toLowerCase();
      nameCounts[k] = (nameCounts[k] || 0) + 1;
    }
  });

  const enriched = subs.map((s) => {
    const alerts = [];
    if (s.status === 'active' && nameCounts[s.merchant_name.toLowerCase()] > 1) {
      alerts.push({ type: 'DUPLICATE', message: `Possible duplicate subscription for ${s.merchant_name}` });
    }
    if (s.previous_amount && Number(s.amount) > Number(s.previous_amount)) {
      const diff = Number(s.amount) - Number(s.previous_amount);
      alerts.push({ type: 'PRICE_INCREASE', message: `Price increased by ₹${diff} (was ₹${s.previous_amount})` });
    }
    const daysUntil = Math.ceil((new Date(s.next_renewal_date) - today) / 86400000);
    if (s.status === 'active' && daysUntil >= 0 && daysUntil <= 7) {
      alerts.push({ type: 'UPCOMING_RENEWAL', message: `Renews in ${daysUntil} day(s) on ${s.next_renewal_date}` });
    }
    return { ...s, alerts };
  });

  res.json({
    subscriptions: enriched,
    disclaimer: 'Watchdog monitors imported/added recurring schedules. BioPay Nexus cannot automatically cancel bank mandates without an authorized bank mandate API.',
  });
});

router.post('/subscriptions', requireAuth, (req, res) => {
  const { merchantName, upiId, amount, previousAmount = null, billingCycle = 'Monthly', nextRenewalDate } = req.body;
  if (!merchantName || !upiId || !amount || !nextRenewalDate) {
    return res.status(400).json({ error: 'Merchant name, UPI ID, amount, and next renewal date are required.' });
  }
  const id = 'SUB_' + Date.now().toString(36).toUpperCase();
  db.prepare(`
    INSERT INTO subscriptions (id, user_id, merchant_name, upi_id, amount, previous_amount, billing_cycle, next_renewal_date, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
  `).run(id, req.user.id, merchantName.trim(), upiId.trim().toLowerCase(), Number(amount), previousAmount ? Number(previousAmount) : Number(amount), billingCycle, nextRenewalDate, new Date().toISOString());

  res.status(201).json({ id, message: 'Subscription added to Watchdog.' });
});

router.patch('/subscriptions/:id', requireAuth, (req, res) => {
  const { status } = req.body;
  if (!['active', 'paused', 'cancelled'].includes(status)) {
    return res.status(400).json({ error: 'Invalid status.' });
  }
  db.prepare('UPDATE subscriptions SET status = ? WHERE id = ? AND user_id = ?').run(status, req.params.id, req.user.id);
  res.json({ message: `Subscription marked as ${status} in Watchdog.` });
});

// 7. UPI APP INTENT LAUNCH & DEMO GATEWAY CALLBACK
router.post('/upi-launch', requireAuth, (req, res) => {
  const { intentId, app = 'generic', recipientName, upiId, amount, note = 'BioPay Verified Payment' } = req.body;

  const intent = intentId
    ? db.prepare('SELECT * FROM payment_intents WHERE id = ? AND user_id = ?').get(intentId, req.user.id)
    : null;

  if (intent && (intent.status !== 'locked' || new Date(intent.expires_at) < new Date())) {
    return res.status(400).json({ error: 'Payment intent is no longer valid or has expired. Lock a fresh intent.' });
  }

  const finalAmount = intent ? intent.amount : Number(amount);
  const finalUpi = intent ? intent.upi_id : String(upiId || '').trim().toLowerCase();
  const finalName = intent ? intent.recipient_name : String(recipientName || '').trim();
  const txnRef = intent ? intent.transaction_ref : 'BPN' + Date.now().toString().slice(-8);

  if (!finalUpi || !finalName || !Number.isFinite(finalAmount) || finalAmount <= 0) {
    return res.status(400).json({ error: 'Valid recipient, UPI ID, and positive amount are required.' });
  }

  const params = new URLSearchParams({
    pa: finalUpi,
    pn: finalName,
    am: Number(finalAmount).toFixed(2),
    cu: 'INR',
    tn: note,
    tr: txnRef,
  });

  const standardUri = `upi://pay?${params.toString()}`;
  const deepLinks = {
    phonepe: `phonepe://pay?${params.toString()}`,
    gpay: `tez://upi/pay?${params.toString()}`,
    paytm: `paytmmp://pay?${params.toString()}`,
    generic: standardUri,
  };

  // Record a PENDING transaction (NEVER mark successful just because user clicked to open a UPI app!)
  const risk = assessTransactionRisk({
    userId: req.user.id,
    amount: finalAmount,
    recipient: finalName,
    upiId: finalUpi,
    description: note,
  });

  const txnId = 'TXN' + Date.now().toString().slice(-8) + crypto.randomBytes(2).toString('hex').toUpperCase();
  db.prepare(`
    INSERT INTO transactions (
      id, user_id, invoice_id, recipient, upi_id, amount, type,
      payment_mode, status, risk_score, risk_level, risk_reasons,
      auth_method, feeproof_status, gateway_reference, note, is_sample, created_at
    ) VALUES (?, ?, NULL, ?, ?, ?, 'UPI Intent Launch', ?, 'pending', ?, ?, ?, 'INTENT_LOCKED', ?, NULL, ?, 0, ?)
  `).run(
    txnId,
    req.user.id,
    finalName,
    finalUpi,
    finalAmount,
    `UPI_INTENT_${app.toUpperCase()}`,
    risk.score,
    risk.level,
    JSON.stringify(risk.reasons),
    intent ? 'INTENT_SIGNED' : 'UNSIGNED',
    `Launched ${app.toUpperCase()} UPI intent (${txnRef}) — awaiting gateway/callback verification`,
    new Date().toISOString()
  );

  if (intent) {
    db.prepare("UPDATE payment_intents SET status = 'used' WHERE id = ?").run(intent.id);
  }

  logAudit(req.user.id, 'UPI_INTENT_LAUNCHED', `transaction:${txnId}`, { app, txnRef, amount: finalAmount }, req.ip);

  res.status(201).json({
    transactionId: txnId,
    transactionRef: txnRef,
    status: 'pending',
    deepLink: deepLinks[app] || standardUri,
    standardUri,
    message: `Payment recorded as PENDING. Complete authorization inside ${app.toUpperCase()}; final status requires gateway callback or server verification.`,
  });
});

// Demo Gateway Callback Simulator (clearly labelled as DEMO MODE)
router.post('/gateway-callback', requireAuth, (req, res) => {
  const { transactionId, outcome = 'successful' } = req.body;
  if (!['successful', 'failed', 'cancelled'].includes(outcome)) {
    return res.status(400).json({ error: 'Invalid callback outcome.' });
  }

  const txn = db.prepare('SELECT * FROM transactions WHERE id = ? AND user_id = ?').get(transactionId, req.user.id);
  if (!txn) {
    return res.status(404).json({ error: 'Pending transaction not found.' });
  }

  db.prepare('UPDATE transactions SET status = ? WHERE id = ?').run(outcome, txn.id);
  logAudit(req.user.id, 'DEMO_GATEWAY_CALLBACK', `transaction:${txn.id}`, { outcome }, req.ip);

  res.json({
    transactionId: txn.id,
    status: outcome,
    mode: 'SIMULATED_DEMO_CALLBACK',
    message: `Demo gateway callback updated transaction to ${outcome.toUpperCase()}. (Real production settlement requires authorized PhonePe/Razorpay merchant webhook verification.)`,
  });
});

export default router;
