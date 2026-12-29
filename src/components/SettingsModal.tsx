import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Film,
  Mic,
  MicOff,
  Music,
  Pause,
  Play,
  Settings,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { audioEngine, type AudioSettings } from '../lib/audio';
import { gsap, MOTION_DURATION, MOTION_EASE, useGSAP, useReducedMotion } from '../lib/motion';
import { SOUNDTRACK_TITLE, musicPlayer, type MusicSnapshot } from '../lib/music';
import { SquashToggle, VelocityVolumeSlider } from './ui';

interface SettingsModalProps {
  voiceOverEnabled: boolean;
  reducedMotionOverride: boolean;
  onToggleVoiceOver: (next: boolean) => void;
  onToggleReducedMotion: (next: boolean) => void;
  onReplayMainIntro: () => void;
  onClose: () => void;
}

export function SettingsModal({
  voiceOverEnabled,
  reducedMotionOverride,
  onToggleVoiceOver,
  onToggleReducedMotion,
  onReplayMainIntro,
  onClose,
}: SettingsModalProps) {
  const [audio, setAudio] = useState<AudioSettings>(() => audioEngine.getSettings());
  const [music, setMusic] = useState<MusicSnapshot>(() => musicPlayer.getSnapshot());
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const reduced = useReducedMotion(reducedMotionOverride);

  useEffect(() => musicPlayer.subscribe(setMusic), []);

  useGSAP(
    () => {
      if (reduced || !panelRef.current || !overlayRef.current) return;
      try {
        gsap.fromTo(
          overlayRef.current,
          { opacity: 0 },
          { opacity: 1, duration: MOTION_DURATION.micro, ease: MOTION_EASE.micro },
        );
        gsap.fromTo(
          panelRef.current,
          { opacity: 0, y: 12, scale: 0.97 },
          { opacity: 1, y: 0, scale: 1, duration: MOTION_DURATION.panel, ease: MOTION_EASE.panel },
        );
      } catch {
        // fail open
      }
    },
    { scope: overlayRef },
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleMuteToggle = () => {
    const nextMuted = !audio.muted;
    if (!nextMuted) audioEngine.unlockAndStartAmbience();
    setAudio(audioEngine.setMuted(nextMuted));
  };

  const handleVolume = (value: number) => {
    audioEngine.unlockAndStartAmbience();
    const updated = audioEngine.setVolume(value);
    setAudio(updated);
    if (value > 0 && updated.muted) {
      setAudio(audioEngine.setMuted(false));
    }
  };

  return createPortal(
    <div
      ref={overlayRef}
      onClick={(e) => {
        if (e.target === overlayRef.current) onClose();
      }}
      className="fixed inset-0 z-[95] flex items-center justify-center bg-[#060a12]/88 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div
        ref={panelRef}
        className="registration-marks w-full max-w-md max-h-[90vh] overflow-y-auto border border-[var(--color-rule-strong)] bg-[#10192b] p-6 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[var(--color-rule)] pb-4">
          <div className="flex items-center gap-2.5">
            <Settings className="h-4 w-4 text-[#2dd4bf]" aria-hidden="true" />
            <div>
              <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-[#64748b]">
                Desk Controls
              </p>
              <h2
                id="settings-modal-title"
                className="font-serif text-2xl font-semibold text-[#f1f5f9] leading-tight"
              >
                Settings &amp; Accessibility
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="rounded-sm p-1.5 text-[#a3b3c9] hover:bg-[#1f2f4c] hover:text-[#f1f5f9] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 space-y-5 text-sm">
          {/* Background Soundtrack */}
          <div className="space-y-1 border-b border-[var(--color-rule)] pb-4">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.14em] text-[#2dd4bf]">
                  <Music className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Soundtrack</span>
                </span>
                <p className="mt-0.5 truncate text-xs text-[#a3b3c9]">{SOUNDTRACK_TITLE}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => musicPlayer.togglePlay()}
                  className="inline-flex items-center gap-1 rounded-sm border border-[var(--color-rule)] bg-[#17233a] px-2.5 py-1.5 text-xs text-[#5eead4] hover:border-[#2dd4bf]/60 cursor-pointer"
                >
                  {music.enabled && music.status === 'playing' ? (
                    <>
                      <Pause className="h-3 w-3" aria-hidden="true" />
                      <span>Pause</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-3 w-3" aria-hidden="true" />
                      <span>Play</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => musicPlayer.toggleMute()}
                  aria-label={music.muted ? 'Unmute background music' : 'Mute background music'}
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-sm border cursor-pointer ${
                    music.muted || music.volume === 0
                      ? 'border-[#e63956]/55 bg-[#e63956]/10 text-[#f4516c]'
                      : 'border-[var(--color-rule)] bg-[#17233a] text-[#5eead4] hover:border-[#2dd4bf]/60'
                  }`}
                >
                  {music.muted || music.volume === 0 ? (
                    <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
            <VelocityVolumeSlider
              id="settings-music-slider"
              ariaLabel="Background music volume"
              value={music.volume}
              muted={music.muted}
              accent="cyan"
              alwaysShowBubble
              onChange={(val) => musicPlayer.setVolume(val)}
            />
            {music.status === 'error' && music.errorMessage && (
              <p className="text-[11px] text-[#fda4af]">{music.errorMessage}</p>
            )}
          </div>

          {/* Audio Volume & Mute with Velocity-Tilt Slider */}
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#f5b841]">
                Ambience &amp; Soundscapes
              </span>
              <button
                type="button"
                onClick={handleMuteToggle}
                className={`inline-flex items-center gap-1.5 rounded-sm border px-2.5 py-1 text-xs cursor-pointer ${
                  audio.muted || audio.volume === 0
                    ? 'border-[#e63956]/55 bg-[#e63956]/10 text-[#f4516c]'
                    : 'border-[var(--color-rule)] bg-[#17233a] text-[#fcd37d] hover:border-[#f5b841]/60'
                }`}
              >
                {audio.muted || audio.volume === 0 ? (
                  <>
                    <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Muted</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="font-mono tabular-nums">{Math.round(audio.volume * 100)}%</span>
                  </>
                )}
              </button>
            </div>
            <VelocityVolumeSlider
              id="settings-volume-slider"
              ariaLabel="Master audio volume"
              value={audio.volume}
              muted={audio.muted}
              accent="amber"
              alwaysShowBubble
              onChange={handleVolume}
            />
          </div>

          {/* Voice-Over Squash Toggle */}
          <div className="flex items-center justify-between gap-4 border-t border-[var(--color-rule)] pt-4">
            <div>
              <p className="inline-flex items-center gap-1.5 font-medium text-[#f1f5f9]">
                {voiceOverEnabled ? (
                  <Mic className="h-3.5 w-3.5 text-[#2dd4bf]" aria-hidden="true" />
                ) : (
                  <MicOff className="h-3.5 w-3.5 text-[#64748b]" aria-hidden="true" />
                )}
                <span>Narrator Voice-Over</span>
              </p>
              <p className="mt-0.5 text-xs text-[#a3b3c9]">
                Browser speech synthesis during openings (after sound is enabled).
              </p>
            </div>
            <SquashToggle
              id="settings-voice-toggle"
              ariaLabel="Narrator Voice-Over"
              checked={voiceOverEnabled}
              accent="cyan"
              onChange={(next) => {
                if (!next) audioEngine.stopNarration();
                onToggleVoiceOver(next);
              }}
            />
          </div>

          {/* Reduced Motion Squash Toggle */}
          <div className="flex items-center justify-between gap-4 border-t border-[var(--color-rule)] pt-4">
            <div>
              <p className="inline-flex items-center gap-1.5 font-medium text-[#f1f5f9]">
                <Sparkles className="h-3.5 w-3.5 text-[#f5b841]" aria-hidden="true" />
                <span>Reduced Motion</span>
              </p>
              <p className="mt-0.5 text-xs text-[#a3b3c9]">
                Disable rain, parallax, pinning, squash, and typing delays.
              </p>
            </div>
            <SquashToggle
              id="settings-motion-toggle"
              ariaLabel="Reduced Motion"
              checked={reducedMotionOverride}
              accent="amber"
              onChange={onToggleReducedMotion}
            />
          </div>

          {/* Replay Main Opening */}
          <div className="border-t border-[var(--color-rule)] pt-4">
            <button
              type="button"
              onClick={() => {
                audioEngine.stopNarration();
                onClose();
                onReplayMainIntro();
              }}
              className="flex w-full items-center justify-center gap-2 rounded-sm border border-[#f5b841]/45 bg-[#17233a] px-4 py-2.5 font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[#fcd37d] hover:bg-[#1f2f4c] hover:border-[#f5b841]/75 cursor-pointer"
            >
              <Film className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Replay Main Opening Sequence</span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
