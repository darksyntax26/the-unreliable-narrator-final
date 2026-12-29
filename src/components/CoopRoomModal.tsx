import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Copy,
  Flag,
  Link2,
  Loader2,
  LogOut,
  MessageSquare,
  Radio,
  RefreshCw,
  Send,
  Share2,
  ShieldX,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { ApiClientError, roomApi } from '../lib/api';
import {
  socialApi,
  type CoopRoomChatMessage,
  type PublicPlayerCard,
} from '../lib/socialApi';
import { PlayerAvatar } from './PlayerAvatar';
import type {
  CoopRoomSnapshot,
  EvidenceItem,
  StatementId,
  WitnessProfile,
} from '../types/game';

interface CoopRoomModalProps {
  sessionId: string | null;
  caseNumber: string | null;
  witnesses: WitnessProfile[];
  evidence?: EvidenceItem[];
  defaultDisplayName?: string;
  initialJoinCode?: string;
  isAuthenticated?: boolean;
  onClose: () => void;
}

const STATEMENTS: StatementId[] = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'];

const PHASE_META: Record<CoopRoomSnapshot['phase'], { label: string; style: string }> = {
  investigating: {
    label: 'Investigating',
    style: 'border-[#f5b841]/45 bg-[#17233a] text-[#fcd37d]',
  },
  accused: {
    label: 'Accusation Filed',
    style: 'border-[#f4516c]/65 bg-[#1a1220] text-[#fda4af]',
  },
  revealed: {
    label: 'Case Unsealed',
    style: 'border-[#2dd4bf] bg-[#0e2427] text-[#5eead4]',
  },
};

