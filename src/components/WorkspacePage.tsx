import { useRef } from 'react';
import {
  Archive,
  ArrowRight,
  Check,
  Clock,
  Eye,
  Flag,
  LayoutGrid,
  Lightbulb,
  Loader2,
  Search,
  Users,
} from 'lucide-react';
import { ASSETS } from '../lib/assets';
import { audioEngine } from '../lib/audio';
import { getCaseMoodAccent, gsap, MOTION_DURATION, MOTION_EASE, useGSAP, useReducedMotion } from '../lib/motion';
import type {
  EvidenceId,
  EvidenceItem,
  InterrogationMessage,
  PublicCaseInfo,
  PublicStatement,
  RevealedHint,
  ScoreBreakdown,
  Screen,
  StatementId,
  WitnessId,
} from '../types/game';
import { SafeImage } from './SafeImage';
import { WitnessPortrait } from './WitnessPortrait';

interface WorkspacePageProps {
  caseInfo: PublicCaseInfo;
  statements: PublicStatement[];
  flaggedLieIds: StatementId[];
  onToggleFlag: (id: StatementId) => void;
  evidence: EvidenceItem[];
  inspectedEvidenceIds: EvidenceId[];
  discoveredHotspotIds: string[];
  interrogationHistory: Record<WitnessId, InterrogationMessage[]>;
  notes: string;
  onNotesChange: (next: string) => void;
  onOpenWitness: (id: WitnessId) => void;
  onOpenEvidence: (id?: EvidenceId) => void;
  onNavigate: (screen: Screen) => void;
  score: ScoreBreakdown | null;
  hintTokens: number;
  revealedHints: RevealedHint[];
  isRequestingHint: boolean;
  onRequestHint: (statementId?: StatementId) => void;
  onOpenCoopRooms?: () => void;
}

