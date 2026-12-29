import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  FileSearch,
  Loader2,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { audioEngine } from '../lib/audio';
import { useReducedMotion } from '../lib/motion';
import {
  createVoiceInputController,
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported,
  speakWitnessReply,
  stopWitnessSpeech,
  type VoiceRecognitionState,
  type VoiceSessionController,
} from '../lib/voice';
import type {
  EvidenceId,
  EvidenceItem,
  InterrogationMessage,
  WitnessId,
  WitnessProfile,
} from '../types/game';
import { WitnessPortrait } from './WitnessPortrait';

interface InterrogationViewProps {
  witnesses: WitnessProfile[];
  evidence: EvidenceItem[];
  activeWitnessId: WitnessId;
  onSelectWitness: (id: WitnessId) => void;
  history: Record<WitnessId, InterrogationMessage[]>;
  unlockedQuestions?: Array<{ witnessId: WitnessId; question: string; sourceClueTitle: string }>;
  isAsking: boolean;
  retryTokens: number;
  isLocked: boolean;
  onAskQuestion: (witnessId: WitnessId, question: string, evidenceId?: EvidenceId) => Promise<boolean>;
  onRetryQuestion: (witnessId: WitnessId, question: string, evidenceId?: EvidenceId) => Promise<boolean>;
  onBack: () => void;
}

/**
 * Clickable fast typewriter bubble for newly received witness statements.
 * Instant under reduced motion or for historic messages already present on load.
 */
function TypewriterReply({
  text,
  animate,
}: {
  text: string;
  animate: boolean;
}) {
  const reduced = useReducedMotion();
  const shouldType = animate && !reduced;
  const [visibleChars, setVisibleChars] = useState<number>(() => (shouldType ? 0 : text.length));

  useEffect(() => {
    if (!shouldType) {
      setVisibleChars(text.length);
      return;
    }
    setVisibleChars(0);
    const step = Math.max(2, Math.ceil(text.length / 75));
    const timer = window.setInterval(() => {
      setVisibleChars((prev) => {
        const next = prev + step;
        if (next >= text.length) {
          window.clearInterval(timer);
          return text.length;
        }
        return next;
      });
    }, 18);
    return () => window.clearInterval(timer);
  }, [text, shouldType]);

  const isTyping = visibleChars < text.length;
  const finish = () => {
    if (isTyping) setVisibleChars(text.length);
  };

  return (
    <div
      role={isTyping ? 'button' : undefined}
      tabIndex={isTyping ? 0 : undefined}
      onClick={finish}
      onKeyDown={(e) => {
        if (isTyping && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          finish();
        }
      }}
      title={isTyping ? 'Click or press Enter/Space to reveal full reply' : undefined}
      className={`mt-1.5 border border-[var(--color-rule)] bg-[#17233a] px-4 py-3 font-serif text-[17px] leading-relaxed text-[#f1f5f9] ${
        isTyping ? 'cursor-pointer' : ''
      }`}
    >
      <span>{text.slice(0, visibleChars)}</span>
      {isTyping && (
        <span
          aria-hidden="true"
          className="ml-0.5 inline-block h-4 w-[2px] align-middle bg-[#2dd4bf]"
        />
      )}
      {isTyping && (
        <span className="mt-1.5 block font-mono text-[11px] uppercase tracking-[0.16em] text-[#64748b]">
          Click or Enter to finish transcript
        </span>
      )}
    </div>
  );
}

