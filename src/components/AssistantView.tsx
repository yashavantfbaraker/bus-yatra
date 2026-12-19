import { useState } from 'react';
import { Mic, Send, Volume2 } from 'lucide-react';
import type { SupportedLanguage } from '../../server/types.ts';
import { speakText, UI_STRINGS } from '../lib/i18n.ts';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  toolsUsed?: string[];
  error?: boolean;
}

interface AssistantViewProps {
  language: SupportedLanguage;
  onChangeLanguage: (lang: SupportedLanguage) => void;
}

const SAMPLE_PROMPTS: Record<SupportedLanguage, string[]> = {
  en: [
    'When is the next bus from Bengaluru to Hubballi or Mysuru?',
    'Show Mangaluru to Udupi and Karwar bus timings and fares.',
    'Plan a journey from Railway Station to Infosys Campus in Mysuru.',
    'Are there any service delays or disruptions in Karnataka today?',
  ],
  kn: [
    'ಬೆಂಗಳೂರಿನಿಂದ ಮೈಸೂರು ಮತ್ತು ಹುಬ್ಬಳ್ಳಿಗೆ ಮುಂದಿನ ಬಸ್ ಯಾವಾಗ?',
    'ಮಂಗಳೂರಿನಿಂದ ಉಡುಪಿ–ಕಾರವಾರ ಬಸ್ ವೇಳಾಪಟ್ಟಿ ತಿಳಿಸಿ.',
    '101 EV ಬಸ್‌ನಲ್ಲಿ ಈಗ ಜನಸಂದಣಿ ಹೇಗಿದೆ?',
  ],
  hi: [
    'बेंगलुरु से हुब्बल्ली या मैसूरु की अगली बस कब है?',
    'मंगलुरु से उडुपी और कारवार का समय और किराया बताएं।',
    'क्या आज कर्नाटक रूट में कोई देरी या व्यवधान है?',
  ],
};

