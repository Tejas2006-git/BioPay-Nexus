import { useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FileText, Upload, Sparkles, AlertCircle, CheckCircle, ArrowRight,
  AlertTriangle, GitCompare
} from 'lucide-react';
import Tesseract from 'tesseract.js';
import * as pdfjsLib from 'pdfjs-dist';
import Layout from '../components/Layout';
import { setPendingPayment } from '../utils/storage';
import { api } from '../utils/api';

pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

const SAMPLE_INVOICE = {
  recipient: 'ABC Services',
  payerName: 'Alex Johnson',
  amount: 2000,
  invoiceNo: 'INV-2026-4410',
  dueDate: '2026-12-30',
  upiId: 'abc.services@okaxis',
  description: 'Annual Home Plumbing & AC Service',
};

async function renderPdfFirstPageToDataUrl(file) {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const page = await pdf.getPage(1);
  const viewport = page.getViewport({ scale: 2.0 });
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  await page.render({ canvasContext: context, viewport }).promise;
  return canvas.toDataURL('image/png');
}

function parseOCRText(text) {
  const amountMatch = text.match(/(?:amount|total|bill|rs\.?|₹|inr)[:\s]*(?:rs\.?|₹)?\s*([\d,]+(?:\.\d{2})?)/i);
  const invoiceMatch = text.match(/(?:invoice|receipt|ref|inv\s*no\.?|number)[:\s#]*([A-Z0-9/\-]{3,})/i);
  const dateMatch = text.match(/(?:due\s*date|due|date|by)[:\s]*(\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|\d{4}[-/]\d{2}[-/]\d{2})/i);
  const nameMatch = text.match(/(?:billed\s*to|customer|payer|name)[:\s]*([A-Za-z\s]{3,40})/i);
  const bizMatch = text.match(/(?:from|merchant|vendor|business|company)[:\s]*([A-Za-z0-9\s&.,]{3,45})/i);
  const upiMatch = text.match(/([a-z0-9._-]+@[a-z]{2,})/i);

  return {
    recipient: bizMatch ? bizMatch[1].trim() : '',
    payerName: nameMatch ? nameMatch[1].trim().split('\n')[0] : '',
    amount: amountMatch ? parseFloat(amountMatch[1].replace(/,/g, '')) : 0,
    invoiceNo: invoiceMatch ? invoiceMatch[1].trim() : '',
    dueDate: dateMatch ? dateMatch[1] : '',
    upiId: upiMatch ? upiMatch[1].toLowerCase() : '',
    description: 'Extracted Invoice Payment',
  };
}

export default function InvoiceScanner() {
  const navigate = useNavigate();
  const [tab, setTab] = useState('single'); // 'single' | 'compare'
  const [preview, setPreview] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [edited, setEdited] = useState(null);
  const [duplicateWarning, setDuplicateWarning] = useState('');
  const [error, setError] = useState('');
  const fileInputRef = useRef(null);

  // Compare state
  const [origInv, setOrigInv] = useState({ ...SAMPLE_INVOICE });
  const [updInv, setUpdInv] = useState({ ...SAMPLE_INVOICE, amount: 8000 });
  const [compareResult, setCompareResult] = useState(null);

  const checkDuplicate = async (invoiceNo) => {
    if (!invoiceNo) return;
    try {
      const txns = await api.getTransactions({ search: invoiceNo });
      const paid = (txns.transactions || []).find((t) => t.invoiceNo?.toLowerCase() === invoiceNo.toLowerCase() && t.status === 'successful');
      setDuplicateWarning(paid ? `Duplicate Warning: Invoice "${invoiceNo}" already appears in settled transaction ${paid.id}.` : '');
    } catch {
      setDuplicateWarning('');
    }
  };

  const handleFileUpload = async (fileObj) => {
    setError('');
    setScanning(true);
    setProgress(10);
    try {
      let source = fileObj;
      if (fileObj.type === 'application/pdf' || fileObj.name.toLowerCase().endsWith('.pdf')) {
        source = await renderPdfFirstPageToDataUrl(fileObj);
        setPreview(source);
      } else {
        setPreview(URL.createObjectURL(fileObj));
      }
      const res = await Tesseract.recognize(source, 'eng', {
        logger: (m) => { if (m.status === 'recognizing text') setProgress(Math.round(m.progress * 100)); },
      });
      const parsed = parseOCRText(res.data.text || '');
      setEdited(parsed);
      await checkDuplicate(parsed.invoiceNo);
    } catch {
      setError('Could not extract text from file. Ensure it is a readable JPG, PNG, or non-encrypted PDF.');
    } finally {
      setScanning(false);
      setProgress(100);
    }
  };

  const handleCompare = async () => {
    setError('');
    try {
      const res = await api.compareInvoices({ original: origInv, updated: updInv });
      setCompareResult(res);
    } catch (err) {
      setError(err.message);
    }
  };

  const proceedToReview = () => {
    if (!edited?.recipient || !edited?.upiId || Number(edited?.amount) <= 0) {
      setError('Recipient name, UPI ID, and positive amount are required.');
      return;
    }
    setPendingPayment({
      recipient: edited.recipient,
      amount: Number(edited.amount),
      upiId: edited.upiId,
      note: `${edited.description || 'Invoice'} | Ref: ${edited.invoiceNo || 'N/A'}`,
      ref: edited.invoiceNo || '',
      originalRecipient: edited.recipient,
      type: 'OCR Invoice',
      source: 'invoice_ocr',
      feeProofStatus: 'UNSIGNED',
    });
    navigate('/payment-confirmation');
  };

  return (
    <Layout title="Invoice OCR & Change Detective">
      <div className="max-w-3xl mx-auto space-y-5">
        <div className="flex gap-2 p-1 bg-slate-100 dark:bg-white/5 rounded-xl border border-slate-200 dark:border-white/10">
          <button
            onClick={() => setTab('single')}
            className={`flex-1 py-2.5 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 ${
              tab === 'single' ? 'bg-white dark:bg-navy-800 text-teal-700 dark:text-cyan-400 shadow-sm' : 'text-slate-600 dark:text-white/55'
            }`}
          >
            <FileText className="w-4 h-4" /> Upload &amp; Extract Invoice
          </button>
          <button
            onClick={() => setTab('compare')}
            className={`flex-1 py-2.5 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 ${
              tab === 'compare' ? 'bg-white dark:bg-navy-800 text-purple-700 dark:text-purple-300 shadow-sm' : 'text-slate-600 dark:text-white/55'
            }`}
          >
            <GitCompare className="w-4 h-4" /> Invoice Change Detective
          </button>
        </div>

        {tab === 'single' ? (
          <>
            <div className="glass-card p-6">
              <div
                className="border-2 border-dashed border-slate-300 dark:border-white/15 rounded-2xl p-8 text-center cursor-pointer hover:border-teal-500 transition-all"
                onClick={() => fileInputRef.current?.click()}
              >
                {preview ? (
                  <img src={preview} alt="Invoice preview" className="max-h-48 rounded-xl mx-auto object-contain mb-3" />
                ) : (
                  <Upload className="w-10 h-10 text-slate-400 mx-auto mb-3" />
                )}
                <p className="text-slate-700 dark:text-white/75 text-sm font-medium">Upload Invoice (JPG, JPEG, PNG, PDF)</p>
                <p className="text-slate-400 dark:text-white/40 text-xs mt-1">OCR extracts details for review — OCR alone never proves authenticity</p>
              </div>
              <input ref={fileInputRef} type="file" accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf" className="hidden" onChange={(e) => { if (e.target.files[0]) handleFileUpload(e.target.files[0]); }} />

              {scanning && (
                <div className="mt-4 text-xs text-teal-700 dark:text-cyan-400 flex items-center gap-2">
                  <Sparkles className="w-4 h-4 animate-spin" /> Processing OCR ({progress}%)...
                </div>
              )}

              <div className="mt-4 pt-4 border-t border-slate-200 dark:border-white/10 flex justify-between items-center">
                <span className="text-xs text-slate-500 dark:text-white/50">Want to test quickly without uploading?</span>
                <button onClick={() => { setEdited({ ...SAMPLE_INVOICE }); checkDuplicate(SAMPLE_INVOICE.invoiceNo); }} className="text-xs font-semibold text-teal-700 dark:text-cyan-400 hover:underline">
                  Load Sample Invoice
                </button>
              </div>
            </div>

            {edited && (
              <div className="glass-card p-6 space-y-4">
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/25 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                  <span><strong>OCR Review Required:</strong> OCR extraction is NOT cryptographic proof. Verify payee before paying.</span>
                </div>

                {duplicateWarning && (
                  <div className="p-3 rounded-xl bg-red-50 dark:bg-red-500/10 border border-red-200 text-xs text-red-600 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 flex-shrink-0" /> {duplicateWarning}
                  </div>
                )}

                <div className="grid sm:grid-cols-2 gap-3.5">
                  {[
                    { key: 'recipient', label: 'Business / Recipient Name *', type: 'text' },
                    { key: 'upiId', label: 'Recipient UPI ID *', type: 'text' },
                    { key: 'amount', label: 'Amount (₹) *', type: 'number' },
                    { key: 'invoiceNo', label: 'Invoice / Reference No.', type: 'text' },
                    { key: 'payerName', label: 'Payer Name (optional)', type: 'text' },
                    { key: 'dueDate', label: 'Due Date', type: 'text' },
                  ].map(({ key, label, type }) => (
                    <div key={key}>
                      <label className="block text-xs text-slate-600 dark:text-white/60 mb-1">{label}</label>
                      <input
                        type={type}
                        value={edited[key] || ''}
                        onChange={(e) => setEdited((ed) => ({ ...ed, [key]: e.target.value }))}
                        className="input-field text-sm py-2"
                      />
                    </div>
                  ))}
                </div>

                <button onClick={proceedToReview} className="btn-primary w-full flex items-center justify-center gap-2 text-sm py-3">
                  Run Payee &amp; Risk Check <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </>
        ) : (
          /* Invoice Change Detective */
          <div className="glass-card p-6 space-y-5">
            <div>
              <h3 className="font-bold text-slate-900 dark:text-white text-base">Compare Original vs Updated Invoice</h3>
              <p className="text-xs text-slate-500 dark:text-white/55">
                Spot silent tampering in amount, recipient, UPI ID, invoice number, or date before paying.
              </p>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 space-y-2.5">
                <div className="text-xs font-bold uppercase text-slate-500">Original Invoice</div>
                <input type="text" value={origInv.recipient} onChange={(e) => setOrigInv((o) => ({ ...o, recipient: e.target.value }))} className="input-field text-xs py-2" placeholder="Recipient" />
                <input type="text" value={origInv.upiId} onChange={(e) => setOrigInv((o) => ({ ...o, upiId: e.target.value }))} className="input-field text-xs py-2" placeholder="UPI ID" />
                <input type="number" value={origInv.amount} onChange={(e) => setOrigInv((o) => ({ ...o, amount: e.target.value }))} className="input-field text-xs py-2" placeholder="Amount" />
                <input type="text" value={origInv.invoiceNo} onChange={(e) => setOrigInv((o) => ({ ...o, invoiceNo: e.target.value }))} className="input-field text-xs py-2" placeholder="Invoice No" />
              </div>

              <div className="p-4 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 space-y-2.5">
                <div className="text-xs font-bold uppercase text-purple-600 dark:text-purple-400">Updated / Received Invoice</div>
                <input type="text" value={updInv.recipient} onChange={(e) => setUpdInv((u) => ({ ...u, recipient: e.target.value }))} className="input-field text-xs py-2" placeholder="Recipient" />
                <input type="text" value={updInv.upiId} onChange={(e) => setUpdInv((u) => ({ ...u, upiId: e.target.value }))} className="input-field text-xs py-2" placeholder="UPI ID" />
                <input type="number" value={updInv.amount} onChange={(e) => setUpdInv((u) => ({ ...u, amount: e.target.value }))} className="input-field text-xs py-2" placeholder="Amount" />
                <input type="text" value={updInv.invoiceNo} onChange={(e) => setUpdInv((u) => ({ ...u, invoiceNo: e.target.value }))} className="input-field text-xs py-2" placeholder="Invoice No" />
              </div>
            </div>

            <button onClick={handleCompare} className="btn-primary w-full text-sm py-3">
              Detect Invoice Changes
            </button>

            {compareResult && (
              <div className={`p-4 rounded-xl border space-y-2 ${compareResult.hasChanges ? 'bg-red-50 dark:bg-red-500/10 border-red-200 dark:border-red-500/30' : 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200'}`}>
                <div className="flex items-center gap-2 font-bold text-sm text-slate-900 dark:text-white">
                  {compareResult.hasChanges ? <AlertTriangle className="w-4 h-4 text-red-600" /> : <CheckCircle className="w-4 h-4 text-emerald-600" />}
                  <span>{compareResult.summary}</span>
                </div>
                {compareResult.changes.map((c) => (
                  <div key={c.field} className="p-2.5 rounded-lg bg-white dark:bg-navy-900 border border-red-200 dark:border-red-500/20 text-xs flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-800 dark:text-white">{c.label} Changed:</span>
                    <span>
                      <span className="line-through text-slate-400 mr-2">{c.field === 'amount' ? `₹${c.originalValue}` : c.originalValue}</span>
                      <span className="font-bold text-red-600 dark:text-red-400">→ {c.field === 'amount' ? `₹${c.updatedValue}` : c.updatedValue}</span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl bg-red-50 dark:bg-red-500/10 border border-red-200 text-xs text-red-600 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0" /> {error}
          </div>
        )}
      </div>
    </Layout>
  );
}
