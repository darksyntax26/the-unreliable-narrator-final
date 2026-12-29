import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Eye, Flag, Link2, Loader2, Radar, Trash2 } from 'lucide-react';
import { audioEngine } from '../lib/audio';
import { gsap, useGSAP, useReducedMotion } from '../lib/motion';
import type {
  AccusationRationale,
  EvidenceId,
  EvidenceIntelligenceSnapshot,
  EvidenceItem,
  PublicStatement,
  ScannerLink,
  StatementId,
  TimelineEvent,
  WitnessId,
  WitnessProfile,
} from '../types/game';

export type TheoryTag = 'unverified' | 'supported' | 'questionable' | 'contradiction';

const THEORY_CYCLE: readonly TheoryTag[] = ['unverified', 'supported', 'questionable', 'contradiction'];
const THEORY_STYLES: Record<TheoryTag, { label: string; color: string; stroke: string }> = {
  unverified: { label: 'Unverified', color: 'border-[var(--color-rule-strong)] text-[#a3b3c9]', stroke: '#64748b' },
  supported: { label: 'Supported', color: 'border-[#f5b841] bg-[#f5b841]/12 text-[#fcd37d]', stroke: '#f5b841' },
  questionable: { label: 'Questionable', color: 'border-[#fb923c] bg-[#fb923c]/12 text-[#fdba74]', stroke: '#fb923c' },
  contradiction: { label: 'Contradiction', color: 'border-[#e63956] bg-[#e63956]/15 text-[#f4516c]', stroke: '#e63956' },
};

interface EvidenceBoardViewProps {
  statements: PublicStatement[];
  evidence: EvidenceItem[];
  witnesses: WitnessProfile[];
  timelineEvents: TimelineEvent[];
  flaggedLieIds: StatementId[];
  rationales: Partial<Record<StatementId, AccusationRationale>>;
  onLinkStatementToEvidence: (statementId: StatementId, evidenceId: EvidenceId | '') => void;
  onToggleFlag: (id: StatementId) => void;
  scannerLinks: ScannerLink[];
  scannerUsed: boolean;
  scannerCharges: number;
  isScanning: boolean;
  onRunScanner: () => void;
  onOpenEvidence: (id: EvidenceId) => void;
  onOpenWitness: (id: WitnessId) => void;
  onOpenScene?: () => void;
  onOpenArchive?: () => void;
  intelligence?: EvidenceIntelligenceSnapshot | null;
  onGoToAccusation: () => void;
  onBack: () => void;
}

interface LineCoords {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind: 'player' | 'scanner';
  stroke: string;
}

