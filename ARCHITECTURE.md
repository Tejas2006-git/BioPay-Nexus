# BioPay Nexus — Technical Architecture

## System Overview
BioPay Nexus follows a decoupled client-server architecture:
- **Frontend SPA (`src/`):** React + Vite communicating over `/api/*` (proxied to Express in development via `vite.config.js`).
- **Backend REST API (`server/`):** Express 5 organized into `config/`, `middleware/`, `services/`, `routes/`, and `seed/`.
- **Persistence (`server/data/biopay.db`):** SQLite database with WAL mode and foreign-key constraints enabled.

## Backend Module Structure
- `server/config/env.js` — Environment configuration and ephemeral dev JWT secret fallback.
- `server/config/database.js` — `node:sqlite` schema initialization, `logAudit()`, and `createSecurityAlert()`.
- `server/middleware/auth.js` — HttpOnly JWT cookie authentication (`requireAuth`), RBAC (`requireRole`), and CSRF origin validation (`csrfOriginCheck`).
- `server/services/feeproofService.js` — ECDSA P-256 (`prime256v1`) keypair generation, deterministic JSON canonicalization, SHA-256 signing/verification, QR generation, and GREEN/RED/YELLOW verdict logic.
- `server/services/webauthnService.js` — `@simplewebauthn/server` registration/authentication, single-use expiring challenges bound to `paymentHash`, and signature counter replay protection.
- `server/services/fraudShieldService.js` — Explainable 0–100 rule-based risk engine.
- `server/services/paymentGatewayService.js` — `SimulatedPaymentGateway` behind a clean gateway interface for future Razorpay/UPI integration.

## Security Controls
1. **Password Hashing:** `bcryptjs` with cost factor 10; passwords are never returned in any API response.
2. **Session Management:** Signed JWT stored in `HttpOnly`, `SameSite=Lax` cookie with 24h expiration.
3. **Zero Biometric Storage:** Only FIDO2 public keys and signature counters are stored; biometric templates remain strictly inside the user's device enclave.
4. **Atomic Duplicate Prevention:** Payment settlement wraps `UPDATE invoices SET status = 'paid' ... WHERE id = ? AND status = 'unpaid'` and transaction insertion inside `BEGIN IMMEDIATE ... COMMIT`.
5. **Parameterized SQL:** All SQLite queries use bound parameters (`?`) to prevent SQL injection.

## Future Production Extension Points
1. Razorpay Payment Gateway (Test & Live Mode with HMAC webhook signature verification).
2. Authorized UPI PSP collection APIs.
3. PostgreSQL connection pool replacing `node:sqlite`.
4. KMS/HSM storage for institutional ECDSA private keys.
5. Trained ML fraud-scoring microservice plugged into `fraudShieldService.js`.
6. Email/SMS/Push notification workers and payment reconciliation jobs.