export function CoopRoomModal({
  sessionId,
  caseNumber,
  witnesses,
  evidence = [],
  defaultDisplayName,
  initialJoinCode = '',
  isAuthenticated = false,
  onClose,
}: CoopRoomModalProps) {
  const [chatMessages, setChatMessages] = useState<CoopRoomChatMessage[]>([]);
  const [chatDraft, setChatDraft] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [friends, setFriends] = useState<PublicPlayerCard[]>([]);
  const [inviteBusyId, setInviteBusyId] = useState<string | null>(null);
  const lastChatIdRef = useRef(0);
  const chatBottomRef = useRef<HTMLDivElement | null>(null);
  const [displayName, setDisplayName] = useState(defaultDisplayName ?? '');
  const [joinCode, setJoinCode] = useState(initialJoinCode.toUpperCase().slice(0, 6));
  const [room, setRoom] = useState<CoopRoomSnapshot | null>(null);
  const [sseStatus, setSseStatus] = useState<'offline' | 'live' | 'reconnecting' | 'closed'>('offline');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState('');
  const [askText, setAskText] = useState('');
  const [selectedWitnessId, setSelectedWitnessId] = useState(witnesses[0]?.id ?? 'priya');
  const [shareEvidenceId, setShareEvidenceId] = useState(evidence[0]?.id ?? '');
  const [confirmClose, setConfirmClose] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const eventSourceRef = useRef<EventSource | null>(null);
  const lastEventIdRef = useRef<number>(0);

  useEffect(() => {
    if (initialJoinCode && !room) {
      setJoinCode(initialJoinCode.toUpperCase().slice(0, 6));
    }
  }, [initialJoinCode, room]);

  useEffect(() => {
    if (evidence.length > 0 && !shareEvidenceId) {
      setShareEvidenceId(evidence[0].id);
    }
  }, [evidence, shareEvidenceId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const applyRoomUpdate = useCallback((next: CoopRoomSnapshot, preserveNotesDraft = false) => {
    if (next.latestEventId > lastEventIdRef.current) {
      lastEventIdRef.current = next.latestEventId;
    }
    setRoom(next);
    if (!preserveNotesDraft) {
      setNotesDraft(next.sharedNotes);
    }
    if (next.status === 'closed') {
      setSseStatus('closed');
      eventSourceRef.current?.close();
      eventSourceRef.current = null;
    }
    setLastSyncedAt(
      new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    );
  }, []);

  const loadRoomChat = useCallback(async (code: string, incremental = false) => {
    try {
      const res = await socialApi.listRoomMessages(
        code,
        incremental && lastChatIdRef.current > 0 ? lastChatIdRef.current : undefined,
      );
      if (incremental) {
        if (res.messages.length > 0) {
          setChatMessages((prev) => {
            const seen = new Set(prev.map((m) => m.messageId));
            return [...prev, ...res.messages.filter((m) => !seen.has(m.messageId))];
          });
          lastChatIdRef.current = Math.max(
            lastChatIdRef.current,
            res.messages[res.messages.length - 1].messageId,
          );
        }
      } else {
        setChatMessages(res.messages);
        lastChatIdRef.current =
          res.messages.length > 0 ? res.messages[res.messages.length - 1].messageId : 0;
      }
    } catch {
      // non-blocking chat refresh
    }
  }, []);

  useEffect(() => {
    if (!room?.roomCode) {
      setChatMessages([]);
      lastChatIdRef.current = 0;
      return;
    }
    lastChatIdRef.current = 0;
    void loadRoomChat(room.roomCode, false);
    if (isAuthenticated) {
      void socialApi
        .getFriends()
        .then((res) => setFriends(res.friends))
        .catch(() => {});
    }
  }, [room?.roomCode, isAuthenticated, loadRoomChat]);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [chatMessages.length]);

  const handleSendChat = async (e: FormEvent) => {
    e.preventDefault();
    if (!room || room.status === 'closed' || !chatDraft.trim() || chatSending) return;
    setChatSending(true);
    setError(null);
    try {
      const res = await socialApi.sendRoomMessage(room.roomCode, chatDraft.trim());
      setChatDraft('');
      setChatMessages((prev) =>
        prev.some((m) => m.messageId === res.message.messageId) ? prev : [...prev, res.message],
      );
      lastChatIdRef.current = Math.max(lastChatIdRef.current, res.message.messageId);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to send room message.');
    } finally {
      setChatSending(false);
    }
  };

  const handleInviteFriend = async (friend: PublicPlayerCard) => {
    if (!room || room.status === 'closed') return;
    setInviteBusyId(friend.accountId);
    setError(null);
    try {
      await socialApi.inviteFriendToRoom(room.roomCode, friend.accountId);
      setNotice(`Invitation sent to ${friend.displayName}.`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not send room invite.');
    } finally {
      setInviteBusyId(null);
    }
  };

  useEffect(() => {
    if (!room?.roomCode || room.status === 'closed') {
      setSseStatus(room?.status === 'closed' ? 'closed' : 'offline');
      return;
    }

    const afterParam = lastEventIdRef.current > 0 ? `?lastEventId=${lastEventIdRef.current}` : '';
    const es = new EventSource(
      `/api/rooms/${encodeURIComponent(room.roomCode)}/events${afterParam}`,
    );
    eventSourceRef.current = es;

    es.onopen = () => setSseStatus('live');
    es.onmessage = (evt) => {
      try {
        const parsed = JSON.parse(evt.data) as {
          type?: string;
          eventId?: number;
          eventType?: string;
          room?: CoopRoomSnapshot;
        };
        if (typeof parsed.eventId === 'number' && parsed.eventId > lastEventIdRef.current) {
          lastEventIdRef.current = parsed.eventId;
        }
        if (parsed.type === 'snapshot' && parsed.room) {
          applyRoomUpdate(parsed.room);
          if (parsed.eventType === 'chat_message') {
            void loadRoomChat(parsed.room.roomCode, true);
          }
        }
      } catch {
        // ignore heartbeat/malformed frame
      }
    };
    es.addEventListener('closed', () => {
      setSseStatus('closed');
      setNotice('This room has been closed by the host.');
      es.close();
      eventSourceRef.current = null;
      setRoom((prev) => (prev ? { ...prev, status: 'closed' } : prev));
    });
    es.onerror = () => {
      setSseStatus((prev) => (prev === 'closed' ? 'closed' : 'reconnecting'));
    };

    return () => {
      es.close();
      eventSourceRef.current = null;
    };
  }, [room?.roomCode, room?.status, applyRoomUpdate]);

  const handleManualRefresh = async () => {
    if (!room || refreshing) return;
    setRefreshing(true);
    setError(null);
    try {
      const res = await roomApi.pollRoomEvents(room.roomCode, lastEventIdRef.current);
      applyRoomUpdate(res.room);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to refresh room state.');
    } finally {
      setRefreshing(false);
    }
  };

  const handleCreate = async () => {
    if (!sessionId) {
      setError('Start a campaign case first before opening a private co-op room.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    lastEventIdRef.current = 0;
    try {
      const res = await roomApi.createRoom(sessionId, displayName.trim() || undefined);
      applyRoomUpdate(res.room);
      setNotice('Private room created. Share the code or invite link with up to 3 teammates.');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to create room.');
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = joinCode.trim().toUpperCase();
    if (cleaned.length !== 6) {
      setError('Enter a valid 6-character room code.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    lastEventIdRef.current = 0;
    try {
      const res = await roomApi.joinRoom(cleaned, displayName.trim() || undefined);
      applyRoomUpdate(res.room);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to join room.');
    } finally {
      setBusy(false);
    }
  };

  const handleSync = async (patch: {
    sharedFlags?: StatementId[];
    sharedNotes?: string;
    discovery?: { kind: 'exhibit' | 'clue' | 'note'; id: string; label: string };
  }) => {
    if (!room || room.status === 'closed') return;
    setBusy(true);
    setError(null);
    try {
      const res = await roomApi.syncRoom(room.roomCode, {
        expectedVersion: room.version,
        ...patch,
      });
      applyRoomUpdate(res.room);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 409) {
        const refreshed = await roomApi.getRoom(room.roomCode).catch(() => null);
        if (refreshed) {
          applyRoomUpdate(refreshed.room);
        }
        setError(
          err.code === 'ROOM_CLOSED'
            ? 'This room was closed by the host.'
            : 'Another investigator updated the board first. Latest shared state loaded.',
        );
      } else {
        setError(err instanceof ApiClientError ? err.message : 'Unable to sync changes.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleToggleSharedFlag = (stmtId: StatementId) => {
    if (!room || room.status === 'closed') return;
    const exists = room.sharedFlags.includes(stmtId);
    const next = exists
      ? room.sharedFlags.filter((id) => id !== stmtId)
      : room.sharedFlags.length < 3
        ? [...room.sharedFlags, stmtId]
        : room.sharedFlags;
    void handleSync({ sharedFlags: next });
  };

  const handleShareExhibit = () => {
    if (!shareEvidenceId || !room || room.status === 'closed') return;
    const found = evidence.find((ev) => ev.id === shareEvidenceId);
    if (!found) return;
    void handleSync({
      discovery: {
        kind: 'exhibit',
        id: found.id,
        label: `${found.catalogCode} — ${found.name}`,
      },
    });
  };

  const handleAsk = async (e: FormEvent) => {
    e.preventDefault();
    if (!room || room.status === 'closed' || askText.trim().length < 3) return;
    setBusy(true);
    setError(null);
    try {
      const res = await roomApi.askInRoom(room.roomCode, {
        witnessId: selectedWitnessId,
        question: askText.trim(),
      });
      applyRoomUpdate(res.room, true);
      setAskText('');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to ask witness.');
    } finally {
      setBusy(false);
    }
  };

  const handleCloseRoom = async () => {
    if (!room || !room.isHost) return;
    setBusy(true);
    setError(null);
    try {
      const res = await roomApi.closeRoom(room.roomCode);
      setConfirmClose(false);
      applyRoomUpdate(res.room);
      setNotice('Room closed. Connected investigators have been notified.');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to close room.');
    } finally {
      setBusy(false);
    }
  };

  const handleLeave = async () => {
    if (!room) return;
    eventSourceRef.current?.close();
    eventSourceRef.current = null;
    if (room.status === 'active') {
      await roomApi.leaveRoom(room.roomCode).catch(() => {});
    }
    setRoom(null);
    setConfirmClose(false);
    setNotice(null);
    setSseStatus('offline');
    lastEventIdRef.current = 0;
  };

  const handleCopyCode = () => {
    if (!room) return;
    void navigator.clipboard?.writeText(room.roomCode);
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1800);
  };

  const handleCopyInviteLink = () => {
    if (!room || typeof window === 'undefined') return;
    const url = `${window.location.origin}${window.location.pathname}#/hq?room=${encodeURIComponent(room.roomCode)}`;
    void navigator.clipboard?.writeText(url);
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 1800);
  };

  const isClosed = room?.status === 'closed';
  const phaseMeta = room ? PHASE_META[room.phase] : null;

  return createPortal(
    <div
      className="fixed inset-0 z-[96] flex items-center justify-center bg-[#060a12]/88 p-3 sm:p-4 backdrop-blur-sm animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="coop-room-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto border archival-rule bg-[#10192b] p-5 sm:p-6 shadow-2xl">
        <div className="flex items-center justify-between gap-2 border-b archival-rule pb-4">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <Users className="h-4 w-4 shrink-0 text-[#f5b841]" aria-hidden="true" />
            <h2 id="coop-room-title" className="font-serif text-xl sm:text-2xl font-semibold text-[#f1f5f9]">
              Private Co-op Room
            </h2>
            {room && (
              <span
                className={`inline-flex items-center gap-1 border px-2 py-0.5 font-mono text-[11px] uppercase tracking-wider ${
                  sseStatus === 'live'
                    ? 'border-[#2dd4bf] bg-[#0e2427] text-[#5eead4]'
                    : sseStatus === 'reconnecting'
                      ? 'border-[#f5b841]/60 bg-[#17233a] text-[#fcd37d]'
                      : sseStatus === 'closed'
                        ? 'border-[#f4516c]/60 bg-[#1a1220] text-[#fda4af]'
                        : 'archival-rule text-[#64748b]'
                }`}
              >
                <Radio className="h-2.5 w-2.5" aria-hidden="true" />
                {sseStatus}
              </span>
            )}
            {phaseMeta && (
              <span className={`inline-flex border px-2 py-0.5 font-mono text-[11px] uppercase tracking-wider ${phaseMeta.style}`}>
                {phaseMeta.label}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close co-op room"
            className="shrink-0 p-1.5 text-[#a3b3c9] hover:text-[#f1f5f9] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {notice && (
          <p role="status" className="mt-4 border border-[#f5b841]/40 bg-[#17233a] px-3 py-2 text-xs text-[#fef3c7]">
            {notice}
          </p>
        )}
        {error && (
          <p role="alert" className="mt-4 border border-[#f4516c]/60 bg-[#1a1220] px-3 py-2 text-xs text-[#fda4af]">
            {error}
          </p>
        )}

        {!room ? (
          <div className="mt-5 space-y-6 text-sm">
            <div>
              <label htmlFor="coop-name" className="block font-mono text-[11px] uppercase tracking-[0.14em] text-[#f5b841]">
                Display Name in Room
              </label>
              <input
                id="coop-name"
                type="text"
                maxLength={40}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Lead Investigator"
                className="mt-1.5 min-h-[44px] w-full border archival-rule bg-[#060a12] px-3 py-2.5 text-sm text-[#f1f5f9] placeholder:text-[#64748b] focus:border-[#f5b841] focus:outline-none"
              />
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              <div className="border archival-rule bg-[#181512] p-4 space-y-3">
                <p className="font-serif text-xl text-[#f1f5f9]">Host Private Room</p>
                <p className="text-xs leading-relaxed text-[#a3b3c9]">
                  {sessionId && caseNumber
                    ? `Generate a secure 6-character code for Case ${caseNumber} (up to 4 investigators).`
                    : 'Open any case first to host a private room bound to that dossier.'}
                </p>
                <button
                  type="button"
                  disabled={busy || !sessionId}
                  onClick={() => void handleCreate()}
                  className="min-h-[44px] w-full bg-[#e63956] px-4 py-2.5 text-xs font-medium uppercase tracking-wider text-[#f1f5f9] hover:bg-[#f4516c] disabled:opacity-45 cursor-pointer"
                >
                  {busy ? 'Creating…' : 'Create Private Room'}
                </button>
              </div>

              <form onSubmit={handleJoin} className="border archival-rule bg-[#181512] p-4 space-y-3">
                <p className="font-serif text-xl text-[#f1f5f9]">Join by Code</p>
                <input
                  type="text"
                  maxLength={6}
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z2-9]/g, ''))}
                  placeholder="ABC234"
                  aria-label="Room code"
                  className="min-h-[44px] w-full border archival-rule bg-[#060a12] px-3 py-2 font-mono text-sm uppercase tracking-[0.15em] text-[#fcd37d] placeholder:text-[#64748b] focus:border-[#f5b841] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={busy || joinCode.trim().length !== 6}
                  className="min-h-[44px] w-full border border-[#f5b841]/60 bg-[#17233a] px-4 py-2.5 text-xs font-medium uppercase tracking-wider text-[#fcd37d] hover:bg-[#f5b841]/15 disabled:opacity-45 cursor-pointer"
                >
                  {busy ? 'Joining…' : 'Join Room'}
                </button>
              </form>
            </div>
            <p className="text-[11px] leading-relaxed text-[#64748b]">
              Real-time updates stream over Server-Sent Events backed by a durable database outbox with monotonic event replay (<code className="font-mono text-[#94a3b8]">Last-Event-ID</code>). Protected by strict membership checks, a 4-player cap, and optimistic concurrency versioning.
            </p>
          </div>
        ) : (
          <div className="mt-5 space-y-5">
            {/* Header code, invite & host controls */}
            <div className="flex flex-wrap items-center justify-between gap-3 border archival-rule bg-[#181512] p-4">
              <div>
                <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#64748b]">
                  Case {room.caseNumber} · v{room.version} · {room.inspectedEvidenceIds.length} exhibits logged
                  {lastSyncedAt ? ` · Synced ${lastSyncedAt}` : ''}
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <span className="font-mono text-2xl font-semibold tracking-[0.15em] text-[#fcd37d]">
                    {room.roomCode}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    className="inline-flex min-h-[32px] items-center gap-1 border archival-rule bg-[#0a101d] px-2.5 py-1 text-[11px] text-[#e2e8f0] hover:border-[#f5b841] cursor-pointer"
                  >
                    {copiedCode ? <Check className="h-3 w-3 text-[#5eead4]" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedCode ? 'Copied' : 'Copy Code'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyInviteLink}
                    className="inline-flex min-h-[32px] items-center gap-1 border archival-rule bg-[#0a101d] px-2.5 py-1 text-[11px] text-[#fcd37d] hover:border-[#f5b841] cursor-pointer"
                  >
                    {copiedLink ? <Check className="h-3 w-3 text-[#5eead4]" /> : <Link2 className="h-3 w-3" />}
                    <span>{copiedLink ? 'Link Copied' : 'Invite Link'}</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleManualRefresh()}
                  disabled={refreshing}
                  aria-label="Refresh room state"
                  className="inline-flex min-h-[36px] items-center gap-1 border archival-rule px-2.5 py-1.5 text-xs text-[#a3b3c9] hover:border-[#f5b841]/60 hover:text-[#f1f5f9] cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
                </button>
                {room.isHost && !isClosed && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmClose((prev) => !prev)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 border border-[#f4516c]/60 bg-[#1a1220] px-3 py-1.5 text-xs text-[#fda4af] hover:bg-[#33191e] cursor-pointer"
                  >
                    <ShieldX className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Close Room</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleLeave()}
                  className="inline-flex min-h-[36px] items-center gap-1.5 border archival-rule px-3 py-1.5 text-xs text-[#a3b3c9] hover:text-[#f1f5f9] cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Leave</span>
                </button>
              </div>
            </div>

            {confirmClose && room.isHost && !isClosed && (
              <div className="flex flex-wrap items-center justify-between gap-3 border border-[#f4516c]/70 bg-[#241316] p-3 text-xs text-[#fecdd3]">
                <span>Close this room for all investigators? Members can no longer sync or ask witnesses.</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmClose(false)}
                    className="border archival-rule px-3 py-1 text-[#a3b3c9] hover:text-[#f1f5f9] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleCloseRoom()}
                    className="bg-[#e63956] px-3 py-1 font-medium text-[#f1f5f9] hover:bg-[#f4516c] cursor-pointer"
                  >
                    Confirm Close
                  </button>
                </div>
              </div>
            )}

            {/* Post-accusation summary (zero lieLedger leak) */}
            {room.accusationSummary && (
              <div className="border border-[#f5b841]/50 bg-[#1d1811] px-4 py-3 text-xs">
                <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#f5b841]">
                  Authoritative Case Verdict
                </p>
                <p className="mt-1 text-[#f1f5f9]">
                  Score: <span className="font-mono text-[#fcd37d]">{room.accusationSummary.totalScore}/{room.accusationSummary.maxPossibleScore}</span> ·{' '}
                  Lies Exposed: <span className="font-mono text-[#fcd37d]">{room.accusationSummary.liesIdentified}/{room.accusationSummary.totalLies}</span> ·{' '}
                  Rank: <span className="font-serif italic text-[#fef3c7]">{room.accusationSummary.rankTitle}</span>
                </p>
              </div>
            )}

            {/* Members */}
            <div className="flex flex-wrap gap-2 text-xs">
              {room.members.map((m, i) => (
                <span
                  key={`${m.displayName}-${i}`}
                  className="inline-flex items-center gap-2 border archival-rule bg-[#17233a] px-2.5 py-1"
                >
                  <span
                    className={`h-2 w-2 rounded-full ${m.connected && !isClosed ? 'bg-[#6fb596]' : 'bg-[#64748b]'}`}
                    aria-hidden="true"
                  />
                  <span className="text-[#f1f5f9]">{m.displayName}</span>
                  <span className="font-mono text-[11px] uppercase text-[#64748b]">
                    {m.role}{m.isYou ? ' · you' : ''}
                  </span>
                </span>
              ))}
              <span className="inline-flex items-center border archival-rule bg-[#0a101d] px-2.5 py-1 font-mono text-[11px] text-[#64748b]">
                {room.members.length}/4 slots
              </span>
            </div>

            {/* Shared flags & rationales */}
            <div className="space-y-2">
              <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#f5b841]">
                Shared Suspected Lies ({room.sharedFlags.length}/3)
              </p>
              <div className="flex flex-wrap gap-1.5">
                {STATEMENTS.map((stmtId) => {
                  const active = room.sharedFlags.includes(stmtId);
                  const pinnedEvidence = room.sharedRationales[stmtId];
                  return (
                    <button
                      key={stmtId}
                      type="button"
                      disabled={busy || isClosed}
                      onClick={() => handleToggleSharedFlag(stmtId)}
                      className={`inline-flex items-center gap-1.5 border px-3 py-1.5 font-mono text-xs cursor-pointer disabled:opacity-50 ${
                        active
                          ? 'border-[#f4516c] bg-[#e63956] text-[#f1f5f9]'
                          : 'archival-rule bg-[#181512] text-[#a3b3c9] hover:border-[#f5b841]/60'
                      }`}
                    >
                      <Flag className="h-3 w-3" aria-hidden="true" />
                      <span>{stmtId}</span>
                      {pinnedEvidence && (
                        <span className="text-[11px] text-[#fcd37d]">· {pinnedEvidence}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Shared discoveries */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#f5b841]">
                  Shared Discoveries ({room.sharedDiscoveries.length})
                </p>
                {evidence.length > 0 && !isClosed && (
                  <div className="flex items-center gap-1.5">
                    <select
                      value={shareEvidenceId}
                      onChange={(e) => setShareEvidenceId(e.target.value)}
                      aria-label="Choose exhibit to share"
                      className="max-w-[190px] border archival-rule bg-[#060a12] px-2 py-1 text-[11px] text-[#e2e8f0]"
                    >
                      {evidence.map((ev) => (
                        <option key={ev.id} value={ev.id}>
                          {ev.catalogCode} — {ev.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={busy || !shareEvidenceId}
                      onClick={handleShareExhibit}
                      className="inline-flex items-center gap-1 border border-[#f5b841]/50 bg-[#17233a] px-2.5 py-1 text-[11px] uppercase tracking-wider text-[#fcd37d] hover:bg-[#f5b841]/15 disabled:opacity-45 cursor-pointer"
                    >
                      <Share2 className="h-3 w-3" aria-hidden="true" />
                      <span>Share</span>
                    </button>
                  </div>
                )}
              </div>
              {room.sharedDiscoveries.length === 0 ? (
                <p className="border archival-rule bg-[#0a101d] px-3 py-2 text-xs text-[#7a7164]">
                  No exhibits or leads pinned yet. Share an exhibit above to highlight it for your team.
                </p>
              ) : (
                <ul className="max-h-28 overflow-y-auto divide-y archival-rule border archival-rule bg-[#0a101d] text-xs">
                  {room.sharedDiscoveries.map((d) => (
                    <li key={`${d.kind}-${d.id}`} className="flex items-center justify-between gap-2 px-3 py-2">
                      <span className="truncate text-[#e2e8f0]">{d.label}</span>
                      <span className="shrink-0 font-mono text-[11px] uppercase text-[#64748b]">
                        {d.sharedBy}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Shared deduction notes */}
            <div className="space-y-2">
              <label htmlFor="coop-notes" className="block font-mono text-[11px] uppercase tracking-[0.14em] text-[#f5b841]">
                Shared Case Notes
              </label>
              <textarea
                id="coop-notes"
                rows={3}
                value={notesDraft}
                disabled={isClosed}
                onChange={(e) => setNotesDraft(e.target.value)}
                maxLength={1200}
                placeholder="Share contradictions, timestamps, and deduction theories…"
                className="w-full border archival-rule bg-[#060a12] p-3 text-xs text-[#f1f5f9] placeholder:text-[#64748b] focus:border-[#f5b841] disabled:opacity-55"
              />
              {!isClosed && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSync({ sharedNotes: notesDraft })}
                  className="inline-flex min-h-[36px] items-center gap-1.5 border border-[#f5b841]/55 bg-[#17233a] px-3.5 py-1.5 text-xs text-[#fcd37d] hover:bg-[#f5b841]/15 disabled:opacity-45 cursor-pointer"
                >
                  {busy && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
                  <span>Sync Notes</span>
                </button>
              )}
            </div>

            {/* Collaborative interrogation */}
            {witnesses.length > 0 && (
              <form onSubmit={handleAsk} className="space-y-2 border-t archival-rule pt-4">
                <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#f5b841]">
                  Collaborative Witness Inquiry
                </p>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <select
                    value={selectedWitnessId}
                    disabled={isClosed}
                    onChange={(e) => setSelectedWitnessId(e.target.value)}
                    aria-label="Select witness"
                    className="min-h-[40px] border archival-rule bg-[#060a12] px-3 py-2 text-xs text-[#f1f5f9] disabled:opacity-55"
                  >
                    {witnesses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={askText}
                    disabled={isClosed}
                    onChange={(e) => setAskText(e.target.value)}
                    placeholder="Ask together in this room…"
                    className="min-h-[40px] flex-1 border archival-rule bg-[#060a12] px-3 py-2 text-xs text-[#f1f5f9] placeholder:text-[#64748b] disabled:opacity-55"
                  />
                  <button
                    type="submit"
                    disabled={busy || isClosed || askText.trim().length < 3}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 bg-[#e63956] px-4 py-2 text-xs text-[#f1f5f9] hover:bg-[#f4516c] disabled:opacity-45 cursor-pointer"
                  >
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Ask</span>
                  </button>
                </div>
                {room.recentTranscript.length > 0 && (
                  <ul className="mt-2 max-h-36 overflow-y-auto space-y-1.5 border archival-rule bg-[#0a101d] p-3 text-xs">
                    {room.recentTranscript.slice(-8).map((m) => {
                      const speakerLabel =
                        m.sender === 'detective'
                          ? 'Team:'
                          : `${witnesses.find((w) => w.id === m.witnessId)?.name ?? m.witnessId}:`;
                      return (
                        <li key={m.id}>
                          <span className="font-mono text-[#f5b841] mr-1.5">{speakerLabel}</span>
                          <span className="text-[#f1f5f9]">{m.text}</span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </form>
            )}

            {/* Integrated Room Chat */}
            <section className="space-y-2 border-t archival-rule pt-4" aria-label="Room chat">
              <div className="flex items-center justify-between gap-2">
                <p className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.14em] text-[#f5b841]">
                  <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Room Chat ({chatMessages.length})</span>
                </p>
                <span className="font-mono text-[11px] uppercase tracking-wider text-[#7c7264]">
                  Last 200 messages · Room members only
                </span>
              </div>
              <div className="max-h-44 overflow-y-auto space-y-2 border archival-rule bg-[#0a101d] p-3">
                {chatMessages.length === 0 ? (
                  <p className="text-xs text-[#7a7164]">Coordinate clues and theories with your room here.</p>
                ) : (
                  chatMessages.map((m) => (
                    <div key={m.messageId} className="flex items-start gap-2 text-xs">
                      <PlayerAvatar
                        displayName={m.senderDisplayName}
                        username={m.senderUsername}
                        photoUrl={m.senderPhotoUrl}
                        size="xs"
                      />
                      <div className="min-w-0 flex-1">
                        <span className="font-medium text-[#fcd37d]">{m.senderDisplayName}</span>
                        {m.senderUsername && (
                          <span className="ml-1 font-mono text-[11px] text-[#7c7264]">@{m.senderUsername}</span>
                        )}
                        <span className="ml-1.5 font-mono text-[11px] text-[#6b6358]">
                          {new Date(m.createdAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
                        </span>
                        <p className="text-[#e2e8f0] whitespace-pre-wrap break-words">{m.body}</p>
                      </div>
                    </div>
                  ))
                )}
                <div ref={chatBottomRef} />
              </div>
              <form onSubmit={handleSendChat} className="flex gap-2">
                <input
                  type="text"
                  maxLength={500}
                  value={chatDraft}
                  disabled={isClosed || chatSending}
                  onChange={(e) => setChatDraft(e.target.value)}
                  placeholder={isClosed ? 'Room closed' : 'Message teammates in this room…'}
                  className="min-h-[38px] flex-1 border archival-rule bg-[#060a12] px-3 py-1.5 text-xs text-[#f1f5f9] placeholder:text-[#64748b] disabled:opacity-55"
                />
                <button
                  type="submit"
                  disabled={isClosed || chatSending || !chatDraft.trim()}
                  className="inline-flex min-h-[38px] items-center gap-1 bg-[#e63956] px-3.5 text-xs text-[#f1f5f9] hover:bg-[#f4516c] disabled:opacity-45 cursor-pointer"
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Send</span>
                </button>
              </form>
            </section>

            {/* Invite Accepted Friends */}
            {isAuthenticated && friends.length > 0 && !isClosed && (
              <section className="space-y-2 border-t archival-rule pt-4">
                <p className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.14em] text-[#f5b841]">
                  <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Invite Friends</span>
                </p>
                <div className="flex flex-wrap gap-2">
                  {friends.slice(0, 8).map((f) => (
                    <button
                      key={f.accountId}
                      type="button"
                      disabled={inviteBusyId === f.accountId}
                      onClick={() => void handleInviteFriend(f)}
                      className="inline-flex items-center gap-1.5 rounded-sm border archival-rule bg-[#10192b] px-2.5 py-1.5 text-xs text-[#e2e8f0] hover:border-[#f5b841]/65 disabled:opacity-50 cursor-pointer"
                    >
                      <PlayerAvatar displayName={f.displayName} username={f.username} photoUrl={f.photoUrl} size="xs" />
                      <span>{f.displayName}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
