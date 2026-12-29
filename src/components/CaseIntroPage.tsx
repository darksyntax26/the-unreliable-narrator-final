import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  FastForward,
  Mic,
  MicOff,
  Pause,
  Play,
  RotateCcw,
  Volume2,
} from 'lucide-react';
import { getLevelCinematic } from '../data/caseIntros';
import { audioEngine } from '../lib/audio';
import type { PublicCaseInfo } from '../types/game';
import { AudioControls } from './AudioControls';
import { SafeImage } from './SafeImage';

interface CaseIntroPageProps {
  caseInfo: PublicCaseInfo;
  voiceOverEnabled: boolean;
  reducedMotionOverride: boolean;
  onToggleVoiceOver: (next: boolean) => void;
  onStartCase: () => void;
  onBackToHq?: () => void;
}

export function CaseIntroPage({
  caseInfo,
  voiceOverEnabled,
  reducedMotionOverride,
  onToggleVoiceOver,
  onStartCase,
  onBackToHq,
}: CaseIntroPageProps) {
  const cinematic = getLevelCinematic(caseInfo.caseId);
  const systemReducedMotion =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const reducedMotion = reducedMotionOverride || systemReducedMotion;

  // 0..2 = 3 cinematic beats, 3 = final briefing reveal & ENTER INVESTIGATION stage
  const [step, setStep] = useState<number>(reducedMotion ? 3 : 0);
  const [paused, setPaused] = useState<boolean>(reducedMotion);
  const [audioEngaged, setAudioEngaged] = useState<boolean>(false);

  const activeBeat = step < 3 ? cinematic.beats[step] : cinematic.beats[2];

  // Start distinct level soundscape on mount ONLY if user already unlocked audio, and stop on unmount
  useEffect(() => {
    if (audioEngaged) {
      audioEngine.startCaseSoundscape(cinematic.soundscape);
    }
    return () => {
      audioEngine.stopCaseSoundscape();
      audioEngine.stopNarration();
    };
  }, [audioEngaged, cinematic.soundscape]);

  // Narrator voice-over for active beat (after audio engaged)
  useEffect(() => {
    if (!audioEngaged || !voiceOverEnabled || paused) {
      audioEngine.stopNarration();
      return;
    }
    if (step < 3) {
      audioEngine.speakNarration(cinematic.beats[step].narration, true);
    } else {
      audioEngine.speakNarration(caseInfo.introNote, true);
    }
  }, [step, audioEngaged, voiceOverEnabled, paused, cinematic.beats, caseInfo.introNote]);

  // Gentle auto-advance across beats 0→1→2→3
  useEffect(() => {
    if (paused || reducedMotion || step >= 3) return;
    const timer = window.setTimeout(() => {
      setStep((s) => Math.min(3, s + 1));
    }, cinematic.beats[step].durationMs);
    return () => window.clearTimeout(timer);
  }, [step, paused, reducedMotion, cinematic.beats]);

  // Keyboard accessibility
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Escape') {
        handleSkipToReveal();
      } else if (e.key === ' ') {
        e.preventDefault();
        setPaused((p) => !p);
      } else if (e.key === 'Enter') {
        if (step >= 3) {
          handleEnter();
        } else {
          setStep((s) => Math.min(3, s + 1));
        }
      } else if (e.key.toLowerCase() === 'r') {
        handleReplay();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleEnableSound = () => {
    audioEngine.unlockAndStartAmbience();
    audioEngine.setMuted(false);
    audioEngine.startCaseSoundscape(cinematic.soundscape);
    setAudioEngaged(true);
  };

  const handleSkipToReveal = () => {
    audioEngine.stopNarration();
    setPaused(true);
    setStep(3);
  };

  const handleReplay = () => {
    audioEngine.stopNarration();
    setPaused(false);
    setStep(0);
    if (audioEngaged) {
      audioEngine.startCaseSoundscape(cinematic.soundscape);
      audioEngine.playSfx('open');
    }
  };

  const handleEnter = () => {
    audioEngine.stopNarration();
    audioEngine.stopCaseSoundscape();
    audioEngine.playSfx('door');
    onStartCase();
  };

  const currentImage =
    activeBeat.imageKey === 'interior'
      ? cinematic.interiorImage
      : activeBeat.imageKey === 'detail'
        ? cinematic.detailImage
        : cinematic.establishingImage;

  const progressPct = ((Math.min(step, 3) + 1) / 4) * 100;

  return (
    <div className="relative flex min-h-[calc(100svh-4rem)] flex-col justify-between overflow-hidden bg-[#060a12] text-[#f1f5f9] select-none">
      {/* Full-Bleed Unique Atmospheric Photography */}
      <div className="absolute inset-0">
        <SafeImage
          key={`${caseInfo.caseId}-${activeBeat.id}`}
          src={currentImage}
          alt={`${caseInfo.caseTitle} — ${caseInfo.location}`}
          fallbackLabel={caseInfo.caseTitle}
          className={`h-full w-full object-cover object-center transition-all duration-[1200ms] ${
            !reducedMotion && !paused ? activeBeat.motion : ''
          } ${step === 3 ? 'brightness-[0.36] scale-[1.03]' : 'brightness-[0.68]'}`}
        />
        {/* Level-specific color grade + deep obsidian vignette */}
        <div className="absolute inset-0" style={{ background: cinematic.gradeOverlay }} />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_46%,transparent_20%,rgba(6,10,18,0.92)_88%)]" />
        <div className="film-grain pointer-events-none absolute inset-0 opacity-[0.04]" />
      </div>

      {/* Top Level-Intro Cinema Controls */}
      <header className="relative z-20 mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center gap-2">
          {onBackToHq && (
            <button
              type="button"
              onClick={() => {
                audioEngine.stopNarration();
                audioEngine.stopCaseSoundscape();
                onBackToHq();
              }}
              className="inline-flex items-center gap-1.5 border border-[var(--color-rule)] bg-[#0a101d]/85 px-3 py-2 text-xs text-[#f1f5f9] hover:border-[#2dd4bf]/65 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Headquarters</span>
              <span className="sm:hidden">HQ</span>
            </button>
          )}
          <AudioControls compact />
          {!audioEngaged && (
            <button
              type="button"
              onClick={handleEnableSound}
              className="inline-flex items-center gap-1.5 border border-[var(--color-rule)] bg-[#0a101d]/85 px-3 py-2 text-[11px] text-[#fcd37d] hover:border-[#f5b841]/65 cursor-pointer"
            >
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Enable Soundscape</span>
              <span className="sm:hidden">Sound</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onToggleVoiceOver(!voiceOverEnabled)}
            aria-label={voiceOverEnabled ? 'Disable narration voice' : 'Enable narration voice'}
            className="inline-flex h-9 w-9 items-center justify-center border border-[var(--color-rule)] bg-[#0a101d]/85 text-[#5eead4] hover:border-[#2dd4bf]/65 cursor-pointer"
          >
            {voiceOverEnabled ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5 opacity-60" />}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <span
            className="hidden md:inline border archival-rule bg-[#060a12]/75 px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.14em]"
            style={{ color: cinematic.accentColor }}
          >
            {cinematic.soundscapeLabel}
          </span>
          {step < 3 ? (
            <>
              <button
                type="button"
                onClick={() => setPaused((p) => !p)}
                aria-label={paused ? 'Resume' : 'Pause'}
                className="inline-flex h-9 w-9 items-center justify-center border archival-rule bg-[#060a12]/80 text-[#e0d6c7] hover:border-[#f5b841]/65 cursor-pointer"
              >
                {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={handleSkipToReveal}
                className="inline-flex items-center gap-1.5 border archival-rule bg-[#060a12]/84 px-3.5 py-2 text-xs text-[#e0d6c7] hover:border-[#f5b841]/65 hover:text-[#fcd37d] cursor-pointer"
              >
                <FastForward className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Skip Intro</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={handleReplay}
              className="inline-flex items-center gap-1.5 border archival-rule bg-[#060a12]/84 px-3.5 py-2 text-xs text-[#e0d6c7] hover:border-[#f5b841]/65 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Replay Intro</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Stage: tightened vertical rhythm so scrubber stays above fold at 1015×1077 */}
      <main className="relative z-20 mx-auto w-full max-w-6xl px-4 py-4 sm:px-6 lg:px-8">
        {step < 3 ? (
          <div key={activeBeat.id} className="mx-auto max-w-3xl text-center animate-fade-in">
            <p
              className="relative inline-block overflow-hidden font-mono text-[11px] uppercase tracking-[0.15em]"
              style={{ color: cinematic.accentColor }}
            >
              LEVEL 0{caseInfo.levelNumber} · CASE {caseInfo.caseNumber} · {activeBeat.kicker}
              {!reducedMotion && (
                <span
                  key={`c-rbar-${activeBeat.id}`}
                  aria-hidden="true"
                  className="redaction-bar-reveal absolute inset-0 bg-[#060a12]"
                />
              )}
            </p>
            <h1 className="mt-3 font-serif text-[clamp(2.2rem,5vw,4rem)] font-semibold leading-[1.06] text-[#f1f5f9]">
              {caseInfo.caseTitle}
            </h1>
            <p className="mx-auto mt-4 max-w-2xl font-serif text-[clamp(1.25rem,2.4vw,1.9rem)] italic leading-[1.35] text-[#f1f5f9] text-balance">
              “{activeBeat.narration}”
            </p>
            <p className="mt-4 font-mono text-[11px] tracking-[0.14em] text-[#a3b3c9]">
              VISUAL NOTE · {activeBeat.visualHint}
            </p>
            <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setStep((s) => Math.min(3, s + 1))}
                className="inline-flex items-center gap-2 border border-[var(--color-rule-strong)] bg-[#0a101d]/85 px-6 py-2.5 text-xs uppercase tracking-[0.12em] text-[#f1f5f9] hover:border-[#2dd4bf] cursor-pointer"
              >
                <span>{step === 2 ? 'Reveal Dossier' : 'Next Scene'}</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={handleEnter}
                className="inline-flex items-center gap-2 bg-[#e63956] px-6 py-2.5 text-xs font-semibold uppercase tracking-[0.12em] text-[#f1f5f9] hover:bg-[#f4516c] cursor-pointer"
              >
                <span>Enter Investigation</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-12 items-end animate-fade-in">
            {/* Left: Title, Location, Tagline, Visual Hints */}
            <div className="lg:col-span-7 space-y-3.5">
              <p
                className="font-mono text-xs uppercase tracking-[0.15em] tabular-nums"
                style={{ color: cinematic.accentColor }}
              >
                LEVEL 0{caseInfo.levelNumber} · {caseInfo.difficulty.toUpperCase()} · CASE {caseInfo.caseNumber} · {caseInfo.date}
              </p>
              <h1 className="font-serif text-[clamp(2.4rem,5vw,4.2rem)] font-semibold leading-[1.03] text-[#f1f5f9]">
                {caseInfo.caseTitle}
              </h1>
              <p className="text-sm text-[#a3b3c9]">{caseInfo.location}</p>
              <p className="max-w-xl font-serif text-lg sm:text-xl italic leading-relaxed text-[#f1f5f9]">
                “{caseInfo.introNote}”
              </p>

              {/* Spoiler-Free Visual Hints */}
              <div className="pt-1">
                <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">
                  Watch Closely For
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {cinematic.visualClues.map((clue) => (
                    <span
                      key={clue}
                      className="border border-[var(--color-rule)] bg-[#10192b]/90 px-2.5 py-1 text-xs text-[#f1f5f9]"
                    >
                      {clue}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            {/* Right: Central Subject Dossier & Enter Investigation CTA */}
            <aside className="lg:col-span-5 space-y-3.5">
              <div className="registration-marks border border-[var(--color-rule-strong)] bg-[#10192b]/95 p-5">
                <p
                  className="font-mono text-[11px] uppercase tracking-[0.14em]"
                  style={{ color: cinematic.accentColor }}
                >
                  {cinematic.subjectRoleLabel}
                </p>
                <h2 className="mt-1 font-serif text-2xl sm:text-3xl font-semibold text-[#f1f5f9]">
                  {caseInfo.victim.name}
                </h2>
                <p className="mt-0.5 text-xs text-[#a3b3c9]">
                  {caseInfo.victim.occupation} · Age {caseInfo.victim.age}
                </p>

                <dl className="mt-3 space-y-2 border-t border-[var(--color-rule)] pt-3 text-xs">
                  <div>
                    <dt className="text-[#64748b]">Key Time</dt>
                    <dd className="mt-0.5 font-mono text-[#fcd37d] tabular-nums">
                      {caseInfo.victim.timeOfDeathLabel}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#64748b]">Preliminary Note</dt>
                    <dd className="mt-0.5 leading-relaxed text-[#f1f5f9]">
                      {caseInfo.victim.causeSummary}
                    </dd>
                  </div>
                </dl>
              </div>

              <button
                type="button"
                onClick={handleEnter}
                className="flex w-full items-center justify-center gap-2.5 bg-[#e63956] px-6 py-3.5 text-xs font-semibold uppercase tracking-[0.14em] text-[#f1f5f9] hover:bg-[#f4516c] cursor-pointer shadow-lg"
              >
                <span>Enter Investigation</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </aside>
          </div>
        )}
      </main>

      {/* Bottom Scene Scrubber */}
      <footer className="relative z-20 mx-auto w-full max-w-6xl px-4 pb-4 pt-2 sm:px-6 lg:px-8">
        <div className="h-[2px] w-full bg-[#f1f5f9]/15">
          <div
            className="h-full transition-all duration-500"
            style={{ width: `${progressPct}%`, backgroundColor: cinematic.accentColor }}
          />
        </div>
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3 font-mono text-[11px] uppercase tracking-[0.14em] text-[#a3b3c9]">
          <div className="flex items-center gap-3">
            {['01 Establishing', '02 Interior', '03 Clues', '04 Dossier'].map((lbl, idx) => (
              <button
                key={lbl}
                type="button"
                onClick={() => {
                  setPaused(idx === 3);
                  setStep(idx);
                }}
                className={`cursor-pointer ${
                  idx === step
                    ? 'text-[#f1f5f9] border-b border-[#f5b841] pb-0.5'
                    : 'text-[#64748b] hover:text-[#f1f5f9]'
                }`}
              >
                <span className="hidden sm:inline">{lbl}</span>
                <span className="sm:hidden">0{idx + 1}</span>
              </button>
            ))}
          </div>
          <span className="hidden md:inline text-[#64748b]">
            ENTER Advance · SPACE Pause · ESC Skip · R Replay
          </span>
        </div>
      </footer>
    </div>
  );
}
