import { useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Mic, MicOff, X, Send, Volume2, VolumeX, Trash2,
  ShieldAlert, ShieldCheck, ArrowRight, RotateCcw, Square
} from 'lucide-react';
import { api } from '../utils/api';
import { processConversationTurn, redactPinFromText } from '../utils/voiceIntent';

const LANGUAGES = [
  { code: 'en-IN', label: 'English' },
  { code: 'hi-IN', label: 'हिन्दी (Hindi)' },
  { code: 'kn-IN', label: 'ಕನ್ನಡ (Kannada)' },
];

const STATUS_LABELS = {
  idle: 'Ready to talk',
  listening: 'Listening...',
  processing: 'Thinking & verifying...',
  speaking: 'Speaking...',
  waiting: 'Waiting for your reply',
  completed: 'Done',
  error: 'Microphone issue',
};

export default function BioPayVoice() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState('idle');
  const [continuousMode, setContinuousMode] = useState(true);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [lang, setLang] = useState('en-IN');
  const [input, setInput] = useState('');
  const [interimText, setInterimText] = useState('');
  const [convState, setConvState] = useState({ stage: 'idle', pendingPayment: null });
  const [speechSupported] = useState(() =>
    typeof window !== 'undefined' &&
    Boolean(window.SpeechRecognition || window.webkitSpeechRecognition)
  );
  const [messages, setMessages] = useState([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Hey! I am BioPay Voice, your personal payment safety assistant. Tap "Talk to BioPay" and speak naturally — I can verify payments, check QR codes, compare invoices, or answer your security questions.',
    },
  ]);

  const recognitionRef = useRef(null);
  const endRef = useRef(null);
  const continuousRef = useRef(continuousMode);
  continuousRef.current = continuousMode;

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, interimText, open]);

  const stopSpeaking = useCallback(() => {
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    setStatus((s) => (s === 'speaking' ? 'idle' : s));
  }, []);

  const addMessage = (msg) => {
    setMessages((prev) => [...prev, { id: `${Date.now()}-${Math.random()}`, ...msg }]);
  };

  const startListening = useCallback(() => {
    if (!speechSupported) {
      setStatus('error');
      addMessage({
        role: 'assistant',
        text: 'Speech recognition is not supported in this browser. You can type your message below anytime.',
        variant: 'warning',
      });
      return;
    }

    // Interrupt assistant if currently speaking
    stopSpeaking();

    try {
      const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
      const rec = new SpeechRec();
      rec.lang = lang;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      rec.onstart = () => {
        setStatus('listening');
        setInterimText('');
      };

      rec.onresult = (event) => {
        let interim = '';
        let finalTranscript = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const t = event.results[i][0].transcript;
          if (event.results[i].isFinal) {
            finalTranscript += t;
          } else {
            interim += t;
          }
        }
        setInterimText(interim);
        if (finalTranscript.trim()) {
          setInterimText('');
          rec.stop();
          handleUserTurn(finalTranscript.trim());
        }
      };

      rec.onerror = (e) => {
        setInterimText('');
        if (e.error === 'aborted') {
          setStatus('idle');
          return;
        }
        setStatus('error');
        const msg =
          e.error === 'not-allowed'
            ? 'Microphone permission was denied. Please allow mic access or type below.'
            : e.error === 'no-speech'
            ? 'I did not hear anything. Tap the microphone whenever you are ready.'
            : `Microphone error (${e.error}). You can continue using text input below.`;
        addMessage({ role: 'assistant', text: msg, variant: 'warning' });
      };

      rec.onend = () => {
        setInterimText('');
        setStatus((s) => (s === 'listening' ? 'idle' : s));
      };

      recognitionRef.current = rec;
      rec.start();
    } catch {
      setStatus('error');
    }
  }, [lang, speechSupported, stopSpeaking]);

  const speak = useCallback(
    (text, shouldContinue = false) => {
      if (!voiceEnabled || typeof window === 'undefined' || !window.speechSynthesis) {
        setStatus('waiting');
        return;
      }
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = lang;
        utter.rate = 1.0;
        utter.onstart = () => setStatus('speaking');
        utter.onend = () => {
          if (shouldContinue && continuousRef.current && speechSupported) {
            startListening();
          } else {
            setStatus('waiting');
          }
        };
        utter.onerror = () => setStatus('waiting');
        window.speechSynthesis.speak(utter);
      } catch {
        setStatus('waiting');
      }
    },
    [lang, speechSupported, startListening, voiceEnabled]
  );

  const handleUserTurn = async (rawText) => {
    stopSpeaking();
    const safeDisplay = redactPinFromText(rawText);
    addMessage({ role: 'user', text: safeDisplay });
    setStatus('processing');

    const { reply, nextState, action, variant } = processConversationTurn(rawText, convState);
    setConvState(nextState);

    if (variant === 'danger') {
      addMessage({ role: 'assistant', text: reply, variant: 'danger' });
      speak(reply, false);
      return;
    }

    if (!action) {
      addMessage({ role: 'assistant', text: reply });
      speak(reply, true);
      return;
    }

    if (action.type === 'NAVIGATE') {
      addMessage({ role: 'assistant', text: reply });
      speak(reply, false);
      navigate(action.route);
      return;
    }

    if (action.type === 'OPEN_CONFIRMATION') {
      addMessage({ role: 'assistant', text: reply });
      speak(reply, false);
      setOpen(false);
      navigate('/payment-confirmation', { state: { ...action.payment, source: 'voice' } });
      return;
    }

    if (action.type === 'RUN_RISK_CHECK') {
      addMessage({ role: 'assistant', text: reply });
      try {
        const risk = await api.post('/risk/assess', {
          recipientName: action.payment.merchantName,
          recipientUpiId: action.payment.recipientUpiId,
          amount: action.payment.amount,
          description: 'Voice-initiated payment verification',
        });
        const score = risk?.riskScore ?? 0;
        const level = risk?.riskLevel || 'LOW';
        const updatedPayment = {
          ...action.payment,
          riskScore: score,
          riskLevel: level,
          description: 'Voice-initiated simulated payment',
        };
        setConvState({ stage: 'ready_for_review', pendingPayment: updatedPayment });

        const summary =
          `FraudShield scored this ₹${action.payment.amount.toLocaleString('en-IN')} request to ${action.payment.merchantName} at ${score}/100 (${level} risk). ` +
          (level === 'HIGH' || level === 'CRITICAL'
            ? 'High-risk indicators were detected. Please review the warnings carefully before proceeding.'
            : 'Would you like to proceed to passkey authentication and explicit confirmation?');

        addMessage({
          role: 'assistant',
          text: summary,
          variant: level === 'HIGH' || level === 'CRITICAL' ? 'warning' : 'info',
          paymentPayload: updatedPayment,
        });
        speak(summary, true);
      } catch (err) {
        const errMsg = `I could not complete the FraudShield check (${err.message || 'backend unavailable'}).`;
        addMessage({ role: 'assistant', text: errMsg, variant: 'danger' });
        speak(errMsg, false);
      }
      return;
    }

    if (action.type === 'FETCH_TRANSACTIONS') {
      try {
        const data = await api.get('/transactions');
        const list = data?.transactions || [];
        const msg =
          list.length === 0
            ? 'You have no recorded simulated transactions yet.'
            : `You have ${list.length} recent transactions. The latest is ₹${Number(list[0].amount).toLocaleString('en-IN')} to ${list[0].recipientName || list[0].recipient_name} (${list[0].status}). Opening TrustLedger now.`;
        addMessage({ role: 'assistant', text: msg });
        speak(msg, false);
        navigate('/transaction-history');
      } catch {
        addMessage({ role: 'assistant', text: reply });
        navigate('/transaction-history');
      }
      return;
    }

    if (action.type === 'FETCH_SUBSCRIPTIONS') {
      try {
        const data = await api.get('/trust/subscriptions');
        const subs = data?.subscriptions || [];
        const msg =
          subs.length === 0
            ? 'No subscriptions are currently tracked in Subscription Watchdog.'
            : `You have ${subs.length} tracked subscriptions. Opening Subscription Watchdog so you can review upcoming renewals and price changes.`;
        addMessage({ role: 'assistant', text: msg });
        speak(msg, false);
        navigate('/subscriptions');
      } catch {
        addMessage({ role: 'assistant', text: reply });
        navigate('/subscriptions');
      }
      return;
    }

    if (action.type === 'FETCH_SECURITY_ALERTS') {
      addMessage({ role: 'assistant', text: reply });
      speak(reply, false);
      navigate('/security-center');
    }
  };

  const stopListening = () => {
    recognitionRef.current?.stop();
    setStatus('idle');
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!input.trim() || status === 'processing') return;
    const cmd = input.trim();
    setInput('');
    handleUserTurn(cmd);
  };

  const lastAssistantMsg = [...messages].reverse().find((m) => m.role === 'assistant');

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Talk to BioPay"
        className={`fixed bottom-20 md:bottom-6 right-5 z-50 flex items-center gap-2 px-4 py-3 rounded-full shadow-lg transition-all cursor-pointer ${
          status === 'listening'
            ? 'bg-red-600 text-white animate-pulse'
            : status === 'speaking'
            ? 'bg-teal-500 text-white'
            : 'bg-teal-600 hover:bg-teal-700 text-white'
        }`}
      >
        <Mic className="w-5 h-5" />
        <span className="text-sm font-semibold hidden sm:inline">Talk to BioPay</span>
      </button>

      {open && (
        <div className="fixed bottom-36 md:bottom-22 right-4 sm:right-6 z-50 w-[calc(100vw-2rem)] sm:w-[26rem] max-h-[78vh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden">
          {/* Header */}
          <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-sm font-bold leading-tight truncate">BioPay Voice</div>
              <div className="text-[11px] text-teal-300 truncate">
                {STATUS_LABELS[status]} • DEMO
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
                onClick={() => {
                  stopSpeaking();
                  setConvState({ stage: 'idle', pendingPayment: null });
                  setMessages([messages[0]]);
                }}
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

          {/* Dialogue */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-slate-50 dark:bg-slate-950/50">
            {messages.map((m) => (
              <div key={m.id} className="space-y-1">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {m.role === 'user' ? 'YOU' : 'BIOPAY'}
                </div>
                <div
                  className={`rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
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
                    <div className="mt-2.5 pt-2 border-t border-slate-200 dark:border-slate-700 space-y-2">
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

            {interimText && (
              <div className="text-xs italic text-teal-700 dark:text-teal-300 px-2">
                “{interimText}...”
              </div>
            )}
            <div ref={endRef} />
          </div>

          {/* Voice Controls Bar (Waveform + Interrupt + Continuous Toggle) */}
          <div className="px-3.5 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={status === 'listening' ? stopListening : startListening}
                className={`w-10 h-10 rounded-full flex items-center justify-center transition-all ${
                  status === 'listening'
                    ? 'bg-red-600 text-white animate-pulse'
                    : 'bg-teal-600 hover:bg-teal-700 text-white'
                }`}
                title={status === 'listening' ? 'Stop listening' : 'Tap to speak'}
              >
                {status === 'listening' ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>

              {/* Waveform bars */}
              <div className="flex items-center gap-0.5 h-6">
                {[1, 2, 3, 4, 5].map((bar) => (
                  <span
                    key={bar}
                    className={`w-1 rounded-full transition-all ${
                      status === 'listening' || status === 'speaking'
                        ? 'bg-teal-500 animate-pulse'
                        : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                    style={{
                      height:
                        status === 'listening' || status === 'speaking'
                          ? `${8 + ((bar * 7) % 16)}px`
                          : '6px',
                    }}
                  />
                ))}
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {status === 'speaking' && (
                <button
                  type="button"
                  onClick={stopSpeaking}
                  className="flex items-center gap-1 text-[11px] px-2 py-1 rounded-lg bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 font-medium"
                >
                  <Square className="w-3 h-3" /> Stop
                </button>
              )}
              {lastAssistantMsg && (
                <button
                  type="button"
                  onClick={() => speak(lastAssistantMsg.text, false)}
                  title="Repeat last response"
                  className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
              <label className="flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={continuousMode}
                  onChange={(e) => setContinuousMode(e.target.checked)}
                  className="accent-teal-600"
                />
                Auto-listen
              </label>
            </div>
          </div>

          {/* Text Fallback */}
          <form
            onSubmit={handleSubmit}
            className="p-2.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Or type naturally..."
              className="flex-1 text-xs px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
            <button
              type="submit"
              disabled={!input.trim() || status === 'processing'}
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
