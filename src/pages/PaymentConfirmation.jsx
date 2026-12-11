import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Shield, AlertTriangle, ArrowRight, Edit3, User, Hash, FileText,
  AlertCircle, ShieldCheck, ShieldAlert, Lock, BadgeCheck, FolderLock
} from 'lucide-react';
import Layout from '../components/Layout';
import { getPendingPayment, setPendingPayment, clearPendingPayment } from '../utils/storage';
import { api } from '../utils/api';

export default function PaymentConfirmation() {
  const navigate = useNavigate();
  const [payment, setPayment] = useState(null);
  const [amount, setAmount] = useState(0);
  const [upiId, setUpiId] = useState('');
  const [editMode, setEditMode] = useState(false);
  const [risk, setRisk] = useState(null);
  const [passport, setPassport] = useState(null);
  const [feeProofVerdict, setFeeProofVerdict] = useState(null);
  const [lockedIntent, setLockedIntent] = useState(null);
  const [mediumAck, setMediumAck] = useState(false);
  const [emergencyAck, setEmergencyAck] = useState(false);
  const [trustedContact, setTrustedContact] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [savedEvidenceMsg, setSavedEvidenceMsg] = useState('');

  const runFullReview = useCallback(async (p, amt, upi) => {
    setLoading(true);
    setError('');
    setLockedIntent(null);
    try {
      const [ppRes, fpRes] = await Promise.all([
        api.lookupPassport({ upiId: upi, displayedName: p.recipient }),
        p.invoiceId
          ? api.verifyFeeProof({
              invoiceId: p.invoiceId,
              amount: amt,
              upiId: upi,
              signature: p.presentedSignature,
            })
          : Promise.resolve(null),
      ]);
      setPassport(ppRes);
      setFeeProofVerdict(fpRes);

      const fpStatus = fpRes
        ? (fpRes.verdict === 'GREEN' ? 'VERIFIED' : fpRes.verdict === 'RED' ? 'BLOCKED' : 'PENDING')
        : (p.feeProofStatus || 'UNSIGNED');

      const { risk: riskRes } = await api.assessRisk({
        amount: amt,
        recipient: p.recipient,
        upiId: upi,
        description: p.note,
        invoiceId: p.invoiceId,
        feeProofStatus: fpStatus,
        originalRecipient: p.originalRecipient,
      });

      // Elevate risk if Payee Identity Passport detected a mismatch
      if (ppRes?.mismatch) {
        riskRes.score = Math.min(100, riskRes.score + 40);
        riskRes.category = riskRes.score >= 61 ? 'HIGH' : riskRes.score >= 31 ? 'MEDIUM' : 'LOW';
        riskRes.level = riskRes.category.toLowerCase();
        riskRes.reasons = [ppRes.mismatchReason, ...riskRes.reasons];
      }

      setRisk(riskRes);
    } catch (err) {
      setError(err.message || 'Failed to verify payment details.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const p = getPendingPayment();
    if (!p) {
      navigate('/qr-scanner');
      return;
    }
    setPayment(p);
    setAmount(Number(p.amount || 0));
    setUpiId(p.upiId || '');
    runFullReview(p, Number(p.amount || 0), p.upiId || '');
  }, [navigate, runFullReview]);

  const handleApplyEdit = async () => {
    setEditMode(false);
    // If an intent was already locked, verify endpoint will invalidate it cleanly
    if (lockedIntent) {
      await api.verifyPaymentIntent({
        intentId: lockedIntent.id,
        recipientName: payment.recipient,
        upiId,
        amount,
      }).catch(() => {});
    }
    const updated = { ...payment, amount: Number(amount), upiId };
    setPayment(updated);
    setPendingPayment(updated);
    runFullReview(updated, Number(amount), upiId);
  };

  const handleLockIntent = async () => {
    setError('');
    try {
      const res = await api.lockPaymentIntent({
        recipientName: payment.recipient,
        upiId,
        amount,
        invoiceRef: payment.ref || '',
      });
      setLockedIntent(res.intent);
    } catch (err) {
      setError(err.message || 'Could not lock payment intent.');
    }
  };

  const handleSaveToVault = async () => {
    try {
      const res = await api.saveEvidence({
        title: `Suspicious Payment Request — ${payment.recipient}`,
        incidentType: passport?.mismatch ? 'Payee Identity Mismatch' : 'High-Risk Payment Warning',
        recipient: payment.recipient,
        upiId,
        amount,
        transactionRef: payment.ref || '',
        warnings: risk?.reasons || [],
        notes: trustedContact ? `Trusted contact notified: ${trustedContact}` : 'Saved from FraudShield review',
      });
      setSavedEvidenceMsg(res.message);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleProceed = () => {
    if (feeProofVerdict && !feeProofVerdict.verified) {
      setError('Blocked: Failed digital signature cannot be overridden.');
      return;
    }
    if (risk?.category === 'MEDIUM' && !mediumAck) {
      setError('Please confirm the Medium Risk warning before proceeding.');
      return;
    }
    if (risk?.category === 'HIGH' && !emergencyAck) {
      setError('Emergency Payment Protection requires explicit confirmation before proceeding.');
      return;
    }
    if (!lockedIntent) {
      setError('Please click "Lock Payment Intent" first to cryptographically bind amount and recipient.');
      return;
    }

    setPendingPayment({
      ...payment,
      amount: Number(amount),
      upiId,
      risk,
      lockedIntent,
      trustedContact,
      feeProofStatus: feeProofVerdict?.verified ? 'VERIFIED' : 'UNSIGNED',
    });
    navigate('/biometric-verification');
  };

  if (!payment) return null;

  const isFeeProofBlocked = Boolean(feeProofVerdict && !feeProofVerdict.verified);

  return (
    <Layout title="Payment Review & Risk Check">
      <div className="max-w-2xl mx-auto space-y-5">
        {/* Payee Identity Passport */}
        {passport && (
          <div className={`glass-card p-4 border-l-4 ${
            passport.mismatch ? 'border-l-red-500 bg-red-50/50 dark:bg-red-500/10' :
            passport.verificationStatus === 'verified' ? 'border-l-emerald-500' : 'border-l-amber-500'
          }`}>
            <div className="flex items-center gap-2 font-bold text-sm text-slate-900 dark:text-white">
              {passport.mismatch ? <ShieldAlert className="w-4 h-4 text-red-600" /> :
               passport.verificationStatus === 'verified' ? <BadgeCheck className="w-4 h-4 text-emerald-600" /> :
               <AlertTriangle className="w-4 h-4 text-amber-600" />}
              <span>
                {passport.mismatch ? 'Payee Identity Mismatch Warning' :
                 passport.verificationStatus === 'verified' ? `Payee Identity Passport: ${passport.passport.merchant_name}` :
                 'Payee Identity: Unverified UPI Destination'}
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-white/75 mt-1">
              {passport.mismatch ? passport.mismatchReason : passport.disclaimer}
            </p>
          </div>
        )}

        {/* FeeProof Verdict */}
        {feeProofVerdict && (
          <div className={`glass-card p-4 border-l-4 ${feeProofVerdict.verified ? 'border-l-emerald-500' : 'border-l-red-500'}`}>
            <div className="flex items-center gap-2 font-bold text-sm text-slate-900 dark:text-white">
              <ShieldCheck className={`w-4 h-4 ${feeProofVerdict.verified ? 'text-emerald-600' : 'text-red-600'}`} />
              <span>Digital Signature: {feeProofVerdict.verdict} — {feeProofVerdict.statusLabel}</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-white/75 mt-1">{feeProofVerdict.reason}</p>
          </div>
        )}

        {/* Payment Summary */}
        <div className="glass-card p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-slate-900 dark:text-white font-bold flex items-center gap-2">
              <FileText className="w-4 h-4 text-teal-600" /> Payment Summary
            </h2>
            <button
              onClick={() => (editMode ? handleApplyEdit() : setEditMode(true))}
              className="text-xs px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-white/10 text-teal-700 dark:text-cyan-400 font-medium flex items-center gap-1"
            >
              <Edit3 className="w-3.5 h-3.5" /> {editMode ? 'Apply & Re-Verify' : 'Edit Details'}
            </button>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10">
            <div className="text-xs text-slate-500 dark:text-white/50">Amount to Pay</div>
            {editMode ? (
              <input type="number" value={amount} onChange={(e) => setAmount(Number(e.target.value) || 0)} className="input-field mt-1 text-xl font-bold w-48" />
            ) : (
              <div className="text-3xl font-extrabold text-slate-900 dark:text-white mt-0.5">₹{Number(amount).toLocaleString('en-IN')}</div>
            )}
          </div>

          <div className="grid sm:grid-cols-2 gap-3 text-sm">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-white/5">
              <div className="text-xs text-slate-500 dark:text-white/45 flex items-center gap-1"><User className="w-3 h-3" /> Recipient</div>
              <div className="font-semibold text-slate-900 dark:text-white mt-0.5">{payment.recipient}</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-white/5">
              <div className="text-xs text-slate-500 dark:text-white/45 flex items-center gap-1"><Hash className="w-3 h-3" /> UPI ID</div>
              {editMode ? (
                <input type="text" value={upiId} onChange={(e) => setUpiId(e.target.value)} className="input-field mt-1 text-xs py-1" />
              ) : (
                <div className="font-mono text-teal-700 dark:text-cyan-400 text-xs mt-1 break-all">{upiId || 'N/A'}</div>
              )}
            </div>
          </div>
        </div>

        {/* FraudShield Risk Score */}
        {!loading && risk && (
          <div className="glass-card p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Shield className={`w-5 h-5 ${risk.category === 'HIGH' ? 'text-red-600' : risk.category === 'MEDIUM' ? 'text-amber-500' : 'text-emerald-600'}`} />
                <div>
                  <h3 className="font-bold text-sm text-slate-900 dark:text-white">FraudShield Risk Assessment</h3>
                  <p className="text-[11px] text-slate-500 dark:text-white/45">Explainable rule-based analysis (0–100)</p>
                </div>
              </div>
              <span className={risk.category === 'HIGH' ? 'badge-high' : risk.category === 'MEDIUM' ? 'badge-medium' : 'badge-low'}>
                {risk.score}/100 • {risk.category} RISK
              </span>
            </div>

            <div className="h-2.5 bg-slate-100 dark:bg-white/10 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  risk.category === 'HIGH' ? 'bg-red-500' : risk.category === 'MEDIUM' ? 'bg-amber-500' : 'bg-emerald-500'
                }`}
                style={{ width: `${risk.score}%` }}
              />
            </div>

            <ul className="space-y-1.5 text-xs text-slate-700 dark:text-white/80">
              {risk.reasons.map((r, i) => (
                <li key={i} className="flex items-start gap-2">
                  <AlertCircle className="w-3.5 h-3.5 mt-0.5 text-slate-400 flex-shrink-0" />
                  <span>{r}</span>
                </li>
              ))}
            </ul>

            {risk.category === 'MEDIUM' && !isFeeProofBlocked && (
              <label className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/25 text-xs text-amber-900 dark:text-amber-200 cursor-pointer">
                <input type="checkbox" checked={mediumAck} onChange={(e) => setMediumAck(e.target.checked)} className="mt-0.5 accent-amber-600" />
                <span>I have reviewed the warning and confirm this recipient is legitimate.</span>
              </label>
            )}

            {/* FEATURE 8: Emergency Payment Protection */}
            {risk.category === 'HIGH' && !isFeeProofBlocked && (
              <div className="p-4 rounded-xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 space-y-3">
                <div className="flex items-center gap-2 text-red-700 dark:text-red-400 font-bold text-sm">
                  <AlertTriangle className="w-4 h-4" /> Emergency Payment Protection
                </div>
                <p className="text-xs text-red-700/90 dark:text-red-200">
                  This payment has a HIGH risk score ({risk.score}/100). We strongly recommend cancelling unless you directly verified this payee.
                </p>
                <div>
                  <label className="block text-[11px] text-slate-700 dark:text-white/75 mb-1">Optional Trusted Contact (Email / Phone for confirmation log)</label>
                  <input
                    type="text"
                    value={trustedContact}
                    onChange={(e) => setTrustedContact(e.target.value)}
                    className="input-field text-xs py-2"
                    placeholder="e.g. family@example.com or +91 98..."
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={handleSaveToVault} className="btn-secondary text-xs py-1.5 px-3 flex items-center gap-1.5">
                    <FolderLock className="w-3.5 h-3.5" /> Save to Fraud Evidence Vault
                  </button>
                  <button type="button" onClick={() => { clearPendingPayment(); navigate('/dashboard'); }} className="btn-danger text-xs py-1.5 px-3">
                    Cancel &amp; Go Back
                  </button>
                </div>
                {savedEvidenceMsg && <div className="text-xs text-emerald-700 dark:text-emerald-400">{savedEvidenceMsg}</div>}
                <label className="flex items-start gap-2 text-xs text-red-800 dark:text-red-200 cursor-pointer pt-1">
                  <input type="checkbox" checked={emergencyAck} onChange={(e) => setEmergencyAck(e.target.checked)} className="mt-0.5 accent-red-600" />
                  <span>I understand the high risk and want to proceed to BioAuth + UPI verification.</span>
                </label>
              </div>
            )}
          </div>
        )}

        {/* FEATURE 3: Payment Intent Lock */}
        {!isFeeProofBlocked && (
          <div className="glass-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-purple-600" />
                <div>
                  <h3 className="font-bold text-sm text-slate-900 dark:text-white">Payment Intent Lock</h3>
                  <p className="text-[11px] text-slate-500 dark:text-white/45">
                    Server-signed lock prevents silent amount or UPI tampering before opening your UPI app.
                  </p>
                </div>
              </div>
              {!lockedIntent ? (
                <button onClick={handleLockIntent} className="btn-secondary text-xs py-2 px-3.5 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-500/30">
                  Lock Intent
                </button>
              ) : (
                <span className="badge-success">LOCKED</span>
              )}
            </div>

            {lockedIntent && (
              <div className="p-3 rounded-xl bg-purple-50 dark:bg-purple-500/10 border border-purple-200 dark:border-purple-500/25 text-xs space-y-1">
                <div><strong>Ref:</strong> <span className="font-mono">{lockedIntent.transactionRef}</span> • <strong>Locked Amount:</strong> ₹{lockedIntent.amount}</div>
                <div className="text-slate-500 dark:text-white/50 font-mono truncate">Sig: {lockedIntent.signature}</div>
                <div className="text-slate-500 dark:text-white/50">Expires: {new Date(lockedIntent.expiresAt).toLocaleTimeString()}</div>
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl bg-red-50 dark:bg-red-500/10 border border-red-200 text-xs text-red-600 dark:text-red-400 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0" /> <span>{error}</span>
          </div>
        )}

        <div className="flex gap-3">
          <button onClick={() => { clearPendingPayment(); navigate('/dashboard'); }} className="btn-secondary text-sm">
            Cancel
          </button>
          <button onClick={handleProceed} disabled={loading || isFeeProofBlocked} className="btn-primary flex-1 flex items-center justify-center gap-2 text-sm py-3">
            {isFeeProofBlocked ? 'Blocked by Verification' : <>Verify Device &amp; Choose UPI App <ArrowRight className="w-4 h-4" /></>}
          </button>
        </div>
      </div>
    </Layout>
  );
}
