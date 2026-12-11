# BioPay Nexus — AI-Powered Biometric Financial Transaction & Smart Fee Payment Platform

**Team:** Tech Spark | **Event:** CMRIT FinTech Hackathon

> **SIMULATED PAYMENT MODE (DEMO):** BioPay Nexus is a hackathon prototype. All payments run in **SIMULATED PAYMENT MODE** — no real bank accounts, UPI money transfers, or live card networks are connected, and zero biometric templates or photos are stored.

## Problem Statement
Students and families frequently pay high-value institutional fees using unverified UPI QR codes or static PDFs/images that can be tampered with, re-paid accidentally (duplicate settlement), or spoofed by fraudsters. Existing payment apps do not cryptographically verify whether an academic invoice is authentic, unpaid, and issued by a verified institution before authorizing funds.

## Proposed Solution & Unique Innovation
BioPay Nexus integrates five cohesive security and FinTech layers into one end-to-end payment workflow:
1. **FeeProof (Core Innovation):** ECDSA P-256 digitally signed student fee invoices issued through an Institution Portal, encoded into verifiable QR codes, and validated server-side against tampering, expiry, institution verification status, and atomic duplicate-payment prevention.
2. **BioAuth (WebAuthn / FIDO2):** Device-supported biometric/passkey authentication via `@simplewebauthn/server` and `@simplewebauthn/browser` with single-use expiring challenges cryptographically bound to the exact payment hash, plus a clearly labelled `NON-BIOMETRIC` password fallback.
3. **FraudShield:** Explainable rule-based risk engine (0–100) evaluating amount, velocity, unverified recipients, malformed/suspicious UPI IDs, suspicious descriptions, failed attempts, duplicate invoices, and off-hours activity.
4. **SmartPay & Smart Invoice OCR:** Camera/image QR scanning (`html5-qrcode`) and JPG/PNG/PDF invoice extraction (`pdfjs-dist` + `tesseract.js`) that explicitly marks non-FeeProof inputs as `UNSIGNED — NOT VERIFIED BY FEEPROOF`.
5. **TrustLedger, Security Center & Admin Console:** Complete SQLite-persisted ledger, PDF receipts (`jspdf`), CSV export, real-time security alerts, audit logs, and backend-enforced RBAC.

## Technology Stack
- **Frontend:** React 19, Vite 6, Tailwind CSS 3, React Router 7, Recharts, Lucide React, `html5-qrcode`, `tesseract.js`, `pdfjs-dist`, `jspdf`, `@simplewebauthn/browser`
- **Backend:** Node.js, Express 5, built-in `node:sqlite` (PostgreSQL-compatible schema), `bcryptjs`, `jsonwebtoken`, `helmet`, `cors`, `cookie-parser`, `express-rate-limit`, `@simplewebauthn/server`, `qrcode`, `node:crypto` (ECDSA P-256)

## Installation & Running Locally
```bash
# 1. Install dependencies
npm install

# 2. Optional: copy environment template
cp .env.example .env

# 3. Start the Backend API Server (http://127.0.0.1:5000)
npm run server

# 4. In a second terminal, start the Frontend Vite Server (http://127.0.0.1:5173)
npm run dev -- --host 127.0.0.1 --port 5173
```

## Demo Account Credentials
| Role | Email | Password | Capabilities |
| :--- | :--- | :--- | :--- |
| **Customer / Student** | `alex@biopay.demo` | `Demo@1234` | Dashboard, SmartPay QR, OCR, BioAuth, TrustLedger, Receipts, Security Center |
| **Institution Admin** | `admin@iitb.demo` | `Inst@1234` | FeeProof Portal (issue & sign ECDSA P-256 invoices, manage QR codes) |
| **Platform Admin** | `admin@biopay.demo` | `Admin@1234` | Admin Console (verify institutions, manage users, resolve alerts, reset demo) |

## Current Limitations & Future Scope
- **Simulated Gateway:** Payments are simulated in `SimulatedPaymentGateway`. Extension points are prepared for Razorpay Test/Live Mode and authorized UPI PSPs.
- **Rule-Based Risk Engine:** FraudShield v1 uses deterministic explainable rules (not a trained ML model). Its modular interface supports swapping in a trained ML model in production.
- **Local SQLite:** Uses `node:sqlite` for zero-setup hackathon portability; schema is structured for straightforward migration to PostgreSQL.
