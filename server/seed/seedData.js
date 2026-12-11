import bcrypt from 'bcryptjs';
import { db } from '../config/database.js';
import { generateInstitutionKeyPair, createSignedInvoice } from '../services/feeproofService.js';

export async function seedDemoDataIfEmpty() {
  const userCount = db.prepare('SELECT COUNT(*) as cnt FROM users').get().cnt;
  if (userCount === 0) {
    await seedDemoData();
  }
  seedUniversalTrustData();
}

export async function resetAndSeedDemoData() {
  db.exec(`
    DELETE FROM subscriptions;
    DELETE FROM fraud_evidence;
    DELETE FROM payment_intents;
    DELETE FROM payee_passports;
    DELETE FROM audit_logs;
    DELETE FROM security_alerts;
    DELETE FROM webauthn_challenges;
    DELETE FROM webauthn_credentials;
    DELETE FROM transactions;
    DELETE FROM invoices;
    DELETE FROM institutions;
    DELETE FROM users;
  `);
  await seedDemoData();
  seedUniversalTrustData();
}

function seedUniversalTrustData() {
  const passportCount = db.prepare('SELECT COUNT(*) as cnt FROM payee_passports').get().cnt;
  const now = new Date().toISOString();

  if (passportCount === 0) {
    const insertPassport = db.prepare(`
      INSERT INTO payee_passports (id, merchant_name, upi_id, category, verification_status, verification_source, notes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertPassport.run('PP_001', 'ABC Services', 'abc.services@okaxis', 'Home & Utility Services', 'verified', 'BioPay Merchant Registry', 'Verified service provider', now);
    insertPassport.run('PP_002', 'Metro Water Board', 'metrowater@okicici', 'Public Utility', 'verified', 'Municipal Utility Registry', 'Official civic water billing', now);
    insertPassport.run('PP_003', 'City Power Utility', 'citypower@oksbi', 'Electricity', 'verified', 'State Utility Registry', 'Verified electricity board', now);
    insertPassport.run('PP_004', 'FreshMart Groceries', 'freshmart@okhdfc', 'Retail & Groceries', 'verified', 'BioPay Merchant Registry', 'Verified retail store', now);
    insertPassport.run('PP_005', 'Unknown Vendor XYZ', 'unknownvendor@okhdfc', 'Unverified', 'flagged', 'FraudShield Community Watch', 'Flagged for suspicious payment patterns', now);
  }

  const subCount = db.prepare('SELECT COUNT(*) as cnt FROM subscriptions').get().cnt;
  if (subCount === 0) {
    const cust = db.prepare("SELECT id FROM users WHERE email = 'alex@biopay.demo'").get();
    if (cust) {
      const inThreeDays = new Date(Date.now() + 86400000 * 3).toISOString().slice(0, 10);
      const inTwelveDays = new Date(Date.now() + 86400000 * 12).toISOString().slice(0, 10);
      const insertSub = db.prepare(`
        INSERT INTO subscriptions (id, user_id, merchant_name, upi_id, amount, previous_amount, billing_cycle, next_renewal_date, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
      `);
      insertSub.run('SUB_001', cust.id, 'CloudStream Pro', 'cloudstream@okaxis', 649, 499, 'Monthly', inThreeDays, now);
      insertSub.run('SUB_002', cust.id, 'FitLife Gym', 'fitlife@okicici', 1500, 1500, 'Monthly', inTwelveDays, now);
      insertSub.run('SUB_003', cust.id, 'CloudStream Pro', 'cloudstream.dup@okaxis', 649, 649, 'Monthly', inThreeDays, now);
    }
  }
}

async function seedDemoData() {
  const now = new Date().toISOString();
  const customerPassHash = await bcrypt.hash('Demo@1234', 10);
  const instPassHash = await bcrypt.hash('Inst@1234', 10);
  const adminPassHash = await bcrypt.hash('Admin@1234', 10);

  // 1. Seed Demo Users (Customer, Institution Admin, Platform Admin)
  const insertUser = db.prepare(`
    INSERT INTO users (id, name, email, phone, password_hash, role, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'active', ?)
  `);

  insertUser.run('USR_DEMO_CUST', 'Alex Johnson', 'alex@biopay.demo', '+91 98765 43210', customerPassHash, 'customer', now);
  insertUser.run('USR_DEMO_INST', 'IIT Bombay Registrar', 'admin@iitb.demo', '+91 22 2572 2545', instPassHash, 'institution', now);
  insertUser.run('USR_DEMO_ADMIN', 'System Security Admin', 'admin@biopay.demo', '+91 80 2852 4466', adminPassHash, 'admin', now);

  // 2. Seed Institutions with ECDSA P-256 Keypairs
  const iitbKeys = generateInstitutionKeyPair();
  const duKeys = generateInstitutionKeyPair();
  const horizonKeys = generateInstitutionKeyPair();

  const insertInst = db.prepare(`
    INSERT INTO institutions (
      id, name, code, upi_id, email, owner_user_id, status,
      public_key_pem, private_key_pem, verified_by, verified_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertInst.run(
    'INST_IITB',
    'IIT Bombay',
    'IITB001',
    'iitb.fees@oksbi',
    'fees@iitb.ac.in',
    'USR_DEMO_INST',
    'verified',
    iitbKeys.publicKeyPem,
    iitbKeys.privateKeyPem,
    'USR_DEMO_ADMIN',
    now,
    now
  );

  insertInst.run(
    'INST_DU',
    'Delhi University',
    'DELU002',
    'delhi.univ@okaxis',
    'accounts@du.ac.in',
    'USR_DEMO_INST',
    'verified',
    duKeys.publicKeyPem,
    duKeys.privateKeyPem,
    'USR_DEMO_ADMIN',
    now,
    now
  );

  insertInst.run(
    'INST_HORIZON',
    'Horizon Tech Academy',
    'HTA003',
    'horizon.academy@okicici',
    'billing@horizontech.edu',
    'USR_DEMO_INST',
    'pending',
    horizonKeys.publicKeyPem,
    horizonKeys.privateKeyPem,
    null,
    null,
    now
  );

  // 3. Seed FeeProof Cryptographically Signed Invoices
  const futureDate = new Date(Date.now() + 86400000 * 30).toISOString().slice(0, 10);
  const pastDate = new Date(Date.now() - 86400000 * 10).toISOString().slice(0, 10);

  createSignedInvoice({
    institutionId: 'INST_IITB',
    invoiceNumber: 'IITB/2026/SEM4-001',
    studentId: '24B1042',
    studentName: 'Alex Johnson',
    amount: 45000,
    dueDate: futureDate,
    description: 'B.Tech Semester IV Tuition & Hostel Fee',
    upiId: 'iitb.fees@oksbi',
  });

  const paidDuInv = createSignedInvoice({
    institutionId: 'INST_DU',
    invoiceNumber: 'DU/2026/PAID-777',
    studentId: 'DU2026991',
    studentName: 'Alex Johnson',
    amount: 18500,
    dueDate: futureDate,
    description: 'Annual Library & Examination Fee (Already Settled)',
    upiId: 'delhi.univ@okaxis',
  });

  createSignedInvoice({
    institutionId: 'INST_DU',
    invoiceNumber: 'DU/2026/LAB-204',
    studentId: 'DU2026991',
    studentName: 'Alex Johnson',
    amount: 12000,
    dueDate: futureDate,
    description: 'Computer Science Lab & Project Fee',
    upiId: 'delhi.univ@okaxis',
  });

  createSignedInvoice({
    institutionId: 'INST_IITB',
    invoiceNumber: 'IITB/2026/EXP-099',
    studentId: '24B1042',
    studentName: 'Alex Johnson',
    amount: 5500,
    dueDate: pastDate,
    description: 'Late Sports Complex Membership (Expired)',
    upiId: 'iitb.fees@oksbi',
  });

  // 4. Mark paidDuInv as already paid & seed sample transactions
  const txn1Time = new Date(Date.now() - 86400000 * 3).toISOString();
  db.prepare(`
    UPDATE invoices SET status = 'paid', paid_by_user_id = 'USR_DEMO_CUST', paid_transaction_id = 'TXN_SAMPLE_001', paid_at = ?
    WHERE id = ?
  `).run(txn1Time, paidDuInv.id);

  const insertTxn = db.prepare(`
    INSERT INTO transactions (
      id, user_id, invoice_id, recipient, upi_id, amount, type,
      payment_mode, status, risk_score, risk_level, risk_reasons,
      auth_method, feeproof_status, gateway_reference, note, is_sample, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'SIMULATED', ?, ?, ?, ?, ?, ?, NULL, ?, 1, ?)
  `);

  insertTxn.run(
    'TXN_SAMPLE_001',
    'USR_DEMO_CUST',
    paidDuInv.id,
    'Delhi University',
    'delhi.univ@okaxis',
    18500,
    'FeeProof Invoice',
    'successful',
    5,
    'low',
    JSON.stringify(['Verified institution and valid FeeProof ECDSA P-256 signature.']),
    'WEBAUTHN_PLATFORM_AUTHENTICATOR',
    'VERIFIED',
    'Sample FeeProof payment (already settled for duplicate payment demo)',
    txn1Time
  );

  insertTxn.run(
    'TXN_SAMPLE_002',
    'USR_DEMO_CUST',
    null,
    'Metro Water Board',
    'metrowater@okicici',
    3200,
    'UPI QR Payment',
    'successful',
    22,
    'low',
    JSON.stringify(['Recipient is not in the verified institution database.']),
    'NON-BIOMETRIC_PASSWORD',
    'UNSIGNED',
    'Sample unsigned UPI QR payment',
    new Date(Date.now() - 86400000 * 2).toISOString()
  );

  insertTxn.run(
    'TXN_SAMPLE_003',
    'USR_DEMO_CUST',
    null,
    'Unknown Vendor XYZ',
    'unknownvendor@okhdfc',
    95000,
    'Direct Transfer',
    'failed',
    82,
    'high',
    JSON.stringify([
      'Elevated amount (₹95,000) exceeds ₹50,000 threshold.',
      'Recipient "Unknown Vendor XYZ" is not a verified institution.',
      'UPI ID "unknownvendor@okhdfc" matches high-risk suspicious naming patterns.'
    ]),
    'NON-BIOMETRIC_PASSWORD',
    'UNSIGNED',
    'Blocked high-risk sample transfer',
    new Date(Date.now() - 86400000).toISOString()
  );

  insertTxn.run(
    'TXN_SAMPLE_004',
    'USR_DEMO_CUST',
    null,
    'CBSE Exam Board',
    'cbse.fees@okaxis',
    2500,
    'OCR Invoice',
    'pending',
    32,
    'medium',
    JSON.stringify(['OCR-extracted invoice is unsigned and not verified by FeeProof.']),
    'NON-BIOMETRIC_PASSWORD',
    'UNSIGNED',
    'Sample pending OCR fee payment',
    new Date(Date.now() - 3600000 * 6).toISOString()
  );

  // 5. Seed initial Security Alerts
  const insertAlert = db.prepare(`
    INSERT INTO security_alerts (
      id, user_id, transaction_id, alert_type, title, description,
      reason, risk_level, recommended_action, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)
  `);

  insertAlert.run(
    'ALT_SAMPLE_001',
    'USR_DEMO_CUST',
    'TXN_SAMPLE_003',
    'HIGH_RISK_TRANSACTION',
    'High-Risk Unknown Vendor Attempt',
    'Attempted ₹95,000 transfer to Unknown Vendor XYZ (unknownvendor@okhdfc).',
    'FraudShield score 82/100: Unverified recipient + suspicious UPI pattern + high amount.',
    'high',
    'Block transfer and verify beneficiary out-of-band.',
    new Date(Date.now() - 86400000).toISOString()
  );

  insertAlert.run(
    'ALT_SAMPLE_002',
    'USR_DEMO_INST',
    null,
    'INSTITUTION_PENDING_REVIEW',
    'New Institution Awaiting Verification',
    'Horizon Tech Academy (HTA003) registered and requires administrator review.',
    'New institutions cannot issue GREEN verified FeeProof invoices until approved.',
    'medium',
    'Inspect institution credentials in Admin Portal and mark Verified or Rejected.',
    new Date(Date.now() - 3600000 * 12).toISOString()
  );
}
