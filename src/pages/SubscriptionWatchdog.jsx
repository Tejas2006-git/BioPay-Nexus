import { useState, useEffect } from 'react';
import { Repeat, AlertTriangle, Plus, PauseCircle, XCircle, PlayCircle, Info } from 'lucide-react';
import Layout from '../components/Layout';
import { api } from '../utils/api';

export default function SubscriptionWatchdog() {
  const [subs, setSubs] = useState([]);
  const [disclaimer, setDisclaimer] = useState('');
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({
    merchantName: '',
    upiId: '',
    amount: '',
    previousAmount: '',
    billingCycle: 'Monthly',
    nextRenewalDate: new Date(Date.now() + 86400000 * 5).toISOString().slice(0, 10),
  });

  const loadSubs = async () => {
    setLoading(true);
    try {
      const res = await api.getSubscriptions();
      setSubs(res.subscriptions || []);
      setDisclaimer(res.disclaimer || '');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSubs();
  }, []);

  const handleAdd = async (e) => {
    e.preventDefault();
    await api.addSubscription(form);
    setForm({
      merchantName: '',
      upiId: '',
      amount: '',
      previousAmount: '',
      billingCycle: 'Monthly',
      nextRenewalDate: new Date(Date.now() + 86400000 * 5).toISOString().slice(0, 10),
    });
    await loadSubs();
  };

  const updateStatus = async (id, status) => {
    await api.updateSubscriptionStatus(id, status);
    await loadSubs();
  };

  return (
    <Layout title="Smart Subscription Watchdog">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="glass-card p-5 border-l-4 border-l-teal-600 flex items-start gap-3">
          <Repeat className="w-6 h-6 text-teal-600 flex-shrink-0 mt-0.5" />
          <div>
            <h2 className="font-bold text-slate-900 dark:text-white text-base">Smart Subscription Watchdog</h2>
            <p className="text-xs text-slate-500 dark:text-white/55 mt-0.5">
              Monitor recurring UPI payments for duplicate subscriptions, unexpected price hikes, and upcoming renewals.
            </p>
          </div>
        </div>

        <form onSubmit={handleAdd} className="glass-card p-6 space-y-4">
          <div className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
            <Plus className="w-4 h-4 text-teal-600" /> Track Recurring Payment
          </div>
          <div className="grid sm:grid-cols-3 gap-3">
            <input type="text" value={form.merchantName} onChange={(e) => setForm((f) => ({ ...f, merchantName: e.target.value }))} className="input-field text-sm" placeholder="Service Name" required />
            <input type="text" value={form.upiId} onChange={(e) => setForm((f) => ({ ...f, upiId: e.target.value }))} className="input-field text-sm" placeholder="Merchant UPI ID" required />
            <input type="number" value={form.amount} onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))} className="input-field text-sm" placeholder="Current Amount (₹)" required />
            <input type="number" value={form.previousAmount} onChange={(e) => setForm((f) => ({ ...f, previousAmount: e.target.value }))} className="input-field text-sm" placeholder="Previous Amount (optional)" />
            <select value={form.billingCycle} onChange={(e) => setForm((f) => ({ ...f, billingCycle: e.target.value }))} className="input-field text-sm">
              <option>Monthly</option>
              <option>Quarterly</option>
              <option>Yearly</option>
            </select>
            <input type="date" value={form.nextRenewalDate} onChange={(e) => setForm((f) => ({ ...f, nextRenewalDate: e.target.value }))} className="input-field text-sm" required />
          </div>
          <button type="submit" className="btn-primary text-sm py-2.5 px-5">Add to Watchdog</button>
        </form>

        <div className="glass-card p-6 space-y-3">
          <h3 className="font-bold text-slate-900 dark:text-white text-sm">Monitored Subscriptions</h3>
          {loading ? (
            <div className="text-xs text-slate-400 py-6 text-center">Loading subscriptions...</div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-white/5">
              {subs.map((s) => (
                <div key={s.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-sm text-slate-900 dark:text-white">{s.merchant_name}</span>
                      <span className="font-mono text-xs text-teal-700 dark:text-cyan-400">₹{s.amount}/{s.billing_cycle}</span>
                      <span className={s.status === 'active' ? 'badge-success' : 'badge-pending'}>{s.status.toUpperCase()}</span>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-white/50">
                      UPI: {s.upi_id} • Next Renewal: {s.next_renewal_date}
                    </div>
                    {s.alerts?.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {s.alerts.map((al, i) => (
                          <span key={i} className="badge-high flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3" /> {al.message}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {s.status === 'active' ? (
                      <button onClick={() => updateStatus(s.id, 'paused')} className="btn-secondary text-xs py-1.5 px-2.5 flex items-center gap-1">
                        <PauseCircle className="w-3.5 h-3.5" /> Pause Alert
                      </button>
                    ) : (
                      <button onClick={() => updateStatus(s.id, 'active')} className="btn-secondary text-xs py-1.5 px-2.5 flex items-center gap-1">
                        <PlayCircle className="w-3.5 h-3.5" /> Resume
                      </button>
                    )}
                    {s.status !== 'cancelled' && (
                      <button onClick={() => updateStatus(s.id, 'cancelled')} className="btn-danger text-xs py-1.5 px-2.5 flex items-center gap-1">
                        <XCircle className="w-3.5 h-3.5" /> Mark Cancelled
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {disclaimer && (
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-[11px] text-slate-500 dark:text-white/50 flex items-center gap-2">
              <Info className="w-4 h-4 flex-shrink-0" /> {disclaimer}
            </div>
          )}
        </div>
      </div>
    </Layout>
  );
}
