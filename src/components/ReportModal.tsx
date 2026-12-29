import { useEffect, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { Flag, Loader2, X } from 'lucide-react';
import { ApiClientError } from '../lib/api';
import { socialApi, type ReportSurface } from '../lib/socialApi';

interface ReportModalProps {
  surface: ReportSurface;
  targetAccountId?: string | null;
  targetLabel?: string;
  messageId?: string | null;
  conversationOrRoomId?: string | null;
  onClose: () => void;
  onSubmitted?: () => void;
}

const REPORT_REASONS = [
  'Harassment or abuse',
  'Spam or repetitive flooding',
  'Impersonation',
  'Spoilers or griefing',
  'Inappropriate content',
  'Other',
];

export function ReportModal({
  surface,
  targetAccountId,
  targetLabel,
  messageId,
  conversationOrRoomId,
  onClose,
  onSubmitted,
}: ReportModalProps) {
  const [reason, setReason] = useState(REPORT_REASONS[0]);
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await socialApi.createReport({
        surface,
        targetAccountId,
        messageId,
        conversationOrRoomId,
        reason,
        details: details.trim() || undefined,
      });
      setDone(true);
      onSubmitted?.();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to submit report right now.');
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[105] flex items-center justify-center bg-[#080706]/85 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Submit moderation report"
    >
      <div className="w-full max-w-md border archival-rule bg-[#141210] p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b archival-rule pb-3">
          <div className="flex items-center gap-2 text-[#efa2ad]">
            <Flag className="h-4 w-4" aria-hidden="true" />
            <h2 className="font-serif text-xl font-semibold text-[#f0eae0]">Report to Moderation</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close report dialog"
            className="p-1 text-[#bdb2a0] hover:text-[#f0eae0] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {done ? (
          <div className="mt-5 space-y-4">
            <p className="text-sm leading-relaxed text-[#a7d2be]">
              Report logged for administrator review. Thank you for keeping The Unreliable Narrator safe.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="w-full rounded-sm bg-[#6e1d27] px-4 py-2.5 text-xs font-medium uppercase tracking-wider text-[#f5efe6] hover:bg-[#8a2835] cursor-pointer"
            >
              Close
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-4 space-y-4 text-sm">
            {targetLabel && (
              <p className="text-xs text-[#9d9281]">
                Reporting: <span className="text-[#f0eae0] font-medium">{targetLabel}</span>
              </p>
            )}
            <div>
              <label htmlFor="report-reason" className="block font-mono text-[10px] uppercase tracking-[0.14em] text-[#c6a564]">
                Reason
              </label>
              <select
                id="report-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="mt-1.5 w-full rounded-sm border archival-rule bg-[#0e0d0c] px-3 py-2 text-sm text-[#f0eae0]"
              >
                {REPORT_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="report-details" className="block font-mono text-[10px] uppercase tracking-[0.14em] text-[#c6a564]">
                Additional Context (optional)
              </label>
              <textarea
                id="report-details"
                rows={3}
                maxLength={600}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder="Describe what happened..."
                className="mt-1.5 w-full resize-none rounded-sm border archival-rule bg-[#0e0d0c] px-3 py-2 text-sm text-[#f0eae0] placeholder:text-[#6b6358]"
              />
            </div>
            {error && <p className="text-xs text-[#efa2ad]">{error}</p>}
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="rounded-sm border archival-rule px-4 py-2 text-xs text-[#bdb2a0] hover:text-[#f0eae0] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 rounded-sm bg-[#6e1d27] px-4 py-2 text-xs font-medium uppercase tracking-wider text-[#f5efe6] hover:bg-[#8a2835] disabled:opacity-60 cursor-pointer"
              >
                {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Submit Report</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body,
  );
}