export function EvidenceBoardView({
  statements,
  evidence,
  witnesses,
  timelineEvents,
  flaggedLieIds,
  rationales,
  onLinkStatementToEvidence,
  onToggleFlag,
  scannerLinks,
  scannerUsed,
  scannerCharges,
  isScanning,
  onRunScanner,
  onOpenEvidence,
  onOpenWitness,
  onOpenScene,
  onOpenArchive,
  intelligence = null,
  onGoToAccusation,
  onBack,
}: EvidenceBoardViewProps) {
  const [selectedStmtId, setSelectedStmtId] = useState<StatementId | null>(null);
  const [theoryTags, setTheoryTags] = useState<Partial<Record<StatementId, TheoryTag>>>({});
  const [lines, setLines] = useState<LineCoords[]>([]);
  const boardRef = useRef<HTMLDivElement | null>(null);
  const stmtRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const evRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const pathRefs = useRef<Record<string, SVGPathElement | null>>({});
  const drawnIdsRef = useRef<Set<string>>(new Set());
  const reduced = useReducedMotion();

  const sharesTimelineEvent = useCallback(
    (stmtId: StatementId, evId: EvidenceId) =>
      timelineEvents.some(
        (evt) => evt.relatedStatementIds.includes(stmtId) && evt.relatedEvidenceIds.includes(evId),
      ),
    [timelineEvents],
  );

  const recomputeLines = useCallback(() => {
    const container = boardRef.current;
    if (!container) return;
    const base = container.getBoundingClientRect();
    if (base.width < 768) {
      setLines([]);
      return;
    }

    const next: LineCoords[] = [];

    for (const scan of scannerLinks) {
      const sEl = stmtRefs.current[scan.statementId];
      const eEl = evRefs.current[scan.evidenceId];
      if (!sEl || !eEl) continue;
      const sr = sEl.getBoundingClientRect();
      const er = eEl.getBoundingClientRect();
      next.push({
        id: `scan-${scan.statementId}-${scan.evidenceId}`,
        x1: sr.right - base.left,
        y1: sr.top + sr.height / 2 - base.top,
        x2: er.left - base.left,
        y2: er.top + er.height / 2 - base.top,
        kind: 'scanner',
        stroke: '#2dd4bf',
      });
    }

    for (const stmt of statements) {
      const evId = rationales[stmt.id]?.evidenceId;
      if (!evId) continue;
      const sEl = stmtRefs.current[stmt.id];
      const eEl = evRefs.current[evId];
      if (!sEl || !eEl) continue;
      const sr = sEl.getBoundingClientRect();
      const er = eEl.getBoundingClientRect();
      const tag = theoryTags[stmt.id] ?? (flaggedLieIds.includes(stmt.id) ? 'contradiction' : 'supported');
      next.push({
        id: `pin-${stmt.id}-${evId}`,
        x1: sr.right - base.left,
        y1: sr.top + sr.height / 2 - base.top,
        x2: er.left - base.left,
        y2: er.top + er.height / 2 - base.top,
        kind: 'player',
        stroke: THEORY_STYLES[tag].stroke,
      });
    }

    setLines(next);
  }, [statements, rationales, scannerLinks, theoryTags, flaggedLieIds]);

  useLayoutEffect(() => {
    recomputeLines();
  }, [recomputeLines]);

  useEffect(() => {
    window.addEventListener('resize', recomputeLines);
    return () => window.removeEventListener('resize', recomputeLines);
  }, [recomputeLines]);

  // Animate newly added SVG connection threads via stroke-dashoffset
  useGSAP(
    () => {
      if (reduced || lines.length === 0) return;
      for (const line of lines) {
        if (drawnIdsRef.current.has(line.id)) continue;
        const path = pathRefs.current[line.id];
        if (!path || typeof path.getTotalLength !== 'function') continue;
        drawnIdsRef.current.add(line.id);
        try {
          const len = path.getTotalLength();
          if (!Number.isFinite(len) || len <= 0) continue;
          if (line.kind === 'player') {
            gsap.fromTo(
              path,
              { strokeDasharray: len, strokeDashoffset: len },
              {
                strokeDashoffset: 0,
                duration: 0.55,
                ease: 'power3.out',
                onComplete: () => {
                  path.style.strokeDasharray = '';
                  path.style.strokeDashoffset = '';
                },
              },
            );
          } else {
            gsap.fromTo(path, { opacity: 0 }, { opacity: 0.72, duration: 0.45, ease: 'power2.out' });
          }
        } catch {
          // fail open
        }
      }
    },
    { scope: boardRef, dependencies: [lines, reduced] },
  );

  const handleSelectEvidence = (evId: EvidenceId) => {
    if (!selectedStmtId) {
      onOpenEvidence(evId);
      return;
    }
    audioEngine.playSfx('evidence');
    onLinkStatementToEvidence(selectedStmtId, evId);
    setSelectedStmtId(null);
  };

  const cycleTheory = (stmtId: StatementId) => {
    audioEngine.playSfx('click');
    setTheoryTags((prev) => {
      const current = prev[stmtId] ?? (flaggedLieIds.includes(stmtId) ? 'contradiction' : 'supported');
      const next = THEORY_CYCLE[(THEORY_CYCLE.indexOf(current) + 1) % THEORY_CYCLE.length];
      return { ...prev, [stmtId]: next };
    });
  };

  const scannedEvidenceIds = new Set(scannerLinks.map((l) => l.evidenceId));
  const scannedStatementIds = new Set(scannerLinks.map((l) => l.statementId));

  return (
    <div className="mx-auto max-w-7xl px-4 py-7 sm:px-6 lg:px-8 animate-fade-in">
      <div className="flex flex-col gap-4 border-b border-[var(--color-rule)] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.14em] text-[#5eead4] hover:text-[#f1f5f9] cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Workspace</span>
          </button>
          <h1 className="mt-1.5 font-serif text-3xl sm:text-4xl font-semibold text-[#f1f5f9]">
            Investigation Board
          </h1>
          <p className="mt-1 text-sm text-[#a3b3c9]">
            Connect statements to physical exhibits. Cyan lines mark Scanner leads, Amber marks supported links, Crimson marks contradictions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {onOpenScene && (
            <button
              type="button"
              onClick={onOpenScene}
              className="inline-flex items-center gap-1.5 rounded-sm border border-[var(--color-rule)] bg-[#10192b] px-3.5 py-2 text-xs text-[#f1f5f9] hover:border-[#2dd4bf]/60 cursor-pointer"
            >
              <Eye className="h-3.5 w-3.5 text-[#2dd4bf]" aria-hidden="true" />
              <span>Crime Scene</span>
            </button>
          )}
          {onOpenArchive && (
            <button
              type="button"
              onClick={onOpenArchive}
              className="inline-flex items-center gap-1.5 rounded-sm border border-[var(--color-rule)] bg-[#10192b] px-3.5 py-2 text-xs text-[#fcd37d] hover:border-[#f5b841]/60 cursor-pointer"
            >
              <Link2 className="h-3.5 w-3.5 text-[#f5b841]" aria-hidden="true" />
              <span>Archive Forge</span>
            </button>
          )}
          <button
            type="button"
            disabled={isScanning || (!scannerUsed && scannerCharges <= 0)}
            onClick={() => {
              audioEngine.playSfx('scan');
              onRunScanner();
            }}
            className="inline-flex items-center gap-2 rounded-sm border border-[#2dd4bf]/60 bg-[#2dd4bf]/12 px-4 py-2 text-xs font-medium text-[#5eead4] hover:bg-[#2dd4bf]/20 disabled:opacity-45 cursor-pointer"
          >
            {isScanning ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Radar className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>
              {scannerUsed ? 'Scanner Active' : `Run Scanner (${scannerCharges} left)`}
            </span>
          </button>

          <button
            type="button"
            onClick={onGoToAccusation}
            className="inline-flex items-center gap-2 rounded-sm bg-[#e63956] px-4 py-2 text-xs font-semibold uppercase tracking-wider text-[#f1f5f9] hover:bg-[#f4516c] cursor-pointer"
          >
            <span>Accusation</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {intelligence && (
        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border border-[var(--color-rule)] bg-[#10192b] px-4 py-3 text-xs">
          <p className="text-[#a3b3c9]">
            <span className="mr-2 font-mono text-[#5eead4] tabular-nums">
              {intelligence.coveragePercent}% COVERAGE
            </span>
            {intelligence.recommendedNextAction}
          </p>
          {intelligence.readyCombinations.length > 0 && onOpenArchive && (
            <button
              type="button"
              onClick={onOpenArchive}
              className="shrink-0 font-mono text-[11px] uppercase tracking-wider text-[#fcd37d] underline cursor-pointer"
            >
              {intelligence.readyCombinations.length} clue pair ready
            </button>
          )}
        </div>
      )}

      {selectedStmtId && (
        <div className="mt-5 flex items-center justify-between border border-[#f5b841]/55 bg-[#f5b841]/12 px-4 py-3 text-xs text-[#fef3c7]">
          <p className="inline-flex items-center gap-2">
            <Link2 className="h-3.5 w-3.5 text-[#f5b841]" aria-hidden="true" />
            <span>
              Connecting{' '}
              <span className="font-mono font-semibold text-[#fcd37d]">{selectedStmtId}</span> —
              click any exhibit on the right to draw the thread.
            </span>
          </p>
          <button
            type="button"
            onClick={() => setSelectedStmtId(null)}
            className="text-[#fcd37d] underline cursor-pointer"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Slate Board */}
      <div
        ref={boardRef}
        className="registration-marks relative mt-6 border border-[var(--color-rule-strong)] bg-[#060a12] p-5 sm:p-7"
        style={{
          backgroundImage: 'radial-gradient(rgba(45,212,191,0.11) 1px, transparent 1px)',
          backgroundSize: '26px 26px',
        }}
      >
        <svg
          className="pointer-events-none absolute inset-0 hidden md:block h-full w-full"
          aria-hidden="true"
        >
          {lines.map((line) => {
            const dx = Math.abs(line.x2 - line.x1) * 0.45;
            const d = `M ${line.x1} ${line.y1} C ${line.x1 + dx} ${line.y1}, ${line.x2 - dx} ${line.y2}, ${line.x2} ${line.y2}`;
            return (
              <path
                key={line.id}
                ref={(el) => {
                  pathRefs.current[line.id] = el;
                }}
                d={d}
                fill="none"
                stroke={line.stroke}
                strokeWidth={line.kind === 'player' ? 2.4 : 1.75}
                strokeDasharray={line.kind === 'scanner' ? '5 6' : undefined}
                strokeOpacity={line.kind === 'player' ? 0.94 : 0.72}
              />
            );
          })}
        </svg>

        <div className="relative z-10 grid gap-8 md:grid-cols-12 items-start">
          {/* Left: Statements */}
          <div className="md:col-span-6 space-y-3">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#f5b841]">
              Narrator Statements (Pin &amp; Rate Theory)
            </p>
            {statements.map((stmt) => {
              const linkedEvId = rationales[stmt.id]?.evidenceId;
              const linkedEv = evidence.find((e) => e.id === linkedEvId);
              const isSelected = selectedStmtId === stmt.id;
              const isFlagged = flaggedLieIds.includes(stmt.id);
              const scanHit = scannerUsed && scannedStatementIds.has(stmt.id);
              const theory = theoryTags[stmt.id] ?? (isFlagged ? 'contradiction' : 'supported');
              const overlapsTimeline = linkedEvId ? sharesTimelineEvent(stmt.id, linkedEvId) : false;
              const stmtIntel = intelligence?.statementLinks.find((l) => l.statementId === stmt.id);
              const noPublicOverlap =
                Boolean(linkedEvId) &&
                Boolean(stmtIntel) &&
                !overlapsTimeline &&
                !(stmtIntel?.discoveredExhibitIds.includes(linkedEvId!) ?? false);

              return (
                <div
                  key={stmt.id}
                  ref={(el) => {
                    stmtRefs.current[stmt.id] = el;
                  }}
                  className={`border p-4 transition-colors ${
                    isSelected
                      ? 'border-[#f5b841] bg-[#17233a]'
                      : isFlagged
                        ? 'border-[#e63956]/75 bg-[#1a1220]'
                        : scanHit
                          ? 'border-[#2dd4bf]/55 bg-[#10192b]'
                          : 'border-[var(--color-rule)] bg-[#10192b]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs text-[#f5b841]">{stmt.id}</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onToggleFlag(stmt.id)}
                        className={`inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                          isFlagged
                            ? 'bg-[#e63956] text-[#f1f5f9]'
                            : 'border border-[var(--color-rule)] text-[#a3b3c9] hover:text-[#f4516c]'
                        }`}
                      >
                        <Flag className="h-2.5 w-2.5" aria-hidden="true" />
                        <span>{isFlagged ? 'Flagged' : 'Flag'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedStmtId(isSelected ? null : stmt.id)}
                        className="inline-flex items-center gap-1 rounded-sm border border-[#2dd4bf]/50 bg-[#0a101d] px-2 py-0.5 text-[11px] text-[#5eead4] hover:bg-[#2dd4bf]/15 cursor-pointer"
                      >
                        <Link2 className="h-2.5 w-2.5" aria-hidden="true" />
                        <span>{isSelected ? 'Picking…' : 'Pin'}</span>
                      </button>
                    </div>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-[#f1f5f9]">{stmt.text}</p>

                  {linkedEv && (
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-rule)] pt-2 text-[11px]">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[#f1f5f9]">
                          <span className="font-mono text-[#fcd37d]">{linkedEv.catalogCode}</span> ·{' '}
                          {linkedEv.name}
                        </span>
                        {overlapsTimeline && (
                          <span className="border border-[#2dd4bf]/40 bg-[#2dd4bf]/10 px-1.5 py-0.5 font-mono text-[11px] uppercase text-[#5eead4]">
                            Shared event
                          </span>
                        )}
                        {noPublicOverlap && (
                          <span className="border border-[#f5b841]/45 bg-[#f5b841]/10 px-1.5 py-0.5 font-mono text-[11px] uppercase text-[#fcd37d]">
                            Check link
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => cycleTheory(stmt.id)}
                          title="Click to cycle your personal assessment"
                          className={`rounded-sm border px-2 py-0.5 font-mono text-[11px] cursor-pointer ${THEORY_STYLES[theory].color}`}
                        >
                          {THEORY_STYLES[theory].label}
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove link from ${stmt.id}`}
                          onClick={() => onLinkStatementToEvidence(stmt.id, '')}
                          className="text-[#64748b] hover:text-[#f4516c] cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Right: Exhibits */}
          <div className="md:col-span-5 md:col-start-8 space-y-3">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#2dd4bf]">
              Case Exhibits ({selectedStmtId ? 'Click to Pin' : 'Click to Inspect'})
            </p>
            {evidence.map((ev) => {
              const scanHit = scannerUsed && scannedEvidenceIds.has(ev.id);
              const linkedWitnesses = ev.relatedWitnessIds
                .map((id) => witnesses.find((w) => w.id === id))
                .filter((w): w is WitnessProfile => Boolean(w));

              return (
                <div
                  key={ev.id}
                  ref={(el) => {
                    evRefs.current[ev.id] = el;
                  }}
                  className={`border transition-colors ${
                    selectedStmtId
                      ? 'border-[#f5b841]/70 bg-[#17233a]'
                      : scanHit
                        ? 'border-[#2dd4bf]/60 bg-[#10192b]'
                        : 'border-[var(--color-rule)] bg-[#10192b]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleSelectEvidence(ev.id)}
                    className="w-full p-4 text-left hover:bg-[#1f2f4c] cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-[#f5b841]">{ev.catalogCode}</span>
                      {scanHit && (
                        <span className="font-mono text-[11px] uppercase text-[#5eead4]">
                          Scanner Lead
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-sm font-medium text-[#f1f5f9]">{ev.name}</p>
                    <p className="mt-1 text-xs leading-relaxed text-[#a3b3c9]">{ev.summary}</p>
                  </button>
                  {linkedWitnesses.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 border-t border-[var(--color-rule)] px-4 py-2 text-[11px]">
                      <span className="text-[#64748b]">Witnesses:</span>
                      {linkedWitnesses.map((w) => (
                        <button
                          key={w.id}
                          type="button"
                          onClick={() => onOpenWitness(w.id)}
                          className="text-[#5eead4] underline decoration-[#2dd4bf]/40 underline-offset-2 hover:text-[#f1f5f9] cursor-pointer"
                        >
                          {w.name.split(' ')[0]}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Scanner clues list */}
      {scannerUsed && scannerLinks.length > 0 && (
        <section className="mt-7 border border-[#2dd4bf]/45 bg-[#10192b] p-5">
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#2dd4bf]">
            Evidence Scanner Cross-Reference Leads
          </p>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2">
            {scannerLinks.map((link) => {
              const ev = evidence.find((e) => e.id === link.evidenceId);
              return (
                <li
                  key={`${link.statementId}-${link.evidenceId}`}
                  className="border border-[var(--color-rule)] bg-[#0a101d] p-3.5 text-xs"
                >
                  <p className="font-mono text-[#5eead4]">
                    {link.statementId} ↔ {ev?.catalogCode ?? link.evidenceId}
                  </p>
                  <p className="mt-1 leading-relaxed text-[#a3b3c9]">{link.clue}</p>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
