import { useRef, useState } from 'react';
import { ArrowLeft, Check, Clock, Eye, LayoutGrid, ZoomIn, ZoomOut } from 'lucide-react';
import { audioEngine } from '../lib/audio';
import { gsap, MOTION_DURATION, MOTION_EASE, useGSAP, useReducedMotion } from '../lib/motion';
import type { EvidenceId, EvidenceItem, WitnessId, WitnessProfile } from '../types/game';
import { EvidenceVisual } from './EvidenceVisual';

interface EvidenceRoomViewProps {
  evidence: EvidenceItem[];
  activeEvidenceId: EvidenceId;
  inspectedEvidenceIds: EvidenceId[];
  witnesses: WitnessProfile[];
  onSelectEvidence: (id: EvidenceId) => void;
  onAskRelatedWitness: (id: WitnessId) => void;
  onOpenScene?: () => void;
  onOpenBoard?: () => void;
  onOpenTimeline?: () => void;
  onBack: () => void;
}

export function EvidenceRoomView({
  evidence,
  activeEvidenceId,
  inspectedEvidenceIds,
  witnesses,
  onSelectEvidence,
  onAskRelatedWitness,
  onOpenScene,
  onOpenBoard,
  onOpenTimeline,
  onBack,
}: EvidenceRoomViewProps) {
  const [zoomed, setZoomed] = useState(false);
  const scopeRef = useRef<HTMLDivElement | null>(null);
  const plateRef = useRef<HTMLElement | null>(null);
  const reduced = useReducedMotion();

  const activeItem = evidence.find((e) => e.id === activeEvidenceId) ?? evidence[0];
  const witnessName = (id: WitnessId) => witnesses.find((w) => w.id === id)?.name ?? id;

  // Slide-out-of-jacket transition when changing exhibit
  useGSAP(
    () => {
      if (reduced || !plateRef.current) return;
      try {
        gsap.fromTo(
          plateRef.current,
          { opacity: 0.72, y: 12 },
          { opacity: 1, y: 0, duration: MOTION_DURATION.panel, ease: MOTION_EASE.panel },
        );
      } catch {
        // fail open
      }
    },
    { scope: scopeRef, dependencies: [activeItem?.id, reduced] },
  );

  if (!activeItem) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16 text-center text-[#a3b3c9]">
        Loading evidence room…
      </div>
    );
  }

  return (
    <div ref={scopeRef} className="mx-auto max-w-7xl px-4 py-7 sm:px-6 lg:px-8 animate-fade-in">
      <div className="flex flex-col gap-3 border-b border-[var(--color-rule)] pb-4 sm:flex-row sm:items-end sm:justify-between">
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
            Evidence Room
          </h1>
          <p className="mt-1 text-sm text-[#a3b3c9]">
            Inspect all {evidence.length} physical exhibits and archival plates. Toggle magnification for close-up traces.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenScene && (
            <button
              type="button"
              onClick={onOpenScene}
              className="inline-flex items-center gap-1.5 rounded-sm border border-[var(--color-rule)] bg-[#10192b] px-3 py-1.5 text-xs text-[#5eead4] hover:border-[#2dd4bf]/60 cursor-pointer"
            >
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Crime Scene</span>
            </button>
          )}
          {onOpenBoard && (
            <button
              type="button"
              onClick={onOpenBoard}
              className="inline-flex items-center gap-1.5 rounded-sm border border-[var(--color-rule)] bg-[#10192b] px-3 py-1.5 text-xs text-[#fcd37d] hover:border-[#f5b841]/60 cursor-pointer"
            >
              <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Board</span>
            </button>
          )}
          {onOpenTimeline && (
            <button
              type="button"
              onClick={onOpenTimeline}
              className="inline-flex items-center gap-1.5 rounded-sm border border-[var(--color-rule)] bg-[#10192b] px-3 py-1.5 text-xs text-[#a3b3c9] hover:border-[var(--color-rule-strong)] hover:text-[#f1f5f9] cursor-pointer"
            >
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Timeline</span>
            </button>
          )}
          <p className="ml-1 font-mono text-xs text-[#fcd37d] tabular-nums">
            {inspectedEvidenceIds.length} / {evidence.length} logged
          </p>
        </div>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-12 items-start">
        {/* Exhibit Jackets */}
        <div className="lg:col-span-4 space-y-2" role="tablist" aria-label="Evidence exhibits">
          {evidence.map((item) => {
            const active = item.id === activeItem.id;
            const inspected = inspectedEvidenceIds.includes(item.id);
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setZoomed(false);
                  audioEngine.playSfx('paper');
                  onSelectEvidence(item.id);
                }}
                className={`w-full border border-l-[3px] p-3.5 text-left transition-transform duration-200 cursor-pointer ${
                  active
                    ? 'border-[#f5b841]/70 border-l-[#f5b841] bg-[#17233a] lg:translate-x-1'
                    : inspected
                      ? 'border-[var(--color-rule)] border-l-[#2dd4bf]/70 bg-[#10192b] hover:bg-[#17233a]'
                      : 'border-[var(--color-rule)] border-l-transparent bg-[#0a101d] hover:bg-[#10192b]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 font-mono text-[11px] uppercase tracking-[0.14em] tabular-nums">
                  <span className="text-[#f5b841]">{item.catalogCode}</span>
                  {inspected ? (
                    <span className="inline-flex items-center gap-1 text-[#5eead4]">
                      <Check className="h-3 w-3" aria-hidden="true" />
                      <span>Logged</span>
                    </span>
                  ) : (
                    <span className="text-[#64748b]">Unexamined</span>
                  )}
                </div>
                <p className="mt-1 text-sm font-medium text-[#f1f5f9]">{item.name}</p>
                <p className="mt-0.5 text-xs text-[#a3b3c9]">{item.category}</p>
              </button>
            );
          })}
        </div>

        {/* Selected Exhibit Plate & Forensic Notes */}
        <article
          ref={plateRef}
          className="registration-marks lg:col-span-8 border border-[var(--color-rule-strong)] bg-[#10192b] shadow-2xl"
        >
          <div className="relative overflow-hidden bg-[#060a12] max-h-[380px]">
            <div
              className={`transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                zoomed ? 'scale-[1.48] origin-center cursor-zoom-out' : 'scale-100 cursor-zoom-in'
              }`}
              onClick={() => {
                audioEngine.playSfx('click');
                setZoomed((z) => !z);
              }}
            >
              <EvidenceVisual item={activeItem} aspectClass="aspect-[16/9]" />
            </div>

            <button
              type="button"
              onClick={() => {
                audioEngine.playSfx('click');
                setZoomed((z) => !z);
              }}
              className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-sm border border-[var(--color-rule-strong)] bg-[#060a12]/90 px-3 py-1.5 font-mono text-[11px] uppercase tracking-wider text-[#5eead4] hover:border-[#2dd4bf] cursor-pointer"
            >
              {zoomed ? (
                <>
                  <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reset View</span>
                </>
              ) : (
                <>
                  <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Magnify</span>
                </>
              )}
            </button>
          </div>

          <div className="punched-rail pl-8 pr-5 py-6 sm:pl-11 sm:pr-7 space-y-5">
            <div className="border-b border-[var(--color-rule)] pb-4">
              <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#f5b841] tabular-nums">
                {activeItem.catalogCode} · {activeItem.category} · Logged {activeItem.collectedAt}
              </p>
              <h2 className="mt-1 font-serif text-3xl font-semibold text-[#f1f5f9]">
                {activeItem.name}
              </h2>
              <p className="mt-0.5 text-sm text-[#a3b3c9]">{activeItem.locationFound}</p>
            </div>

            <div className="space-y-3 text-sm leading-relaxed text-[#a3b3c9]">
              <p>{activeItem.description}</p>
              <p className="text-[#f1f5f9]">{activeItem.forensicObservation}</p>
            </div>

            <div className="border-l-2 border-[#f5b841] bg-[#f5b841]/10 p-4">
              <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#f5b841]">
                Investigative Observation
              </p>
              <p className="mt-1 font-serif text-lg italic text-[#f1f5f9]">
                {activeItem.keyInsight}
              </p>
            </div>

            <dl className="grid gap-4 border-t border-[var(--color-rule)] pt-4 sm:grid-cols-2 text-sm">
              {activeItem.details.map((row) => (
                <div key={row.label}>
                  <dt className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">
                    {row.label}
                  </dt>
                  <dd className="mt-0.5 font-mono text-xs text-[#f1f5f9] tabular-nums">
                    {row.value}
                  </dd>
                </div>
              ))}
            </dl>

            <div className="flex flex-wrap items-center gap-2.5 border-t border-[var(--color-rule)] pt-4 text-xs">
              <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">
                Confront in interrogation:
              </span>
              {activeItem.relatedWitnessIds.map((wId) => (
                <button
                  key={wId}
                  type="button"
                  onClick={() => onAskRelatedWitness(wId)}
                  className="rounded-sm border border-[#2dd4bf]/45 bg-[#0a101d] px-3 py-1.5 text-[#5eead4] hover:border-[#2dd4bf] hover:bg-[#17233a] cursor-pointer"
                >
                  Interview {witnessName(wId)}
                </button>
              ))}
            </div>
          </div>
        </article>
      </div>
    </div>
  );
}
