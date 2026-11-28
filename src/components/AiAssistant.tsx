import { useEffect, useRef, useState } from 'react';
import { Send, Trash2 } from 'lucide-react';
import type { AirQualityData, AssistantMessage, HouseholdProfile } from '../types.ts';
import { SafeFormattedText } from './SafeFormattedText.tsx';

interface AiAssistantProps {
  aqiData: AirQualityData | null;
  profile: HouseholdProfile;
  messages: AssistantMessage[];
  onMessagesChange: (next: AssistantMessage[]) => void;
  onEditProfile: () => void;
}

const FRONTEND_STREAM_TIMEOUT_MS = 44_000;

const STARTER_PROMPTS = [
  'Is it safe for children to walk to school or play outdoors today?',
  'Explain what PM2.5 does to the lungs in simple language and how to reduce indoor exposure.',
  'How can we reduce indoor cooking smoke and dust without an expensive purifier?',
  'What sustainable commute or daily routine swaps help most on high-smog days?',
];

export function AiAssistant({
  aqiData,
  profile,
  messages,
  onMessagesChange,
  onEditProfile,
}: AiAssistantProps) {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [streamingReply, setStreamingReply] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [failedMessage, setFailedMessage] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef(false);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length, loading, streamingReply]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      inFlightRef.current = false;
    };
  }, []);

  const sendMessage = async (textToSend: string, options: { isRetry?: boolean } = {}) => {
    const trimmed = textToSend.trim();
    if (!trimmed || loading || inFlightRef.current) return;

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setFailedMessage(trimmed);
      setError('You appear to be offline. Reconnect to the internet and retry your question.');
      return;
    }

    inFlightRef.current = true;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, FRONTEND_STREAM_TIMEOUT_MS);

    setError(null);
    setFailedMessage(null);
    setStreamingReply('');

    const priorHistory =
      options.isRetry && messages.length > 0 && messages[messages.length - 1]?.role === 'user'
        ? messages.slice(0, -1)
        : messages;

    const userMsg: AssistantMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: trimmed,
      timestamp: new Date().toISOString(),
    };
    const nextHistory =
      options.isRetry && messages.length > 0 && messages[messages.length - 1]?.role === 'user'
        ? messages
        : [...messages, userMsg];

    if (!options.isRetry || nextHistory !== messages) {
      onMessagesChange(nextHistory);
      setInput('');
    }
    setLoading(true);

    try {
      const compactAqiContext = aqiData ? { ...aqiData, hourlyTrend: [] } : null;
      const res = await fetch('/api/assistant/chat/stream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream, application/json',
        },
        body: JSON.stringify({
          message: trimmed,
          history: priorHistory,
          profile,
          aqiContext: compactAqiContext,
        }),
        signal: controller.signal,
      });

      const contentType = res.headers.get('content-type') || '';

      if (!res.ok) {
        let errorMessage = `Unable to get a response from AirWise AI (HTTP ${res.status}).`;
        try {
          const errJson = (await res.json()) as { error?: string };
          if (errJson.error) errorMessage = errJson.error;
        } catch {
          // Keep default error message
        }
        throw new Error(errorMessage);
      }

      if (contentType.includes('text/event-stream') && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let accumulated = '';
        let finalReply = '';
        let finalTimestamp = new Date().toISOString();

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const events = buffer.split('\n\n');
          buffer = events.pop() ?? '';

          for (const rawEvent of events) {
            const lines = rawEvent.split('\n');
            let eventType = 'message';
            let dataStr = '';
            for (const line of lines) {
              if (line.startsWith('event:')) {
                eventType = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                dataStr += line.slice(5).trim();
              }
            }
            if (!dataStr) continue;
            const payload = JSON.parse(dataStr) as {
              text?: string;
              reply?: string;
              timestamp?: string;
              error?: string;
            };

            if (eventType === 'chunk' && payload.text) {
              accumulated += payload.text;
              setStreamingReply(accumulated);
            } else if (eventType === 'done') {
              finalReply = (payload.reply || accumulated).trim();
              if (payload.timestamp) finalTimestamp = payload.timestamp;
            } else if (eventType === 'error') {
              throw new Error(payload.error || 'Assistant streaming interrupted.');
            }
          }
        }

        const resolvedReply = (finalReply || accumulated).trim();
        if (!resolvedReply) {
          throw new Error('AirWise AI returned an empty response. Please retry.');
        }

        const assistantMsg: AssistantMessage = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: resolvedReply,
          timestamp: finalTimestamp,
        };
        setStreamingReply('');
        onMessagesChange([...nextHistory, assistantMsg]);
      } else {
        const json = (await res.json()) as { reply?: string; timestamp?: string; error?: string };
        if (!json.reply) {
          throw new Error(json.error || 'Unable to get a response from AirWise AI.');
        }
        const assistantMsg: AssistantMessage = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: json.reply,
          timestamp: json.timestamp || new Date().toISOString(),
        };
        onMessagesChange([...nextHistory, assistantMsg]);
      }
    } catch (err) {
      setStreamingReply('');
      setFailedMessage(trimmed);
      if (err instanceof DOMException && err.name === 'AbortError') {
        if (timedOut) {
          setError(
            'The AI model took longer than 44 seconds to finish responding. Please retry your question.'
          );
        }
        return;
      }
      setError(err instanceof Error ? err.message : 'Assistant request failed.');
    } finally {
      window.clearTimeout(timeoutId);
      inFlightRef.current = false;
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  const dataSourceLabel = !aqiData
    ? 'General Guidance Only'
    : aqiData.isManualEntry
      ? 'User-Entered Reading'
      : aqiData.dataType === 'station_hybrid'
        ? 'Ground Station + Modeled'
        : 'Modeled Telemetry (CAMS)';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Context Sidebar (appears below chat on mobile, left column on desktop) */}
      <aside className="order-2 lg:order-1 lg:col-span-4 rounded-xl border border-[#dce4df] bg-white p-5 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-[#111c17]">Active Personalization Context</h2>
          <p className="text-xs text-slate-600 mt-1">
            Responses distinguish general winter-smog education from your active telemetry and household profile.
          </p>
        </div>

        <div className="space-y-2.5 text-xs border-t border-[#eef2f0] pt-4">
          <div className="flex justify-between gap-2">
            <span className="text-slate-600">Location</span>
            <span className="font-medium text-[#111c17] text-right">
              {aqiData ? aqiData.locationName : profile.defaultCity || 'Not loaded'}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-600">Data Source Type</span>
            <span className="font-medium text-[#2E5E7A] text-right">{dataSourceLabel}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-600">Current US AQI</span>
            <span className="font-mono tabular-nums font-medium text-[#143D2B]">
              {aqiData?.usAqi !== null && aqiData?.usAqi !== undefined
                ? `${aqiData.usAqi} (${aqiData.category.label})`
                : 'Not loaded'}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-600">Household Focus</span>
            <span className="font-medium text-[#111c17] capitalize text-right">
              {profile.householdGroup.replace(/_/g, ' ')}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-600">Respiratory Sensitivity</span>
            <span className="font-medium text-[#111c17]">
              {profile.hasAsthmaOrSensitivity ? 'Yes (heightened care)' : 'Standard'}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-600">Commute</span>
            <span className="font-medium text-[#111c17] capitalize text-right">
              {profile.primaryCommute.replace(/_/g, ' ')} · {profile.dailyCommuteKm} km
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={onEditProfile}
          className="w-full min-h-[44px] sm:min-h-[36px] px-4 py-2 text-xs font-medium text-[#143D2B] bg-[#f1f5f3] hover:bg-[#e4ece7] rounded-lg transition-colors"
        >
          Update Household Profile
        </button>

        <div className="border-t border-[#eef2f0] pt-4 space-y-2">
          <p className="text-xs font-medium text-slate-700">Suggested Questions</p>
          <div className="space-y-2">
            {STARTER_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={loading}
                onClick={() => void sendMessage(q)}
                className="w-full text-left text-xs text-slate-700 hover:text-[#143D2B] bg-[#f9fbfa] hover:bg-[#EFF5F8] border border-[#dce4df] rounded-lg px-3 py-2 transition-colors"
              >
                {q}
              </button>
            ))}
          </div>
        </div>
      </aside>

      {/* Conversation Area (primary above-the-fold view on mobile & tablet) */}
      <section
        aria-label="AI Air Quality Assistant conversation"
        className="order-1 lg:order-2 lg:col-span-8 rounded-xl border border-[#dce4df] bg-white flex flex-col min-h-[480px] sm:min-h-[540px]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-[#eef2f0]">
          <div>
            <h2 className="text-base font-semibold text-[#111c17]">AirWise AI Advisor</h2>
            <p className="text-xs text-slate-600 mt-0.5">
              {aqiData ? aqiData.locationName : profile.defaultCity || 'General'} ·{' '}
              {aqiData?.usAqi !== null && aqiData?.usAqi !== undefined
                ? `US AQI ${aqiData.usAqi}`
                : 'No live AQI'}{' '}
              · Informational only (consult a clinician for symptoms)
            </p>
          </div>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => onMessagesChange([])}
              className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-3 py-2 text-xs font-medium text-slate-700 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              Clear Chat
            </button>
          )}
        </div>

        <div
          aria-live="polite"
          aria-atomic="true"
          className="sr-only"
        >
          {loading && !streamingReply
            ? 'Analyzing your air quality context and preparing personalized guidance.'
            : !loading && messages.length > 0 && messages[messages.length - 1]?.role === 'assistant'
              ? messages[messages.length - 1].content
              : ''}
        </div>

        <div
          role="log"
          aria-label="Conversation messages"
          className="flex-1 p-5 space-y-4 overflow-y-auto max-h-[520px]"
        >
          {messages.length === 0 && !loading ? (
            <div className="py-10 text-center max-w-md mx-auto space-y-2">
              <h3 className="text-sm font-semibold text-[#111c17]">
                Ask anything about today’s air quality
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Ask about school or office commutes, mask selection, indoor air filtration, or sustainable swaps. Select a suggested prompt or ask a follow-up below.
              </p>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <span className="sr-only">
                  {msg.role === 'user' ? 'You:' : 'AirWise AI:'}
                </span>
                <div
                  className={`max-w-[85%] rounded-xl px-4 py-3 ${
                    msg.role === 'user'
                      ? 'bg-[#143D2B] text-white text-sm leading-relaxed whitespace-pre-wrap'
                      : 'bg-[#f6f8f7] border border-[#dce4df] text-[#111c17]'
                  }`}
                >
                  {msg.role === 'user' ? (
                    msg.content
                  ) : (
                    <SafeFormattedText text={msg.content} />
                  )}
                </div>
              </div>
            ))
          )}

          {loading && (
            <div className="flex items-start">
              <div className="max-w-[85%] rounded-xl border border-[#dce4df] bg-[#f6f8f7] px-4 py-3 text-[#111c17]">
                {streamingReply ? (
                  <SafeFormattedText text={streamingReply} />
                ) : (
                  <span className="text-xs text-slate-700">
                    Analyzing your air quality context and preparing personalized guidance…
                  </span>
                )}
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 flex items-center justify-between gap-3"
            >
              <span>{error}</span>
              {failedMessage && (
                <button
                  type="button"
                  onClick={() => void sendMessage(failedMessage, { isRetry: true })}
                  disabled={loading}
                  className="min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs font-medium text-red-900 bg-white border border-red-200 hover:bg-red-100 rounded-md whitespace-nowrap shrink-0"
                >
                  Retry
                </button>
              )}
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        <form onSubmit={handleSubmit} className="p-4 border-t border-[#eef2f0] bg-[#f9fbfa] rounded-b-xl">
          <label htmlFor="assistant-input" className="sr-only">
            Ask AirWise AI a question
          </label>
          <div className="flex gap-2">
            <input
              id="assistant-input"
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={loading}
              maxLength={1500}
              placeholder="Ask about outdoor safety, masks, ventilation, or commute swaps…"
              className="flex-1 rounded-lg border border-[#dce4df] bg-white px-3.5 py-2.5 text-sm text-[#111c17] placeholder:text-slate-600 focus:border-[#143D2B]"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              aria-label="Send message"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium text-white bg-[#143D2B] hover:bg-[#0f2f21] disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0 transition-colors"
            >
              <Send className="w-4 h-4" aria-hidden="true" />
              <span>Send</span>
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
