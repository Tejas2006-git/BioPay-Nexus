import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './env.js';

const dataDir = path.dirname(config.dbPath);
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

export const db = new DatabaseSync(config.dbPath);

// Enable WAL mode & foreign keys for reliability and atomic operations
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'institution', 'admin')),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
      failed_login_attempts INTEGER NOT NULL DEFAULT 0,
      last_login_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS institutions (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      upi_id TEXT NOT NULL,
      email TEXT NOT NULL,
      owner_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('verified', 'pending', 'rejected')),
      public_key_pem TEXT NOT NULL,
      private_key_pem TEXT NOT NULL,
      verified_by TEXT,
      verified_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id TEXT PRIMARY KEY,
      invoice_number TEXT NOT NULL UNIQUE,
      institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
      student_id TEXT NOT NULL,
      student_name TEXT NOT NULL,
      amount REAL NOT NULL,
      due_date TEXT NOT NULL,
      description TEXT DEFAULT '',
      upi_id TEXT NOT NULL,
      canonical_payload TEXT NOT NULL,
      signature TEXT NOT NULL,
      qr_payload TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid', 'paid', 'cancelled', 'expired')),
      paid_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      paid_transaction_id TEXT,
      paid_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      invoice_id TEXT REFERENCES invoices(id) ON DELETE SET NULL,
      recipient TEXT NOT NULL,
      upi_id TEXT DEFAULT '',
      amount REAL NOT NULL,
      type TEXT NOT NULL DEFAULT 'Fee Payment',
      payment_mode TEXT NOT NULL DEFAULT 'SIMULATED',
      status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'pending', 'successful', 'failed', 'cancelled', 'refunded')),
      risk_score INTEGER NOT NULL DEFAULT 0,
      risk_level TEXT NOT NULL DEFAULT 'low' CHECK (risk_level IN ('low', 'medium', 'high')),
      risk_reasons TEXT NOT NULL DEFAULT '[]',
      auth_method TEXT NOT NULL DEFAULT 'NON-BIOMETRIC',
      feeproof_status TEXT NOT NULL DEFAULT 'UNSIGNED',
      gateway_reference TEXT,
      note TEXT DEFAULT '',
      is_sample INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS webauthn_credentials (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      credential_id TEXT NOT NULL UNIQUE,
      public_key TEXT NOT NULL,
      counter INTEGER NOT NULL DEFAULT 0,
      transports TEXT DEFAULT '[]',
      device_name TEXT DEFAULT 'Platform Authenticator',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS webauthn_challenges (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      challenge TEXT NOT NULL,
      purpose TEXT NOT NULL CHECK (purpose IN ('registration', 'authentication')),
      payment_hash TEXT DEFAULT '',
      expires_at TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS security_alerts (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      transaction_id TEXT REFERENCES transactions(id) ON DELETE SET NULL,
      alert_type TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      reason TEXT NOT NULL,
      risk_level TEXT NOT NULL CHECK (risk_level IN ('low', 'medium', 'high')),
      recommended_action TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
      resolved_by TEXT,
      resolved_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      resource TEXT NOT NULL,
      details TEXT DEFAULT '',
      ip_address TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payee_passports (
      id TEXT PRIMARY KEY,
      merchant_name TEXT NOT NULL,
      upi_id TEXT NOT NULL UNIQUE,
      category TEXT DEFAULT 'General Merchant',
      verification_status TEXT NOT NULL DEFAULT 'verified' CHECK (verification_status IN ('verified', 'unverified', 'flagged')),
      verification_source TEXT NOT NULL DEFAULT 'BioPay Registry',
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payment_intents (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      transaction_ref TEXT NOT NULL UNIQUE,
      recipient_name TEXT NOT NULL,
      upi_id TEXT NOT NULL,
      amount REAL NOT NULL,
      invoice_ref TEXT DEFAULT '',
      signature TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'locked' CHECK (status IN ('locked', 'used', 'invalidated', 'expired')),
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS fraud_evidence (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      incident_type TEXT NOT NULL,
      recipient TEXT DEFAULT '',
      upi_id TEXT DEFAULT '',
      amount REAL DEFAULT 0,
      transaction_ref TEXT DEFAULT '',
      warnings_json TEXT DEFAULT '[]',
      qr_snapshot TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS subscriptions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      merchant_name TEXT NOT NULL,
      upi_id TEXT NOT NULL,
      amount REAL NOT NULL,
      previous_amount REAL,
      billing_cycle TEXT NOT NULL DEFAULT 'Monthly',
      next_renewal_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'cancelled')),
      created_at TEXT NOT NULL
    );
  `);
}

export function logAudit(userId, action, resource, details = '', ipAddress = '') {
  try {
    const id = 'AUD_' + Date.now().toString(36).toUpperCase() + '_' + Math.random().toString(36).slice(2, 6).toUpperCase();
    db.prepare(`
      INSERT INTO audit_logs (id, user_id, action, resource, details, ip_address, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, userId || null, action, resource, typeof details === 'string' ? details : JSON.stringify(details), ipAddress, new Date().toISOString());
  } catch (err) {
    console.error('Audit log error:', err.message);
  }
}

export function createSecurityAlert({ userId = null, transactionId = null, alertType, title, description, reason, riskLevel, recommendedAction }) {
  const id = 'ALT_' + Date.now().toString(36).toUpperCase() + '_' + Math.random().toString(36).slice(2, 6).toUpperCase();
  db.prepare(`
    INSERT INTO security_alerts (id, user_id, transaction_id, alert_type, title, description, reason, risk_level, recommended_action, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)
  `).run(id, userId, transactionId, alertType, title, description, reason, riskLevel, recommendedAction, new Date().toISOString());
  return id;
}
