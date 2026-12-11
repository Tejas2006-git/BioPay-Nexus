import { useState, useEffect } from 'react';
import {
  ShieldAlert, ShieldCheck, CheckCircle, AlertTriangle,
  Fingerprint, Activity, RefreshCw, Clock
} from 'lucide-react';
import { format } from 'date-fns';
import Layout from '../components/Layout';
import { useAuth } from '../context/AuthContext';
import { api } from '../utils/api';

export default function SecurityCenter() {
  const { user } = useAuth();
  const [alerts, setAlerts] = useState([]);
  const [logs, setLogs] = useState([]);
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadSecurityData = async () => {
    setLoading(true);
    try {
      const [alRes, logRes, ovRes] = await Promise.all([
        api.getSecurityAlerts(),
        api.getAuditLogs(),
        api.getSecurityOverview(),
      ]);
      setAlerts(alRes.alerts || []);
      setLogs(logRes.logs || []);
      setOverview(ovRes);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSecurityData();
  }, []);

  const handleResolve = async (id) => {
    try {
      await api.resolveSecurityAlert(id);
      await loadSecurityData();
    } catch {
      // ignore
    }
  };

  return (
    <Layout title="Security Center">
      <div className="space-y-6">
        <div className="glass-card p-6 border-gradient flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-red-500/15 border border-red-500/20 flex items-center justify-center">
              <ShieldAlert className="w-5 h-5 text-red-400" />
            </div>
            <div>
              <h2 className="text-white font-semibold text-lg">Security Monitoring &amp; Audit Center</h2>
              <p className="text-white/40 text-xs">Real-time alerts for tampered invoices, duplicate payments, high-risk transfers, and WebAuthn events</p>
            </div>
          </div>
          <button onClick={loadSecurityData} className="btn-secondary py-2 px-3 text-xs flex items-center gap-1.5 self-start">
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>

        {/* Status Cards */}
        {overview && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="stat-card">
              <div className="text-white/40 text-xs">Account Status</div>
              <div className="text-xl font-bold text-green-400 uppercase mt-1">{overview.accountStatus}</div>
            </div>
            <div className="stat-card">
              <div className="text-white/40 text-xs">Device BioAuth Passkeys</div>
              <div className="text-xl font-bold text-cyan-400 mt-1 flex items-center gap-2">
                <Fingerprint className="w-5 h-5" /> {overview.passkeyCount}
              </div>
            </div>
            <div className="stat-card">
              <div className="text-white/40 text-xs">Open Security Alerts</div>
              <div className="text-xl font-bold text-yellow-400 mt-1">{overview.openAlerts}</div>
            </div>
            <div className="stat-card">
              <div className="text-white/40 text-xs">High-Risk Flagged Txns</div>
              <div className="text-xl font-bold text-red-400 mt-1">{overview.highRiskCount}</div>
            </div>
          </div>
        )}

        {/* Security Alerts */}
        <div className="glass-card p-6 space-y-4">
          <h3 className="text-white font-semibold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-yellow-400" /> Security Alerts
          </h3>

          {loading ? (
            <div className="text-white/40 text-sm py-6 text-center">Loading security alerts...</div>
          ) : alerts.length === 0 ? (
            <div className="text-green-400 text-sm py-6 text-center flex items-center justify-center gap-2">
              <ShieldCheck className="w-5 h-5" /> No security alerts recorded.
            </div>
          ) : (
            <div className="space-y-3">
              {alerts.map((al) => (
                <div key={al.id} className={`p-4 rounded-xl border ${
                  al.status === 'resolved' ? 'bg-white/[0.02] border-white/10 opacity-70' :
                  al.risk_level === 'high' ? 'bg-red-500/10 border-red-500/30' :
                  'bg-yellow-500/10 border-yellow-500/20'
                }`}>
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-white font-semibold text-sm">{al.title}</span>
                        <span className={`badge-${al.risk_level}`}>{al.risk_level.toUpperCase()}</span>
                        <span className={al.status === 'resolved' ? 'badge-success' : 'badge-pending'}>
                          {al.status.toUpperCase()}
                        </span>
                      </div>
                      <p className="text-xs text-white/80">{al.description}</p>
                      <p className="text-xs text-white/60"><strong>Reason:</strong> {al.reason}</p>
                      <p className="text-xs text-cyan-300"><strong>Recommended Action:</strong> {al.recommended_action}</p>
                      <div className="text-[11px] text-white/40 flex items-center gap-1.5 pt-1">
                        <Clock className="w-3 h-3" /> {format(new Date(al.created_at), 'dd MMM yyyy, HH:mm:ss')}
                      </div>
                    </div>

                    {user?.role === 'admin' && al.status === 'open' && (
                      <button
                        onClick={() => handleResolve(al.id)}
                        className="btn-primary py-1.5 px-3 text-xs flex items-center gap-1 flex-shrink-0"
                      >
                        <CheckCircle className="w-3.5 h-3.5" /> Mark Resolved
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Audit Event History */}
        <div className="glass-card p-6 space-y-4">
          <h3 className="text-white font-semibold flex items-center gap-2">
            <Activity className="w-4 h-4 text-cyan-400" /> Audit Event History
          </h3>
          <div className="divide-y divide-white/5 max-h-96 overflow-y-auto">
            {logs.map((log) => (
              <div key={log.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-mono text-cyan-400 font-semibold">{log.action}</span>
                  <span className="text-white/40 mx-2">•</span>
                  <span className="text-white/70">{log.resource}</span>
                  {log.user_email && <span className="text-white/40 ml-2">({log.user_email})</span>}
                </div>
                <div className="text-white/40 font-mono text-[11px]">
                  {format(new Date(log.created_at), 'dd MMM HH:mm:ss')}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Layout>
  );
}