export function WorkspacePage({
  caseInfo,
  statements,
  flaggedLieIds,
  onToggleFlag,
  evidence,
  inspectedEvidenceIds,
  discoveredHotspotIds,
  interrogationHistory,
  notes,
  onNotesChange,
  onOpenWitness,
  onOpenEvidence,
  onNavigate,
  score,
  hintTokens,
  revealedHints,
  isRequestingHint,
  onRequestHint,
  onOpenCoopRooms,
}: WorkspacePageProps) {
  const scopeRef = useRef<HTMLDivElement | null>(null);
  const stampRefs = useRef<Record<string, HTMLSpanElement | null>>({});
  const prevFlaggedRef = useRef<Set<StatementId>>(new Set(flaggedLieIds));
  const reduced = useReducedMotion();

  const { contextSafe } = useGSAP({ scope: scopeRef });

  const slamStamp = contextSafe((id: StatementId) => {
    const el = stampRefs.current[id];
    if (!el || reduced) return;
    gsap.killTweensOf(el);
    try {
      gsap.fromTo(
        el,
        { scale: 1.85, rotate: -10, opacity: 0 },
        {
          scale: 1,
          rotate: -4,
          opacity: 1,
          duration: MOTION_DURATION.stamp,
          ease: MOTION_EASE.stamp,
        },
      );
    } catch {
      gsap.set(el, { scale: 1, rotate: -4, opacity: 1 });
    }
  });

  const handleFlagClick = (id: StatementId) => {
    const willFlag = !flaggedLieIds.includes(id);
    audioEngine.playSfx(willFlag ? 'stamp' : 'click');
    onToggleFlag(id);
    if (willFlag) {
      prevFlaggedRef.current.add(id);
      window.requestAnimationFrame(() => slamStamp(id));
    } else {
      prevFlaggedRef.current.delete(id);
    }
  };

  const witnessesInterviewed = caseInfo.witnesses.filter((w) =>
    (interrogationHistory[w.id] ?? []).some((m) => m.sender === 'detective'),
  ).length;

  const isLocked = Boolean(score);
  const allHintsUsed = revealedHints.length >= 3;
  const moodAccent = getCaseMoodAccent(caseInfo.caseId);

  return (
    <div ref={scopeRef} className="mx-auto max-w-7xl px-4 py-7 sm:px-6 lg:px-8 animate-fade-in">
      {/* Header & Progress */}
      <div className="flex flex-col gap-4 border-b border-[var(--color-rule)] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p
            className="font-mono text-[11px] uppercase tracking-[0.14em] tabular-nums"
            style={{ color: moodAccent }}
          >
            Level 0{caseInfo.levelNumber} · {caseInfo.difficulty} · Case {caseInfo.caseNumber}
          </p>
          <h1 className="fluid-page-title mt-1 font-serif font-semibold text-[#f1f5f9]">
            {caseInfo.caseTitle}
          </h1>
          <p className="mt-1 text-sm text-[#a3b3c9]">{caseInfo.location}</p>
        </div>

        <dl className="grid grid-cols-2 gap-5 sm:grid-cols-4 text-sm">
          <div>
            <dt className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#64748b]">
              Flagged Lies
            </dt>
            <dd className="mt-0.5 font-mono text-lg text-[#f4516c] tabular-nums">
              {flaggedLieIds.length} / 3
            </dd>
          </div>
          <div>
            <dt className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#64748b]">
              Exhibits Inspected
            </dt>
            <dd className="mt-0.5 font-mono text-lg text-[#fcd37d] tabular-nums">
              {inspectedEvidenceIds.length} / {evidence.length || 5}
            </dd>
          </div>
          <div>
            <dt className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#64748b]">
              Witnesses Asked
            </dt>
            <dd className="mt-0.5 font-mono text-lg text-[#5eead4] tabular-nums">
              {witnessesInterviewed} / {caseInfo.witnesses.length}
            </dd>
          </div>
          <div>
            <dt className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#64748b]">
              Score Status
            </dt>
            <dd className="mt-0.5 font-mono text-lg text-[#f1f5f9] tabular-nums">
              {score ? `${score.totalScore} / ${score.maxPossibleScore}` : 'Pending'}
            </dd>
          </div>
        </dl>
      </div>

      {/* Interactive Crime Scene Entry Banner */}
      {caseInfo.crimeScene && (
        <button
          type="button"
          onClick={() => {
            audioEngine.playSfx('door');
            onNavigate('scene');
          }}
          className="registration-marks group relative mt-6 flex w-full overflow-hidden border bg-[#10192b] text-left cursor-pointer hover:border-[#2dd4bf]/70"
          style={{ borderColor: `${moodAccent}55` }}
        >
          <div className="absolute inset-0">
            <SafeImage
              src={
                ASSETS.crimeScenes[caseInfo.crimeScene.imageKey] ??
                ASSETS.caseCovers[caseInfo.coverAssetKey] ??
                ASSETS.heroCourtyard
              }
              alt={caseInfo.crimeScene.roomTitle}
              className="h-full w-full object-cover object-center opacity-42 transition-transform duration-700 group-hover:scale-[1.03]"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#060a12]/96 via-[#0a101d]/78 to-transparent" />
          </div>
          <div className="relative z-10 flex w-full flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <div>
              <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-[#2dd4bf]">
                Interactive Crime Scene ·{' '}
                {
                  caseInfo.crimeScene.hotspots.filter(
                    (h) =>
                      discoveredHotspotIds.includes(h.id) ||
                      inspectedEvidenceIds.includes(h.linkedEvidenceId),
                  ).length
                }{' '}
                / {caseInfo.crimeScene.hotspots.length} Examined
              </p>
              <p className="mt-1 font-serif text-2xl sm:text-3xl font-semibold text-[#f1f5f9]">
                {caseInfo.crimeScene.roomTitle}
              </p>
              <p className="mt-1 text-xs text-[#a3b3c9]">
                Inspect physical hotspots, zoom in on traces, and log exhibits directly to your dossier.
              </p>
            </div>
            <span className="inline-flex shrink-0 items-center gap-2 rounded-sm bg-[#e63956] px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-[#f1f5f9] group-hover:bg-[#f4516c] self-start sm:self-center">
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Enter Scene</span>
            </span>
          </div>
        </button>
      )}

      {/* Investigation Tool Strip */}
      <div className="mt-5 flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={() => {
            audioEngine.playSfx('click');
            onNavigate('board');
          }}
          className="inline-flex items-center gap-2 rounded-sm border border-[var(--color-rule)] bg-[#10192b] px-3.5 py-2 text-xs text-[#f1f5f9] hover:border-[#2dd4bf]/60 hover:text-[#5eead4] cursor-pointer"
        >
          <LayoutGrid className="h-3.5 w-3.5 text-[#2dd4bf]" aria-hidden="true" />
          <span>Evidence Board</span>
        </button>

        <button
          type="button"
          onClick={() => {
            audioEngine.playSfx('click');
            onNavigate('archive');
          }}
          className="inline-flex items-center gap-2 rounded-sm border border-[var(--color-rule)] bg-[#10192b] px-3.5 py-2 text-xs text-[#f1f5f9] hover:border-[#2dd4bf]/60 hover:text-[#5eead4] cursor-pointer"
        >
          <Archive className="h-3.5 w-3.5 text-[#2dd4bf]" aria-hidden="true" />
          <span>Archive Forge</span>
        </button>

        <button
          type="button"
          onClick={() => {
            audioEngine.playSfx('click');
            onNavigate('timeline');
          }}
          className="inline-flex items-center gap-2 rounded-sm border border-[var(--color-rule)] bg-[#10192b] px-3.5 py-2 text-xs text-[#f1f5f9] hover:border-[#f5b841]/60 hover:text-[#fcd37d] cursor-pointer"
        >
          <Clock className="h-3.5 w-3.5 text-[#f5b841]" aria-hidden="true" />
          <span>Case Timeline ({caseInfo.timelineEvents.length})</span>
        </button>

        {onOpenCoopRooms && (
          <button
            type="button"
            onClick={() => {
              audioEngine.playSfx('click');
              onOpenCoopRooms();
            }}
            className="inline-flex items-center gap-2 rounded-sm border border-[var(--color-rule)] bg-[#10192b] px-3.5 py-2 text-xs text-[#5eead4] hover:border-[#2dd4bf]/60 cursor-pointer"
          >
            <Users className="h-3.5 w-3.5 text-[#2dd4bf]" aria-hidden="true" />
            <span>Co-op Room</span>
          </button>
        )}

        {!isLocked && (
          <button
            type="button"
            disabled={isRequestingHint || hintTokens <= 0 || allHintsUsed}
            onClick={() => {
              audioEngine.playSfx('hint');
              onRequestHint(flaggedLieIds[0]);
            }}
            className="inline-flex items-center gap-2 rounded-sm border border-[#f5b841]/55 bg-[#f5b841]/10 px-3.5 py-2 text-xs font-medium text-[#fcd37d] hover:bg-[#f5b841]/18 disabled:opacity-45 cursor-pointer"
          >
            {isRequestingHint ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Lightbulb className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>
              {isRequestingHint
                ? 'Consulting dossier…'
                : allHintsUsed
                  ? 'All Hints Revealed'
                  : `Use Hint Token (${hintTokens} left)`}
            </span>
          </button>
        )}
      </div>

      {/* Revealed Directional Hints */}
      {revealedHints.length > 0 && (
        <section className="mt-5 border border-[#f5b841]/45 bg-[#f5b841]/8 p-4 sm:p-5">
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#f5b841]">
            Revealed Directional Hints ({revealedHints.length} / 3)
          </p>
          <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-[#fef3c7]">
            {revealedHints.map((h, i) => (
              <li key={`${h.statementId ?? 'h'}-${i}`} className="flex gap-2.5">
                <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#f5b841]" aria-hidden="true" />
                <span>
                  {h.statementId && (
                    <span className="mr-1.5 font-mono text-[#f1f5f9]">[{h.statementId}]</span>
                  )}
                  {h.stage && (
                    <span className="mr-1.5 rounded-sm border border-[#f5b841]/40 bg-[#0a101d] px-1.5 py-0.5 font-mono text-[11px] uppercase tracking-[0.12em] text-[#fcd37d]">
                      {h.stage}
                    </span>
                  )}
                  {h.hint}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Main 2-column investigation layout */}
      <div className="mt-8 grid gap-8 lg:grid-cols-12 items-start">
        {/* Left: Heavy Numbered Exhibit Statements (EX-S1..EX-S6) */}
        <section className="lg:col-span-8 space-y-6" aria-labelledby="statements-heading">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2
                id="statements-heading"
                className="font-serif text-2xl sm:text-3xl font-semibold text-[#f1f5f9]"
              >
                The Six Narrator Statements
              </h2>
              <p className="mt-1 text-sm text-[#a3b3c9]">
                Exactly three sentences contain deliberate lies. Flag suspected lies to dock them for accusation.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate(score ? 'results' : 'accusation')}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#fcd37d] hover:text-[#f1f5f9] whitespace-nowrap cursor-pointer"
            >
              <span>{score ? 'Open Verdict & Confession' : 'Proceed to Accusation'}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-3">
            {statements.map((stmt) => {
              const isFlagged = flaggedLieIds.includes(stmt.id);
              const atLimit = !isFlagged && flaggedLieIds.length >= 3;

              return (
                <article
                  key={stmt.id}
                  className={`punched-rail relative overflow-hidden border transition-colors ${
                    isFlagged
                      ? 'border-[#e63956]/70 bg-[#1a1220]'
                      : 'border-[var(--color-rule)] bg-[#10192b] hover:border-[var(--color-rule-strong)] hover:bg-[#142036]'
                  }`}
                >
                  <div className="flex flex-col gap-4 pl-8 pr-5 py-5 sm:flex-row sm:items-start sm:justify-between sm:pl-11 sm:pr-6">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-3 text-[11px]">
                        <span className="font-mono font-semibold tracking-[0.14em] text-[#f5b841] tabular-nums">
                          EX-{stmt.id}
                        </span>
                        <span className="font-mono uppercase tracking-[0.14em] text-[#64748b] tabular-nums">
                          Exhibit 0{stmt.order} / 06
                        </span>
                        {isFlagged && (
                          <span
                            ref={(el) => {
                              stampRefs.current[stmt.id] = el;
                            }}
                            style={{ transform: 'rotate(-4deg)' }}
                            className="rubber-stamp inline-block border-[#f4516c] bg-[#e63956]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#f4516c] will-change-transform"
                          >
                            Suspected
                          </span>
                        )}
                      </div>
                      <p className="mt-2.5 text-[15px] sm:text-base leading-[1.68] text-[#f1f5f9]">
                        {stmt.text}
                      </p>
                    </div>

                    <div className="shrink-0 sm:pt-1">
                      <button
                        type="button"
                        disabled={isLocked || atLimit}
                        onClick={() => handleFlagClick(stmt.id)}
                        className={`inline-flex items-center gap-1.5 rounded-sm border px-3.5 py-2 text-xs font-medium whitespace-nowrap cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 ${
                          isFlagged
                            ? 'border-[#f4516c]/80 bg-[#e63956] text-[#f1f5f9] hover:bg-[#f4516c]'
                            : 'border-[var(--color-rule-strong)] bg-[#0a101d] text-[#f1f5f9] hover:border-[#e63956]/65 hover:text-[#fda4af]'
                        }`}
                      >
                        <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{isFlagged ? 'Remove Flag' : 'Flag as Lie'}</span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          {/* Evidence Room Summary */}
          <div className="pt-4">
            <div className="flex items-end justify-between border-b border-[var(--color-rule)] pb-3">
              <div>
                <h2 className="font-serif text-2xl font-medium text-[#f1f5f9]">Evidence Room</h2>
                <p className="text-xs text-[#a3b3c9]">
                  {evidence.length} logged exhibits for Case {caseInfo.caseNumber}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenEvidence()}
                className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#fcd37d] hover:text-[#f1f5f9] whitespace-nowrap cursor-pointer"
              >
                Open Full Room
              </button>
            </div>

            <div className="mt-4 divide-y divide-[var(--color-rule)] border border-[var(--color-rule)] bg-[#10192b]">
              {evidence.map((item) => {
                const inspected = inspectedEvidenceIds.includes(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      audioEngine.playSfx('evidence');
                      onOpenEvidence(item.id);
                    }}
                    className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left hover:bg-[#17233a] cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#f5b841] tabular-nums">
                        {item.catalogCode} · {item.category}
                      </p>
                      <p className="mt-0.5 text-sm font-medium text-[#f1f5f9] truncate">
                        {item.name}
                      </p>
                      <p className="mt-0.5 text-xs text-[#a3b3c9] line-clamp-1">{item.summary}</p>
                    </div>
                    <div className="shrink-0 flex items-center gap-2 text-xs">
                      {inspected ? (
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] uppercase tracking-[0.12em] text-[#5eead4]">
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Reviewed</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] uppercase tracking-[0.12em] text-[#fcd37d]">
                          <Search className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Inspect</span>
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Right: Scannable Side Rail */}
        <aside className="lg:col-span-4 space-y-5">
          {/* Accusation Readiness */}
          <div className="registration-marks border border-[#e63956]/45 bg-[#10192b] p-5">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#f4516c]">
              {score ? 'Verdict Recorded' : 'Accusation Panel'}
            </p>
            <h2 className="mt-1.5 font-serif text-2xl font-semibold text-[#f1f5f9]">
              {score
                ? `Score: ${score.totalScore} / ${score.maxPossibleScore}`
                : `${flaggedLieIds.length} of 3 Lies Flagged`}
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[#a3b3c9]">
              {score
                ? `Ranked ${score.rankTitle}. Open results to review all three revealed lies, rewards, and confession.`
                : flaggedLieIds.length > 0
                  ? `Currently suspecting: ${flaggedLieIds.slice().sort().join(', ')}. Attach supporting exhibits before submitting.`
                  : 'Flag up to three statements you believe are false, attach proof, and stamp your accusation.'}
            </p>
            <button
              type="button"
              onClick={() => onNavigate(score ? 'results' : 'accusation')}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-sm bg-[#e63956] px-4 py-2.5 text-xs font-semibold uppercase tracking-[0.1em] text-[#f1f5f9] hover:bg-[#f4516c] cursor-pointer"
            >
              <span>{score ? 'View Confession & Breakdown' : 'Open Accusation Panel'}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {/* Witnesses */}
          <div className="border border-[var(--color-rule)] bg-[#10192b] p-5">
            <div className="flex items-center justify-between border-b border-[var(--color-rule)] pb-3">
              <h2 className="font-serif text-xl font-semibold text-[#f1f5f9]">Witnesses</h2>
              <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#64748b]">
                Interrogate
              </span>
            </div>

            <div className="mt-3 divide-y divide-[var(--color-rule)]">
              {caseInfo.witnesses.map((witness) => {
                const askedCount = (interrogationHistory[witness.id] ?? []).filter(
                  (m) => m.sender === 'detective',
                ).length;

                return (
                  <button
                    key={witness.id}
                    type="button"
                    onClick={() => onOpenWitness(witness.id)}
                    className="flex w-full items-center gap-3.5 py-3 text-left hover:opacity-90 cursor-pointer"
                  >
                    <WitnessPortrait
                      witness={witness}
                      size="thumb"
                      className="h-12 w-12 shrink-0 rounded-sm border border-[var(--color-rule)] object-cover object-top"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-[#f1f5f9] truncate">{witness.name}</p>
                      <p className="text-xs text-[#a3b3c9] truncate">{witness.role}</p>
                      <p
                        className={`mt-0.5 font-mono text-[11px] tabular-nums ${
                          askedCount > 0 ? 'text-[#5eead4]' : 'text-[#f5b841]'
                        }`}
                      >
                        {askedCount === 0
                          ? 'Not yet questioned'
                          : `${askedCount} ${askedCount === 1 ? 'question' : 'questions'} asked`}
                      </p>
                    </div>
                    <ArrowRight className="h-4 w-4 shrink-0 text-[#64748b]" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Detective Scratchpad Notes */}
          <div className="border border-[var(--color-rule)] bg-[#10192b] p-5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="detective-notes"
                className="font-serif text-xl font-semibold text-[#f1f5f9]"
              >
                Investigation Notes
              </label>
              <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">
                Local Draft
              </span>
            </div>
            <textarea
              id="detective-notes"
              value={notes}
              onChange={(e) => onNotesChange(e.target.value)}
              rows={6}
              placeholder="Record contradictions, exact timestamps, witness slips, and exhibit references…"
              className="mt-3 w-full resize-y rounded-sm border border-[var(--color-rule)] bg-[#060a12] p-3 text-sm leading-relaxed text-[#f1f5f9] placeholder:text-[#64748b] focus:border-[#2dd4bf]"
            />
          </div>

          {/* Brief Case Reminder */}
          <div className="border border-[var(--color-rule)] bg-[#10192b] p-5 text-xs leading-relaxed text-[#a3b3c9]">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#f5b841]">
              Case File Summary
            </p>
            <p className="mt-2">
              Subject: <span className="text-[#f1f5f9]">{caseInfo.victim.name}</span> ·{' '}
              {caseInfo.victim.occupation}.
            </p>
            <p className="mt-1">
              Key time:{' '}
              <span className="font-mono text-[#fcd37d] tabular-nums">
                {caseInfo.victim.timeOfDeathLabel}
              </span>
              .
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
