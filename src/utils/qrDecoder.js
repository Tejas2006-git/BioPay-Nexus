import jsQR from 'jsqr';
import {
  BinaryBitmap,
  DecodeHintType,
  GlobalHistogramBinarizer,
  HybridBinarizer,
  QRCodeReader,
  RGBLuminanceSource,
} from '@zxing/library';

const zxingHints = new Map();
zxingHints.set(DecodeHintType.TRY_HARDER, true);

/**
 * Try decoding ImageData with jsQR first, then ZXing (Hybrid + GlobalHistogram).
 */
export function tryDecodeImageData(imageData) {
  const { data, width, height } = imageData;

  // 1. jsQR (handles normal & inverted QR codes)
  const jsqrRes = jsQR(data, width, height, { inversionAttempts: 'attemptBoth' });
  if (jsqrRes && jsqrRes.data) {
    return {
      text: jsqrRes.data,
      engine: 'jsQR',
      location: jsqrRes.location || null,
    };
  }

  // 2. ZXing QRCodeReader with TRY_HARDER
  const luminances = new Uint8ClampedArray(width * height);
  for (let i = 0, j = 0; i < data.length; i += 4, j++) {
    luminances[j] = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
  }
  const source = new RGBLuminanceSource(luminances, width, height);

  for (const Binarizer of [HybridBinarizer, GlobalHistogramBinarizer]) {
    try {
      const bitmap = new BinaryBitmap(new Binarizer(source));
      const reader = new QRCodeReader();
      const result = reader.decode(bitmap, zxingHints);
      if (result && result.getText()) {
        return {
          text: result.getText(),
          engine: 'ZXing',
          location: null,
        };
      }
    } catch {
      // Try next binarizer
    }
  }

  return null;
}

/**
 * Convert ImageData to stretched-contrast grayscale.
 */
export function preprocessContrastGrayscale(imageData) {
  const { data, width, height } = imageData;
  const out = new Uint8ClampedArray(data.length);
  let min = 255;
  let max = 0;

  const gray = new Uint8ClampedArray(width * height);
  for (let i = 0, j = 0; i < data.length; i += 4, j++) {
    const g = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    gray[j] = g;
    if (g < min) min = g;
    if (g > max) max = g;
  }

  const range = Math.max(1, max - min);
  for (let i = 0, j = 0; i < data.length; i += 4, j++) {
    const stretched = Math.min(255, Math.max(0, Math.round(((gray[j] - min) * 255) / range)));
    out[i] = stretched;
    out[i + 1] = stretched;
    out[i + 2] = stretched;
    out[i + 3] = 255;
  }
  return new ImageData(out, width, height);
}

/**
 * Apply 3x3 sharpening kernel to recover blurred QR edges.
 */
export function preprocessSharpen(imageData) {
  const { data, width, height } = imageData;
  const out = new Uint8ClampedArray(data.length);
  const kernel = [0, -1, 0, -1, 5, -1, 0, -1, 0];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let ky = -1; ky <= 1; ky++) {
        for (let kx = -1; kx <= 1; kx++) {
          const px = Math.min(width - 1, Math.max(0, x + kx));
          const py = Math.min(height - 1, Math.max(0, y + ky));
          const idx = (py * width + px) * 4;
          const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
          sum += lum * kernel[(ky + 1) * 3 + (kx + 1)];
        }
      }
      const val = Math.min(255, Math.max(0, Math.round(sum)));
      const outIdx = (y * width + x) * 4;
      out[outIdx] = val;
      out[outIdx + 1] = val;
      out[outIdx + 2] = val;
      out[outIdx + 3] = 255;
    }
  }
  return new ImageData(out, width, height);
}

/**
 * Adaptive local mean thresholding for uneven screen glare / low-light photos.
 */
