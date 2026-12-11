import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { db, createSecurityAlert, logAudit } from '../config/database.js';

export function generateInstitutionKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'prime256v1', // ECDSA P-256
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  return { publicKeyPem: publicKey, privateKeyPem: privateKey };
}

export function canonicalizeInvoicePayload({
  invoiceId,
  invoiceNumber,
  institutionId,
  studentId,
  studentName,
  amount,
  dueDate,
  upiId,
}) {
  // Deterministic sorted-key JSON canonicalization
  const canonicalObj = {
    amount: Number(Number(amount).toFixed(2)),
    dueDate: String(dueDate),
    institutionId: String(institutionId),
    invoiceId: String(invoiceId),
    invoiceNumber: String(invoiceNumber),
    studentId: String(studentId),
    studentName: String(studentName),
    upiId: String(upiId).toLowerCase(),
  };
  return JSON.stringify(canonicalObj);
}

export function signInvoicePayload(canonicalPayload, privateKeyPem) {
  const sign = crypto.createSign('SHA256');
  sign.update(canonicalPayload);
  sign.end();
  return sign.sign(privateKeyPem, 'base64');
}

export function verifyInvoiceSignature(canonicalPayload, signatureBase64, publicKeyPem) {
  try {
    const verify = crypto.createVerify('SHA256');
    verify.update(canonicalPayload);
    verify.end();
    return verify.verify(publicKeyPem, signatureBase64, 'base64');
  } catch {
    return false;
  }
}

export async function generateFeeProofQRDataUrl(qrPayloadString) {
  return QRCode.toDataURL(qrPayloadString, {
    width: 320,
    margin: 2,
    color: {
      dark: '#050d1f',
      light: '#ffffff',
    },
  });
}

