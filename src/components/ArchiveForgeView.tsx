import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  FileSearch,
  Layers,
  LayoutGrid,
  Link2,
  MessageSquare,
  Search,
  Sparkles,
} from 'lucide-react';
import { audioEngine } from '../lib/audio';
import type {
  AccusationRationale,
  EvidenceId,
  EvidenceIntelligenceSnapshot,
  EvidenceItem,
  InterrogationMessage,
  InvestigationStateSnapshot,
  PublicCaseInfo,
  PublicStatement,
  RevealedHint,
  StatementId,
  WitnessId,
} from '../types/game';
import { SkeletonHandoff, SlidingPillNav, type SlidingPillItem } from './ui';

interface ArchiveForgeViewProps {
  caseInfo: PublicCaseInfo;
  statements: PublicStatement[];
  evidence: EvidenceItem[];
  inspectedEvidenceIds: EvidenceId[];
  interrogationHistory: Record<WitnessId, InterrogationMessage[]>;
  revealedHints: RevealedHint[];
  flaggedLieIds: StatementId[];
  rationales: Partial<Record<StatementId, AccusationRationale>>;
  investigationState: InvestigationStateSnapshot | null;
  intelligence: EvidenceIntelligenceSnapshot | null;
  isLoadingIntelligence: boolean;
  onRefreshIntelligence: () => void;
  onCombineClues: (clueA: string, clueB: string) => Promise<void>;
  onOpenEvidence: (id: EvidenceId) => void;
  onOpenWitness: (id: WitnessId) => void;
  onOpenBoard: () => void;
  onBack: () => void;
}

type ArchiveTab = 'overview' | 'exhibits' | 'clues' | 'transcripts' | 'matrix';

const READINESS_BADGE: Record<string, string> = {
  strong: 'border-[#2dd4bf]/60 bg-[#2dd4bf]/12 text-[#5eead4]',
  partial: 'border-[#f5b841]/60 bg-[#f5b841]/12 text-[#fcd37d]',
  unexplored: 'border-[var(--color-rule)] bg-[#0a101d] text-[#64748b]',
};

