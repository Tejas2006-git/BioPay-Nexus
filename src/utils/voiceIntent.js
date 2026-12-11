// Rule-based intent recognition for BioPay Voice Assistant.
// Transparently uses deterministic pattern matching (no external LLM).

const SPOKEN_NUMBERS = {
  hundred: 100,
  thousand: 1000,
  lakh: 100000,
  lac: 100000,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

/**
 * Detects if the user is attempting to speak or enter a UPI PIN / MPIN / ATM PIN.
 * Never logs or returns the actual PIN digits.
 */
export function containsSpokenPin(text) {
  if (!text) return false;
  const lower = text.toLowerCase();
  return (
    /\b(upi\s*pin|mpin|atm\s*pin|pin\s*(is|number|code)?\s*[:=]?\s*\d{4,6})\b/i.test(lower) ||
    /\bmy\s+pin\s+is\b/i.test(lower) ||
    /\bpin\s+\d{4,6}\b/i.test(lower)
  );
}

/**
 * Redacts any 4-6 digit sequences when PIN-related keywords appear so PINs are never stored in chat history.
 */
export function redactPinFromText(text) {
  if (!containsSpokenPin(text)) return text;
  return text.replace(/\b\d{4,6}\b/g, '••••');
}

/**
 * Extracts numeric amount from digits (₹2,000, 2000) or simple spoken English words ("two thousand rupees").
 */
export function extractAmount(text) {
  const digitMatch = text.match(/(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d{1,2})?)/i);
  if (digitMatch) {
    const val = parseFloat(digitMatch[1].replace(/,/g, ''));
    if (!Number.isNaN(val) && val > 0) return val;
  }

  const words = text.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/);
  let total = 0;
  let current = 0;
  let found = false;

  for (const w of words) {
    if (SPOKEN_NUMBERS[w] !== undefined) {
      found = true;
      const n = SPOKEN_NUMBERS[w];
      if (n >= 100) {
        current = (current === 0 ? 1 : current) * n;
        total += current;
        current = 0;
      } else {
        current += n;
      }
    }
  }
  total += current;
  return found && total > 0 ? total : null;
}

/**
 * Parses a natural-language voice or text command into an actionable BioPay intent.
 */
export function parseVoiceIntent(rawText) {
  const text = (rawText || '').trim();
  const lower = text.toLowerCase();

  if (!text) {
    return { type: 'EMPTY', reply: 'Please say a command or type your request.' };
  }

  // 1. Critical Security: Refuse spoken UPI PINs immediately
  if (containsSpokenPin(text)) {
    return {
      type: 'PIN_REFUSAL',
      reply:
        'For your security, never share your UPI PIN through voice or with BioPay Nexus. I can help you verify the payment and complete a simulated transaction using secure confirmation.',
    };
  }

  // 2. Greeting
  if (/^(hi|hello|hey|namaste)\b.*\b(biopay|voice)?/i.test(lower) && lower.length < 30) {
    return {
      type: 'GREETING',
      reply:
        'Hello! I am BioPay Voice, your rule-based payment safety assistant. You can ask me to scan a QR code, compare invoices, check subscriptions, view suspicious activities, or verify a simulated payment like "Pay ABC Services 2000 rupees".',
    };
  }

  // 3. Payment intent: "pay <merchant> <amount>"
  const payMatch = text.match(/\bpay\s+([a-z0-9\s.&'-]+?)(?:\s+(?:₹|rs\.?|inr|rupees?)?\s*[\d,]+|\s+(?:one|two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|lakh|lac))/i);
  if (/\bpay\b/i.test(lower) && (payMatch || extractAmount(text))) {
    const amount = extractAmount(text) || 0;
    let merchant = payMatch ? payMatch[1].trim() : 'Merchant';
    merchant = merchant.replace(/\b(to|for|rs|inr|rupees?)\b/gi, '').trim() || 'Merchant';
    const upiSlug = merchant.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 18) || 'merchant';
    return {
      type: 'PAYMENT_VERIFY',
      merchantName: merchant,
      recipientUpiId: `${upiSlug}@okaxis`,
      amount,
    };
  }

  // 4. Navigation intents
  if (/\b(scan|qr)\b/i.test(lower)) {
    return {
      type: 'NAVIGATE',
      route: '/qr-scanner',
      reply: 'Opening Scan & Verify so you can scan or upload a QR code for FraudShield inspection.',
    };
  }
  if (/\b(invoice|compare|ocr)\b/i.test(lower)) {
    return {
      type: 'NAVIGATE',
      route: '/invoice-scanner',
      reply: 'Opening Invoice OCR & Change Detective to compare your original and received invoices.',
    };
  }
  if (/\b(subscription|watchdog|renewal)\b/i.test(lower)) {
    return {
      type: 'NAVIGATE',
      route: '/subscriptions',
      reply: 'Opening Subscription Watchdog to check your recurring payments and price-change alerts.',
    };
  }
  if (/\b(evidence|vault|save.*suspicious)\b/i.test(lower)) {
    return {
      type: 'NAVIGATE',
      route: '/evidence-vault',
      reply: 'Opening the Fraud Evidence Vault where you can log incidents and export forensic reports.',
    };
  }
  if (/\b(scam|sms|message|whatsapp|link)\b/i.test(lower)) {
    return {
      type: 'NAVIGATE',
      route: '/scam-detective',
      reply: 'Opening Scam Message Detective to analyze suspicious SMS, WhatsApp messages, or payment links.',
    };
  }
  if (/\b(suspicious|security|alert|risk|report)\b/i.test(lower)) {
    return {
      type: 'NAVIGATE',
      route: '/security-center',
      reply: 'Opening Security Center & TrustLedger to review alerts and your audit trail.',
    };
  }
  if (/\b(transaction|history|recent|receipt)\b/i.test(lower)) {
    return {
      type: 'NAVIGATE',
      route: '/transaction-history',
      reply: 'Opening TrustLedger Transaction History.',
    };
  }
  if (/\b(demo|scenario)\b/i.test(lower)) {
    return {
      type: 'NAVIGATE',
      route: '/demo',
      reply: 'Opening the Hackathon Demo Suite.',
    };
  }

  return {
    type: 'UNKNOWN',
    reply:
      'I did not recognize that command. Try saying "Scan this QR code", "Compare my two invoices", "Check my subscriptions", "Show suspicious activities", or "Pay ABC Services 2000 rupees".',
  };
}
