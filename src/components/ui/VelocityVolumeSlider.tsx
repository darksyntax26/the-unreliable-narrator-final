import { useEffect, useRef, useState } from 'react';
import { gsap, MOTION_EASE, useGSAP, useReducedMotion } from '../../lib/motion';

interface VelocityVolumeSliderProps {
  id?: string;
  ariaLabel?: string;
  value: number;
  muted?: boolean;
  onChange: (next: number) => void;
  accent?: 'amber' | 'cyan';
  className?: string;
  alwaysShowBubble?: boolean;
}

/**
 * Accessible volume slider with signed-velocity inertia percentage bubble.
 * Dragging right swings the bubble backward (left, negative deg up to -28deg);
 * dragging left tilts it right (+deg up to +28deg). Elastic spring settles to 0deg.
 */
export function VelocityVolumeSlider({
  id,
  ariaLabel = 'Master audio volume',
  value,
  muted = false,
  onChange,
  accent = 'cyan',
  className = '',
  alwaysShowBubble = false,
}: VelocityVolumeSliderProps) {
  const scopeRef = useRef<HTMLDivElement | null>(null);
  const bubbleRef = useRef<HTMLDivElement | null>(null);
  const trackPulseRef = useRef<HTMLDivElement | null>(null);
  const lastSampleRef = useRef<{ val: number; at: number }>({
    val: muted ? 0 : value,
    at: Date.now(),
  });
  const idleTimerRef = useRef<number | null>(null);
  const prevMutedRef = useRef<boolean>(muted);
  const [dragging, setDragging] = useState(false);
  const [focused, setFocused] = useState(false);
  const reduced = useReducedMotion();

  const effectiveVal = muted ? 0 : Math.max(0, Math.min(1, value));
  const pct = Math.round(effectiveVal * 100);

  const { contextSafe } = useGSAP({ scope: scopeRef });

  const applyTilt = contextSafe((nextVal: number) => {
    const bubble = bubbleRef.current;
    if (!bubble || reduced) return;
    const now = performance.now();
    const dt = Math.max(16, now - lastSampleRef.current.at);
    const dv = nextVal - lastSampleRef.current.val;
    lastSampleRef.current = { val: nextVal, at: now };

    // Signed velocity: positive (right) tilts bubble left (-deg) due to inertia
    const rawVelocity = (dv / dt) * 260;
    const v = Math.max(-1, Math.min(1, rawVelocity));
    const targetRot = -v * 28;
    const targetLagX = -v * 6;

    gsap.killTweensOf(bubble);
    gsap.to(bubble, {
      rotate: targetRot,
      x: targetLagX,
      duration: 0.08,
      ease: 'power2.out',
      overwrite: 'auto',
    });

    if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    idleTimerRef.current = window.setTimeout(() => {
      gsap.to(bubble, {
        rotate: 0,
        x: 0,
        duration: 0.55,
        ease: MOTION_EASE.springTilt,
      });
    }, 110);
  });

  const settleBubble = contextSafe(() => {
    const bubble = bubbleRef.current;
    if (!bubble) return;
    if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    gsap.killTweensOf(bubble);
    if (reduced) {
      gsap.set(bubble, { rotate: 0, x: 0 });
      return;
    }
    gsap.to(bubble, {
      rotate: 0,
      x: 0,
      duration: 0.55,
      ease: MOTION_EASE.springTilt,
    });
  });

  useEffect(() => {
    if (prevMutedRef.current === muted) return;
    prevMutedRef.current = muted;
    if (!reduced && trackPulseRef.current) {
      gsap.fromTo(
        trackPulseRef.current,
        { scale: 1 },
        { scale: 1.18, duration: 0.14, yoyo: true, repeat: 1, ease: 'power2.out' },
      );
    }
  }, [muted, reduced]);

  useEffect(() => {
    if (reduced && bubbleRef.current) {
      gsap.set(bubbleRef.current, { rotate: 0, x: 0 });
    }
    return () => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    };
  }, [reduced]);

  const showBubble = alwaysShowBubble || dragging || focused;
  const fillClass = accent === 'amber' ? 'bg-[#f5b841]' : 'bg-[#2dd4bf]';
  const thumbBorder = accent === 'amber' ? 'border-[#fcd37d]' : 'border-[#5eead4]';
  const bubbleColor =
    accent === 'amber'
      ? 'border-[#f5b841]/60 bg-[#17233a] text-[#fcd37d]'
      : 'border-[#2dd4bf]/60 bg-[#17233a] text-[#5eead4]';

  return (
    <div ref={scopeRef} className={`relative select-none pt-7 pb-2 ${className}`}>
      {/* Track + fill + thumb + bubble anchor */}
      <div className="relative h-2 w-full rounded-full bg-[#060a12] border border-[var(--color-rule)]">
        <div
          style={{ transform: `scaleX(${effectiveVal})`, transformOrigin: 'left center' }}
          className={`h-full w-full rounded-full will-change-transform ${fillClass} ${
            effectiveVal === 0 ? 'opacity-20' : 'opacity-90'
          }`}
        />

        {/* Thumb anchor positioned along track */}
        <div
          style={{ left: `${pct}%` }}
          className="pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2"
        >
          {/* Floating percentage bubble */}
          <div
            ref={bubbleRef}
            style={{ transformOrigin: 'bottom center' }}
            className={`absolute bottom-5 left-1/2 -translate-x-1/2 rounded-sm border px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums shadow-lg transition-opacity duration-150 will-change-transform ${bubbleColor} ${
              showBubble ? 'opacity-100' : 'opacity-0'
            }`}
            aria-hidden="true"
          >
            {pct}%
          </div>

          <div
            ref={trackPulseRef}
            className={`h-4 w-4 rounded-full border-2 bg-[#0a101d] shadow-md ${thumbBorder}`}
          />
        </div>
      </div>

      {/* Real accessible native range input layered above */}
      <input
        id={id}
        type="range"
        aria-label={ariaLabel}
        min={0}
        max={1}
        step={0.05}
        value={effectiveVal}
        onPointerDown={() => {
          lastSampleRef.current = { val: effectiveVal, at: performance.now() };
          setDragging(true);
        }}
        onPointerUp={() => {
          setDragging(false);
          settleBubble();
        }}
        onPointerCancel={() => {
          setDragging(false);
          settleBubble();
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          settleBubble();
        }}
        onChange={(e) => {
          const next = Number(e.target.value);
          applyTilt(next);
          onChange(next);
        }}
        className="absolute inset-x-0 bottom-0 h-8 w-full cursor-pointer opacity-0"
      />
    </div>
  );
}