export function preprocessAdaptiveThreshold(imageData, blockSize = null, cBias = 7) {
  const { data, width, height } = imageData;
  const effectiveBlock = blockSize || Math.max(35, (Math.round(Math.min(width, height) / 8) | 1));
  const gray = new Uint8ClampedArray(width * height);
  for (let i = 0, j = 0; i < data.length; i += 4, j++) {
    gray[j] = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
  }

  // Integral image for fast O(1) local mean
  const integral = new Int32Array((width + 1) * (height + 1));
  for (let y = 1; y <= height; y++) {
    let rowSum = 0;
    for (let x = 1; x <= width; x++) {
      rowSum += gray[(y - 1) * width + (x - 1)];
      integral[y * (width + 1) + x] = integral[(y - 1) * (width + 1) + x] + rowSum;
    }
  }

  const out = new Uint8ClampedArray(data.length);
  const half = Math.floor(effectiveBlock / 2);

  for (let y = 0; y < height; y++) {
    const y1 = Math.max(0, y - half);
    const y2 = Math.min(height - 1, y + half);
    for (let x = 0; x < width; x++) {
      const x1 = Math.max(0, x - half);
      const x2 = Math.min(width - 1, x + half);
      const count = (x2 - x1 + 1) * (y2 - y1 + 1);
      const sum =
        integral[(y2 + 1) * (width + 1) + (x2 + 1)] -
        integral[y1 * (width + 1) + (x2 + 1)] -
        integral[(y2 + 1) * (width + 1) + x1] +
        integral[y1 * (width + 1) + x1];
      const mean = sum / count;
      const val = gray[y * width + x] < mean - cBias ? 0 : 255;
      const idx = (y * width + x) * 4;
      out[idx] = val;
      out[idx + 1] = val;
      out[idx + 2] = val;
      out[idx + 3] = 255;
    }
  }
  return new ImageData(out, width, height);
}

/**
 * Heuristic QR Finder-Pattern detector (1:1:3:1:1 black-white-black-white-black ratio).
 * Distinguishes "No QR found" from "QR detected but unreadable".
 */
export function detectQRRegionCandidate(imageData) {
  const { data, width, height } = imageData;
  const bin = new Uint8Array(width * height);
  let sum = 0;
  for (let i = 0, j = 0; i < data.length; i += 4, j++) {
    const g = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    bin[j] = g;
    sum += g;
  }
  const thresh = sum / (width * height);

  let hits = 0;
  const step = Math.max(2, Math.floor(height / 120));
  for (let y = 0; y < height; y += step) {
    const runs = [];
    let currentColor = bin[y * width] < thresh ? 1 : 0;
    let runLen = 0;

    for (let x = 0; x < width; x++) {
      const c = bin[y * width + x] < thresh ? 1 : 0;
      if (c === currentColor) {
        runLen++;
      } else {
        runs.push({ c: currentColor, len: runLen });
        currentColor = c;
        runLen = 1;
        if (runs.length >= 5) {
          const [r0, r1, r2, r3, r4] = runs.slice(-5);
          if (r0.c === 1 && r1.c === 0 && r2.c === 1 && r3.c === 0 && r4.c === 1) {
            const total = r0.len + r1.len + r2.len + r3.len + r4.len;
            if (total >= 14) {
              const unit = total / 7;
              const varOk =
                Math.abs(r0.len - unit) < unit * 0.55 &&
                Math.abs(r1.len - unit) < unit * 0.55 &&
                Math.abs(r2.len - 3 * unit) < unit * 1.4 &&
                Math.abs(r3.len - unit) < unit * 0.55 &&
                Math.abs(r4.len - unit) < unit * 0.55;
              if (varOk) hits++;
            }
          }
        }
      }
    }
  }
  return hits >= 3;
}

function drawCanvasVariant(img, maxDim, rotateDeg = 0, cropRect = null) {
  const srcX = cropRect ? cropRect.x : 0;
  const srcY = cropRect ? cropRect.y : 0;
  const srcW = cropRect ? cropRect.w : img.width;
  const srcH = cropRect ? cropRect.h : img.height;

  const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
  const w = Math.max(64, Math.round(srcW * scale));
  const h = Math.max(64, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  const rad = (rotateDeg * Math.PI) / 180;
  if (rotateDeg === 0) {
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, srcX, srcY, srcW, srcH, 0, 0, w, h);
    return { canvas, ctx };
  }

  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  canvas.width = Math.round(w * cos + h * sin);
  canvas.height = Math.round(w * sin + h * cos);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(rad);
  ctx.drawImage(img, srcX, srcY, srcW, srcH, -w / 2, -h / 2, w, h);
  return { canvas, ctx };
}

function runPipelineOnImageData(imageData) {
  // Pass 1: Raw
  let hit = tryDecodeImageData(imageData);
  if (hit) return { ...hit, preprocessing: 'Original' };

  // Pass 2: Contrast-stretched grayscale
  const contrast = preprocessContrastGrayscale(imageData);
  hit = tryDecodeImageData(contrast);
  if (hit) return { ...hit, preprocessing: 'Contrast Grayscale' };

  // Pass 3: Sharpened (helps blurred screen/camera photos)
  const sharp = preprocessSharpen(contrast);
  hit = tryDecodeImageData(sharp);
  if (hit) return { ...hit, preprocessing: 'Sharpened' };

  // Pass 4: Adaptive Thresholding (helps glare / low light)
  const adaptive = preprocessAdaptiveThreshold(contrast);
  hit = tryDecodeImageData(adaptive);
  if (hit) return { ...hit, preprocessing: 'Adaptive Threshold' };

  return null;
}

