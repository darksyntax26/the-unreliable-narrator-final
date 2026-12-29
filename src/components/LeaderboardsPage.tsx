import { useCallback, useEffect, useState } from 'react';
import { Award, Calendar, Clock, Crown, Loader2, RefreshCw, Trophy } from 'lucide-react';
import { ApiClientError } from '../lib/api';
import { socialApi, type LeaderboardResponse } from '../lib/socialApi';
import { PlayerAvatar } from './PlayerAvatar';

interface LeaderboardsPageProps {
  onOpenProfile: (identifier: string) => void;
}

function formatCountdown(targetIso: string | undefined, nowMs: number): string {
  if (!targetIso) return '—';
  const diff = Math.max(0, Date.parse(targetIso) - nowMs);
  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (days > 0) return `${days}d ${String(hours).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m`;
  return `${String(hours).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
}

export function LeaderboardsPage({ onOpenProfile }: LeaderboardsPageProps) {
  const [tab, setTab] = useState<'daily' | 'weekly'>('daily');
  const [selectedDay, setSelectedDay] = useState<string>('');
  const [selectedWeek, setSelectedWeek] = useState<string>('');
  const [data, setData] = useState<LeaderboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res =
        tab === 'daily'
          ? await socialApi.getDailyLeaderboard(selectedDay || undefined)
          : await socialApi.getWeeklyLeaderboard(selectedWeek || undefined);
      setData(res);
      if (tab === 'daily' && !selectedDay) setSelectedDay(res.key);
      if (tab === 'weekly' && !selectedWeek) setSelectedWeek(res.key);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load leaderboards.');
    } finally {
      setLoading(false);
    }
  }, [tab, selectedDay, selectedWeek]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b archival-rule pb-5">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-[#f5b841]">
            Archive Bureau Rankings
          </p>
          <h1 className="mt-1 font-serif text-3xl sm:text-4xl font-semibold text-[#f1f5f9]">
            Leaderboards
          </h1>
          <p className="mt-1 text-sm text-[#94a3b8]">
            Server-verified XP rankings. Daily top 50 resets at midnight UTC; Weekly top 10 resets Monday 00:00 UTC.
          </p>
        </div>
        <div className="flex items-center gap-2 rounded-sm border archival-rule bg-[#10192b] px-3 py-2">
          <Clock className="h-4 w-4 text-[#f5b841]" aria-hidden="true" />
          <div className="text-right">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">
              Next {tab === 'daily' ? 'Daily' : 'Weekly'} Reset (UTC)
            </p>
            <p className="font-mono text-xs font-medium text-[#fcd37d] tabular-nums">
              {formatCountdown(data?.nextResetAt, nowMs)}
            </p>
          </div>
        </div>
      </div>

      {/* Tabs & Period Picker */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-sm border archival-rule bg-[#10192b] p-1">
          <button
            type="button"
            onClick={() => setTab('daily')}
            className={`inline-flex items-center gap-1.5 rounded-sm px-4 py-2 text-xs font-medium uppercase tracking-wider cursor-pointer ${
              tab === 'daily'
                ? 'bg-[#e63956] text-[#f1f5f9]'
                : 'text-[#a3b3c9] hover:text-[#f1f5f9]'
            }`}
          >
            <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Daily Top 50</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('weekly')}
            className={`inline-flex items-center gap-1.5 rounded-sm px-4 py-2 text-xs font-medium uppercase tracking-wider cursor-pointer ${
              tab === 'weekly'
                ? 'bg-[#e63956] text-[#f1f5f9]'
                : 'text-[#a3b3c9] hover:text-[#f1f5f9]'
            }`}
          >
            <Crown className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Weekly Top 10</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <Calendar className="h-4 w-4 text-[#64748b]" aria-hidden="true" />
          <select
            aria-label={tab === 'daily' ? 'Select day' : 'Select week'}
            value={tab === 'daily' ? selectedDay : selectedWeek}
            onChange={(e) =>
              tab === 'daily' ? setSelectedDay(e.target.value) : setSelectedWeek(e.target.value)
            }
            className="rounded-sm border archival-rule bg-[#10192b] px-3 py-2 font-mono text-xs text-[#e2e8f0]"
          >
            {(data?.availableKeys ?? []).map((key, idx) => (
              <option key={key} value={key}>
                {idx === 0 ? `Current · ${key}` : key}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            aria-label="Refresh leaderboard"
            className="inline-flex h-9 w-9 items-center justify-center rounded-sm border archival-rule bg-[#10192b] text-[#fcd37d] hover:border-[#f5b841]/65 cursor-pointer"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Champion Banner */}
      {data?.champion && (
        <section className="mt-6 flex flex-wrap items-center justify-between gap-4 border border-[#f5b841]/45 bg-gradient-to-r from-[#211a12] via-[#171310] to-[#10192b] p-5">
          <div className="flex items-center gap-4">
            <div className="relative">
              <PlayerAvatar
                displayName={data.champion.displayName}
                username={data.champion.username}
                photoUrl={data.champion.photoUrl}
                size="lg"
              />
              <span className="absolute -right-1 -top-1 flex h-6 w-6 items-center justify-center rounded-full border border-[#f5b841] bg-[#2a1f12] text-[#fcd37d]">
                <Crown className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </div>
            <div>
              <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#f5b841]">
                {tab === 'weekly' ? 'Weekly Champion' : 'Daily Leader'} · {data.label}
              </p>
              <button
                type="button"
                onClick={() =>
                  (data.champion?.username || data.champion?.accountId) &&
                  onOpenProfile(data.champion.username || data.champion.accountId!)
                }
                disabled={!data.champion.username && !data.champion.accountId}
                className="mt-0.5 font-serif text-2xl font-semibold text-[#f1f5f9] hover:text-[#fcd37d] disabled:cursor-default cursor-pointer"
              >
                {data.champion.displayName}
              </button>
              <p className="text-xs text-[#94a3b8]">
                {data.champion.username ? `@${data.champion.username} · ` : ''}
                Lv. {data.champion.level} {data.champion.careerTitle}
              </p>
            </div>
          </div>
          <div className="text-right">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">
              {tab === 'daily' ? 'Today’s XP' : 'Weekly XP'}
            </p>
            <p className="font-serif text-3xl font-semibold text-[#fcd37d] tabular-nums">
              {data.champion.xpEarned.toLocaleString()}
            </p>
            <p className="text-xs text-[#64748b]">Best verdict: {data.champion.bestScore}/60</p>
          </div>
        </section>
      )}

      {/* Your Standing */}
      {data?.yourRank && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border archival-rule bg-[#1a1612] px-4 py-3 text-sm">
          <span className="text-[#a3b3c9]">
            Your Standing: <strong className="text-[#fcd37d]">#{data.yourRank.rank}</strong>
          </span>
          <span className="font-mono text-xs text-[#fcd37d] tabular-nums">
            {data.yourRank.xpEarned.toLocaleString()} XP · Best Score {data.yourRank.bestScore}/60
          </span>
        </div>
      )}

      {/* Main Table */}
      <div className="mt-6 overflow-x-auto border archival-rule bg-[#10192b]">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-[#94a3b8]">
            <Loader2 className="h-4 w-4 animate-spin text-[#f5b841]" />
            <span>Loading standings…</span>
          </div>
        ) : error ? (
          <div className="py-12 text-center text-sm text-[#fda4af]">{error}</div>
        ) : !data || data.entries.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <Trophy className="mx-auto h-8 w-8 text-[#5d5345]" aria-hidden="true" />
            <p className="mt-3 font-serif text-xl text-[#e2e8f0]">No Ranked Entries Yet</p>
            <p className="mt-1 text-sm text-[#64748b]">
              Solve a case, uncover clues, or clear a puzzle to claim the top spot for {data?.label ?? 'this period'}.
            </p>
          </div>
        ) : (
          <table className="w-full min-w-[600px] text-left text-sm">
            <thead>
              <tr className="border-b archival-rule bg-[#181512] font-mono text-[11px] uppercase tracking-[0.14em] text-[#94a3b8]">
                <th className="px-4 py-3">Rank</th>
                <th className="px-4 py-3">Investigator</th>
                <th className="px-4 py-3 text-right">{tab === 'daily' ? 'Daily XP' : 'Weekly XP'}</th>
                <th className="px-4 py-3 text-right">Best Score</th>
                <th className="px-4 py-3 text-right">Cases</th>
                <th className="px-4 py-3 text-right">Badges</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#25201b]">
              {data.entries.map((entry) => {
                const canOpen = Boolean(entry.username || entry.accountId);
                return (
                  <tr
                    key={`${entry.rank}-${entry.accountId ?? entry.displayName}`}
                    className={entry.isYou ? 'bg-[#221c14]' : 'hover:bg-[#17233a]'}
                  >
                    <td className="px-4 py-3 font-mono text-xs font-semibold tabular-nums">
                      <span
                        className={
                          entry.rank === 1
                            ? 'text-[#f0c869]'
                            : entry.rank === 2
                              ? 'text-[#d5d0c8]'
                              : entry.rank === 3
                                ? 'text-[#c9956b]'
                                : 'text-[#64748b]'
                        }
                      >
                        #{entry.rank}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <PlayerAvatar
                          displayName={entry.displayName}
                          username={entry.username}
                          photoUrl={entry.photoUrl}
                          size="sm"
                        />
                        <div className="min-w-0">
                          {canOpen ? (
                            <button
                              type="button"
                              onClick={() => onOpenProfile(entry.username || entry.accountId!)}
                              className="truncate font-medium text-[#f1f5f9] hover:text-[#fcd37d] cursor-pointer"
                            >
                              {entry.displayName}
                              {entry.isYou && <span className="ml-1.5 text-[11px] text-[#f5b841]">(You)</span>}
                            </button>
                          ) : (
                            <span className="truncate font-medium text-[#a3b3c9]">
                              {entry.displayName}
                              {entry.isYou && <span className="ml-1.5 text-[11px] text-[#f5b841]">(You)</span>}
                            </span>
                          )}
                          <p className="truncate text-[11px] text-[#64748b]">
                            {entry.username ? `@${entry.username} · ` : ''}Lv. {entry.level} {entry.careerTitle}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-[#fcd37d] tabular-nums">
                      {entry.xpEarned.toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-[#a3b3c9] tabular-nums">
                      {entry.bestScore > 0 ? `${entry.bestScore}/60` : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-[#94a3b8] tabular-nums">
                      {entry.casesCompleted}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span className="inline-flex items-center gap-1 font-mono text-xs text-[#f5b841] tabular-nums">
                        <Award className="h-3.5 w-3.5" aria-hidden="true" />
                        {entry.achievementCount}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Previous Weekly Winners */}
      {tab === 'weekly' && data?.previousWinners && data.previousWinners.length > 0 && (
        <section className="mt-8">
          <h2 className="font-serif text-xl font-semibold text-[#f1f5f9]">Previous Weekly Champions</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {data.previousWinners.map((pw) => (
              <div key={pw.key} className="flex items-center gap-3 border archival-rule bg-[#10192b] p-4">
                <PlayerAvatar
                  displayName={pw.winner.displayName}
                  username={pw.winner.username}
                  photoUrl={pw.winner.photoUrl}
                  size="md"
                />
                <div className="min-w-0">
                  <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#f5b841]">{pw.key}</p>
                  <p className="truncate font-serif text-base text-[#f1f5f9]">{pw.winner.displayName}</p>
                  <p className="text-[11px] text-[#64748b]">
                    {pw.winner.xpEarned.toLocaleString()} XP · {pw.label}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
