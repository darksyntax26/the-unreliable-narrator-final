import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, CheckCircle2, Film, Lock, Play, ShieldAlert } from 'lucide-react';
import { ASSETS } from '../lib/assets';
import { audioEngine } from '../lib/audio';
import {
  getCaseMoodAccent,
  gsap,
  MOTION_EASE,
  ScrollTrigger,
  useFinePointer,
  useGSAP,
  useReducedMotion,
} from '../lib/motion';
import type { StoredPreferences } from '../lib/preferences';
import type { CampaignCaseSummary } from '../types/game';
import { MagneticButton } from './CinematicMotion';
import { RainCanvas } from './RainCanvas';
import { SafeImage } from './SafeImage';
import { SlidingPillNav, type SlidingPillItem } from './ui';

interface LandingPageProps {
  cases?: CampaignCaseSummary[];
  onStartInvestigation: () => void;
  onOpenCampaign: () => void;
  onWatchIntro?: () => void;
  isStarting: boolean;
  aiConfigured: boolean | null;
  preferences?: StoredPreferences;
}

type ChapterId = 'night' | 'demo' | 'method' | 'files' | 'ledger';

const CHAPTERS: Array<{ id: ChapterId; label: string; short: string }> = [
  { id: 'night', label: 'The Night', short: 'I' },
  { id: 'demo', label: 'Six Lies', short: 'II' },
  { id: 'method', label: 'Method', short: 'III' },
  { id: 'files', label: 'Case Files', short: 'IV' },
  { id: 'ledger', label: 'Rules', short: 'V' },
];

/**
 * Strictly fabricated demonstration statements for Chapter II.
 * ZERO connection to any real case statement, culprit, or lieLedger.
 */
const DEMO_STATEMENTS = [
  { id: 'D1', text: 'The ferry bell tolled thrice before the harbour lantern dimmed at dusk.' },
  { id: 'D2', text: 'No umbrellas stood by the brass rack when the clerk locked the shutter.' },
  { id: 'D3', text: 'Salt rain streaked the north transom, obscuring the red buoy completely.' },
  { id: 'D4', text: 'The watchman signed the oil ledger in blue ink before midnight.' },
  { id: 'D5', text: 'A dry linen envelope rested beside the cold telegraph receiver.' },
  { id: 'D6', text: 'The tram conductor insisted the bridge stayed open through the squall.' },
];

const LEDGER_ROWS = [
  { code: 'L-01', rule: 'Exposed Lie (correctly accused)', pts: '+10', tone: 'text-[#f4516c]' },
  { code: 'T-02', rule: 'Verified Truth (left unflagged)', pts: '+5', tone: 'text-[#5eead4]' },
  { code: 'P-03', rule: 'Exhibit Proof Bonus (per proven lie)', pts: '+5', tone: 'text-[#fcd37d]' },
  { code: 'F-04', rule: 'False Accusation (truth marked lie)', pts: '0', tone: 'text-[#64748b]' },
];

const FALLBACK_REEL_PLACEHOLDERS = [
  { id: 'case_0427', num: '0427', level: 1, title: 'The Haveli Clock', difficulty: 'Entry' },
  { id: 'case_0428', num: '0428', level: 2, title: 'The Midnight Alibi', difficulty: 'Measured' },
  { id: 'case_0429', num: '0429', level: 3, title: 'The Vanishing Witness', difficulty: 'Complex' },
  { id: 'case_0430', num: '0430', level: 4, title: 'The Final Deception', difficulty: 'Master' },
  { id: 'case_0431', num: '0431', level: 5, title: 'The Room That Never Existed', difficulty: 'Archival' },
  { id: 'case_0432', num: '0432', level: 6, title: 'The Last Transmission', difficulty: 'Forensic' },
  { id: 'case_0433', num: '0433', level: 7, title: 'The Unreliable Narrator', difficulty: 'Apex' },
];

