import { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { audioEngine, type AudioSettings } from '../lib/audio';
import { VelocityVolumeSlider } from './ui/VelocityVolumeSlider';

interface AudioControlsProps {
  compact?: boolean;
}

export function AudioControls({ compact = false }: AudioControlsProps) {
  const [settings, setSettings] = useState<AudioSettings>(() => audioEngine.getSettings());
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const toggleMute = () => {
    const nextMuted = !settings.muted;
    if (!nextMuted) {
      audioEngine.unlockAndStartAmbience();
    }
    const next = audioEngine.setMuted(nextMuted);
    setSettings(next);
  };

  const handleVolumeChange = (value: number) => {
    audioEngine.unlockAndStartAmbience();
    const next = audioEngine.setVolume(value);
    setSettings(next);
    if (value > 0 && next.muted) {
      setSettings(audioEngine.setMuted(false));
    }
  };

  return (
    <div ref={rootRef} className="relative flex items-center gap-1.5">
      <button
        type="button"
        onClick={toggleMute}
        aria-label={settings.muted ? 'Unmute audio' : 'Mute audio'}
        className={`inline-flex h-9 w-9 items-center justify-center rounded-sm border cursor-pointer ${
          settings.muted || settings.volume === 0
            ? 'border-[#e63956]/45 bg-[#10192b] text-[#f4516c] hover:border-[#e63956]'
            : 'border-[var(--color-rule)] bg-[#10192b] text-[#2dd4bf] hover:border-[#2dd4bf]/60'
        }`}
      >
        {settings.muted || settings.volume === 0 ? (
          <VolumeX className="h-4 w-4" aria-hidden="true" />
        ) : (
          <Volume2 className="h-4 w-4" aria-hidden="true" />
        )}
      </button>

      {!compact && (
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          aria-label="Adjust audio volume"
          className="hidden sm:inline-flex h-9 items-center rounded-sm border border-[var(--color-rule)] bg-[#10192b] px-2.5 font-mono text-[11px] text-[#a3b3c9] hover:border-[#2dd4bf]/60 hover:text-[#f1f5f9] tabular-nums cursor-pointer"
        >
          {settings.muted ? 'OFF' : `${Math.round(settings.volume * 100)}%`}
        </button>
      )}

      {open && (
        <div className="registration-marks absolute right-0 top-11 z-50 w-52 rounded-sm border border-[var(--color-rule-strong)] bg-[#10192b] p-3.5 shadow-2xl">
          <div className="flex items-center justify-between font-mono text-[11px] uppercase tracking-[0.16em] text-[#a3b3c9]">
            <label htmlFor="audio-volume-slider">Ambience &amp; SFX</label>
            <span className="tabular-nums text-[#5eead4]">
              {settings.muted ? 'Muted' : `${Math.round(settings.volume * 100)}%`}
            </span>
          </div>
          <VelocityVolumeSlider
            id="audio-volume-slider"
            ariaLabel="Ambience and SFX volume"
            value={settings.volume}
            muted={settings.muted}
            accent="cyan"
            alwaysShowBubble
            onChange={handleVolumeChange}
          />
        </div>
      )}
    </div>
  );
}
