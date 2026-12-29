import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  FastForward,
  Mic,
  MicOff,
  Phone,
  RotateCcw,
  Search,
  Volume2,
} from 'lucide-react';
import { ASSETS } from '../lib/assets';
import { audioEngine } from '../lib/audio';
import { AudioControls } from './AudioControls';
import { SafeImage } from './SafeImage';

interface CinematicIntroProps {
  skipIntroOnReturn: boolean;
  voiceOverEnabled: boolean;
  reducedMotionOverride: boolean;
  onToggleSkipOnReturn: (next: boolean) => void;
  onToggleVoiceOver: (next: boolean) => void;
  onEnterHq: () => void;
  onSkip: () => void;
  onQuickStartV1: () => void;
}

type ChapterIndex = 0 | 1 | 2 | 3 | 4 | 5;

const CHAPTER_LABELS = ['The Call', 'The File', 'The Crime', 'The Slip', 'The Voice', 'Reveal'] as const;

const VOICE_LINES: Record<ChapterIndex, string> = {
  0: 'Detective... there is something wrong with this case.',
  1: 'Seven dossiers arrived before dawn. None of them match the physical room.',
  2: 'The study pendulum stopped cold behind the desk.',
  3: 'The rosewood wall clock stopped at 9:42 PM sharp.',
  4: 'I have told you everything you need to know.',
  5: 'What if the person telling you the story is the one deceiving you?',
};

