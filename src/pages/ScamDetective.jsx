import { useState, useRef } from 'react';
import { SearchCheck, AlertTriangle, ShieldCheck, Upload, FolderLock, AlertCircle } from 'lucide-react';
import Tesseract from 'tesseract.js';
import Layout from '../components/Layout';
import { api } from '../utils/api';

const SAMPLE_SCAMS = [
  {
    label: 'Electricity Disconnect Scam SMS',
    message: 'URGENT: Your electricity power will be disconnected tonight at 9 PM. Pay ₹12 immediately via http://bit.ly/power-kyc-update or call support.',
    url: 'http://bit.ly/power-kyc-update',
    upiId: 'power.support99@okaxis',
  },
  {
    label: 'Legitimate Utility Reminder',
    message: 'Your monthly Metro Water Board bill of ₹1,200 is due on 25th. Pay using official portal or verified UPI metrowater@okicici.',
    url: '',
    upiId: 'metrowater@okicici',
  },
];

export default function ScamDetective() {
  const [message, setMessage] = useState('');
  const [url, setUrl] = useState('');
  const [upiId, setUpiId] = useState('');
  const [result, setResult] = useState(null);
  const [ocrLoading, setOcrLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [error, setError] = useState('');
  const fileRef = useRef(null);

  const handleAnalyze = async (e) => {
    e?.preventDefault();
    setError('');
    setSavedMsg('');
    setLoading(true);
    try {
      const res = await api.analyzeScamMessage({ message, url, upiId });
      setResult(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleScreenshotUpload = async (file) => {
    if (!file) return;
    setOcrLoading(true);
    setError('');
    try {
      const res = await Tesseract.recognize(file, 'eng');
      setMessage((prev) => (prev ? `${prev}\n${res.data.text}` : res.data.text));
    } catch {
      setError('Failed to read screenshot text.');
    } finally {
      setOcrLoading(false);
    }
  };

  const handleSaveEvidence = async () => {
    if (!result) return;
    try {
      const res = await api.saveEvidence({
        title: `Scam Message Report (${result.riskLevel} Risk)`,
        incidentType: 'Suspicious Message / Payment Link',
        upiId,
        warnings: result.reasons,
        notes: `Message: ${message}\nURL: ${url}`,
      });
      setSavedMsg(res.message);
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <Layout title="Scam Message Detective">
      <div className="max-w-3xl mx-auto space-y-5">
        <div className="glass-card p-5 border-l-4 border-l-purple-600">
          <h2 className="font-bold text-slate-900 dark:text-white text-base flex items-center gap-2">
            <SearchCheck className="w-5 h-5 text-purple-600" /> Scam Message &amp; Payment Link Detective
          </h2>
          <p className="text-xs text-slate-500 dark:text-white/55 mt-1">
            Paste any suspicious SMS, WhatsApp message, payment link, or upload a screenshot before paying.
          </p>
        </div>

        <form onSubmit={handleAnalyze} className="glass-card p-6 space-y-4">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-white/75">Suspicious Message or Request</label>
              <button type="button" onClick={() => fileRef.current?.click()} className="text-xs text-teal-700 dark:text-cyan-400 font-medium flex items-center gap-1 hover:underline">
                <Upload className="w-3.5 h-3.5" /> {ocrLoading ? 'Reading screenshot...' : 'Upload Screenshot (OCR)'}
              </button>
              <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => handleScreenshotUpload(e.target.files[0])} />
            </div>
            <textarea
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="input-field text-sm"
              placeholder="Paste SMS, WhatsApp message, or payment request text..."
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-white/75 mb-1">Payment URL (optional)</label>
              <input type="text" value={url} onChange={(e) => setUrl(e.target.value)} className="input-field text-sm" placeholder="https://..." />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-white/75 mb-1">UPI ID in Request (optional)</label>
              <input type="text" value={upiId} onChange={(e) => setUpiId(e.target.value)} className="input-field text-sm" placeholder="example@okaxis" />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {SAMPLE_SCAMS.map((s) => (
              <button
                key={s.label}
                type="button"
                onClick={() => { setMessage(s.message); setUrl(s.url); setUpiId(s.upiId); setResult(null); }}
                className="text-xs px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-white/80 hover:bg-slate-200"
              >
                Load: {s.label}
              </button>
            ))}
          </div>

          <button type="submit" disabled={loading} className="btn-primary w-full py-3 text-sm">
            {loading ? 'Analyzing...' : 'Analyze Message & Link'}
          </button>
        </form>

        {error && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-600 flex items-center gap-2">
            <AlertCircle className="w-4 h-4" /> {error}
          </div>
        )}

        {result && (
          <div className={`glass-card p-6 border-l-4 space-y-4 ${
            result.riskLevel === 'HIGH' ? 'border-l-red-500' :
            result.riskLevel === 'MEDIUM' ? 'border-l-amber-500' : 'border-l-emerald-500'
          }`}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
                {result.riskLevel === 'LOW' ? <ShieldCheck className="w-5 h-5 text-emerald-600" /> : <AlertTriangle className="w-5 h-5 text-red-600" />}
                <span>Scam Risk: {result.riskLevel} ({result.score}/100)</span>
              </div>
              <button onClick={handleSaveEvidence} className="btn-secondary text-xs py-1.5 px-3 flex items-center gap-1.5">
                <FolderLock className="w-3.5 h-3.5" /> Save to Evidence Vault
              </button>
            </div>

            {result.suspiciousTokens.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {result.suspiciousTokens.map((t) => (
                  <span key={t} className="badge-high">{t}</span>
                ))}
              </div>
            )}

            <div className="space-y-1.5 text-xs text-slate-700 dark:text-white/80">
              {result.reasons.map((r, i) => <div key={i}>• {r}</div>)}
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-white/5 space-y-1 text-xs">
              <div className="font-bold text-slate-800 dark:text-white">Recommended Safe Actions:</div>
              {result.recommendedActions.map((a, i) => <div key={i} className="text-slate-600 dark:text-white/75">✓ {a}</div>)}
            </div>

            <div className="text-[11px] text-slate-400">{result.disclaimer}</div>
            {savedMsg && <div className="text-xs text-emerald-600 font-medium">{savedMsg}</div>}
          </div>
        )}
      </div>
    </Layout>
  );
}