/**
 * Decode one or more QR codes from an uploaded File / Blob / Image element.
 * Returns { status: 'SUCCESS' | 'QR_DETECTED_UNREADABLE' | 'NO_QR_FOUND', results: [...], message }
 */
export async function decodeQRFromFile(file) {
  const imgUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Invalid or corrupted image file.'));
      el.src = imgUrl;
    });

    const foundMap = new Map(); // text -> result
    let qrPatternSeen = false;

    // Native BarcodeDetector fast pass if browser supports it
    if (typeof window !== 'undefined' && 'BarcodeDetector' in window) {
      try {
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        const codes = await detector.detect(img);
        for (const c of codes) {
          if (c.rawValue) {
            foundMap.set(c.rawValue, { text: c.rawValue, engine: 'BarcodeDetector', preprocessing: 'Native' });
          }
        }
      } catch {
        // Ignore and continue with JS pipeline
      }
    }

    // Multi-scale & multi-pass full image
    for (const maxDim of [1200, 720]) {
      const { canvas, ctx } = drawCanvasVariant(img, maxDim, 0, null);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);

      if (detectQRRegionCandidate(imageData)) {
        qrPatternSeen = true;
      }

      // Attempt multi-QR extraction by masking decoded regions
      const working = new ImageData(new Uint8ClampedArray(imageData.data), imageData.width, imageData.height);
      for (let attempt = 0; attempt < 4; attempt++) {
        const hit = runPipelineOnImageData(working);
        if (!hit) break;
        if (!foundMap.has(hit.text)) {
          foundMap.set(hit.text, hit);
        }
        if (hit.location) {
          // Mask bounding box of found QR to search for additional QR codes
          const pts = [
            hit.location.topLeftCorner,
            hit.location.topRightCorner,
            hit.location.bottomRightCorner,
            hit.location.bottomLeftCorner,
          ];
          const minX = Math.max(0, Math.floor(Math.min(...pts.map((p) => p.x))) - 6);
          const maxX = Math.min(working.width - 1, Math.ceil(Math.max(...pts.map((p) => p.x))) + 6);
          const minY = Math.max(0, Math.floor(Math.min(...pts.map((p) => p.y))) - 6);
          const maxY = Math.min(working.height - 1, Math.ceil(Math.max(...pts.map((p) => p.y))) + 6);
          for (let y = minY; y <= maxY; y++) {
            for (let x = minX; x <= maxX; x++) {
              const idx = (y * working.width + x) * 4;
              working.data[idx] = 255;
              working.data[idx + 1] = 255;
              working.data[idx + 2] = 255;
            }
          }
        } else {
          break;
        }
      }

      if (foundMap.size > 0) break;
    }

    // If still not found, try automatic region crops (center & 4 quadrants) for small QR on screen photos
    if (foundMap.size === 0) {
      const crops = [
        { x: img.width * 0.2, y: img.height * 0.2, w: img.width * 0.6, h: img.height * 0.6 }, // Center
        { x: 0, y: 0, w: img.width * 0.55, h: img.height * 0.55 },
        { x: img.width * 0.45, y: 0, w: img.width * 0.55, h: img.height * 0.55 },
        { x: 0, y: img.height * 0.45, w: img.width * 0.55, h: img.height * 0.55 },
        { x: img.width * 0.45, y: img.height * 0.45, w: img.width * 0.55, h: img.height * 0.55 },
      ];
      for (const crop of crops) {
        const { canvas, ctx } = drawCanvasVariant(img, 800, 0, crop);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        if (detectQRRegionCandidate(imageData)) qrPatternSeen = true;
        const hit = runPipelineOnImageData(imageData);
        if (hit) {
          foundMap.set(hit.text, { ...hit, preprocessing: `${hit.preprocessing} + Auto-Crop` });
          break;
        }
      }
    }

    // If still not found, try slight tilt/rotation angles (-12, +12, -25, +25)
    if (foundMap.size === 0) {
      for (const deg of [-12, 12, -25, 25]) {
        const { canvas, ctx } = drawCanvasVariant(img, 800, deg, null);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const hit = runPipelineOnImageData(imageData);
        if (hit) {
          foundMap.set(hit.text, { ...hit, preprocessing: `${hit.preprocessing} + Rotate(${deg}°)` });
          break;
        }
      }
    }

    const results = Array.from(foundMap.values());
    if (results.length > 0) {
      return {
        status: 'SUCCESS',
        results,
        message: results.length > 1
          ? `Detected and decoded ${results.length} QR codes.`
          : `QR decoded successfully (${results[0].engine} • ${results[0].preprocessing}).`,
      };
    }

    if (qrPatternSeen) {
      return {
        status: 'QR_DETECTED_UNREADABLE',
        results: [],
        message: 'A QR code pattern was detected, but it could not be decoded due to heavy blur, glare, or distortion. Try a sharper angle or less screen glare.',
      };
    }

    return {
      status: 'NO_QR_FOUND',
      results: [],
      message: 'No QR code was found in this image. Please upload an image containing a QR code.',
    };
  } finally {
    URL.revokeObjectURL(imgUrl);
  }
}

