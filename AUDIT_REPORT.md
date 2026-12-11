# BioPay Nexus — Initial Application Audit Report

**Date:** 2026-12-11  
**Team:** Tech Spark | **Hackathon:** CMRIT FinTech Hackathon

## 1. Existing Project Inventory

### Frontend (`src/`)
- **Entry & Routing:** `src/main.jsx`, `src/App.jsx`, `src/index.css`
- **Layout:** `src/components/Layout.jsx` (Sidebar, Mobile Drawer, Top Bar)
- **Pages:**
  - `LandingPage.jsx` — Marketing hero, features, how-it-works, CTA
  - `LoginPage.jsx` — Email/password login form with demo hint
  - `RegisterPage.jsx` — Registration with password strength indicator
  - `Dashboard.jsx` — Stat cards, 7-day AreaChart, Status PieChart, Risk bars, Quick actions, Recent transactions
  - `QRScanner.jsx` — `html5-qrcode` camera/file upload + UPI URI parser + 3 demo QR presets
  - `InvoiceScanner.jsx` — `tesseract.js` image OCR + simulated PDF fallback + editable form + confidence badges
  - `PaymentConfirmation.jsx` — Payment summary, editable amount, risk meter, 4-digit PIN gate for high risk
  - `BiometricVerification.jsx` — Raw `navigator.credentials` check + 5-step demo simulation fallback
  - `TransactionHistory.jsx` — Search, status/risk filters, CSV export
  - `DigitalReceipt.jsx` — Printable receipt, `.txt` voucher download, copy TXN ID
  - `ProfileSettings.jsx` — Profile edit, passkey list UI, security toggles, risk threshold slider
- **Utilities:** `src/utils/storage.js`, `src/utils/riskAnalysis.js`, `src/utils/biometric.js`
- **Empty Directories:** `src/context/`

### Backend (`server/`)
- Empty directories: `server/config/`, `server/middleware/`, `server/models/`, `server/routes/`, `server/seed/`, `server/services/`
- Database file placeholder: `server/data/biopay.db`
- **No `server/index.js` or API endpoints exist yet.**

### Installed Packages (`package.json`)
Already installed: `express`, `cors`, `helmet`, `cookie-parser`, `express-rate-limit`, `bcryptjs`, `jsonwebtoken`, `dotenv`, `@simplewebauthn/server`, `@simplewebauthn/browser`, `qrcode`, `pdfjs-dist`, `jspdf`, `tesseract.js`, `html5-qrcode`, `recharts`, `lucide-react`, `react-router-dom`, `date-fns`.

---

## 2. Detailed Findings

| Area | Status | Findings |
| :--- | :--- | :--- |
| **UI & Navigation** | Working | All 11 customer pages render cleanly with dark navy/cyan theme. |
| **Dynamic Tailwind Classes** | Bug | `Dashboard.jsx` uses template literals like ``bg-${color}-500/15`` which Tailwind CSS v3 purges in production builds. |
| **Backend & Database** | Missing | No Express server, no SQLite schema/queries, no REST APIs. |
| **Authentication & Security** | Weak | Passwords stored in plaintext in `localStorage`; hardcoded demo password and PIN (`1234`) in frontend code; no JWT/session expiration, no rate limiting, no CSRF/CORS protection. |
| **FeeProof (Core Innovation)** | Missing | No ECDSA P-256 signing, no institution portal, no signed QR generation, no backend signature verification or tamper rejection, no atomic duplicate-payment prevention. |
| **BioAuth (WebAuthn)** | Partial | Uses raw `navigator.credentials` without `@simplewebauthn`; no server-side challenge generation/expiry/single-use; not cryptographically bound to payment payload. |
| **FraudShield** | Partial | Client-side only heuristic (`riskAnalysis.js`); lacks frequency, failed-attempt history, duplicate-invoice check, and server-side enforcement. |
| **Smart Invoice OCR** | Partial | `tesseract.js` works on images, but PDFs use a hardcoded simulation instead of `pdfjs-dist` rendering. |
| **Digital Receipts** | Partial | Exports `.txt` instead of `.pdf` (`jspdf`); lacks explicit `DEMO TRANSACTION — NOT A REAL BANK PAYMENT` banner. |
| **Security Center & Admin** | Missing | No Security Center page, no Admin Dashboard, no Institution verification workflow, no audit logs. |

---

## 3. Remediation Plan
1. Build Express + `node:sqlite` backend with parameterized queries, bcrypt, JWT HttpOnly cookies, rate limiting, helmet, CORS, and seeded demo data.
2. Implement **FeeProof** ECDSA P-256 signing/verification service, Institution Portal, and atomic duplicate-invoice protection.
3. Upgrade **BioAuth** with `@simplewebauthn/server` & `@simplewebauthn/browser` using single-use expiring challenges bound to payment hash + labelled `NON-BIOMETRIC` password fallback.
4. Upgrade **FraudShield** on backend + frontend with explainable 0–100 scoring, reason codes, and Low/Medium/High enforcement.
5. Upgrade **Smart Invoice OCR** with `pdfjs-dist` PDF-to-canvas rendering + `tesseract.js` OCR.
6. Build **Security Center**, **Admin Dashboard**, **Institution Portal**, and upgrade **Dashboard**, **TrustLedger**, and **DigitalReceipt** (with `jspdf` PDF download).
7. Run ESLint, Vite production build, backend API verification, and end-to-end browser tests.