export function CinematicIntro({
  skipIntroOnReturn,
  voiceOverEnabled,
  reducedMotionOverride,
  onToggleSkipOnReturn,
  onToggleVoiceOver,
  onEnterHq,
  onSkip,
  onQuickStartV1,
}: CinematicIntroProps) {
  const systemReducedMotion =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const reducedMotion = reducedMotionOverride || systemReducedMotion;

  const [chapter, setChapter] = useState<ChapterIndex>(reducedMotion ? 5 : 0);
  const [audioEngaged, setAudioEngaged] = useState(false);
  const [sealBroken, setSealBroken] = useState(false);
  const [clockInspected, setClockInspected] = useState(false);
  const [contradictionCaught, setContradictionCaught] = useState(false);
  const [autoAdvance, setAutoAdvance] = useState(!reducedMotion);

  useEffect(() => {
    if (reducedMotion) {
      setChapter(5);
      setAutoAdvance(false);
    }
  }, [reducedMotion]);

  useEffect(() => {
    if (!autoAdvance) return;
    if (chapter === 0) {
      const t = window.setTimeout(() => setChapter(1), 6500);
      return () => window.clearTimeout(t);
    }
    if (chapter === 4) {
      const t = window.setTimeout(() => setChapter(5), 5500);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [chapter, autoAdvance]);

  useEffect(() => {
    if (!audioEngaged) return;
    if (chapter === 0) {
      audioEngine.playSfx('phone');
    } else if (chapter === 2) {
      audioEngine.playSfx('tick');
    } else if (chapter === 4) {
      audioEngine.playSfx('door');
    } else if (chapter === 5) {
      audioEngine.playSfx('stamp');
    }
    if (voiceOverEnabled) {
      audioEngine.speakNarration(VOICE_LINES[chapter], true);
    } else {
      audioEngine.stopNarration();
    }
    return () => {
      audioEngine.stopNarration();
    };
  }, [chapter, audioEngaged, voiceOverEnabled]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Escape') {
        audioEngine.stopNarration();
        audioEngine.unlockAndStartAmbience();
        audioEngine.playSfx('click');
        onSkip();
      } else if (e.key.toLowerCase() === 'r') {
        handleReplay();
      } else if (e.key === 'Enter' && chapter < 5) {
        if (chapter === 1 && !sealBroken) {
          handleBreakSeal();
        } else if (chapter === 2 && !clockInspected) {
          handleInspectClock();
        } else if (chapter === 3 && !contradictionCaught) {
          handleCatchContradiction();
        } else {
          setChapter((c) => Math.min(5, c + 1) as ChapterIndex);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleEnableSound = () => {
    audioEngine.unlockAndStartAmbience();
    audioEngine.setMuted(false);
    setAudioEngaged(true);
    audioEngine.playSfx(chapter === 0 ? 'phone' : 'open');
  };

  const handleReplay = () => {
    audioEngine.stopNarration();
    setSealBroken(false);
    setClockInspected(false);
    setContradictionCaught(false);
    setAutoAdvance(!reducedMotion);
    setChapter(0);
    if (audioEngaged) audioEngine.playSfx('open');
  };

  const handleBreakSeal = () => {
    audioEngine.unlockAndStartAmbience();
    audioEngine.playSfx('paper');
    setSealBroken(true);
    window.setTimeout(() => setChapter(2), 1150);
  };

  const handleInspectClock = () => {
    audioEngine.unlockAndStartAmbience();
    audioEngine.playSfx('tick');
    setClockInspected(true);
    window.setTimeout(() => setChapter(3), 1400);
  };

  const handleCatchContradiction = () => {
    audioEngine.unlockAndStartAmbience();
    audioEngine.playSfx('evidence');
    setContradictionCaught(true);
    window.setTimeout(() => setChapter(4), 1600);
  };

  const handleEnterHq = () => {
    audioEngine.stopNarration();
    audioEngine.unlockAndStartAmbience();
    audioEngine.playSfx('open');
    onEnterHq();
  };

  const bgImage =
    chapter === 0
      ? ASSETS.introRotaryPhone
      : chapter === 1
        ? ASSETS.introSealedFile
        : chapter === 2 || chapter === 3
          ? ASSETS.evidenceClock
          : chapter === 4
            ? ASSETS.introNarratorSilhouette
            : ASSETS.hqArchiveHero;

  const progressPct = ((chapter + 1) / CHAPTER_LABELS.length) * 100;

  return (
    <div className="relative flex min-h-screen flex-col justify-between overflow-hidden bg-[#060a12] text-[#f1f5f9] select-none">
      {/* 35mm Film Backdrop */}
      <div className="absolute inset-0">
        <SafeImage
          key={chapter}
          src={bgImage}
          alt={CHAPTER_LABELS[chapter]}
          className={`h-full w-full object-cover object-center transition-all duration-1000 ${
            chapter === 3 && !reducedMotion
              ? 'scale-[1.18] brightness-[0.68] contrast-[1.08]'
              : !reducedMotion
                ? chapter === 4
                  ? 'animate-push-slow brightness-[0.76]'
                  : 'animate-ken-burns brightness-[0.72]'
                : 'brightness-[0.66]'
          }`}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#060a12] via-[#0a101d]/38 to-[#060a12]/82" />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_46%,transparent_16%,rgba(6,10,18,0.92)_86%)]" />
        <div className="film-grain pointer-events-none absolute inset-0 opacity-[0.04]" />
      </div>

      {/* Top Controls */}
      <header className="relative z-20 flex items-center justify-between gap-4 px-5 py-5 sm:px-8">
        <div className="flex items-center gap-2">
          <AudioControls compact />
          {!audioEngaged && (
            <button
              type="button"
              onClick={handleEnableSound}
              className="inline-flex items-center gap-1.5 border border-[var(--color-rule)] bg-[#0a101d]/85 px-3 py-2 text-[11px] tracking-wide text-[#fcd37d] hover:border-[#f5b841]/65 cursor-pointer"
            >
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Enable Sound</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onToggleVoiceOver(!voiceOverEnabled)}
            aria-label={voiceOverEnabled ? 'Disable narrator voice' : 'Enable narrator voice'}
            className="inline-flex h-9 w-9 items-center justify-center border border-[var(--color-rule)] bg-[#0a101d]/85 text-[#5eead4] hover:border-[#2dd4bf]/60 cursor-pointer"
          >
            {voiceOverEnabled ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5 opacity-60" />}
          </button>
          <button
            type="button"
            onClick={handleReplay}
            aria-label="Replay intro"
            className="inline-flex h-9 w-9 items-center justify-center border border-[var(--color-rule)] bg-[#0a101d]/85 text-[#f1f5f9] hover:border-[#2dd4bf]/60 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            audioEngine.stopNarration();
            audioEngine.unlockAndStartAmbience();
            audioEngine.playSfx('click');
            onSkip();
          }}
          className="inline-flex items-center gap-1.5 border border-[var(--color-rule)] bg-[#0a101d]/88 px-4 py-2 text-xs tracking-wide text-[#f1f5f9] hover:border-[#f5b841]/65 hover:text-[#fcd37d] cursor-pointer"
        >
          <FastForward className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Skip Intro</span>
        </button>
      </header>

      {/* Interactive Chapter Stage */}
      <main className="relative z-20 mx-auto flex w-full max-w-4xl flex-col items-center px-6 text-center">
        <p className="relative overflow-hidden font-mono text-[11px] uppercase tracking-[0.15em] text-[#f5b841]">
          0{chapter + 1} · {CHAPTER_LABELS[chapter].toUpperCase()}
          {!reducedMotion && (
            <span
              key={`rbar-${chapter}`}
              aria-hidden="true"
              className="redaction-bar-reveal absolute inset-0 bg-[#060a12]"
            />
          )}
        </p>

        {chapter === 0 && (
          <div key="ch0" className="mt-6 max-w-2xl animate-fade-in">
            <div className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-full border border-[#f5b841]/65 bg-[#10192b]/90 hotspot-pulse">
              <Phone className="h-5 w-5 text-[#fcd37d]" aria-hidden="true" />
            </div>
            <p className="font-serif text-[clamp(1.85rem,4vw,3.1rem)] italic leading-[1.24] text-[#f1f5f9] text-balance">
              “Detective… there’s something wrong with this case.”
            </p>
            <div className="mt-8 flex justify-center gap-3">
              <button
                type="button"
                onClick={() => {
                  audioEngine.unlockAndStartAmbience();
                  audioEngine.playSfx('open');
                  setChapter(1);
                }}
                className="inline-flex items-center gap-2 bg-[#e63956] px-6 py-3 text-xs font-semibold uppercase tracking-[0.12em] text-[#f1f5f9] hover:bg-[#f4516c] cursor-pointer"
              >
                <span>Answer &amp; Continue</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {chapter === 1 && (
          <div key="ch1" className="mt-6 max-w-xl animate-fade-in">
            <p className="font-serif text-[clamp(1.65rem,3.4vw,2.6rem)] italic leading-snug text-[#f1f5f9] text-balance">
              “Seven dossiers arrived before dawn. None of them match the physical room.”
            </p>
            <div className="mt-8 flex flex-col items-center gap-3">
              <button
                type="button"
                disabled={sealBroken}
                onClick={handleBreakSeal}
                className={`inline-flex items-center gap-2.5 border px-8 py-4 text-xs font-medium uppercase tracking-[0.14em] transition-all cursor-pointer ${
                  sealBroken
                    ? 'border-[#2dd4bf] bg-[#10192b] text-[#5eead4]'
                    : 'border-[#f4516c] bg-[#e63956] text-[#f1f5f9] hover:bg-[#f4516c] hotspot-pulse'
                }`}
              >
                {sealBroken ? (
                  <>
                    <Check className="h-4 w-4" aria-hidden="true" />
                    <span>Seal Broken — Opening File…</span>
                  </>
                ) : (
                  <span>Break Wax Seal &amp; Open File</span>
                )}
              </button>
            </div>
          </div>
        )}

        {chapter === 2 && (
          <div key="ch2" className="mt-6 max-w-xl animate-fade-in">
            <p className="font-serif text-[clamp(1.65rem,3.4vw,2.6rem)] italic leading-snug text-[#f1f5f9] text-balance">
              “The study pendulum stopped cold behind the desk.”
            </p>
            <div className="mt-8 flex justify-center">
              <button
                type="button"
                disabled={clockInspected}
                onClick={handleInspectClock}
                className={`inline-flex items-center gap-2.5 border px-7 py-3.5 text-xs font-medium uppercase tracking-[0.12em] cursor-pointer ${
                  clockInspected
                    ? 'border-[#2dd4bf] bg-[#10192b] text-[#5eead4]'
                    : 'border-[#f5b841] bg-[#0a101d]/85 text-[#f1f5f9] hover:bg-[#17233a]'
                }`}
              >
                {clockInspected ? (
                  <>
                    <Check className="h-4 w-4" aria-hidden="true" />
                    <span>Dial Read: 9:40 PM (Minute Hand on VIII)</span>
                  </>
                ) : (
                  <>
                    <Search className="h-4 w-4 text-[#f5b841]" aria-hidden="true" />
                    <span>Inspect Stopped Clock Hands</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {chapter === 3 && (
          <div key="ch3" className="mt-6 max-w-2xl animate-fade-in">
            <div className="border border-[var(--color-rule-strong)] bg-[#0a101d]/90 p-5 sm:p-6">
              <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#f5b841]">
                Official Narrator Transcript
              </p>
              <p className="mt-2 font-serif text-2xl sm:text-3xl italic text-[#f1f5f9]">
                “The rosewood wall clock stopped at{' '}
                <button
                  type="button"
                  disabled={contradictionCaught}
                  onClick={handleCatchContradiction}
                  className={`inline border-b-2 px-1 transition-colors cursor-pointer ${
                    contradictionCaught
                      ? 'border-[#f4516c] bg-[#e63956]/40 text-[#f1f5f9]'
                      : 'border-[#f5b841] text-[#fcd37d] hover:bg-[#e63956]/30'
                  }`}
                >
                  9:42 PM
                </button>{' '}
                sharp.”
              </p>
              <p className="mt-4 text-xs text-[#a3b3c9]">
                {contradictionCaught
                  ? 'Mismatch exposed — the dial in the glass reads 9:40 PM, not 9:42 PM.'
                  : 'Click the detail in the briefing that contradicts the clock face.'}
              </p>
            </div>
          </div>
        )}

        {chapter === 4 && (
          <div key="ch4" className="mt-6 max-w-2xl animate-fade-in">
            <p className="font-serif text-[clamp(1.85rem,4vw,3rem)] italic leading-relaxed text-[#f1f5f9] text-balance">
              “I’ve told you everything you need to know.”
            </p>
            <p className="mt-4 font-mono text-[11px] uppercase tracking-[0.15em] text-[#a89d8c]">
              Every shadow in this archive has a second voice.
            </p>
            <button
              type="button"
              onClick={() => setChapter(5)}
              className="mt-8 border archival-rule bg-[#060a12]/75 px-6 py-2.5 text-xs uppercase tracking-[0.12em] text-[#fcd37d] hover:border-[#f5b841] cursor-pointer"
            >
              Continue
            </button>
          </div>
        )}

        {chapter === 5 && (
          <div key="ch5" className="mt-4 animate-fade-in">
            <p className="mx-auto max-w-2xl font-mono text-[11px] uppercase tracking-[0.15em] text-[#fcd37d]">
              What if the person telling you the story is the one deceiving you?
            </p>
            <h1 className="mt-5 font-serif text-[clamp(2.9rem,6.8vw,5.6rem)] font-semibold leading-[1.02] tracking-tight text-[#f1f5f9] animate-title-rise">
              The Unreliable Narrator
            </h1>
            <p className="mx-auto mt-4 max-w-lg text-sm text-[#a3b3c9]">
              Seven investigations. Six statements per dossier. Three deliberate lies buried in every room.
            </p>
            <div className="mt-9 flex flex-col items-center justify-center gap-4 sm:flex-row">
              <button
                type="button"
                onClick={handleEnterHq}
                className="inline-flex items-center gap-2.5 bg-[#e63956] px-8 py-4 text-xs font-semibold uppercase tracking-[0.14em] text-[#f1f5f9] hover:bg-[#f4516c] cursor-pointer"
              >
                <span>Enter Headquarters</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => {
                  audioEngine.stopNarration();
                  audioEngine.unlockAndStartAmbience();
                  audioEngine.playSfx('click');
                  onQuickStartV1();
                }}
                className="border border-[#f5b841]/45 bg-[#0a101d]/82 px-6 py-4 text-xs uppercase tracking-[0.1em] text-[#fcd37d] hover:border-[#f5b841] cursor-pointer"
              >
                Open Case 0427 Directly
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Chapter Progress Bar & Preferences */}
      <footer className="relative z-20 px-5 pb-6 pt-4 sm:px-8">
        <div className="mx-auto max-w-5xl">
          <div className="relative h-[2px] w-full bg-[#f1f5f9]/15">
            <div
              className="h-full bg-[#f5b841] transition-all duration-500"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-[11px] text-[#a3b3c9]">
            <div className="flex flex-wrap items-center gap-1.5">
              {CHAPTER_LABELS.map((label, idx) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => {
                    setAutoAdvance(false);
                    setChapter(idx as ChapterIndex);
                  }}
                  className={`px-2 py-1 font-mono uppercase tracking-wider cursor-pointer ${
                    idx === chapter
                      ? 'border-b border-[#f5b841] text-[#fcd37d]'
                      : 'text-[#64748b] hover:text-[#f1f5f9]'
                  }`}
                >
                  0{idx + 1}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-5">
              <label className="inline-flex items-center gap-2 cursor-pointer hover:text-[#f1f5f9]">
                <input
                  type="checkbox"
                  checked={skipIntroOnReturn}
                  onChange={(e) => onToggleSkipOnReturn(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#f5b841]"
                />
                <span>Skip intro on return visits</span>
              </label>
              <span className="hidden md:inline font-mono text-[11px] tracking-[0.12em] text-[#64748b]">
                ENTER Advance · ESC Skip · R Replay
              </span>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
