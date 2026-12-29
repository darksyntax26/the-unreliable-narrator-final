import { useCallback, useEffect, useState } from 'react';
import {
  Award,
  Ban,
  Check,
  Flag,
  Loader2,
  Lock,
  MessageSquare,
  Shield,
  Trophy,
  UserPlus,
  Users,
} from 'lucide-react';
import { ApiClientError } from '../lib/api';
import { socialApi, type PublicProfileDetail } from '../lib/socialApi';
import { PlayerAvatar } from './PlayerAvatar';
import { ReportModal } from './ReportModal';

interface PublicProfilePageProps {
  identifier: string;
  isAuthenticated: boolean;
  onStartChat: (accountId: string) => void;
  onRequireLogin: () => void;
  onBack: () => void;
}

export function PublicProfilePage({
  identifier,
  isAuthenticated,
  onStartChat,
  onRequireLogin,
  onBack,
}: PublicProfilePageProps) {
  const [profile, setProfile] = useState<PublicProfileDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reportOpen, setReportOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await socialApi.getPublicProfile(identifier);
      setProfile(res.profile);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load player profile.');
    } finally {
      setLoading(false);
    }
  }, [identifier]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAddFriend = async () => {
    if (!isAuthenticated) return onRequireLogin();
    if (!profile) return;
    setBusy(true);
    setError(null);
    try {
      await socialApi.sendFriendRequest(profile.accountId);
      setNotice('Friend request sent.');
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to send friend request.');
    } finally {
      setBusy(false);
    }
  };

  const handleAccept = async () => {
    if (!profile?.pendingRequestId) return;
    setBusy(true);
    try {
      await socialApi.respondFriendRequest(profile.pendingRequestId, 'accept');
      setNotice('Friend request accepted.');
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to accept request.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleBlock = async () => {
    if (!isAuthenticated) return onRequireLogin();
    if (!profile) return;
    setBusy(true);
    try {
      if (profile.isBlocked) {
        await socialApi.unblockUser(profile.accountId);
        setNotice('Player unblocked.');
      } else {
        await socialApi.blockUser(profile.accountId);
        setNotice('Player blocked.');
      }
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <main className="mx-auto flex max-w-4xl items-center justify-center gap-2 px-4 py-20 text-sm text-[#94a3b8]">
        <Loader2 className="h-5 w-5 animate-spin text-[#f5b841]" /> Loading investigator dossier…
      </main>
    );
  }

  if (error && !profile) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-16 text-center">
        <p className="font-serif text-2xl text-[#f1f5f9]">Profile Unavailable</p>
        <p className="mt-2 text-sm text-[#94a3b8]">{error}</p>
        <button
          type="button"
          onClick={onBack}
          className="mt-6 rounded-sm border archival-rule px-5 py-2 text-xs text-[#fcd37d] cursor-pointer"
        >
          Go Back
        </button>
      </main>
    );
  }

  if (!profile) return null;

  return (
    <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
      <button
        type="button"
        onClick={onBack}
        className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#94a3b8] hover:text-[#fcd37d] cursor-pointer"
      >
        ← Back
      </button>

      {error && (
        <div className="mt-4 border border-[#f4516c]/60 bg-[#1a1220] px-4 py-2 text-xs text-[#fda4af]">{error}</div>
      )}
      {notice && (
        <div className="mt-4 border border-[#2dd4bf]/60 bg-[#0e2427] px-4 py-2 text-xs text-[#5eead4]">{notice}</div>
      )}

      {/* Profile Header */}
      <section className="mt-4 flex flex-wrap items-center justify-between gap-5 border archival-rule bg-[#10192b] p-6">
        <div className="flex items-center gap-4">
          <PlayerAvatar
            displayName={profile.displayName}
            username={profile.username}
            photoUrl={profile.photoUrl}
            online={profile.online}
            size="lg"
          />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-serif text-3xl font-semibold text-[#f1f5f9]">{profile.displayName}</h1>
              {profile.role === 'admin' && (
                <span className="inline-flex items-center gap-1 rounded-sm border border-[#f5b841]/55 bg-[#1f2f4c] px-2 py-0.5 font-mono text-[11px] uppercase tracking-wider text-[#fcd37d]">
                  <Shield className="h-3 w-3" /> Moderator
                </span>
              )}
            </div>
            <p className="mt-0.5 text-sm text-[#94a3b8]">
              {profile.username ? `@${profile.username} · ` : ''}
              Joined {new Date(profile.joinedAt).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}
              {profile.online === true ? ' · Online now' : profile.online === false ? ' · Offline' : ''}
            </p>
          </div>
        </div>

        {!profile.isSelf && (
          <div className="flex flex-wrap items-center gap-2">
            {profile.isFriend ? (
              <button
                type="button"
                onClick={() => onStartChat(profile.accountId)}
                className="inline-flex items-center gap-1.5 rounded-sm bg-[#e63956] px-4 py-2 text-xs font-medium text-[#f1f5f9] hover:bg-[#f4516c] cursor-pointer"
              >
                <MessageSquare className="h-3.5 w-3.5" /> Message
              </button>
            ) : profile.requestState === 'incoming' ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleAccept()}
                className="inline-flex items-center gap-1.5 rounded-sm bg-[#274b3b] px-4 py-2 text-xs font-medium text-[#d7f3e5] cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" /> Accept Request
              </button>
            ) : profile.requestState === 'outgoing' ? (
              <span className="rounded-sm border archival-rule px-4 py-2 font-mono text-[11px] uppercase tracking-wider text-[#94a3b8]">
                Request Pending
              </span>
            ) : !profile.isBlocked && !profile.isBlockedByTarget ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleAddFriend()}
                className="inline-flex items-center gap-1.5 rounded-sm bg-[#e63956] px-4 py-2 text-xs font-medium text-[#f1f5f9] hover:bg-[#f4516c] cursor-pointer"
              >
                <UserPlus className="h-3.5 w-3.5" /> Add Friend
              </button>
            ) : null}

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleToggleBlock()}
              className="inline-flex items-center gap-1 rounded-sm border archival-rule px-3 py-2 text-xs text-[#94a3b8] hover:border-[#f4516c] hover:text-[#fda4af] cursor-pointer"
            >
              <Ban className="h-3.5 w-3.5" /> {profile.isBlocked ? 'Unblock' : 'Block'}
            </button>
            <button
              type="button"
              onClick={() => (isAuthenticated ? setReportOpen(true) : onRequireLogin())}
              className="inline-flex items-center gap-1 rounded-sm border archival-rule px-3 py-2 text-xs text-[#94a3b8] hover:border-[#f4516c] hover:text-[#fda4af] cursor-pointer"
            >
              <Flag className="h-3.5 w-3.5" /> Report
            </button>
          </div>
        )}
      </section>

      {profile.restricted ? (
        <section className="mt-6 border archival-rule bg-[#10192b] px-6 py-16 text-center">
          <Lock className="mx-auto h-8 w-8 text-[#5d5345]" />
          <p className="mt-3 font-serif text-xl text-[#e2e8f0]">This Dossier is Private</p>
          <p className="mt-1 text-sm text-[#64748b]">
            {profile.visibility === 'friends'
              ? 'Only accepted friends can view this investigator’s progress and achievements.'
              : 'This player has limited public profile visibility.'}
          </p>
        </section>
      ) : (
        <>
          {/* Stats */}
          {profile.stats && (
            <section className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="border archival-rule bg-[#10192b] p-4">
                <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">Career Rank</p>
                <p className="mt-1 font-serif text-xl text-[#fcd37d]">Lv. {profile.stats.level}</p>
                <p className="text-xs text-[#a3b3c9]">{profile.stats.careerTitle}</p>
                <div className="mt-2 h-1.5 w-full bg-[#1f2f4c]">
                  <div className="h-full bg-[#f5b841]" style={{ width: `${profile.stats.progressPercent}%` }} />
                </div>
              </div>
              <div className="border archival-rule bg-[#10192b] p-4">
                <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">Total XP</p>
                <p className="mt-1 font-serif text-2xl text-[#f1f5f9] tabular-nums">
                  {profile.stats.totalXp.toLocaleString()}
                </p>
                <p className="text-xs text-[#64748b]">
                  Daily: {profile.stats.dailyRank ? `#${profile.stats.dailyRank}` : 'Unranked'} · Weekly: {profile.stats.weeklyRank ? `#${profile.stats.weeklyRank}` : 'Unranked'}
                </p>
              </div>
              <div className="border archival-rule bg-[#10192b] p-4">
                <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">Investigations</p>
                <p className="mt-1 font-serif text-2xl text-[#f1f5f9] tabular-nums">
                  {profile.stats.casesCompleted}
                </p>
                <p className="text-xs text-[#64748b]">
                  {profile.stats.totalWins} wins · {profile.stats.perfectCases} flawless
                </p>
              </div>
              <div className="border archival-rule bg-[#10192b] p-4">
                <p className="inline-flex items-center gap-1 font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">
                  <Users className="h-3 w-3" /> Co-op Rooms
                </p>
                <p className="mt-1 font-serif text-2xl text-[#f1f5f9] tabular-nums">
                  {profile.stats.roomsHosted + profile.stats.roomsJoined}
                </p>
                <p className="text-xs text-[#64748b]">
                  {profile.stats.roomsHosted} hosted · {profile.stats.roomsJoined} joined
                </p>
              </div>
            </section>
          )}

          {/* Achievements */}
          {profile.achievements && (
            <section className="mt-6 border archival-rule bg-[#10192b] p-5">
              <h2 className="inline-flex items-center gap-2 font-serif text-xl text-[#f1f5f9]">
                <Award className="h-4 w-4 text-[#f5b841]" /> Achievements ({profile.achievements.length})
              </h2>
              {profile.achievements.length === 0 ? (
                <p className="mt-2 text-sm text-[#64748b]">No badges earned yet.</p>
              ) : (
                <div className="mt-3 flex flex-wrap gap-2">
                  {profile.achievements.map((id) => (
                    <span
                      key={id}
                      className="inline-flex items-center gap-1.5 rounded-sm border border-[#f5b841]/45 bg-[#1f1912] px-3 py-1.5 font-mono text-[11px] uppercase tracking-wider text-[#fcd37d]"
                    >
                      <Trophy className="h-3 w-3" />
                      {id.replace(/_/g, ' ')}
                    </span>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Recent Activity */}
          {profile.recentActivity && (
            <section className="mt-6 border archival-rule bg-[#10192b] p-5">
              <h2 className="font-serif text-xl text-[#f1f5f9]">Recent Activity</h2>
              {profile.recentActivity.length === 0 ? (
                <p className="mt-2 text-sm text-[#64748b]">No recent recorded activity.</p>
              ) : (
                <ul className="mt-3 divide-y divide-[#25201b]">
                  {profile.recentActivity.map((act) => (
                    <li key={act.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                      <span className="text-[#e2e8f0]">{act.summary}</span>
                      <span className="font-mono text-[11px] text-[#64748b]">
                        {new Date(act.createdAt).toLocaleDateString()}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}

      {reportOpen && (
        <ReportModal
          surface="profile"
          targetAccountId={profile.accountId}
          targetLabel={profile.displayName}
          onClose={() => setReportOpen(false)}
        />
      )}
    </main>
  );
}
