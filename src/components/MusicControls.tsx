import { useEffect, useRef, useState } from 'react';
import { Loader2, Music, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { SOUNDTRACK_TITLE, musicPlayer, type MusicSnapshot } from '../lib/music';

interface MusicControlsProps {
  compact?: boolean;
}

export function MusicControls({ compact = false }: MusicControlsProps) {
  const [state, setState] = useState<MusicSnapshot>(() => musicPlayer.getSnapshot());
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => musicPlayer.subscribe(setState), []);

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

  const isPlaying = state.enabled && state.status === 'playing' && !state.muted && state.volume > 0;
  const isMutedOrZero = state.muted || state.volume === 0;
  const pct = Math.round((state.muted ? 0 : state.volume) * 100);

  return (
    <div ref={rootRef} className="relative flex items-center">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="true"
        aria-label="Background music controls"
        title={isPlaying ? `Playing: ${SOUNDTRACK_TITLE}` : 'Background Music'}
        className={`relative inline-flex h-9 items-center justify-center gap-1.5 rounded-sm border px-2.5 cursor-pointer transition-colors ${
          open || isPlaying
            ? 'border-[#c6a564]/65 bg-[#1d1812] text-[#dbc28c]'
            : 'archival-rule bg-[#151311]/90 text-[#9d9281] hover:border-[#c6a564]/60 hover:text-[#dbc28c]'
        }`}
      >
        {state.status === 'loading' ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        ) : (
          <Music className="h-4 w-4" aria-hidden="true" />
        )}
        {!compact && (
          <span className="hidden xl:inline font-mono text-[10px] uppercase tracking-[0.12em]">
            {isPlaying ? 'OST' : 'Music'}
          </span>
        )}
        {isPlaying && (
          <span
            aria-hidden="true"
            className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[#c6a564]"
          />
        )}
      </button>

      {open && (
        <div
          role="region"
          aria-label="Soundtrack controls"
          className="absolute right-0 top-11 z-50 w-60 rounded-sm border archival-rule bg-[#151311] p-3.5 shadow-2xl"
        >
          <div className="flex items-start justify-between gap-2 border-b archival-rule pb-2.5">
            <div className="min-w-0">
              <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-[#c6a564]">
                Investigation Soundtrack
              </p>
              <p className="mt-0.5 truncate font-serif text-sm text-[#f0eae0]">
                {SOUNDTRACK_TITLE}
              </p>
            </div>
            <span className="shrink-0 font-mono text-[10px] text-[#8c8273] tabular-nums">
              {pct}%
            </span>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => musicPlayer.togglePlay()}
              className={`inline-flex min-h-[34px] items-center justify-center gap-1.5 border px-2.5 font-mono text-[10px] uppercase tracking-wider cursor-pointer ${
                state.enabled && state.status === 'playing'
                  ? 'border-[#c6a564]/65 bg-[#241c12] text-[#dbc28c]'
                  : 'archival-rule bg-[#100e0c] text-[#cfc6b8] hover:border-[#c6a564]/50'
              }`}
            >
              {state.enabled && state.status === 'playing' ? (
                <>
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Play</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => musicPlayer.toggleMute()}
              className={`inline-flex min-h-[34px] items-center justify-center gap-1.5 border px-2.5 font-mono text-[10px] uppercase tracking-wider cursor-pointer ${
                isMutedOrZero
                  ? 'border-[#8a2835]/65 bg-[#261216] text-[#efa2ad]'
                  : 'archival-rule bg-[#100e0c] text-[#cfc6b8] hover:border-[#c6a564]/50'
              }`}
            >
              {isMutedOrZero ? (
                <>
                  <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Unmute</span>
                </>
              ) : (
                <>
                  <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Mute</span>
                </>
              )}
            </button>
          </div>

          <div className="mt-3">
            <label
              htmlFor="music-volume-slider"
              className="flex items-center justify-between text-[11px] text-[#bdb2a0]"
            >
              <span>Music Volume</span>
              <span className="font-mono text-[10px] text-[#c6a564] tabular-nums">
                {state.muted ? 'Muted' : `${pct}%`}
              </span>
            </label>
            <input
              id="music-volume-slider"
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={state.muted ? 0 : state.volume}
              onChange={(e) => musicPlayer.setVolume(Number(e.target.value))}
              className="mt-1.5 w-full accent-[#c6a564] cursor-pointer"
            />
          </div>

          {state.status === 'error' && state.errorMessage && (
            <p role="alert" className="mt-2.5 border border-[#8a2835]/50 bg-[#231417] px-2 py-1.5 text-[10px] leading-snug text-[#efa2ad]">
              {state.errorMessage}
            </p>
          )}

          {!state.unlocked && state.enabled && state.status !== 'error' && (
            <p className="mt-2 text-[10px] text-[#8c8273]">
              Starts automatically with a soft fade-in on your first click or key press.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
