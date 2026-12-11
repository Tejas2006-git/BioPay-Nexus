import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  QrCode, FileText, ShieldCheck, AlertTriangle, CheckCircle, Clock, XCircle,
  Fingerprint, ChevronRight, History, ShieldAlert, SearchCheck, Smartphone,
  User, FolderLock, Repeat, PlayCircle
} from 'lucide-react';
import { format } from 'date-fns';
import Layout from '../components/Layout';
import { useAuth } from '../context/AuthContext';
import { api } from '../utils/api';

export default function Dashboard() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [transactions, setTransactions] = useState([]);
  const [openAlerts, setOpenAlerts] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    Promise.all([
      api.getTransactions({ includeSample: 'true' }),
      api.getSecurityAlerts({ status: 'open' }),
    ])
      .then(([txRes, alRes]) => {
        setTransactions(txRes.transactions || []);
        setOpenAlerts((alRes.alerts || []).length);
      })
      .catch(() => setTransactions([]))
      .finally(() => setLoading(false));
  }, []);

  const stats = useMemo(() => {
    const successful = transactions.filter((t) => t.status === 'successful');
    const pending = transactions.filter((t) => t.status === 'pending');
    const totalVerifiedAmount = successful.reduce((s, t) => s + Number(t.amount || 0), 0);
    return { total: transactions.length, successful: successful.length, pending: pending.length, totalVerifiedAmount };
  }, [transactions]);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  const quickGrid = [
    { icon: QrCode, title: 'Scan & Verify', desc: 'Scan QR or upload image', path: '/qr-scanner', accent: 'bg-teal-600 text-white' },
    { icon: FileText, title: 'Upload Invoice', desc: 'OCR & change detective', path: '/invoice-scanner', accent: 'bg-purple-600 text-white' },
    { icon: SearchCheck, title: 'Verify Payment Link', desc: 'Scam & URL detective', path: '/scam-detective', accent: 'bg-slate-900 dark:bg-cyan-600 text-white' },
    { icon: Smartphone, title: 'Pay Using UPI', desc: 'PhonePe, GPay, Paytm', path: '/qr-scanner?tab=manual', accent: 'bg-teal-50 dark:bg-teal-500/20 text-teal-700 dark:text-teal-300' },
    { icon: History, title: 'Transaction History', desc: 'TrustLedger & receipts', path: '/transaction-history', accent: 'bg-purple-50 dark:bg-purple-500/20 text-purple-700 dark:text-purple-300' },
    { icon: Repeat, title: 'Fraud Protection', desc: 'Subscription watchdog', path: '/subscriptions', accent: 'bg-amber-50 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300' },
    { icon: ShieldAlert, title: 'Security Center', desc: `${openAlerts} open risk alert(s)`, path: '/security-center', accent: 'bg-red-50 dark:bg-red-500/20 text-red-700 dark:text-red-300' },
    { icon: User, title: 'Profile & Settings', desc: 'Passkeys & preferences', path: '/profile', accent: 'bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-white' },
  ];

  return (
    <Layout title="BioPay Nexus">
      <div className="space-y-6">
        {/* Welcome Banner */}
        <div className="glass-card p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-l-4 border-l-teal-600">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-teal-700 dark:text-cyan-400">
              Verify First. Pay with Confidence.
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-0.5">
              {greeting}, {user?.name?.split(' ')[0] || 'User'}
            </h2>
            <p className="text-slate-600 dark:text-white/60 text-xs sm:text-sm mt-1">
              Verify any QR code, invoice, or payment link before launching PhonePe, Google Pay, or Paytm.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              onClick={() => navigate('/profile')}
              className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-white/10 text-xs font-medium text-slate-800 dark:text-white hover:bg-slate-200 dark:hover:bg-white/15"
            >
              <Fingerprint className={`w-4 h-4 ${user?.biometricEnabled ? 'text-emerald-600' : 'text-amber-600'}`} />
              <span>{user?.biometricEnabled ? 'Passkey Active' : 'Setup BioAuth'}</span>
            </button>
            <button
              onClick={() => navigate('/evidence-vault')}
              className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-purple-50 dark:bg-purple-500/15 border border-purple-200 dark:border-purple-500/30 text-xs font-semibold text-purple-700 dark:text-purple-300"
            >
              <FolderLock className="w-4 h-4" /> Evidence Vault
            </button>
          </div>
        </div>

        {/* 8-Tile Universal Action Hub */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
          {quickGrid.map(({ icon: Icon, title, desc, path, accent }) => (
            <button
              key={title}
              onClick={() => navigate(path)}
              className="glass-card-hover p-4 text-left flex flex-col justify-between gap-3 group"
            >
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${accent}`}>
                <Icon className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-teal-700 dark:group-hover:text-cyan-400 transition-colors">
                  {title}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-white/50 mt-0.5">{desc}</div>
              </div>
            </button>
          ))}
        </div>

        {/* Security Status & Demo Scenarios Strip */}
        <div className="grid sm:grid-cols-3 gap-4">
          <div className="stat-card">
            <div className="text-xs text-slate-500 dark:text-white/50">Security Status</div>
            <div className="flex items-center gap-2 mt-1.5">
              <ShieldCheck className="w-5 h-5 text-emerald-600" />
              <span className="text-base font-bold text-slate-900 dark:text-white">FraudShield Active</span>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-white/45 mt-1">
              {stats.successful} verified • {stats.pending} pending • {openAlerts} open alerts
            </div>
          </div>

          <div className="stat-card">
            <div className="text-xs text-slate-500 dark:text-white/50">Verified Volume (Demo)</div>
            <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
              ₹{stats.totalVerifiedAmount.toLocaleString('en-IN')}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-white/45 mt-1">
              {stats.total} total TrustLedger records
            </div>
          </div>

          <button
            onClick={() => navigate('/demo')}
            className="stat-card text-left hover:border-purple-400 transition-all flex items-center justify-between"
          >
            <div>
              <div className="text-xs font-semibold text-purple-700 dark:text-purple-300">Hackathon Demo Suite</div>
              <div className="text-base font-bold text-slate-900 dark:text-white mt-1">Try Test Scenarios</div>
              <div className="text-[11px] text-slate-500 dark:text-white/45 mt-0.5">Fake QR, Altered Invoice &amp; UPI Launch</div>
            </div>
            <PlayCircle className="w-7 h-7 text-purple-600 flex-shrink-0" />
          </button>
        </div>

        {/* Recent Transactions */}
        <div className="glass-card p-5 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-slate-900 dark:text-white font-bold text-base">Recent Transactions</h3>
            <button onClick={() => navigate('/transaction-history')} className="text-xs font-semibold text-teal-700 dark:text-cyan-400 hover:underline flex items-center gap-1">
              View All <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {loading ? (
            <div className="py-8 text-center text-slate-400 text-sm">Loading recent activity...</div>
          ) : transactions.length === 0 ? (
            <div className="py-8 text-center text-slate-400 text-sm">No transactions yet. Tap Scan &amp; Verify to start.</div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-white/5">
              {transactions.slice(0, 5).map((txn) => (
                <div
                  key={txn.id}
                  onClick={() => navigate(`/receipt/${txn.id}`)}
                  className="py-3 flex items-center gap-3.5 hover:bg-slate-50 dark:hover:bg-white/[0.03] px-2 -mx-2 rounded-xl transition-colors cursor-pointer"
                >
                  <div className="w-10 h-10 rounded-full bg-teal-50 dark:bg-teal-500/15 text-teal-700 dark:text-teal-300 flex items-center justify-center font-bold text-sm flex-shrink-0">
                    {txn.recipient?.charAt(0) || 'P'}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">{txn.recipient}</span>
                      {txn.feeProofStatus === 'VERIFIED' && (
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 flex-shrink-0" />
                      )}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-white/45 truncate">
                      {txn.type} • {format(new Date(txn.date), 'MMM d, h:mm a')}
                    </div>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <div className="text-sm font-bold text-slate-900 dark:text-white">
                      ₹{Number(txn.amount).toLocaleString('en-IN')}
                    </div>
                    <div className="flex items-center justify-end gap-1 text-[11px] mt-0.5">
                      {txn.status === 'successful' ? <CheckCircle className="w-3 h-3 text-emerald-600" /> :
                       txn.status === 'pending' ? <Clock className="w-3 h-3 text-amber-600" /> :
                       <XCircle className="w-3 h-3 text-red-600" />}
                      <span className="capitalize text-slate-500 dark:text-white/50">{txn.status}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Layout>
  );
}
