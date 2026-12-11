import { useState, useEffect } from 'react';
import {
  Building2, ShieldCheck, Plus, QrCode, CheckCircle, XCircle,
  Clock, Download, AlertCircle, FileSignature
} from 'lucide-react';
import Layout from '../components/Layout';
import { api } from '../utils/api';

export default function InstitutionPortal() {
  const [institutions, setInstitutions] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedQR, setSelectedQR] = useState(null);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [instForm, setInstForm] = useState({ name: '', code: '', upiId: '', email: '' });
  const [invForm, setInvForm] = useState({
    institutionId: '',
    invoiceNumber: '',
    studentId: '',
    studentName: '',
    amount: '',
    dueDate: new Date(Date.now() + 86400000 * 30).toISOString().slice(0, 10),
    description: '',
    upiId: '',
  });

  const loadData = async () => {
    setLoading(true);
    try {
      const [instRes, invRes] = await Promise.all([api.getInstitutions(), api.getInvoices()]);
      const insts = instRes.institutions || [];
      setInstitutions(insts);
      setInvoices(invRes.invoices || []);
      if (insts.length > 0 && !invForm.institutionId) {
        setInvForm((f) => ({ ...f, institutionId: insts[0].id, upiId: insts[0].upi_id }));
      }
    } catch (err) {
      setError(err.message || 'Failed to load institution portal data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleRegisterInstitution = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    try {
      await api.registerInstitution(instForm);
      setInstForm({ name: '', code: '', upiId: '', email: '' });
      setSuccessMsg('Institution registered with ECDSA P-256 keypair! Status is Pending until Admin verifies.');
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCreateInvoice = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    try {
      const res = await api.createInvoice(invForm);
      setSuccessMsg(`Signed FeeProof invoice ${res.invoice.invoice_number} created!`);
      setInvForm((f) => ({
        ...f,
        invoiceNumber: '',
        studentId: '',
        studentName: '',
        amount: '',
        description: '',
      }));
      setSelectedQR(res.invoice);
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleStatusChange = async (id, status) => {
    setError('');
    try {
      await api.updateInvoiceStatus(id, status);
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <Layout title="FeeProof Institution Portal">
      <div className="space-y-6">
        <div className="glass-card p-6 border-gradient flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/20 flex items-center justify-center">
              <FileSignature className="w-5 h-5 text-cyan-400" />
            </div>
            <div>
              <h2 className="text-white font-semibold text-lg">FeeProof Cryptographic Invoice Issuer</h2>
              <p className="text-white/40 text-xs">Sign student fee invoices with ECDSA P-256 private keys &amp; generate tamper-proof QRs</p>
            </div>
          </div>
          <span className="badge-low text-xs">ECDSA P-256 Active</span>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0" /> {error}
          </div>
        )}
        {successMsg && (
          <div className="p-3 rounded-xl bg-green-500/10 border border-green-500/30 text-green-400 text-xs flex items-center gap-2">
            <CheckCircle className="w-4 h-4 flex-shrink-0" /> {successMsg}
          </div>
        )}

        <div className="grid lg:grid-cols-2 gap-6">
          {/* Create Signed Invoice */}
          <div className="glass-card p-6">
            <h3 className="text-white font-semibold text-sm mb-4 flex items-center gap-2">
              <Plus className="w-4 h-4 text-cyan-400" /> Issue Signed FeeProof Invoice
            </h3>
            <form onSubmit={handleCreateInvoice} className="space-y-3">
              <div>
                <label className="block text-xs text-white/60 mb-1">Institution</label>
                <select
                  value={invForm.institutionId}
                  onChange={(e) => {
                    const inst = institutions.find((i) => i.id === e.target.value);
                    setInvForm((f) => ({ ...f, institutionId: e.target.value, upiId: inst?.upi_id || f.upiId }));
                  }}
                  className="input-field text-sm py-2 bg-navy-900"
                  required
                >
                  {institutions.map((inst) => (
                    <option key={inst.id} value={inst.id}>
                      {inst.name} ({inst.status.toUpperCase()})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-white/60 mb-1">Invoice Number</label>
                  <input type="text" value={invForm.invoiceNumber} onChange={(e) => setInvForm((f) => ({ ...f, invoiceNumber: e.target.value }))} className="input-field text-sm py-2" placeholder="IITB/2026/050" required />
                </div>
                <div>
                  <label className="block text-xs text-white/60 mb-1">Student ID</label>
                  <input type="text" value={invForm.studentId} onChange={(e) => setInvForm((f) => ({ ...f, studentId: e.target.value }))} className="input-field text-sm py-2" placeholder="24B1099" required />
                </div>
                <div>
                  <label className="block text-xs text-white/60 mb-1">Student Name</label>
                  <input type="text" value={invForm.studentName} onChange={(e) => setInvForm((f) => ({ ...f, studentName: e.target.value }))} className="input-field text-sm py-2" placeholder="Alex Johnson" required />
                </div>
                <div>
                  <label className="block text-xs text-white/60 mb-1">Amount (₹)</label>
                  <input type="number" min="1" value={invForm.amount} onChange={(e) => setInvForm((f) => ({ ...f, amount: e.target.value }))} className="input-field text-sm py-2" placeholder="35000" required />
                </div>
                <div>
                  <label className="block text-xs text-white/60 mb-1">Due Date</label>
                  <input type="date" value={invForm.dueDate} onChange={(e) => setInvForm((f) => ({ ...f, dueDate: e.target.value }))} className="input-field text-sm py-2" required />
                </div>
                <div>
                  <label className="block text-xs text-white/60 mb-1">Institution UPI ID</label>
                  <input type="text" value={invForm.upiId} onChange={(e) => setInvForm((f) => ({ ...f, upiId: e.target.value }))} className="input-field text-sm py-2" placeholder="iitb.fees@oksbi" required />
                </div>
              </div>

              <div>
                <label className="block text-xs text-white/60 mb-1">Description</label>
                <input type="text" value={invForm.description} onChange={(e) => setInvForm((f) => ({ ...f, description: e.target.value }))} className="input-field text-sm py-2" placeholder="Semester V Tuition Fee" />
              </div>

              <button type="submit" className="btn-primary w-full text-sm py-2.5 flex items-center justify-center gap-2">
                <ShieldCheck className="w-4 h-4" /> Sign &amp; Generate FeeProof QR
              </button>
            </form>
          </div>

          {/* Register Institution */}
          <div className="glass-card p-6 flex flex-col justify-between space-y-4">
            <div>
              <h3 className="text-white font-semibold text-sm mb-4 flex items-center gap-2">
                <Building2 className="w-4 h-4 text-blue-400" /> Register New Institution
              </h3>
              <form onSubmit={handleRegisterInstitution} className="space-y-3">
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-white/60 mb-1">Institution Name</label>
                    <input type="text" value={instForm.name} onChange={(e) => setInstForm((f) => ({ ...f, name: e.target.value }))} className="input-field text-sm py-2" placeholder="CMRIT Bengaluru" required />
                  </div>
                  <div>
                    <label className="block text-xs text-white/60 mb-1">Institution Code</label>
                    <input type="text" value={instForm.code} onChange={(e) => setInstForm((f) => ({ ...f, code: e.target.value }))} className="input-field text-sm py-2" placeholder="CMRIT01" required />
                  </div>
                  <div>
                    <label className="block text-xs text-white/60 mb-1">Official UPI ID</label>
                    <input type="text" value={instForm.upiId} onChange={(e) => setInstForm((f) => ({ ...f, upiId: e.target.value }))} className="input-field text-sm py-2" placeholder="cmrit.fees@okaxis" required />
                  </div>
                  <div>
                    <label className="block text-xs text-white/60 mb-1">Official Email</label>
                    <input type="email" value={instForm.email} onChange={(e) => setInstForm((f) => ({ ...f, email: e.target.value }))} className="input-field text-sm py-2" placeholder="accounts@cmrit.ac.in" required />
                  </div>
                </div>
                <button type="submit" className="btn-secondary w-full text-sm py-2.5">
                  Register Institution (Generates P-256 Keypair)
                </button>
              </form>
            </div>

            {selectedQR && (
              <div className="p-4 rounded-xl bg-white/5 border border-cyan-500/30 flex items-center gap-4">
                <img src={selectedQR.qrDataUrl} alt="FeeProof QR" className="w-24 h-24 rounded-lg bg-white p-1" />
                <div className="flex-1 min-w-0 text-xs space-y-1">
                  <div className="text-cyan-400 font-bold">{selectedQR.invoice_number}</div>
                  <div className="text-white truncate">{selectedQR.student_name} • ₹{Number(selectedQR.amount).toLocaleString('en-IN')}</div>
                  <div className="text-white/40 font-mono truncate">Sig: {selectedQR.signature?.slice(0, 24)}...</div>
                  <a href={selectedQR.qrDataUrl} download={`FeeProof_${selectedQR.invoice_number.replace(/\//g, '_')}.png`} className="inline-flex items-center gap-1 text-cyan-400 hover:underline pt-1">
                    <Download className="w-3.5 h-3.5" /> Download QR PNG
                  </a>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Issued Invoices Table */}
        <div className="glass-card p-6">
          <h3 className="text-white font-semibold mb-4">Issued FeeProof Invoices</h3>
          {loading ? (
            <div className="text-white/40 text-sm py-6 text-center">Loading invoices...</div>
          ) : (
            <div className="divide-y divide-white/5">
              {invoices.map((inv) => (
                <div key={inv.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="text-white font-semibold text-sm">{inv.invoice_number}</span>
                      <span className={
                        inv.status === 'paid' ? 'badge-success' :
                        inv.status === 'unpaid' ? 'badge-pending' : 'badge-failed'
                      }>
                        {inv.status.toUpperCase()}
                      </span>
                      <span className="text-[11px] text-white/40">Inst: {inv.institution_status}</span>
                    </div>
                    <div className="text-xs text-white/60">
                      {inv.institution_name} • Student: {inv.student_name} ({inv.student_id}) • Due: {inv.due_date}
                    </div>
                    <div className="text-[11px] font-mono text-white/30">
                      Amount: ₹{Number(inv.amount).toLocaleString('en-IN')} • UPI: {inv.upi_id}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button onClick={() => setSelectedQR(inv)} className="btn-secondary py-1.5 px-3 text-xs flex items-center gap-1">
                      <QrCode className="w-3.5 h-3.5" /> View QR
                    </button>
                    {inv.status === 'unpaid' && (
                      <>
                        <button onClick={() => handleStatusChange(inv.id, 'expired')} className="btn-secondary py-1.5 px-2.5 text-xs text-yellow-400">
                          <Clock className="w-3.5 h-3.5" />
                        </button>
                        <button onClick={() => handleStatusChange(inv.id, 'cancelled')} className="btn-danger py-1.5 px-2.5 text-xs">
                          <XCircle className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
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
