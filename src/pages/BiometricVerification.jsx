import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Fingerprint, CheckCircle, XCircle, Lock, KeyRound, Smartphone,
  ExternalLink, Copy, Check, AlertTriangle, Info
} from 'lucide-react';
import Layout from '../components/Layout';
import { checkBiometricAvailability, authenticatePaymentWithPasskey } from '../utils/biometric';
import { getPendingPayment, clearPendingPayment } from '../utils/storage';
import { api } from '../utils/api';

const UPI_APPS = [
  { id: 'phonepe', name: 'PhonePe', badge: 'Purple UPI', color: 'bg-purple-600 text-white' },
  { id: 'gpay', name: 'Google Pay', badge: 'Tez Intent', color: 'bg-blue-600 text-white' },
  { id: 'paytm', name: 'Paytm', badge: 'Paytm UPI', color: 'bg-cyan-600 text-white' },
  { id: 'generic', name: 'Other Supported UPI App', badge: 'Standard upi://', color: 'bg-slate-800 text-white' },
];

export default function BiometricVerification() {
  const navigate = useNavigate();
  const [payment] = useState(() => getPendingPayment());
  const [bioAvail, setBioAvail] = useState(null);
  const [hasRegisteredPasskey, setHasRegisteredPasskey] = useState(false);
  const [password, setPassword] = useState('');
  const [verifiedAuth, setVerifiedAuth] = useState(false);
  const [launchedInfo, setLaunchedInfo] = useState(null);
  const [copiedUri, setCopiedUri] = useState(false);
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState('');

  useEffect(() => {
    checkBiometricAvailability().then(setBioAvail);
    api.getWebAuthnCredentials()
      .then((d) => setHasRegisteredPasskey((d.credentials || []).length > 0))
      .catch(() => setHasRegisteredPasskey(false));
  }, []);

  if (!payment) {
    return (
      <Layout title="Verify & Pay via UPI">
        <div className="max-w-lg mx-auto glass-card p-8 text-center space-y-4">
          <Fingerprint className="w-12 h-12 text-teal-600 mx-auto" />
          <h2 className="text-slate-900 dark:text-white text-lg font-bold">No Pending Payment</h2>
          <button onClick={() => navigate('/qr-scanner')} className="btn-primary text-sm">Scan &amp; Verify QR</button>
        </div>
      </Layout>
    );
  }

  const handleWebAuthnVerify = async () => {
    setError('');
    setStatus('verifying');
    try {
      const assertion = await authenticatePaymentWithPasskey({
        recipient: payment.recipient,
        upiId: payment.upiId || '',
        amount: payment.amount,
        invoiceId: payment.invoiceId || '',
      });
      await api.verifyWebAuthnAuth({
        challengeId: assertion.challengeId,
        response: assertion.response,
        paymentDetails: {
          recipient: payment.recipient,
          upiId: payment.upiId || '',
          amount: payment.amount,
          invoiceId: payment.invoiceId || '',
        },
      });
      setVerifiedAuth(true);
      setStatus('ready_for_upi');
    } catch (err) {
      setStatus('idle');
      setError(err.message || 'Passkey verification failed. Use the NON-BIOMETRIC password fallback below.');
    }
  };

  const handlePasswordVerify = async (e) => {
    e.preventDefault();
    setError('');
    if (!password) {
      setError('Enter your account password.');
      return;
    }
    setStatus('verifying');
    try {
      await api.verifyPassword(password);
      setVerifiedAuth(true);
      setStatus('ready_for_upi');
    } catch (err) {
      setStatus('idle');
      setError(err.message || 'Incorrect password.');
    }
  };

  const handleLaunchUpiApp = async (appId) => {
    setError('');
    try {
      const res = await api.launchUpiIntent({
        intentId: payment.lockedIntent?.id,
        app: appId,
        recipientName: payment.recipient,
        upiId: payment.upiId,
        amount: payment.amount,
        note: payment.note || 'BioPay Verified Payment',
      });
      setLaunchedInfo(res);
      clearPendingPayment();
      // Attempt to open deep link on supported devices
      window.location.href = res.deepLink;
    } catch (err) {
      setError(err.message || 'Failed to generate UPI intent.');
    }
  };

  const handleDemoCallback = async (outcome) => {
    if (!launchedInfo) return;
    try {
      await api.simulateGatewayCallback({ transactionId: launchedInfo.transactionId, outcome });
      navigate(`/receipt/${launchedInfo.transactionId}`);
    } catch (err) {
      setError(err.message);
    }
  };

  const copyUri = () => {
    if (!launchedInfo) return;
    navigator.clipboard.writeText(launchedInfo.standardUri);
    setCopiedUri(true);
    setTimeout(() => setCopiedUri(false), 2000);
  };

  return (
    <Layout title="Device Auth & UPI Launch">
      <div className="max-w-lg mx-auto space-y-5">
        <div className="glass-card p-4 flex items-center justify-between border-l-4 border-l-teal-600">
          <div className="min-w-0 pr-3">
            <div className="font-bold text-slate-900 dark:text-white text-sm truncate">{payment.recipient}</div>
            <div className="text-xs font-mono text-slate-500 dark:text-white/50 truncate">{payment.upiId}</div>
          </div>
          <div className="text-right flex-shrink-0">
            <div className="text-lg font-extrabold text-teal-700 dark:text-cyan-400">₹{Number(payment.amount).toLocaleString('en-IN')}</div>
            <div className="text-[10px] text-slate-400 font-mono">{payment.lockedIntent?.transactionRef || 'LOCKED'}</div>
          </div>
        </div>

        {/* Step 1: Device BioAuth or NON-BIOMETRIC Password */}
        {!verifiedAuth ? (
          <div className="glass-card p-6 space-y-5">
            <div className="flex items-center gap-3">
              <Fingerprint className="w-8 h-8 text-purple-600" />
              <div>
                <h2 className="font-bold text-slate-900 dark:text-white text-base">Step 1: Verify Your Identity</h2>
                <p className="text-xs text-slate-500 dark:text-white/50">{bioAvail?.reason || 'Checking device authenticator...'}</p>
              </div>
            </div>

            {hasRegisteredPasskey && (
              <button onClick={handleWebAuthnVerify} disabled={status === 'verifying'} className="btn-primary w-full flex items-center justify-center gap-2 py-3">
                <Fingerprint className="w-5 h-5" /> Verify with Device Passkey / Biometrics
              </button>
            )}

            <form onSubmit={handlePasswordVerify} className="space-y-3 pt-2 border-t border-slate-200 dark:border-white/10">
              <label className="block text-xs font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5" /> NON-BIOMETRIC Password Verification
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="input-field text-sm"
                placeholder="Enter your BioPay account password"
              />
              <button type="submit" disabled={status === 'verifying'} className="btn-secondary w-full text-sm flex items-center justify-center gap-2">
                <Lock className="w-4 h-4" /> Confirm &amp; Unlock UPI Apps
              </button>
            </form>

            {error && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-500/10 border border-red-200 text-xs text-red-600 flex items-center gap-2">
                <XCircle className="w-4 h-4 flex-shrink-0" /> <span>{error}</span>
              </div>
            )}
          </div>
        ) : !launchedInfo ? (
          /* Step 2: Select UPI App */
          <div className="glass-card p-6 space-y-4">
            <div className="flex items-center gap-2 text-emerald-600 font-bold text-sm">
              <CheckCircle className="w-5 h-5" /> Identity Verified — Select Your UPI App
            </div>
            <p className="text-xs text-slate-600 dark:text-white/60">
              BioPay Nexus will open your chosen UPI app with the locked payment details. You authorize your UPI PIN only inside that app.
            </p>

            <div className="grid gap-3">
              {UPI_APPS.map((app) => (
                <button
                  key={app.id}
                  onClick={() => handleLaunchUpiApp(app.id)}
                  className="p-4 rounded-xl border border-slate-200 dark:border-white/10 hover:border-teal-500 flex items-center justify-between transition-all bg-white dark:bg-white/5"
                >
                  <div className="flex items-center gap-3">
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${app.color}`}>
                      <Smartphone className="w-5 h-5" />
                    </div>
                    <div className="text-left">
                      <div className="font-bold text-sm text-slate-900 dark:text-white">{app.name}</div>
                      <div className="text-[11px] text-slate-500 dark:text-white/45">{app.badge}</div>
                    </div>
                  </div>
                  <ExternalLink className="w-4 h-4 text-teal-600" />
                </button>
              ))}
            </div>

            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/25 text-[11px] text-amber-800 dark:text-amber-300 flex items-start gap-2">
              <Info className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <span>BioPay Nexus never asks for your UPI PIN, bank password, or OTP. Launching an app records status as PENDING until gateway verification.</span>
            </div>
          </div>
        ) : (
          /* Step 3: Returned / Pending Gateway Verification */
          <div className="glass-card p-6 space-y-4">
            <div className="flex items-center gap-2 text-amber-600 font-bold text-base">
              <AlertTriangle className="w-5 h-5" /> Payment Status: PENDING
            </div>
            <p className="text-xs text-slate-600 dark:text-white/75">
              {launchedInfo.message}
            </p>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 space-y-2">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-white/50">Fallback UPI Intent URI (if desktop browser could not open mobile app):</div>
              <div className="flex items-center gap-2">
                <code className="text-[11px] font-mono text-teal-700 dark:text-cyan-400 break-all flex-1">{launchedInfo.standardUri}</code>
                <button onClick={copyUri} className="btn-secondary py-1.5 px-2.5 text-xs flex-shrink-0">
                  {copiedUri ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-200 dark:border-white/10 space-y-2.5">
              <div className="text-xs font-bold text-slate-800 dark:text-white">
                Demo Gateway Callback Simulator (Testing Only)
              </div>
              <p className="text-[11px] text-slate-500 dark:text-white/50">
                In production, PhonePe/Razorpay server webhooks update this status automatically. Use below to test callback outcomes:
              </p>
              <div className="grid grid-cols-3 gap-2">
                <button onClick={() => handleDemoCallback('successful')} className="btn-primary py-2 px-2 text-xs">Mark Success</button>
                <button onClick={() => handleDemoCallback('failed')} className="btn-danger py-2 px-2 text-xs">Mark Failed</button>
                <button onClick={() => handleDemoCallback('cancelled')} className="btn-secondary py-2 px-2 text-xs">Cancelled</button>
              </div>
              <button onClick={() => navigate(`/receipt/${launchedInfo.transactionId}`)} className="w-full text-xs text-teal-700 dark:text-cyan-400 font-semibold hover:underline pt-1">
                Keep as PENDING &amp; View Receipt →
              </button>
            </div>
          </div>
        )}
      </div>
    </Layout>
  );
}