export function AssistantView({ language, onChangeLanguage }: AssistantViewProps) {
  const s = UI_STRINGS[language];
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text:
        language === 'kn'
          ? 'ನಮಸ್ಕಾರ! ಕರ್ನಾಟಕದ 31 ಜಿಲ್ಲೆಗಳು (KSRTC, BMTC, NWKRTC, KKRTC) ಮತ್ತು ಮೈಸೂರು ಸಿಟಿ ಬಸ್ ಮಾರ್ಗಗಳು, ವೇಳಾಪಟ್ಟಿ, ದರ ಮತ್ತು ಜನಸಂದಣಿ ಬಗ್ಗೆ ಕೇಳಿ.'
          : language === 'hi'
          ? 'नमस्ते! कर्नाटक के 31 जिलों (KSRTC, BMTC, NWKRTC, KKRTC) और मैसूरु सिटी बस रूट, समय-सारणी, किराए और भीड़ के बारे में पूछें।'
          : 'Hello! Ask me about bus routes, daily timetables, fares, disruptions, or crowd levels across all 31 districts of Karnataka (KSRTC, BMTC, NWKRTC, KKRTC, VRL, SRS) and Mysuru city. I clearly flag demo timetables vs live Driver GPS.',
    },
  ]);

  const sendMessage = async (textToSend?: string) => {
    const q = (textToSend ?? input).trim();
    if (!q || loading) return;
    setInput('');
    const userMsg: ChatMessage = { id: `u-${Date.now()}`, role: 'user', text: q };
    setMessages((prev) => [...prev, userMsg]);
    setLoading(true);
    try {
      const res = await fetch('/api/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: q, language }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Assistant error');
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: data.reply,
          toolsUsed: Array.isArray(data.toolsUsed) ? data.toolsUsed : [],
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text: err instanceof Error ? err.message : 'Unable to reach assistant.',
          error: true,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleVoiceInput = () => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;
    if (!SpeechRec) return;
    try {
      const rec = new SpeechRec() as {
        lang: string;
        start: () => void;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onend: () => void;
        onerror: () => void;
      };
      rec.lang = language === 'kn' ? 'kn-IN' : language === 'hi' ? 'hi-IN' : 'en-IN';
      setListening(true);
      rec.onresult = (e) => {
        const transcript = e.results?.[0]?.[0]?.transcript || '';
        if (transcript) {
          setInput(transcript);
          sendMessage(transcript);
        }
      };
      rec.onend = () => setListening(false);
      rec.onerror = () => setListening(false);
      rec.start();
    } catch {
      setListening(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 lg:px-6 py-6 flex flex-col h-[calc(100vh-110px)] min-h-[540px] gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A] dark:text-[#E8EFF5] font-display">
            AI Travel Assistant
          </h1>
          <p className="text-xs text-[#526171] dark:text-[#93A6B8]">
            Grounded in Mysuru route, fare, disruption, and occupancy tools · Never invents missing schedules.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#EFF2F5] dark:bg-[#111B24] border border-[#DCE3EA] dark:border-[#233342]">
          {(
            [
              ['en', 'English'],
              ['kn', 'ಕನ್ನಡ'],
              ['hi', 'हिन्दी'],
            ] as const
          ).map(([code, label]) => (
            <button
              key={code}
              onClick={() => onChangeLanguage(code)}
              className={`px-3 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                language === code
                  ? 'bg-white dark:bg-[#172430] text-[#0F172A] dark:text-[#E8EFF5] shadow-sm'
                  : 'text-[#526171] dark:text-[#93A6B8]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Quick Prompts */}
      <div className="flex flex-wrap gap-2">
        {SAMPLE_PROMPTS[language].map((prompt) => (
          <button
            key={prompt}
            onClick={() => sendMessage(prompt)}
            className="text-left text-xs px-3 py-1.5 rounded-lg border border-[#DCE3EA] dark:border-[#233342] bg-white dark:bg-[#111B24] text-[#0F172A] dark:text-[#E8EFF5] hover:bg-[#EFF2F5] dark:hover:bg-[#172430] transition-colors"
          >
            {prompt}
          </button>
        ))}
      </div>

      {/* Conversation Thread */}
      <div className="flex-1 overflow-y-auto scrollbar-thin rounded-xl border border-[#DCE3EA] dark:border-[#233342] bg-white dark:bg-[#111B24] p-4 space-y-4">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
          >
            <div
              className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed space-y-2 ${
                m.role === 'user'
                  ? 'bg-[#0F3D5E] text-white dark:bg-[#59A9E6] dark:text-[#0B1218]'
                  : m.error
                  ? 'bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-200 border border-red-200 dark:border-red-900'
                  : 'bg-[#F7F8FA] dark:bg-[#172430] text-[#0F172A] dark:text-[#E8EFF5]'
              }`}
            >
              <div className="whitespace-pre-wrap">{m.text}</div>
              {m.role === 'assistant' && !m.error && (
                <div className="flex items-center justify-between gap-4 pt-1 border-t border-black/5 dark:border-white/10 text-[11px] text-[#526171] dark:text-[#93A6B8]">
                  <span>
                    {m.toolsUsed && m.toolsUsed.length > 0
                      ? `Data tools: ${m.toolsUsed.join(', ')}`
                      : 'Transit assistant'}
                  </span>
                  <button
                    onClick={() => speakText(m.text, language)}
                    aria-label="Read response aloud"
                    className="inline-flex items-center gap-1 hover:text-[#0F172A] dark:hover:text-white"
                  >
                    <Volume2 className="w-3.5 h-3.5" /> Speak
                  </button>
                </div>
              )}
            </div>
          </div>
        ))}
        {loading && (
          <div className="text-xs text-[#526171] dark:text-[#93A6B8] animate-pulse px-2">
            Checking Mysuru transit tools…
          </div>
        )}
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage();
        }}
        className="flex items-center gap-2"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={s.askAssistant}
          className="flex-1 px-4 py-3 rounded-xl bg-white dark:bg-[#111B24] border border-[#DCE3EA] dark:border-[#233342] text-sm text-[#0F172A] dark:text-[#E8EFF5]"
        />
        <button
          type="button"
          onClick={handleVoiceInput}
          aria-label="Voice input"
          className={`h-11 w-11 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
            listening
              ? 'bg-[#B91C1C] border-[#B91C1C] text-white'
              : 'bg-white dark:bg-[#111B24] border-[#DCE3EA] dark:border-[#233342] text-[#526171] dark:text-[#93A6B8]'
          }`}
        >
          <Mic className="w-4 h-4" />
        </button>
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="h-11 px-5 rounded-xl bg-[#0F3D5E] hover:bg-[#0A2D47] dark:bg-[#59A9E6] dark:text-[#0B1218] text-white text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 shrink-0"
        >
          <Send className="w-4 h-4" /> Send
        </button>
      </form>
    </div>
  );
}
