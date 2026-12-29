import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Ban,
  Check,
  CheckCheck,
  Flag,
  Loader2,
  Lock,
  MessageSquare,
  Search,
  Send,
} from 'lucide-react';
import { ApiClientError } from '../lib/api';
import {
  socialApi,
  type ConversationSummary,
  type PrivateMessageRecord,
} from '../lib/socialApi';
import { PlayerAvatar } from './PlayerAvatar';
import { ReportModal } from './ReportModal';

interface MessagesPageProps {
  initialConversationId?: string;
  onSelectConversation: (conversationId: string | undefined) => void;
  onOpenProfile: (identifier: string) => void;
  onSummaryChange?: () => void;
}

function fmtTime(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

export function MessagesPage({
  initialConversationId,
  onSelectConversation,
  onOpenProfile,
  onSummaryChange,
}: MessagesPageProps) {
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(initialConversationId ?? null);
  const [messages, setMessages] = useState<PrivateMessageRecord[]>([]);
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState('');
  const [loadingList, setLoadingList] = useState(true);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<{ accountId: string; label: string; messageId?: string } | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const lastMsgIdRef = useRef(0);

  useEffect(() => {
    if (initialConversationId && initialConversationId !== activeId) {
      setActiveId(initialConversationId);
    }
  }, [initialConversationId]);

  const loadConversations = useCallback(async (q = search) => {
    try {
      const res = await socialApi.listConversations(q || undefined);
      setConversations(res.conversations);
      setLoadingList(false);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load conversations.');
      setLoadingList(false);
    }
  }, [search]);

  useEffect(() => {
    void loadConversations('');
  }, []);

  const loadMessages = useCallback(async (convId: string, incremental = false) => {
    if (!incremental) setLoadingMsgs(true);
    try {
      const res = await socialApi.listPrivateMessages(convId, {
        after: incremental && lastMsgIdRef.current > 0 ? lastMsgIdRef.current : undefined,
        limit: 60,
      });
      if (incremental) {
        if (res.messages.length > 0) {
          setMessages((prev) => {
            const seen = new Set(prev.map((m) => m.messageId));
            const merged = [...prev, ...res.messages.filter((m) => !seen.has(m.messageId))];
            return merged;
          });
          const newest = res.messages[res.messages.length - 1].messageId;
          lastMsgIdRef.current = Math.max(lastMsgIdRef.current, newest);
          void socialApi.markConversationRead(convId, newest).then(() => onSummaryChange?.());
        }
      } else {
        setMessages(res.messages);
        const newest = res.messages.length > 0 ? res.messages[res.messages.length - 1].messageId : 0;
        lastMsgIdRef.current = newest;
        if (newest > 0) {
          void socialApi.markConversationRead(convId, newest).then(() => {
            setConversations((prev) =>
              prev.map((c) => (c.id === convId ? { ...c, unreadCount: 0 } : c)),
            );
            onSummaryChange?.();
          });
        }
      }
    } catch (err) {
      if (!incremental) {
        setError(err instanceof ApiClientError ? err.message : 'Unable to load messages.');
      }
    } finally {
      if (!incremental) setLoadingMsgs(false);
    }
  }, [onSummaryChange]);

  useEffect(() => {
    if (!activeId) {
      setMessages([]);
      lastMsgIdRef.current = 0;
      return;
    }
    lastMsgIdRef.current = 0;
    void loadMessages(activeId, false);
    const timer = window.setInterval(() => {
      void loadMessages(activeId, true);
      void loadConversations(search);
    }, 2500);
    return () => window.clearInterval(timer);
  }, [activeId, loadMessages, loadConversations, search]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  const activeConv = conversations.find((c) => c.id === activeId) ?? null;

  const handleSelect = (convId: string) => {
    setActiveId(convId);
    setError(null);
    onSelectConversation(convId);
  };

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeId || !draft.trim() || sending) return;
    setSending(true);
    setError(null);
    try {
      const clientMsgId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const res = await socialApi.sendPrivateMessage(activeId, draft.trim(), clientMsgId);
      setDraft('');
      setMessages((prev) => {
        if (prev.some((m) => m.messageId === res.message.messageId)) return prev;
        return [...prev, res.message];
      });
      lastMsgIdRef.current = Math.max(lastMsgIdRef.current, res.message.messageId);
      void loadConversations(search);
      onSummaryChange?.();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleBlockActive = async () => {
    if (!activeConv) return;
    try {
      await socialApi.blockUser(activeConv.otherPlayer.accountId);
      setConversations((prev) =>
        prev.map((c) => (c.id === activeConv.id ? { ...c, isBlocked: true, isFriend: false } : c)),
      );
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to block user.');
    }
  };

  const filteredConversations = conversations.filter((c) => {
    const q = search.trim().toLowerCase().replace(/^@/, '');
    if (!q) return true;
    return (
      c.otherPlayer.displayName.toLowerCase().includes(q) ||
      (c.otherPlayer.username ?? '').toLowerCase().includes(q) ||
      c.lastMessagePreview.toLowerCase().includes(q)
    );
  });

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b archival-rule pb-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-[#f5b841]">
            Direct Correspondence
          </p>
          <h1 className="mt-1 font-serif text-3xl font-semibold text-[#f1f5f9]">Private Messages</h1>
        </div>
        <p className="inline-flex items-center gap-1.5 rounded-sm border archival-rule bg-[#10192b] px-3 py-1.5 text-[11px] text-[#94a3b8]">
          <Lock className="h-3.5 w-3.5 text-[#f5b841]" aria-hidden="true" />
          <span>Participant-only server-controlled chat (HTTPS, not E2E encrypted; retained for history &amp; moderation)</span>
        </p>
      </div>

      {error && (
        <div className="mt-3 border border-[#f4516c]/60 bg-[#1a1220] px-3 py-2 text-xs text-[#fda4af]">
          {error}
        </div>
      )}

      <div className="mt-5 grid min-h-[540px] border archival-rule bg-[#0a101d] md:grid-cols-[300px_1fr]">
        {/* Conversation List */}
        <aside className="flex flex-col border-b archival-rule md:border-b-0 md:border-r">
          <div className="border-b archival-rule p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#64748b]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search conversations…"
                className="w-full rounded-sm border archival-rule bg-[#060a12] py-1.5 pl-8 pr-2.5 text-xs text-[#f1f5f9] placeholder:text-[#6b6358]"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[#221d18]">
            {loadingList ? (
              <div className="flex items-center justify-center gap-2 py-12 text-xs text-[#94a3b8]">
                <Loader2 className="h-4 w-4 animate-spin text-[#f5b841]" /> Loading…
              </div>
            ) : filteredConversations.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-[#64748b]">
                No conversations yet. Visit <strong className="text-[#fcd37d]">Friends</strong> to start chatting.
              </div>
            ) : (
              filteredConversations.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => handleSelect(c.id)}
                  className={`flex w-full items-center gap-3 px-3.5 py-3 text-left transition-colors cursor-pointer ${
                    c.id === activeId ? 'bg-[#211b14]' : 'hover:bg-[#17233a]'
                  }`}
                >
                  <PlayerAvatar
                    displayName={c.otherPlayer.displayName}
                    username={c.otherPlayer.username}
                    photoUrl={c.otherPlayer.photoUrl}
                    online={c.otherPlayer.online}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-sm font-medium text-[#f1f5f9]">{c.otherPlayer.displayName}</p>
                      <span className="shrink-0 font-mono text-[11px] text-[#64748b]">
                        {fmtTime(c.lastMessageAt)}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-2">
                      <p className="truncate text-xs text-[#64748b]">
                        {c.lastMessagePreview || 'Start the conversation…'}
                      </p>
                      {c.unreadCount > 0 && (
                        <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#e63956] px-1.5 font-mono text-[11px] font-semibold text-[#f1f5f9]">
                          {c.unreadCount}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>
        </aside>

        {/* Active Chat Pane */}
        <section className="flex flex-col">
          {!activeId ? (
            <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
              <MessageSquare className="h-9 w-9 text-[#5d5345]" />
              <p className="mt-3 font-serif text-xl text-[#e2e8f0]">Select a Conversation</p>
              <p className="mt-1 max-w-sm text-sm text-[#64748b]">
                Private messaging is restricted strictly to accepted friends. Messages update automatically in real time.
              </p>
            </div>
          ) : (
            <>
              <header className="flex items-center justify-between gap-3 border-b archival-rule bg-[#10192b] px-4 py-3">
                {activeConv ? (
                  <button
                    type="button"
                    onClick={() => onOpenProfile(activeConv.otherPlayer.username || activeConv.otherPlayer.accountId)}
                    className="flex items-center gap-3 text-left cursor-pointer"
                  >
                    <PlayerAvatar
                      displayName={activeConv.otherPlayer.displayName}
                      username={activeConv.otherPlayer.username}
                      photoUrl={activeConv.otherPlayer.photoUrl}
                      online={activeConv.otherPlayer.online}
                      size="sm"
                    />
                    <div>
                      <p className="font-serif text-lg leading-tight text-[#f1f5f9] hover:text-[#fcd37d]">
                        {activeConv.otherPlayer.displayName}
                      </p>
                      <p className="text-[11px] text-[#64748b]">
                        {activeConv.otherPlayer.username ? `@${activeConv.otherPlayer.username}` : ''}
                        {activeConv.otherPlayer.online === true ? ' · Online' : activeConv.otherPlayer.online === false ? ' · Offline' : ''}
                      </p>
                    </div>
                  </button>
                ) : (
                  <p className="font-serif text-lg text-[#f1f5f9]">Conversation</p>
                )}

                {activeConv && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setReportTarget({
                          accountId: activeConv.otherPlayer.accountId,
                          label: activeConv.otherPlayer.displayName,
                        })
                      }
                      aria-label="Report conversation"
                      title="Report"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-sm border archival-rule text-[#94a3b8] hover:border-[#f4516c] hover:text-[#fda4af] cursor-pointer"
                    >
                      <Flag className="h-3.5 w-3.5" />
                    </button>
                    {!activeConv.isBlocked && (
                      <button
                        type="button"
                        onClick={() => void handleBlockActive()}
                        aria-label="Block user"
                        title="Block"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-sm border archival-rule text-[#94a3b8] hover:border-[#f4516c] hover:text-[#fda4af] cursor-pointer"
                      >
                        <Ban className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </header>

              <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3 max-h-[430px]">
                {loadingMsgs ? (
                  <div className="flex items-center justify-center gap-2 py-12 text-xs text-[#94a3b8]">
                    <Loader2 className="h-4 w-4 animate-spin text-[#f5b841]" /> Loading messages…
                  </div>
                ) : messages.length === 0 ? (
                  <p className="py-10 text-center text-xs text-[#64748b]">
                    No messages yet. Say hello to begin the case discussion.
                  </p>
                ) : (
                  messages.map((m) => (
                    <div key={m.messageId} className={`flex flex-col ${m.isYou ? 'items-end' : 'items-start'}`}>
                      <div
                        className={`max-w-[82%] rounded-sm border px-3.5 py-2 text-sm leading-relaxed whitespace-pre-wrap break-words ${
                          m.isYou
                            ? 'border-[#f5b841]/45 bg-[#1f2f4c] text-[#f1f5f9]'
                            : 'archival-rule bg-[#17233a] text-[#e0d6c6]'
                        }`}
                      >
                        {m.body}
                      </div>
                      <div className="mt-1 flex items-center gap-1.5 font-mono text-[11px] text-[#7c7264]">
                        <span>{fmtTime(m.createdAt)}</span>
                        {m.isYou &&
                          (m.deliveryState === 'read' ? (
                            <span className="inline-flex items-center gap-0.5 text-[#7cc2a2]">
                              <CheckCheck className="h-3 w-3" /> Read
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-0.5">
                              <Check className="h-3 w-3" /> Sent
                            </span>
                          ))}
                      </div>
                    </div>
                  ))
                )}
                <div ref={bottomRef} />
              </div>

              <form onSubmit={handleSend} className="border-t archival-rule bg-[#10192b] p-3">
                {activeConv?.isBlocked ? (
                  <p className="text-center text-xs text-[#fda4af]">
                    Messaging is disabled because one player has blocked the other.
                  </p>
                ) : (
                  <div className="flex items-end gap-2">
                    <textarea
                      rows={1}
                      maxLength={1000}
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          void handleSend(e);
                        }
                      }}
                      placeholder="Write a private message… (Enter to send)"
                      className="flex-1 resize-none rounded-sm border archival-rule bg-[#060a12] px-3 py-2 text-sm text-[#f1f5f9] placeholder:text-[#6b6358]"
                    />
                    <button
                      type="submit"
                      disabled={sending || !draft.trim()}
                      className="inline-flex h-10 items-center gap-1.5 rounded-sm bg-[#e63956] px-4 text-xs font-medium uppercase tracking-wider text-[#f1f5f9] hover:bg-[#f4516c] disabled:opacity-50 cursor-pointer"
                    >
                      {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                      <span className="hidden sm:inline">Send</span>
                    </button>
                  </div>
                )}
              </form>
            </>
          )}
        </section>
      </div>

      {reportTarget && (
        <ReportModal
          surface="private"
          targetAccountId={reportTarget.accountId}
          targetLabel={reportTarget.label}
          conversationOrRoomId={activeId}
          onClose={() => setReportTarget(null)}
        />
      )}
    </main>
  );
}
