import { useEffect, useRef, useState, type MouseEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileSearch,
  Lock,
  Map as MapIcon,
  Puzzle,
  RotateCw,
  Search,
  ZoomOut,
} from 'lucide-react';
import { ASSETS } from '../lib/assets';
import { audioEngine } from '../lib/audio';
import type {
  CrimeSceneConfig,
  CrimeSceneHotspot,
  DetectiveToolId,
  EvidenceId,
  EvidenceItem,
  InvestigationStateSnapshot,
  PublicLocationNode,
  PublicPuzzleInfo,
} from '../types/game';
import { ClueDrawer } from './ClueDrawer';
import { DetectiveToolbelt, TOOL_META } from './DetectiveToolbelt';
import { LocationMapModal } from './LocationMapModal';
import { PuzzleModal } from './PuzzleModal';
import { SafeImage } from './SafeImage';

interface CrimeSceneViewProps {
  caseNumber: string;
  caseTitle: string;
  scene: CrimeSceneConfig;
  locations?: PublicLocationNode[];
  investigationState?: InvestigationStateSnapshot | null;
  evidence: EvidenceItem[];
  inspectedEvidenceIds: EvidenceId[];
  discoveredHotspotIds: string[];
  onDiscoverHotspot: (hotspotId: string, evidenceId: EvidenceId) => void;
  onInspectHotspot?: (
    hotspotId: string,
    toolId?: DetectiveToolId,
  ) => Promise<{
    ok: boolean;
    message: string;
    hiddenDetail?: string | null;
    linkedEvidenceId?: EvidenceId | null;
    xpAwarded?: number;
  }>;
  onVisitLocation?: (locationId: string) => Promise<void>;
  onDiscoverClue?: (clueId: string, toolId?: DetectiveToolId) => Promise<{ ok: boolean; message: string; revealDetail?: string | null; xpAwarded?: number }>;
  onCombineClues?: (clueA: string, clueB: string) => Promise<{ ok: boolean; message: string; xpAwarded?: number }>;
  onSolvePuzzle?: (payload: {
    puzzleId: string;
    selection?: string[];
    orderedIds?: string[];
    choice?: string;
  }) => Promise<{ ok: boolean; solved: boolean; message: string; xpAwarded?: number }>;
  onOpenEvidence: (evidenceId: EvidenceId) => void;
  onOpenInterrogation: () => void;
  onBack: () => void;
}