export function LandingPage({
  cases = [],
  onStartInvestigation,
  onOpenCampaign,
  onWatchIntro,
  isStarting,
  aiConfigured,
}: LandingPageProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const heroBgRef = useRef<HTMLImageElement | null>(null);
  const heroMidRef = useRef<HTMLDivElement | null>(null);
  const heroTitleRef = useRef<HTMLDivElement | null>(null);
  const demoPinRef = useRef<HTMLElement | null>(null);
  const finePointer = useFinePointer();
  const reduced = useReducedMotion();
  const [activeChapter, setActiveChapter] = useState<ChapterId>('night');

  // Randomly redact 3 of the 6 strictly fabricated demo statements per mount
  const demoLieIndices = useMemo(() => {
    const indices = [0, 1, 2, 3, 4, 5];
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }
    return new Set(indices.slice(0, 3));
  }, []);

  const navItems: Array<SlidingPillItem<ChapterId>> = CHAPTERS.map((c) => ({
    id: c.id,
    label: c.label,
  }));

  const jumpToChapter = (id: ChapterId) => {
    setActiveChapter(id);
    const el = document.getElementById(`chapter-${id}`);
    if (!el) return;
    const top = Math.max(0, el.getBoundingClientRect().top + window.scrollY - 68);
    window.scrollTo({ top, behavior: reduced ? 'auto' : 'smooth' });
  };

  // Track active chapter on scroll via IntersectionObserver
  useEffect(() => {
    const sections = CHAPTERS.map((c) => document.getElementById(`chapter-${c.id}`)).filter(
      (el): el is HTMLElement => Boolean(el),
    );
    if (sections.length === 0 || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0]) {
          const id = visible[0].target.id.replace('chapter-', '') as ChapterId;
          setActiveChapter(id);
        }
      },
      { rootMargin: '-25% 0px -40% 0px', threshold: [0.1, 0.3, 0.6] },
    );
    sections.forEach((s) => observer.observe(s));
    return () => observer.disconnect();
  }, []);

  // GSAP hero pointer parallax + Chapter II desktop ScrollTrigger pinned dossier
  useGSAP(
    () => {
      if (reduced) return;

      const bgEl = heroBgRef.current;
      const midEl = heroMidRef.current;
      const titleEl = heroTitleRef.current;

      const cleanupListeners: Array<() => void> = [];

      if (finePointer && bgEl && midEl && titleEl) {
        const bgX = gsap.quickTo(bgEl, 'x', { duration: 0.9, ease: 'power3.out' });
        const bgY = gsap.quickTo(bgEl, 'y', { duration: 0.9, ease: 'power3.out' });
        const midX = gsap.quickTo(midEl, 'x', { duration: 0.85, ease: 'power3.out' });
        const titleX = gsap.quickTo(titleEl, 'x', { duration: 0.75, ease: 'power3.out' });
        const titleY = gsap.quickTo(titleEl, 'y', { duration: 0.75, ease: 'power3.out' });

        const onHeroMove = (e: PointerEvent) => {
          if (e.pointerType !== 'mouse') return;
          const nx = e.clientX / Math.max(1, window.innerWidth) - 0.5;
          const ny = e.clientY / Math.max(1, window.innerHeight) - 0.5;
          bgX(-nx * 18);
          bgY(-ny * 10);
          midX(nx * 12);
          titleX(nx * 24);
          titleY(ny * 12);
        };
        const heroSection = document.getElementById('chapter-night');
        heroSection?.addEventListener('pointermove', onHeroMove, { passive: true });
        cleanupListeners.push(() => heroSection?.removeEventListener('pointermove', onHeroMove));
      }

      // Desktop-only pinned demo dossier (>=1024px)
      const mm = gsap.matchMedia();
      mm.add('(min-width: 1024px)', () => {
        const pinEl = demoPinRef.current;
        if (!pinEl) return;

        const lines = gsap.utils.toArray<HTMLElement>('.demo-line', pinEl);
        const strikes = gsap.utils.toArray<HTMLElement>('.demo-strike', pinEl);
        const tags = gsap.utils.toArray<HTMLElement>('.demo-redact-tag', pinEl);

        if (lines.length === 0) return;

        try {
          gsap.set(strikes, { scaleX: 0, transformOrigin: 'left center' });
          gsap.set(tags, { opacity: 0, x: -6 });

          const tl = gsap.timeline({
            scrollTrigger: {
              trigger: pinEl,
              start: 'top 64px',
              end: '+=680',
              pin: true,
              scrub: 0.6,
              anticipatePin: 1,
            },
          });

          tl.fromTo(
            lines,
            { opacity: 0.35, y: 8 },
            { opacity: 1, y: 0, stagger: 0.14, duration: 0.6, ease: MOTION_EASE.panel },
          )
            .to(strikes, {
              scaleX: 1,
              stagger: 0.18,
              duration: 0.45,
              ease: 'power2.inOut',
            })
            .to(
              tags,
              {
                opacity: 1,
                x: 0,
                stagger: 0.18,
                duration: 0.3,
                ease: 'power2.out',
              },
              '<0.1',
            );
        } catch {
          // Fail-open: guarantee all demo text & stamps remain visible
          gsap.set(lines, { opacity: 1, y: 0 });
          gsap.set(strikes, { scaleX: 1 });
          gsap.set(tags, { opacity: 1, x: 0 });
        }
      });

      // Subtle index sheet entrance on Chapter III
      try {
        const methodItems = gsap.utils.toArray<HTMLElement>('.method-sheet');
        if (methodItems.length > 0) {
          gsap.fromTo(
            methodItems,
            { opacity: 0.4, y: 18 },
            {
              opacity: 1,
              y: 0,
              stagger: 0.1,
              duration: 0.5,
              ease: MOTION_EASE.panel,
              scrollTrigger: {
                trigger: '#chapter-method',
                start: 'top 80%',
                once: true,
              },
            },
          );
        }
      } catch {
        // fail open
      }

      ScrollTrigger.refresh();

      return () => {
        cleanupListeners.forEach((fn) => fn());
        mm.revert();
      };
    },
    { scope: rootRef, dependencies: [reduced, finePointer] },
  );

  const reelItems =
    cases.length > 0
      ? cases.map((c) => ({
          id: c.caseId,
          num: c.caseNumber.replace(/^#/, ''),
          level: c.levelNumber,
          title: c.caseTitle,
          difficulty: c.difficulty,
          coverImage: ASSETS.caseCovers[c.coverAssetKey] ?? ASSETS.heroCourtyard,
          unlocked: c.unlocked,
          completed: c.completed,
          bestScore: c.bestScore,
          unlockRequirement: `Clear Level ${String(Math.max(1, c.levelNumber - 1)).padStart(2, '0')}`,
        }))
      : FALLBACK_REEL_PLACEHOLDERS.map((f) => ({
          id: f.id,
          num: f.num,
          level: f.level,
          title: f.title,
          difficulty: f.difficulty,
          coverImage: ASSETS.caseCovers[f.id] ?? ASSETS.heroCourtyard,
          unlocked: f.level === 1,
          completed: false,
          bestScore: 0,
          unlockRequirement: `Clear Level ${String(Math.max(1, f.level - 1)).padStart(2, '0')}`,
        }));

  return (
    <div ref={rootRef} className="relative bg-[#0a101d] text-[#f1f5f9]">
      {/* Right-edge desktop vertical chapter rail */}
      <aside
        aria-label="Chapter progress"
        className="pointer-events-auto fixed right-4 top-1/2 z-30 hidden -translate-y-1/2 flex-col items-center gap-3 xl:flex"
      >
        <div className="h-10 w-px bg-[var(--color-rule)]" aria-hidden="true" />
        {CHAPTERS.map((ch) => {
          const isActive = activeChapter === ch.id;
          return (
            <button
              key={ch.id}
              type="button"
              onClick={() => jumpToChapter(ch.id)}
              aria-label={`Jump to Chapter ${ch.short}: ${ch.label}`}
              className="group flex flex-col items-center gap-1 cursor-pointer"
            >
              <span
                className={`block rounded-full transition-all duration-200 ${
                  isActive
                    ? 'h-5 w-1.5 bg-[#f5b841]'
                    : 'h-1.5 w-1.5 bg-[#64748b] group-hover:bg-[#2dd4bf]'
                }`}
              />
              <span
                className={`font-mono text-[11px] uppercase tracking-[0.14em] ${
                  isActive ? 'text-[#fcd37d]' : 'text-[#64748b] opacity-0 group-hover:opacity-100'
                }`}
              >
                {ch.short}
              </span>
            </button>
          );
        })}
        <div className="h-10 w-px bg-[var(--color-rule)]" aria-hidden="true" />
      </aside>

      {/* ══════════════════════════════════════════════════════════════════ */}
      {/* CHAPTER I — "THE NIGHT" (Full-Bleed Above-the-Fold Title Screen)  */}
      {/* ══════════════════════════════════════════════════════════════════ */}
      <section
        id="chapter-night"
        className="relative flex min-h-[calc(100svh-4rem)] flex-col justify-between overflow-hidden border-b border-[var(--color-rule)] bg-[#060a12]"
      >
        {/* Full-bleed storm-graded courtyard backdrop */}
        <img
          ref={heroBgRef}
          src={ASSETS.heroCourtyard}
          alt="Rain-soaked courtyard of the ancestral haveli at midnight"
          className="pointer-events-none absolute inset-[-3%] h-[106%] w-[106%] object-cover object-center opacity-55 will-change-transform"
          style={{ filter: 'saturate(0.72) contrast(1.08) brightness(0.68)' }}
        />

        {/* Storm-navy gradient grading + warm amber lantern pool */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(640px circle at 76% 62%, rgba(245, 184, 65, 0.20), transparent 62%), radial-gradient(760px circle at 18% 28%, rgba(45, 212, 191, 0.12), transparent 62%), linear-gradient(180deg, rgba(6, 10, 18, 0.72) 0%, rgba(10, 16, 29, 0.34) 48%, rgba(6, 10, 18, 0.94) 100%)',
          }}
        />

        {/* Lightweight 2D Canvas Rain + Mist */}
        <RainCanvas density={96} />

        {/* Subtle grain */}
        <div aria-hidden="true" className="film-grain pointer-events-none absolute inset-0 opacity-[0.045]" />

        {/* Top floating pill jump navigation */}
        <div className="relative z-20 mx-auto flex w-full max-w-6xl items-center justify-center px-4 pt-4 sm:pt-5">
          <div className="max-w-full overflow-x-auto no-scrollbar">
            <SlidingPillNav
              items={navItems}
              activeId={activeChapter}
              onSelect={jumpToChapter}
              ariaLabel="Home page chapters"
              size="xs"
              tone="amber"
            />
          </div>
        </div>

        {/* Center-low Asymmetric Editorial Title Composition */}
        <div className="relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-5 py-8 sm:px-8 lg:px-10">
          {/* Archive stamp with sliding redaction bar */}
          <div className="mb-3 inline-flex w-fit items-center gap-3">
            <span className="h-px w-10 bg-[#f5b841]/70" aria-hidden="true" />
            <span className="relative overflow-hidden font-mono text-[11px] sm:text-[11px] uppercase tracking-[0.15em] text-[#fcd37d]">
              Archive Division · 07 Sealed Dossiers
              {!reduced && (
                <span
                  aria-hidden="true"
                  className="redaction-bar-reveal absolute inset-0 bg-[#060a12]"
                />
              )}
            </span>
          </div>

          {/* Layered oversized serif wordmark */}
          <div ref={heroTitleRef} className="relative select-none will-change-transform">
            <p className="font-serif text-lg sm:text-2xl lg:text-[2rem] italic font-normal text-[#a3b3c9] tracking-wide mb-[-0.14em] pl-0.5">
              The Unreliable
            </p>
            <h1 className="fluid-hero-title font-serif font-semibold uppercase text-[#f1f5f9]">
              Narrator
            </h1>
          </div>

          {/* Subtle registration rule below wordmark (never obscures letterforms) */}
          <div
            ref={heroMidRef}
            aria-hidden="true"
            className="pointer-events-none mt-3 h-px w-full max-w-4xl will-change-transform"
            style={{
              background:
                'linear-gradient(90deg, rgba(245,184,65,0.5) 0%, rgba(148,163,184,0.22) 50%, transparent 100%)',
            }}
          />

          {/* Compact hook + Commanding Magnetic CTA */}
          <div className="mt-6 flex flex-col gap-6 sm:mt-8 lg:flex-row lg:items-end lg:justify-between">
            <p className="max-w-md text-sm sm:text-base leading-relaxed text-[#a3b3c9]">
              Every dossier contains six sworn statements.{' '}
              <span className="text-[#f1f5f9]">Three are lies.</span> Cross-examine the witnesses,
              trace physical exhibits, and stamp the truth before the file seals.
            </p>

            <div className="flex flex-wrap items-center gap-5">
              <MagneticButton
                type="button"
                onClick={() => {
                  audioEngine.unlockAndStartAmbience();
                  audioEngine.playSfx('open');
                  onStartInvestigation();
                }}
                disabled={isStarting}
                className="rounded-sm border border-[#f4516c]/70 bg-[#e63956] px-7 py-3.5 text-sm font-semibold tracking-wide text-[#f1f5f9] shadow-lg shadow-[#e63956]/25 hover:bg-[#f4516c] disabled:opacity-60 cursor-pointer"
              >
                <span>{isStarting ? 'Opening Dossier…' : 'Start Case 0427'}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </MagneticButton>

              <button
                type="button"
                onClick={() => {
                  audioEngine.unlockAndStartAmbience();
                  audioEngine.playSfx('click');
                  onOpenCampaign();
                }}
                className="border-b border-[#f5b841]/55 pb-1 font-mono text-[11px] uppercase tracking-[0.14em] text-[#fcd37d] hover:border-[#fcd37d] hover:text-[#f1f5f9] cursor-pointer"
              >
                Enter Headquarters
              </button>
            </div>
          </div>
        </div>

        {/* Quiet bottom metadata strip (real runtime info only) */}
        <div className="relative z-10 border-t border-[var(--color-rule)] bg-[#060a12]/78">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-3 sm:px-8 lg:px-10">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 font-mono text-[11px] uppercase tracking-[0.14em] text-[#a3b3c9]">
              <span className="tabular-nums">6 Statements</span>
              <span className="text-[#f4516c] tabular-nums">3 Lies</span>
              <span className="text-[#fcd37d] tabular-nums">60-Pt Ledger</span>
              <span className="hidden sm:inline text-[#64748b]">·</span>
              <span className="hidden sm:inline tabular-nums">07 Cases</span>
            </div>
            <div className="flex items-center gap-4">
              {onWatchIntro && (
                <button
                  type="button"
                  onClick={() => {
                    audioEngine.playSfx('click');
                    onWatchIntro();
                  }}
                  className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.16em] text-[#a3b3c9] hover:text-[#5eead4] cursor-pointer"
                >
                  <Film className="h-3 w-3" aria-hidden="true" />
                  <span>Watch Intro</span>
                </button>
              )}
              <span
                className={`inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.16em] ${
                  aiConfigured === true
                    ? 'text-[#5eead4]'
                    : aiConfigured === false
                      ? 'text-[#f5b841]'
                      : 'text-[#64748b]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${
                    aiConfigured === true
                      ? 'bg-[#2dd4bf]'
                      : aiConfigured === false
                        ? 'bg-[#f5b841]'
                        : 'bg-[#64748b]'
                  }`}
                />
                {aiConfigured === true
                  ? 'Gemini Live'
                  : aiConfigured === false
                    ? 'Archival Mode'
                    : 'Archive Ready'}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* ══════════════════════════════════════════════════════════════════ */}
      {/* CHAPTER II — "THE FILE THAT LIES" (Pinned Desktop Demo Dossier)   */}
      {/* ══════════════════════════════════════════════════════════════════ */}
      <section
        id="chapter-demo"
        ref={demoPinRef}
        className="relative border-b border-[var(--color-rule)] bg-[#0a101d] py-16 lg:py-14"
      >
        <div className="mx-auto max-w-5xl px-5 sm:px-8">
          <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-[#f5b841]">
                Chapter II · Core Rule
              </p>
              <h2 className="fluid-section-title mt-1 font-serif font-semibold text-[#f1f5f9]">
                The File That <em className="italic text-[#f4516c]">Lies</em>
              </h2>
            </div>
            <span className="rubber-stamp inline-flex w-fit -rotate-1 items-center gap-1.5 px-3 py-1 text-[11px] text-[#f5b841] border-[#f5b841]/70">
              <ShieldAlert className="h-3 w-3" aria-hidden="true" />
              Demonstration File — Not Case Evidence
            </span>
          </div>

          {/* Physical slate dossier sheet with punched left rail */}
          <div className="registration-marks punched-rail relative border border-[var(--color-rule-strong)] bg-[#10192b] pl-8 pr-5 py-6 sm:pl-12 sm:pr-8 sm:py-8 shadow-2xl">
            <div className="mb-5 flex items-center justify-between border-b border-[var(--color-rule)] pb-3 font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">
              <span>Specimen Exhibit · Harbor Notice</span>
              <span className="tabular-nums text-[#f4516c]">3 Random Strikes Per Visit</span>
            </div>

            <div className="divide-y divide-[var(--color-rule)]">
              {DEMO_STATEMENTS.map((stmt, idx) => {
                const isRedactedDemo = demoLieIndices.has(idx);
                return (
                  <div
                    key={stmt.id}
                    className="demo-line flex flex-col gap-2 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                  >
                    <div className="flex items-start gap-4">
                      <span className="mt-0.5 font-mono text-[11px] font-medium tracking-[0.14em] text-[#64748b] tabular-nums shrink-0">
                        {stmt.id}
                      </span>
                      <p className="relative text-sm sm:text-base leading-relaxed text-[#f1f5f9]">
                        <span className="relative inline">
                          {stmt.text}
                          {isRedactedDemo && (
                            <span
                              aria-hidden="true"
                              className="demo-strike pointer-events-none absolute left-0 right-0 top-1/2 h-[2px] -translate-y-1/2 bg-[#e63956] will-change-transform"
                            />
                          )}
                        </span>
                      </p>
                    </div>
                    {isRedactedDemo ? (
                      <span className="demo-redact-tag shrink-0 font-mono text-[11px] uppercase tracking-[0.15em] text-[#f4516c]">
                        [REDACTED]
                      </span>
                    ) : (
                      <span className="shrink-0 font-mono text-[11px] uppercase tracking-[0.15em] text-[#2dd4bf]/70">
                        Uncontested
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            <p className="mt-5 border-t border-[var(--color-rule)] pt-4 text-xs text-[#a3b3c9]">
              In real investigations, nothing is crossed out for you. Only witness testimony, physical
              exhibits, and contradiction checks expose which three lines are forged.
            </p>
          </div>
        </div>
      </section>

      {/* ══════════════════════════════════════════════════════════════════ */}
      {/* CHAPTER III — "THE METHOD" (Horizontal Forensic Table)            */}
      {/* ══════════════════════════════════════════════════════════════════ */}
      <section
        id="chapter-method"
        className="relative border-b border-[var(--color-rule)] bg-[#060a12] py-20 lg:py-24"
      >
        <div className="mx-auto max-w-6xl px-5 sm:px-8 lg:px-10">
          <div className="mb-12 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-[#2dd4bf]">
                Chapter III · Protocol
              </p>
              <h2 className="fluid-section-title mt-1 font-serif font-semibold text-[#f1f5f9]">
                The Method
              </h2>
            </div>
            <p className="max-w-sm text-sm text-[#a3b3c9]">
              A three-pass forensic loop designed for deduction, never guesswork.
            </p>
          </div>

          {/* Horizontal hairline desk track connecting physical index sheets */}
          <div className="relative">
            <div
              aria-hidden="true"
              className="hidden lg:block absolute left-0 right-0 top-[26px] h-px bg-[var(--color-rule-strong)]"
            />
            <div className="grid gap-10 lg:grid-cols-3 lg:gap-8">
              {[
                {
                  num: '01',
                  title: 'Read the Sworn Six',
                  role: 'text-[#f5b841]',
                  border: 'border-l-[#f5b841]',
                  copy: 'Scan the narrator’s numbered exhibits (EX-S1 through EX-S6). Note alibis, timestamps, and physical contradictions before you spend a single tool.',
                  svg: (
                    <svg viewBox="0 0 120 40" className="h-9 w-28 text-[#f5b841]" aria-hidden="true">
                      <line x1="6" y1="10" x2="72" y2="10" stroke="currentColor" strokeWidth="1.5" opacity="0.65" />
                      <line x1="6" y1="20" x2="62" y2="20" stroke="#e63956" strokeWidth="1.5" />
                      <line x1="6" y1="30" x2="54" y2="30" stroke="currentColor" strokeWidth="1.5" opacity="0.4" />
                      <circle cx="88" cy="20" r="11" fill="none" stroke="currentColor" strokeWidth="1.5" />
                      <line x1="96" y1="28" x2="108" y2="37" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                    </svg>
                  ),
                },
                {
                  num: '02',
                  title: 'Cross-Examine & Scan',
                  role: 'text-[#2dd4bf]',
                  border: 'border-l-[#2dd4bf]',
                  copy: 'Inspect crime-scene hotspots, unlock sealed drawers, link threads on the Evidence Board, and confront witnesses directly with recovered exhibits.',
                  svg: (
                    <svg viewBox="0 0 120 40" className="h-9 w-28 text-[#2dd4bf]" aria-hidden="true">
                      <circle cx="18" cy="20" r="5" fill="currentColor" opacity="0.85" />
                      <circle cx="60" cy="11" r="4" fill="#f5b841" />
                      <circle cx="100" cy="26" r="5" fill="#e63956" />
                      <line x1="23" y1="19" x2="56" y2="12" stroke="currentColor" strokeWidth="1.4" strokeDasharray="3 3" />
                      <line x1="64" y1="13" x2="95" y2="24" stroke="#e63956" strokeWidth="1.4" />
                      <line x1="22" y1="22" x2="95" y2="26" stroke="#f5b841" strokeWidth="1" opacity="0.45" />
                    </svg>
                  ),
                },
                {
                  num: '03',
                  title: 'Accuse & Seal the File',
                  role: 'text-[#f4516c]',
                  border: 'border-l-[#e63956]',
                  copy: 'Dock exactly three suspected lies into the filing slots, attach written proof, and slam the crimson seal. The deterministic backend grades every point.',
                  svg: (
                    <svg viewBox="0 0 120 40" className="h-9 w-28 text-[#f4516c]" aria-hidden="true">
                      <rect x="6" y="10" width="24" height="20" fill="none" stroke="currentColor" strokeWidth="1.4" />
                      <rect x="38" y="10" width="24" height="20" fill="none" stroke="currentColor" strokeWidth="1.4" />
                      <rect x="70" y="10" width="24" height="20" fill="none" stroke="currentColor" strokeWidth="1.4" />
                      <line x1="12" y1="20" x2="24" y2="20" stroke="currentColor" strokeWidth="1.6" />
                      <line x1="44" y1="20" x2="56" y2="20" stroke="currentColor" strokeWidth="1.6" />
                      <line x1="76" y1="20" x2="88" y2="20" stroke="currentColor" strokeWidth="1.6" />
                      <circle cx="107" cy="20" r="6" fill="currentColor" opacity="0.25" stroke="currentColor" strokeWidth="1.2" />
                    </svg>
                  ),
                },
              ].map((step) => (
                <div
                  key={step.num}
                  className={`method-sheet relative flex flex-col gap-4 border-l-2 ${step.border} pl-5 lg:pt-12 lg:pl-0 lg:border-l-0`}
                >
                  <div className="flex items-center gap-3 lg:absolute lg:top-0 lg:left-0">
                    <span
                      className={`inline-flex h-12 items-center bg-[#060a12] pr-3 font-serif text-4xl font-semibold tabular-nums ${step.role}`}
                    >
                      {step.num}
                    </span>
                    <span className="h-px flex-1 bg-[var(--color-rule)] lg:hidden" aria-hidden="true" />
                  </div>
                  <div className="pt-1 lg:pt-4">{step.svg}</div>
                  <h3 className="font-serif text-2xl sm:text-3xl font-semibold text-[#f1f5f9]">
                    {step.title}
                  </h3>
                  <p className="text-sm leading-relaxed text-[#a3b3c9]">{step.copy}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ══════════════════════════════════════════════════════════════════ */}
      {/* CHAPTER IV — "THE SEVEN DOSSIERS" (Film-Strip Reel)               */}
      {/* ══════════════════════════════════════════════════════════════════ */}
      <section
        id="chapter-files"
        className="relative border-b border-[var(--color-rule)] bg-[#0a101d] py-20 lg:py-24"
      >
        <div className="mx-auto max-w-6xl px-5 sm:px-8 lg:px-10">
          <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-[#f5b841]">
                Chapter IV · Campaign Reel
              </p>
              <h2 className="fluid-section-title mt-1 font-serif font-semibold text-[#f1f5f9]">
                The Seven Dossiers
              </h2>
            </div>
            <button
              type="button"
              onClick={() => {
                audioEngine.playSfx('click');
                onOpenCampaign();
              }}
              className="inline-flex w-fit items-center gap-2 font-mono text-[11px] uppercase tracking-[0.16em] text-[#fcd37d] hover:text-[#f1f5f9] cursor-pointer"
            >
              <span>Open Full Desk</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {/* Sprocket-edged horizontal film-strip */}
          <div className="overflow-x-auto pb-4">
            <div className="inline-flex min-w-full flex-col bg-[#060a12] border-y border-[var(--color-rule-strong)]">
              {/* Top film sprockets */}
              <div
                aria-hidden="true"
                className="flex h-5 items-center justify-around gap-6 border-b border-[var(--color-rule)] px-3"
              >
                {Array.from({ length: 18 }).map((_, i) => (
                  <span key={i} className="h-2.5 w-3.5 shrink-0 rounded-[2px] bg-[#10192b]" />
                ))}
              </div>

              {/* Frames */}
              <div className="flex gap-4 px-4 py-5">
                {reelItems.map((item) => {
                  const accent = getCaseMoodAccent(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        audioEngine.playSfx('click');
                        onOpenCampaign();
                      }}
                      className="group relative flex w-[232px] sm:w-[252px] shrink-0 flex-col overflow-hidden border bg-[#10192b] text-left cursor-pointer hover:border-[#f5b841]/70"
                      style={{ borderColor: item.unlocked ? `${accent}55` : 'var(--color-rule)' }}
                    >
                      <div className="relative h-36 w-full overflow-hidden bg-[#060a12]">
                        <SafeImage
                          src={item.coverImage}
                          alt={item.unlocked ? `Cover for Case ${item.num}: ${item.title}` : `Sealed Case ${item.num}`}
                          className={`h-full w-full object-cover object-center transition-transform duration-500 ${
                            item.unlocked
                              ? 'opacity-85 group-hover:scale-105'
                              : 'opacity-25 grayscale'
                          }`}
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-[#10192b] via-transparent to-transparent" />
                        <span className="vertical-stamp absolute right-2 top-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#a3b3c9] tabular-nums">
                          {item.num}
                        </span>
                        {!item.unlocked ? (
                          <div className="absolute inset-0 flex items-center justify-center">
                            <span className="inline-flex h-11 w-11 items-center justify-center rounded-full border-2 border-[#e63956]/75 bg-[#060a12]/85 text-[#f4516c] shadow-lg">
                              <Lock className="h-4 w-4" aria-hidden="true" />
                            </span>
                          </div>
                        ) : item.completed ? (
                          <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-sm border border-[#2dd4bf]/60 bg-[#060a12]/85 px-1.5 py-0.5 font-mono text-[11px] uppercase tracking-[0.14em] text-[#5eead4]">
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            {item.bestScore}/60
                          </span>
                        ) : null}
                      </div>

                      <div className="flex flex-1 flex-col justify-between gap-2 p-3.5">
                        <div>
                          <div className="flex items-center justify-between gap-2 font-mono text-[11px] uppercase tracking-[0.16em] text-[#64748b]">
                            <span style={{ color: accent }}>LVL {String(item.level).padStart(2, '0')}</span>
                            <span>{item.difficulty}</span>
                          </div>
                          <h3 className="mt-1 font-serif text-lg font-semibold leading-tight text-[#f1f5f9] group-hover:text-[#fcd37d]">
                            {item.title}
                          </h3>
                        </div>
                        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#a3b3c9]">
                          {item.unlocked ? 'Open in Headquarters →' : item.unlockRequirement}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Bottom film sprockets */}
              <div
                aria-hidden="true"
                className="flex h-5 items-center justify-around gap-6 border-t border-[var(--color-rule)] px-3"
              >
                {Array.from({ length: 18 }).map((_, i) => (
                  <span key={i} className="h-2.5 w-3.5 shrink-0 rounded-[2px] bg-[#10192b]" />
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ══════════════════════════════════════════════════════════════════ */}
      {/* CHAPTER V — "THE LEDGER & ENTRY" (Accounting Sheet + Footer)      */}
      {/* ══════════════════════════════════════════════════════════════════ */}
      <section id="chapter-ledger" className="bg-[#060a12] py-20 lg:py-24">
        <div className="mx-auto max-w-5xl px-5 sm:px-8">
          <div className="grid gap-12 lg:grid-cols-[1.15fr_0.85fr] lg:items-start">
            {/* Punched accounting sheet */}
            <div className="registration-marks punched-rail border border-[var(--color-rule-strong)] bg-[#10192b] pl-8 pr-5 py-6 sm:pl-12 sm:pr-8 sm:py-8">
              <div className="flex items-center justify-between border-b border-[var(--color-rule)] pb-3">
                <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-[#f5b841]">
                  Chapter V · Deterministic Scoring
                </p>
                <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#64748b] tabular-nums">
                  Max 60 Pts
                </span>
              </div>

              <div className="mt-4 divide-y divide-[var(--color-rule)]">
                {LEDGER_ROWS.map((row) => (
                  <div key={row.code} className="flex items-center justify-between gap-4 py-3.5">
                    <div className="flex items-center gap-3.5">
                      <span className="font-mono text-[11px] tracking-[0.16em] text-[#64748b] tabular-nums">
                        {row.code}
                      </span>
                      <span className="text-sm text-[#f1f5f9]">{row.rule}</span>
                    </div>
                    <span className={`font-mono text-base font-semibold tabular-nums ${row.tone}`}>
                      {row.pts}
                    </span>
                  </div>
                ))}
              </div>

              <div className="mt-5 flex items-center justify-between border-t border-[var(--color-rule-strong)] pt-4 font-mono text-[11px] uppercase tracking-[0.16em]">
                <span className="text-[#a3b3c9]">Maximum Deterministic Case Score</span>
                <span className="text-[#fcd37d] tabular-nums">60 / 60</span>
              </div>
            </div>

            {/* Repeat Entry CTA */}
            <div className="flex flex-col gap-5 lg:pt-4">
              <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-[#2dd4bf]">
                Ready to Begin
              </p>
              <h2 className="fluid-section-title font-serif font-semibold leading-[1.04] text-[#f1f5f9]">
                Seven files wait on the desk.
              </h2>
              <p className="text-sm leading-relaxed text-[#a3b3c9]">
                Play immediately as a guest or sign in to preserve career XP, unlocked dossiers,
                and forensic honors across devices.
              </p>
              <div className="flex flex-wrap items-center gap-4 pt-2">
                <MagneticButton
                  type="button"
                  onClick={() => {
                    audioEngine.unlockAndStartAmbience();
                    audioEngine.playSfx('open');
                    onStartInvestigation();
                  }}
                  disabled={isStarting}
                  className="rounded-sm border border-[#f4516c]/70 bg-[#e63956] px-6 py-3.5 text-sm font-semibold tracking-wide text-[#f1f5f9] hover:bg-[#f4516c] disabled:opacity-60 cursor-pointer"
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{isStarting ? 'Opening File…' : 'Open Case 0427'}</span>
                </MagneticButton>
                <button
                  type="button"
                  onClick={() => {
                    audioEngine.playSfx('click');
                    onOpenCampaign();
                  }}
                  className="border-b border-[#2dd4bf]/50 pb-1 font-mono text-[11px] uppercase tracking-[0.14em] text-[#5eead4] hover:border-[#5eead4] cursor-pointer"
                >
                  Browse Headquarters
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Clean minimal footer (no stale version strings) */}
      <footer className="border-t border-[var(--color-rule)] bg-[#060a12] py-8">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-5 sm:flex-row sm:items-center sm:justify-between sm:px-8 lg:px-10">
          <p className="font-serif text-base text-[#a3b3c9]">The Unreliable Narrator</p>
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">
            Archive Division · Server-Verified Deductions · 7 Playable Cases
          </p>
        </div>
      </footer>
    </div>
  );
}
