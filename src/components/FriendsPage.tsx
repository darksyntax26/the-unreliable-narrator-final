import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Ban,
  Check,
  Loader2,
  MessageSquare,
  Search,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { ApiClientError } from '../lib/api';
import {
  socialApi,
  type BlockedUserRecord,
  type FriendRequestRecord,
  type PublicPlayerCard,
} from '../lib/socialApi';
import { PlayerAvatar } from './PlayerAvatar';

interface FriendsPageProps {
  onOpenProfile: (identifier: string) => void;
  onStartChat: (friendAccountId: string) => void;
  onSummaryChange?: () => void;
}

export function FriendsPage({ onOpenProfile, onStartChat, onSummaryChange }: FriendsPageProps) {
  const [tab, setTab] = useState<'friends' | 'requests' | 'find' | 'blocked'>('friends');
  const [friends, setFriends] = useState<PublicPlayerCard[]>([]);
  const [incoming, setIncoming] = useState<FriendRequestRecord[]>([]);
  const [outgoing, setOutgoing] = useState<FriendRequestRecord[]>([]);
  const [blocked, setBlocked] = useState<BlockedUserRecord[]>([]);
  const [friendFilter, setFriendFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PublicPlayerCard[]>([]);
  const [searching, setSearching] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<PublicPlayerCard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAll = useCallback(async (filter = friendFilter) => {
    setLoading(true);
    setError(null);
    try {
      const res = await socialApi.getFriends(filter || undefined);
      setFriends(res.friends);
      setIncoming(res.incoming);
      setOutgoing(res.outgoing);
      setBlocked(res.blocked);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load friends.');
    } finally {
      setLoading(false);
    }
  }, [friendFilter]);

  useEffect(() => {
    void loadAll('');
  }, []);

  const handleSearch = async (e: FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      return;
    }
    setSearching(true);
    setError(null);
    try {
      const res = await socialApi.searchPlayers(q);
      setSearchResults(res.players);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Player search failed.');
    } finally {
      setSearching(false);
    }
  };

  const handleSendRequest = async (target: PublicPlayerCard) => {
    setBusyId(target.accountId);
    setError(null);
    setNotice(null);
    try {
      await socialApi.sendFriendRequest(target.accountId);
      setNotice(`Friend request sent to ${target.displayName}.`);
      setSearchResults((prev) =>
        prev.map((p) => (p.accountId === target.accountId ? { ...p, requestState: 'outgoing' } : p)),
      );
      await loadAll();
      onSummaryChange?.();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not send friend request.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRespond = async (reqId: string, action: 'accept' | 'reject' | 'cancel') => {
    setBusyId(reqId);
    setError(null);
    setNotice(null);
    try {
      await socialApi.respondFriendRequest(reqId, action);
      setNotice(
        action === 'accept'
          ? 'Friend request accepted.'
          : action === 'reject'
            ? 'Friend request declined.'
            : 'Outgoing request cancelled.',
      );
      await loadAll();
      onSummaryChange?.();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Action failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRemoveFriend = async () => {
    if (!confirmRemove) return;
    setBusyId(confirmRemove.accountId);
    setError(null);
    try {
      await socialApi.removeFriend(confirmRemove.accountId);
      setNotice(`Removed ${confirmRemove.displayName} from your friends.`);
      setConfirmRemove(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not remove friend.');
    } finally {
      setBusyId(null);
    }
  };

  const handleBlock = async (player: PublicPlayerCard) => {
    setBusyId(player.accountId);
    setError(null);
    try {
      await socialApi.blockUser(player.accountId);
      setNotice(`Blocked ${player.displayName}.`);
      setSearchResults((prev) => prev.filter((p) => p.accountId !== player.accountId));
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not block player.');
    } finally {
      setBusyId(null);
    }
  };

  const handleUnblock = async (user: BlockedUserRecord) => {
    setBusyId(user.accountId);
    setError(null);
    try {
      await socialApi.unblockUser(user.accountId);
      setNotice(`Unblocked ${user.displayName}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not unblock player.');
    } finally {
      setBusyId(null);
    }
  };

  const filteredFriends = friends.filter((f) => {
    const q = friendFilter.trim().toLowerCase().replace(/^@/, '');
    if (!q) return true;
    return (
      f.displayName.toLowerCase().includes(q) ||
      (f.username ?? '').toLowerCase().includes(q)
    );
  });

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="border-b archival-rule pb-5">
        <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-[#f5b841]">
          Investigator Network
        </p>
        <h1 className="mt-1 font-serif text-3xl sm:text-4xl font-semibold text-[#f1f5f9]">
          Friends
        </h1>
        <p className="mt-1 text-sm text-[#94a3b8]">
          Connect by username to collaborate on cases, message privately, and invite teammates into co-op rooms.
        </p>
      </div>

      {error && (
        <div className="mt-4 border border-[#f4516c]/60 bg-[#1a1220] px-4 py-2.5 text-xs text-[#fda4af]">
          {error}
        </div>
      )}
      {notice && (
        <div className="mt-4 border border-[#2dd4bf]/60 bg-[#0e2427] px-4 py-2.5 text-xs text-[#5eead4]">
          {notice}
        </div>
      )}

      {/* Tabs */}
      <div className="mt-6 flex flex-wrap gap-2 border-b archival-rule pb-3">
        {(
          [
            { id: 'friends', label: `Friends (${friends.length})` },
            { id: 'requests', label: `Requests (${incoming.length + outgoing.length})` },
            { id: 'find', label: 'Find Players' },
            { id: 'blocked', label: `Blocked (${blocked.length})` },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`rounded-sm border px-3.5 py-2 text-xs font-medium uppercase tracking-wider cursor-pointer ${
              tab === t.id
                ? 'border-[#f5b841] bg-[#1f2f4c] text-[#fcd37d]'
                : 'archival-rule bg-[#10192b] text-[#a3b3c9] hover:text-[#f1f5f9]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {tab === 'friends' && (
        <section className="mt-6 space-y-4">
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#64748b]" />
            <input
              type="text"
              value={friendFilter}
              onChange={(e) => setFriendFilter(e.target.value)}
              placeholder="Filter friends by name or @username…"
              className="w-full rounded-sm border archival-rule bg-[#10192b] py-2 pl-9 pr-3 text-sm text-[#f1f5f9] placeholder:text-[#6b6358]"
            />
          </div>

          {loading ? (
            <div className="flex items-center gap-2 py-12 text-sm text-[#94a3b8]">
              <Loader2 className="h-4 w-4 animate-spin text-[#f5b841]" /> Loading friends…
            </div>
          ) : filteredFriends.length === 0 ? (
            <div className="border archival-rule bg-[#10192b] px-6 py-14 text-center">
              <Users className="mx-auto h-8 w-8 text-[#5d5345]" />
              <p className="mt-3 font-serif text-xl text-[#e2e8f0]">No Friends Yet</p>
              <p className="mt-1 text-sm text-[#64748b]">Use Find Players to search by username and send a request.</p>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {filteredFriends.map((f) => (
                <div key={f.accountId} className="flex items-center justify-between gap-3 border archival-rule bg-[#10192b] p-4">
                  <button
                    type="button"
                    onClick={() => onOpenProfile(f.username || f.accountId)}
                    className="flex min-w-0 items-center gap-3 text-left cursor-pointer"
                  >
                    <PlayerAvatar
                      displayName={f.displayName}
                      username={f.username}
                      photoUrl={f.photoUrl}
                      online={f.online}
                      size="md"
                    />
                    <div className="min-w-0">
                      <p className="truncate font-serif text-lg text-[#f1f5f9] hover:text-[#fcd37d]">
                        {f.displayName}
                      </p>
                      <p className="truncate text-xs text-[#64748b]">
                        {f.username ? `@${f.username} · ` : ''}Lv. {f.level}
                        {f.online === true ? ' · Online' : f.online === false ? ' · Offline' : ''}
                      </p>
                    </div>
                  </button>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onStartChat(f.accountId)}
                      aria-label={`Message ${f.displayName}`}
                      title="Send Private Message"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-sm border archival-rule bg-[#17233a] text-[#fcd37d] hover:border-[#f5b841]/65 cursor-pointer"
                    >
                      <MessageSquare className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmRemove(f)}
                      aria-label={`Remove ${f.displayName}`}
                      title="Remove Friend"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-sm border archival-rule bg-[#17233a] text-[#94a3b8] hover:border-[#f4516c]/70 hover:text-[#fda4af] cursor-pointer"
                    >
                      <UserMinus className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === 'requests' && (
        <section className="mt-6 space-y-6">
          <div>
            <h2 className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#f5b841]">
              Incoming Requests ({incoming.length})
            </h2>
            {incoming.length === 0 ? (
              <p className="mt-2 text-sm text-[#64748b]">No incoming friend requests.</p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {incoming.map((req) => (
                  <div key={req.id} className="flex flex-wrap items-center justify-between gap-3 border archival-rule bg-[#10192b] p-4">
                    <button
                      type="button"
                      onClick={() => onOpenProfile(req.player.username || req.player.accountId)}
                      className="flex items-center gap-3 text-left cursor-pointer"
                    >
                      <PlayerAvatar displayName={req.player.displayName} username={req.player.username} photoUrl={req.player.photoUrl} size="md" />
                      <div>
                        <p className="font-serif text-lg text-[#f1f5f9]">{req.player.displayName}</p>
                        <p className="text-xs text-[#64748b]">
                          {req.player.username ? `@${req.player.username} · ` : ''}Lv. {req.player.level}
                        </p>
                      </div>
                    </button>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => void handleRespond(req.id, 'accept')}
                        className="inline-flex items-center gap-1 rounded-sm bg-[#274b3b] px-3 py-2 text-xs font-medium text-[#d7f3e5] hover:bg-[#315d49] cursor-pointer"
                      >
                        <Check className="h-3.5 w-3.5" /> Accept
                      </button>
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => void handleRespond(req.id, 'reject')}
                        className="inline-flex items-center gap-1 rounded-sm border archival-rule bg-[#1b1514] px-3 py-2 text-xs text-[#fda4af] hover:border-[#f4516c] cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" /> Decline
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <h2 className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#94a3b8]">
              Outgoing Requests ({outgoing.length})
            </h2>
            {outgoing.length === 0 ? (
              <p className="mt-2 text-sm text-[#64748b]">No pending outgoing requests.</p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {outgoing.map((req) => (
                  <div key={req.id} className="flex flex-wrap items-center justify-between gap-3 border archival-rule bg-[#10192b] p-4">
                    <div className="flex items-center gap-3">
                      <PlayerAvatar displayName={req.player.displayName} username={req.player.username} photoUrl={req.player.photoUrl} size="md" />
                      <div>
                        <p className="font-serif text-lg text-[#f1f5f9]">{req.player.displayName}</p>
                        <p className="text-xs text-[#64748b]">Pending response</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busyId === req.id}
                      onClick={() => void handleRespond(req.id, 'cancel')}
                      className="rounded-sm border archival-rule px-3 py-2 text-xs text-[#a3b3c9] hover:text-[#f1f5f9] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {tab === 'find' && (
        <section className="mt-6 space-y-4">
          <form onSubmit={handleSearch} className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#64748b]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search exact or partial username…"
                className="w-full rounded-sm border archival-rule bg-[#10192b] py-2 pl-9 pr-3 text-sm text-[#f1f5f9] placeholder:text-[#6b6358]"
              />
            </div>
            <button
              type="submit"
              disabled={searching}
              className="inline-flex items-center gap-1.5 rounded-sm bg-[#e63956] px-5 py-2 text-xs font-medium uppercase tracking-wider text-[#f1f5f9] hover:bg-[#f4516c] cursor-pointer"
            >
              {searching && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Search</span>
            </button>
          </form>

          {searchResults.length > 0 ? (
            <div className="space-y-2.5">
              {searchResults.map((p) => (
                <div key={p.accountId} className="flex flex-wrap items-center justify-between gap-3 border archival-rule bg-[#10192b] p-4">
                  <button
                    type="button"
                    onClick={() => onOpenProfile(p.username || p.accountId)}
                    className="flex items-center gap-3 text-left cursor-pointer"
                  >
                    <PlayerAvatar displayName={p.displayName} username={p.username} photoUrl={p.photoUrl} size="md" />
                    <div>
                      <p className="font-serif text-lg text-[#f1f5f9] hover:text-[#fcd37d]">{p.displayName}</p>
                      <p className="text-xs text-[#64748b]">
                        {p.username ? `@${p.username} · ` : ''}Lv. {p.level} {p.careerTitle}
                      </p>
                    </div>
                  </button>
                  <div className="flex items-center gap-2">
                    {p.isFriend ? (
                      <button
                        type="button"
                        onClick={() => onStartChat(p.accountId)}
                        className="inline-flex items-center gap-1.5 rounded-sm border border-[#f5b841]/50 bg-[#201912] px-3 py-2 text-xs text-[#fcd37d] cursor-pointer"
                      >
                        <MessageSquare className="h-3.5 w-3.5" /> Message
                      </button>
                    ) : p.requestState === 'outgoing' ? (
                      <span className="border archival-rule px-3 py-2 font-mono text-[11px] uppercase tracking-wider text-[#94a3b8]">
                        Pending
                      </span>
                    ) : p.requestState === 'incoming' && p.pendingRequestId ? (
                      <button
                        type="button"
                        onClick={() => void handleRespond(p.pendingRequestId!, 'accept')}
                        className="inline-flex items-center gap-1 rounded-sm bg-[#274b3b] px-3 py-2 text-xs text-[#d7f3e5] cursor-pointer"
                      >
                        <Check className="h-3.5 w-3.5" /> Accept
                      </button>
                    ) : p.requestState === 'blocked' ? (
                      <span className="text-xs text-[#64748b]">Unavailable</span>
                    ) : (
                      <button
                        type="button"
                        disabled={busyId === p.accountId}
                        onClick={() => void handleSendRequest(p)}
                        className="inline-flex items-center gap-1.5 rounded-sm bg-[#e63956] px-3 py-2 text-xs font-medium text-[#f1f5f9] hover:bg-[#f4516c] cursor-pointer"
                      >
                        <UserPlus className="h-3.5 w-3.5" /> Add Friend
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busyId === p.accountId}
                      onClick={() => void handleBlock(p)}
                      aria-label={`Block ${p.displayName}`}
                      title="Block player"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-sm border archival-rule text-[#64748b] hover:border-[#f4516c] hover:text-[#fda4af] cursor-pointer"
                    >
                      <Ban className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-[#64748b]">
              Emails and private account fields are never searchable or exposed.
            </p>
          )}
        </section>
      )}

      {tab === 'blocked' && (
        <section className="mt-6 space-y-2.5">
          {blocked.length === 0 ? (
            <p className="text-sm text-[#64748b]">You have not blocked any players.</p>
          ) : (
            blocked.map((b) => (
              <div key={b.accountId} className="flex items-center justify-between gap-3 border archival-rule bg-[#10192b] p-4">
                <div className="flex items-center gap-3">
                  <PlayerAvatar displayName={b.displayName} username={b.username} photoUrl={b.photoUrl} size="sm" />
                  <div>
                    <p className="text-sm font-medium text-[#f1f5f9]">{b.displayName}</p>
                    <p className="text-xs text-[#64748b]">{b.username ? `@${b.username}` : 'Blocked'}</p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busyId === b.accountId}
                  onClick={() => void handleUnblock(b)}
                  className="rounded-sm border archival-rule px-3 py-1.5 text-xs text-[#fcd37d] hover:border-[#f5b841] cursor-pointer"
                >
                  Unblock
                </button>
              </div>
            ))
          )}
        </section>
      )}

      {/* Confirm Remove Modal */}
      {confirmRemove && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-[#060a12]/85 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm border archival-rule bg-[#10192b] p-6">
            <h2 className="font-serif text-xl text-[#f1f5f9]">Remove Friend?</h2>
            <p className="mt-2 text-sm text-[#94a3b8]">
              Remove <strong className="text-[#f1f5f9]">{confirmRemove.displayName}</strong> from your friends list? You will need to send a new request to message privately again.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmRemove(null)}
                className="rounded-sm border archival-rule px-4 py-2 text-xs text-[#a3b3c9] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyId === confirmRemove.accountId}
                onClick={() => void handleRemoveFriend()}
                className="rounded-sm bg-[#e63956] px-4 py-2 text-xs font-medium text-[#f1f5f9] hover:bg-[#f4516c] cursor-pointer"
              >
                Remove Friend
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
