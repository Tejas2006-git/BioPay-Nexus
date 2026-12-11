import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  History, Search, Download, CheckCircle, Clock, XCircle,
  Shield, FileText, QrCode, ChevronRight, Eye, RefreshCw, ShieldCheck
} from 'lucide-react';
import { format } from 'date-fns';
import Layout from '../components/Layout';
import { api } from '../utils/api';

const StatusBadge = ({ status }) => {
  const configs = {
    successful: { label: 'Successful', cls: 'badge-success', icon: CheckCircle },
    pending: { label: 'Pending', cls: 'badge-pending', icon: Clock },
    failed: { label: 'Failed', cls: 'badge-failed', icon: XCircle },
    cancelled: { label: 'Cancelled', cls: 'badge-failed', icon: XCircle },
    refunded: { label: 'Refunded', cls: 'badge-medium', icon: Clock },
    created: { label: 'Created', cls: 'badge-pending', icon: Clock },
  };
  const cfg = configs[status] || configs.pending;
  const Icon = cfg.icon;
  return (
    <span className={`${cfg.cls} inline-flex items-center gap-1`}>
      <Icon className="w-3 h-3" /> {cfg.label}
    </span>
  );
};

export default function TransactionHistory() {
  const navigate = useNavigate();
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [riskFilter, setRiskFilter] = useState('all');
  const [includeSample, setIncludeSample] = useState(true);

  const loadTransactions = async () => {
    setLoading(true);
    try {
      const res = await api.getTransactions({ includeSample: includeSample ? 'true' : 'false' });
      setTransactions(res.transactions || []);
    } catch {
      setTransactions([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTransactions();
  }, [includeSample]);

  const filtered = useMemo(() => {
    return transactions.filter((t) => {
      const term = search.toLowerCase();
      const matchSearch =
        (t.recipient || '').toLowerCase().includes(term) ||
        (t.id || '').toLowerCase().includes(term) ||
        (t.invoiceNo || '').toLowerCase().includes(term) ||
        (t.upiId || '').toLowerCase().includes(term) ||
        (t.type || '').toLowerCase().includes(term);

      const matchStatus = statusFilter === 'all' || t.status === statusFilter;
      const matchRisk = riskFilter === 'all' || t.riskLevel === riskFilter;
      return matchSearch && matchStatus && matchRisk;
    });
  }, [transactions, search, statusFilter, riskFilter]);

  const handleExportCSV = () => {
    const headers = [
      'Transaction ID', 'Date', 'Recipient', 'UPI ID', 'Amount (INR)',
      'Type', 'Payment Mode', 'Status', 'Risk Score', 'Risk Level',
      'Auth Method', 'FeeProof Status', 'Gateway Reference'
    ];
    const rows = filtered.map((t) => [
      t.id,
      t.date || '',
      `"${t.recipient || ''}"`,
      t.upiId || '',
      t.amount || 0,
      `"${t.type || ''}"`,
      t.paymentMode || 'SIMULATED',
      t.status || '',
      t.riskScore ?? 0,
      t.riskLevel || 'low',
      t.authMethod || '',
      t.feeProofStatus || 'UNSIGNED',
      t.gatewayReference || 'N/A (Simulated)',
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const link = document.createElement('a');
    link.setAttribute('href', encodeURI(csvContent));
    link.setAttribute('download', `BioPay_TrustLedger_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <Layout title="TrustLedger — Transaction History">
      <div className="space-y-6">
        <div className="glass-card p-6 border-gradient flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/20 flex items-center justify-center">
              <History className="w-5 h-5 text-cyan-400" />
            </div>
            <div>
              <h2 className="text-white font-semibold text-lg">TrustLedger</h2>
              <p className="text-white/40 text-xs">Database-backed transaction audit trail with FeeProof &amp; FraudShield metadata</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button onClick={loadTransactions} className="btn-secondary py-2 px-3 text-xs flex items-center gap-1.5">
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
            <button onClick={handleExportCSV} className="btn-primary py-2 px-4 text-xs flex items-center gap-1.5">
              <Download className="w-3.5 h-3.5" /> Export CSV
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="glass-card p-4 space-y-3">
          <div className="flex flex-col md:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-white/30 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search recipient, TXN ID, UPI ID, or invoice number..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="input-field pl-10 text-xs sm:text-sm py-2.5"
              />
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto">
              {['all', 'successful', 'pending', 'failed'].map((st) => (
                <button
                  key={st}
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize ${
                    statusFilter === st ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/40' : 'bg-white/5 text-white/50'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto">
              {['all', 'low', 'medium', 'high'].map((rk) => (
                <button
                  key={rk}
                  onClick={() => setRiskFilter(rk)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium capitalize ${
                    riskFilter === rk ? 'bg-white/15 text-white border border-white/30' : 'bg-white/5 text-white/40'
                  }`}
                >
                  {rk}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-white/60 cursor-pointer">
            <input type="checkbox" checked={includeSample} onChange={(e) => setIncludeSample(e.target.checked)} className="accent-cyan-400" />
            <span>Show Demo Sample Transactions</span>
          </label>
        </div>

        {/* Table */}
        <div className="glass-card overflow-hidden">
          {loading ? (
            <div className="p-12 text-center text-white/50 text-sm">Loading TrustLedger records...</div>
          ) : filtered.length === 0 ? (
            <div className="p-12 text-center text-white/40 text-sm">No transactions found.</div>
          ) : (
            <div className="divide-y divide-white/5">
              {filtered.map((txn) => (
                <div
                  key={txn.id}
                  onClick={() => navigate(`/receipt/${txn.id}`)}
                  className="p-4 sm:px-6 hover:bg-white/[0.03] transition-colors flex flex-col lg:grid lg:grid-cols-12 gap-3 items-start lg:items-center cursor-pointer"
                >
                  <div className="col-span-4 flex items-center gap-3 w-full">
                    <div className="w-10 h-10 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center flex-shrink-0">
                      {txn.feeProofStatus === 'VERIFIED' ? <ShieldCheck className="w-5 h-5 text-green-400" /> :
                       txn.type?.toLowerCase().includes('qr') ? <QrCode className="w-5 h-5 text-cyan-400" /> :
                       <FileText className="w-5 h-5 text-blue-400" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-white text-sm font-semibold truncate flex items-center gap-2">
                        {txn.recipient}
                        {txn.isSample && <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-white/50">SAMPLE</span>}
                      </div>
                      <div className="text-white/40 text-xs font-mono truncate">
                        {txn.id} • {txn.upiId || 'N/A'}
                      </div>
                    </div>
                  </div>

                  <div className="col-span-2 text-xs">
                    <div className="text-white/80">{txn.type}</div>
                    <div className="text-white/40">{txn.date ? format(new Date(txn.date), 'MMM d, yyyy HH:mm') : 'N/A'}</div>
                  </div>

                  <div className="col-span-2 text-xs">
                    <div className="text-cyan-400 font-mono">{txn.feeProofStatus}</div>
                    <div className="text-white/40 truncate">{txn.authMethod}</div>
                  </div>

                  <div className="col-span-1 text-right">
                    <div className="text-white font-bold text-sm">₹{Number(txn.amount).toLocaleString('en-IN')}</div>
                    <div className="text-[10px] text-white/40">{txn.paymentMode}</div>
                  </div>

                  <div className="col-span-2 flex items-center gap-1.5 flex-wrap">
                    <StatusBadge status={txn.status} />
                    <span className={`badge-${txn.riskLevel} inline-flex items-center gap-1`}>
                      <Shield className="w-3 h-3" /> {txn.riskScore ?? 0}
                    </span>
                  </div>

                  <div className="col-span-1 flex justify-end w-full lg:w-auto">
                    <span className="text-xs text-cyan-400 flex items-center gap-1">
                      <Eye className="w-3.5 h-3.5" /> <ChevronRight className="w-3.5 h-3.5" />
                    </span>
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
