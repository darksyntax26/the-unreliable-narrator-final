import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Award,
  Check,
  Film,
  Lightbulb,
  Lock,
  Play,
  Radar,
  RotateCcw,
  Star,
  Users,
  X,
} from 'lucide-react';
import { ASSETS } from '../lib/assets';
import { audioEngine } from '../lib/audio';
import {
  getCaseMoodAccent,
  gsap,
  MOTION_DURATION,
  MOTION_EASE,
  useGSAP,
  useReducedMotion,
} from '../lib/motion';
import type { CampaignCaseSummary, CaseId, PublicCaseInfo, PublicPlayerProfile } from '../types/game';
import { MagneticButton } from './CinematicMotion';
import { SafeImage } from './SafeImage';

interface HeadquartersPageProps {
  cases: CampaignCaseSummary[];
  profile: PublicPlayerProfile | null;
  newlyUnlockedCaseIds: CaseId[];
  activeSessionCaseInfo: PublicCaseInfo | null;
  hasActiveSession: boolean;
  activeSessionCompleted?: boolean;
  onViewActiveResults?: () => void;
  isStarting: boolean;
  startingCaseId: CaseId | null;
  onStartCase: (caseId: CaseId) => void;
  onContinueSession: () => void;
  onReplayIntro: () => void;
  onOpenArchiveOverview: () => void;
  onOpenCoopRooms?: () => void;
}

const DIFFICULTY_ACCENT: Record<string, string> = {
  Easy: 'text-[#5eead4] border-[#2dd4bf]/45 bg-[#2dd4bf]/10',
  Medium: 'text-[#fcd37d] border-[#f5b841]/45 bg-[#f5b841]/10',
  Hard: 'text-[#fdba74] border-[#fb923c]/45 bg-[#fb923c]/10',
  Expert: 'text-[#fda4af] border-[#e63956]/50 bg-[#e63956]/10',
  Master: 'text-[#93c5fd] border-[#60a5fa]/45 bg-[#60a5fa]/10',
  Final: 'text-[#f1f5f9] border-[#f5b841]/70 bg-[#e63956]/25',
};

