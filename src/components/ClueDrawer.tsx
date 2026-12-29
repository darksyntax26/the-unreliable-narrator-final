import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Link2, Loader2, X } from 'lucide-react';
import { audioEngine } from '../lib/audio';
import type { PublicClueState, PublicCombinationState } from '../types/game';

const STATE_BADGE: Record<string, string> = {
  undiscovered: 'text-[#64748b]',
  located: 'text-[#a3b3c9]',
  inspected: 'text-[#fcd37d]',
  collected: 'text-[#fcd37d]',
  analysed: 'text-[#5eead4]',
  connected: 'text-[#f5b841]',
  used: 'text-[#f5b841]',
};

interface ClueDrawerProps {
  clues: PublicClueState[];
  combinations: PublicCombinationState[];
  onCombine: (clueA: string, clueB: string) => Promise<void>;
  isCombining: boolean;
  combineMessage: { tone: 'ok' | 'error'; text: string } | null;
  onClose: () => void;
}

export function ClueDrawer({
  clues,
  combinations,
  onCombine,
  isCombining,
  combineMessage,
  onClose,
}: ClueDrawerProps) {
  const [slotA, setSlotA] = useState<string>('');
  const [slotB, setSlotB] = useState<string>('');

  const revealedClues = clues.filter((c) => c.revealDetail);

  const pickClue = (id: string) => {
    audioEngine.playSfx('click');
    if (slotA === id) {
      setSlotA('');
    } else if (slotB === id) {
      setSlotB('');
    } else if (!slotA) {
      setSlotA(id);
    } else if (!slotB) {
      setSlotB(id);
    } else {
      setSlotB(id);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex justify-end bg-[#060a12]/82 backdrop-blur-sm animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="clue-drawer-title"
    >
      <div className="flex h-full w-full max-w-md flex-col border-l archival-rule bg-[#10192b] shadow-2xl">
        <div className="flex items-center justify-between border-b archival-rule px-5 py-4">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-[#f5b841]">
              Discovery Ledger
            </p>
            <h2 id="clue-drawer-title" className="font-serif text-2xl font-semibold text-[#f1f5f9]">
              Clues ({revealedClues.length} / {clues.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close clue ledger"
            className="p-1.5 text-[#a3b3c9] hover:text-[#f1f5f9] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Clue Combiner */}
          <div className="border border-[#f5b841]/45 bg-[#17233a] p-4 space-y-3">
            <p className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.14em] text-[#f5b841]">
              <Link2 className="h-3 w-3" aria-hidden="true" />
              <span>Combine Two Clues</span>
            </p>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="border archival-rule bg-[#060a12] px-2.5 py-2 truncate text-[#f1f5f9]">
                {slotA ? clues.find((c) => c.id === slotA)?.title ?? slotA : 'Slot A'}
              </div>
              <div className="border archival-rule bg-[#060a12] px-2.5 py-2 truncate text-[#f1f5f9]">
                {slotB ? clues.find((c) => c.id === slotB)?.title ?? slotB : 'Slot B'}
              </div>
            </div>
            <button
              type="button"
              disabled={!slotA || !slotB || isCombining}
              onClick={() => void onCombine(slotA, slotB)}
              className="flex w-full items-center justify-center gap-2 bg-[#e63956] px-3 py-2 text-xs font-medium uppercase tracking-wider text-[#f1f5f9] hover:bg-[#f4516c] disabled:opacity-40 cursor-pointer"
            >
              {isCombining && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Compare Clues</span>
            </button>
            {combineMessage && (
              <p
                className={`text-xs ${
                  combineMessage.tone === 'ok' ? 'text-[#5eead4]' : 'text-[#fda4af]'
                }`}
              >
                {combineMessage.text}
              </p>
            )}
          </div>

          {combinations.length > 0 && (
            <div className="space-y-2">
              <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#f5b841]">
                Verified Connections
              </p>
              {combinations.map((combo) => (
                <div key={combo.id} className="border border-[#2dd4bf]/60 bg-[#0e2427] p-3 text-xs">
                  <p className="font-serif text-base font-medium text-[#e8f5ee]">
                    {combo.resultTitle}
                  </p>
                  <p className="mt-1 leading-relaxed text-[#b9d6c7]">{combo.resultDetail}</p>
                </div>
              ))}
            </div>
          )}

          {/* Clue List */}
          <div className="space-y-2.5">
            {clues.map((clue) => {
              const revealed = Boolean(clue.revealDetail);
              const picked = slotA === clue.id || slotB === clue.id;
              return (
                <button
                  key={clue.id}
                  type="button"
                  disabled={!revealed}
                  onClick={() => pickClue(clue.id)}
                  className={`w-full border p-3.5 text-left transition-colors cursor-pointer disabled:cursor-not-allowed ${
                    picked
                      ? 'border-[#f5b841] bg-[#1f2f4c]'
                      : revealed
                        ? 'archival-rule bg-[#10192b] hover:border-[#f5b841]/55'
                        : 'border-[#1f2f4c] bg-[#0a101d] opacity-65'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px] uppercase">
                    <span className={STATE_BADGE[clue.state] ?? 'text-[#64748b]'}>
                      {clue.state}
                    </span>
                    <span className="text-[#64748b]">{clue.category}</span>
                  </div>
                  <p className="mt-1 font-serif text-lg font-medium text-[#f1f5f9]">
                    {revealed ? clue.title : 'Undiscovered Lead'}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[#a3b3c9]">
                    {revealed ? clue.revealDetail : clue.summary}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
