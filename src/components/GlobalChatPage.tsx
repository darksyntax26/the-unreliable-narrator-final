import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Ban,
  Flag,
  Globe,
  Loader2,
  Send,
  Shield,
  Trash2,
} from 'lucide-react';
import { ApiClientError } from '../lib/api';
import {
  socialApi,
  type GlobalChatMessageRecord,
  type MuteState,
} from '../lib/socialApi';
import type { PublicAccount } from '../types/game';
import { PlayerAvatar } from './PlayerAvatar';
import { ReportModal } from './ReportModal';

interface GlobalChatPageProps {
  account: PublicAccount | null;
  onOpenProfile: (identifier: string) => void;
  onRequireLogin: () => void;
  onSummaryChange?: () => void;
}

export function GlobalChatPage({
  account,
  onOpenProfile,
  onRequireLogin,
  onSummaryChange,
}: GlobalChatPageProps) {
  const [messages, setMessages] = useState<GlobalChatMessageRecord[]>([]);
  const [mute, setMute] = useState<MuteState | null>(null);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<GlobalChatMessageRecord | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const lastIdRef = useRef(0);

  const loadMessages = useCallback(async (incremental = false) => {
    try {
      const res = await socialApi.listGlobalMessages({
        after: incremental && lastIdRef.current > 0 ? lastIdRef.current : undefined,
        limit: 80,
      });
      if (res.mute) setMute(res.mute);
      if (incremental) {
        if (res.messages.length > 0) {
          setMessages((prev) => {
            const seen = new Set(prev.map((m) => m.messageId));
            return [...prev, ...res.messages.filter((m) => !seen.has(m.messageId))].slice(-150);
          });
          const newest = res.messages[res.messages.length - 1].messageId;
          lastIdRef.current = Math.max(lastIdRef.current, newest);
          if (account) {
            void socialApi.markGlobalChatRead(newest).then(() => onSummaryChange?.());
          }
        }
      } else {
        setMessages(res.messages);
        const newest = res.messages.length > 0 ? res.messages[res.messages.length - 1].messageId : 0;
        lastIdRef.current = newest;
        if (account && newest > 0) {
          void socialApi.markGlobalChatRead(newest).then(() => onSummaryChange?.());
        }
      }
      setLoading(false);
    } catch (err) {
      if (!incremental) {
        setError(err instanceof ApiClientError ? err.message : 'Unable to load global chat.');
      }
      setLoading(false);
    }
  }, [account, onSummaryChange]);

  useEffect(() => {
    void loadMessages(false);
    const id = window.setInterval(() => void loadMessages(true), 2500);
    return () => window.clearInterval(id);
  }, [loadMessages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    if (!account) {
      onRequireLogin();
      return;
    }
    if (!draft.trim() || sending) return;
    setSending(true);
    setError(null);
    setNotice(null);
    try {
      const res = await socialApi.sendGlobalMessage(draft.trim());
      setDraft('');
      setMessages((prev) =>
        prev.some((m) => m.messageId === res.message.messageId) ? prev : [...prev, res.message],
      );
      lastIdRef.current = Math.max(lastIdRef.current, res.message.messageId);
      onSummaryChange?.();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not send message.');
    } finally {
      setSending(false);
    }
  };

  const handleBlock = async (msg: GlobalChatMessageRecord) => {
    if (!account) return;
    try {
      await socialApi.blockUser(msg.senderAccountId);
      setMessages((prev) => prev.filter((m) => m.senderAccountId !== msg.senderAccountId));
      setNotice(`Blocked ${msg.senderDisplayName}. Their messages are now hidden.`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to block user.');
    }
  };

  const handleAdminDelete = async (msg: GlobalChatMessageRecord) => {
    try {
      await socialApi.adminDeleteGlobalMessage(msg.messageId);
      setMessages((prev) => prev.filter((m) => m.messageId !== msg.messageId));
      setNotice('Message removed by moderation.');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to remove message.');
    }
  };

  return (
    <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b archival-rule pb-4">
        <div>
          <p className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.15em] text-[#f5b841]">
            <Globe className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Community Lounge</span>
          </p>
          <h1 className="mt-1 font-serif text-3xl font-semibold text-[#f1f5f9]">Global Chat</h1>
        </div>
        <p className="text-xs text-[#64748b]">
          Be respectful and avoid spoiling unsolved case solutions. Use @username to notify a fellow detective.
        </p>
      </div>

      {mute?.muted && (
        <div className="mt-3 border border-[#f4516c]/70 bg-[#261216] px-4 py-2.5 text-xs text-[#fda4af]">
          Your chat privileges are restricted
          {mute.mutedUntil ? ` until ${new Date(mute.mutedUntil).toUTCString()}` : ''}.
          {mute.reason ? ` Reason: ${mute.reason}` : ''}
        </div>
      )}
      {error && (
        <div className="mt-3 border border-[#f4516c]/60 bg-[#1a1220] px-3 py-2 text-xs text-[#fda4af]">
          {error}
        </div>
      )}
      {notice && (
        <div className="mt-3 border border-[#2dd4bf]/60 bg-[#0e2427] px-3 py-2 text-xs text-[#5eead4]">
          {notice}
        </div>
      )}

      <section className="mt-5 flex min-h-[540px] flex-col border archival-rule bg-[#0a101d]">
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 max-h-[480px]">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-[#94a3b8]">
              <Loader2 className="h-4 w-4 animate-spin text-[#f5b841]" /> Loading community stream…
            </div>
          ) : messages.length === 0 ? (
            <p className="py-16 text-center text-sm text-[#64748b]">
              The archive lounge is quiet. Start the conversation!
            </p>
          ) : (
            messages.map((m) => (
              <div key={m.messageId} className="group flex items-start gap-3">
                <button
                  type="button"
                  onClick={() => onOpenProfile(m.senderUsername || m.senderAccountId)}
                  className="shrink-0 cursor-pointer"
                >
                  <PlayerAvatar
                    displayName={m.senderDisplayName}
                    username={m.senderUsername}
                    photoUrl={m.senderPhotoUrl}
                    size="sm"
                  />
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <button
                      type="button"
                      onClick={() => onOpenProfile(m.senderUsername || m.senderAccountId)}
                      className="text-sm font-medium text-[#f1f5f9] hover:text-[#fcd37d] cursor-pointer"
                    >
                      {m.senderDisplayName}
                    </button>
                    {m.senderUsername && (
                      <span className="font-mono text-[11px] text-[#64748b]">@{m.senderUsername}</span>
                    )}
                    {m.senderRole === 'admin' && (
                      <span className="inline-flex items-center gap-0.5 rounded-sm border border-[#f5b841]/50 bg-[#1f2f4c] px-1.5 py-0.5 font-mono text-[11px] uppercase tracking-wider text-[#fcd37d]">
                        <Shield className="h-2.5 w-2.5" /> Mod
                      </span>
                    )}
                    <span className="font-mono text-[11px] text-[#6b6358]">
                      {new Date(m.createdAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  <p className="mt-0.5 text-sm leading-relaxed text-[#e2e8f0] whitespace-pre-wrap break-words">
                    {m.body}
                  </p>
                </div>
                {account && (!m.isYou || account.role === 'admin') && (
                  <div className="flex shrink-0 items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                    {!m.isYou && (
                      <>
                        <button
                          type="button"
                          onClick={() => setReportTarget(m)}
                          aria-label="Report message"
                          title="Report"
                          className="p-1.5 text-[#7c7264] hover:text-[#fda4af] cursor-pointer"
                        >
                          <Flag className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleBlock(m)}
                          aria-label="Block user"
                          title="Block user"
                          className="p-1.5 text-[#7c7264] hover:text-[#fda4af] cursor-pointer"
                        >
                          <Ban className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                    {account.role === 'admin' && (
                      <button
                        type="button"
                        onClick={() => void handleAdminDelete(m)}
                        aria-label="Remove message as moderator"
                        title="Delete message (Admin)"
                        className="p-1.5 text-[#f5b841] hover:text-[#fda4af] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
          <div ref={bottomRef} />
        </div>

        <form onSubmit={handleSend} className="border-t archival-rule bg-[#10192b] p-3">
          {!account ? (
            <div className="flex flex-wrap items-center justify-between gap-2 px-1 py-1 text-xs text-[#94a3b8]">
              <span>Sign in with your investigator account to post in global chat.</span>
              <button
                type="button"
                onClick={onRequireLogin}
                className="rounded-sm bg-[#e63956] px-4 py-1.5 text-xs font-medium text-[#f1f5f9] hover:bg-[#f4516c] cursor-pointer"
              >
                Sign In
              </button>
            </div>
          ) : (
            <div className="flex items-end gap-2">
              <textarea
                rows={1}
                maxLength={500}
                disabled={Boolean(mute?.muted)}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSend(e);
                  }
                }}
                placeholder={mute?.muted ? 'Chat muted by moderation' : 'Share a thought with fellow investigators…'}
                className="flex-1 resize-none rounded-sm border archival-rule bg-[#060a12] px-3 py-2 text-sm text-[#f1f5f9] placeholder:text-[#6b6358] disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={sending || !draft.trim() || Boolean(mute?.muted)}
                className="inline-flex h-10 items-center gap-1.5 rounded-sm bg-[#e63956] px-4 text-xs font-medium uppercase tracking-wider text-[#f1f5f9] hover:bg-[#f4516c] disabled:opacity-50 cursor-pointer"
              >
                {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                <span className="hidden sm:inline">Post</span>
              </button>
            </div>
          )}
        </form>
      </section>

      {reportTarget && (
        <ReportModal
          surface="global"
          targetAccountId={reportTarget.senderAccountId}
          targetLabel={`${reportTarget.senderDisplayName}: "${reportTarget.body.slice(0, 60)}"`}
          messageId={String(reportTarget.messageId)}
          onClose={() => setReportTarget(null)}
        />
      )}
    </main>
  );
}