export function InterrogationView({
  witnesses,
  evidence,
  activeWitnessId,
  onSelectWitness,
  history,
  unlockedQuestions = [],
  isAsking,
  retryTokens,
  isLocked,
  onAskQuestion,
  onRetryQuestion,
  onBack,
}: InterrogationViewProps) {
  const [question, setQuestion] = useState('');
  const [selectedEvidenceId, setSelectedEvidenceId] = useState<EvidenceId | ''>('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<'ask' | 'confront' | 'press'>('ask');
  const [voiceState, setVoiceState] = useState<VoiceRecognitionState>(() =>
    isSpeechRecognitionSupported() ? 'idle' : 'unsupported',
  );
  const [voiceStatusText, setVoiceStatusText] = useState<string>('');
  const [autoSpeak, setAutoSpeak] = useState<boolean>(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [typingMsgId, setTypingMsgId] = useState<string | null>(null);
  const seenMsgIdsRef = useRef<Set<string>>(new Set());
  const voiceControllerRef = useRef<VoiceSessionController | null>(null);
  const lastSpokenIdRef = useRef<string | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const speechInputSupported = isSpeechRecognitionSupported();
  const speechOutputSupported = isSpeechSynthesisSupported();

  const activeWitness = witnesses.find((w) => w.id === activeWitnessId) ?? witnesses[0];
  const messages = history[activeWitness.id] ?? [];

  // Record initial historic messages so they render instantly without re-typing on witness switch
  useEffect(() => {
    const existing = history[activeWitness.id] ?? [];
    if (existing.length > 0 && seenMsgIdsRef.current.size === 0) {
      Object.values(history).forEach((list) => list.forEach((m) => seenMsgIdsRef.current.add(m.id)));
    }
  }, [activeWitness.id, history]);

  // Only animate the newest witness message if it arrived after mount
  useEffect(() => {
    const last = messages[messages.length - 1];
    if (last && last.sender === 'witness' && !seenMsgIdsRef.current.has(last.id)) {
      seenMsgIdsRef.current.add(last.id);
      setTypingMsgId(last.id);
    }
  }, [messages]);

  const presentedEvidenceIds = new Set(
    messages
      .filter((m) => m.sender === 'detective' && m.confrontedEvidenceId)
      .map((m) => m.confrontedEvidenceId as EvidenceId),
  );
  const selectedExhibit = selectedEvidenceId
    ? evidence.find((e) => e.id === selectedEvidenceId)
    : undefined;

  useEffect(() => {
    voiceControllerRef.current = createVoiceInputController({
      onStateChange: (nextState, message) => {
        setVoiceState(nextState);
        setVoiceStatusText(message ?? '');
      },
      onTranscript: (text) => {
        setQuestion(text);
      },
    });
    return () => {
      voiceControllerRef.current?.abort();
      stopWitnessSpeech();
    };
  }, []);

  useEffect(() => {
    voiceControllerRef.current?.abort();
    stopWitnessSpeech();
    setSpeakingMsgId(null);
    lastSpokenIdRef.current = null;
    setTypingMsgId(null);
  }, [activeWitness.id]);

  useEffect(() => {
    if (!autoSpeak || !speechOutputSupported) return;
    const lastMsg = messages[messages.length - 1];
    if (!lastMsg || lastMsg.sender !== 'witness' || lastMsg.id === lastSpokenIdRef.current) return;
    lastSpokenIdRef.current = lastMsg.id;
    speakWitnessReply({
      messageId: lastMsg.id,
      witnessId: activeWitness.id,
      text: lastMsg.text,
      onStart: () => setSpeakingMsgId(lastMsg.id),
      onEnd: () => setSpeakingMsgId((cur) => (cur === lastMsg.id ? null : cur)),
    });
  }, [messages, autoSpeak, speechOutputSupported, activeWitness.id]);

  const handleToggleVoiceInput = () => {
    if (!speechInputSupported) {
      setVoiceState('unsupported');
      setVoiceStatusText('Voice input is not supported in this browser. Type your question below.');
      return;
    }
    if (voiceState === 'listening') {
      voiceControllerRef.current?.stop();
    } else {
      stopWitnessSpeech();
      setSpeakingMsgId(null);
      voiceControllerRef.current?.start();
    }
  };

  const handleSpeakMessage = (msg: InterrogationMessage) => {
    if (!speechOutputSupported) return;
    if (speakingMsgId === msg.id) {
      stopWitnessSpeech();
      setSpeakingMsgId(null);
      return;
    }
    speakWitnessReply({
      messageId: msg.id,
      witnessId: activeWitness.id,
      text: msg.text,
      onStart: () => setSpeakingMsgId(msg.id),
      onEnd: () => setSpeakingMsgId((cur) => (cur === msg.id ? null : cur)),
    });
  };

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'nearest' });
  }, [messages.length, isAsking]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = question.trim();
    const fallbackConfront = selectedExhibit
      ? `Can you explain ${selectedExhibit.catalogCode} (${selectedExhibit.name})?`
      : '';
    const finalQuestion = trimmed.length >= 3 ? trimmed : fallbackConfront;
    if (!finalQuestion || isAsking) return;
    setPendingAction(selectedExhibit ? 'confront' : 'ask');
    audioEngine.playSfx(selectedExhibit ? 'evidence' : 'click');
    const ok = await onAskQuestion(
      activeWitness.id,
      finalQuestion,
      selectedEvidenceId || undefined,
    );
    if (ok) {
      setQuestion('');
      setSelectedEvidenceId('');
      setPickerOpen(false);
    }
  };

  const handleSuggested = async (prompt: string) => {
    if (isAsking) return;
    setPendingAction(selectedEvidenceId ? 'confront' : 'ask');
    audioEngine.playSfx('click');
    const ok = await onAskQuestion(activeWitness.id, prompt, selectedEvidenceId || undefined);
    if (ok) {
      setQuestion('');
      setSelectedEvidenceId('');
      setPickerOpen(false);
    }
  };

  const handlePressWitness = async () => {
    const trimmed = question.trim();
    const fallbackPrompt = selectedExhibit
      ? `Explain what ${selectedExhibit.catalogCode} (${selectedExhibit.name}) proves about your account!`
      : activeWitness.suggestedQuestions[0] ?? 'Tell me the exact facts you are hiding.';
    const targetQuestion = trimmed.length >= 3 ? trimmed : fallbackPrompt;
    if (isAsking || retryTokens <= 0 || isLocked) return;
    setPendingAction('press');
    audioEngine.playSfx('press');
    const ok = await onRetryQuestion(
      activeWitness.id,
      targetQuestion,
      selectedEvidenceId || undefined,
    );
    if (ok) {
      setQuestion('');
      setSelectedEvidenceId('');
      setPickerOpen(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-7 sm:px-6 lg:px-8 animate-fade-in">
      <div className="flex flex-col gap-4 border-b border-[var(--color-rule)] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.14em] text-[#5eead4] hover:text-[#f1f5f9] cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Investigation Workspace</span>
          </button>
          <h1 className="fluid-page-title mt-2 font-serif font-semibold text-[#f1f5f9]">
            Witness Interrogation
          </h1>
          <p className="mt-1 text-sm text-[#a3b3c9]">
            Ask freeform questions, confront witnesses with physical exhibits, or press under scrutiny.
          </p>
        </div>

        {/* Witness Selector Tabs */}
        <div
          className="flex flex-wrap gap-1 rounded-sm border border-[var(--color-rule)] bg-[#060a12] p-1"
          role="tablist"
          aria-label="Select witness"
        >
          {witnesses.map((w) => {
            const active = w.id === activeWitness.id;
            const shortLabel =
              w.name.split(' ')[0] === 'Inspector'
                ? 'Inspector Rao'
                : w.name.split(' ')[0] === 'Captain'
                  ? 'Capt. Nair'
                  : w.name.split(' ')[0] === 'Dr.'
                    ? `Dr. ${w.name.split(' ')[2] || w.name.split(' ')[1]}`
                    : w.name.split(' ')[0];
            return (
              <button
                key={w.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelectWitness(w.id)}
                className={`rounded-sm px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#e63956] text-[#f1f5f9]'
                    : 'text-[#a3b3c9] hover:bg-[#17233a] hover:text-[#f1f5f9]'
                }`}
              >
                {shortLabel}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-7 grid gap-7 lg:grid-cols-12 items-start">
        {/* Left: Witness Profile — capped on tablet (md:flex-row lg:flex-col) so portrait never balloons */}
        <aside className="registration-marks lg:col-span-4 border border-[var(--color-rule)] bg-[#10192b] flex flex-col md:flex-row lg:flex-col overflow-hidden">
          <div className="relative overflow-hidden bg-[#060a12] md:w-56 md:shrink-0 lg:w-full">
            <WitnessPortrait
              witness={activeWitness}
              className="aspect-[4/3] max-h-[300px] w-full object-cover object-top md:h-full md:max-h-[320px] lg:aspect-square lg:max-h-[340px] animate-witness-breath will-change-transform"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#10192b]/70 via-transparent to-transparent"
            />
          </div>

          <div className="flex-1 p-5 sm:p-6">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#f5b841]">
              {activeWitness.role}
            </p>
            <h2 className="mt-1 font-serif text-2xl font-semibold text-[#f1f5f9]">
              {activeWitness.name}
            </h2>
            <p className="mt-2.5 text-sm leading-relaxed text-[#a3b3c9]">
              {activeWitness.shortBio}
            </p>

            <dl className="mt-4 space-y-2.5 border-t border-[var(--color-rule)] pt-4 text-xs">
              <div>
                <dt className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">
                  Location During Event
                </dt>
                <dd className="mt-0.5 text-[#f1f5f9]">{activeWitness.locationDuringCrime}</dd>
              </div>
              <div>
                <dt className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">
                  Demeanor
                </dt>
                <dd className="mt-0.5 text-[#a3b3c9]">{activeWitness.demeanor}</dd>
              </div>
            </dl>

            <div className="mt-4 border-t border-[var(--color-rule)] pt-4">
              <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#2dd4bf]">
                Suggested Inquiries
              </p>
              <div className="mt-2.5 space-y-2">
                {unlockedQuestions
                  .filter((uq) => uq.witnessId === activeWitness.id)
                  .map((uq) => (
                    <button
                      key={`clue-${uq.question}`}
                      type="button"
                      disabled={isAsking}
                      onClick={() => handleSuggested(uq.question)}
                      className="w-full rounded-sm border border-[#f5b841]/55 bg-[#f5b841]/10 px-3 py-2 text-left text-xs leading-snug text-[#f1f5f9] hover:bg-[#f5b841]/18 disabled:opacity-50 cursor-pointer"
                    >
                      <span className="mb-0.5 block font-mono text-[11px] uppercase tracking-wider text-[#fcd37d]">
                        Unlocked via {uq.sourceClueTitle}
                      </span>
                      {uq.question}
                    </button>
                  ))}
                {activeWitness.suggestedQuestions.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={isAsking}
                    onClick={() => handleSuggested(prompt)}
                    className="w-full rounded-sm border border-[var(--color-rule)] bg-[#0a101d] px-3 py-2 text-left text-xs leading-snug text-[#e2e8f0] hover:border-[#2dd4bf]/55 hover:text-[#5eead4] disabled:opacity-50 cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </aside>

        {/* Right: Interrogation Transcript */}
        <section
          className="lg:col-span-8 flex min-h-[540px] flex-col border border-[var(--color-rule)] bg-[#10192b]"
          aria-label={`Interrogation transcript with ${activeWitness.name}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-rule)] bg-[#0a101d] px-5 py-3.5 text-xs">
            <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#f5b841]">
              Transcript · {activeWitness.name}
            </span>
            <div className="flex items-center gap-3">
              {speechOutputSupported && (
                <button
                  type="button"
                  onClick={() => {
                    if (autoSpeak) {
                      stopWitnessSpeech();
                      setSpeakingMsgId(null);
                    }
                    setAutoSpeak((prev) => !prev);
                  }}
                  aria-pressed={autoSpeak}
                  className={`inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 font-mono text-[11px] uppercase tracking-wider cursor-pointer ${
                    autoSpeak
                      ? 'border-[#2dd4bf]/70 bg-[#2dd4bf]/15 text-[#5eead4]'
                      : 'border-[var(--color-rule)] text-[#64748b] hover:text-[#5eead4]'
                  }`}
                >
                  {autoSpeak ? (
                    <Volume2 className="h-3 w-3" aria-hidden="true" />
                  ) : (
                    <VolumeX className="h-3 w-3" aria-hidden="true" />
                  )}
                  <span>{autoSpeak ? 'Auto-Speak On' : 'Auto-Speak'}</span>
                </button>
              )}
              <span className="font-mono text-[#64748b] tabular-nums">
                {(() => {
                  const count = messages.filter((m) => m.sender === 'detective').length;
                  return `${count} ${count === 1 ? 'exchange' : 'exchanges'} logged`;
                })()}
              </span>
            </div>
          </div>

          <div className="flex-1 space-y-5 overflow-y-auto p-5 sm:p-6 max-h-[520px]">
            {messages.length === 0 ? (
              <div className="flex h-full min-h-[260px] flex-col items-center justify-center text-center">
                <p className="font-serif text-2xl italic text-[#fcd37d]">
                  {activeWitness.name} is seated across the desk.
                </p>
                <p className="mt-2 max-w-md text-sm text-[#a3b3c9]">
                  Ask a direct question, click <span className="text-[#f1f5f9]">Present Exhibit</span>{' '}
                  to confront them with physical proof, or spend a Retry token to press harder.
                </p>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={msg.sender === 'detective' ? 'pl-6 sm:pl-16' : 'pr-4 sm:pr-12'}
                >
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#64748b]">
                    <span
                      className={
                        msg.sender === 'detective'
                          ? 'font-medium text-[#fcd37d]'
                          : 'font-medium text-[#5eead4]'
                      }
                    >
                      {msg.sender === 'detective' ? 'You (Detective)' : activeWitness.name}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{msg.timestamp}</span>
                    {msg.confrontedEvidenceLabel && msg.sender === 'detective' && (
                      <span className="border border-[#f5b841]/55 bg-[#f5b841]/12 px-1.5 py-0.5 font-mono text-[11px] text-[#fcd37d]">
                        CITATION: {msg.confrontedEvidenceLabel.split('—')[0].trim()}
                      </span>
                    )}
                    {msg.pressured && (
                      <span className="border border-[#e63956]/60 bg-[#e63956]/12 px-1.5 py-0.5 font-mono text-[11px] text-[#f4516c]">
                        PRESSED
                      </span>
                    )}
                    {msg.sender === 'witness' && speechOutputSupported && (
                      <button
                        type="button"
                        onClick={() => handleSpeakMessage(msg)}
                        aria-label={
                          speakingMsgId === msg.id ? 'Stop witness voice' : 'Play witness voice'
                        }
                        className="ml-auto inline-flex items-center gap-1 rounded-sm border border-[var(--color-rule)] bg-[#0a101d] px-2 py-0.5 font-mono text-[11px] text-[#5eead4] hover:border-[#2dd4bf]/60 cursor-pointer"
                      >
                        {speakingMsgId === msg.id ? (
                          <>
                            <VolumeX className="h-3 w-3" aria-hidden="true" />
                            <span>Stop</span>
                          </>
                        ) : (
                          <>
                            <Volume2 className="h-3 w-3" aria-hidden="true" />
                            <span>Listen</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>

                  {msg.sender === 'detective' ? (
                    <div
                      className={`mt-1.5 border-l-2 px-4 py-3 text-sm leading-relaxed ${
                        msg.confrontedEvidenceLabel
                          ? 'border-[#f5b841] bg-[#f5b841]/10 text-[#f1f5f9]'
                          : msg.pressured
                            ? 'border-[#e63956] bg-[#e63956]/12 text-[#f1f5f9]'
                            : 'border-[var(--color-rule-strong)] bg-[#0a101d] text-[#f1f5f9]'
                      }`}
                    >
                      {msg.text}
                    </div>
                  ) : (
                    <TypewriterReply text={msg.text} animate={typingMsgId === msg.id} />
                  )}
                </div>
              ))
            )}

            {isAsking && (
              <div className="flex items-center gap-2.5 text-sm text-[#2dd4bf]">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>
                  {pendingAction === 'press'
                    ? `${activeWitness.name} pauses under your scrutiny…`
                    : pendingAction === 'confront'
                      ? `${activeWitness.name} is examining the exhibit you presented…`
                      : `${activeWitness.name} is weighing your question…`}
                </span>
              </div>
            )}
            <div ref={transcriptEndRef} />
          </div>

          <form
            onSubmit={handleSubmit}
            className="border-t border-[var(--color-rule)] bg-[#0a101d] p-4 sm:p-5 space-y-3"
          >
            {pickerOpen && (
              <div className="border border-[#f5b841]/45 bg-[#10192b] p-3 animate-fade-in">
                <div className="mb-2 flex items-center justify-between text-[11px] text-[#f5b841]">
                  <span className="font-mono uppercase tracking-wider">
                    Present Exhibit During Question
                  </span>
                  <button
                    type="button"
                    onClick={() => setPickerOpen(false)}
                    className="text-[#a3b3c9] hover:text-[#f1f5f9] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {evidence.map((ev) => {
                    const active = selectedEvidenceId === ev.id;
                    const alreadyShown = presentedEvidenceIds.has(ev.id);
                    return (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => {
                          setSelectedEvidenceId(active ? '' : ev.id);
                          setPickerOpen(false);
                        }}
                        className={`flex items-center gap-2 rounded-sm border px-2.5 py-2 text-left text-xs cursor-pointer ${
                          active
                            ? 'border-[#f5b841] bg-[#f5b841]/15 text-[#f1f5f9]'
                            : 'border-[var(--color-rule)] bg-[#0a101d] text-[#a3b3c9] hover:border-[#f5b841]/50 hover:text-[#f1f5f9]'
                        }`}
                      >
                        <span className="shrink-0 font-mono text-[11px] text-[#fcd37d]">
                          {ev.catalogCode}
                        </span>
                        <span className="flex-1 truncate">{ev.name}</span>
                        {alreadyShown && (
                          <span className="shrink-0 font-mono text-[11px] uppercase tracking-wider text-[#64748b]">
                            Shown
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {selectedExhibit && (
              <div className="flex items-center justify-between gap-2 border-l-2 border-[#f5b841] bg-[#f5b841]/12 px-3.5 py-2 text-xs text-[#fef3c7]">
                <span className="inline-flex items-center gap-2">
                  <FileSearch className="h-3.5 w-3.5 shrink-0 text-[#f5b841]" aria-hidden="true" />
                  <span>
                    Confronting with{' '}
                    <span className="font-mono text-[#fcd37d]">{selectedExhibit.catalogCode}</span> —{' '}
                    {selectedExhibit.name}
                  </span>
                </span>
                <button
                  type="button"
                  aria-label="Remove confronted exhibit"
                  onClick={() => setSelectedEvidenceId('')}
                  className="text-[#a3b3c9] hover:text-[#f1f5f9] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <label htmlFor="interrogation-input" className="sr-only">
              Ask {activeWitness.name} a question
            </label>
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <button
                type="button"
                disabled={isAsking}
                onClick={() => setPickerOpen((o) => !o)}
                className={`inline-flex items-center justify-center gap-1.5 rounded-sm border px-3.5 py-3 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  selectedExhibit || pickerOpen
                    ? 'border-[#f5b841] bg-[#f5b841]/14 text-[#fcd37d]'
                    : 'border-[var(--color-rule)] bg-[#10192b] text-[#f1f5f9] hover:border-[#f5b841]/55'
                }`}
              >
                <FileSearch className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Present Exhibit</span>
              </button>

              <button
                type="button"
                disabled={isAsking}
                onClick={handleToggleVoiceInput}
                aria-label={
                  !speechInputSupported
                    ? 'Voice input unavailable in this browser'
                    : voiceState === 'listening'
                      ? 'Stop voice recording'
                      : 'Speak question using microphone'
                }
                aria-pressed={voiceState === 'listening'}
                title={
                  !speechInputSupported
                    ? 'Voice input unsupported in this browser — type below'
                    : voiceState === 'listening'
                      ? 'Stop listening'
                      : 'Speak your question (editable before sending)'
                }
                className={`inline-flex items-center justify-center gap-1.5 rounded-sm border px-3 py-3 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  voiceState === 'listening'
                    ? 'border-[#f4516c] bg-[#e63956]/20 text-[#f1f5f9] animate-pulse'
                    : voiceState === 'unsupported'
                      ? 'border-[var(--color-rule)] bg-[#060a12] text-[#64748b]'
                      : 'border-[var(--color-rule)] bg-[#10192b] text-[#5eead4] hover:border-[#2dd4bf]/60'
                }`}
              >
                {voiceState === 'listening' ? (
                  <MicOff className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span className="hidden xl:inline">
                  {voiceState === 'listening' ? 'Stop' : 'Speak'}
                </span>
              </button>

              <input
                id="interrogation-input"
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                maxLength={320}
                disabled={isAsking}
                placeholder={
                  selectedExhibit
                    ? `Ask about ${selectedExhibit.catalogCode}…`
                    : `Question ${activeWitness.name.split(' ')[0]}…`
                }
                className="min-w-0 flex-1 rounded-sm border border-[var(--color-rule)] bg-[#060a12] px-3.5 py-3 text-sm text-[#f1f5f9] placeholder:text-[#64748b] focus:border-[#2dd4bf] disabled:opacity-60"
              />

              <button
                type="submit"
                disabled={isAsking || (!selectedExhibit && question.trim().length < 3)}
                className="inline-flex items-center justify-center gap-2 rounded-sm bg-[#e63956] px-5 py-3 text-xs font-semibold uppercase tracking-wider text-[#f1f5f9] hover:bg-[#f4516c] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Ask</span>
              </button>

              <button
                type="button"
                disabled={isAsking || retryTokens <= 0 || isLocked}
                onClick={handlePressWitness}
                title="Spend 1 Interrogation Retry token to press witness under scrutiny"
                className="inline-flex items-center justify-center gap-1.5 rounded-sm border border-[#f5b841]/55 bg-[#f5b841]/10 px-4 py-3 text-xs font-medium text-[#fcd37d] hover:bg-[#f5b841]/18 disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Press ({retryTokens})</span>
              </button>
            </div>
            {voiceStatusText && (
              <p
                role="status"
                aria-live="polite"
                className={`border px-3 py-1.5 text-[11px] ${
                  voiceState === 'error'
                    ? 'border-[#e63956]/60 bg-[#e63956]/12 text-[#fecdd3]'
                    : voiceState === 'listening'
                      ? 'border-[#f5b841]/60 bg-[#f5b841]/12 text-[#fcd37d]'
                      : voiceState === 'success'
                        ? 'border-[#2dd4bf]/60 bg-[#2dd4bf]/12 text-[#5eead4]'
                        : 'border-[var(--color-rule)] bg-[#10192b] text-[#a3b3c9]'
                }`}
              >
                {voiceStatusText}
              </p>
            )}
            <p className="text-[11px] text-[#64748b]">
              Witnesses respond strictly within their own knowledge. Present exhibits to test contradictions, speak via optional mic input, or press for heightened scrutiny.
            </p>
          </form>
        </section>
      </div>
    </div>
  );
}
