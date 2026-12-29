import { useCallback, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { gsap, MOTION_EASE, useGSAP, useReducedMotion } from '../../lib/motion';

export interface SlidingPillItem<T extends string = string> {
  id: T;
  label: string;
  icon?: ReactNode;
  badge?: ReactNode;
  buttonId?: string;
  ariaLabel?: string;
  disabled?: boolean;
}

interface SlidingPillNavProps<T extends string> {
  items: Array<SlidingPillItem<T>>;
  activeId: T;
  onSelect: (id: T) => void;
  ariaLabel: string;
  size?: 'xs' | 'sm' | 'md';
  tone?: 'neutral' | 'crimson' | 'cyan' | 'amber';
  fullWidth?: boolean;
  className?: string;
}

const INDICATOR_BASE_WIDTH = 100;

/**
 * Liquid-mercury sliding pill navigation using pure GPU transform (`translate3d` + `scaleX`)
 * driven by `getBoundingClientRect` + `ResizeObserver`.
 * Leading edge runs 170ms (power3.out); trailing edge starts 45ms later and catches up in 300ms (power2.out).
 */
export function SlidingPillNav<T extends string>({
  items,
  activeId,
  onSelect,
  ariaLabel,
  size = 'sm',
  tone = 'neutral',
  fullWidth = false,
  className = '',
}: SlidingPillNavProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pillRef = useRef<HTMLDivElement | null>(null);
  const buttonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const stateRef = useRef<{ l: number; r: number; ready: boolean }>({ l: 0, r: 0, ready: false });
  const prevActiveIdRef = useRef<T | null>(null);
  const reduced = useReducedMotion();

  const applyBounds = useCallback((l: number, r: number) => {
    const pill = pillRef.current;
    if (!pill) return;
    const width = Math.max(8, r - l);
    pill.style.transform = `translate3d(${l.toFixed(2)}px, 0, 0) scaleX(${(
      width / INDICATOR_BASE_WIDTH
    ).toFixed(4)})`;
    pill.style.opacity = '1';
  }, []);

  const measureButton = useCallback((id: T): { l: number; r: number } | null => {
    const container = containerRef.current;
    const btn = buttonRefs.current[id];
    if (!container || !btn) return null;
    const cRect = container.getBoundingClientRect();
    const bRect = btn.getBoundingClientRect();
    return {
      l: bRect.left - cRect.left,
      r: bRect.right - cRect.left,
    };
  }, []);

  const { contextSafe } = useGSAP({ scope: containerRef });

  const moveIndicator = contextSafe((targetId: T, animate: boolean) => {
    const bounds = measureButton(targetId);
    if (!bounds) {
      if (pillRef.current) pillRef.current.style.opacity = '0';
      return;
    }

    gsap.killTweensOf(stateRef.current);

    if (!animate || !stateRef.current.ready || reduced) {
      stateRef.current.l = bounds.l;
      stateRef.current.r = bounds.r;
      stateRef.current.ready = true;
      applyBounds(bounds.l, bounds.r);
      return;
    }

    const curL = stateRef.current.l;
    const curR = stateRef.current.r;
    const movingRight = bounds.l >= curL;

    try {
      if (movingRight) {
        // Right edge leads fast (170ms), left edge trails (45ms delay + 300ms)
        gsap.to(stateRef.current, {
          r: bounds.r,
          duration: 0.17,
          ease: MOTION_EASE.panel,
          onUpdate: () => applyBounds(stateRef.current.l, stateRef.current.r),
        });
        gsap.to(stateRef.current, {
          l: bounds.l,
          delay: 0.045,
          duration: 0.3,
          ease: MOTION_EASE.trailing,
          onUpdate: () => applyBounds(stateRef.current.l, stateRef.current.r),
        });
      } else {
        // Left edge leads fast (170ms), right edge trails (45ms delay + 300ms)
        gsap.to(stateRef.current, {
          l: bounds.l,
          duration: 0.17,
          ease: MOTION_EASE.panel,
          onUpdate: () => applyBounds(stateRef.current.l, stateRef.current.r),
        });
        gsap.to(stateRef.current, {
          r: bounds.r,
          delay: 0.045,
          duration: 0.3,
          ease: MOTION_EASE.trailing,
          onUpdate: () => applyBounds(stateRef.current.l, stateRef.current.r),
        });
      }
    } catch {
      stateRef.current.l = bounds.l;
      stateRef.current.r = bounds.r;
      applyBounds(bounds.l, bounds.r);
    }
  });

  useLayoutEffect(() => {
    const animate = prevActiveIdRef.current !== null && prevActiveIdRef.current !== activeId;
    prevActiveIdRef.current = activeId;
    moveIndicator(activeId, animate);
  }, [activeId, items.length, moveIndicator]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const remeasure = () => moveIndicator(activeId, false);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(remeasure) : null;
    ro?.observe(container);
    Object.values(buttonRefs.current).forEach((el) => {
      if (el) ro?.observe(el);
    });

    window.addEventListener('resize', remeasure, { passive: true });
    let cancelled = false;
    document.fonts?.ready?.then(() => {
      if (!cancelled) remeasure();
    });

    return () => {
      cancelled = true;
      ro?.disconnect();
      window.removeEventListener('resize', remeasure);
    };
  }, [activeId, items, moveIndicator]);

  const sizeClass =
    size === 'xs'
      ? 'min-h-[32px] px-2.5 py-1 text-[11px] xl:px-3 xl:text-xs'
      : size === 'md'
        ? 'min-h-[42px] px-4 py-2 text-xs sm:text-sm'
        : 'min-h-[36px] px-3.5 py-1.5 text-xs';

  const pillColor =
    tone === 'crimson'
      ? 'bg-[#e63956] border border-[#f4516c]/60'
      : tone === 'cyan'
        ? 'bg-[#1f2f4c] border border-[#2dd4bf]/55'
        : tone === 'amber'
          ? 'bg-[#1f2f4c] border border-[#f5b841]/55'
          : 'bg-[#1f2f4c] border border-[rgba(148,163,184,0.34)]';

  const activeText =
    tone === 'crimson'
      ? 'text-[#f1f5f9]'
      : tone === 'cyan'
        ? 'text-[#5eead4]'
        : tone === 'amber'
          ? 'text-[#fcd37d]'
          : 'text-[#f1f5f9]';

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label={ariaLabel}
      className={`relative inline-flex items-center rounded-full border border-[var(--color-rule)] bg-[#060a12]/90 p-1 ${
        fullWidth ? 'flex w-full' : ''
      } ${className}`}
    >
      <div
        ref={pillRef}
        aria-hidden="true"
        style={{
          width: `${INDICATOR_BASE_WIDTH}px`,
          transformOrigin: 'left center',
          opacity: 0,
        }}
        className={`pointer-events-none absolute inset-y-1 left-0 rounded-full will-change-transform ${pillColor}`}
      />
      {items.map((item) => {
        const isActive = item.id === activeId;
        return (
          <button
            key={item.id}
            ref={(el) => {
              buttonRefs.current[item.id] = el;
            }}
            id={item.buttonId}
            type="button"
            role="tab"
            aria-selected={isActive}
            aria-label={item.ariaLabel}
            disabled={item.disabled}
            onClick={() => {
              if (!item.disabled) onSelect(item.id);
            }}
            className={`relative z-10 inline-flex items-center justify-center gap-1.5 rounded-full font-medium whitespace-nowrap cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
              fullWidth ? 'flex-1 min-w-0' : 'shrink-0'
            } ${sizeClass} ${isActive ? activeText : 'text-[#a3b3c9] hover:text-[#f1f5f9]'}`}
          >
            {item.icon}
            <span>{item.label}</span>
            {item.badge}
          </button>
        );
      })}
    </div>
  );
}
