import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Lock, Users, Building2, Activity, ShieldAlert, CheckCircle,
  XCircle, RotateCcw, RefreshCw, AlertCircle
} from 'lucide-react';
import Layout from '../components/Layout';
import { api } from '../utils/api';

export default function AdminDashboard() {
  const navigate = useNavigate();
  const [stats, setStats] = useState(null);
  const [users, setUsers] = useState([]);
  const [institutions, setInstitutions] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [tab, setTab] = useState('institutions');
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const loadAll = async () => {
    setLoading(true);
    setError('');
    try {
      const [stRes, uRes, iRes, tRes] = await Promise.all([
        api.getAdminStats(),
        api.getAdminUsers(),
        api.getAdminInstitutions(),
        api.getAdminTransactions(),
      ]);
      setStats(stRes.stats);
      setUsers(uRes.users || []);
      setInstitutions(iRes.institutions || []);
      setTransactions(tRes.transactions || []);
    } catch (err) {
      setError(err.message || 'Failed to load admin console.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleVerifyInstitution = async (id, status) => {
    setMessage('');
    try {
      await api.verifyAdminInstitution(id, status);
      setMessage(`Institution status updated to ${status.toUpperCase()}.`);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleUserStatus = async (id, status) => {
    setMessage('');
    try {
      await api.updateAdminUserStatus(id, status);
      setMessage(`User account updated to ${status.toUpperCase()}.`);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleResetDemo = async () => {
    if (!window.confirm('Reset all demo users, institutions, FeeProof invoices, transactions, and alerts to initial seeded state?')) {
      return;
    }
    try {
      const res = await api.resetDemoData();
      setMessage(res.message);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <Layout title="Administrator Console">
      <div className="space-y-6">
        <div className="glass-card p-6 border-gradient flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-purple-500/15 border border-purple-500/20 flex items-center justify-center">
              <Lock className="w-5 h-5 text-purple-400" />
            </div>
            <div>
              <h2 className="text-white font-semibold text-lg">Platform Administration</h2>
              <p className="text-white/40 text-xs">Backend-enforced RBAC • Institution verification • User &amp; Demo governance</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button onClick={loadAll} className="btn-secondary py-2 px-3 text-xs flex items-center gap-1.5">
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
            <button onClick={handleResetDemo} className="btn-danger py-2 px-3 text-xs flex items-center gap-1.5">
              <RotateCcw className="w-3.5 h-3.5" /> Reset Demo Data
            </button>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4" /> {error}
          </div>
        )}
        {message && (
          <div className="p-3 rounded-xl bg-green-500/10 border border-green-500/30 text-green-400 text-xs flex items-center gap-2">
            <CheckCircle className="w-4 h-4" /> {message}
          </div>
        )}

        {/* Stats */}
        {stats && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="stat-card">
              <div className="text-white/40 text-xs">Registered Users</div>
              <div className="text-2xl font-black text-white mt-1">{stats.totalUsers}</div>
            </div>
            <div className="stat-card">
              <div className="text-white/40 text-xs">Institutions ({stats.pendingInstitutions} pending)</div>
              <div className="text-2xl font-black text-cyan-400 mt-1">{stats.totalInstitutions}</div>
            </div>
            <div className="stat-card">
              <div className="text-white/40 text-xs">Simulated Volume</div>
              <div className="text-2xl font-black text-green-400 mt-1">₹{Number(stats.totalVolume).toLocaleString('en-IN')}</div>
            </div>
            <div className="stat-card cursor-pointer" onClick={() => navigate('/security-center')}>
              <div className="text-white/40 text-xs">Open Security Alerts</div>
              <div className="text-2xl font-black text-red-400 mt-1">{stats.openAlerts}</div>
            </div>
          </div>
        )}

        {/* Tabs */}
        <div className="flex gap-2 p-1 bg-white/5 rounded-xl border border-white/10">
          {[
            { key: 'institutions', icon: Building2, label: `Institutions (${institutions.length})` },
            { key: 'users', icon: Users, label: `Users (${users.length})` },
            { key: 'transactions', icon: Activity, label: `All Transactions (${transactions.length})` },
          ].map(({ key, icon: Icon, label }) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-xs sm:text-sm font-medium transition-all ${
                tab === key ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/30' : 'text-white/50 hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4" /> {label}
            </button>
          ))}
        </div>

        <div className="glass-card p-6">
          {loading ? (
            <div className="text-white/40 text-sm py-8 text-center">Loading admin data...</div>
          ) : tab === 'institutions' ? (
            <div className="divide-y divide-white/5">
              {institutions.map((inst) => (
                <div key={inst.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-white font-semibold">{inst.name}</span>
                      <span className="text-xs font-mono text-white/40">({inst.code})</span>
                      <span className={
                        inst.status === 'verified' ? 'badge-success' :
                        inst.status === 'pending' ? 'badge-pending' : 'badge-failed'
                      }>
                        {inst.status.toUpperCase()}
                      </span>
                    </div>
                    <div className="text-xs text-white/50 mt-0.5">
                      UPI: <span className="font-mono text-cyan-400">{inst.upi_id}</span> • Email: {inst.email}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button onClick={() => handleVerifyInstitution(inst.id, 'verified')} className="btn-primary py-1.5 px-3 text-xs flex items-center gap-1">
                      <CheckCircle className="w-3.5 h-3.5" /> Verify
                    </button>
                    <button onClick={() => handleVerifyInstitution(inst.id, 'rejected')} className="btn-danger py-1.5 px-3 text-xs flex items-center gap-1">
                      <XCircle className="w-3.5 h-3.5" /> Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : tab === 'users' ? (
            <div className="divide-y divide-white/5">
              {users.map((u) => (
                <div key={u.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-white font-semibold text-sm">{u.name}</span>
                      <span className="text-[11px] font-mono uppercase px-2 py-0.5 rounded bg-white/10 text-cyan-300">{u.role}</span>
                      <span className={u.status === 'active' ? 'badge-success' : 'badge-failed'}>{u.status}</span>
                    </div>
                    <div className="text-xs text-white/50">{u.email} • Passkeys: {u.passkey_count}</div>
                  </div>
                  {u.role !== 'admin' && (
                    <button
                      onClick={() => handleUserStatus(u.id, u.status === 'active' ? 'suspended' : 'active')}
                      className={u.status === 'active' ? 'btn-danger py-1.5 px-3 text-xs' : 'btn-primary py-1.5 px-3 text-xs'}
                    >
                      {u.status === 'active' ? 'Suspend' : 'Activate'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="divide-y divide-white/5">
              {transactions.map((t) => (
                <div key={t.id} onClick={() => navigate(`/receipt/${t.id}`)} className="py-3 flex items-center justify-between gap-3 cursor-pointer hover:bg-white/[0.02] px-2 rounded-lg">
                  <div>
                    <div className="text-white text-sm font-semibold">{t.recipient} <span className="text-xs text-white/40 font-mono">({t.id})</span></div>
                    <div className="text-xs text-white/50">User: {t.userEmail || t.userId} • {t.feeProofStatus} • {t.authMethod}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-white font-bold text-sm">₹{Number(t.amount).toLocaleString('en-IN')}</div>
                    <div className="text-xs text-white/40">{t.status} • Risk {t.riskScore}</div>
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
