// Context-aware, stateful conversational engine for BioPay Voice.
// Uses deterministic NLU + slot-filling dialogue management (no external LLM).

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
  eleven: 11,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
  twentyfive: 25,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

export function containsSpokenPin(text) {
  if (!text) return false;
  const lower = text.toLowerCase();
  return (
    /\b(upi\s*pin|mpin|atm\s*pin|pin\s*(is|number|code)?\s*[:=]?\s*\d{4,6})\b/i.test(lower) ||
    /\bmy\s+pin\s+is\b/i.test(lower) ||
    /\bpin\s+\d{4,6}\b/i.test(lower)
  );
}

export function redactPinFromText(text) {
  if (!containsSpokenPin(text)) return text;
  return text.replace(/\b\d{4,6}\b/g, '••••');
}

export function extractAmount(text) {
  if (!text) return null;
  const digitMatch = text.match(/(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d{1,2})?)/i);
  if (digitMatch) {
    const val = parseFloat(digitMatch[1].replace(/,/g, ''));
    if (!Number.isNaN(val) && val > 0) return val;
  }

  const normalized = text.toLowerCase().replace(/-/g, ' ').replace(/[^a-z\s]/g, ' ');
  const words = normalized.split(/\s+/).filter(Boolean);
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

export function extractUpiId(text) {
  const match = (text || '').match(/\b([a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+)\b/);
  return match ? match[1] : null;
}

/**
 * Processes a user utterance given the current conversation state.
 * Returns { reply, nextState, action? }
 * Possible actions:
 *  - { type: 'NAVIGATE', route: string }
 *  - { type: 'RUN_RISK_CHECK', payment: { merchantName, recipientUpiId, amount } }
 *  - { type: 'OPEN_CONFIRMATION', payment: object }
 *  - { type: 'FETCH_TRANSACTIONS', filter?: 'suspicious' }
 *  - { type: 'FETCH_SUBSCRIPTIONS' }
 *  - { type: 'FETCH_SECURITY_ALERTS' }
 */
export function processConversationTurn(rawText, state = { stage: 'idle', pendingPayment: null }) {
  const text = (rawText || '').trim();
  const lower = text.toLowerCase();

  if (!text) {
    return {
      reply: "I didn't catch that. Could you please say it again?",
      nextState: state,
    };
  }

  // 1. Critical Security: Refuse spoken UPI PINs immediately
  if (containsSpokenPin(text)) {
    return {
      reply:
        'For your security, never share your UPI PIN with me or through voice. I will never ask for it. Let us use secure authentication instead.',
      nextState: state,
      variant: 'danger',
    };
  }

  // 2. Cancellation at any time
  if (/\b(cancel|stop|never mind|nevermind|forget it|abort)\b/i.test(lower) && state.pendingPayment) {
    return {
      reply: "Sure. I've cancelled the pending simulated payment request. How else can I help you?",
      nextState: { stage: 'idle', pendingPayment: null },
    };
  }

  // 3. Amount modification mid-conversation ("Actually, make it three thousand")
  if (
    state.pendingPayment &&
    /\b(actually|make it|change|update|instead)\b/i.test(lower) &&
    extractAmount(text)
  ) {
    const newAmount = extractAmount(text);
    const updated = { ...state.pendingPayment, amount: newAmount };
    return {
      reply: `No problem. I'll update the amount to ₹${newAmount.toLocaleString('en-IN')} for ${updated.merchantName} and recheck the payment.`,
      nextState: { ...state, stage: 'checking', pendingPayment: updated },
      action: { type: 'RUN_RISK_CHECK', payment: updated },
    };
  }

  // 4. Slot-filling: awaiting merchant name
  if (state.stage === 'awaiting_merchant') {
    const merchantName = text.replace(/^(it'?s|to|for|paying)\s+/i, '').trim();
    const nextPayment = { ...(state.pendingPayment || {}), merchantName };
    return {
      reply: `Got it, ${merchantName}. How much would you like to pay?`,
      nextState: { stage: 'awaiting_amount', pendingPayment: nextPayment },
    };
  }

  // 5. Slot-filling: awaiting amount
  if (state.stage === 'awaiting_amount') {
    const amt = extractAmount(text);
    if (!amt) {
      return {
        reply: 'Could you please tell me the payment amount in rupees?',
        nextState: state,
      };
    }
    const nextPayment = { ...(state.pendingPayment || {}), amount: amt };
    if (!nextPayment.recipientUpiId) {
      return {
        reply: `Okay, ₹${amt.toLocaleString('en-IN')} for ${nextPayment.merchantName}. Do you have their QR code or recipient UPI ID?`,
        nextState: { stage: 'awaiting_upi_or_qr', pendingPayment: nextPayment },
      };
    }
    return {
      reply: `Okay. I have ${nextPayment.merchantName}, ${nextPayment.recipientUpiId}, and ₹${amt.toLocaleString('en-IN')}. Let me check the payment details and risk indicators.`,
      nextState: { stage: 'checking', pendingPayment: nextPayment },
      action: { type: 'RUN_RISK_CHECK', payment: nextPayment },
    };
  }

  // 6. Slot-filling: awaiting UPI ID or QR code
  if (state.stage === 'awaiting_upi_or_qr') {
    if (/\b(qr|scan)\b/i.test(lower)) {
      return {
        reply: "Great! Let's open Scan & Verify so you can scan the QR code and check the recipient details before proceeding.",
        nextState: { stage: 'idle', pendingPayment: state.pendingPayment },
        action: { type: 'NAVIGATE', route: '/qr-scanner' },
      };
    }
    const upi = extractUpiId(text);
    if (upi) {
      const nextPayment = { ...(state.pendingPayment || {}), recipientUpiId: upi };
      return {
        reply: `Thanks. I have ${nextPayment.merchantName}, ${upi}, and ₹${nextPayment.amount.toLocaleString('en-IN')}. Let me check the payment details and risk indicators.`,
        nextState: { stage: 'checking', pendingPayment: nextPayment },
        action: { type: 'RUN_RISK_CHECK', payment: nextPayment },
      };
    }
    if (/\b(no|don'?t|not)\b/i.test(lower)) {
      const slug = (state.pendingPayment?.merchantName || 'merchant')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')
        .slice(0, 16) || 'merchant';
      const nextPayment = { ...(state.pendingPayment || {}), recipientUpiId: `${slug}@okaxis` };
      return {
        reply: `No problem. I'll run a preliminary check for ${nextPayment.merchantName} using ${nextPayment.recipientUpiId} for ₹${nextPayment.amount.toLocaleString('en-IN')}.`,
        nextState: { stage: 'checking', pendingPayment: nextPayment },
        action: { type: 'RUN_RISK_CHECK', payment: nextPayment },
      };
    }
    return {
      reply: 'Please share their UPI ID (for example, abc@okaxis) or say "I have a QR code".',
      nextState: state,
    };
  }

  // 7. Confirmation follow-up ("Yes", "Proceed", "Do that") when a payment is ready
  if (
    state.stage === 'ready_for_review' &&
    state.pendingPayment &&
    /\b(yes|yeah|sure|proceed|confirm|go ahead|do that|okay|ok)\b/i.test(lower)
  ) {
    return {
      reply: 'Opening the payment confirmation screen so you can authenticate with your passkey and confirm the simulated payment.',
      nextState: { stage: 'idle', pendingPayment: null },
      action: { type: 'OPEN_CONFIRMATION', payment: state.pendingPayment },
    };
  }

  // 8. Casual Greetings
  if (/^(hi|hello|hey|namaste|good\s*(morning|afternoon|evening))\b/i.test(lower) && lower.length < 40) {
    return {
      reply: 'Hey! Good to hear from you. How can I help you stay safe with your payments today?',
      nextState: state,
    };
  }

  // 9. Capabilities & Help
  if (/\b(what can you do|help me|how do you work|who are you|protect me)\b/i.test(lower)) {
    return {
      reply:
        'I can help you check suspicious QR codes, compare invoices for tampering, detect scam messages, monitor subscriptions, and review payment risks before you pay. You can simply talk to me naturally.',
      nextState: state,
    };
  }

  // 10. Educational / Financial Questions
  if (/\bwhat is an invoice\b/i.test(lower)) {
    return {
      reply:
        'An invoice is a payment bill from a merchant or institution showing the recipient, amount, invoice number, and due date. Fraudsters sometimes alter the amount or UPI ID before forwarding it.',
      nextState: state,
    };
  }
  if (/\b(how.*detect.*fake invoice|invoice.*tamper|why.*second invoice)\b/i.test(lower)) {
    return {
      reply:
        'BioPay Nexus extracts text from both your original and received invoices using OCR, compares every field like amount and UPI ID, and also checks ECDSA P-256 digital signatures when available.',
      nextState: state,
    };
  }

  // 11. New Payment / Fee Intent
  if (/\b(pay|send money|transfer|college fee|fees)\b/i.test(lower)) {
    const amount = extractAmount(text);
    const upi = extractUpiId(text);
    const payMatch = text.match(
      /\bpay\s+([a-z0-9\s.&'-]+?)(?:\s+(?:₹|rs\.?|inr|rupees?)?\s*[\d,]+|\s+(?:one|two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|lakh|lac)|$)/i
    );
    let merchant = payMatch ? payMatch[1].replace(/\b(to|for|my|the)\b/gi, '').trim() : '';

    if (/\bcollege\s*fees?\b/i.test(lower) && !merchant) {
      return {
        reply: 'Sure! I can help you review your college fee payment. Which college are you paying?',
        nextState: { stage: 'awaiting_merchant', pendingPayment: { amount, recipientUpiId: upi } },
      };
    }

    if (!merchant) {
      return {
        reply: 'Sure, I can help you verify that payment. Who are you paying?',
        nextState: { stage: 'awaiting_merchant', pendingPayment: { amount, recipientUpiId: upi } },
      };
    }

    if (!amount && !upi) {
      return {
        reply: `Sure. Do you already have ${merchant}'s payment details or UPI ID?`,
        nextState: { stage: 'awaiting_amount', pendingPayment: { merchantName: merchant } },
      };
    }

    if (!amount) {
      return {
        reply: `Got it, ${merchant}. How much would you like to pay?`,
        nextState: { stage: 'awaiting_amount', pendingPayment: { merchantName: merchant, recipientUpiId: upi } },
      };
    }

    const finalUpi =
      upi ||
      `${merchant.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16) || 'merchant'}@okaxis`;
    const payment = { merchantName: merchant, recipientUpiId: finalUpi, amount };
    return {
      reply: `Okay. I have ${merchant}, ${finalUpi}, and ₹${amount.toLocaleString('en-IN')}. Let me check the payment details and risk indicators.`,
      nextState: { stage: 'checking', pendingPayment: payment },
      action: { type: 'RUN_RISK_CHECK', payment },
    };
  }

  // 12. Live Data & Feature Actions
  if (/\b(suspicious|flagged|risky).*(transaction|activity|activities|payment)\b/i.test(lower)) {
    return {
      reply: 'Let me check your recent suspicious activities and open the Security Center.',
      nextState: state,
      action: { type: 'FETCH_SECURITY_ALERTS' },
    };
  }
  if (/\b(recent|my)\s*(transaction|transactions|history|payments)\b/i.test(lower)) {
    return {
      reply: 'Fetching your recent transactions from TrustLedger.',
      nextState: state,
      action: { type: 'FETCH_TRANSACTIONS' },
    };
  }
  if (/\b(subscription|renewal|watchdog|highest subscription)\b/i.test(lower)) {
    return {
      reply: 'Checking your Subscription Watchdog records.',
      nextState: state,
      action: { type: 'FETCH_SUBSCRIPTIONS' },
    };
  }
  if (/\b(scan|qr)\b/i.test(lower)) {
    return {
      reply: "Of course. Let's open Scan & Verify so you can scan or upload the QR code.",
      nextState: state,
      action: { type: 'NAVIGATE', route: '/qr-scanner' },
    };
  }
  if (/\b(invoice|compare|ocr)\b/i.test(lower)) {
    return {
      reply: 'Opening Invoice OCR & Change Detective so you can compare your original and received invoices.',
      nextState: state,
      action: { type: 'NAVIGATE', route: '/invoice-scanner' },
    };
  }
  if (/\b(evidence|vault|save.*report|save.*incident)\b/i.test(lower)) {
    return {
      reply: 'Opening the Fraud Evidence Vault where you can save and export forensic incident reports.',
      nextState: state,
      action: { type: 'NAVIGATE', route: '/evidence-vault' },
    };
  }
  if (/\b(scam|sms|message|whatsapp|link)\b/i.test(lower)) {
    return {
      reply: 'Opening Scam Message Detective so we can analyze that message or link.',
      nextState: state,
      action: { type: 'NAVIGATE', route: '/scam-detective' },
    };
  }

  // 13. Natural conversational fallback (never "command not recognized")
  return {
    reply:
      "I'm here to help you verify payments before you pay. Would you like to check a QR code, compare two invoices, analyze a suspicious message, or verify a payment?",
    nextState: state,
  };
}