export function createSignedInvoice({
  institutionId,
  invoiceNumber,
  studentId,
  studentName,
  amount,
  dueDate,
  description,
  upiId,
}) {
  const institution = db.prepare('SELECT * FROM institutions WHERE id = ?').get(institutionId);
  if (!institution) {
    throw new Error('Institution not found');
  }

  const invoiceId = 'INV_' + Date.now().toString(36).toUpperCase() + '_' + crypto.randomBytes(2).toString('hex').toUpperCase();
  const effectiveUpi = (upiId || institution.upi_id).trim().toLowerCase();

  const canonicalPayload = canonicalizeInvoicePayload({
    invoiceId,
    invoiceNumber: invoiceNumber.trim(),
    institutionId: institution.id,
    studentId: studentId.trim(),
    studentName: studentName.trim(),
    amount: Number(amount),
    dueDate: dueDate.trim(),
    upiId: effectiveUpi,
  });

  const signature = signInvoicePayload(canonicalPayload, institution.private_key_pem);

  const qrPayloadObj = {
    protocol: 'BIOPAY_FEEPROOF_V1',
    invoiceId,
    invoiceNumber: invoiceNumber.trim(),
    institutionId: institution.id,
    institutionName: institution.name,
    studentId: studentId.trim(),
    studentName: studentName.trim(),
    amount: Number(Number(amount).toFixed(2)),
    dueDate: dueDate.trim(),
    upiId: effectiveUpi,
    signature,
  };

  const qrPayload = JSON.stringify(qrPayloadObj);
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO invoices (
      id, invoice_number, institution_id, student_id, student_name,
      amount, due_date, description, upi_id, canonical_payload,
      signature, qr_payload, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unpaid', ?)
  `).run(
    invoiceId,
    invoiceNumber.trim(),
    institution.id,
    studentId.trim(),
    studentName.trim(),
    Number(Number(amount).toFixed(2)),
    dueDate.trim(),
    description || '',
    effectiveUpi,
    canonicalPayload,
    signature,
    qrPayload,
    now
  );

  return db.prepare(`
    SELECT i.*, inst.name AS institution_name, inst.status AS institution_status
    FROM invoices i
    JOIN institutions inst ON i.institution_id = inst.id
    WHERE i.id = ?
  `).get(invoiceId);
}

/**
 * Full FeeProof verification pipeline.
 * Returns status: 'GREEN' (VERIFIED), 'RED' (BLOCKED), or 'YELLOW' (PENDING)
 */
export function verifyFeeProofInvoice({
  invoiceId,
  presentedAmount,
  presentedUpiId,
  presentedStudentId,
  presentedSignature,
  userId = null,
}) {
  if (!invoiceId) {
    return {
      verdict: 'RED',
      statusLabel: 'BLOCKED',
      verified: false,
      reason: 'Missing FeeProof Invoice ID.',
      checks: {
        invoiceFound: false,
        signatureValid: false,
        institutionVerified: false,
        notExpired: false,
        notPaid: false,
        notCancelled: false,
        detailsMatch: false,
      },
    };
  }

  const invoice = db.prepare(`
    SELECT i.*, inst.name AS institution_name, inst.status AS institution_status, inst.public_key_pem
    FROM invoices i
    JOIN institutions inst ON i.institution_id = inst.id
    WHERE i.id = ? OR i.invoice_number = ?
  `).get(invoiceId, invoiceId);

  if (!invoice) {
    return {
      verdict: 'RED',
      statusLabel: 'BLOCKED',
      verified: false,
      reason: 'Invoice record does not exist in FeeProof registry.',
      checks: {
        invoiceFound: false,
        signatureValid: false,
        institutionVerified: false,
        notExpired: false,
        notPaid: false,
        notCancelled: false,
        detailsMatch: false,
      },
    };
  }

  // Reconstruct canonical payload from presented values (or stored values if not overridden)
  const checkAmount = presentedAmount !== undefined && presentedAmount !== null ? Number(presentedAmount) : Number(invoice.amount);
  const checkUpi = presentedUpiId ? String(presentedUpiId).trim().toLowerCase() : invoice.upi_id;
  const checkStudentId = presentedStudentId ? String(presentedStudentId).trim() : invoice.student_id;
  const checkSignature = presentedSignature || invoice.signature;

  const candidateCanonical = canonicalizeInvoicePayload({
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoice_number,
    institutionId: invoice.institution_id,
    studentId: checkStudentId,
    studentName: invoice.student_name,
    amount: checkAmount,
    dueDate: invoice.due_date,
    upiId: checkUpi,
  });

  const signatureValid = verifyInvoiceSignature(candidateCanonical, checkSignature, invoice.public_key_pem);
  const detailsMatch =
    Number(checkAmount.toFixed(2)) === Number(Number(invoice.amount).toFixed(2)) &&
    checkUpi === invoice.upi_id.toLowerCase() &&
    checkStudentId === invoice.student_id;

  const institutionVerified = invoice.institution_status === 'verified';
  const today = new Date().toISOString().slice(0, 10);
  const notExpired = invoice.status !== 'expired' && invoice.due_date >= today;
  const notPaid = invoice.status !== 'paid';
  const notCancelled = invoice.status !== 'cancelled';

  const checks = {
    invoiceFound: true,
    signatureValid,
    detailsMatch,
    institutionVerified,
    notExpired,
    notPaid,
    notCancelled,
  };

  // Tampered or invalid signature -> RED BLOCKED + Security Alert
  if (!signatureValid || !detailsMatch) {
    const reason = !detailsMatch
      ? `Tampered invoice detected: presented details (Amount: ₹${checkAmount}, UPI: ${checkUpi}) do not match cryptographically signed record (Amount: ₹${invoice.amount}, UPI: ${invoice.upi_id}).`
      : 'ECDSA P-256 digital signature verification failed. Invoice payload may have been forged or altered.';

    createSecurityAlert({
      userId,
      alertType: 'TAMPERED_INVOICE',
      title: 'Tampered FeeProof Invoice Blocked',
      description: `Verification blocked for invoice ${invoice.invoice_number} (${invoice.institution_name}).`,
      reason,
      riskLevel: 'high',
      recommendedAction: 'Reject payment immediately and notify the issuing institution.',
    });
    logAudit(userId, 'FEEPROOF_TAMPER_DETECTED', `invoice:${invoice.id}`, { checkAmount, checkUpi, expectedAmount: invoice.amount });

    return {
      verdict: 'RED',
      statusLabel: 'BLOCKED',
      verified: false,
      reason,
      invoice: sanitizeInvoice(invoice),
      checks,
    };
  }

  // Already paid -> RED BLOCKED (Duplicate Payment Prevention) + Security Alert
  if (!notPaid) {
    const reason = `Duplicate payment blocked: Invoice ${invoice.invoice_number} was already paid on ${invoice.paid_at ? new Date(invoice.paid_at).toLocaleString('en-IN') : 'an earlier date'}.`;
    createSecurityAlert({
      userId,
      alertType: 'DUPLICATE_INVOICE',
      title: 'Duplicate Invoice Payment Attempt',
      description: `Attempted to pay already-settled invoice ${invoice.invoice_number}.`,
      reason,
      riskLevel: 'high',
      recommendedAction: 'Block duplicate settlement and show original receipt reference.',
    });
    logAudit(userId, 'FEEPROOF_DUPLICATE_BLOCKED', `invoice:${invoice.id}`, { paidTransactionId: invoice.paid_transaction_id });

    return {
      verdict: 'RED',
      statusLabel: 'BLOCKED',
      verified: false,
      reason,
      invoice: sanitizeInvoice(invoice),
      checks,
    };
  }

  if (!notCancelled) {
    return {
      verdict: 'RED',
      statusLabel: 'BLOCKED',
      verified: false,
      reason: `Invoice ${invoice.invoice_number} has been cancelled by ${invoice.institution_name}.`,
      invoice: sanitizeInvoice(invoice),
      checks,
    };
  }

  if (!notExpired) {
    return {
      verdict: 'RED',
      statusLabel: 'BLOCKED',
      verified: false,
      reason: `Invoice ${invoice.invoice_number} expired on ${invoice.due_date}. Contact ${invoice.institution_name} for a re-issued invoice.`,
      invoice: sanitizeInvoice(invoice),
      checks,
    };
  }

  // Pending institution verification -> YELLOW PENDING
  if (!institutionVerified) {
    return {
      verdict: 'YELLOW',
      statusLabel: 'PENDING',
      verified: false,
      reason: `Invoice signature is valid, but institution "${invoice.institution_name}" is currently "${invoice.institution_status}" and awaiting administrator verification.`,
      invoice: sanitizeInvoice(invoice),
      checks,
    };
  }

  return {
    verdict: 'GREEN',
    statusLabel: 'VERIFIED',
    verified: true,
    reason: 'ECDSA P-256 signature, institution verification, student identity, expiry, and unpaid status all verified.',
    invoice: sanitizeInvoice(invoice),
    checks,
  };
}

export function sanitizeInvoice(invoice) {
  if (!invoice) return null;
  const { public_key_pem, private_key_pem, ...safe } = invoice;
  return safe;
}
