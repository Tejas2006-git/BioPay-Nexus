import { useState, useEffect } from 'react';
import { FolderLock, Plus, Download, AlertTriangle, CheckCircle } from 'lucide-react';
import { jsPDF } from 'jspdf';
import Layout from '../components/Layout';
import { api } from '../utils/api';

export default function EvidenceVault() {
  const [evidence, setEvidence] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({ title: '', incidentType: 'Suspicious QR / Payment Request', recipient: '', upiId: '', amount: '', notes: '' });
  const [msg, setMsg] = useState('');

  const loadVault = async () => {
    setLoading(true);
    try {
      const res = await api.getEvidenceVault();
      setEvidence(res.evidence || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadVault();
  }, []);

  const handleSave = async (e) => {
    e.preventDefault();
    setMsg('');
    const res = await api.saveEvidence(form);
    setMsg(res.message);
    setForm({ title: '', incidentType: 'Suspicious QR / Payment Request', recipient: '', upiId: '', amount: '', notes: '' });
    await loadVault();
  };

  const downloadReport = (item) => {
    const doc = new jsPDF();
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, 210, 36, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(16);
    doc.text('BIOPAY NEXUS — FRAUD EVIDENCE REPORT', 14, 18);
    doc.setFontSize(9);
    doc.text('For incident documentation & cybercrime reporting. Does not guarantee fund recovery.', 14, 28);

    doc.setTextColor(20, 20, 20);
    doc.setFontSize(11);
    const rows = [
      ['Evidence ID', item.id],
      ['Title', item.title],
      ['Incident Type', item.incident_type],
      ['Reported At', new Date(item.created_at).toLocaleString('en-IN')],
      ['Recipient', item.recipient || 'N/A'],
      ['UPI ID', item.upi_id || 'N/A'],
      ['Amount', `INR ${Number(item.amount || 0).toLocaleString('en-IN')}`],
      ['Transaction Ref', item.transaction_ref || 'N/A'],
      ['Warnings', (item.warnings || []).join('; ') || 'None'],
      ['Notes', item.notes || 'None'],
    ];

    let y = 50;
    rows.forEach(([k, v]) => {
      doc.setFont(undefined, 'bold');
      doc.text(`${k}:`, 14, y);
      doc.setFont(undefined, 'normal');
      const wrapped = doc.splitTextToSize(String(v), 125);
      doc.text(wrapped, 60, y);
      y += Math.max(8, wrapped.length * 6 + 2);
    });

    doc.save(`BioPay_Evidence_${item.id}.pdf`);
  };

  return (
    <Layout title="Fraud Evidence Vault">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="glass-card p-5 border-l-4 border-l-purple-600 flex items-start gap-3">
          <FolderLock className="w-6 h-6 text-purple-600 flex-shrink-0 mt-0.5" />
          <div>
            <h2 className="font-bold text-slate-900 dark:text-white text-base">Fraud Evidence Vault</h2>
            <p className="text-xs text-slate-500 dark:text-white/55 mt-0.5">
              Preserve timestamps, suspicious UPI IDs, payment references, and security warnings into downloadable PDF reports.
            </p>
          </div>
        </div>

        <form onSubmit={handleSave} className="glass-card p-6 space-y-4">
          <div className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
            <Plus className="w-4 h-4 text-teal-600" /> Log Suspicious Incident
          </div>
          <div className="grid sm:grid-cols-2 gap-3.5">
            <input type="text" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} className="input-field text-sm" placeholder="Incident Title (e.g. Fake KYC SMS)" required />
            <select value={form.incidentType} onChange={(e) => setForm((f) => ({ ...f, incidentType: e.target.value }))} className="input-field text-sm">
              <option>Suspicious QR / Payment Request</option>
              <option>Payee Identity Mismatch</option>
              <option>Altered Invoice</option>
              <option>Scam Message / Phishing Link</option>
            </select>
            <input type="text" value={form.recipient} onChange={(e) => setForm((f) => ({ ...f, recipient: e.target.value }))} className="input-field text-sm" placeholder="Claimed Recipient Name" />
            <input type="text" value={form.upiId} onChange={(e) => setForm((f) => ({ ...f, upiId: e.target.value }))} className="input-field text-sm" placeholder="Destination UPI ID" />
            <input type="number" value={form.amount} onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))} className="input-field text-sm" placeholder="Requested Amount (₹)" />
            <input type="text" value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} className="input-field text-sm" placeholder="Additional incident notes" />
          </div>
          {msg && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-700 flex items-center gap-2">
              <CheckCircle className="w-4 h-4" /> {msg}
            </div>
          )}
          <button type="submit" className="btn-primary text-sm py-2.5 px-5">Save to Evidence Vault</button>
        </form>

        <div className="glass-card p-6 space-y-3">
          <h3 className="font-bold text-slate-900 dark:text-white text-sm">Saved Evidence Records ({evidence.length})</h3>
          {loading ? (
            <div className="text-xs text-slate-400 py-6 text-center">Loading vault...</div>
          ) : evidence.length === 0 ? (
            <div className="text-xs text-slate-400 py-6 text-center">No incidents saved yet.</div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-white/5">
              {evidence.map((ev) => (
                <div key={ev.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-500" /> {ev.title}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-white/50 mt-0.5">
                      {ev.incident_type} • UPI: {ev.upi_id || 'N/A'} • ₹{Number(ev.amount || 0).toLocaleString('en-IN')}
                    </div>
                  </div>
                  <button onClick={() => downloadReport(ev)} className="btn-secondary text-xs py-1.5 px-3 flex items-center gap-1.5 self-start sm:self-auto">
                    <Download className="w-3.5 h-3.5" /> Evidence PDF
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Layout>
  );
}
