import { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Mic, MicOff, X, Send, Volume2, VolumeX, Trash2,
  ShieldAlert, ShieldCheck, ArrowRight, Sparkles
} from 'lucide-react';
import { api } from '../utils/api';
import { parseVoiceIntent, redactPinFromText } from '../utils/voiceIntent';

const LANGUAGES = [
  { code: 'en-IN', label: 'English' },
  { code: 'hi-IN', label: 'हिन्दी (Hindi)' },
  { code: 'kn-IN', label: 'ಕನ್ನಡ (Kannada)' },
];

const QUICK_PROMPTS = [
  'Scan this QR code',
  'Pay ABC Services ₹2,000',
  'Compare my two invoices',
  'Check my subscriptions',
  'My PIN is 1234',
];

export default function BioPayVoice() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [lang, setLang] = useState('en-IN');
  const [input, setInput] = useState('');
  const [processing, setProcessing] = useState(false);
  const [speechSupported] = useState(() =>
    typeof window !== 'undefined' &&
    Boolean(window.SpeechRecognition || window.webkitSpeechRecognition)
  );
  const [messages, setMessages] = useState([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Hello! I am BioPay Voice, your personal payment safety assistant. Tap the mic or type a command to verify a payment, scan a QR code, or check alerts.',
    },
  ]);

  const recognitionRef = useRef(null);
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, open]);

  const speak = (text) => {
    if (!voiceEnabled || typeof window === 'undefined' || !window.speechSynthesis) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = lang;
      utter.rate = 1.0;
      window.speechSynthesis.speak(utter);
    } catch {
      // Ignore synthesis errors on unsupported browsers
    }
  };

  const addMessage = (msg) => {
    setMessages((prev) => [...prev, { id: `${Date.now()}-${Math.random()}`, ...msg }]);
  };

  const handleCommand = async (rawText) => {
    const safeDisplay = redactPinFromText(rawText);
    addMessage({ role: 'user', text: safeDisplay });

    const intent = parseVoiceIntent(rawText);

    if (intent.type === 'PIN_REFUSAL') {
      addMessage({ role: 'assistant', text: intent.reply, variant: 'danger' });
      speak(intent.reply);
      return;
    }

    if (intent.type === 'NAVIGATE') {
      addMessage({ role: 'assistant', text: intent.reply });
      speak(intent.reply);
      navigate(intent.route);
      return;
    }

    if (intent.type === 'PAYMENT_VERIFY') {
      setProcessing(true);
      try {
        const risk = await api.post('/risk/assess', {
          recipientName: intent.merchantName,
          recipientUpiId: intent.recipientUpiId,
          amount: intent.amount,
          description: 'Voice-initiated payment verification',
        });

        const score = risk?.riskScore ?? 0;
        const level = risk?.riskLevel || 'LOW';
        const reply =
          `Your simulated payment request is for ₹${intent.amount.toLocaleString('en-IN')} to ${intent.merchantName} (${intent.recipientUpiId}). ` +
          `FraudShield risk score is ${score}/100 (${level}). ` +
          (level === 'HIGH' || level === 'CRITICAL'
            ? 'High-risk indicators were detected. Please review the warnings carefully before proceeding.'
            : 'The recipient information is available for review. Please verify the details and confirm with passkey authentication.');

        addMessage({
          role: 'assistant',
          text: reply,
          variant: level === 'HIGH' || level === 'CRITICAL' ? 'warning' : 'info',
          paymentPayload: {
            recipientName: intent.merchantName,
            recipientUpiId: intent.recipientUpiId,
            amount: intent.amount,
            description: 'Voice-initiated simulated payment',
            riskScore: score,
            riskLevel: level,
            source: 'voice',
          },
        });
        speak(reply);
      } catch (err) {
        const errMsg = `Could not run FraudShield check: ${err.message || 'Backend unavailable'}.`;
        addMessage({ role: 'assistant', text: errMsg, variant: 'danger' });
        speak(errMsg);
      } finally {
        setProcessing(false);
      }
      return;
    }

    addMessage({ role: 'assistant', text: intent.reply });
    speak(intent.reply);
  };

  const startListening = () => {
    if (!speechSupported) {
      addMessage({
        role: 'assistant',
        text: 'Speech recognition is not supported in this browser. Please use the text input below.',
        variant: 'warning',
      });
      return;
    }
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SpeechRec();
    rec.lang = lang;
    rec.interimResults = false;
    rec.maxAlternatives = 1;

    rec.onstart = () => setListening(true);
    rec.onend = () => setListening(false);
    rec.onerror = (e) => {
      setListening(false);
      if (e.error !== 'aborted') {
        addMessage({
          role: 'assistant',
          text: `Microphone error (${e.error}). Please check browser permissions or type your command below.`,
          variant: 'warning',
        });
      }
    };
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) handleCommand(transcript);
    };

    recognitionRef.current = rec;
    rec.start();
  };

  const stopListening = () => {
    recognitionRef.current?.stop();
    setListening(false);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!input.trim() || processing) return;
    const cmd = input.trim();
    setInput('');
    handleCommand(cmd);
  };

  return (
    <>
      {/* Floating Mic Button */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Open BioPay Voice Assistant"
        className={`fixed bottom-20 md:bottom-6 right-5 z-50 flex items-center gap-2 px-4 py-3 rounded-full shadow-lg transition-all cursor-pointer ${
          listening
            ? 'bg-red-600 text-white animate-pulse'
            : 'bg-teal-600 hover:bg-teal-700 text-white'
        }`}
      >
        <Mic className="w-5 h-5" />
        <span className="text-sm font-semibold hidden sm:inline">BioPay Voice</span>
      </button>

      {/* Assistant Panel */}
      {open && (
        <div className="fixed bottom-36 md:bottom-22 right-4 sm:right-6 z-50 w-[calc(100vw-2rem)] sm:w-96 max-h-[75vh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden">
          {/* Header */}
          <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-full bg-teal-500/20 border border-teal-400/40 flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4 text-teal-300" />
              </div>
              <div className="truncate">
                <div className="text-sm font-bold leading-tight truncate">BioPay Voice</div>
                <div className="text-[11px] text-teal-300 truncate">
                  Rule-Based Safety Assistant • DEMO
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <select
                value={lang}
                onChange={(e) => setLang(e.target.value)}
                aria-label="Voice language"
                className="text-xs bg-slate-800 border border-slate-700 rounded px-1.5 py-1 text-slate-200"
              >
                {LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>{l.label}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setVoiceEnabled((v) => !v)}
                title={voiceEnabled ? 'Mute voice' : 'Unmute voice'}
                className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-300"
              >
                {voiceEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => setMessages([messages[0]])}
                title="Clear conversation"
                className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-300"
              >
                <Trash2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                title="Close"
                className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-3 space-y-3 bg-slate-50 dark:bg-slate-950/50">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[88%] rounded-xl px-3 py-2 text-xs leading-relaxed ${
                    m.role === 'user'
                      ? 'bg-teal-600 text-white'
                      : m.variant === 'danger'
                      ? 'bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
                      : m.variant === 'warning'
                      ? 'bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                      : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100'
                  }`}
                >
                  {m.variant === 'danger' && (
                    <div className="flex items-center gap-1 font-bold mb-1 text-red-700 dark:text-red-300">
                      <ShieldAlert className="w-3.5 h-3.5" /> Security Refusal
                    </div>
                  )}
                  <p>{m.text}</p>
                  {m.paymentPayload && (
                    <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-700 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-mono text-slate-500 dark:text-slate-400">
                          Risk: {m.paymentPayload.riskScore}/100 ({m.paymentPayload.riskLevel})
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-teal-50 dark:bg-teal-900/40 text-teal-700 dark:text-teal-300 font-semibold">
                          SIMULATED
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setOpen(false);
                          navigate('/payment-confirmation', { state: m.paymentPayload });
                        }}
                        className="w-full flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-semibold text-xs transition-colors"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Proceed to Passkey & Confirmation
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
            {processing && (
              <div className="text-xs text-slate-500 italic">Running FraudShield verification...</div>
            )}
            <div ref={endRef} />
          </div>

          {/* Quick Prompts */}
          <div className="px-3 py-2 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex gap-1.5 overflow-x-auto">
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => handleCommand(q)}
                className="shrink-0 text-[11px] px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-900/30 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 transition-colors"
              >
                {q}
              </button>
            ))}
          </div>

          {/* Input & Mic Controls */}
          <form
            onSubmit={handleSubmit}
            className="p-2.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-2"
          >
            <button
              type="button"
              onClick={listening ? stopListening : startListening}
              title={listening ? 'Stop listening' : 'Start voice input'}
              className={`p-2 rounded-xl shrink-0 transition-colors ${
                listening
                  ? 'bg-red-600 text-white animate-pulse'
                  : 'bg-slate-100 dark:bg-slate-800 text-teal-600 dark:text-teal-400 hover:bg-teal-50'
              }`}
            >
              {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={listening ? 'Listening...' : 'Type or speak a command...'}
              className="flex-1 text-xs px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
            <button
              type="submit"
              disabled={!input.trim() || processing}
              className="p-2 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-40 text-white shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}
    </>
  );
}
