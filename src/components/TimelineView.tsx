import { useState } from 'react';
import { ArrowLeft, Clock, Eye, FileSearch, Flag } from 'lucide-react';
import type { EvidenceId, EvidenceItem, PublicStatement, StatementId, TimelineEvent } from '../types/game';

interface TimelineViewProps {
  caseTitle: string;
  caseNumber: string;
  events: TimelineEvent[];
  evidence: EvidenceItem[];
  statements: PublicStatement[];
  flaggedLieIds: StatementId[];
  onToggleFlag: (id: StatementId) => void;
  onOpenEvidence: (id: EvidenceId) => void;
  onOpenScene?: () => void;
  onBack: () => void;
}

export function TimelineView({
  caseTitle,
  caseNumber,
  events,
  evidence,
  statements,
  flaggedLieIds,
  onToggleFlag,
  onOpenEvidence,
  onOpenScene,
  onBack,
}: TimelineViewProps) {
  const [selectedStmtId, setSelectedStmtId] = useState<StatementId | null>(null);
  const maxMinutes = Math.max(1, ...events.map((e) => e.minutesFromStart));

  const filteredEvents = selectedStmtId
    ? events.filter((evt) => evt.relatedStatementIds.includes(selectedStmtId))
    : events;

  return (
    <div className="mx-auto max-w-5xl px-4 py-7 sm:px-6 lg:px-8 animate-fade-in">
      <div className="flex flex-col gap-3 border-b border-[var(--color-rule)] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.14em] text-[#5eead4] hover:text-[#f1f5f9] cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Workspace</span>
          </button>
          <p className="mt-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[#f5b841]">
            Case {caseNumber} · Chronology
          </p>
          <h1 className="mt-1 font-serif text-3xl sm:text-4xl font-semibold text-[#f1f5f9]">
            Timeline — {caseTitle}
          </h1>
          <p className="mt-1 text-sm text-[#a3b3c9]">
            Filter logged events by briefing statement to uncover timestamp clashes and alibi windows.
          </p>
        </div>

        {onOpenScene && (
          <button
            type="button"
            onClick={onOpenScene}
            className="inline-flex items-center gap-1.5 rounded-sm border border-[var(--color-rule)] bg-[#10192b] px-3.5 py-2 text-xs text-[#5eead4] hover:border-[#2dd4bf]/60 self-start sm:self-auto cursor-pointer"
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Inspect Crime Scene</span>
          </button>
        )}
      </div>

      {/* Statement Comparison Filter Strip */}
      <div className="mt-6 border border-[var(--color-rule)] bg-[#10192b] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#f5b841]">
            Compare Against Briefing Statement
          </p>
          {selectedStmtId && (
            <button
              type="button"
              onClick={() => setSelectedStmtId(null)}
              className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#5eead4] underline cursor-pointer"
            >
              Show All Events
            </button>
          )}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {statements.map((s) => {
            const active = selectedStmtId === s.id;
            const flagged = flaggedLieIds.includes(s.id);
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setSelectedStmtId(active ? null : s.id)}
                className={`rounded-sm border px-3 py-1.5 font-mono text-xs tabular-nums cursor-pointer ${
                  active
                    ? 'border-[#2dd4bf] bg-[#2dd4bf]/15 text-[#5eead4]'
                    : flagged
                      ? 'border-[#e63956]/70 bg-[#e63956]/12 text-[#f4516c]'
                      : 'border-[var(--color-rule)] bg-[#0a101d] text-[#a3b3c9] hover:text-[#f1f5f9]'
                }`}
              >
                {s.id}
              </button>
            );
          })}
        </div>

        {selectedStmtId && (
          <div className="mt-4 flex flex-col gap-3 border-t border-[var(--color-rule)] pt-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm leading-relaxed text-[#f1f5f9]">
              {statements.find((s) => s.id === selectedStmtId)?.text}
            </p>
            <button
              type="button"
              onClick={() => onToggleFlag(selectedStmtId)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-sm border px-3 py-1.5 text-xs font-medium cursor-pointer ${
                flaggedLieIds.includes(selectedStmtId)
                  ? 'border-[#f4516c] bg-[#e63956] text-[#f1f5f9]'
                  : 'border-[var(--color-rule-strong)] bg-[#0a101d] text-[#fcd37d]'
              }`}
            >
              <Flag className="h-3 w-3" aria-hidden="true" />
              <span>{flaggedLieIds.includes(selectedStmtId) ? 'Flagged' : 'Flag as Lie'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Horizontal Proportion Track */}
      <div className="mt-5 border border-[var(--color-rule)] bg-[#10192b] p-5">
        <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#64748b]">
          Relative Sequence Span
        </p>
        <div className="relative mt-6 h-[3px] bg-[#060a12]">
          {events.map((evt) => {
            const pct = Math.max(0, Math.min(100, (evt.minutesFromStart / maxMinutes) * 100));
            const highlighted = !selectedStmtId || evt.relatedStatementIds.includes(selectedStmtId);
            return (
              <div
                key={evt.id}
                title={`${evt.timeLabel} — ${evt.title}`}
                className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#0a101d] transition-all ${
                  highlighted
                    ? 'z-10 h-3.5 w-3.5 bg-[#f5b841]'
                    : 'h-2.5 w-2.5 bg-[#475569] opacity-55'
                }`}
                style={{ left: `${pct}%` }}
              />
            );
          })}
        </div>
        <div className="mt-3 flex justify-between font-mono text-[11px] text-[#a3b3c9] tabular-nums">
          <span>{events[0]?.timeLabel ?? ''}</span>
          <span>{events[events.length - 1]?.timeLabel ?? ''}</span>
        </div>
      </div>

      {/* Vertical Chronological Ledger */}
      <ol className="relative mt-8 space-y-5 border-l border-[#2dd4bf]/35 pl-6 sm:pl-8">
        {filteredEvents.length === 0 ? (
          <li className="border border-[var(--color-rule)] bg-[#10192b] p-5 text-sm text-[#a3b3c9]">
            No logged events directly cite {selectedStmtId}. Switch back to all events to inspect surrounding timestamps.
          </li>
        ) : (
          filteredEvents.map((evt) => (
            <li key={evt.id} className="relative">
              <span
                className="absolute -left-[31px] sm:-left-[39px] top-5 flex h-3.5 w-3.5 items-center justify-center rounded-full border border-[#2dd4bf] bg-[#0a101d]"
                aria-hidden="true"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[#f5b841]" />
              </span>

              <article className="registration-marks border border-[var(--color-rule)] bg-[#10192b] p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="inline-flex items-center gap-1.5 font-mono text-sm font-medium text-[#fcd37d] tabular-nums">
                    <Clock className="h-3.5 w-3.5 text-[#2dd4bf]" aria-hidden="true" />
                    <span>{evt.timeLabel}</span>
                  </p>
                  <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">
                    {evt.source}
                  </span>
                </div>

                <h2 className="mt-2 font-serif text-2xl font-semibold text-[#f1f5f9]">
                  {evt.title}
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-[#a3b3c9]">{evt.description}</p>

                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--color-rule)] pt-3 text-xs">
                  {evt.relatedEvidenceIds.map((evId) => {
                    const ev = evidence.find((item) => item.id === evId);
                    if (!ev) return null;
                    return (
                      <button
                        key={evId}
                        type="button"
                        onClick={() => onOpenEvidence(evId)}
                        className="inline-flex items-center gap-1.5 rounded-sm border border-[#f5b841]/45 bg-[#0a101d] px-2.5 py-1 text-[#fcd37d] hover:border-[#f5b841] cursor-pointer"
                      >
                        <FileSearch className="h-3 w-3" aria-hidden="true" />
                        <span>{ev.catalogCode}</span>
                      </button>
                    );
                  })}
                  {evt.relatedStatementIds.map((stId) => {
                    const exists = statements.some((s) => s.id === stId);
                    if (!exists) return null;
                    return (
                      <button
                        key={stId}
                        type="button"
                        onClick={() => setSelectedStmtId(stId)}
                        className="rounded-sm border border-[#e63956]/45 bg-[#e63956]/12 px-2 py-1 font-mono text-[11px] text-[#f4516c] hover:border-[#f4516c] cursor-pointer"
                      >
                        Ref: {stId}
                      </button>
                    );
                  })}
                </div>
              </article>
            </li>
          ))
        )}
      </ol>
    </div>
  );
}