/**
 * Classify decoded QR text into UPI Payment, FeeProof Signed Invoice, Non-UPI Website, Unsupported, or Invalid.
 */
export function classifyQRContent(rawText) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) {
    return { kind: 'INVALID_DATA', error: 'QR code contains empty data.' };
  }

  // 1. BioPay FeeProof signed JSON
  try {
    const parsedJson = JSON.parse(trimmed);
    if (parsedJson && parsedJson.protocol === 'BIOPAY_FEEPROOF_V1') {
      return {
        kind: 'FEEPROOF_SIGNED',
        isFeeProof: true,
        isPaymentQR: true,
        invoiceId: parsedJson.invoiceId,
        invoiceNumber: parsedJson.invoiceNumber,
        recipientName: parsedJson.institutionName || 'Signed Invoice Issuer',
        amount: Number(parsedJson.amount || 0),
        dueDate: parsedJson.dueDate,
        upiId: (parsedJson.upiId || '').toLowerCase(),
        signature: parsedJson.signature,
        note: `Signed Invoice ${parsedJson.invoiceNumber}`,
        ref: parsedJson.invoiceNumber,
        type: 'Signed Invoice',
        raw: trimmed,
      };
    }
  } catch {
    // Not JSON
  }

  // 2. Standard UPI Payment URI (upi://pay?pa=... or upi://...)
  if (/^upi:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed.replace(/^upi:\/\//i, 'http://'));
      const pa = (url.searchParams.get('pa') || '').trim();
      const pn = (url.searchParams.get('pn') || '').replace(/\+/g, ' ').trim();
      const amRaw = url.searchParams.get('am');
      const amount = amRaw ? parseFloat(amRaw) : 0;
      const tn = (url.searchParams.get('tn') || '').replace(/\+/g, ' ').trim();
      const tr = (url.searchParams.get('tr') || '').trim();
      const mc = (url.searchParams.get('mc') || '').trim();
      const cu = (url.searchParams.get('cu') || 'INR').trim();

      if (!pa || !/^[a-zA-Z0-9._-]{2,64}@[a-zA-Z]{2,32}$/.test(pa)) {
        return {
          kind: 'INVALID_DATA',
          isPaymentQR: false,
          raw: trimmed,
          error: 'UPI QR detected, but it is missing a valid recipient UPI ID (pa parameter).',
        };
      }

      return {
        kind: 'UPI_PAYMENT',
        isFeeProof: false,
        isPaymentQR: true,
        upiId: pa.toLowerCase(),
        recipientName: pn || 'Not specified in QR',
        hasRecipientName: Boolean(pn),
        amount: Number.isFinite(amount) && amount > 0 ? amount : 0,
        hasAmount: Number.isFinite(amount) && amount > 0,
        note: tn,
        ref: tr,
        merchantCode: mc,
        currency: cu,
        type: 'UPI QR Payment',
        raw: trimmed,
      };
    } catch {
      return {
        kind: 'INVALID_DATA',
        isPaymentQR: false,
        raw: trimmed,
        error: 'Malformed UPI URI inside QR code.',
      };
    }
  }

  // 3. Website / Payment Link URL (Non-UPI)
  if (/^https?:\/\//i.test(trimmed)) {
    return {
      kind: 'NON_UPI_URL',
      isPaymentQR: false,
      url: trimmed,
      raw: trimmed,
      message: 'This is a website URL QR code, not a UPI payment QR.',
    };
  }

  // 4. Other non-payment QR formats (Wi-Fi, vCard, plain text)
  return {
    kind: 'UNSUPPORTED_FORMAT',
    isPaymentQR: false,
    raw: trimmed,
    message: 'This QR code is not a supported UPI payment QR (it contains plain text or a non-payment format).',
  };
}
