import { Link, useNavigate } from 'react-router-dom';
import {
  Zap, Shield, Fingerprint, QrCode, FileText, TrendingUp,
  ArrowRight, ChevronRight, Lock, ShieldCheck, Sun, Moon
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

const features = [
  { icon: ShieldCheck, title: 'FeeProof Signed Invoices', desc: 'ECDSA P-256 digitally signed invoices block tampered amounts, forged UPI IDs, and duplicate payments.' },
  { icon: Fingerprint, title: 'BioAuth WebAuthn Security', desc: 'Device-supported fingerprint, face recognition, or passkey verification bound to exact payment details.' },
  { icon: Shield, title: 'FraudShield Risk Engine', desc: 'Explainable 0–100 risk scoring analyzing amount, velocity, unverified recipients, and anomalies.' },
  { icon: QrCode, title: 'SmartPay QR & Manual Flow', desc: 'Camera or image QR scanning. Standard UPI QRs are clearly flagged as UNSIGNED.' },
  { icon: FileText, title: 'Smart Invoice OCR', desc: 'Extract details from JPG, PNG, and PDF (via pdfjs-dist + Tesseract.js) for manual review.' },
  { icon: TrendingUp, title: 'TrustLedger & Security Center', desc: 'SQLite-backed audit trail, downloadable PDF receipts, CSV export, and real-time alert monitoring.' },
];

export default function LandingPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { theme, toggleTheme } = useTheme();

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-navy-950 overflow-x-hidden">
      <nav className="fixed top-0 inset-x-0 z-50 bg-white/90 dark:bg-navy-950/90 backdrop-blur-md border-b border-slate-200 dark:border-white/10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex items-center justify-between h-16">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center">
              <Zap className="w-4 h-4 text-white" />
            </div>
            <span className="font-bold text-slate-900 dark:text-white">BioPay <span className="text-gradient">Nexus</span></span>
          </div>
          <div className="flex items-center gap-2.5">
            <button onClick={toggleTheme} className="p-2 rounded-xl text-slate-600 dark:text-white/70 hover:bg-slate-100 dark:hover:bg-white/10" aria-label="Toggle theme">
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            {user ? (
              <button onClick={() => navigate('/dashboard')} className="btn-primary text-sm py-2 px-4">
                Open App
              </button>
            ) : (
              <>
                <Link to="/login" className="text-slate-600 dark:text-white/75 hover:text-slate-900 dark:hover:text-white text-sm font-medium px-3 py-2">
                  Sign In
                </Link>
                <Link to="/register" className="btn-primary text-sm py-2 px-4">
                  Get Started
                </Link>
              </>
            )}
          </div>
        </div>
      </nav>

      <section className="pt-28 pb-16 px-4 sm:px-6">
        <div className="max-w-3xl mx-auto text-center">
          <div className="inline-flex items-center gap-2 bg-cyan-50 dark:bg-cyan-500/10 border border-cyan-200 dark:border-cyan-500/20 rounded-full px-3.5 py-1.5 mb-6 text-xs font-semibold text-cyan-700 dark:text-cyan-400">
            CMRIT FinTech Hackathon • Team Tech Spark
          </div>
          <h1 className="text-4xl sm:text-5xl font-extrabold text-slate-900 dark:text-white leading-tight mb-5">
            Verify First.<br />
            <span className="text-gradient">Pay with Confidence.</span>
          </h1>
          <p className="text-base sm:text-lg text-slate-600 dark:text-white/60 mb-8 max-w-2xl mx-auto">
            Your universal security layer before paying via PhonePe, Google Pay, Paytm, or any UPI app. Detect fake QRs, altered invoices, and scam links in seconds.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 mb-8">
            <Link to="/login" className="btn-primary flex items-center justify-center gap-2 w-full sm:w-auto px-7 py-3">
              Sign In to BioPay <ArrowRight className="w-4 h-4" />
            </Link>
            <Link to="/register" className="btn-secondary flex items-center justify-center gap-2 w-full sm:w-auto px-7 py-3">
              Create Account <ChevronRight className="w-4 h-4" />
            </Link>
          </div>
          <div className="inline-flex items-center gap-2 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/25 rounded-xl px-4 py-2 text-xs text-amber-800 dark:text-amber-300">
            SIMULATED PAYMENT MODE — Prototype only. No real bank or UPI transfers occur.
          </div>
        </div>
      </section>

      <section className="py-14 px-4 sm:px-6 max-w-6xl mx-auto">
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {features.map(({ icon: Icon, title, desc }) => (
            <div key={title} className="glass-card-hover p-6">
              <div className="w-10 h-10 rounded-xl bg-cyan-50 dark:bg-cyan-500/15 border border-cyan-200 dark:border-cyan-500/25 flex items-center justify-center mb-4">
                <Icon className="w-5 h-5 text-cyan-600 dark:text-cyan-400" />
              </div>
              <h3 className="font-bold text-slate-900 dark:text-white text-base mb-1.5">{title}</h3>
              <p className="text-slate-600 dark:text-white/55 text-sm leading-relaxed">{desc}</p>
            </div>
          ))}
        </div>
      </section>

      <footer className="border-t border-slate-200 dark:border-white/10 py-6 px-4 sm:px-6 mt-8">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 dark:text-white/45">
          <span>BioPay Nexus • Team Tech Spark • CMRIT FinTech Hackathon</span>
          <span className="flex items-center gap-1.5"><Lock className="w-3.5 h-3.5" /> Zero biometric storage • Simulated gateway mode</span>
        </div>
      </footer>
    </div>
  );
}