export function CrimeSceneView({
  caseNumber,
  caseTitle,
  scene,
  locations,
  investigationState,
  evidence,
  inspectedEvidenceIds,
  discoveredHotspotIds,
  onDiscoverHotspot,
  onInspectHotspot,
  onVisitLocation,
  onDiscoverClue,
  onCombineClues,
  onSolvePuzzle,
  onOpenEvidence,
  onOpenInterrogation,
  onBack,
}: CrimeSceneViewProps) {
  const effectiveLocations: PublicLocationNode[] =
    locations && locations.length > 0
      ? locations
      : [
          {
            id: 'default_scene',
            name: scene.roomTitle,
            shortLabel: 'Scene',
            imageKey: scene.imageKey,
            ambientProfile: 'rain_study',
            atmosphereNote: scene.atmosphereNote,
            mapX: 50,
            mapY: 50,
            connectedLocationIds: [],
            unlocked: true,
            visited: true,
            hotspots: scene.hotspots,
          },
        ];

  const [activeLocId, setActiveLocId] = useState<string>(effectiveLocations[0].id);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [revealedIds, setRevealedIds] = useState<string[]>(discoveredHotspotIds);
  const [revealedDetails, setRevealedDetails] = useState<Record<string, string>>({});
  const [activeTool, setActiveTool] = useState<DetectiveToolId | null>(null);
  const [pointerPct, setPointerPct] = useState<{ x: number; y: number } | null>(null);
  const [cameraFlash, setCameraFlash] = useState(false);

  const [mapOpen, setMapOpen] = useState(false);
  const [clueDrawerOpen, setClueDrawerOpen] = useState(false);
  const [activePuzzle, setActivePuzzle] = useState<PublicPuzzleInfo | null>(null);
  const [isSolvingPuzzle, setIsSolvingPuzzle] = useState(false);
  const [puzzleError, setPuzzleError] = useState<string | null>(null);
  const [isCombining, setIsCombining] = useState(false);
  const [combineMessage, setCombineMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const viewportRef = useRef<HTMLDivElement | null>(null);

  const activeLocation =
    effectiveLocations.find((l) => l.id === activeLocId) ?? effectiveLocations[0];
  const hotspots = activeLocation.hotspots;
  const availableTools = investigationState?.availableTools ?? [];
  const allClues = investigationState?.clues ?? [];
  const allPuzzles = investigationState?.puzzles ?? [];
  const roomPuzzles = allPuzzles.filter(
    (p) => !p.locationId || p.locationId === activeLocation.id,
  );

  const sceneSrc =
    ASSETS.crimeScenes[activeLocation.imageKey] ??
    ASSETS.crimeScenes[scene.imageKey] ??
    ASSETS.caseCovers[scene.imageKey] ??
    ASSETS.heroCourtyard;

  const activeIndex = activeId ? hotspots.findIndex((h) => h.id === activeId) : -1;
  const activeHotspot: CrimeSceneHotspot | null = activeIndex >= 0 ? hotspots[activeIndex] : null;
  const linkedExhibit = activeHotspot
    ? evidence.find((e) => e.id === activeHotspot.linkedEvidenceId)
    : undefined;
  const linkedClue = activeHotspot?.grantsClueId
    ? allClues.find((c) => c.id === activeHotspot.grantsClueId)
    : undefined;
  const linkedPuzzle = activeHotspot?.unlocksPuzzleId
    ? allPuzzles.find((p) => p.id === activeHotspot.unlocksPuzzleId)
    : undefined;

  const isRevealed = activeHotspot
    ? Boolean(activeHotspot.revealed) ||
      Boolean(revealedDetails[activeHotspot.id]) ||
      revealedIds.includes(activeHotspot.id) ||
      Boolean(investigationState?.inspectedHotspotIds?.includes(activeHotspot.id)) ||
      Boolean(linkedClue?.revealDetail)
    : false;
  const isLogged = activeHotspot
    ? inspectedEvidenceIds.includes(activeHotspot.linkedEvidenceId)
    : false;

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3400);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Escape') {
        if (activePuzzle) {
          setActivePuzzle(null);
        } else if (mapOpen) {
          setMapOpen(false);
        } else if (clueDrawerOpen) {
          setClueDrawerOpen(false);
        } else if (activeId) {
          audioEngine.playSfx('click');
          setActiveId(null);
        }
      } else if (e.key === 'ArrowRight' && activeIndex >= 0 && !activePuzzle && !mapOpen) {
        const next = hotspots[(activeIndex + 1) % hotspots.length];
        setActiveId(next.id);
      } else if (e.key === 'ArrowLeft' && activeIndex >= 0 && !activePuzzle && !mapOpen) {
        const prev = hotspots[(activeIndex - 1 + hotspots.length) % hotspots.length];
        setActiveId(prev.id);
      } else if (/^[1-6]$/.test(e.key) && !activePuzzle && !mapOpen && !clueDrawerOpen) {
        const toolIdx = Number(e.key) - 1;
        const tool = availableTools[toolIdx];
        if (tool) {
          audioEngine.playSfx(tool === 'uv_flashlight' ? 'scan' : 'click');
          setActiveTool((curr) => (curr === tool ? null : tool));
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeId, activeIndex, hotspots, activePuzzle, mapOpen, clueDrawerOpen, availableTools]);

  const handleSelectLocation = async (locId: string) => {
    const target = effectiveLocations.find((l) => l.id === locId);
    if (!target || !target.unlocked) {
      showToast(target?.unlockHint ?? 'This area is still sealed.');
      return;
    }
    audioEngine.playSfx('door');
    setActiveLocId(locId);
    setActiveId(null);
    if (onVisitLocation) {
      await onVisitLocation(locId);
    }
  };

  const handleSelectHotspot = (hs: CrimeSceneHotspot) => {
    audioEngine.playSfx('open');
    setActiveId(hs.id);
  };

  const handleSceneMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;
    setPointerPct({
      x: Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100)),
      y: Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100)),
    });
  };

  const handleRevealHiddenDetail = async (hs: CrimeSceneHotspot) => {
    if (hs.requiredTool && activeTool !== hs.requiredTool) {
      audioEngine.playSfx('click');
      showToast(`Equip ${TOOL_META[hs.requiredTool].label} first to inspect this detail.`);
      return;
    }

    if (activeTool === 'evidence_camera') {
      setCameraFlash(true);
      window.setTimeout(() => setCameraFlash(false), 260);
    }

    audioEngine.playSfx(
      hs.requiredTool === 'uv_flashlight'
        ? 'scan'
        : hs.inspectMode === 'flip'
          ? 'paper'
          : 'evidence',
    );

    if (onInspectHotspot) {
      const result = await onInspectHotspot(hs.id, activeTool ?? undefined);
      if (!result.ok) {
        showToast(result.message);
        return;
      }
      if (result.hiddenDetail) {
        setRevealedDetails((prev) => ({ ...prev, [hs.id]: result.hiddenDetail! }));
      }
      if (result.xpAwarded && result.xpAwarded > 0) {
        showToast(`${result.message} (+${result.xpAwarded} XP)`);
      } else {
        showToast(result.message);
      }
    } else if (hs.grantsClueId && onDiscoverClue) {
      const result = await onDiscoverClue(hs.grantsClueId, activeTool ?? undefined);
      if (!result.ok) {
        showToast(result.message);
        return;
      }
      if (result.xpAwarded && result.xpAwarded > 0) {
        showToast(`${result.message} (+${result.xpAwarded} XP)`);
      } else {
        showToast(result.message);
      }
    }

    if (!revealedIds.includes(hs.id)) {
      setRevealedIds((prev) => [...prev, hs.id]);
    }
    if (!onInspectHotspot) {
      onDiscoverHotspot(hs.id, hs.linkedEvidenceId);
    }
  };

  const handleOpenPuzzle = (puzzle: PublicPuzzleInfo) => {
    setPuzzleError(null);
    audioEngine.playSfx('open');
    setActivePuzzle(puzzle);
  };

  const handleSubmitPuzzle = async (payload: {
    puzzleId: string;
    selection?: string[];
    orderedIds?: string[];
    choice?: string;
  }) => {
    if (!onSolvePuzzle) return;
    setIsSolvingPuzzle(true);
    setPuzzleError(null);
    try {
      const res = await onSolvePuzzle(payload);
      if (res.solved) {
        audioEngine.playSfx('unlock');
        if (res.xpAwarded && res.xpAwarded > 0) {
          showToast(`Analysis verified! (+${res.xpAwarded} XP)`);
        }
        setActivePuzzle((curr) =>
          curr
            ? {
                ...curr,
                solved: true,
                rewardMessage:
                  investigationState?.puzzles.find((p) => p.id === curr.id)?.rewardMessage ??
                  res.message,
              }
            : null,
        );
      } else {
        audioEngine.playSfx('press');
        setPuzzleError(res.message);
      }
    } finally {
      setIsSolvingPuzzle(false);
    }
  };

  const handleCombine = async (clueA: string, clueB: string) => {
    if (!onCombineClues) return;
    setIsCombining(true);
    setCombineMessage(null);
    try {
      const res = await onCombineClues(clueA, clueB);
      if (res.ok) {
        audioEngine.playSfx('unlock');
        setCombineMessage({
          tone: 'ok',
          text: res.xpAwarded && res.xpAwarded > 0 ? `${res.message} (+${res.xpAwarded} XP)` : res.message,
        });
      } else {
        audioEngine.playSfx('click');
        setCombineMessage({ tone: 'error', text: res.message });
      }
    } finally {
      setIsCombining(false);
    }
  };

  const liveActivePuzzle = activePuzzle
    ? allPuzzles.find((p) => p.id === activePuzzle.id) ?? activePuzzle
    : null;

  const clueCountsByLocation: Record<string, { found: number; total: number }> = {};
  for (const loc of effectiveLocations) {
    const locClues = allClues.filter((c) => c.locationId === loc.id);
    clueCountsByLocation[loc.id] = {
      found: locClues.filter((c) => Boolean(c.revealDetail)).length,
      total: locClues.length,
    };
  }

  const totalRevealedClues = allClues.filter((c) => Boolean(c.revealDetail)).length;
  const inspectedSet = new Set(investigationState?.inspectedHotspotIds ?? []);
  const discoveredCount = hotspots.filter(
    (h) =>
      Boolean(h.revealed) ||
      inspectedSet.has(h.id) ||
      revealedIds.includes(h.id) ||
      Boolean(h.grantsClueId && allClues.find((c) => c.id === h.grantsClueId)?.revealDetail) ||
      (!h.grantsClueId && inspectedEvidenceIds.includes(h.linkedEvidenceId)),
  ).length;

  const zoomTransform = activeHotspot
    ? {
        transform: `scale(${activeHotspot.zoomScale})`,
        transformOrigin: `${activeHotspot.xPct}% ${activeHotspot.yPct}%`,
      }
    : {
        transform: 'scale(1)',
        transformOrigin: '50% 50%',
      };

  const uvActive = activeTool === 'uv_flashlight';
  const lensActive = activeTool === 'magnifying_glass' && !activeHotspot;

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:py-8 sm:px-6 lg:px-8 animate-fade-in">
      <div className="flex flex-col gap-3 border-b archival-rule pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs text-[#f5b841] hover:text-[#fcd37d] cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Workspace</span>
          </button>
          <p className="mt-1.5 font-mono text-[11px] uppercase tracking-[0.15em] text-[#f5b841]">
            Case {caseNumber} · {activeLocation.shortLabel}
          </p>
          <h1 className="mt-0.5 font-serif text-3xl sm:text-4xl font-semibold text-[#f1f5f9]">
            {activeLocation.name}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {effectiveLocations.length > 1 && (
            <button
              type="button"
              onClick={() => {
                audioEngine.playSfx('paper');
                setMapOpen(true);
              }}
              className="inline-flex items-center gap-1.5 border archival-rule bg-[#10192b] px-3 py-2 text-[#fcd37d] hover:border-[#f5b841]/65 cursor-pointer"
            >
              <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Map</span>
            </button>
          )}
          {allClues.length > 0 && (
            <button
              type="button"
              onClick={() => {
                audioEngine.playSfx('paper');
                setClueDrawerOpen(true);
              }}
              className="inline-flex items-center gap-1.5 border border-[#f5b841]/50 bg-[#17233a] px-3 py-2 text-[#fcd37d] hover:bg-[#f5b841]/12 cursor-pointer"
            >
              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="font-mono tabular-nums">
                Clues {totalRevealedClues}/{allClues.length}
              </span>
            </button>
          )}
          {activeHotspot && (
            <button
              type="button"
              onClick={() => {
                audioEngine.playSfx('click');
                setActiveId(null);
              }}
              className="inline-flex items-center gap-1.5 border archival-rule bg-[#10192b] px-3 py-2 text-[#e2e8f0] hover:border-[#f5b841]/65 cursor-pointer"
            >
              <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Zoom Out</span>
            </button>
          )}
        </div>
      </div>

      {effectiveLocations.length > 1 && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {effectiveLocations.map((loc) => {
            const active = loc.id === activeLocation.id;
            const c = clueCountsByLocation[loc.id];
            return (
              <button
                key={loc.id}
                type="button"
                onClick={() => void handleSelectLocation(loc.id)}
                className={`inline-flex items-center gap-2 border px-3.5 py-2 text-xs font-medium cursor-pointer ${
                  active
                    ? 'border-[#f5b841] bg-[#1f2f4c] text-[#f1f5f9]'
                    : loc.unlocked
                      ? 'archival-rule bg-[#10192b] text-[#a3b3c9] hover:border-[#f5b841]/55 hover:text-[#f1f5f9]'
                      : 'border-[#1f2f4c] bg-[#0a101d] text-[#64748b]'
                }`}
              >
                {!loc.unlocked && <Lock className="h-3 w-3 text-[#f5b841]" aria-hidden="true" />}
                <span>{loc.shortLabel}</span>
                {loc.unlocked && c && c.total > 0 && (
                  <span className="font-mono text-[11px] text-[#f5b841] tabular-nums">
                    {c.found}/{c.total}
                  </span>
                )}
              </button>
            );
          })}
          <span className="w-full sm:w-auto sm:ml-auto font-mono text-[11px] text-[#64748b] tabular-nums">
            {discoveredCount}/{hotspots.length} examined
          </span>
        </div>
      )}

      {availableTools.length > 0 && (
        <div className="mt-3">
          <DetectiveToolbelt
            availableTools={availableTools}
            activeTool={activeTool}
            onSelectTool={setActiveTool}
          />
        </div>
      )}

      {toast && (
        <div
          role="status"
          className="mt-3 border border-[#f5b841]/55 bg-[#17233a] px-4 py-2.5 text-xs text-[#fef3c7] animate-fade-in"
        >
          {toast}
        </div>
      )}

      <div className="mt-5 grid gap-6 lg:grid-cols-12 items-start">
        <div className="lg:col-span-8 space-y-4">
          <div
            ref={viewportRef}
            onMouseMove={handleSceneMouseMove}
            onMouseLeave={() => setPointerPct(null)}
            className={`relative aspect-[16/9] w-full overflow-hidden border archival-rule bg-[#060a12] shadow-2xl ${
              uvActive ? 'cursor-crosshair' : lensActive ? 'cursor-zoom-in' : ''
            }`}
          >
            <div
              className="relative h-full w-full transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)]"
              style={zoomTransform}
            >
              <SafeImage
                src={sceneSrc}
                alt={`Crime scene: ${activeLocation.name}`}
                fallbackLabel={caseTitle}
                className={`h-full w-full object-cover transition-all duration-300 ${
                  uvActive ? 'brightness-[0.42] contrast-125 saturate-[0.35]' : ''
                }`}
              />

              <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,transparent_44%,rgba(8,7,6,0.52)_100%)]" />

              {hotspots.map((hs, idx) => {
                const isSelected = activeHotspot?.id === hs.id;
                const clueState = hs.grantsClueId
                  ? allClues.find((c) => c.id === hs.grantsClueId)
                  : undefined;
                const inspected =
                  Boolean(hs.revealed) ||
                  inspectedSet.has(hs.id) ||
                  revealedIds.includes(hs.id) ||
                  Boolean(clueState?.revealDetail);
                const needsUv = hs.requiredTool === 'uv_flashlight';
                const uvNear =
                  !needsUv ||
                  inspected ||
                  (uvActive &&
                    pointerPct !== null &&
                    Math.hypot(pointerPct.x - hs.xPct, pointerPct.y - hs.yPct) < 18);

                if (needsUv && !inspected && !uvActive) {
                  return null;
                }

                return (
                  <button
                    key={hs.id}
                    type="button"
                    aria-label={`Inspect ${hs.label}`}
                    onClick={() => handleSelectHotspot(hs)}
                    style={{
                      left: `${hs.xPct}%`,
                      top: `${hs.yPct}%`,
                      opacity: uvNear ? 1 : 0.28,
                      transform: activeHotspot
                        ? `translate(-50%, -50%) scale(${1 / activeHotspot.zoomScale})`
                        : 'translate(-50%, -50%)',
                    }}
                    className={`group absolute flex h-8 w-8 items-center justify-center rounded-full border transition-all duration-300 cursor-pointer ${
                      isSelected
                        ? 'border-[#f1f5f9] bg-[#e63956] text-[#f1f5f9] z-20 scale-110'
                        : needsUv && !inspected
                          ? 'border-[#2dd4bf] bg-[#0e2427]/92 text-[#5eead4] hotspot-pulse-inspected z-10'
                          : inspected
                            ? 'border-[#2dd4bf] bg-[#0a101d]/92 text-[#5eead4] hotspot-pulse-inspected z-10'
                            : 'border-[#f5b841] bg-[#0a101d]/86 text-[#fcd37d] hotspot-pulse z-10 hover:scale-110 hover:bg-[#e63956]/90 hover:text-[#f1f5f9]'
                    }`}
                  >
                    {inspected && !isSelected ? (
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <span className="font-mono text-[11px] font-semibold tabular-nums">
                        {idx + 1}
                      </span>
                    )}
                    {!activeHotspot && (
                      <span className="pointer-events-none absolute bottom-10 left-1/2 hidden -translate-x-1/2 whitespace-nowrap border border-[#f5b841]/45 bg-[#060a12]/92 px-2.5 py-1 font-mono text-[11px] text-[#f1f5f9] group-hover:block">
                        {hs.label}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {uvActive && pointerPct && (
              <div
                className="pointer-events-none absolute inset-0 z-10"
                style={{
                  background: `radial-gradient(circle 130px at ${pointerPct.x}% ${pointerPct.y}%, rgba(45, 212, 191, 0.26) 0%, rgba(45, 212, 191, 0.12) 52%, rgba(6, 10, 18, 0.62) 100%)`,
                }}
              />
            )}

            {lensActive && pointerPct && (
              <div
                className="pointer-events-none absolute z-10 h-28 w-28 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#f5b841]/75 bg-[#fcd37d]/[0.06] shadow-[inset_0_0_18px_rgba(45,212,191,0.22)]"
                style={{ left: `${pointerPct.x}%`, top: `${pointerPct.y}%` }}
              />
            )}

            {cameraFlash && (
              <div className="pointer-events-none absolute inset-0 z-30 bg-[#f1f5f9]/75 animate-fade-in" />
            )}

            {!activeHotspot && (
              <div className="pointer-events-none absolute bottom-3 left-3 max-w-[calc(100%-1.5rem)] border archival-rule bg-[#060a12]/84 px-2.5 sm:px-3 py-1 sm:py-1.5 font-mono text-[11px] uppercase tracking-[0.12em] text-[#fcd37d]">
                {activeTool ? (
                  <>
                    <span className="sm:hidden">{TOOL_META[activeTool].short} active</span>
                    <span className="hidden sm:inline">{TOOL_META[activeTool].label} active — sweep &amp; inspect</span>
                  </>
                ) : (
                  <>
                    <span className="sm:hidden">Tap object to inspect</span>
                    <span className="hidden sm:inline">Select an object to zoom &amp; inspect</span>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {hotspots.map((hs, idx) => {
              const isSelected = activeHotspot?.id === hs.id;
              const inspected =
                Boolean(hs.revealed) ||
                inspectedSet.has(hs.id) ||
                revealedIds.includes(hs.id) ||
                Boolean(hs.grantsClueId && allClues.find((c) => c.id === hs.grantsClueId)?.revealDetail);
              const needsTool = hs.requiredTool ? TOOL_META[hs.requiredTool].short : null;
              return (
                <button
                  key={hs.id}
                  type="button"
                  onClick={() => handleSelectHotspot(hs)}
                  className={`flex items-center gap-2 border px-3 py-2.5 text-left text-xs leading-snug cursor-pointer ${
                    isSelected
                      ? 'border-[#f5b841] bg-[#1f2f4c] text-[#f1f5f9]'
                      : inspected
                        ? 'border-[#f5b841]/35 bg-[#10192b] text-[#fcd37d]'
                        : 'archival-rule bg-[#10192b] text-[#a3b3c9] hover:border-[#f5b841]/45 hover:text-[#f1f5f9]'
                  }`}
                >
                  <span className="font-mono text-[11px] text-[#f5b841] tabular-nums shrink-0">
                    0{idx + 1}
                  </span>
                  <span className="flex-1">{hs.label}</span>
                  {needsTool && !inspected && (
                    <span className="font-mono text-[11px] uppercase text-[#94a3b8] shrink-0">
                      {needsTool}
                    </span>
                  )}
                  {inspected && <Check className="h-3 w-3 shrink-0 text-[#f5b841]" aria-hidden="true" />}
                </button>
              );
            })}
          </div>

          {roomPuzzles.length > 0 && (
            <div className="flex flex-wrap gap-3 pt-1">
              {roomPuzzles.map((pz) => (
                <button
                  key={pz.id}
                  type="button"
                  disabled={!pz.unlocked}
                  onClick={() => handleOpenPuzzle(pz)}
                  className={`inline-flex items-center gap-2 border px-4 py-2.5 text-xs font-medium cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                    pz.solved
                      ? 'border-[#2dd4bf] bg-[#0e2427] text-[#5eead4]'
                      : 'border-[#f5b841]/60 bg-[#17233a] text-[#fcd37d] hover:bg-[#f5b841]/12'
                  }`}
                >
                  {pz.solved ? (
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Puzzle className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{pz.solved ? `Solved: ${pz.title}` : `Analyze: ${pz.title}`}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <aside className="lg:col-span-4 border archival-rule bg-[#10192b] p-5 sm:p-6">
          {!activeHotspot ? (
            <div className="space-y-4">
              <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#f5b841]">
                Room Brief
              </p>
              <h2 className="font-serif text-2xl font-medium text-[#f1f5f9]">
                {activeLocation.shortLabel}
              </h2>
              <p className="text-sm leading-relaxed text-[#a3b3c9]">
                {activeLocation.atmosphereNote}
              </p>
              <div className="border-t archival-rule pt-4 space-y-2 text-xs text-[#64748b]">
                <p>Tools 1–6 activate directly from the bar above.</p>
                <p>ESC resets zoom · Left/Right cycle objects.</p>
              </div>
              <button
                type="button"
                onClick={onOpenInterrogation}
                className="inline-flex w-full items-center justify-center gap-2 border archival-rule bg-[#17233a] px-4 py-2.5 text-xs text-[#fcd37d] hover:border-[#f5b841]/60 cursor-pointer"
              >
                <span>Question Witnesses</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <div className="space-y-4 animate-fade-in">
              <div className="flex items-start justify-between gap-2 border-b archival-rule pb-3">
                <div>
                  <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#f5b841]">
                    Object 0{activeIndex + 1} · {activeHotspot.inspectMode}
                  </p>
                  <h2 className="mt-1 font-serif text-2xl font-semibold text-[#f1f5f9]">
                    {activeHotspot.label}
                  </h2>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Previous object"
                    onClick={() => {
                      const prev = hotspots[(activeIndex - 1 + hotspots.length) % hotspots.length];
                      handleSelectHotspot(prev);
                    }}
                    className="p-1.5 border archival-rule text-[#a3b3c9] hover:text-[#f1f5f9] cursor-pointer"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next object"
                    onClick={() => {
                      const next = hotspots[(activeIndex + 1) % hotspots.length];
                      handleSelectHotspot(next);
                    }}
                    className="p-1.5 border archival-rule text-[#a3b3c9] hover:text-[#f1f5f9] cursor-pointer"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <p className="text-sm leading-relaxed text-[#a3b3c9]">
                {activeHotspot.initialObservation}
              </p>

              {activeHotspot.requiredTool && !isRevealed && (
                <div className="flex items-center justify-between border border-[#f5b841]/45 bg-[#17233a] px-3 py-2 text-xs text-[#fef3c7]">
                  <span>Needs: {TOOL_META[activeHotspot.requiredTool].label}</span>
                  {activeTool !== activeHotspot.requiredTool && (
                    <button
                      type="button"
                      onClick={() => {
                        audioEngine.playSfx(
                          activeHotspot.requiredTool === 'uv_flashlight' ? 'scan' : 'click',
                        );
                        setActiveTool(activeHotspot.requiredTool!);
                      }}
                      className="font-mono text-[11px] uppercase text-[#f5b841] underline cursor-pointer"
                    >
                      Equip
                    </button>
                  )}
                </div>
              )}

              {!isRevealed ? (
                <button
                  type="button"
                  onClick={() => void handleRevealHiddenDetail(activeHotspot)}
                  className="flex w-full items-center justify-center gap-2 bg-[#e63956] px-4 py-3 text-xs font-medium uppercase tracking-[0.08em] text-[#f1f5f9] hover:bg-[#f4516c] cursor-pointer"
                >
                  {activeTool === 'evidence_camera' ? (
                    <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : activeHotspot.inspectMode === 'flip' ? (
                    <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : activeHotspot.inspectMode === 'magnify' ? (
                    <Search className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{activeHotspot.hiddenActionLabel}</span>
                </button>
              ) : (
                <div className="border border-[#f5b841]/50 bg-[#17233a] p-4 space-y-1.5 animate-fade-in">
                  <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#f5b841]">
                    Finding Logged {linkedClue ? `· ${linkedClue.state.toUpperCase()}` : ''}
                  </p>
                  <p className="text-sm leading-relaxed text-[#f1f5f9]">
                    {linkedClue?.revealDetail ??
                      revealedDetails[activeHotspot.id] ??
                      activeHotspot.hiddenDetail ??
                      'Finding logged to your investigation dossier.'}
                  </p>
                </div>
              )}

              {linkedPuzzle && (
                <button
                  type="button"
                  disabled={!linkedPuzzle.unlocked}
                  onClick={() => handleOpenPuzzle(linkedPuzzle)}
                  className="flex w-full items-center justify-center gap-2 border border-[#f5b841]/60 bg-[#17233a] px-4 py-2.5 text-xs font-medium text-[#fcd37d] hover:bg-[#f5b841]/15 disabled:opacity-40 cursor-pointer"
                >
                  <Puzzle className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {linkedPuzzle.solved
                      ? `Verified: ${linkedPuzzle.title}`
                      : `Open Analysis: ${linkedPuzzle.title}`}
                  </span>
                </button>
              )}

              <div className="flex flex-wrap gap-1.5">
                {activeHotspot.linkedStatementIds.map((stId) => (
                  <span
                    key={stId}
                    className="border archival-rule bg-[#17233a] px-2 py-0.5 font-mono text-[11px] text-[#fcd37d]"
                  >
                    Compare {stId}
                  </span>
                ))}
              </div>

              {linkedExhibit && (
                <div className="border-t archival-rule pt-4 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono text-[#f5b841]">{linkedExhibit.catalogCode}</span>
                    <span className={isLogged ? 'text-[#fcd37d]' : 'text-[#64748b]'}>
                      {isLogged ? 'Logged' : 'Unread'}
                    </span>
                  </div>
                  <p className="text-xs font-medium text-[#f1f5f9]">{linkedExhibit.name}</p>
                  <button
                    type="button"
                    onClick={() => {
                      audioEngine.playSfx('paper');
                      onOpenEvidence(linkedExhibit.id);
                    }}
                    className="flex w-full items-center justify-center gap-2 border border-[#f5b841]/55 bg-[#17233a] px-4 py-2 text-xs font-medium text-[#fcd37d] hover:bg-[#f5b841]/12 cursor-pointer"
                  >
                    <FileSearch className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Open Exhibit Plate</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </aside>
      </div>

      {mapOpen && (
        <LocationMapModal
          caseNumber={caseNumber}
          locations={effectiveLocations}
          activeLocationId={activeLocation.id}
          clueCountsByLocation={clueCountsByLocation}
          onSelectLocation={(locId) => void handleSelectLocation(locId)}
          onClose={() => setMapOpen(false)}
        />
      )}

      {clueDrawerOpen && (
        <ClueDrawer
          clues={allClues}
          combinations={investigationState?.completedCombinations ?? []}
          onCombine={handleCombine}
          isCombining={isCombining}
          combineMessage={combineMessage}
          onClose={() => setClueDrawerOpen(false)}
        />
      )}

      {liveActivePuzzle && (
        <PuzzleModal
          puzzle={liveActivePuzzle}
          isSubmitting={isSolvingPuzzle}
          feedbackError={puzzleError}
          onSubmit={handleSubmitPuzzle}
          onClose={() => setActivePuzzle(null)}
        />
      )}
    </div>
  );
}
