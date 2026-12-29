import { useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  Flag,
  Loader2,
  Lock,
  X,
} from 'lucide-react';
import { audioEngine } from '../lib/audio';
import { gsap, MOTION_DURATION, MOTION_EASE, useGSAP, useReducedMotion } from '../lib/motion';
import type {
  AccusationRationale,
  EvidenceId,
  EvidenceItem,
  PublicStatement,
  ScoreBreakdown,
  StatementId,
} from '../types/game';

interface AccusationViewProps {
  statements: PublicStatement[];
  evidence: EvidenceItem[];
  selectedLieIds: StatementId[];
  onToggleLie: (id: StatementId) => void;
  rationales: Partial<Record<StatementId, AccusationRationale>>;
  onUpdateRationale: (id: StatementId, next: AccusationRationale) => void;
  generalNote: string;
  onGeneralNoteChange: (note: string) => void;
  isSubmitting: boolean;
  onSubmitAccusation: () => void;
  score: ScoreBreakdown | null;
  isRevealing: boolean;
  onRevealConfession: () => void;
  onBack: () => void;
}

export function AccusationView({
  statements,
  evidence,
  selectedLieIds,
  onToggleLie,
  rationales,
  onUpdateRationale,
  generalNote,
  onGeneralNoteChange,
  isSubmitting,
  onSubmitAccusation,
  score,
  isRevealing,
  onRevealConfession,
  onBack,
}: AccusationViewProps) {
  const [reviewStep, setReviewStep] = useState(false);
  const scopeRef = useRef<HTMLDivElement | null>(null);
  const sealStampRef = useRef<HTMLDivElement | null>(null);
  const slotRefs = useRef<Array<HTMLDivElement | null>>([]);
  const prevCountRef = useRef<number>(selectedLieIds.length);
  const reduced = useReducedMotion();

  const selectedStatements = statements.filter((s) => selectedLieIds.includes(s.id));
  const endorsedTrueStatements = statements.filter((s) => !selectedLieIds.includes(s.id));
  const missingExhibitStatements = selectedStatements.filter(
    (s) => !rationales[s.id]?.evidenceId,
  );
  const missingProofIds = missingExhibitStatements.map((s) => s.id).join(', ');

  // Pop slot when a lie docks in
  useGSAP(
    () => {
      if (reduced) {
        prevCountRef.current = selectedLieIds.length;
        return;
      }
      if (selectedLieIds.length > prevCountRef.current) {
        const idx = selectedLieIds.length - 1;
        const slot = slotRefs.current[idx];
        if (slot) {
          try {
            gsap.fromTo(
              slot,
              { scale: 1.05, y: -6, opacity: 0.7 },
              { scale: 1, y: 0, opacity: 1, duration: 0.28, ease: MOTION_EASE.stamp },
            );
          } catch {
            // fail open
          }
        }
      }
      prevCountRef.current = selectedLieIds.length;
    },
    { scope: scopeRef, dependencies: [selectedLieIds.length, reduced] },
  );

  // Slam crimson SEALED stamp when score locks in
  useGSAP(
    () => {
      if (!score || reduced || !sealStampRef.current) return;
      try {
        gsap.fromTo(
          sealStampRef.current,
          { scale: 1.9, rotate: -12, opacity: 0 },
          {
            scale: 1,
            rotate: -5,
            opacity: 1,
            duration: MOTION_DURATION.stamp,
            ease: MOTION_EASE.stamp,
          },
        );
      } catch {
        gsap.set(sealStampRef.current, { scale: 1, rotate: -5, opacity: 1 });
      }
    },
    { scope: scopeRef, dependencies: [Boolean(score), reduced] },
  );

  if (score) {
    return (
      <div ref={scopeRef} className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:px-8 animate-fade-in">
        <div className="registration-marks relative overflow-hidden border border-[var(--color-rule-strong)] bg-[#10192b] p-7 sm:p-10 text-center shadow-2xl">
          <div
            ref={sealStampRef}
            style={{ transform: 'rotate(-5deg)' }}
            className="rubber-stamp mx-auto mb-5 inline-block border-[#f4516c] bg-[#e63956]/15 px-5 py-1.5 text-sm font-bold text-[#f4516c] will-change-transform"
          >
            Sealed
          </div>
          <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-[#f5b841]">
            Accusation Locked &amp; Scored
          </p>
          <h1 className="mt-2 font-serif text-[clamp(2.5rem,5vw,3.75rem)] font-semibold text-[#f1f5f9] tabular-nums">
            {score.totalScore}{' '}
            <span className="text-2xl text-[#64748b]">/ {score.maxPossibleScore}</span>
          </h1>
          <p className="mt-2 font-serif text-2xl italic text-[#fcd37d]">{score.rankTitle}</p>
          <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-[#a3b3c9]">
            {score.summaryFeedback}
          </p>

          <dl className="mx-auto mt-8 grid max-w-lg grid-cols-3 gap-4 border-y border-[var(--color-rule)] py-5 text-sm">
            <div>
              <dt className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">
                Lies Caught
              </dt>
              <dd className="mt-1 font-mono text-xl text-[#f4516c] tabular-nums">
                {score.liesIdentified} / {score.totalLies}
              </dd>
            </div>
            <div>
              <dt className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">
                Truths Kept
              </dt>
              <dd className="mt-1 font-mono text-xl text-[#5eead4] tabular-nums">
                {score.truthsIdentified} / {score.totalTruths}
              </dd>
            </div>
            <div>
              <dt className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">
                Proof Bonuses
              </dt>
              <dd className="mt-1 font-mono text-xl text-[#fcd37d] tabular-nums">
                +{score.pointsFromEvidence}
              </dd>
            </div>
          </dl>

          <p className="mt-3 font-mono text-xs text-[#a3b3c9] tabular-nums">
            Lies +{score.pointsFromLies} · Truths +{score.pointsFromTruths} · Proof +
            {score.pointsFromEvidence}
          </p>

          <button
            type="button"
            disabled={isRevealing}
            onClick={() => {
              audioEngine.playSfx('open');
              onRevealConfession();
            }}
            className="mt-8 inline-flex items-center gap-2 rounded-sm bg-[#e63956] px-7 py-3.5 text-sm font-semibold text-[#f1f5f9] hover:bg-[#f4516c] disabled:opacity-60 cursor-pointer"
          >
            {isRevealing ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            )}
            <span>
              {isRevealing ? 'Unsealing Confession…' : 'Unseal Secret Ledger & Confession'}
            </span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div ref={scopeRef} className="mx-auto max-w-5xl px-4 py-7 sm:px-6 lg:px-8 animate-fade-in">
      <div className="border-b border-[var(--color-rule)] pb-5">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.14em] text-[#5eead4] hover:text-[#f1f5f9] cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Back to Workspace</span>
        </button>
        <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="fluid-page-title font-serif font-semibold text-[#f1f5f9]">
              Formal Accusation
            </h1>
            <p className="mt-1 text-sm text-[#a3b3c9]">
              Dock exactly three suspected lies into the filing slots below and attach contradicting exhibits.
            </p>
          </div>
          <p className="font-mono text-xs text-[#f4516c] tabular-nums">
            {selectedLieIds.length} / 3 lies docked
          </p>
        </div>
      </div>

      {/* 3 Numbered Filing Slots (LIE 01 / 02 / 03) */}
      <section aria-label="Accusation filing slots" className="mt-6 grid gap-3 sm:grid-cols-3">
        {[0, 1, 2].map((slotIdx) => {
          const dockedId = selectedLieIds[slotIdx];
          const dockedStmt = dockedId ? statements.find((s) => s.id === dockedId) : undefined;
          const dockedEvId = dockedId ? rationales[dockedId]?.evidenceId : undefined;
          const dockedEv = dockedEvId ? evidence.find((e) => e.id === dockedEvId) : undefined;

          return (
            <div
              key={slotIdx}
              ref={(el) => {
                slotRefs.current[slotIdx] = el;
              }}
              className={`registration-marks flex min-h-[100px] flex-col justify-between border p-4 transition-colors will-change-transform ${
                dockedStmt
                  ? 'border-[#e63956]/75 bg-[#1a1220]'
                  : 'border-dashed border-[var(--color-rule-strong)] bg-[#060a12]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] uppercase tracking-[0.15em] text-[#f4516c] tabular-nums">
                  LIE 0{slotIdx + 1}
                </span>
                {dockedStmt && !reviewStep && (
                  <button
                    type="button"
                    aria-label={`Remove ${dockedStmt.id} from slot ${slotIdx + 1}`}
                    onClick={() => onToggleLie(dockedStmt.id)}
                    className="text-[#a3b3c9] hover:text-[#f1f5f9] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {dockedStmt ? (
                <div className="mt-2 space-y-1">
                  <p className="font-mono text-xs text-[#f1f5f9]">{dockedStmt.id}</p>
                  <p className="text-[11px] leading-snug text-[#a3b3c9] line-clamp-2">
                    {dockedStmt.text}
                  </p>
                  <p
                    className={`font-mono text-[11px] ${
                      dockedEv ? 'text-[#fcd37d]' : 'text-[#64748b]'
                    }`}
                  >
                    {dockedEv ? `Proof: ${dockedEv.catalogCode}` : 'No exhibit attached'}
                  </p>
                </div>
              ) : (
                <p className="mt-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">
                  Empty Slot
                </p>
              )}
            </div>
          );
        })}
      </section>

      {!reviewStep ? (
        <div className="mt-7 space-y-6">
          <div className="space-y-3">
            {statements.map((stmt) => {
              const selected = selectedLieIds.includes(stmt.id);
              const atLimit = !selected && selectedLieIds.length >= 3;
              const currentRationale = rationales[stmt.id] ?? { evidenceId: '', explanation: '' };

              return (
                <div
                  key={stmt.id}
                  className={`punched-rail border pl-8 pr-5 py-5 sm:pl-11 sm:pr-6 ${
                    selected
                      ? 'border-[#e63956]/75 bg-[#1a1220]'
                      : 'border-[var(--color-rule)] bg-[#10192b]'
                  }`}
                >
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <p className="font-mono text-[11px] text-[#f5b841] tabular-nums">
                        EX-{stmt.id} · Statement {stmt.order}
                        {selected && (
                          <span className="ml-2 text-[#f4516c]">· Docked as Lie</span>
                        )}
                      </p>
                      <p className="mt-1.5 text-[15px] sm:text-base leading-relaxed text-[#f1f5f9]">
                        {stmt.text}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={atLimit}
                      onClick={() => {
                        audioEngine.playSfx(selected ? 'click' : 'stamp');
                        onToggleLie(stmt.id);
                      }}
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-sm border px-3.5 py-2 text-xs font-medium whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        selected
                          ? 'border-[#f4516c] bg-[#e63956] text-[#f1f5f9]'
                          : 'border-[var(--color-rule-strong)] bg-[#0a101d] text-[#f1f5f9] hover:border-[#e63956]/70'
                      }`}
                    >
                      <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{selected ? 'Remove Lie' : 'Dock as Lie'}</span>
                    </button>
                  </div>

                  {selected && (
                    <div className="mt-4 grid gap-4 border-t border-[var(--color-rule)] pt-4 sm:grid-cols-2">
                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label htmlFor={`ev-${stmt.id}`} className="block text-xs text-[#fcd37d]">
                            Supporting Exhibit (+5 bonus if matched)
                          </label>
                          {currentRationale.evidenceId ? (
                            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#5eead4]">
                              <Check className="h-3 w-3" aria-hidden="true" />
                              <span>
                                {evidence.find((e) => e.id === currentRationale.evidenceId)
                                  ?.catalogCode ?? 'Attached'}
                              </span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#f5b841]">
                              <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                              <span>No exhibit selected</span>
                            </span>
                          )}
                        </div>
                        <select
                          id={`ev-${stmt.id}`}
                          value={currentRationale.evidenceId}
                          onChange={(e) =>
                            onUpdateRationale(stmt.id, {
                              ...currentRationale,
                              evidenceId: e.target.value as EvidenceId | '',
                            })
                          }
                          className={`mt-1.5 w-full rounded-sm border bg-[#060a12] px-3 py-2.5 text-sm text-[#f1f5f9] focus:border-[#2dd4bf] ${
                            currentRationale.evidenceId
                              ? 'border-[#f5b841]/60'
                              : 'border-[var(--color-rule)]'
                          }`}
                        >
                          <option value="">Select contradicting exhibit…</option>
                          {evidence.map((ev) => (
                            <option key={ev.id} value={ev.id}>
                              {ev.catalogCode} — {ev.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor={`exp-${stmt.id}`} className="block text-xs text-[#fcd37d]">
                          Brief Contradiction Note (optional)
                        </label>
                        <input
                          id={`exp-${stmt.id}`}
                          type="text"
                          maxLength={400}
                          value={currentRationale.explanation}
                          onChange={(e) =>
                            onUpdateRationale(stmt.id, {
                              ...currentRationale,
                              explanation: e.target.value,
                            })
                          }
                          placeholder="State what the evidence actually proves…"
                          className="mt-1.5 w-full rounded-sm border border-[var(--color-rule)] bg-[#060a12] px-3 py-2.5 text-sm text-[#f1f5f9] placeholder:text-[#64748b] focus:border-[#2dd4bf]"
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="border border-[var(--color-rule)] bg-[#10192b] p-5">
            <label htmlFor="general-accusation-note" className="block text-xs text-[#fcd37d]">
              Closing Detective Note (optional)
            </label>
            <textarea
              id="general-accusation-note"
              rows={2}
              maxLength={600}
              value={generalNote}
              onChange={(e) => onGeneralNoteChange(e.target.value)}
              placeholder="Summarize who committed the crime and why the narrator obscured the facts…"
              className="mt-2 w-full rounded-sm border border-[var(--color-rule)] bg-[#060a12] p-3 text-sm text-[#f1f5f9] placeholder:text-[#64748b] focus:border-[#2dd4bf]"
            />
          </div>

          {missingExhibitStatements.length > 0 && (
            <div
              role="status"
              className="flex items-start gap-3 rounded-sm border border-[#f5b841]/45 bg-[#f5b841]/10 px-4 py-3 text-xs leading-relaxed text-[#fef3c7]"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#f5b841]" aria-hidden="true" />
              <p>
                Missing supporting exhibit on{' '}
                <span className="font-mono font-medium text-[#f1f5f9]">{missingProofIds}</span>.
                Attach the matching exhibit to secure each{' '}
                <span className="font-mono text-[#fcd37d]">+5</span> proof bonus (up to{' '}
                <span className="font-mono text-[#fcd37d]">
                  +{missingExhibitStatements.length * 5}
                </span>{' '}
                points).
              </p>
            </div>
          )}

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-[#a3b3c9]">
              {selectedLieIds.length < 3
                ? `Tip: There are exactly 3 lies hidden in the briefing (${3 - selectedLieIds.length} remaining to dock).`
                : missingExhibitStatements.length > 0
                  ? 'All 3 lies docked. Consider attaching supporting exhibits before reviewing.'
                  : 'All 3 lies docked with supporting exhibits attached.'}
            </p>
            <button
              type="button"
              disabled={selectedLieIds.length === 0}
              onClick={() => setReviewStep(true)}
              className="inline-flex items-center justify-center gap-2 rounded-sm bg-[#e63956] px-6 py-3 text-sm font-semibold text-[#f1f5f9] hover:bg-[#f4516c] disabled:opacity-45 whitespace-nowrap cursor-pointer"
            >
              <span>Review Accusation</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-7 space-y-6">
          <div className="registration-marks border border-[var(--color-rule-strong)] bg-[#10192b] p-6 sm:p-7">
            <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#f5b841]">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Final Filing Review — Scoring cannot be repeated after submission</span>
            </div>

            {missingExhibitStatements.length > 0 && (
              <div
                role="alert"
                className="mt-5 flex flex-col gap-3 rounded-sm border border-[#f5b841]/55 bg-[#f5b841]/10 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-3 text-xs leading-relaxed text-[#fef3c7]">
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0 text-[#fcd37d]"
                    aria-hidden="true"
                  />
                  <p>
                    <span className="font-medium text-[#f1f5f9]">Supporting evidence missing:</span>{' '}
                    <span className="font-mono text-[#fcd37d]">{missingProofIds}</span>{' '}
                    {missingExhibitStatements.length === 1 ? 'has' : 'have'} no exhibit attached.
                    Submitting without matching proof risks forfeiting{' '}
                    <span className="font-mono font-medium text-[#f1f5f9]">
                      +{missingExhibitStatements.length * 5}
                    </span>{' '}
                    proof bonus points.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setReviewStep(false)}
                  className="shrink-0 rounded-sm border border-[#f5b841]/60 bg-[#0a101d] px-3 py-1.5 text-xs font-medium text-[#fcd37d] hover:bg-[#17233a] whitespace-nowrap cursor-pointer"
                >
                  Attach Exhibits
                </button>
              </div>
            )}

            {selectedLieIds.length < 3 && (
              <p className="mt-4 text-xs text-[#fcd37d]">
                Note: You have accused {selectedLieIds.length} of 3 lies. Remaining unflagged
                statements will be endorsed as true.
              </p>
            )}

            <div className="mt-6 grid gap-7 md:grid-cols-2">
              <div>
                <h2 className="font-serif text-xl font-semibold text-[#f4516c]">
                  Accused as Lies ({selectedStatements.length})
                </h2>
                <ul className="mt-3 space-y-3">
                  {selectedStatements.map((s) => {
                    const rat = rationales[s.id];
                    const attachedExhibit = evidence.find((e) => e.id === rat?.evidenceId);
                    const evLabel = attachedExhibit
                      ? `${attachedExhibit.catalogCode} — ${attachedExhibit.name}`
                      : null;
                    return (
                      <li
                        key={s.id}
                        className="border border-[#e63956]/55 bg-[#1a1220] p-3.5 text-sm"
                      >
                        <p className="font-mono text-xs text-[#f4516c]">{s.id}</p>
                        <p className="mt-1 leading-relaxed text-[#f1f5f9]">{s.text}</p>
                        {evLabel ? (
                          <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-[#fcd37d]">
                            <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>
                              Exhibit attached: <span className="font-medium">{evLabel}</span>
                            </span>
                          </p>
                        ) : (
                          <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-[#f5b841]">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>No exhibit attached (+0 proof bonus without written proof)</span>
                          </p>
                        )}
                        {rat?.explanation && (
                          <p className="mt-1 text-xs text-[#a3b3c9]">Note: “{rat.explanation}”</p>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>

              <div>
                <h2 className="font-serif text-xl font-semibold text-[#5eead4]">
                  Endorsed as True ({endorsedTrueStatements.length})
                </h2>
                <ul className="mt-3 space-y-3">
                  {endorsedTrueStatements.map((s) => (
                    <li
                      key={s.id}
                      className="border border-[var(--color-rule)] bg-[#0a101d] p-3.5 text-sm"
                    >
                      <p className="font-mono text-xs text-[#2dd4bf]">{s.id}</p>
                      <p className="mt-1 leading-relaxed text-[#a3b3c9]">{s.text}</p>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="mt-8 flex flex-col gap-3 border-t border-[var(--color-rule)] pt-6 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setReviewStep(false)}
                className="inline-flex items-center justify-center gap-1.5 rounded-sm border border-[var(--color-rule-strong)] px-5 py-3 text-sm text-[#f1f5f9] hover:border-[#2dd4bf]/60 cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Edit Selection</span>
              </button>

              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => {
                  audioEngine.playSfx('stamp');
                  onSubmitAccusation();
                }}
                className="inline-flex items-center justify-center gap-2 rounded-sm bg-[#e63956] px-7 py-3 text-sm font-semibold text-[#f1f5f9] hover:bg-[#f4516c] disabled:opacity-60 cursor-pointer"
              >
                {isSubmitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Check className="h-4 w-4" aria-hidden="true" />
                )}
                <span>{isSubmitting ? 'Evaluating Verdict…' : 'Submit Formal Accusation'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
