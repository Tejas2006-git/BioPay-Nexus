import crypto from 'node:crypto';
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import { db, logAudit, createSecurityAlert } from '../config/database.js';
import { config } from '../config/env.js';

export function computePaymentHash({ recipient = '', upiId = '', amount = 0, invoiceId = '' }) {
  const canonical = JSON.stringify({
    amount: Number(Number(amount).toFixed(2)),
    invoiceId: String(invoiceId || ''),
    recipient: String(recipient || '').trim(),
    upiId: String(upiId || '').trim().toLowerCase(),
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

function getEffectiveRp(req) {
  const origin = req?.headers?.origin;
  let rpID = config.rpId;
  let expectedOrigin = config.rpOrigins;

  if (origin) {
    try {
      const parsed = new URL(origin);
      const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
      const isVercel = parsed.protocol === 'https:' && parsed.hostname.endsWith('.vercel.app');
      if (isLocal || isVercel || config.rpOrigins.includes(origin)) {
        rpID = parsed.hostname;
        if (!expectedOrigin.includes(origin)) {
          expectedOrigin = [...expectedOrigin, origin];
        }
      }
    } catch {
      // Fallback to config defaults
    }
  }
  return { rpID, expectedOrigin };
}

export async function createRegistrationOptions(user, req) {
  const { rpID } = getEffectiveRp(req);
  const existingCreds = db.prepare('SELECT credential_id, transports FROM webauthn_credentials WHERE user_id = ?').all(user.id);

  const options = await generateRegistrationOptions({
    rpName: config.rpName,
    rpID,
    userID: new TextEncoder().encode(user.id),
    userName: user.email,
    userDisplayName: user.name,
    attestationType: 'none',
    excludeCredentials: existingCreds.map((c) => ({
      id: c.credential_id,
      transports: JSON.parse(c.transports || '[]'),
    })),
    authenticatorSelection: {
      residentKey: 'preferred',
      userVerification: 'required',
      authenticatorAttachment: 'platform',
    },
  });

  const challengeId = 'CHL_' + Date.now().toString(36).toUpperCase() + '_' + crypto.randomBytes(3).toString('hex').toUpperCase();
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();

  db.prepare(`
    INSERT INTO webauthn_challenges (id, user_id, challenge, purpose, payment_hash, expires_at, used, created_at)
    VALUES (?, ?, ?, 'registration', '', ?, 0, ?)
  `).run(challengeId, user.id, options.challenge, expiresAt, new Date().toISOString());

  return { options, challengeId };
}

export async function verifyAndSaveRegistration(user, { challengeId, response, deviceName }, req) {
  const { rpID, expectedOrigin } = getEffectiveRp(req);
  const challengeRow = db.prepare(`
    SELECT * FROM webauthn_challenges
    WHERE id = ? AND user_id = ? AND purpose = 'registration'
  `).get(challengeId, user.id);

  if (!challengeRow) {
    throw new Error('Registration challenge not found.');
  }
  if (challengeRow.used) {
    throw new Error('Registration challenge has already been used (replay rejected).');
  }
  if (new Date(challengeRow.expires_at) < new Date()) {
    throw new Error('Registration challenge expired. Please try again.');
  }

  // Mark single-use challenge as consumed immediately
  db.prepare('UPDATE webauthn_challenges SET used = 1 WHERE id = ?').run(challengeRow.id);

  const verification = await verifyRegistrationResponse({
    response,
    expectedChallenge: challengeRow.challenge,
    expectedOrigin,
    expectedRPID: rpID,
    requireUserVerification: true,
  });

  if (!verification.verified || !verification.registrationInfo) {
    throw new Error('WebAuthn registration verification failed.');
  }

  const { credential } = verification.registrationInfo;
  const pubKeyBase64 = Buffer.from(credential.publicKey).toString('base64');
  const credRecordId = 'CRED_' + Date.now().toString(36).toUpperCase() + '_' + crypto.randomBytes(2).toString('hex').toUpperCase();

  db.prepare(`
    INSERT INTO webauthn_credentials (id, user_id, credential_id, public_key, counter, transports, device_name, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    credRecordId,
    user.id,
    credential.id,
    pubKeyBase64,
    credential.counter || 0,
    JSON.stringify(credential.transports || response?.response?.transports || ['internal']),
    deviceName || 'Device Platform Authenticator',
    new Date().toISOString()
  );

  logAudit(user.id, 'WEBAUTHN_CREDENTIAL_REGISTERED', `credential:${credRecordId}`, {
    rpID,
    deviceName: deviceName || 'Device Platform Authenticator',
  });

  return {
    verified: true,
    credentialId: credential.id,
    deviceName: deviceName || 'Device Platform Authenticator',
  };
}

export async function createAuthOptions(user, paymentDetails, req) {
  const { rpID } = getEffectiveRp(req);
  const creds = db.prepare('SELECT credential_id, transports FROM webauthn_credentials WHERE user_id = ?').all(user.id);

  if (creds.length === 0) {
    return {
      hasCredentials: false,
      options: null,
      challengeId: null,
      paymentHash: computePaymentHash(paymentDetails),
    };
  }

  const options = await generateAuthenticationOptions({
    rpID,
    allowCredentials: creds.map((c) => ({
      id: c.credential_id,
      transports: JSON.parse(c.transports || '[]'),
    })),
    userVerification: 'required',
  });

  const paymentHash = computePaymentHash(paymentDetails);
  const challengeId = 'CHL_' + Date.now().toString(36).toUpperCase() + '_' + crypto.randomBytes(3).toString('hex').toUpperCase();
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();

  db.prepare(`
    INSERT INTO webauthn_challenges (id, user_id, challenge, purpose, payment_hash, expires_at, used, created_at)
    VALUES (?, ?, ?, 'authentication', ?, ?, 0, ?)
  `).run(challengeId, user.id, options.challenge, paymentHash, expiresAt, new Date().toISOString());

  return {
    hasCredentials: true,
    options,
    challengeId,
    paymentHash,
    expiresAt,
  };
}

export async function verifyAuthAssertion(user, { challengeId, response, paymentDetails }, req) {
  const { rpID, expectedOrigin } = getEffectiveRp(req);
  const challengeRow = db.prepare(`
    SELECT * FROM webauthn_challenges
    WHERE id = ? AND user_id = ? AND purpose = 'authentication'
  `).get(challengeId, user.id);

  if (!challengeRow) {
    throw new Error('Authentication challenge not found.');
  }
  if (challengeRow.used) {
    createSecurityAlert({
      userId: user.id,
      alertType: 'WEBAUTHN_REPLAY_ATTEMPT',
      title: 'WebAuthn Replay Attempt Blocked',
      description: 'An expired or already-used authentication challenge was replayed.',
      reason: 'Single-use challenge was already consumed.',
      riskLevel: 'high',
      recommendedAction: 'Require fresh user authentication.',
    });
    throw new Error('Authentication challenge already used (replay attack prevented).');
  }
  if (new Date(challengeRow.expires_at) < new Date()) {
    throw new Error('Authentication challenge expired. Please request a fresh verification.');
  }

  // Verify payment payload binding
  const currentPaymentHash = computePaymentHash(paymentDetails);
  if (challengeRow.payment_hash !== currentPaymentHash) {
    db.prepare('UPDATE webauthn_challenges SET used = 1 WHERE id = ?').run(challengeRow.id);
    createSecurityAlert({
      userId: user.id,
      alertType: 'PAYMENT_PAYLOAD_MISMATCH',
      title: 'Payment Details Modified After Challenge',
      description: 'Payment amount, recipient, or UPI ID changed between biometric challenge and submission.',
      reason: 'Cryptographic payment hash mismatch.',
      riskLevel: 'high',
      recommendedAction: 'Block payment and require fresh biometric verification.',
    });
    throw new Error('Payment details changed after biometric challenge was issued. Fresh verification is required.');
  }

  // Consume challenge
  db.prepare('UPDATE webauthn_challenges SET used = 1 WHERE id = ?').run(challengeRow.id);

  const cred = db.prepare(`
    SELECT * FROM webauthn_credentials WHERE user_id = ? AND credential_id = ?
  `).get(user.id, response.id);

  if (!cred) {
    throw new Error('Matching WebAuthn credential not found for this user.');
  }

  const verification = await verifyAuthenticationResponse({
    response,
    expectedChallenge: challengeRow.challenge,
    expectedOrigin,
    expectedRPID: rpID,
    requireUserVerification: true,
    credential: {
      id: cred.credential_id,
      publicKey: new Uint8Array(Buffer.from(cred.public_key, 'base64')),
      counter: cred.counter,
      transports: JSON.parse(cred.transports || '[]'),
    },
  });

  if (!verification.verified) {
    throw new Error('WebAuthn assertion verification failed.');
  }

  // Update signature counter for replay protection
  db.prepare('UPDATE webauthn_credentials SET counter = ? WHERE id = ?')
    .run(verification.authenticationInfo.newCounter, cred.id);

  logAudit(user.id, 'WEBAUTHN_AUTH_VERIFIED', `credential:${cred.id}`, {
    paymentHash: currentPaymentHash,
    newCounter: verification.authenticationInfo.newCounter,
  });

  return {
    verified: true,
    paymentHash: currentPaymentHash,
    authMethod: 'WEBAUTHN_PLATFORM_AUTHENTICATOR',
  };
}
