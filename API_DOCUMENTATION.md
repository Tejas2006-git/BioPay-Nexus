# BioPay Nexus — REST API Documentation

Base URL: `/api` (proxied to `http://127.0.0.1:5000/api`)

## Health
- `GET /api/health` — Returns backend status and `paymentMode: "SIMULATED"`.

## Authentication (`/api/auth`)
- `POST /api/auth/register` — Register a `customer` or `institution` account.
- `POST /api/auth/login` — Authenticate with email/password; sets HttpOnly `biopay_token` cookie.
- `POST /api/auth/logout` — Clears auth cookie.
- `GET /api/auth/me` — Returns current authenticated user profile.
- `PUT /api/auth/profile` — Updates `name` and `phone`.
- `POST /api/auth/verify-password` — Re-verifies account password (`NON-BIOMETRIC_PASSWORD`).

## FeeProof (`/api/feeproof`)
- `GET /api/feeproof/institutions` — Lists verified (or owned) institutions without exposing `private_key_pem`.
- `POST /api/feeproof/institutions` *(institution, admin)* — Registers an institution and generates an ECDSA P-256 keypair.
- `GET /api/feeproof/invoices` — Lists invoices with generated QR data URLs.
- `POST /api/feeproof/invoices` *(institution, admin)* — Creates and signs a canonicalized invoice payload.
- `PATCH /api/feeproof/invoices/:id/status` *(institution, admin)* — Marks an unpaid invoice `cancelled` or `expired`.
- `POST /api/feeproof/verify` — Verifies signature, institution status, expiry, and unpaid status; returns `GREEN` / `RED` / `YELLOW`.

## BioAuth WebAuthn (`/api/webauthn`)
- `GET /api/webauthn/credentials` — Lists registered passkeys for current user.
- `DELETE /api/webauthn/credentials/:id` — Removes a passkey.
- `POST /api/webauthn/register/options` — Generates `@simplewebauthn/server` registration options & single-use challenge.
- `POST /api/webauthn/register/verify` — Verifies registration response and saves public key.
- `POST /api/webauthn/auth/options` — Generates payment-bound authentication challenge (`paymentHash`).
- `POST /api/webauthn/auth/verify` — Verifies assertion, payment hash match, and updates counter.

## Payments & TrustLedger (`/api/payments`)
- `POST /api/payments/risk-assess` — Runs FraudShield explainable risk assessment (0–100).
- `POST /api/payments/execute` — Enforces FeeProof, FraudShield, WebAuthn/Password auth, and atomic invoice settlement in `SIMULATED` mode.
- `GET /api/payments/transactions` — Lists user transactions (with `status`, `riskLevel`, `search`, `includeSample` filters).
- `GET /api/payments/transactions/:id` — Returns single transaction receipt details.

## Security Center (`/api/security`)
- `GET /api/security/alerts` — Lists security alerts (customer: own; admin: all).
- `PATCH /api/security/alerts/:id/resolve` *(admin)* — Marks an alert resolved.
- `GET /api/security/audit-logs` — Returns audit trail events.
- `GET /api/security/overview` — Returns account security and passkey summary.

## Admin Console (`/api/admin`) *(admin only)*
- `GET /api/admin/stats` — System-wide statistics.
- `GET /api/admin/users` — Lists all users (no password hashes).
- `PATCH /api/admin/users/:id/status` — Activates or suspends a user.
- `GET /api/admin/institutions` — Lists all institutions.
- `PATCH /api/admin/institutions/:id/verify` — Sets institution status to `verified`, `pending`, or `rejected`.
- `GET /api/admin/transactions` — Lists all platform transactions.
- `POST /api/admin/reset-demo` — Resets and re-seeds demo database.
