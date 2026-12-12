import { db } from '../config/database.js';

const SUSPICIOUS_KEYWORDS = [
  'lottery', 'winner', 'prize', 'crypto', 'casino', 'betting', 'urgent transfer',
  'refund fee', 'processing charge', 'unknown', 'temp', 'test vendor', 'gift card'
];

/**
 * FraudShield Explainable Rule-Based Risk Engine (v1)
 * Modular interface designed for future drop-in ML fraud model integration.
 * Note: This engine uses deterministic, explainable rules (not a trained ML model).
 */
export function assessTransactionRisk({
  userId,
  amount,
  recipient,
  upiId = '',
  description = '',
  invoiceId = null,
  feeProofStatus = 'UNSIGNED',
  originalRecipient = null,
}) {
  let score = 0;
  const reasons = [];
  const indicators = [];

  const numericAmount = Number(amount) || 0;
  const cleanRecipient = String(recipient || '').trim();
  const cleanUpi = String(upiId || '').trim().toLowerCase();
  const cleanDesc = String(description || '').trim().toLowerCase();

  // 1. Transaction Amount Analysis
  if (numericAmount <= 0) {
    score += 20;
    reasons.push('Invalid or zero transaction amount.');
    indicators.push('INVALID_AMOUNT');
  } else if (numericAmount > 100000) {
    score += 35;
    reasons.push(`High value transaction (₹${numericAmount.toLocaleString('en-IN')}) exceeds ₹1,00,000 threshold.`);
    indicators.push('HIGH_VALUE_GT_100K');
  } else if (numericAmount > 50000) {
    score += 20;
    reasons.push(`Elevated amount (₹${numericAmount.toLocaleString('en-IN')}) exceeds ₹50,000 threshold.`);
    indicators.push('ELEVATED_AMOUNT_GT_50K');
  } else if (numericAmount > 25000) {
    score += 8;
    indicators.push('MODERATE_AMOUNT');
  }

  // 2. FeeProof Verification & Institution Registry Check
  const verifiedInst = db.prepare(`
    SELECT id, name, status FROM institutions
    WHERE (LOWER(upi_id) = ? OR LOWER(name) = ?) AND status = 'verified'
  `).get(cleanUpi, cleanRecipient.toLowerCase());

  if (feeProofStatus === 'VERIFIED') {
    score = Math.max(0, score - 10);
    indicators.push('FEEPROOF_CRYPTO_VERIFIED');
  } else if (feeProofStatus === 'BLOCKED') {
    score += 75;
    reasons.push('FeeProof cryptographic verification FAILED or invoice was tampered/duplicate.');
    indicators.push('FEEPROOF_BLOCKED');
  } else if (!verifiedInst) {
    score += 22;
    reasons.push(`Recipient "${cleanRecipient || 'Unknown'}" is not a verified institution in the BioPay registry.`);
    indicators.push('UNVERIFIED_RECIPIENT');
  }

  // 3. Unusual or Malformed UPI ID Analysis
  const upiRegex = /^[a-z0-9._-]{2,64}@[a-z]{2,32}$/;
  if (!cleanUpi) {
    score += 15;
    reasons.push('No UPI ID provided for beneficiary verification.');
    indicators.push('MISSING_UPI_ID');
  } else if (!upiRegex.test(cleanUpi)) {
    score += 25;
    reasons.push(`UPI ID "${cleanUpi}" has an unusual or malformed format.`);
    indicators.push('MALFORMED_UPI_ID');
  } else if (/unknown|temp|test|fake|scam|xyz/i.test(cleanUpi)) {
    score += 35;
    reasons.push(`UPI ID "${cleanUpi}" matches high-risk suspicious naming patterns.`);
    indicators.push('SUSPICIOUS_UPI_PATTERN');
  }

  // 4. Suspicious Transaction Description
  const matchedKeywords = SUSPICIOUS_KEYWORDS.filter(
    (kw) => cleanDesc.includes(kw) || cleanRecipient.toLowerCase().includes(kw)
  );
  if (matchedKeywords.length > 0) {
    score += 30;
    reasons.push(`Suspicious keywords detected (${matchedKeywords.join(', ')}).`);
    indicators.push('SUSPICIOUS_DESCRIPTION');
  }

  // 5. Recipient Modification Check
  if (originalRecipient && originalRecipient.toLowerCase() !== cleanRecipient.toLowerCase()) {
    score += 25;
    reasons.push(`Recipient was modified from "${originalRecipient}" to "${cleanRecipient}".`);
    indicators.push('RECIPIENT_MODIFIED');
  }

  // 6. User History Checks (Frequency, Repeated Failures, Duplicate Invoice, Amount Spike)
  if (userId) {
    const oneHourAgo = new Date(Date.now() - 3600 * 1000).toISOString();
    const recentTxns = db.prepare(`
      SELECT amount, status, recipient, created_at FROM transactions
      WHERE user_id = ? AND is_sample = 0 AND created_at >= ?
    `).all(userId, oneHourAgo);

    if (recentTxns.length >= 5) {
      score += 20;
      reasons.push(`High transaction velocity: ${recentTxns.length} transactions in the last hour.`);
      indicators.push('HIGH_VELOCITY_1H');
    }

    const recentFailures = db.prepare(`
      SELECT COUNT(*) as cnt FROM transactions
      WHERE user_id = ? AND status = 'failed' AND created_at >= ?
    `).get(userId, new Date(Date.now() - 24 * 3600 * 1000).toISOString());

    if (recentFailures && recentFailures.cnt >= 2) {
      score += 20;
      reasons.push(`User has ${recentFailures.cnt} failed payment attempts in the last 24 hours.`);
      indicators.push('REPEATED_FAILED_ATTEMPTS');
    }

    const avgRow = db.prepare(`
      SELECT AVG(amount) as avg_amt, COUNT(*) as cnt FROM transactions
      WHERE user_id = ? AND status = 'successful'
    `).get(userId);

    if (avgRow && avgRow.cnt >= 2 && avgRow.avg_amt > 0 && numericAmount > avgRow.avg_amt * 3 && numericAmount > 25000) {
      score += 15;
      reasons.push(`Amount is more than 3x your historical average (₹${Math.round(avgRow.avg_amt).toLocaleString('en-IN')}).`);
      indicators.push('UNUSUAL_AMOUNT_SPIKE');
    }

    if (invoiceId) {
      const inv = db.prepare('SELECT status FROM invoices WHERE id = ?').get(invoiceId);
      if (inv && inv.status === 'paid') {
        score += 60;
        reasons.push('Duplicate invoice detected: this invoice has already been paid.');
        indicators.push('DUPLICATE_INVOICE');
      }
    }
  }

  // 7. Contextual Late-Night Signal in IST (12:00 AM – 5:00 AM Asia/Kolkata)
  const istHour = Number(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      hour: 'numeric',
      hour12: false,
    }).format(new Date())
  ) % 24;
  if (istHour >= 0 && istHour < 5 && score >= 15) {
    score += 5;
    reasons.push('Contextual note: transaction initiated during late-night hours (00:00–05:00 IST).');
    indicators.push('OFF_HOURS_ACTIVITY');
  }

  score = Math.min(Math.max(Math.round(score), 0), 100);

  let category = 'LOW';
  let level = 'low';
  let recommendedAction = 'Allow normal confirmation after device verification.';
  let requiredVerification = 'WEBAUTHN_OR_PASSWORD';

  if (score >= 60) {
    category = 'HIGH';
    level = 'high';
    recommendedAction = 'Block standard flow pending password re-entry AND fresh device biometric/passkey verification.';
    requiredVerification = 'PASSWORD_AND_FRESH_WEBAUTHN';
  } else if (score >= 30) {
    category = 'MEDIUM';
    level = 'medium';
    recommendedAction = 'Display risk warning and require explicit user confirmation + device verification.';
    requiredVerification = 'EXPLICIT_CONFIRM_AND_WEBAUTHN';
  }

  if (reasons.length === 0) {
    reasons.push('Verified recipient or normal transaction profile with no anomalies detected.');
  }

  return {
    score,
    category,
    level,
    reasons,
    indicators,
    recommendedAction,
    requiredVerification,
    requiresAdditionalAuth: score >= 60,
    isRuleBased: true,
    engineName: 'FraudShield Rule-Based Engine v1.0 (Non-ML)',
  };
}
