import { useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import {
  QrCode, Upload, Camera, AlertCircle, ArrowRight, X,
  ShieldCheck, ShieldAlert, Edit3, AlertTriangle, BadgeCheck,
  SearchCheck, FlaskConical, CheckCircle, Globe
} from 'lucide-react';
import Layout from '../components/Layout';
import { setPendingPayment } from '../utils/storage';
import { api } from '../utils/api';
import { decodeQRFromFile, classifyQRContent } from '../utils/qrDecoder';

async function generateTestBlob(kind) {
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 480;
  const ctx = canvas.getContext('2d');

  if (kind === 'invalid') {
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(0, 0, 480, 480);
    ctx.fillStyle = '#334155';
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText('Not a QR Code Image', 110, 240);
    return new Promise((res) => canvas.toBlob(res, 'image/png'));
  }

  const payload = kind === 'non_upi'
    ? 'https://example.com/promo-offer'
    : kind === 'mismatch'
    ? 'upi://pay?pa=random.personal99@okhdfc&pn=ABC+Services&am=2500&tn=Service+Charge'
    : 'upi://pay?pa=abc.services@okaxis&pn=ABC+Services&am=1500&tn=Home+Maintenance&tr=TEST101';

  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, payload, { width: 320, margin: 2 });

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 480, 480);

  if (kind === 'screen_photo') {
    // Simulate a photo taken of a laptop screen (dark bezel + glare + slight scale down)
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 0, 480, 480);
    ctx.drawImage(qrCanvas, 100, 100, 280, 280);
    const grad = ctx.createLinearGradient(0, 0, 480, 480);
    grad.addColorStop(0, 'rgba(255,255,255,0.28)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0.02)');
    grad.addColorStop(1, 'rgba(255,255,255,0.18)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 480, 480);
  } else if (kind === 'tilted') {
    ctx.translate(240, 240);
    ctx.rotate((14 * Math.PI) / 180);
    ctx.drawImage(qrCanvas, -150, -150, 300, 300);
  } else if (kind === 'blurred') {
    ctx.filter = 'blur(1.6px)';
    ctx.drawImage(qrCanvas, 80, 80, 320, 320);
  } else if (kind === 'low_light') {
    ctx.fillStyle = '#334155';
    ctx.fillRect(0, 0, 480, 480);
    ctx.globalAlpha = 0.45;
    ctx.drawImage(qrCanvas, 80, 80, 320, 320);
  } else {
    ctx.drawImage(qrCanvas, 80, 80, 320, 320);
  }

  return new Promise((res) => canvas.toBlob(res, 'image/png'));
}