export function HeadquartersPage({
  cases,
  profile,
  newlyUnlockedCaseIds,
  activeSessionCaseInfo,
  hasActiveSession,
  activeSessionCompleted = false,
  onViewActiveResults,
  isStarting,
  startingCaseId,
  onStartCase,
  onContinueSession,
  onReplayIntro,
  onOpenArchiveOverview,
  onOpenCoopRooms,
}: HeadquartersPageProps) {
  const scopeRef = useRef<HTMLDivElement | null>(null);
  const deskCardRef = useRef<HTMLDivElement | null>(null);
  const honorsRef = useRef<HTMLDivElement | null>(null);
  const waxLeftRef = useRef<SVGPathElement | null>(null);
  const waxRightRef = useRef<SVGPathElement | null>(null);
  const crackedSetRef = useRef<Set<string>>(new Set());
  const [achievementsOpen, setAchievementsOpen] = useState(false);
  const reduced = useReducedMotion();

  // Default featured dossier: active session if incomplete, else next unlocked uncompleted, else first unlocked
  const defaultFeaturedId = useMemo(() => {
    if (cases.length === 0) return null;
    if (hasActiveSession && activeSessionCaseInfo && !activeSessionCompleted) {
      return activeSessionCaseInfo.caseId;
    }
    const nextUnlocked = cases.find((c) => c.unlocked && !c.completed);
    if (nextUnlocked) return nextUnlocked.caseId;
    const newly = cases.find((c) => newlyUnlockedCaseIds.includes(c.caseId));
    if (newly) return newly.caseId;
    return cases[0].caseId;
  }, [cases, hasActiveSession, activeSessionCaseInfo, activeSessionCompleted, newlyUnlockedCaseIds]);

  const [selectedCaseId, setSelectedCaseId] = useState<CaseId | null>(defaultFeaturedId);

  useEffect(() => {
    if (!selectedCaseId || !cases.some((c) => c.caseId === selectedCaseId)) {
      setSelectedCaseId(defaultFeaturedId);
    }
  }, [cases, selectedCaseId, defaultFeaturedId]);

  const featuredCase =
    cases.find((c) => c.caseId === selectedCaseId) ??
    cases.find((c) => c.caseId === defaultFeaturedId) ??
    cases[0] ??
    null;

  // Next unlocked uncompleted case for Smart Hero CTA when active session is already revealed
  const nextOpenCase = useMemo(
    () =>
      cases.find(
        (c) => c.unlocked && !c.completed && c.caseId !== activeSessionCaseInfo?.caseId,
      ) ?? null,
    [cases, activeSessionCaseInfo],
  );

  // Slide featured dossier smoothly on selection change
  useGSAP(
    () => {
      if (reduced || !deskCardRef.current) return;
      try {
        gsap.fromTo(
          deskCardRef.current,
          { opacity: 0.72, y: 10 },
          { opacity: 1, y: 0, duration: MOTION_DURATION.panel, ease: MOTION_EASE.panel },
        );
      } catch {
        // fail open
      }
    },
    { scope: scopeRef, dependencies: [featuredCase?.caseId, reduced] },
  );

  // One-shot wax-seal crack animation on newly unlocked cases
  useGSAP(
    () => {
      if (!featuredCase) return;
      if (!newlyUnlockedCaseIds.includes(featuredCase.caseId)) return;
      if (crackedSetRef.current.has(featuredCase.caseId)) return;
      crackedSetRef.current.add(featuredCase.caseId);
      if (reduced || !waxLeftRef.current || !waxRightRef.current) return;

      try {
        const tl = gsap.timeline({ delay: 0.18 });
        tl.to(waxLeftRef.current, {
          x: -10,
          y: 4,
          rotate: -18,
          opacity: 0,
          transformOrigin: 'center center',
          duration: 0.52,
          ease: 'power3.out',
        }).to(
          waxRightRef.current,
          {
            x: 10,
            y: 6,
            rotate: 16,
            opacity: 0,
            transformOrigin: 'center center',
            duration: 0.52,
            ease: 'power3.out',
          },
          '<',
        );
      } catch {
        // fail open
      }
    },
    { scope: scopeRef, dependencies: [featuredCase?.caseId, newlyUnlockedCaseIds, reduced] },
  );

  // Honors modal entrance
  useGSAP(
    () => {
      if (!achievementsOpen || reduced || !honorsRef.current) return;
      try {
        gsap.fromTo(
          honorsRef.current,
          { opacity: 0, y: 12, scale: 0.97 },
          { opacity: 1, y: 0, scale: 1, duration: MOTION_DURATION.panel, ease: MOTION_EASE.panel },
        );
      } catch {
        // fail open
      }
    },
    { scope: scopeRef, dependencies: [achievementsOpen, reduced] },
  );

  useEffect(() => {
    if (!achievementsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAchievementsOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [achievementsOpen]);

  const unlockedCount = profile?.achievements.filter((a) => a.unlocked).length ?? 0;
  const totalAchievements = profile?.achievements.length ?? 8;
  const totalAttempts = cases.reduce((acc, c) => acc + c.attempts, 0);
  const perfectCount = profile?.perfectCaseIds.length ?? 0;

  const featuredAccent = getCaseMoodAccent(featuredCase?.caseId);
  const featuredCover = featuredCase
    ? ASSETS.caseCovers[featuredCase.coverAssetKey] ?? ASSETS.heroCourtyard
    : ASSETS.heroCourtyard;
  const featuredReqCase = featuredCase?.unlockRequiresCaseId
    ? cases.find((c) => c.caseId === featuredCase.unlockRequiresCaseId)
    : null;
  const featuredIsJustUnlocked = featuredCase
    ? newlyUnlockedCaseIds.includes(featuredCase.caseId)
    : false;
  const featuredIsStarting = Boolean(
    featuredCase && isStarting && startingCaseId === featuredCase.caseId,
  );

  return (
    <div ref={scopeRef} className="mx-auto max-w-7xl px-4 py-7 sm:px-6 lg:px-8 animate-fade-in">
      {/* Compact Command Room Header + Career Strip */}
      <section className="registration-marks relative overflow-hidden border border-[var(--color-rule)] bg-[#10192b]">
        <div className="absolute inset-0">
          <SafeImage
            src={ASSETS.hqArchiveHero}
            alt="Detective Archive Command Centre"
            fallbackLabel="Investigation Headquarters"
            className="h-full w-full object-cover object-center opacity-28 [filter:saturate(0.7)_contrast(1.05)]"
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(560px circle at 82% 20%, rgba(245,184,65,0.12), transparent 60%), linear-gradient(95deg, rgba(6,10,18,0.96) 0%, rgba(10,16,29,0.88) 55%, rgba(10,16,29,0.72) 100%)',
            }}
          />
        </div>

        <div className="relative z-10 p-6 sm:p-8">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-[#f5b841]">
                Investigation Headquarters · Desk of Dossiers
              </p>
              <h1 className="fluid-page-title mt-1.5 font-serif font-semibold text-[#f1f5f9]">
                Command Room
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {/* Smart primary hero CTA */}
              {hasActiveSession && activeSessionCaseInfo && !activeSessionCompleted && (
                <MagneticButton
                  type="button"
                  onClick={() => {
                    audioEngine.playSfx('open');
                    onContinueSession();
                  }}
                  className="rounded-sm bg-[#e63956] px-5 py-2.5 text-xs font-semibold uppercase tracking-[0.1em] text-[#f1f5f9] hover:bg-[#f4516c] cursor-pointer"
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Continue Case {activeSessionCaseInfo.caseNumber}</span>
                </MagneticButton>
              )}

              {hasActiveSession && activeSessionCaseInfo && activeSessionCompleted && (
                <>
                  {onViewActiveResults && (
                    <MagneticButton
                      type="button"
                      onClick={() => {
                        audioEngine.playSfx('click');
                        onViewActiveResults();
                      }}
                      className="rounded-sm border border-[#2dd4bf]/60 bg-[#17233a] px-4 py-2.5 text-xs font-semibold uppercase tracking-[0.1em] text-[#5eead4] hover:bg-[#1f2f4c] cursor-pointer"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>View Results ({activeSessionCaseInfo.caseNumber})</span>
                    </MagneticButton>
                  )}
                  {nextOpenCase && (
                    <MagneticButton
                      type="button"
                      disabled={isStarting}
                      onClick={() => {
                        audioEngine.unlockAndStartAmbience();
                        audioEngine.playSfx('open');
                        onStartCase(nextOpenCase.caseId);
                      }}
                      className="rounded-sm bg-[#e63956] px-5 py-2.5 text-xs font-semibold uppercase tracking-[0.1em] text-[#f1f5f9] hover:bg-[#f4516c] disabled:opacity-60 cursor-pointer"
                    >
                      <span>Open Case {nextOpenCase.caseNumber}</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </MagneticButton>
                  )}
                </>
              )}

              <button
                type="button"
                onClick={() => {
                  audioEngine.playSfx('click');
                  setAchievementsOpen(true);
                }}
                className="inline-flex items-center gap-2 rounded-sm border border-[var(--color-rule)] bg-[#0a101d]/90 px-3.5 py-2.5 text-xs font-medium text-[#fcd37d] hover:border-[#f5b841]/60 cursor-pointer"
              >
                <Award className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="tabular-nums">
                  Honors ({unlockedCount}/{totalAchievements})
                </span>
              </button>

              {onOpenCoopRooms && (
                <button
                  type="button"
                  onClick={() => {
                    audioEngine.playSfx('click');
                    onOpenCoopRooms();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-sm border border-[var(--color-rule)] bg-[#0a101d]/90 px-3.5 py-2.5 text-xs text-[#5eead4] hover:border-[#2dd4bf]/60 cursor-pointer"
                >
                  <Users className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Co-op Rooms</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  audioEngine.playSfx('click');
                  onReplayIntro();
                }}
                className="inline-flex items-center gap-1.5 rounded-sm border border-[var(--color-rule)] bg-[#0a101d]/90 px-3.5 py-2.5 text-xs text-[#a3b3c9] hover:border-[var(--color-rule-strong)] hover:text-[#f1f5f9] cursor-pointer"
              >
                <Film className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Replay Intro</span>
              </button>
            </div>
          </div>

          {/* Compact Career XP + Amber Tool Tokens */}
          {profile && (
            <div className="mt-6 grid gap-6 border-t border-[var(--color-rule)] pt-5 lg:grid-cols-12 items-end">
              <div className="lg:col-span-5">
                <div className="flex items-baseline justify-between gap-4">
                  <div>
                    <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">
                      Career Rank · Tier {profile.careerRank.level}
                    </p>
                    <p className="mt-0.5 font-serif text-2xl font-medium text-[#fcd37d]">
                      {profile.careerRank.title}
                    </p>
                  </div>
                  <p className="font-mono text-xs text-[#f1f5f9] tabular-nums">
                    {profile.xp} XP
                    {profile.careerRank.nextRankXp !== null && (
                      <span className="text-[#64748b]"> / {profile.careerRank.nextRankXp}</span>
                    )}
                  </p>
                </div>
                <div className="mt-2.5 h-[3px] w-full overflow-hidden rounded-full bg-[#060a12]">
                  <div
                    className="h-full bg-[#f5b841] transition-all duration-500"
                    style={{ width: `${profile.careerRank.progressPercent}%` }}
                  />
                </div>
              </div>

              <dl className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-x-5 gap-y-4 text-xs lg:border-l border-[var(--color-rule)] lg:pl-6">
                <div>
                  <dt className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">
                    Closed
                  </dt>
                  <dd className="mt-1 font-mono text-lg text-[#5eead4] tabular-nums">
                    {profile.totalCasesCompleted}/{cases.length}
                  </dd>
                </div>
                <div>
                  <dt className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">
                    Perfect
                  </dt>
                  <dd className="mt-1 font-mono text-lg text-[#fcd37d] tabular-nums">
                    {perfectCount}
                  </dd>
                </div>
                <div>
                  <dt className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">
                    Started
                  </dt>
                  <dd className="mt-1 font-mono text-lg text-[#f1f5f9] tabular-nums">
                    {totalAttempts}
                  </dd>
                </div>
                <div>
                  <dt className="inline-flex items-center gap-1 font-mono text-[11px] uppercase tracking-[0.14em] text-[#f5b841]">
                    <Lightbulb className="h-3 w-3" aria-hidden="true" />
                    <span>Hints</span>
                  </dt>
                  <dd className="mt-1 font-mono text-lg text-[#fcd37d] tabular-nums">
                    {profile.inventory.hintTokens}
                  </dd>
                </div>
                <div>
                  <dt className="inline-flex items-center gap-1 font-mono text-[11px] uppercase tracking-[0.14em] text-[#f5b841]">
                    <Radar className="h-3 w-3" aria-hidden="true" />
                    <span>Scan</span>
                  </dt>
                  <dd className="mt-1 font-mono text-lg text-[#fcd37d] tabular-nums">
                    {profile.inventory.scannerCharges}
                  </dd>
                </div>
                <div>
                  <dt className="inline-flex items-center gap-1 font-mono text-[11px] uppercase tracking-[0.14em] text-[#f5b841]">
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    <span>Retry</span>
                  </dt>
                  <dd className="mt-1 font-mono text-lg text-[#fcd37d] tabular-nums">
                    {profile.inventory.retryTokens}
                  </dd>
                </div>
              </dl>
            </div>
          )}
        </div>
      </section>

      {/* Asymmetric Desk of Dossiers: Featured Dossier (left) + Overlapping File Tabs (right) */}
      <section className="mt-8" aria-labelledby="campaign-heading">
        <div className="mb-5 flex flex-col gap-2 border-b border-[var(--color-rule)] pb-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-[#2dd4bf]">
              Active &amp; Sealed Files · {cases.length} Dossiers
            </p>
            <h2
              id="campaign-heading"
              className="mt-0.5 font-serif text-3xl sm:text-4xl font-semibold text-[#f1f5f9]"
            >
              Desk of Dossiers
            </h2>
          </div>
          <button
            type="button"
            onClick={onOpenArchiveOverview}
            className="text-xs font-mono uppercase tracking-[0.14em] text-[#a3b3c9] underline decoration-[#f5b841]/45 underline-offset-4 hover:text-[#fcd37d] self-start sm:self-auto cursor-pointer"
          >
            Welcome Overview
          </button>
        </div>

        <div className="grid gap-6 lg:grid-cols-12 items-start">
          {/* LEFT: Large Tactile Featured Dossier */}
          {featuredCase && (
            <div
              ref={deskCardRef}
              className="registration-marks relative lg:col-span-7 xl:col-span-8 overflow-hidden border bg-[#10192b] shadow-2xl"
              style={{ borderColor: featuredCase.unlocked ? `${featuredAccent}66` : 'var(--color-rule)' }}
            >
              <div className="relative aspect-[16/9] max-h-[420px] w-full overflow-hidden bg-[#060a12]">
                <SafeImage
                  src={featuredCover}
                  alt={featuredCase.unlocked ? featuredCase.caseTitle : 'Sealed dossier'}
                  fallbackLabel={featuredCase.caseTitle}
                  className={`h-full w-full object-cover object-center transition-transform duration-700 ${
                    featuredCase.unlocked ? '' : 'grayscale brightness-[0.28] contrast-110'
                  }`}
                />
                <div
                  className="absolute inset-0"
                  style={{
                    background: `radial-gradient(500px circle at 20% 20%, ${featuredAccent}22, transparent 58%), linear-gradient(180deg, rgba(6,10,18,0.28) 0%, rgba(16,25,43,0.96) 100%)`,
                  }}
                />

                {/* Top stamps */}
                <div className="absolute left-4 right-4 top-4 flex flex-wrap items-center justify-between gap-2">
                  <span className="border border-[var(--color-rule-strong)] bg-[#060a12]/90 px-2.5 py-1 font-mono text-[11px] uppercase tracking-[0.16em] text-[#f1f5f9] tabular-nums">
                    LVL 0{featuredCase.levelNumber} · CASE {featuredCase.caseNumber}
                  </span>
                  <span
                    className={`border px-2.5 py-1 font-mono text-[11px] uppercase tracking-[0.16em] ${
                      DIFFICULTY_ACCENT[featuredCase.difficulty] ?? DIFFICULTY_ACCENT.Easy
                    }`}
                  >
                    {featuredCase.difficulty}
                  </span>
                </div>

                {/* Vertical rotated archive stamp */}
                <span
                  aria-hidden="true"
                  className="vertical-stamp hidden sm:block absolute right-4 bottom-4 font-mono text-[11px] uppercase tracking-[0.15em] text-[#a3b3c9]/65"
                >
                  DOSSIER {featuredCase.caseNumber}
                </span>

                {/* Locked overlay */}
                {!featuredCase.unlocked && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#060a12]/52 px-6 text-center">
                    <span className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-[#e63956]/75 bg-[#0a101d]/90 text-[#f4516c] shadow-xl">
                      <Lock className="h-6 w-6" aria-hidden="true" />
                    </span>
                    <p className="mt-3 font-mono text-[11px] uppercase tracking-[0.15em] text-[#f1f5f9]">
                      Sealed File
                    </p>
                    <p className="mt-1 text-xs text-[#a3b3c9]">
                      Close Level 0{featuredReqCase?.levelNumber ?? featuredCase.levelNumber - 1}{' '}
                      (2+ lies) to crack this seal.
                    </p>
                  </div>
                )}

                {/* One-shot cracking wax seal for newly unlocked case */}
                {featuredIsJustUnlocked && featuredCase.unlocked && !featuredCase.completed && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 flex items-center justify-center"
                  >
                    <svg viewBox="0 0 80 80" className="h-20 w-20 drop-shadow-2xl">
                      <path
                        ref={waxLeftRef}
                        d="M40 8 A32 32 0 0 0 40 72 L36 46 L42 36 Z"
                        fill="#e63956"
                        stroke="#f4516c"
                        strokeWidth="1.5"
                      />
                      <path
                        ref={waxRightRef}
                        d="M40 8 A32 32 0 0 1 40 72 L42 36 L36 46 Z"
                        fill="#b82942"
                        stroke="#f4516c"
                        strokeWidth="1.5"
                      />
                    </svg>
                  </div>
                )}

                {/* Cleared / Unsealed bottom-left stamp */}
                <div className="absolute bottom-4 left-4 flex items-center gap-2">
                  {featuredCase.completed && (
                    <span className="inline-flex items-center gap-1.5 border border-[#2dd4bf]/65 bg-[#060a12]/90 px-2.5 py-1 font-mono text-[11px] uppercase tracking-[0.14em] text-[#5eead4]">
                      {featuredCase.perfectCleared ? (
                        <Star className="h-3.5 w-3.5 fill-[#f5b841] text-[#f5b841]" aria-hidden="true" />
                      ) : (
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {featuredCase.perfectCleared
                        ? '60/60 Verified'
                        : `Cleared · ${featuredCase.bestScore}/60`}
                    </span>
                  )}
                  {featuredIsJustUnlocked && !featuredCase.completed && (
                    <span className="rubber-stamp border-[#f5b841] bg-[#060a12]/90 px-2.5 py-1 text-[11px] text-[#fcd37d]">
                      Unsealed
                    </span>
                  )}
                </div>
              </div>

              {/* Dossier details */}
              <div className="punched-rail pl-8 pr-6 py-6 sm:pl-10 sm:pr-8">
                <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#a3b3c9]">
                  {featuredCase.unlocked
                    ? featuredCase.location
                    : 'Location classified until prerequisite cleared'}
                </p>
                <h3 className="mt-1 font-serif text-3xl sm:text-4xl font-semibold text-[#f1f5f9]">
                  {featuredCase.caseTitle}
                </h3>
                <p className="mt-2.5 text-sm leading-relaxed text-[#a3b3c9]">
                  {featuredCase.unlocked
                    ? featuredCase.briefDescription
                    : 'Complete the preceding investigation to break the archive seal and inspect this dossier.'}
                </p>

                {featuredCase.unlocked && featuredCase.objectives.length > 0 && (
                  <div className="mt-5 border-t border-[var(--color-rule)] pt-4">
                    <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#f5b841]">
                      Investigation Objectives
                    </p>
                    <ul className="mt-2.5 space-y-1.5 text-xs text-[#a3b3c9]">
                      {featuredCase.objectives.slice(0, 4).map((obj, idx) => (
                        <li key={idx} className="flex items-start gap-2.5">
                          <span className="font-mono text-[11px] text-[#64748b] tabular-nums mt-0.5">
                            0{idx + 1}
                          </span>
                          <span>{obj}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <dl className="mt-5 grid grid-cols-3 gap-4 border-y border-[var(--color-rule)] py-3 text-xs">
                  <div>
                    <dt className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">
                      Exhibits
                    </dt>
                    <dd className="mt-0.5 font-mono text-base text-[#f1f5f9] tabular-nums">
                      {featuredCase.exhibitCount}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">
                      Witnesses
                    </dt>
                    <dd className="mt-0.5 font-mono text-base text-[#f1f5f9] tabular-nums">
                      {featuredCase.witnessCount}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">
                      Personal Best
                    </dt>
                    <dd className="mt-0.5 font-mono text-base text-[#fcd37d] tabular-nums">
                      {featuredCase.attempts > 0 ? `${featuredCase.bestScore} / 60` : 'Unopened'}
                    </dd>
                  </div>
                </dl>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
                  <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#64748b]">
                    {featuredCase.unlocked
                      ? `${featuredCase.objectives.length} objectives · 3 intentional lies`
                      : 'Restricted Archive'}
                  </span>
                  <button
                    type="button"
                    disabled={!featuredCase.unlocked || isStarting}
                    onClick={() => {
                      audioEngine.unlockAndStartAmbience();
                      audioEngine.playSfx('open');
                      onStartCase(featuredCase.caseId);
                    }}
                    className={`inline-flex items-center gap-2 rounded-sm px-6 py-3 text-xs font-semibold uppercase tracking-[0.1em] whitespace-nowrap cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 ${
                      featuredCase.unlocked
                        ? 'bg-[#e63956] text-[#f1f5f9] hover:bg-[#f4516c]'
                        : 'border border-[var(--color-rule)] bg-[#0a101d] text-[#64748b]'
                    }`}
                  >
                    {featuredCase.unlocked ? (
                      <>
                        <span>
                          {featuredIsStarting
                            ? 'Unsealing…'
                            : featuredCase.completed
                              ? 'Replay File'
                              : 'Open Dossier'}
                        </span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </>
                    ) : (
                      <>
                        <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Locked</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* RIGHT: Overlapping Stacked File Tabs (All 7 Cases) */}
          <div
            role="tablist"
            aria-label="Campaign dossier file tabs"
            className="flex flex-col lg:col-span-5 xl:col-span-4"
          >
            {cases.map((mission, idx) => {
              const isSelected = featuredCase?.caseId === mission.caseId;
              const isJustUnlocked = newlyUnlockedCaseIds.includes(mission.caseId);
              const accent = getCaseMoodAccent(mission.caseId);
              return (
                <button
                  key={mission.caseId}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => {
                    audioEngine.playSfx('click');
                    setSelectedCaseId(mission.caseId);
                  }}
                  style={{
                    borderLeftColor: isSelected ? accent : mission.unlocked ? `${accent}66` : 'var(--color-rule)',
                    zIndex: isSelected ? 20 : 10 + idx,
                  }}
                  className={`group relative flex items-center justify-between gap-3 border border-l-[3px] px-4 py-3.5 text-left transition-transform duration-200 cursor-pointer ${
                    idx > 0 ? '-mt-px' : ''
                  } ${
                    isSelected
                      ? 'bg-[#17233a] border-[var(--color-rule-strong)] lg:-translate-x-2 shadow-xl'
                      : isJustUnlocked
                        ? 'bg-[#10192b] border-[#f5b841]/70 animate-unlock-pulse hover:bg-[#17233a]'
                        : 'bg-[#0a101d] border-[var(--color-rule)] hover:bg-[#10192b]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] uppercase tracking-[0.16em]">
                      <span className="tabular-nums" style={{ color: mission.unlocked ? accent : '#64748b' }}>
                        LVL 0{mission.levelNumber}
                      </span>
                      <span className="text-[#64748b] tabular-nums">#{mission.caseNumber}</span>
                      <span
                        className={`rounded-sm border px-1.5 py-px ${
                          DIFFICULTY_ACCENT[mission.difficulty] ?? DIFFICULTY_ACCENT.Easy
                        }`}
                      >
                        {mission.difficulty}
                      </span>
                    </div>
                    <p
                      className={`mt-1 truncate font-serif text-lg font-semibold ${
                        isSelected
                          ? 'text-[#f1f5f9]'
                          : mission.unlocked
                            ? 'text-[#e2e8f0] group-hover:text-[#fcd37d]'
                            : 'text-[#64748b]'
                      }`}
                    >
                      {mission.caseTitle}
                    </p>
                  </div>

                  <div className="shrink-0 text-right">
                    {!mission.unlocked ? (
                      <span className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[#e63956]/50 bg-[#060a12] text-[#f4516c]">
                        <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                    ) : mission.completed ? (
                      <span className="font-mono text-[11px] font-medium text-[#5eead4] tabular-nums">
                        {mission.bestScore}/60
                      </span>
                    ) : isJustUnlocked ? (
                      <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#fcd37d]">
                        New
                      </span>
                    ) : (
                      <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#a3b3c9]">
                        Open
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Honors / Achievements Modal */}
      {achievementsOpen && profile && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setAchievementsOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#060a12]/88 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="achievements-modal-title"
        >
          <div
            ref={honorsRef}
            className="registration-marks w-full max-w-lg border border-[var(--color-rule-strong)] bg-[#10192b] p-6 shadow-2xl max-h-[85vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-[var(--color-rule)] pb-4">
              <div>
                <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-[#f5b841]">
                  Archival Service Record
                </p>
                <h2
                  id="achievements-modal-title"
                  className="mt-1 font-serif text-2xl font-semibold text-[#f1f5f9]"
                >
                  Honors ({unlockedCount} / {totalAchievements})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setAchievementsOpen(false)}
                aria-label="Close honors"
                className="rounded-sm p-1.5 text-[#a3b3c9] hover:bg-[#1f2f4c] hover:text-[#f1f5f9] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <ul className="mt-4 divide-y border-[var(--color-rule)]">
              {profile.achievements.map((ach) => (
                <li
                  key={ach.id}
                  className={`flex items-start gap-3.5 py-3.5 border-[var(--color-rule)] ${
                    ach.unlocked ? '' : 'opacity-50'
                  }`}
                >
                  <div
                    className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border ${
                      ach.unlocked
                        ? 'border-[#f5b841]/70 bg-[#f5b841]/12 text-[#fcd37d]'
                        : 'border-[var(--color-rule)] bg-[#0a101d] text-[#64748b]'
                    }`}
                  >
                    {ach.unlocked ? (
                      <Award className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </div>
                  <div>
                    <p
                      className={`text-sm font-medium ${
                        ach.unlocked ? 'text-[#f1f5f9]' : 'text-[#a3b3c9]'
                      }`}
                    >
                      {ach.title}
                    </p>
                    <p className="mt-0.5 text-xs leading-relaxed text-[#a3b3c9]">
                      {ach.description}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
