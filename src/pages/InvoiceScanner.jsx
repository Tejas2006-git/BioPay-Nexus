import { useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FileText, Upload, Sparkles, AlertCircle, CheckCircle, ArrowRight,
  AlertTriangle, GitCompare, Download, FolderLock, RotateCcw, ShieldAlert, ShieldCheck
} from 'lucide-react';
import Tesseract from 'tesseract.js';
import * as pdfjsLib from 'pdfjs-dist';
import { jsPDF } from 'jspdf';
import Layout from '../components/Layout';
import { setPendingPayment } from '../utils/storage';
import { api } from '../utils/api';

pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

const SAMPLE_ORIGINAL = {
  recipient: 'ABC Services',
  payerName: 'Alex Johnson',
  amount: 2000,
  invoiceNo: 'INV-2026-4410',
  dueDate: '2026-12-30',
  upiId: 'abc.services@okaxis',
  description: 'Annual Home Maintenance Service',
};

const SAMPLE_RECEIVED_ALTERED = {
  recipient: 'ABC Services',
  payerName: 'Alex Johnson',
  amount: 8000,
  invoiceNo: 'INV-2026-4410',
  dueDate: '2026-12-30',
  upiId: 'abc.services@okaxis',
  description: 'Annual Home Maintenance Service',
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

async function extractInvoiceFromFile(fileObj, onProgress) {
  let source = fileObj;
  let previewUrl = null;
  if (fileObj.type === 'application/pdf' || fileObj.name.toLowerCase().endsWith('.pdf')) {
    source = await renderPdfFirstPageToDataUrl(fileObj);
    previewUrl = source;
  } else {
    previewUrl = URL.createObjectURL(fileObj);
  }
  const res = await Tesseract.recognize(source, 'eng', {
    logger: (m) => {
      if (m.status === 'recognizing text' && onProgress) {
        onProgress(Math.round(m.progress * 100));
      }
    },
  });
  const parsed = parseOCRText(res.data.text || '');
  return {
    data: parsed,
    previewUrl,
    fileName: fileObj.name,
    fileSizeKB: Math.max(1, Math.round(fileObj.size / 1024)),
  };
}

export default function InvoiceScanner() {
  const navigate = useNavigate();
  const [tab, setTab] = useState('compare'); // 'compare' | 'single'

  // 4-Stage Change Detective State: 1 = Original, 2 = Received, 3 = Scanning, 4 = Report
  const [stage, setStage] = useState(1);
  const [origDoc, setOrigDoc] = useState(null);
  const [recvDoc, setRecvDoc] = useState(null);
  const [detectiveBusy, setDetectiveBusy] = useState(false);
  const [detectiveProgress, setDetectiveProgress] = useState(0);
  const [compareResult, setCompareResult] = useState(null);
  const [vaultMsg, setVaultMsg] = useState('');
  const origInputRef = useRef(null);
  const recvInputRef = useRef(null);

  // Single Invoice OCR State
  const [preview, setPreview] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [edited, setEdited] = useState(null);
  const [duplicateWarning, setDuplicateWarning] = useState('');
  const [error, setError] = useState('');
  const fileInputRef = useRef(null);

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

  const handleSingleUpload = async (fileObj) => {
    setError('');
    setScanning(true);
    setProgress(10);
    try {
      const res = await extractInvoiceFromFile(fileObj, setProgress);
      setPreview(res.previewUrl);
      setEdited(res.data);
      await checkDuplicate(res.data.invoiceNo);
    } catch {
      setError('Could not extract text from file. Ensure it is a readable JPG, PNG, or non-encrypted PDF.');
    } finally {
      setScanning(false);
      setProgress(100);
    }
  };

  const handleDetectiveUpload = async (fileObj, which) => {
    setError('');
    setDetectiveBusy(true);
    setDetectiveProgress(10);
    try {
      const res = await extractInvoiceFromFile(fileObj, setDetectiveProgress);
      if (which === 'original') {
        setOrigDoc(res);
        setStage(2);
      } else {
        setRecvDoc(res);
      }
    } catch {
      setError(`Could not extract text from ${which} invoice. Please upload a readable PDF, JPG, or PNG.`);
    } finally {
      setDetectiveBusy(false);
      setDetectiveProgress(100);
    }
  };

  const runChangeDetection = async () => {
    if (!origDoc || !recvDoc) return;
    setError('');
    setStage(3);
    try {
      await new Promise((r) => setTimeout(r, 900));
      const res = await api.compareInvoices({ original: origDoc.data, updated: recvDoc.data });
      setCompareResult(res);
      setStage(4);
    } catch (err) {
      setError(err.message || 'Failed to compare invoices.');
      setStage(2);
    }
  };

  const resetDetective = () => {
    setStage(1);
    setOrigDoc(null);
    setRecvDoc(null);
    setCompareResult(null);
    setVaultMsg('');
    setError('');
  };

  const saveReportToVault = async () => {
    if (!compareResult) return;
    try {
      const res = await api.saveEvidence({
        title: `Invoice Tampering Report — ${origDoc?.data?.recipient || recvDoc?.data?.recipient || 'Invoice'}`,
        incidentType: 'Altered Invoice',
        recipient: recvDoc?.data?.recipient || origDoc?.data?.recipient || '',
        upiId: recvDoc?.data?.upiId || origDoc?.data?.upiId || '',
        amount: Number(recvDoc?.data?.amount || 0),
        transactionRef: recvDoc?.data?.invoiceNo || origDoc?.data?.invoiceNo || '',
        warnings: (compareResult.changes || []).map((c) => `${c.label}: ${c.originalValue} -> ${c.updatedValue}`),
        notes: compareResult.summary,
      });
      setVaultMsg(res.message);
    } catch (err) {
      setError(err.message);
    }
  };

  const downloadReportPdf = () => {
    if (!compareResult || !origDoc || !recvDoc) return;
    const doc = new jsPDF();
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, 210, 36, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(16);
    doc.text('BIOPAY NEXUS — INVOICE CHANGE REPORT', 14, 18);
    doc.setFontSize(9);
    doc.text('OCR text extraction only. Does not replace cryptographic signature verification.', 14, 28);

    doc.setTextColor(20, 20, 20);
    doc.setFontSize(11);
    let y = 48;
    doc.text(`Status: ${compareResult.hasChanges ? 'MODIFICATION DETECTED' : 'NO CHANGES DETECTED'}`, 14, y);
    y += 8;
    doc.text(`Original File: ${origDoc.fileName} | Amount: INR ${origDoc.data.amount}`, 14, y);
    y += 8;
    doc.text(`Received File: ${recvDoc.fileName} | Amount: INR ${recvDoc.data.amount}`, 14, y);
    y += 10;

    (compareResult.changes || []).forEach((c) => {
      doc.text(`- ${c.label}: ${c.originalValue} -> ${c.updatedValue} (${c.severity.toUpperCase()})`, 14, y);
      y += 8;
    });

    doc.save(`BioPay_Invoice_Report_${Date.now()}.pdf`);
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

  const amountDiff = origDoc && recvDoc ? Number(recvDoc.data.amount || 0) - Number(origDoc.data.amount || 0) : 0;

  return (
    <Layout title="Invoice OCR & Change Detective">
      <div className="max-w-3xl mx-auto space-y-5">
        <div className="flex gap-2 p-1 bg-slate-100 dark:bg-white/5 rounded-xl border border-slate-200 dark:border-white/10">
          <button
            onClick={() => { setTab('compare'); setError(''); }}
            className={`flex-1 py-2.5 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 ${
              tab === 'compare' ? 'bg-white dark:bg-navy-800 text-purple-700 dark:text-purple-300 shadow-sm' : 'text-slate-600 dark:text-white/55'
            }`}
          >
            <GitCompare className="w-4 h-4" /> Invoice Change Detective
          </button>
          <button
            onClick={() => { setTab('single'); setError(''); }}
            className={`flex-1 py-2.5 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 ${
              tab === 'single' ? 'bg-white dark:bg-navy-800 text-teal-700 dark:text-cyan-400 shadow-sm' : 'text-slate-600 dark:text-white/55'
            }`}
          >
            <FileText className="w-4 h-4" /> Single Invoice OCR
          </button>
        </div>

        {tab === 'compare' ? (
          <div className="space-y-5">
            {/* 4-Stage Progress Indicator */}
            <div className="glass-card p-4">
              <div className="grid grid-cols-4 gap-2 text-center text-[11px] font-semibold">
                {[
                  { num: 1, label: 'Upload Original' },
                  { num: 2, label: 'Upload Received' },
                  { num: 3, label: 'Auto Scan' },
                  { num: 4, label: 'Security Report' },
                ].map((s) => (
                  <div key={s.num} className="flex flex-col items-center gap-1.5">
                    <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${
                      stage > s.num ? 'bg-emerald-500 text-white' :
                      stage === s.num ? 'bg-teal-600 text-white' :
                      'bg-slate-200 dark:bg-white/10 text-slate-500'
                    }`}>
                      {stage > s.num ? '✓' : s.num}
                    </div>
                    <span className={stage >= s.num ? 'text-slate-900 dark:text-white' : 'text-slate-400'}>{s.label}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Stage 1: Upload Original Invoice */}
            {stage === 1 && (
              <div className="glass-card p-6 space-y-4">
                <div>
                  <h2 className="font-bold text-slate-900 dark:text-white text-base">Stage 1: Upload Original Reference Invoice</h2>
                  <p className="text-xs text-slate-500 dark:text-white/55 mt-0.5">
                    Upload the original invoice you received from the merchant or issuer (PDF, JPG, PNG).
                  </p>
                </div>

                <div
                  className="border-2 border-dashed border-slate-300 dark:border-white/15 rounded-2xl p-8 text-center cursor-pointer hover:border-teal-500 transition-all"
                  onClick={() => origInputRef.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => { e.preventDefault(); if (e.dataTransfer.files[0]) handleDetectiveUpload(e.dataTransfer.files[0], 'original'); }}
                >
                  <Upload className="w-10 h-10 text-teal-600 mx-auto mb-3" />
                  <p className="text-slate-700 dark:text-white/75 text-sm font-medium">Drop Original Invoice here, or click to browse</p>
                  <p className="text-slate-400 dark:text-white/40 text-xs mt-1">PDF, JPG, JPEG, PNG supported</p>
                </div>
                <input ref={origInputRef} type="file" accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf" className="hidden" onChange={(e) => { if (e.target.files[0]) handleDetectiveUpload(e.target.files[0], 'original'); }} />

                {detectiveBusy && (
                  <div className="text-xs text-teal-700 dark:text-cyan-400 flex items-center gap-2">
                    <Sparkles className="w-4 h-4 animate-spin" /> Extracting Original Invoice via OCR ({detectiveProgress}%)...
                  </div>
                )}

                <div className="pt-3 border-t border-slate-200 dark:border-white/10 flex justify-between items-center text-xs">
                  <span className="text-slate-500">For quick demo testing:</span>
                  <button
                    type="button"
                    onClick={() => {
                      setOrigDoc({ data: SAMPLE_ORIGINAL, fileName: 'original_abc_services.pdf', fileSizeKB: 142, previewUrl: null });
                      setStage(2);
                    }}
                    className="text-teal-700 dark:text-cyan-400 font-semibold hover:underline"
                  >
                    Load Sample Original (₹2,000)
                  </button>
                </div>
              </div>
            )}

            {/* Stage 2: Upload Received Invoice */}
            {stage === 2 && origDoc && (
              <div className="glass-card p-6 space-y-4">
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/25 flex items-center justify-between text-xs">
                  <span className="text-emerald-800 dark:text-emerald-300 font-semibold flex items-center gap-1.5">
                    <CheckCircle className="w-4 h-4" /> Original Reference Saved: {origDoc.fileName} ({origDoc.fileSizeKB} KB)
                  </span>
                  <button onClick={resetDetective} className="text-slate-500 hover:underline">Change</button>
                </div>

                <div>
                  <h2 className="font-bold text-slate-900 dark:text-white text-base">Stage 2: Upload Received Invoice</h2>
                  <p className="text-xs text-slate-500 dark:text-white/55 mt-0.5">
                    Upload the invoice you received via WhatsApp, email, or chat to check for silent edits.
                  </p>
                </div>

                <div
                  className="border-2 border-dashed border-purple-300 dark:border-purple-500/30 rounded-2xl p-8 text-center cursor-pointer hover:border-purple-500 transition-all"
                  onClick={() => recvInputRef.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => { e.preventDefault(); if (e.dataTransfer.files[0]) handleDetectiveUpload(e.dataTransfer.files[0], 'received'); }}
                >
                  {recvDoc?.previewUrl ? (
                    <img src={recvDoc.previewUrl} alt="Received Invoice" className="max-h-40 rounded-xl mx-auto mb-2 object-contain" />
                  ) : (
                    <Upload className="w-10 h-10 text-purple-600 mx-auto mb-3" />
                  )}
                  <p className="text-slate-700 dark:text-white/75 text-sm font-medium">
                    {recvDoc ? `Uploaded: ${recvDoc.fileName} (${recvDoc.fileSizeKB} KB) — Extracted ✓` : 'Drop Received Invoice here, or click to browse'}
                  </p>
                </div>
                <input ref={recvInputRef} type="file" accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf" className="hidden" onChange={(e) => { if (e.target.files[0]) handleDetectiveUpload(e.target.files[0], 'received'); }} />

                {detectiveBusy && (
                  <div className="text-xs text-purple-700 dark:text-purple-300 flex items-center gap-2">
                    <Sparkles className="w-4 h-4 animate-spin" /> Extracting Received Invoice via OCR ({detectiveProgress}%)...
                  </div>
                )}

                <div className="pt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setRecvDoc({ data: SAMPLE_RECEIVED_ALTERED, fileName: 'whatsapp_received_invoice.pdf', fileSizeKB: 148, previewUrl: null })}
                    className="text-purple-700 dark:text-purple-300 font-semibold hover:underline"
                  >
                    Load Sample Altered Invoice (₹8,000)
                  </button>
                  {recvDoc && (
                    <button onClick={runChangeDetection} className="btn-primary py-2.5 px-5 text-sm flex items-center gap-2">
                      Detect Invoice Changes <ArrowRight className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Stage 3: Automatic Scanning */}
            {stage === 3 && (
              <div className="glass-card p-10 text-center space-y-3">
                <Sparkles className="w-10 h-10 text-teal-600 animate-spin mx-auto" />
                <h3 className="font-bold text-slate-900 dark:text-white text-base">Analyzing &amp; Comparing Extracted Fields...</h3>
                <p className="text-xs text-slate-500 dark:text-white/55">Checking Merchant Name, Amount, UPI ID, Invoice Number, and Date.</p>
              </div>
            )}

            {/* Stage 4: Professional Fraud Detection Report */}
            {stage === 4 && compareResult && (
              <div className="glass-card p-6 space-y-5 animate-slide-up">
                <div className={`p-4 rounded-xl border-l-4 ${
                  compareResult.hasChanges ? 'border-l-red-600 bg-red-50 dark:bg-red-500/10' : 'border-l-emerald-600 bg-emerald-50 dark:bg-emerald-500/10'
                }`}>
                  <div className="flex items-center gap-2 font-bold text-base text-slate-900 dark:text-white">
                    {compareResult.hasChanges ? <ShieldAlert className="w-5 h-5 text-red-600" /> : <ShieldCheck className="w-5 h-5 text-emerald-600" />}
                    <span>{compareResult.hasChanges ? 'HIGH RISK — INVOICE MODIFICATION DETECTED' : 'LOW RISK — NO FIELD CHANGES DETECTED'}</span>
                  </div>
                  <p className="text-xs text-slate-700 dark:text-white/80 mt-1">{compareResult.summary}</p>
                  {amountDiff !== 0 && (
                    <div className="mt-2 text-xs font-bold text-red-700 dark:text-red-400">
                      Amount Difference: {amountDiff > 0 ? `+₹${amountDiff.toLocaleString('en-IN')}` : `-₹${Math.abs(amountDiff).toLocaleString('en-IN')}`}
                    </div>
                  )}
                </div>

                {compareResult.changes?.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-bold uppercase text-slate-500">Highlighted Modified Fields</div>
                    {compareResult.changes.map((c) => (
                      <div key={c.field} className="p-3 rounded-xl bg-slate-50 dark:bg-white/5 border border-red-200 dark:border-red-500/25 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-slate-900 dark:text-white">{c.label}</span>
                        <span>
                          <span className="line-through text-slate-400 mr-2">{c.field === 'amount' ? `₹${c.originalValue}` : c.originalValue}</span>
                          <span className="font-bold text-red-600 dark:text-red-400">→ {c.field === 'amount' ? `₹${c.updatedValue}` : c.updatedValue}</span>
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/25 text-[11px] text-amber-800 dark:text-amber-300">
                  <strong>OCR Security Notice:</strong> OCR is text extraction only and does not prove cryptographic authenticity. Always verify digital signatures where available.
                </div>

                {vaultMsg && <div className="text-xs text-emerald-600 font-medium">{vaultMsg}</div>}

                <div className="flex flex-wrap gap-2.5">
                  <button onClick={downloadReportPdf} className="btn-primary text-xs py-2.5 px-4 flex items-center gap-1.5">
                    <Download className="w-3.5 h-3.5" /> Download Report
                  </button>
                  <button onClick={saveReportToVault} className="btn-secondary text-xs py-2.5 px-4 flex items-center gap-1.5">
                    <FolderLock className="w-3.5 h-3.5" /> Save to Evidence Vault
                  </button>
                  <button onClick={resetDetective} className="btn-secondary text-xs py-2.5 px-4 flex items-center gap-1.5">
                    <RotateCcw className="w-3.5 h-3.5" /> Start New Verification
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          /* Single Invoice OCR Tab */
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
              <input ref={fileInputRef} type="file" accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf" className="hidden" onChange={(e) => { if (e.target.files[0]) handleSingleUpload(e.target.files[0]); }} />

              {scanning && (
                <div className="mt-4 text-xs text-teal-700 dark:text-cyan-400 flex items-center gap-2">
                  <Sparkles className="w-4 h-4 animate-spin" /> Processing OCR ({progress}%)...
                </div>
              )}

              <div className="mt-4 pt-4 border-t border-slate-200 dark:border-white/10 flex justify-between items-center">
                <span className="text-xs text-slate-500 dark:text-white/50">Want to test quickly without uploading?</span>
                <button onClick={() => { setEdited({ ...SAMPLE_ORIGINAL }); checkDuplicate(SAMPLE_ORIGINAL.invoiceNo); }} className="text-xs font-semibold text-teal-700 dark:text-cyan-400 hover:underline">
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
