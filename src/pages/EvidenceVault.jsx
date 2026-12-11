import { useState, useEffect, useMemo } from 'react';
import {
  FolderLock, Plus, Download, AlertTriangle, CheckCircle,
  Search, Trash2, Eye, FileJson, X
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import Layout from '../components/Layout';
import { api } from '../utils/api';

const INCIDENT_TYPES = [
  'Suspicious QR Code',
  'Fake Payment Request',
  'UPI Scam',
  'Altered Invoice',
  'Scam SMS',
  'Merchant Impersonation',
  'Suspicious Payment Link',
  'Other Financial Fraud',
];

async function computeSha256Hex(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export default function EvidenceVault() {
  const [evidence, setEvidence] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [selected, setSelected] = useState(null);
  const [form, setForm] = useState({
    title: '',
    incidentType: INCIDENT_TYPES[0],
    recipient: '',
    upiId: '',
    amount: '',
    notes: '',
  });
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const loadVault = async () => {
    setLoading(true);
    try {
      const res = await api.getEvidenceVault();
      setEvidence(res.evidence || []);
    } catch (err) {
      setError(err.message || 'Failed to load Evidence Vault.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadVault();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return evidence.filter((ev) => {
      const typeOk = typeFilter === 'all' || ev.incident_type === typeFilter;
      const searchOk =
        !q ||
        (ev.title || '').toLowerCase().includes(q) ||
        (ev.upi_id || '').toLowerCase().includes(q) ||
        (ev.recipient || '').toLowerCase().includes(q) ||
        (ev.id || '').toLowerCase().includes(q);
      return typeOk && searchOk;
    });
  }, [evidence, search, typeFilter]);

  const handleSave = async (e) => {
    e.preventDefault();
    setMsg('');
    setError('');
    try {
      const res = await api.saveEvidence(form);
      setMsg(res.message);
      setForm({ title: '', incidentType: INCIDENT_TYPES[0], recipient: '', upiId: '', amount: '', notes: '' });
      await loadVault();
    } catch (err) {
      setError(err.message || 'Failed to save incident.');
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this evidence record? This action is logged in the audit trail.')) return;
    try {
      await api.deleteEvidence(id);
      if (selected?.id === id) setSelected(null);
      await loadVault();
    } catch (err) {
      setError(err.message || 'Failed to delete record.');
    }
  };

  const exportJsonPackage = async (item) => {
    const payload = {
      evidenceId: item.id,
      title: item.title,
      incidentType: item.incident_type,
      reportedAt: item.created_at,
      userSubmitted: {
        recipient: item.recipient || null,
        upiId: item.upi_id || null,
        amountINR: Number(item.amount || 0),
        transactionRef: item.transaction_ref || null,
        notes: item.notes || '',
      },
      systemWarnings: item.warnings || [],
      disclaimer: 'SHA-256 hash verifies post-export integrity only; it does not prove the original external evidence was genuine.',
    };
    const canonical = JSON.stringify(payload, null, 2);
    const sha256 = await computeSha256Hex(canonical);
    const finalPkg = JSON.stringify({ ...payload, exportSha256: sha256 }, null, 2);

    const blob = new Blob([finalPkg], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `BioPay_Forensic_${item.id}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const downloadReport = (item) => {
    const doc = new jsPDF();
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, 210, 36, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(16);
    doc.text('BIOPAY NEXUS — FRAUD EVIDENCE REPORT', 14, 18);
    doc.setFontSize(9);
    doc.text('For incident documentation & reporting. Does not guarantee fund recovery.', 14, 28);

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
              Preserve incident details, suspicious UPI IDs, warnings, and timestamps into PDF or SHA-256 hashed JSON forensic packages.
            </p>
          </div>
        </div>

        <form onSubmit={handleSave} className="glass-card p-6 space-y-4">
          <div className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
            <Plus className="w-4 h-4 text-teal-600" /> Report Suspicious Incident
          </div>
          <div className="grid sm:grid-cols-2 gap-3.5">
            <input type="text" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} className="input-field text-sm" placeholder="Incident Title (e.g. Fake KYC SMS)" required />
            <select value={form.incidentType} onChange={(e) => setForm((f) => ({ ...f, incidentType: e.target.value }))} className="input-field text-sm">
              {INCIDENT_TYPES.map((t) => <option key={t}>{t}</option>)}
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
          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-600">{error}</div>
          )}
          <button type="submit" className="btn-primary text-sm py-2.5 px-5">Save to Evidence Vault</button>
        </form>

        {/* Search & Filter */}
        <div className="glass-card p-4 flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="input-field pl-9 text-xs sm:text-sm py-2"
              placeholder="Search by ID, title, UPI ID, or recipient..."
            />
          </div>
          <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="input-field text-xs sm:text-sm py-2 sm:w-56">
            <option value="all">All Incident Types</option>
            {INCIDENT_TYPES.map((t) => <option key={t}>{t}</option>)}
          </select>
        </div>

        {/* Saved Evidence Records */}
        <div className="glass-card p-6 space-y-3">
          <h3 className="font-bold text-slate-900 dark:text-white text-sm">Saved Evidence Records ({filtered.length})</h3>
          {loading ? (
            <div className="text-xs text-slate-400 py-6 text-center">Loading vault...</div>
          ) : filtered.length === 0 ? (
            <div className="text-xs text-slate-400 py-6 text-center">No matching incidents found.</div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-white/5">
              {filtered.map((ev) => (
                <div key={ev.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-500" /> {ev.title}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-white/50 mt-0.5">
                      <span className="font-mono">{ev.id}</span> • {ev.incident_type} • UPI: {ev.upi_id || 'N/A'} • ₹{Number(ev.amount || 0).toLocaleString('en-IN')}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button onClick={() => setSelected(ev)} className="btn-secondary text-xs py-1.5 px-2.5 flex items-center gap-1">
                      <Eye className="w-3.5 h-3.5" /> Details
                    </button>
                    <button onClick={() => downloadReport(ev)} className="btn-secondary text-xs py-1.5 px-2.5 flex items-center gap-1">
                      <Download className="w-3.5 h-3.5" /> PDF
                    </button>
                    <button onClick={() => exportJsonPackage(ev)} className="btn-secondary text-xs py-1.5 px-2.5 flex items-center gap-1">
                      <FileJson className="w-3.5 h-3.5" /> JSON + SHA-256
                    </button>
                    <button onClick={() => handleDelete(ev.id)} className="btn-danger text-xs py-1.5 px-2.5" title="Delete Record">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Detailed Evidence View */}
        {selected && (
          <div className="glass-card p-6 border-l-4 border-l-teal-600 space-y-3 animate-slide-up">
            <div className="flex items-center justify-between">
              <div className="font-bold text-slate-900 dark:text-white text-base">Evidence Details: {selected.id}</div>
              <button onClick={() => setSelected(null)} className="p-1 text-slate-400 hover:text-slate-700"><X className="w-4 h-4" /></button>
            </div>
            <div className="grid sm:grid-cols-2 gap-3 text-xs">
              <div><strong>Title:</strong> {selected.title}</div>
              <div><strong>Incident Type:</strong> {selected.incident_type}</div>
              <div><strong>Recipient:</strong> {selected.recipient || 'N/A'}</div>
              <div><strong>UPI ID:</strong> <span className="font-mono">{selected.upi_id || 'N/A'}</span></div>
              <div><strong>Amount:</strong> ₹{Number(selected.amount || 0).toLocaleString('en-IN')}</div>
              <div><strong>Reported At:</strong> {new Date(selected.created_at).toLocaleString('en-IN')}</div>
            </div>
            {selected.notes && (
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-white/5 text-xs">
                <strong>User-Submitted Notes:</strong> {selected.notes}
              </div>
            )}
            {selected.warnings?.length > 0 && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 text-xs">
                <strong>System-Generated Warnings:</strong> {selected.warnings.join(' • ')}
              </div>
            )}
          </div>
        )}
      </div>
    </Layout>
  );
}
