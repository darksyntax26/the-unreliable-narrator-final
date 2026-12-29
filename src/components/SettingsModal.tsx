import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Film, Mic, MicOff, Music, Pause, Play, Settings, Sparkles, Volume2, VolumeX, X } from 'lucide-react';
import { audioEngine, type AudioSettings } from '../lib/audio';
import { SOUNDTRACK_TITLE, musicPlayer, type MusicSnapshot } from '../lib/music';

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
  const [voiceSquashKey, setVoiceSquashKey] = useState(0);
  const [motionSquashKey, setMotionSquashKey] = useState(0);
  const [sliderVelocity, setSliderVelocity] = useState(0);
  const lastVolRef = useRef<{ val: number; at: number }>({ val: audio.volume, at: Date.now() });
  const decayTimerRef = useRef<number | null>(null);

  useEffect(() => musicPlayer.subscribe(setMusic), []);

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
    const now = Date.now();
    const dt = Math.max(16, now - lastVolRef.current.at);
    const dv = Math.abs(value - lastVolRef.current.val);
    lastVolRef.current = { val: value, at: now };
    setSliderVelocity(Math.min(1, (dv / dt) * 65));
    if (decayTimerRef.current) window.clearTimeout(decayTimerRef.current);
    decayTimerRef.current = window.setTimeout(() => setSliderVelocity(0), 220);

    audioEngine.unlockAndStartAmbience();
    const updated = audioEngine.setVolume(value);
    setAudio(updated);
    if (value > 0 && updated.muted) {
      setAudio(audioEngine.setMuted(false));
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center bg-[#080706]/86 p-4 backdrop-blur-sm animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div className="w-full max-w-md border archival-rule bg-[#141210] p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b archival-rule pb-4">
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4 text-[#c6a564]" aria-hidden="true" />
            <h2 id="settings-modal-title" className="font-serif text-2xl font-semibold text-[#f0eae0]">
              Settings &amp; Accessibility
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-1.5 text-[#bdb2a0] hover:text-[#f0eae0] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 space-y-5 text-sm">
          {/* Background Soundtrack */}
          <div className="space-y-2.5 border-b archival-rule pb-4">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="inline-flex items-center gap-1.5 text-xs uppercase tracking-[0.14em] text-[#c6a564] font-mono">
                  <Music className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Soundtrack</span>
                </span>
                <p className="mt-0.5 truncate text-xs text-[#bdb2a0]">{SOUNDTRACK_TITLE}</p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => musicPlayer.togglePlay()}
                  className="inline-flex items-center gap-1 border archival-rule bg-[#1a1714] px-2.5 py-1 text-xs text-[#dbc28c] hover:border-[#c6a564]/65 cursor-pointer"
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
                  className="inline-flex h-7 w-7 items-center justify-center border archival-rule bg-[#1a1714] text-[#dbc28c] hover:border-[#c6a564]/65 cursor-pointer"
                >
                  {music.muted || music.volume === 0 ? (
                    <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
            <input
              type="range"
              aria-label="Background music volume"
              min={0}
              max={1}
              step={0.02}
              value={music.muted ? 0 : music.volume}
              onChange={(e) => musicPlayer.setVolume(Number(e.target.value))}
              className="w-full accent-[#c6a564] cursor-pointer"
            />
            {music.status === 'error' && music.errorMessage && (
              <p className="text-[11px] text-[#efa2ad]">{music.errorMessage}</p>
            )}
          </div>

          {/* Audio Volume & Mute */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs uppercase tracking-[0.14em] text-[#c6a564] font-mono">
                Ambience &amp; Soundscapes
              </span>
              <button
                type="button"
                onClick={handleMuteToggle}
                className="inline-flex items-center gap-1.5 border archival-rule bg-[#1a1714] px-2.5 py-1 text-xs text-[#dbc28c] hover:border-[#c6a564]/65 cursor-pointer"
              >
                {audio.muted || audio.volume === 0 ? (
                  <>
                    <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Muted</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{Math.round(audio.volume * 100)}%</span>
                  </>
                )}
              </button>
            </div>
            <input
              type="range"
              aria-label="Master audio volume"
              min={0}
              max={1}
              step={0.05}
              value={audio.muted ? 0 : audio.volume}
              onChange={(e) => handleVolume(Number(e.target.value))}
              className="w-full accent-[#c6a564] cursor-pointer"
            />
            <div className="h-[3px] w-full overflow-hidden bg-[#241f1a]" aria-hidden="true">
              <div
                className="h-full bg-[#c6a564] transition-all duration-150"
                style={{
                  width: `${Math.round((audio.muted ? 0 : audio.volume) * 100)}%`,
                  opacity: 0.45 + sliderVelocity * 0.55,
                  transform: `scaleY(${1 + sliderVelocity * 1.4})`,
                }}
              />
            </div>
          </div>

          {/* Voice-Over Toggle */}
          <div className="flex items-center justify-between gap-4 border-t archival-rule pt-4">
            <div>
              <p className="inline-flex items-center gap-1.5 font-medium text-[#f0eae0]">
                {voiceOverEnabled ? (
                  <Mic className="h-3.5 w-3.5 text-[#c6a564]" aria-hidden="true" />
                ) : (
                  <MicOff className="h-3.5 w-3.5 text-[#8c8273]" aria-hidden="true" />
                )}
                <span>Narrator Voice-Over</span>
              </p>
              <p className="mt-0.5 text-xs text-[#8c8273]">
                Browser speech synthesis during openings (after sound is enabled).
              </p>
            </div>
            <button
              key={`voice-${voiceSquashKey}`}
              type="button"
              role="switch"
              aria-label="Narrator Voice-Over"
              aria-checked={voiceOverEnabled}
              onClick={() => {
                setVoiceSquashKey((k) => k + 1);
                if (voiceOverEnabled) audioEngine.stopNarration();
                onToggleVoiceOver(!voiceOverEnabled);
              }}
              className={`border px-3 py-1.5 font-mono text-[10px] uppercase tracking-wider cursor-pointer ${
                voiceSquashKey > 0 && !reducedMotionOverride ? 'animate-toggle-squash ' : ''
              }${
                voiceOverEnabled
                  ? 'border-[#c6a564] bg-[#241b12] text-[#dbc28c]'
                  : 'archival-rule bg-[#191613] text-[#8c8273]'
              }`}
            >
              {voiceOverEnabled ? 'On' : 'Off'}
            </button>
          </div>

          {/* Reduced Motion Toggle */}
          <div className="flex items-center justify-between gap-4 border-t archival-rule pt-4">
            <div>
              <p className="inline-flex items-center gap-1.5 font-medium text-[#f0eae0]">
                <Sparkles className="h-3.5 w-3.5 text-[#c6a564]" aria-hidden="true" />
                <span>Reduced Motion</span>
              </p>
              <p className="mt-0.5 text-xs text-[#8c8273]">
                Disable cinematic camera pans and jump straight to still frames.
              </p>
            </div>
            <button
              key={`motion-${motionSquashKey}`}
              type="button"
              role="switch"
              aria-label="Reduced Motion"
              aria-checked={reducedMotionOverride}
              onClick={() => {
                setMotionSquashKey((k) => k + 1);
                onToggleReducedMotion(!reducedMotionOverride);
              }}
              className={`border px-3 py-1.5 font-mono text-[10px] uppercase tracking-wider cursor-pointer ${
                motionSquashKey > 0 ? 'animate-toggle-squash ' : ''
              }${
                reducedMotionOverride
                  ? 'border-[#c6a564] bg-[#241b12] text-[#dbc28c]'
                  : 'archival-rule bg-[#191613] text-[#8c8273]'
              }`}
            >
              {reducedMotionOverride ? 'On' : 'Off'}
            </button>
          </div>

          {/* Replay Main Opening */}
          <div className="border-t archival-rule pt-4">
            <button
              type="button"
              onClick={() => {
                audioEngine.stopNarration();
                onClose();
                onReplayMainIntro();
              }}
              className="flex w-full items-center justify-center gap-2 border border-[#c6a564]/55 bg-[#1e1812] px-4 py-2.5 text-xs font-medium uppercase tracking-[0.1em] text-[#dbc28c] hover:bg-[#c6a564]/15 cursor-pointer"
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
