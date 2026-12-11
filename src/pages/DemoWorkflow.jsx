import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { PlayCircle, ShieldCheck, ShieldAlert, AlertTriangle, Copy, SearchCheck, GitCompare, ArrowRight } from 'lucide-react';
import Layout from '../components/Layout';
import { api } from '../utils/api';
import { setPendingPayment } from '../utils/storage';

export default function DemoWorkflow() {
  const navigate = useNavigate();
  const [invoices, setInvoices] = useState([]);

  useEffect(() => {
    api.getInvoices().then((res) => setInvoices(res.invoices || [])).catch(() => {});
  }, []);

  const launchVerifiedBusiness = () => {
    setPendingPayment({
      recipient: 'ABC Services',
      amount: 1500,
      upiId: 'abc.services@okaxis',
      note: 'Home Maintenance Service',
      ref: 'ABC-2026-101',
      originalRecipient: 'ABC Services',
      type: 'Verified Business Payment',
      source: 'demo_verified',
      feeProofStatus: 'UNSIGNED',
    });
    navigate('/payment-confirmation');
  };

  const launchMismatchedQR = () => {
    setPendingPayment({
      recipient: 'ABC Services',
      amount: 2500,
      upiId: 'random.personal99@okhdfc',
      note: 'Service Charge (Mismatched Destination)',
      ref: 'FAKE-101',
      originalRecipient: 'ABC Services',
      type: 'Mismatched QR Test',
      source: 'demo_mismatch',
      feeProofStatus: 'UNSIGNED',
    });
    navigate('/payment-confirmation');
  };

  const launchHighRiskUnknown = () => {
    setPendingPayment({
      recipient: 'Unknown Vendor XYZ',
      amount: 95000,
      upiId: 'unknownvendor@okhdfc',
      note: 'Urgent transfer processing charge',
      ref: 'SUSP-999',
      originalRecipient: 'Unknown Vendor XYZ',
      type: 'High-Risk Transfer',
      source: 'demo_high_risk',
      feeProofStatus: 'UNSIGNED',
    });
    navigate('/payment-confirmation');
  };

  const launchDuplicateSigned = () => {
    const paid = invoices.find((i) => i.status === 'paid');
    if (!paid) return;
    setPendingPayment({
      recipient: paid.institution_name,
      amount: Number(paid.amount),
      upiId: paid.upi_id,
      note: `Duplicate Attempt ${paid.invoice_number}`,
      ref: paid.invoice_number,
      invoiceId: paid.id,
      presentedSignature: paid.signature,
      originalRecipient: paid.institution_name,
      type: 'Signed Invoice',
      source: 'demo_duplicate',
      feeProofStatus: 'UNSIGNED',
    });
    navigate('/payment-confirmation');
  };

  const scenarios = [
    {
      num: 'Scenario 1',
      title: 'Normal Verified Business Payment + UPI App Launch',
      desc: 'Payee Identity Passport verifies "ABC Services" (abc.services@okaxis), locks Payment Intent, verifies BioAuth/Password, and opens PhonePe / Google Pay / Paytm.',
      icon: ShieldCheck,
      color: 'text-emerald-600',
      action: launchVerifiedBusiness,
      btnLabel: 'Test Verified Pay',
    },
    {
      num: 'Scenario 2',
      title: 'Fake / Mismatched QR Detection',
      desc: 'QR displays "ABC Services" but destination UPI is "random.personal99@okhdfc". Payee Passport catches the impersonation immediately.',
      icon: ShieldAlert,
      color: 'text-red-600',
      action: launchMismatchedQR,
      btnLabel: 'Test Mismatched QR',
    },
    {
      num: 'Scenario 3',
      title: 'Invoice Change Detective (₹2,000 → ₹8,000)',
      desc: 'Compare an original invoice against a tampered invoice and highlight the exact modified fields before paying.',
      icon: GitCompare,
      color: 'text-purple-600',
      action: () => navigate('/invoice-scanner'),
      btnLabel: 'Open Change Detective',
    },
    {
      num: 'Scenario 4',
      title: 'Suspicious Payment Link / Scam SMS',
      desc: 'Analyze an urgent electricity-disconnect phishing SMS with a shortened URL and suspicious UPI ID.',
      icon: SearchCheck,
      color: 'text-amber-600',
      action: () => navigate('/scam-detective'),
      btnLabel: 'Open Scam Detective',
    },
    {
      num: 'Scenario 5',
      title: 'High-Risk Transaction & Emergency Protection',
      desc: 'Tests ₹95,000 transfer to Unknown Vendor XYZ. Triggers Emergency Payment Protection, Evidence Vault save, and explicit confirmation.',
      icon: AlertTriangle,
      color: 'text-red-600',
      action: launchHighRiskUnknown,
      btnLabel: 'Test High Risk',
    },
    {
      num: 'Scenario 6',
      title: 'Duplicate Signed Invoice Prevention',
      desc: 'Attempts to pay an already-settled signed invoice. Expect RED — BLOCKED.',
      icon: Copy,
      color: 'text-red-600',
      action: launchDuplicateSigned,
      btnLabel: 'Test Duplicate Block',
    },
  ];

  return (
    <Layout title="Hackathon Test Scenarios">
      <div className="max-w-4xl mx-auto space-y-5">
        <div className="glass-card p-5 border-l-4 border-l-purple-600 flex items-center gap-3">
          <PlayCircle className="w-6 h-6 text-purple-600 flex-shrink-0" />
          <div>
            <h2 className="font-bold text-slate-900 dark:text-white text-base">Universal Payment Security Scenarios</h2>
            <p className="text-xs text-slate-500 dark:text-white/55">One-click test cases for every fraud protection, verification, and UPI launch flow</p>
          </div>
        </div>

        <div className="grid gap-3.5">
          {scenarios.map((s) => {
            const Icon = s.icon;
            return (
              <div key={s.num} className="glass-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-white/10 flex items-center justify-center flex-shrink-0">
                    <Icon className={`w-5 h-5 ${s.color}`} />
                  </div>
                  <div>
                    <div className="text-xs font-mono font-bold text-teal-700 dark:text-cyan-400">{s.num}</div>
                    <div className="font-bold text-slate-900 dark:text-white text-sm">{s.title}</div>
                    <p className="text-xs text-slate-600 dark:text-white/60 mt-0.5">{s.desc}</p>
                  </div>
                </div>
                <button onClick={s.action} className="btn-primary text-xs py-2.5 px-4 flex items-center gap-1.5 flex-shrink-0">
                  {s.btnLabel} <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </Layout>
  );
}