export default function QRScanner() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [mode, setMode] = useState(() => (searchParams.get('tab') === 'manual' ? 'manual' : 'upload'));
  const [scanning, setScanning] = useState(false);

  const [decodeInfo, setDecodeInfo] = useState(null); // { status, message, results }
  const [decodedList, setDecodedList] = useState([]); // classified items
  const [selectedIdx, setSelectedIdx] = useState(0);

  const [passportResult, setPassportResult] = useState(null);
  const [feeProofVerdict, setFeeProofVerdict] = useState(null);
  const [riskResult, setRiskResult] = useState(null);
  const [verifying, setVerifying] = useState(false);

  const [uploadedImage, setUploadedImage] = useState(null);
  const [processing, setProcessing] = useState(false);
  const [customAmount, setCustomAmount] = useState('');
  const [manualForm, setManualForm] = useState({ recipient: '', upiId: '', amount: '', note: '' });
  const [error, setError] = useState('');
  const [testResults, setTestResults] = useState([]);
  const [runningTests, setRunningTests] = useState(false);

  const fileInputRef = useRef(null);
  const scannerRef = useRef(null);

  const selectedItem = decodedList[selectedIdx] || null;

  const verifyClassifiedItem = async (item) => {
    setPassportResult(null);
    setFeeProofVerdict(null);
    setRiskResult(null);
    if (!item || !item.isPaymentQR) return;

    setVerifying(true);
    try {
      const [ppRes, fpRes, rkRes] = await Promise.all([
        api.lookupPassport({ upiId: item.upiId, displayedName: item.hasRecipientName === false ? '' : item.recipientName }),
        item.isFeeProof
          ? api.verifyFeeProof({
              invoiceId: item.invoiceId,
              amount: item.amount,
              upiId: item.upiId,
              signature: item.signature,
            })
          : Promise.resolve(null),
        api.assessRisk({
          amount: item.amount || 0,
          recipient: item.recipientName || 'Unknown',
          upiId: item.upiId,
          description: item.note || '',
          invoiceId: item.invoiceId || null,
          feeProofStatus: item.isFeeProof ? 'VERIFIED' : 'UNSIGNED',
        }),
      ]);
      setPassportResult(ppRes);
      setFeeProofVerdict(fpRes);
      setRiskResult(rkRes?.risk || null);
      setCustomAmount(item.amount > 0 ? String(item.amount) : '');
    } catch (err) {
      setError(err.message || 'Backend verification failed.');
    } finally {
      setVerifying(false);
    }
  };

  const handleDecodedTexts = async (rawResults, statusMessage, engineMeta = null) => {
    const classified = rawResults.map((r) => ({
      ...classifyQRContent(r.text),
      engine: r.engine || engineMeta || 'Decoder',
      preprocessing: r.preprocessing || 'Direct',
    }));
    setDecodedList(classified);
    setSelectedIdx(0);
    setDecodeInfo({ status: 'SUCCESS', message: statusMessage });
    if (classified[0]) {
      await verifyClassifiedItem(classified[0]);
    }
  };

  const [cameraStatus, setCameraStatus] = useState('idle'); // idle | initializing | waiting_permission | scanning | detected | error
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const rafRef = useRef(null);
  const activeScanRef = useRef(false);

  const stopCamera = useCallback(() => {
    activeScanRef.current = false;
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setScanning(false);
    setCameraStatus('idle');
  }, []);

  useEffect(() => {
    if (!scanning || mode !== 'camera') {
      return undefined;
    }

    let cancelled = false;
    activeScanRef.current = true;
    setCameraStatus('waiting_permission');

    const startCameraAndScan = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraStatus('error');
        setError('Camera API is not supported in this browser or requires HTTPS.');
        setScanning(false);
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) return;

        setCameraStatus('initializing');
        video.srcObject = stream;
        video.setAttribute('playsinline', 'true');

        await new Promise((resolve) => {
          if (video.readyState >= 1) {
            resolve();
          } else {
            video.onloadedmetadata = () => resolve();
          }
        });

        await video.play();
        if (cancelled) return;

        setCameraStatus('scanning');

        const barcodeDetector =
          typeof window !== 'undefined' && 'BarcodeDetector' in window
            ? new window.BarcodeDetector({ formats: ['qr_code'] })
            : null;

        let frameCount = 0;

        const scanFrame = async () => {
          if (!activeScanRef.current || cancelled) return;
          const v = videoRef.current;
          const canvas = canvasRef.current;

          if (v && canvas && v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
            if (canvas.width !== v.videoWidth || canvas.height !== v.videoHeight) {
              canvas.width = v.videoWidth;
              canvas.height = v.videoHeight;
            }
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            ctx.drawImage(v, 0, 0, canvas.width, canvas.height);

            let detectedText = null;
            let engineName = 'jsQR (Live)';

            const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const code = jsQR(imageData.data, imageData.width, imageData.height, {
              inversionAttempts: 'attemptBoth',
            });
            if (code?.data) {
              detectedText = code.data;
            } else if (barcodeDetector && frameCount % 3 === 0) {
              try {
                const barcodes = await barcodeDetector.detect(canvas);
                if (barcodes?.[0]?.rawValue) {
                  detectedText = barcodes[0].rawValue;
                  engineName = 'BarcodeDetector (Live)';
                }
              } catch {
                // Ignore BarcodeDetector frame errors
              }
            }

            frameCount += 1;

            if (detectedText && activeScanRef.current) {
              activeScanRef.current = false;
              setCameraStatus('detected');
              if (streamRef.current) {
                streamRef.current.getTracks().forEach((t) => t.stop());
                streamRef.current = null;
              }
              setScanning(false);
              setError('');
              await handleDecodedTexts(
                [{ text: detectedText, engine: engineName, preprocessing: 'Live Stream' }],
                'QR code detected from live camera.'
              );
              return;
            }
          }

          if (activeScanRef.current && !cancelled) {
            rafRef.current = requestAnimationFrame(scanFrame);
          }
        };

        rafRef.current = requestAnimationFrame(scanFrame);
      } catch (err) {
        if (cancelled) return;
        setCameraStatus('error');
        setScanning(false);
        const msg =
          err?.name === 'NotAllowedError'
            ? 'Camera permission denied. Please allow camera access in your browser settings or upload a QR image instead.'
            : err?.name === 'NotFoundError'
            ? 'No camera device was found on this device. Please upload a QR image instead.'
            : `Could not start camera (${err?.message || 'Unknown error'}).`;
        setError(msg);
      }
    };

    startCameraAndScan();

    return () => {
      cancelled = true;
      activeScanRef.current = false;
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [scanning, mode]);

  const processFile = async (file) => {
    if (!file) return;
    const validTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!validTypes.includes(file.type) && !/\.(jpe?g|png|webp)$/i.test(file.name)) {
      setError('Unsupported file type. Please upload a JPG, JPEG, PNG, or WEBP image.');
      return;
    }

    setError('');
    setDecodeInfo(null);
    setDecodedList([]);
    setPassportResult(null);
    setFeeProofVerdict(null);
    setRiskResult(null);
    setProcessing(true);
    setUploadedImage(URL.createObjectURL(file));

    try {
      const res = await decodeQRFromFile(file);
      if (res.status === 'SUCCESS') {
        await handleDecodedTexts(res.results, res.message);
      } else {
        setDecodeInfo({ status: res.status, message: res.message });
      }
    } catch (err) {
      setError(err.message || 'Failed to read image file.');
    } finally {
      setProcessing(false);
    }
  };

  const runQrTestSuite = async () => {
    setRunningTests(true);
    setTestResults([]);
    const cases = [
      { id: 'clear', label: 'Clear UPI QR Image', expect: 'SUCCESS (UPI_PAYMENT)' },
      { id: 'screen_photo', label: 'QR Photographed from Laptop Screen (Glare)', expect: 'SUCCESS (UPI_PAYMENT)' },
      { id: 'tilted', label: 'Tilted 14° QR Image', expect: 'SUCCESS (UPI_PAYMENT)' },
      { id: 'blurred', label: 'Moderately Blurred QR Image', expect: 'SUCCESS (UPI_PAYMENT)' },
      { id: 'low_light', label: 'Low-Light QR Image', expect: 'SUCCESS (UPI_PAYMENT)' },
      { id: 'mismatch', label: 'Fake / Mismatched Recipient QR', expect: 'SUCCESS + MISMATCH WARNING' },
      { id: 'non_upi', label: 'Non-UPI Website URL QR', expect: 'SUCCESS (NON_UPI_URL)' },
      { id: 'invalid', label: 'Invalid Non-QR Image', expect: 'NO_QR_FOUND' },
    ];

    const out = [];
    for (const c of cases) {
      const blob = await generateTestBlob(c.id);
      const file = new File([blob], `${c.id}.png`, { type: 'image/png' });
      const res = await decodeQRFromFile(file);
      const classified = res.results[0] ? classifyQRContent(res.results[0].text) : null;
      const passed =
        c.id === 'invalid'
          ? res.status !== 'SUCCESS'
          : c.id === 'non_upi'
          ? res.status === 'SUCCESS' && classified?.kind === 'NON_UPI_URL'
          : res.status === 'SUCCESS' && classified?.kind === 'UPI_PAYMENT';

      out.push({
        ...c,
        passed,
        actualStatus: res.status,
        actualKind: classified?.kind || res.status,
        detail: res.results[0]
          ? `${res.results[0].engine} • ${res.results[0].preprocessing}`
          : res.message,
      });
    }
    setTestResults(out);
    setRunningTests(false);
  };

  const handleManualSubmit = (e) => {
    e.preventDefault();
    if (!manualForm.recipient.trim() || !manualForm.upiId.trim() || Number(manualForm.amount) <= 0) {
      setError('Please enter valid recipient name, UPI ID, and positive amount.');
      return;
    }
    setPendingPayment({
      recipient: manualForm.recipient.trim(),
      amount: Number(manualForm.amount),
      upiId: manualForm.upiId.trim(),
      note: manualForm.note.trim() || 'UPI Payment',
      ref: 'BPN-' + Date.now().toString().slice(-6),
      originalRecipient: manualForm.recipient.trim(),
      type: 'Manual UPI Entry',
      source: 'manual',
      feeProofStatus: 'UNSIGNED',
    });
    navigate('/payment-confirmation');
  };

  const proceedToReview = () => {
    if (!selectedItem || !selectedItem.isPaymentQR) return;
    if (selectedItem.isFeeProof && feeProofVerdict && !feeProofVerdict.verified) return;
    const finalAmt = Number(customAmount || selectedItem.amount || 0);
    if (finalAmt <= 0) {
      setError('Please enter a valid payment amount greater than ₹0.');
      return;
    }
    setPendingPayment({
      recipient: selectedItem.recipientName || selectedItem.upiId,
      amount: finalAmt,
      upiId: selectedItem.upiId,
      note: selectedItem.note || 'UPI Payment',
      ref: selectedItem.ref || '',
      invoiceId: selectedItem.invoiceId || null,
      presentedSignature: selectedItem.signature || null,
      originalRecipient: selectedItem.recipientName || '',
      type: selectedItem.type || 'UPI Payment',
      source: selectedItem.isFeeProof ? 'feeproof_qr' : 'upi_qr',
      feeProofStatus: selectedItem.isFeeProof && feeProofVerdict?.verified ? 'VERIFIED' : 'UNSIGNED',
    });
    navigate('/payment-confirmation');
  };

  return (
    <Layout title="Scan & Verify QR">
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="glass-card p-5 border-l-4 border-l-teal-600">
          <h2 className="text-slate-900 dark:text-white font-bold text-base">Multi-Pass QR Scanner &amp; UPI Verifier</h2>
          <p className="text-slate-500 dark:text-white/55 text-xs mt-0.5">
            Powered by jsQR + ZXing with automatic screen-glare contrast, sharpening, adaptive thresholding, auto-crop, and tilt recovery.
          </p>
        </div>

        {/* Mode Switcher */}
        <div className="flex gap-2 p-1 bg-slate-100 dark:bg-white/5 rounded-xl border border-slate-200 dark:border-white/10">
          {[
            { key: 'upload', icon: Upload, label: 'Upload QR Image' },
            { key: 'camera', icon: Camera, label: 'Live Camera' },
            { key: 'manual', icon: Edit3, label: 'Enter UPI ID' },
            { key: 'lab', icon: FlaskConical, label: 'QR Test Lab' },
          ].map(({ key, icon: Icon, label }) => (
            <button
              key={key}
              onClick={() => { setMode(key); setError(''); stopCamera(); }}
              className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-semibold transition-all ${
                mode === key
                  ? 'bg-white dark:bg-navy-800 text-teal-700 dark:text-cyan-400 shadow-sm'
                  : 'text-slate-600 dark:text-white/55 hover:text-slate-900'
              }`}
            >
              <Icon className="w-4 h-4" /> <span className="hidden sm:inline">{label}</span><span className="sm:hidden">{label.split(' ')[0]}</span>
            </button>
          ))}
        </div>

        {/* Upload / Camera / Manual / Test Lab */}
        {mode === 'lab' ? (
          <div className="glass-card p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-slate-900 dark:text-white text-sm">Real Image QR Detection Test Suite</h3>
                <p className="text-xs text-slate-500 dark:text-white/55">
                  Generates real canvas PNG images for each condition and runs them through the live decoder pipeline.
                </p>
              </div>
              <button onClick={runQrTestSuite} disabled={runningTests} className="btn-primary text-xs py-2 px-4">
                {runningTests ? 'Running Tests...' : 'Run All 8 QR Tests'}
              </button>
            </div>

            {testResults.length > 0 && (
              <div className="divide-y divide-slate-100 dark:divide-white/5">
                {testResults.map((t) => (
                  <div key={t.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white">{t.label}</div>
                      <div className="text-slate-500 dark:text-white/50">{t.actualKind} • {t.detail}</div>
                    </div>
                    <span className={t.passed ? 'badge-success' : 'badge-failed'}>
                      {t.passed ? 'PASS' : 'FAIL'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="glass-card p-6">
            {mode === 'camera' && (
              <div>
                {!scanning ? (
                  <div className="text-center py-8">
                    <Camera className="w-10 h-10 text-teal-600 mx-auto mb-3" />
                    <p className="text-slate-600 dark:text-white/60 text-sm mb-4">Scan a UPI or FeeProof QR code using your device camera</p>
                    <button onClick={() => { setError(''); setDecodeInfo(null); setDecodedList([]); setScanning(true); }} className="btn-primary inline-flex items-center gap-2 text-sm">
                      <Camera className="w-4 h-4" /> Start Camera
                    </button>
                  </div>
                ) : (
                  <div>
                    <div className="relative rounded-2xl overflow-hidden bg-slate-950 aspect-video max-h-80 flex items-center justify-center">
                      <video
                        ref={videoRef}
                        playsInline
                        muted
                        autoPlay
                        className="w-full h-full object-cover"
                      />
                      <canvas ref={canvasRef} className="hidden" />
                      {/* Alignment Guide Overlay */}
                      <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                        <div className="w-48 h-48 sm:w-56 sm:h-56 border-2 border-teal-400/80 rounded-2xl shadow-[0_0_0_9999px_rgba(2,6,23,0.45)] relative">
                          <div className="absolute inset-x-2 top-1/2 h-0.5 bg-teal-400/70 animate-pulse" />
                        </div>
                      </div>
                      <div className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-slate-900/80 text-white text-xs font-medium flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-teal-400 animate-pulse" />
                        {cameraStatus === 'waiting_permission' && 'Waiting for camera permission...'}
                        {cameraStatus === 'initializing' && 'Initializing camera...'}
                        {cameraStatus === 'scanning' && 'Scanning for QR code...'}
                      </div>
                    </div>
                    <button onClick={stopCamera} className="btn-secondary w-full mt-4 flex items-center justify-center gap-2 text-sm">
                      <X className="w-4 h-4" /> Stop Camera
                    </button>
                  </div>
                )}
              </div>
            )}

            {mode === 'upload' && (
              <div
                className="border-2 border-dashed border-slate-300 dark:border-white/15 rounded-2xl p-8 text-center cursor-pointer hover:border-teal-500 transition-all"
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => { e.preventDefault(); if (e.dataTransfer.files[0]) processFile(e.dataTransfer.files[0]); }}
              >
                {uploadedImage ? (
                  <div className="relative inline-block">
                    <img src={uploadedImage} alt="Uploaded QR" className="max-h-52 rounded-xl mx-auto object-contain border border-slate-200" />
                    {processing && <div className="mt-2 text-xs text-teal-700 font-semibold">Running multi-pass QR detection...</div>}
                  </div>
                ) : (
                  <>
                    <Upload className="w-10 h-10 text-slate-400 mx-auto mb-3" />
                    <p className="text-slate-700 dark:text-white/75 text-sm font-medium">Drop or click to upload QR image</p>
                    <p className="text-slate-400 dark:text-white/40 text-xs mt-1">JPG, JPEG, PNG, WEBP • Works with screen photos, tilted &amp; low-light QRs</p>
                  </>
                )}
                <input ref={fileInputRef} type="file" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => { if (e.target.files[0]) processFile(e.target.files[0]); }} />
              </div>
            )}

            {mode === 'manual' && (
              <form onSubmit={handleManualSubmit} className="space-y-4">
                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-white/70 mb-1">Recipient / Business Name</label>
                    <input type="text" value={manualForm.recipient} onChange={(e) => setManualForm((f) => ({ ...f, recipient: e.target.value }))} className="input-field text-sm" placeholder="e.g. ABC Services" required />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-white/70 mb-1">Recipient UPI ID</label>
                    <input type="text" value={manualForm.upiId} onChange={(e) => setManualForm((f) => ({ ...f, upiId: e.target.value }))} className="input-field text-sm" placeholder="e.g. abc.services@okaxis" required />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-white/70 mb-1">Amount (₹)</label>
                    <input type="number" min="1" value={manualForm.amount} onChange={(e) => setManualForm((f) => ({ ...f, amount: e.target.value }))} className="input-field text-sm" placeholder="1500" required />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-white/70 mb-1">Payment Note</label>
                    <input type="text" value={manualForm.note} onChange={(e) => setManualForm((f) => ({ ...f, note: e.target.value }))} className="input-field text-sm" placeholder="Service payment" />
                  </div>
                </div>
                <button type="submit" className="btn-primary w-full flex items-center justify-center gap-2 text-sm py-3">
                  Verify Payee &amp; Run FraudShield <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            )}

            {error && (
              <div className="mt-4 flex items-start gap-2 bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/25 rounded-xl p-3 text-red-600 dark:text-red-400 text-xs">
                <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" /> <span>{error}</span>
              </div>
            )}

            {decodeInfo && decodeInfo.status !== 'SUCCESS' && (
              <div className={`mt-4 flex items-start gap-2.5 rounded-xl p-3.5 text-xs border ${
                decodeInfo.status === 'QR_DETECTED_UNREADABLE'
                  ? 'bg-amber-50 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/30 text-amber-800 dark:text-amber-300'
                  : 'bg-red-50 dark:bg-red-500/10 border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-400'
              }`}>
                <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
                <div>
                  <div className="font-bold">
                    {decodeInfo.status === 'QR_DETECTED_UNREADABLE' ? 'QR Detected but Unreadable' : 'No QR Code Found'}
                  </div>
                  <div className="mt-0.5">{decodeInfo.message}</div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Multi-QR Selector if >1 QR detected */}
        {decodedList.length > 1 && (
          <div className="glass-card p-4 flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-slate-700 dark:text-white">Multiple QRs Detected ({decodedList.length}):</span>
            {decodedList.map((item, idx) => (
              <button
                key={idx}
                onClick={() => { setSelectedIdx(idx); verifyClassifiedItem(item); }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                  selectedIdx === idx ? 'bg-teal-600 text-white' : 'bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-white'
                }`}
              >
                QR #{idx + 1} ({item.kind})
              </button>
            ))}
          </div>
        )}

        {/* Decoded Result Display */}
        {selectedItem && (
          <div className="glass-card p-6 space-y-4 animate-slide-up">
            <div className="flex items-center justify-between text-xs">
              <span className="text-emerald-700 dark:text-emerald-400 font-bold flex items-center gap-1.5">
                <CheckCircle className="w-4 h-4" /> {decodeInfo?.message || 'QR Decoded'}
              </span>
              <span className="font-mono text-slate-400">{selectedItem.engine} • {selectedItem.preprocessing}</span>
            </div>

            {selectedItem.kind === 'NON_UPI_URL' && (
              <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 space-y-3">
                <div className="flex items-center gap-2 font-bold text-sm text-amber-800 dark:text-amber-300">
                  <Globe className="w-4 h-4" /> Non-UPI Website QR Code
                </div>
                <p className="text-xs text-slate-700 dark:text-white/80 break-all">URL: <span className="font-mono">{selectedItem.url}</span></p>
                <p className="text-xs text-slate-600 dark:text-white/60">This is not a UPI payment QR. Do not enter payment PINs on external websites.</p>
                <button onClick={() => navigate('/scam-detective')} className="btn-secondary text-xs py-2 px-3 inline-flex items-center gap-1.5">
                  <SearchCheck className="w-3.5 h-3.5" /> Check Link in Scam Detective
                </button>
              </div>
            )}

            {(selectedItem.kind === 'UNSUPPORTED_FORMAT' || selectedItem.kind === 'INVALID_DATA') && (
              <div className="p-4 rounded-xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 space-y-1.5">
                <div className="font-bold text-sm text-red-700 dark:text-red-400">
                  {selectedItem.kind === 'INVALID_DATA' ? 'Invalid Payment QR Data' : 'Unsupported QR Format'}
                </div>
                <p className="text-xs text-slate-700 dark:text-white/80">{selectedItem.error || selectedItem.message}</p>
                <p className="text-[11px] font-mono text-slate-500 break-all">Raw: {selectedItem.raw}</p>
              </div>
            )}

            {selectedItem.isPaymentQR && (
              <>
                {verifying ? (
                  <div className="text-xs text-teal-600 font-medium">Checking Payee Identity Passport &amp; FraudShield risk...</div>
                ) : (
                  <>
                    {passportResult && (
                      <div className={`p-4 rounded-xl border ${
                        passportResult.mismatch ? 'bg-red-50 dark:bg-red-500/10 border-red-200' :
                        passportResult.verificationStatus === 'verified' ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200' :
                        'bg-amber-50 dark:bg-amber-500/10 border-amber-200'
                      }`}>
                        <div className="flex items-center gap-2 font-bold text-sm text-slate-900 dark:text-white">
                          {passportResult.mismatch ? <ShieldAlert className="w-4 h-4 text-red-600" /> :
                           passportResult.verificationStatus === 'verified' ? <BadgeCheck className="w-4 h-4 text-emerald-600" /> :
                           <AlertTriangle className="w-4 h-4 text-amber-600" />}
                          <span>
                            {passportResult.mismatch ? 'Payee Identity Mismatch' :
                             passportResult.verificationStatus === 'verified' ? 'Verified Payee Passport' :
                             'Unverified Recipient (Decoded QR ≠ Verified Payee)'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-700 dark:text-white/80 mt-1">
                          {passportResult.mismatch ? passportResult.mismatchReason : passportResult.disclaimer}
                        </p>
                      </div>
                    )}

                    {feeProofVerdict && (
                      <div className={`p-3.5 rounded-xl border ${feeProofVerdict.verified ? 'bg-emerald-50 border-emerald-200' : 'bg-red-50 border-red-200'}`}>
                        <div className="font-bold text-xs text-slate-900 dark:text-white flex items-center gap-1.5">
                          <ShieldCheck className="w-4 h-4 text-emerald-600" />
                          Digital Signature: {feeProofVerdict.verdict} — {feeProofVerdict.statusLabel}
                        </div>
                        <p className="text-xs text-slate-600 mt-0.5">{feeProofVerdict.reason}</p>
                      </div>
                    )}

                    <div className="grid sm:grid-cols-2 gap-3.5">
                      <div>
                        <div className="text-xs text-slate-500 dark:text-white/45">Recipient UPI ID</div>
                        <div className="text-sm font-mono font-semibold text-teal-700 dark:text-cyan-400 break-all">{selectedItem.upiId}</div>
                      </div>
                      <div>
                        <div className="text-xs text-slate-500 dark:text-white/45">Recipient Name</div>
                        <div className="text-sm font-bold text-slate-900 dark:text-white">{selectedItem.recipientName}</div>
                      </div>
                      <div>
                        <div className="text-xs text-slate-500 dark:text-white/45">Amount (₹)</div>
                        {selectedItem.hasAmount === false ? (
                          <input
                            type="number"
                            min="1"
                            value={customAmount}
                            onChange={(e) => setCustomAmount(e.target.value)}
                            className="input-field text-sm py-1.5 mt-1"
                            placeholder="Enter amount (not in QR)"
                          />
                        ) : (
                          <div className="text-lg font-bold text-slate-900 dark:text-white">₹{Number(selectedItem.amount).toLocaleString('en-IN')}</div>
                        )}
                      </div>
                      <div>
                        <div className="text-xs text-slate-500 dark:text-white/45">FraudShield Risk Preview</div>
                        <div className="mt-0.5">
                          {riskResult ? (
                            <span className={riskResult.category === 'HIGH' ? 'badge-high' : riskResult.category === 'MEDIUM' ? 'badge-medium' : 'badge-low'}>
                              {riskResult.score}/100 ({riskResult.category})
                            </span>
                          ) : 'Pending'}
                        </div>
                      </div>
                    </div>

                    {selectedItem.note && (
                      <div className="text-xs text-slate-600 dark:text-white/70 bg-slate-50 dark:bg-white/5 p-3 rounded-xl">
                        <strong>Payment Note:</strong> {selectedItem.note}
                      </div>
                    )}

                    {feeProofVerdict && !feeProofVerdict.verified ? (
                      <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-600 text-center font-medium">
                        Blocked: Invalid or duplicate digital signatures cannot be overridden.
                      </div>
                    ) : (
                      <button onClick={proceedToReview} className="btn-primary w-full flex items-center justify-center gap-2 py-3 text-sm">
                        Continue to Payment Review &amp; Intent Lock <ArrowRight className="w-4 h-4" />
                      </button>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </Layout>
  );
}
