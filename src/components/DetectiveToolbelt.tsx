import {
  Camera,
  FileSearch,
  Fingerprint,
  Flashlight,
  Search,
  Waves,
  X,
} from 'lucide-react';
import { audioEngine } from '../lib/audio';
import type { DetectiveToolId } from '../types/game';

export const TOOL_META: Record<
  DetectiveToolId,
  { label: string; short: string; usage: string; Icon: typeof Search }
> = {
  magnifying_glass: {
    label: 'Magnifying Glass',
    short: 'Magnify',
    usage: 'Reveal micro-details on dials, blades, and ink.',
    Icon: Search,
  },
  evidence_camera: {
    label: 'Evidence Camera',
    short: 'Camera',
    usage: 'Photograph and archive discovered objects into your dossier.',
    Icon: Camera,
  },
  document_analysis: {
    label: 'Document Lab',
    short: 'Doc Lab',
    usage: 'Compare stamps, forged dates, and altered ledgers.',
    Icon: FileSearch,
  },
  uv_flashlight: {
    label: 'UV Flashlight',
    short: 'UV Light',
    usage: 'Sweep dark surfaces to reveal hidden chemical markings.',
    Icon: Flashlight,
  },
  fingerprint_analysis: {
    label: 'Fingerprint Kit',
    short: 'Prints',
    usage: 'Lift latent ridges and cross-match suspect records.',
    Icon: Fingerprint,
  },
  audio_analysis: {
    label: 'Signal Analyzer',
    short: 'Audio Lab',
    usage: 'Inspect magnetic tape splices and timestamp anomalies.',
    Icon: Waves,
  },
};

interface DetectiveToolbeltProps {
  availableTools: DetectiveToolId[];
  activeTool: DetectiveToolId | null;
  onSelectTool: (tool: DetectiveToolId | null) => void;
}

export function DetectiveToolbelt({
  availableTools,
  activeTool,
  onSelectTool,
}: DetectiveToolbeltProps) {
  if (availableTools.length === 0) return null;

  return (
    <div
      className="flex flex-wrap items-center gap-2 border archival-rule bg-[#0a101d] px-3 py-2.5"
      role="toolbar"
      aria-label="Detective tools"
    >
      <span className="mr-1 font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">
        Tools
      </span>

      {availableTools.map((toolId, idx) => {
        const meta = TOOL_META[toolId];
        const Icon = meta.Icon;
        const active = activeTool === toolId;
        return (
          <button
            key={toolId}
            type="button"
            title={`${meta.label} (${idx + 1}) — ${meta.usage}`}
            onClick={() => {
              audioEngine.playSfx(toolId === 'uv_flashlight' ? 'scan' : 'click');
              onSelectTool(active ? null : toolId);
            }}
            className={`inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-medium cursor-pointer ${
              active
                ? toolId === 'uv_flashlight'
                  ? 'border-[#2dd4bf] bg-[#0e2427] text-[#5eead4]'
                  : 'border-[#f5b841] bg-[#1f2f4c] text-[#f1f5f9]'
                : 'archival-rule bg-[#17233a] text-[#a3b3c9] hover:border-[#f5b841]/55 hover:text-[#fcd37d]'
            }`}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{meta.short}</span>
            <span className="hidden sm:inline font-mono text-[11px] opacity-60">{idx + 1}</span>
          </button>
        );
      })}

      {activeTool && (
        <button
          type="button"
          onClick={() => onSelectTool(null)}
          aria-label="Unequip active tool"
          className="ml-auto inline-flex items-center gap-1 text-[11px] text-[#64748b] hover:text-[#f1f5f9] cursor-pointer"
        >
          <X className="h-3 w-3" aria-hidden="true" />
          <span className="hidden sm:inline">Clear</span>
        </button>
      )}
    </div>
  );
}