export function ArchiveForgeView({
  caseInfo,
  statements,
  evidence,
  inspectedEvidenceIds,
  interrogationHistory,
  revealedHints,
  flaggedLieIds,
  rationales,
  investigationState,
  intelligence,
  isLoadingIntelligence,
  onRefreshIntelligence,
  onCombineClues,
  onOpenEvidence,
  onOpenWitness,
  onOpenBoard,
  onBack,
}: ArchiveForgeViewProps) {
  const [tab, setTab] = useState<ArchiveTab>('overview');
  const [query, setQuery] = useState('');
  const [combiningId, setCombiningId] = useState<string | null>(null);

  const normalizedQuery = query.trim().toLowerCase();

  const revealedClues = useMemo(
    () =>
      (investigationState?.clues ?? []).filter(
        (c) => Boolean(c.revealDetail) && c.state !== 'undiscovered' && c.state !== 'located',
      ),
    [investigationState],
  );

  const filteredExhibits = useMemo(
    () =>
      evidence.filter((ev) => {
        if (!normalizedQuery) return true;
        return `${ev.catalogCode} ${ev.name} ${ev.summary} ${ev.locationFound}`
          .toLowerCase()
          .includes(normalizedQuery);
      }),
    [evidence, normalizedQuery],
  );

  const filteredClues = useMemo(
    () =>
      revealedClues.filter((c) => {
        if (!normalizedQuery) return true;
        return `${c.title} ${c.summary} ${c.revealDetail ?? ''}`
          .toLowerCase()
          .includes(normalizedQuery);
      }),
    [revealedClues, normalizedQuery],
  );

  const totalExchanges = useMemo(
    () =>
      Object.values(interrogationHistory).reduce(
        (acc, msgs) => acc + msgs.filter((m) => m.sender === 'detective').length,
        0,
      ),
    [interrogationHistory],
  );

  const handleCombine = async (id: string, clueA: string, clueB: string) => {
    setCombiningId(id);
    audioEngine.playSfx('evidence');
    try {
      await onCombineClues(clueA, clueB);
      onRefreshIntelligence();
    } finally {
      setCombiningId(null);
    }
  };

  const tabItems: Array<SlidingPillItem<ArchiveTab>> = [
    { id: 'overview', label: 'Overview', icon: <Layers className="h-3.5 w-3.5" aria-hidden="true" /> },
    { id: 'exhibits', label: 'Exhibits', icon: <FileSearch className="h-3.5 w-3.5" aria-hidden="true" /> },
    { id: 'clues', label: 'Clues', icon: <BookOpen className="h-3.5 w-3.5" aria-hidden="true" /> },
    { id: 'transcripts', label: 'Transcripts', icon: <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" /> },
    { id: 'matrix', label: 'Matrix', icon: <Link2 className="h-3.5 w-3.5" aria-hidden="true" /> },
  ];

  const coveragePct = intelligence?.coveragePercent ?? 0;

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
          <div className="mt-2 flex items-center gap-2.5">
            <Archive className="h-6 w-6 text-[#2dd4bf]" aria-hidden="true" />
            <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#f1f5f9]">
              Archive Forge
            </h1>
          </div>
          <p className="mt-1 text-sm text-[#a3b3c9]">
            Live synthesis built strictly from your discoveries in Case {caseInfo.caseNumber} — {caseInfo.caseTitle}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onRefreshIntelligence}
            disabled={isLoadingIntelligence}
            className="inline-flex items-center gap-1.5 rounded-sm border border-[#2dd4bf]/55 bg-[#10192b] px-3.5 py-2 text-xs text-[#5eead4] hover:bg-[#17233a] disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isLoadingIntelligence ? 'Analysing…' : 'Refresh Analysis'}</span>
          </button>
          <button
            type="button"
            onClick={onOpenBoard}
            className="inline-flex items-center gap-1.5 rounded-sm bg-[#e63956] px-4 py-2 text-xs font-semibold uppercase tracking-wider text-[#f1f5f9] hover:bg-[#f4516c] cursor-pointer"
          >
            <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Evidence Board</span>
          </button>
        </div>
      </div>

      {/* Coverage Strip with Cyan/Amber Readiness Bar */}
      <div className="mt-6 border border-[var(--color-rule)] bg-[#10192b] p-5">
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-5 text-xs">
          <div>
            <dt className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">
              Archive Coverage
            </dt>
            <dd className="mt-1 font-mono text-2xl text-[#5eead4] tabular-nums">
              {intelligence ? `${coveragePct}%` : '—'}
            </dd>
          </div>
          <div>
            <dt className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">
              Exhibits Logged
            </dt>
            <dd className="mt-1 font-mono text-2xl text-[#fcd37d] tabular-nums">
              {inspectedEvidenceIds.length}/{evidence.length}
            </dd>
          </div>
          <div>
            <dt className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">
              Clues Uncovered
            </dt>
            <dd className="mt-1 font-mono text-2xl text-[#f1f5f9] tabular-nums">
              {revealedClues.length}/{caseInfo.clueCount ?? revealedClues.length}
            </dd>
          </div>
          <div>
            <dt className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">
              Deductions Linked
            </dt>
            <dd className="mt-1 font-mono text-2xl text-[#f1f5f9] tabular-nums">
              {investigationState?.completedCombinations.length ?? 0}
            </dd>
          </div>
          <div>
            <dt className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">
              Witness Turns
            </dt>
            <dd className="mt-1 font-mono text-2xl text-[#f1f5f9] tabular-nums">
              {totalExchanges}
            </dd>
          </div>
        </dl>
        <div className="mt-4 h-[3px] w-full overflow-hidden rounded-full bg-[#060a12]" aria-hidden="true">
          <div
            className="h-full transition-all duration-500"
            style={{
              width: `${coveragePct}%`,
              background: 'linear-gradient(90deg, #2dd4bf 0%, #f5b841 100%)',
            }}
          />
        </div>
      </div>

      {/* Sliding Pill Tabs & Search */}
      <div className="mt-6 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between border-b border-[var(--color-rule)] pb-3">
        <div className="max-w-full overflow-x-auto pb-1 lg:pb-0">
          <SlidingPillNav
            items={tabItems}
            activeId={tab}
            onSelect={(next) => {
              audioEngine.playSfx('click');
              setTab(next);
            }}
            ariaLabel="Archive Forge sections"
            size="sm"
            tone="cyan"
          />
        </div>

        <label className="relative flex items-center">
          <Search
            className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[#64748b]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter discovered records…"
            aria-label="Filter discovered archive records"
            className="w-full lg:w-60 rounded-sm border border-[var(--color-rule)] bg-[#060a12] pl-8 pr-3 py-2 text-xs text-[#f1f5f9] placeholder:text-[#64748b] focus:border-[#2dd4bf]"
          />
        </label>
      </div>

      {/* Tab Content wrapped in SkeletonHandoff for intelligence refresh */}
      <div className="mt-6">
        <SkeletonHandoff ready={!isLoadingIntelligence} rows={3}>
          {tab === 'overview' && (
            <div className="grid gap-6 lg:grid-cols-12">
              <section className="lg:col-span-7 space-y-5">
                {intelligence && (
                  <div className="border-l-2 border-[#2dd4bf] bg-[#10192b] border border-[var(--color-rule)] p-5">
                    <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#2dd4bf]">
                      Recommended Investigative Lead
                    </p>
                    <p className="mt-2 font-serif text-xl text-[#f1f5f9]">
                      {intelligence.recommendedNextAction}
                    </p>
                  </div>
                )}

                {intelligence && intelligence.readyCombinations.length > 0 && (
                  <div className="border border-[#f5b841]/50 bg-[#f5b841]/8 p-5 space-y-3">
                    <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#fcd37d]">
                      Ready Clue Combinations ({intelligence.readyCombinations.length})
                    </p>
                    {intelligence.readyCombinations.map((combo) => (
                      <div
                        key={combo.id}
                        className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border border-[var(--color-rule)] bg-[#0a101d] p-3.5 text-xs"
                      >
                        <div>
                          <p className="font-medium text-[#f1f5f9]">
                            {combo.clueTitles[0]} + {combo.clueTitles[1]}
                          </p>
                          <p className="mt-0.5 font-mono text-[11px] text-[#5eead4]">
                            Links toward {combo.linkedStatementIds.join(', ')}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={combiningId === combo.id}
                          onClick={() => handleCombine(combo.id, combo.clueIds[0], combo.clueIds[1])}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-sm bg-[#2dd4bf] px-3.5 py-2 font-semibold text-[#060a12] hover:bg-[#5eead4] disabled:opacity-50 cursor-pointer"
                        >
                          <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{combiningId === combo.id ? 'Linking…' : 'Combine Clues'}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="border border-[var(--color-rule)] bg-[#10192b] p-5">
                  <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#f5b841]">
                    Active Convergence &amp; Gap Signals
                  </p>
                  {intelligence && intelligence.contradictionSignals.length > 0 ? (
                    <ul className="mt-3 space-y-2.5 text-xs">
                      {intelligence.contradictionSignals.map((sig) => (
                        <li
                          key={sig.id}
                          className="flex gap-3 border border-[var(--color-rule)] bg-[#0a101d] p-3.5"
                        >
                          <AlertTriangle
                            className={`mt-0.5 h-4 w-4 shrink-0 ${
                              sig.severity === 'lead'
                                ? 'text-[#f5b841]'
                                : sig.severity === 'caution'
                                  ? 'text-[#f4516c]'
                                  : 'text-[#64748b]'
                            }`}
                            aria-hidden="true"
                          />
                          <div>
                            <p className="font-medium text-[#f1f5f9]">{sig.title}</p>
                            <p className="mt-0.5 leading-relaxed text-[#a3b3c9]">{sig.detail}</p>
                            <div className="mt-2 flex flex-wrap gap-3">
                              {sig.evidenceIds[0] && (
                                <button
                                  type="button"
                                  onClick={() => onOpenEvidence(sig.evidenceIds[0])}
                                  className="text-[11px] text-[#fcd37d] underline cursor-pointer"
                                >
                                  Open exhibit
                                </button>
                              )}
                              {sig.witnessIds[0] && (
                                <button
                                  type="button"
                                  onClick={() => onOpenWitness(sig.witnessIds[0])}
                                  className="text-[11px] text-[#5eead4] underline cursor-pointer"
                                >
                                  Interview witness
                                </button>
                              )}
                            </div>
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-xs text-[#64748b]">
                      Continue inspecting exhibits, discovering clues, and interviewing witnesses to populate live cross-reference signals.
                    </p>
                  )}
                </div>
              </section>

              <aside className="lg:col-span-5 space-y-5">
                <div className="border border-[var(--color-rule)] bg-[#10192b] p-5">
                  <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#f4516c]">
                    Flagged Suspicions ({flaggedLieIds.length}/3)
                  </p>
                  {flaggedLieIds.length > 0 ? (
                    <ul className="mt-3 space-y-2.5 text-xs">
                      {statements
                        .filter((s) => flaggedLieIds.includes(s.id))
                        .map((stmt) => {
                          const cited = evidence.find((e) => e.id === rationales[stmt.id]?.evidenceId);
                          return (
                            <li
                              key={stmt.id}
                              className="border border-[#e63956]/55 bg-[#1a1220] p-3"
                            >
                              <p className="font-mono text-[#f4516c]">{stmt.id}</p>
                              <p className="mt-1 text-[#f1f5f9]">{stmt.text}</p>
                              <p className="mt-1 text-[11px] text-[#fcd37d]">
                                {cited
                                  ? `Cited: ${cited.catalogCode} — ${cited.name}`
                                  : 'No exhibit linked yet'}
                              </p>
                            </li>
                          );
                        })}
                    </ul>
                  ) : (
                    <p className="mt-2 text-xs text-[#64748b]">
                      No statements flagged yet. Use the Workspace or Evidence Board to mark suspected lies.
                    </p>
                  )}
                </div>

                {revealedHints.length > 0 && (
                  <div className="border border-[var(--color-rule)] bg-[#10192b] p-5">
                    <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#f5b841]">
                      Narrator Nudges Logged ({revealedHints.length})
                    </p>
                    <ul className="mt-2.5 space-y-2 text-xs text-[#fef3c7]">
                      {revealedHints.map((h, idx) => (
                        <li
                          key={`${h.statementId ?? 'h'}-${idx}`}
                          className="border-t border-[var(--color-rule)] pt-2 first:border-t-0 first:pt-0"
                        >
                          <span className="mr-1.5 font-mono text-[#fcd37d]">
                            [{h.statementId ?? 'note'}]
                          </span>
                          {h.hint}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </aside>
            </div>
          )}

          {tab === 'exhibits' && (
            <div className="grid gap-4 md:grid-cols-2">
              {filteredExhibits.map((ev) => {
                const inspected = inspectedEvidenceIds.includes(ev.id);
                return (
                  <article
                    key={ev.id}
                    className="flex flex-col justify-between gap-4 border border-[var(--color-rule)] bg-[#10192b] p-5"
                  >
                    <div>
                      <div className="flex items-center justify-between font-mono text-[11px]">
                        <span className="text-[#f5b841]">
                          {ev.catalogCode} · {ev.category}
                        </span>
                        {inspected ? (
                          <span className="inline-flex items-center gap-1 text-[#5eead4]">
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Logged</span>
                          </span>
                        ) : (
                          <span className="text-[#64748b]">Unexamined</span>
                        )}
                      </div>
                      <h2 className="mt-1.5 font-serif text-2xl font-semibold text-[#f1f5f9]">
                        {ev.name}
                      </h2>
                      <p className="mt-1.5 text-xs leading-relaxed text-[#a3b3c9]">{ev.summary}</p>
                      {inspected && (
                        <p className="mt-3 border-t border-[var(--color-rule)] pt-3 font-serif text-sm italic text-[#fcd37d]">
                          {ev.keyInsight}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenEvidence(ev.id)}
                      className="inline-flex items-center gap-1.5 self-start text-xs text-[#5eead4] hover:text-[#f1f5f9] cursor-pointer"
                    >
                      <span>{inspected ? 'Review Exhibit Plate' : 'Inspect Exhibit Now'}</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </article>
                );
              })}
            </div>
          )}

          {tab === 'clues' && (
            <div className="space-y-6">
              <section>
                <h2 className="font-serif text-2xl text-[#f1f5f9]">
                  Uncovered Clues ({filteredClues.length})
                </h2>
                {filteredClues.length === 0 ? (
                  <p className="mt-2 text-sm text-[#64748b]">
                    Explore the Crime Scene and apply forensic tools to uncover hidden clues. Undiscovered details remain sealed.
                  </p>
                ) : (
                  <div className="mt-3 grid gap-4 md:grid-cols-2">
                    {filteredClues.map((clue) => (
                      <article
                        key={clue.id}
                        className="border border-[var(--color-rule)] bg-[#10192b] p-4"
                      >
                        <p className="font-mono text-[11px] uppercase tracking-wider text-[#f5b841]">
                          {clue.category} · {clue.state} · {clue.linkedStatementIds.join(', ')}
                        </p>
                        <h3 className="mt-1 font-serif text-xl text-[#f1f5f9]">{clue.title}</h3>
                        <p className="mt-2 text-xs leading-relaxed text-[#a3b3c9]">
                          {clue.revealDetail}
                        </p>
                      </article>
                    ))}
                  </div>
                )}
              </section>

              <section className="border-t border-[var(--color-rule)] pt-6">
                <h2 className="font-serif text-2xl text-[#f1f5f9]">
                  Completed Deductions ({investigationState?.completedCombinations.length ?? 0})
                </h2>
                {(investigationState?.completedCombinations.length ?? 0) === 0 ? (
                  <p className="mt-2 text-sm text-[#64748b]">
                    No clue combinations completed yet.
                  </p>
                ) : (
                  <div className="mt-3 space-y-3">
                    {investigationState?.completedCombinations.map((combo) => (
                      <article
                        key={combo.id}
                        className="border border-[#2dd4bf]/55 bg-[#2dd4bf]/8 p-4"
                      >
                        <p className="font-mono text-[11px] uppercase tracking-wider text-[#5eead4]">
                          Verified Link · {combo.linkedStatementIds.join(', ')}
                        </p>
                        <h3 className="mt-1 font-serif text-xl text-[#f1f5f9]">
                          {combo.resultTitle}
                        </h3>
                        <p className="mt-1.5 text-xs leading-relaxed text-[#e2e8f0]">
                          {combo.resultDetail}
                        </p>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {tab === 'transcripts' && (
            <div className="space-y-5">
              {caseInfo.witnesses.map((w) => {
                const msgs = (interrogationHistory[w.id] ?? []).filter((m) =>
                  normalizedQuery ? m.text.toLowerCase().includes(normalizedQuery) : true,
                );
                return (
                  <section
                    key={w.id}
                    className="border border-[var(--color-rule)] bg-[#10192b] p-5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-rule)] pb-3">
                      <div>
                        <h2 className="font-serif text-2xl text-[#f1f5f9]">{w.name}</h2>
                        <p className="text-xs text-[#a3b3c9]">{w.role}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenWitness(w.id)}
                        className="inline-flex items-center gap-1.5 rounded-sm border border-[var(--color-rule)] bg-[#0a101d] px-3 py-1.5 text-xs text-[#5eead4] hover:border-[#2dd4bf]/60 cursor-pointer"
                      >
                        <span>Open Interrogation</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                    {msgs.length === 0 ? (
                      <p className="mt-3 text-xs text-[#64748b]">
                        No matching transcript entries logged with {w.name}.
                      </p>
                    ) : (
                      <ul className="mt-3 space-y-2.5 text-xs">
                        {msgs.slice(-8).map((m) => (
                          <li key={m.id} className="flex gap-2.5">
                            <span
                              className={`w-16 shrink-0 font-mono ${
                                m.sender === 'detective' ? 'text-[#fcd37d]' : 'text-[#5eead4]'
                              }`}
                            >
                              {m.sender === 'detective' ? 'You:' : 'Witness:'}
                            </span>
                            <span className="leading-relaxed text-[#f1f5f9]">{m.text}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                );
              })}
            </div>
          )}

          {tab === 'matrix' && (
            <div className="space-y-3">
              <p className="text-xs text-[#a3b3c9]">
                Shows convergence purely from exhibits you have inspected, clues you have uncovered, timeline entries, and witnesses you have interviewed — never reveals hidden verdicts.
              </p>
              <div className="divide-y divide-[var(--color-rule)] border border-[var(--color-rule)] bg-[#10192b]">
                {statements.map((stmt) => {
                  const info = intelligence?.statementLinks.find((l) => l.statementId === stmt.id);
                  const readiness = info?.readiness ?? 'unexplored';
                  return (
                    <article key={stmt.id} className="p-4 sm:p-5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-xs text-[#f5b841]">{stmt.id}</span>
                        <span
                          className={`rounded-sm border px-2 py-0.5 font-mono text-[11px] uppercase tracking-wider ${READINESS_BADGE[readiness]}`}
                        >
                          {readiness}
                        </span>
                      </div>
                      <p className="text-sm text-[#f1f5f9]">{stmt.text}</p>
                      <p className="text-xs leading-relaxed text-[#a3b3c9]">
                        {info?.feedback ??
                          'Click Refresh Analysis to evaluate discovered evidence coverage.'}
                      </p>
                      {info &&
                        (info.discoveredExhibitCodes.length > 0 ||
                          info.revealedClueTitles.length > 0 ||
                          info.questionedWitnessNames.length > 0) && (
                          <div className="flex flex-wrap gap-2 pt-1 font-mono text-[11px]">
                            {info.discoveredExhibitCodes.map((code) => (
                              <span
                                key={code}
                                className="rounded-sm border border-[#f5b841]/40 bg-[#0a101d] px-2 py-0.5 text-[#fcd37d]"
                              >
                                {code}
                              </span>
                            ))}
                            {info.revealedClueTitles.map((title) => (
                              <span
                                key={title}
                                className="rounded-sm border border-[#2dd4bf]/45 bg-[#2dd4bf]/10 px-2 py-0.5 text-[#5eead4] break-words"
                              >
                                Clue: {title}
                              </span>
                            ))}
                            {info.questionedWitnessNames.map((name) => (
                              <span
                                key={name}
                                className="rounded-sm border border-[var(--color-rule)] bg-[#0a101d] px-2 py-0.5 text-[#e2e8f0]"
                              >
                                Witness: {name}
                              </span>
                            ))}
                          </div>
                        )}
                    </article>
                  );
                })}
              </div>
            </div>
          )}
        </SkeletonHandoff>
      </div>
    </div>
  );
}
