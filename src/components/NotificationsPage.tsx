import { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCheck, Loader2 } from 'lucide-react';
import { ApiClientError } from '../lib/api';
import {
  socialApi,
  type NotificationRecord,
  type UserPrivacySettings,
} from '../lib/socialApi';

interface NotificationsPageProps {
  onOpenLinkHash: (hash: string) => void;
  onSummaryChange?: () => void;
}

export function NotificationsPage({ onOpenLinkHash, onSummaryChange }: NotificationsPageProps) {
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [prefs, setPrefs] = useState<UserPrivacySettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [nRes, pRes] = await Promise.all([
        socialApi.listNotifications(),
        socialApi.getPrivacy(),
      ]);
      setNotifications(nRes.notifications);
      setUnreadCount(nRes.unreadCount);
      setPrefs(pRes.settings);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load notifications.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleMarkRead = async (n: NotificationRecord) => {
    if (!n.isRead) {
      await socialApi.markNotificationRead(n.id).catch(() => {});
      setNotifications((prev) => prev.map((x) => (x.id === n.id ? { ...x, isRead: true } : x)));
      setUnreadCount((c) => Math.max(0, c - 1));
      onSummaryChange?.();
    }
    if (n.linkHash) onOpenLinkHash(n.linkHash);
  };

  const handleMarkAll = async () => {
    await socialApi.markAllNotificationsRead().catch(() => {});
    setNotifications((prev) => prev.map((x) => ({ ...x, isRead: true })));
    setUnreadCount(0);
    onSummaryChange?.();
  };

  const togglePref = async (key: keyof UserPrivacySettings) => {
    if (!prefs || typeof prefs[key] !== 'boolean') return;
    const next = !prefs[key];
    setPrefs({ ...prefs, [key]: next });
    try {
      const res = await socialApi.updatePrivacy({ [key]: next });
      setPrefs(res.settings);
    } catch {
      setPrefs(prefs);
    }
  };

  return (
    <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b archival-rule pb-4">
        <div>
          <p className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.2em] text-[#c6a564]">
            <Bell className="h-3.5 w-3.5" /> Dispatch Inbox
          </p>
          <h1 className="mt-1 font-serif text-3xl font-semibold text-[#f0eae0]">
            Notifications {unreadCount > 0 ? `(${unreadCount})` : ''}
          </h1>
        </div>
        {unreadCount > 0 && (
          <button
            type="button"
            onClick={() => void handleMarkAll()}
            className="inline-flex items-center gap-1.5 rounded-sm border archival-rule bg-[#161310] px-3.5 py-2 text-xs text-[#dbc28c] hover:border-[#c6a564] cursor-pointer"
          >
            <CheckCheck className="h-3.5 w-3.5" /> Mark All Read
          </button>
        )}
      </div>

      {error && (
        <div className="mt-4 border border-[#8a2835]/60 bg-[#231417] px-4 py-2 text-xs text-[#efa2ad]">{error}</div>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_280px]">
        <section className="border archival-rule bg-[#13110f]">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-[#9d9281]">
              <Loader2 className="h-4 w-4 animate-spin text-[#c6a564]" /> Loading dispatches…
            </div>
          ) : notifications.length === 0 ? (
            <div className="px-6 py-16 text-center">
              <Bell className="mx-auto h-8 w-8 text-[#5d5345]" />
              <p className="mt-3 font-serif text-xl text-[#dfd5c5]">All Caught Up</p>
              <p className="mt-1 text-sm text-[#8c8273]">Friend requests, messages, mentions, and room invites appear here.</p>
            </div>
          ) : (
            <ul className="divide-y divide-[#241f1a]">
              {notifications.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => void handleMarkRead(n)}
                    className={`flex w-full items-start justify-between gap-3 px-4 py-3.5 text-left transition-colors cursor-pointer hover:bg-[#1a1714] ${
                      !n.isRead ? 'bg-[#1e1812]' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        {!n.isRead && <span className="h-2 w-2 rounded-full bg-[#c6a564]" />}
                        <p className="text-sm font-medium text-[#f0eae0]">{n.title}</p>
                      </div>
                      <p className="mt-0.5 text-xs text-[#9d9281]">{n.body}</p>
                    </div>
                    <span className="shrink-0 font-mono text-[10px] text-[#7c7264]">
                      {new Date(n.createdAt).toLocaleDateString()}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {prefs && (
          <aside className="h-fit border archival-rule bg-[#141210] p-4">
            <h2 className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#c6a564]">
              Alert Preferences
            </h2>
            <div className="mt-3 space-y-3 text-xs">
              {(
                [
                  ['notifyFriendRequests', 'Friend requests & accepts'],
                  ['notifyPrivateMessages', 'Private messages'],
                  ['notifyGlobalMentions', 'Global chat @mentions'],
                  ['notifyRoomInvites', 'Co-op room invites'],
                  ['notifyLeaderboards', 'Leaderboard achievements'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center justify-between gap-2 text-[#cfc6b8] cursor-pointer">
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(prefs[key])}
                    onChange={() => void togglePref(key)}
                    className="accent-[#c6a564]"
                  />
                </label>
              ))}
            </div>
          </aside>
        )}
      </div>
    </main>
  );
}
