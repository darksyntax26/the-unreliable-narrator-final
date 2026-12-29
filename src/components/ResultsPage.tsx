import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Award,
  Check,
  Compass,
  FastForward,
  Lightbulb,
  Radar,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { gsap, MOTION_EASE, useGSAP, useReducedMotion } from '../lib/motion';
import type { CaseId, RevealPayload, WitnessProfile } from '../types/game';
import { WitnessPortrait } from './WitnessPortrait';

interface ResultsPageProps {
  reveal: RevealPayload;
  witnesses?: WitnessProfile[];
  onPlayAgain: () => void;
  onReturnToHq?: () => void;
  onStartNextCase?: (caseId: CaseId) => void;
  isRestarting: boolean;
}

export function ResultsPage({
  reveal,
  witnesses = [],
  onPlayAgain,
  onReturnToHq,
  onStartNextCase,
  isRestarting,
}: ResultsPageProps) {
  const { score, rewards } = reveal;
  const reduced = useReducedMotion();
  const scopeRef = useRef<HTMLDivElement | null>(null);
  const xpBarRef = useRef<HTMLDivElement | null>(null);
  const totalItems = reveal.lieLedger.length + reveal.trueStatements.length;

  const [skipped, setSkipped] = useState<boolean>(reduced);
  const [revealedCount, setRevealedCount] = useState<number>(() => (reduced ? totalItems : 0));
  const [displayScore, setDisplayScore] = useState<number>(() => (reduced ? score.totalScore : 0));
  const [confessionChars, setConfessionChars] = useState<number>(() =>
    reduced ? reveal.confession.length : 0,
  );
  const [showBadges, setShowBadges] = useState<boolean>(reduced);

  const showFullReport = skipped || reduced;

  // Fail-open sequential reveal orchestrator
  useEffect(() => {
    if (showFullReport) {
      setRevealedCount(totalItems);
      setDisplayScore(score.totalScore);
      setConfessionChars(reveal.confession.length);
      setShowBadges(true);
      return;
    }

    let cancelled = false;
    const timers: number[] = [];

    // 1. Sequential statement reveal (280ms apart)
    for (let i = 1; i <= totalItems; i++) {
      timers.push(
        window.setTimeout(() => {
          if (!cancelled) setRevealedCount(i);
        }, i * 240),
      );
    }

    // 2. Score count-up (0 -> totalScore)
    const countStart = 200;
    const countDuration = 1100;
    const countBegin = performance.now();
    let rafId = 0;
    const tickScore = (now: number) => {
      if (cancelled) return;
      const elapsed = now - countBegin - countStart;
      if (elapsed <= 0) {
        rafId = window.requestAnimationFrame(tickScore);
        return;
      }
      const t = Math.min(1, elapsed / countDuration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplayScore(Math.round(score.totalScore * eased));
      if (t < 1) {
        rafId = window.requestAnimationFrame(tickScore);
      }
    };
    rafId = window.requestAnimationFrame(tickScore);

    // 3. Badges pop-in
    timers.push(
      window.setTimeout(() => {
        if (!cancelled) setShowBadges(true);
      }, totalItems * 240 + 180),
    );

    // 4. Typing Narrator Confession
    let typingTimer: number | null = null;
    timers.push(
      window.setTimeout(() => {
        if (cancelled) return;
        const step = Math.max(3, Math.ceil(reveal.confession.length / 70));
        typingTimer = window.setInterval(() => {
          setConfessionChars((prev) => {
            const next = prev + step;
            if (next >= reveal.confession.length) {
              if (typingTimer) window.clearInterval(typingTimer);
              return reveal.confession.length;
            }
            return next;
          });
        }, 20);
      }, totalItems * 240 + 260),
    );

    // Hard fail-open safety timer
    timers.push(
      window.setTimeout(() => {
        if (!cancelled) {
          setRevealedCount(totalItems);
          setDisplayScore(score.totalScore);
          setConfessionChars(reveal.confession.length);
          setShowBadges(true);
        }
      }, 4200),
    );

    return () => {
      cancelled = true;
      timers.forEach((t) => window.clearTimeout(t));
      window.cancelAnimationFrame(rafId);
      if (typingTimer) window.clearInterval(typingTimer);
    };
  }, [showFullReport, totalItems, score.totalScore, reveal.confession.length]);

  // Smooth XP bar fill
  useGSAP(
    () => {
      const bar = xpBarRef.current;
      if (!bar || !rewards?.passed) return;
      const targetPct = Math.max(0, Math.min(100, rewards.updatedProfile.careerRank.progressPercent));
      if (showFullReport) {
        gsap.set(bar, { scaleX: targetPct / 100, transformOrigin: 'left center' });
        return;
      }
      try {
        gsap.fromTo(
          bar,
          { scaleX: 0, transformOrigin: 'left center' },
          {
            scaleX: targetPct / 100,
            duration: 0.9,
            delay: 0.35,
            ease: MOTION_EASE.panel,
          },
        );
      } catch {
        gsap.set(bar, { scaleX: targetPct / 100, transformOrigin: 'left center' });
      }
    },
    { scope: scopeRef, dependencies: [showFullReport, rewards?.passed] },
  );

  const isAnimating =
    !showFullReport &&
    (revealedCount < totalItems ||
      displayScore < score.totalScore ||
      confessionChars < reveal.confession.length);

  const culpritProfile =
    witnesses.find((w) => w.name === reveal.culprit.name) ?? {
      id: reveal.culprit.name.toLowerCase().replace(/\s+/g, '_'),
      name: reveal.culprit.name,
      role: reveal.culprit.role,
      locationDuringCrime: '',
      shortBio: '',
      demeanor: '',
      suggestedQuestions: [],
      portraitStyle: reveal.caseNumber === '0427' ? ('photo' as const) : ('dossier' as const),
      accentHue: '#e63956',
    };

  const nextUnlockedId = rewards?.newlyUnlockedCaseIds?.[0] ?? null;

  return (
    <div ref={scopeRef} className="mx-auto max-w-5xl px-4 py-9 sm:px-6 lg:px-8 animate-fade-in">
      {/* Header & Final Score Count-Up */}
      <div className="flex flex-col gap-6 border-b border-[var(--color-rule)] pb-7 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#f5b841] tabular-nums">
            Level 0{reveal.levelNumber} · {reveal.difficulty} · Case {reveal.caseNumber} · Final Record Unsealed
          </p>
          <h1 className="fluid-page-title mt-2 font-serif font-semibold text-[#f1f5f9]">
            {reveal.caseTitle}
          </h1>
          <p className="mt-2 font-serif text-xl italic text-[#fcd37d]">{score.rankTitle}</p>
        </div>

        <div className="flex flex-col items-start gap-2 md:items-end">
          {isAnimating && (
            <button
              type="button"
              onClick={() => setSkipped(true)}
              className="inline-flex items-center gap-1.5 rounded-sm border border-[#2dd4bf]/55 bg-[#10192b] px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.14em] text-[#5eead4] hover:bg-[#17233a] cursor-pointer"
            >
              <FastForward className="h-3 w-3" aria-hidden="true" />
              <span>Skip to Full Report</span>
            </button>
          )}
          <div className="text-left md:text-right">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">
              Authoritative Score
            </p>
            <p className="font-mono text-5xl font-semibold text-[#f1f5f9] tabular-nums">
              {displayScore}
              <span className="text-xl text-[#64748b]"> / {score.maxPossibleScore}</span>
            </p>
            <p className="mt-1 font-mono text-xs text-[#fcd37d] tabular-nums">
              Lies +{score.pointsFromLies} · Truths +{score.pointsFromTruths} · Proof +
              {score.pointsFromEvidence}
            </p>
          </div>
        </div>
      </div>

      {/* Campaign Rewards & Smooth XP Bar */}
      {rewards && (
        <section
          className={`mt-8 border p-6 sm:p-7 ${
            rewards.passed
              ? 'border-[#f5b841]/50 bg-[#10192b]'
              : 'border-[#e63956]/55 bg-[#1a1220]'
          }`}
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p
                className={`font-mono text-[11px] uppercase tracking-[0.14em] ${
                  rewards.passed ? 'text-[#5eead4]' : 'text-[#f4516c]'
                }`}
              >
                {rewards.passed
                  ? rewards.alreadyClaimed
                    ? 'Rewards Already Claimed For This Session'
                    : rewards.firstClear
                      ? 'Case Cleared · Campaign Rewards Granted'
                      : 'Replay Cleared · Completion XP Granted'
                  : 'Threshold Not Met (Need 2+ of 3 Lies)'}
              </p>
              <p className="mt-1 text-sm text-[#f1f5f9]">
                {rewards.passed
                  ? `Career Rank: ${rewards.updatedProfile.careerRank.title} (${rewards.updatedProfile.xp} XP total)`
                  : 'No rewards or next-level unlock granted on an incomplete attempt. Revisit exhibits and try again.'}
              </p>
            </div>
            {rewards.xpEarned > 0 && (
              <div className="inline-flex items-center gap-1.5 rounded-sm border border-[#f5b841]/60 bg-[#f5b841]/12 px-4 py-2 font-mono text-sm font-semibold text-[#fcd37d] tabular-nums">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                <span>+{rewards.xpEarned} XP</span>
              </div>
            )}
          </div>

          {rewards.passed && (
            <>
              <div className="mt-4 h-[4px] w-full overflow-hidden rounded-full bg-[#060a12]" aria-hidden="true">
                <div
                  ref={xpBarRef}
                  className="h-full w-full will-change-transform"
                  style={{
                    background: 'linear-gradient(90deg, #2dd4bf 0%, #f5b841 100%)',
                    transformOrigin: 'left center',
                  }}
                />
              </div>

              <div className="mt-5 grid gap-3 border-t border-[var(--color-rule)] pt-4 sm:grid-cols-3 text-xs">
                <div className="inline-flex items-center gap-2 text-[#f1f5f9]">
                  <Lightbulb className="h-4 w-4 text-[#f5b841]" aria-hidden="true" />
                  <span>
                    Hint Tokens:{' '}
                    <span className="font-mono text-[#fcd37d]">
                      +{rewards.tokensEarned.hintTokens}
                    </span>{' '}
                    (now {rewards.updatedProfile.inventory.hintTokens})
                  </span>
                </div>
                <div className="inline-flex items-center gap-2 text-[#f1f5f9]">
                  <Radar className="h-4 w-4 text-[#2dd4bf]" aria-hidden="true" />
                  <span>
                    Scanner Charges:{' '}
                    <span className="font-mono text-[#5eead4]">
                      +{rewards.tokensEarned.scannerCharges}
                    </span>{' '}
                    (now {rewards.updatedProfile.inventory.scannerCharges})
                  </span>
                </div>
                <div className="inline-flex items-center gap-2 text-[#f1f5f9]">
                  <RotateCcw className="h-4 w-4 text-[#f5b841]" aria-hidden="true" />
                  <span>
                    Retry Tokens:{' '}
                    <span className="font-mono text-[#fcd37d]">
                      +{rewards.tokensEarned.retryTokens}
                    </span>{' '}
                    (now {rewards.updatedProfile.inventory.retryTokens})
                  </span>
                </div>
              </div>
            </>
          )}

          {showBadges && rewards.newlyUnlockedAchievements.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-2 border-t border-[var(--color-rule)] pt-4">
              {rewards.newlyUnlockedAchievements.map((ach) => (
                <span
                  key={ach.id}
                  className="inline-flex items-center gap-1.5 rounded-sm border border-[#f5b841]/60 bg-[#0a101d] px-3 py-1.5 text-xs text-[#fcd37d] animate-fade-in"
                >
                  <Award className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Achievement: {ach.title}</span>
                </span>
              ))}
            </div>
          )}

          {nextUnlockedId && onStartNextCase && (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-sm border border-[#f5b841] bg-[#17233a] px-4 py-3 animate-unlock-pulse">
              <p className="text-xs font-medium text-[#f1f5f9]">
                Next campaign investigation unsealed! Advance directly to the next dossier.
              </p>
              <button
                type="button"
                disabled={isRestarting}
                onClick={() => onStartNextCase(nextUnlockedId)}
                className="inline-flex items-center gap-1.5 rounded-sm bg-[#f5b841] px-4 py-1.5 text-xs font-semibold text-[#060a12] hover:bg-[#fcd37d] cursor-pointer"
              >
                <span>Open Next Case</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
        </section>
      )}

      {/* Three Deliberate Lies Revealed (Sequential) */}
      <section className="mt-10">
        <div className="border-b border-[var(--color-rule)] pb-3">
          <h2 className="font-serif text-3xl font-semibold text-[#f1f5f9]">
            The Three Deliberate Lies
          </h2>
          <p className="mt-1 text-sm text-[#a3b3c9]">
            Authoritative secret lie ledger released after your accusation filing.
          </p>
        </div>

        <div className="mt-5 space-y-4">
          {reveal.lieLedger.map((entry, idx) => {
            const visible = showFullReport || revealedCount > idx;
            return (
              <article
                key={entry.statementId}
                style={{ opacity: visible ? 1 : 0.14 }}
                className="border border-[#e63956]/45 bg-[#10192b] p-5 sm:p-6 transition-opacity duration-300"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-mono text-[#f4516c] tabular-nums">
                    Lie #{entry.lieOrder} · {entry.statementId}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 font-medium ${
                      entry.playerCaughtLie ? 'text-[#5eead4]' : 'text-[#f4516c]'
                    }`}
                  >
                    {entry.playerCaughtLie ? (
                      <>
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          Exposed (+10) ·{' '}
                          <span className={entry.evidenceBonusEarned ? 'text-[#fcd37d]' : 'text-[#64748b]'}>
                            {entry.evidenceBonusEarned ? 'Proof bonus (+5)' : 'No proof bonus (+0)'}
                          </span>
                        </span>
                      </>
                    ) : (
                      <>
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Missed (0)</span>
                      </>
                    )}
                  </span>
                </div>

                <div className="mt-4 grid gap-4 md:grid-cols-2">
                  <div>
                    <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#f4516c]">
                      False Statement
                    </p>
                    <p className="mt-1 text-sm leading-relaxed text-[#a3b3c9] line-through decoration-[#e63956]/80">
                      {entry.falseStatement}
                    </p>
                  </div>
                  <div>
                    <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#5eead4]">
                      Verified Truth
                    </p>
                    <p className="mt-1 text-sm leading-relaxed text-[#f1f5f9]">
                      {entry.correctFact}
                    </p>
                  </div>
                </div>

                <p className="mt-4 border-t border-[var(--color-rule)] pt-3 text-xs leading-relaxed text-[#a3b3c9]">
                  {entry.explanation} Supporting exhibits:{' '}
                  <span className="text-[#fcd37d]">
                    {entry.supportingEvidenceLabels.join(', ')}
                  </span>
                  . {entry.relevantWitnessSummary}
                </p>
              </article>
            );
          })}
        </div>
      </section>

      {/* Three Accurate Statements */}
      <section className="mt-10">
        <div className="border-b border-[var(--color-rule)] pb-3">
          <h2 className="font-serif text-3xl font-semibold text-[#f1f5f9]">
            The Three Truthful Statements
          </h2>
        </div>

        <div className="mt-5 divide-y divide-[var(--color-rule)] border border-[#2dd4bf]/35 bg-[#10192b]">
          {reveal.trueStatements.map((stmt, idx) => {
            const visible = showFullReport || revealedCount > reveal.lieLedger.length + idx;
            return (
              <div
                key={stmt.statementId}
                style={{ opacity: visible ? 1 : 0.14 }}
                className="p-5 sm:p-6 transition-opacity duration-300"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-mono text-[#2dd4bf] tabular-nums">{stmt.statementId}</span>
                  <span className={stmt.playerMarkedTrue ? 'text-[#5eead4]' : 'text-[#f4516c]'}>
                    {stmt.playerMarkedTrue ? 'Correctly preserved (+5)' : 'Falsely accused (0)'}
                  </span>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-[#f1f5f9]">{stmt.text}</p>
                <p className="mt-1.5 text-xs text-[#64748b]">{stmt.verificationNote}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Narrator's Confession (Typing Reveal) */}
      <section className="registration-marks mt-10 border border-[var(--color-rule-strong)] bg-[#0a101d] p-7 sm:p-9">
        <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-[#f5b841]">
          The Narrator’s Confession
        </p>
        <blockquote className="mt-4 font-serif text-xl sm:text-2xl italic leading-relaxed text-[#f1f5f9]">
          “{reveal.confession.slice(0, confessionChars)}
          {confessionChars < reveal.confession.length && (
            <span aria-hidden="true" className="ml-0.5 inline-block h-5 w-[2px] bg-[#f5b841] align-middle" />
          )}
          ”
        </blockquote>
        <p className="mt-5 text-sm leading-relaxed text-[#a3b3c9]">{score.summaryFeedback}</p>
      </section>

      {/* The Culprit & Resolution */}
      <section className="mt-10 grid gap-6 border border-[var(--color-rule)] bg-[#10192b] p-6 sm:grid-cols-12 items-center">
        <div className="sm:col-span-3 overflow-hidden bg-[#060a12]">
          <WitnessPortrait
            witness={culpritProfile}
            className="aspect-square max-h-[240px] w-full object-cover object-top"
          />
        </div>
        <div className="sm:col-span-9">
          <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#f4516c]">
            Responsible Party · {reveal.culprit.role}
          </p>
          <h2 className="mt-1 font-serif text-3xl font-semibold text-[#f1f5f9]">
            {reveal.culprit.name}
          </h2>
          <p className="mt-2 text-sm text-[#fcd37d]">{reveal.culprit.motive}</p>
          <p className="mt-3 text-sm leading-relaxed text-[#a3b3c9]">
            {reveal.caseResolutionSummary}
          </p>
        </div>
      </section>

      {/* Judge's Scoring Breakdown Table */}
      <section className="mt-10">
        <h2 className="font-serif text-2xl font-semibold text-[#f1f5f9]">
          Judge’s Scoring Breakdown
        </h2>
        <div className="mt-4 overflow-x-auto border border-[var(--color-rule)] bg-[#10192b]">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead className="border-b border-[var(--color-rule)] bg-[#0a101d] text-[#f5b841]">
              <tr>
                <th className="px-4 py-3 font-medium">ID</th>
                <th className="px-4 py-3 font-medium">Your Call</th>
                <th className="px-4 py-3 font-medium">Outcome</th>
                <th className="px-4 py-3 font-medium">Cited Exhibit</th>
                <th className="px-4 py-3 font-medium text-right">Base</th>
                <th className="px-4 py-3 font-medium text-right">Proof</th>
                <th className="px-4 py-3 font-medium text-right">Total</th>
                <th className="px-4 py-3 font-medium">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-rule)] text-[#a3b3c9]">
              {score.statementEvaluations.map((ev) => (
                <tr key={ev.statementId}>
                  <td className="px-4 py-3 font-mono text-[#f1f5f9] tabular-nums whitespace-nowrap">
                    {ev.statementId}
                  </td>
                  <td className="px-4 py-3 capitalize whitespace-nowrap">{ev.playerVerdict}</td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {ev.verdictCorrect ? (
                      <span className="text-[#5eead4]">Correct</span>
                    ) : (
                      <span className="text-[#f4516c]">Incorrect</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {ev.submittedEvidenceLabel ? (
                      <span className={ev.evidenceBonusAwarded ? 'text-[#fcd37d]' : 'text-[#fb923c]'}>
                        {ev.submittedEvidenceLabel}
                      </span>
                    ) : ev.playerVerdict === 'lie' ? (
                      <span className="text-[#64748b]">None cited</span>
                    ) : (
                      <span className="text-[#475569]">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono text-right text-[#f1f5f9] tabular-nums whitespace-nowrap">
                    +{ev.pointsAwarded}
                  </td>
                  <td
                    className={`px-4 py-3 font-mono text-right tabular-nums whitespace-nowrap ${
                      ev.evidenceBonusPoints > 0 ? 'text-[#fcd37d]' : 'text-[#64748b]'
                    }`}
                  >
                    +{ev.evidenceBonusPoints}
                  </td>
                  <td className="px-4 py-3 font-mono text-right text-[#f1f5f9] tabular-nums whitespace-nowrap">
                    +{ev.pointsAwarded + ev.evidenceBonusPoints}
                  </td>
                  <td className="px-4 py-3 leading-relaxed">{ev.judgeFeedback}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t border-[var(--color-rule)] bg-[#0a101d] font-mono text-xs text-[#f1f5f9]">
              <tr>
                <td colSpan={4} className="px-4 py-3 text-[#f5b841]">
                  FINAL TOTAL ({score.rankTitle})
                </td>
                <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">
                  +{score.pointsFromLies + score.pointsFromTruths}
                </td>
                <td className="px-4 py-3 text-right text-[#fcd37d] tabular-nums whitespace-nowrap">
                  +{score.pointsFromEvidence}
                </td>
                <td className="px-4 py-3 text-right font-semibold tabular-nums whitespace-nowrap">
                  {score.totalScore} / {score.maxPossibleScore}
                </td>
                <td className="px-4 py-3 font-sans text-[#a3b3c9]">
                  Lies +{score.pointsFromLies} · Truths +{score.pointsFromTruths} · Proof +
                  {score.pointsFromEvidence}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      {/* Actions */}
      <div className="mt-10 flex flex-col items-center justify-between gap-4 border-t border-[var(--color-rule)] pt-7 sm:flex-row">
        {onReturnToHq ? (
          <button
            type="button"
            onClick={onReturnToHq}
            className="inline-flex items-center gap-2 rounded-sm border border-[var(--color-rule-strong)] bg-[#10192b] px-6 py-3 text-sm text-[#f1f5f9] hover:border-[#2dd4bf]/60 cursor-pointer"
          >
            <Compass className="h-4 w-4 text-[#2dd4bf]" aria-hidden="true" />
            <span>Investigation HQ</span>
          </button>
        ) : (
          <p className="text-sm text-[#a3b3c9]">Ready for another investigation?</p>
        )}

        <button
          type="button"
          disabled={isRestarting}
          onClick={onPlayAgain}
          className="inline-flex items-center gap-2 rounded-sm bg-[#e63956] px-7 py-3 text-sm font-semibold text-[#f1f5f9] hover:bg-[#f4516c] disabled:opacity-60 whitespace-nowrap cursor-pointer"
        >
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          <span>{isRestarting ? 'Resetting Case…' : 'Replay This Case'}</span>
        </button>
      </div>
    </div>
  );
}
