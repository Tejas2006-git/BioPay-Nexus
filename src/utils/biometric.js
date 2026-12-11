import {
  browserSupportsWebAuthn,
  platformAuthenticatorIsAvailable,
  startRegistration,
  startAuthentication,
} from '@simplewebauthn/browser';
import { api } from './api';

export async function checkBiometricAvailability() {
  if (!browserSupportsWebAuthn()) {
    return {
      available: false,
      supported: false,
      reason: 'WebAuthn is not supported in this browser. Use the NON-BIOMETRIC password fallback.',
    };
  }
  try {
    const platformAvailable = await platformAuthenticatorIsAvailable();
    return {
      available: platformAvailable,
      supported: true,
      reason: platformAvailable
        ? 'Platform authenticator (fingerprint, face recognition, or device PIN/passkey) is available.'
        : 'No platform biometric authenticator detected on this device. You may use an external security key or the NON-BIOMETRIC password fallback.',
    };
  } catch {
    return {
      available: false,
      supported: true,
      reason: 'Unable to query device authenticator status. Use the NON-BIOMETRIC password fallback if needed.',
    };
  }
}

export async function registerDevicePasskey(deviceName = 'Device Platform Passkey') {
  const { options, challengeId } = await api.getWebAuthnRegisterOptions();
  const registrationResponse = await startRegistration({ optionsJSON: options });
  return api.verifyWebAuthnRegistration({
    challengeId,
    response: registrationResponse,
    deviceName,
  });
}

export async function authenticatePaymentWithPasskey(paymentDetails) {
  const authInit = await api.getWebAuthnAuthOptions(paymentDetails);
  if (!authInit.hasCredentials) {
    const err = new Error('No WebAuthn passkey is registered for this account yet.');
    err.code = 'NO_CREDENTIALS';
    throw err;
  }
  const assertion = await startAuthentication({ optionsJSON: authInit.options });
  return {
    challengeId: authInit.challengeId,
    response: assertion,
    paymentHash: authInit.paymentHash,
  };
}
