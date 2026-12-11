const API_BASE = import.meta.env.VITE_API_URL
  ? `${import.meta.env.VITE_API_URL.replace(/\/$/, '')}/api`
  : '/api';

function getAuthToken() {
  try {
    return sessionStorage.getItem('biopay_auth_token') || '';
  } catch {
    return '';
  }
}

export function setAuthToken(token) {
  try {
    if (token) sessionStorage.setItem('biopay_auth_token', token);
    else sessionStorage.removeItem('biopay_auth_token');
  } catch {
    // ignore
  }
}

async function request(path, options = {}) {
  const token = getAuthToken();
  const res = await fetch(`${API_BASE}${path}`, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
    ...options,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const api = {
  // Auth
  register: (payload) => request('/auth/register', { method: 'POST', body: JSON.stringify(payload) }),
  login: (payload) => request('/auth/login', { method: 'POST', body: JSON.stringify(payload) }),
  logout: () => request('/auth/logout', { method: 'POST' }),
  me: () => request('/auth/me'),
  updateProfile: (payload) => request('/auth/profile', { method: 'PUT', body: JSON.stringify(payload) }),
  verifyPassword: (password) => request('/auth/verify-password', { method: 'POST', body: JSON.stringify({ password }) }),

  // FeeProof
  getInstitutions: () => request('/feeproof/institutions'),
  registerInstitution: (payload) => request('/feeproof/institutions', { method: 'POST', body: JSON.stringify(payload) }),
  getInvoices: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/feeproof/invoices${qs ? '?' + qs : ''}`);
  },
  createInvoice: (payload) => request('/feeproof/invoices', { method: 'POST', body: JSON.stringify(payload) }),
  updateInvoiceStatus: (id, status) => request(`/feeproof/invoices/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),
  verifyFeeProof: (payload) => request('/feeproof/verify', { method: 'POST', body: JSON.stringify(payload) }),

  // WebAuthn / BioAuth
  getWebAuthnCredentials: () => request('/webauthn/credentials'),
  deleteWebAuthnCredential: (id) => request(`/webauthn/credentials/${id}`, { method: 'DELETE' }),
  getWebAuthnRegisterOptions: () => request('/webauthn/register/options', { method: 'POST', body: '{}' }),
  verifyWebAuthnRegistration: (payload) => request('/webauthn/register/verify', { method: 'POST', body: JSON.stringify(payload) }),
  getWebAuthnAuthOptions: (payload) => request('/webauthn/auth/options', { method: 'POST', body: JSON.stringify(payload) }),
  verifyWebAuthnAuth: (payload) => request('/webauthn/auth/verify', { method: 'POST', body: JSON.stringify(payload) }),

  // Payments & TrustLedger
  getPaymentMode: () => request('/payments/mode'),
  assessRisk: (payload) => request('/payments/risk-assess', { method: 'POST', body: JSON.stringify(payload) }),
  executePayment: (payload) => request('/payments/execute', { method: 'POST', body: JSON.stringify(payload) }),
  getTransactions: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/payments/transactions${qs ? '?' + qs : ''}`);
  },
  getTransaction: (id) => request(`/payments/transactions/${id}`),

  // Security Center
  getSecurityAlerts: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/security/alerts${qs ? '?' + qs : ''}`);
  },
  resolveSecurityAlert: (id) => request(`/security/alerts/${id}/resolve`, { method: 'PATCH', body: '{}' }),
  getAuditLogs: () => request('/security/audit-logs'),
  getSecurityOverview: () => request('/security/overview'),

  // Admin
  getAdminStats: () => request('/admin/stats'),
  getAdminUsers: () => request('/admin/users'),
  updateAdminUserStatus: (id, status) => request(`/admin/users/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),
  getAdminInstitutions: () => request('/admin/institutions'),
  verifyAdminInstitution: (id, status) => request(`/admin/institutions/${id}/verify`, { method: 'PATCH', body: JSON.stringify({ status }) }),
  getAdminTransactions: () => request('/admin/transactions'),
  resetDemoData: () => request('/admin/reset-demo', { method: 'POST', body: '{}' }),

  // Universal Trust & Security Layer
  getPassports: () => request('/trust/passports'),
  lookupPassport: (payload) => request('/trust/passport/lookup', { method: 'POST', body: JSON.stringify(payload) }),
  compareInvoices: (payload) => request('/trust/invoice-compare', { method: 'POST', body: JSON.stringify(payload) }),
  lockPaymentIntent: (payload) => request('/trust/intent/lock', { method: 'POST', body: JSON.stringify(payload) }),
  verifyPaymentIntent: (payload) => request('/trust/intent/verify', { method: 'POST', body: JSON.stringify(payload) }),
  analyzeScamMessage: (payload) => request('/trust/scam-analyze', { method: 'POST', body: JSON.stringify(payload) }),
  getEvidenceVault: () => request('/trust/evidence'),
  saveEvidence: (payload) => request('/trust/evidence', { method: 'POST', body: JSON.stringify(payload) }),
  deleteEvidence: (id) => request(`/trust/evidence/${id}`, { method: 'DELETE' }),
  getVpaReputation: (upiId) => request(`/trust/reputation?upiId=${encodeURIComponent(upiId)}`),
  getSubscriptions: () => request('/trust/subscriptions'),
  addSubscription: (payload) => request('/trust/subscriptions', { method: 'POST', body: JSON.stringify(payload) }),
  updateSubscriptionStatus: (id, status) => request(`/trust/subscriptions/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }),
  launchUpiIntent: (payload) => request('/trust/upi-launch', { method: 'POST', body: JSON.stringify(payload) }),
  simulateGatewayCallback: (payload) => request('/trust/gateway-callback', { method: 'POST', body: JSON.stringify(payload) }),
};
