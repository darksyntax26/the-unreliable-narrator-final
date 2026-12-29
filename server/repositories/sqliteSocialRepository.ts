import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { computeCareerRank } from '../game/profileStore.js';
import {
  ACTIVE_TOUCH_DEBOUNCE_MS,
  DEFAULT_PRIVACY_SETTINGS,
  MAX_ROOM_CHAT_MESSAGES,
  SocialError,
  buildMessagePreview,
  extractMentions,
  isUserOnline,
  isValidSafeLinkHash,
  pairAccounts,
} from '../social/socialHelpers.js';
import {
  formatWeekRangeLabel,
  getNextDailyResetIso,
  getNextWeeklyResetIso,
  getUtcDayKey,
  getUtcIsoWeekKey,
  listRecentDayKeys,
  listRecentWeekKeys,
} from '../social/timeKeys.js';
import type {
  AchievementId,
  CoopRoomChatMessage,
  LeaderboardEntry,
  NotificationKind,
  ProfileVisibility,
  PublicPlayerCard,
  ReportStatus,
  ReportSurface,
  UserPrivacySettings,
} from '../types.js';
import type {
  ActivityEventInput,
  BlockedUserRecord,
  ConversationSummary,
  FriendRequestRecord,
  GlobalChatMessageRecord,
  LeaderboardResponse,
  MessageReportRecord,
  MuteState,
  NotificationRecord,
  PrivateMessageRecord,
  PublicProfileDetail,
  SocialRepository,
  SocialStreamSummary,
  XpEventInput,
} from './socialRepository.js';

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

interface PrivacyRow {
  account_id: string;
  profile_visibility: ProfileVisibility;
  show_online_status: number;
  show_stats: number;
  show_achievements: number;
  show_activity: number;
  show_leaderboard: number;
  allow_friend_requests: number;
  notify_friend_requests: number;
  notify_private_messages: number;
  notify_global_mentions: number;
  notify_room_invites: number;
  notify_leaderboards: number;
  chat_muted_until: string | null;
  chat_mute_reason: string | null;
  last_active_at: string | null;
}

interface AccountCardRow {
  id: string;
  owner_token_hash: string;
  username: string | null;
  display_name: string;
  photo_url: string | null;
  role: 'player' | 'admin';
  status: 'active' | 'disabled';
  created_at: string;
  xp: number;
  achievements_json: string;
  show_online_status: number | null;
  last_active_at: string | null;
}

interface AggregatedRankRow {
  owner_token_hash: string;
  xp_earned: number;
  best_score: number;
  first_event_at: string;
  account_id: string | null;
  username: string | null;
  display_name: string | null;
  photo_url: string | null;
  account_status: string | null;
  total_xp: number;
  achievements_json: string | null;
  show_leaderboard: number | null;
}

function mapPrivacyRow(row?: PrivacyRow): UserPrivacySettings {
  if (!row) return { ...DEFAULT_PRIVACY_SETTINGS };
  return {
    profileVisibility: row.profile_visibility,
    showOnlineStatus: row.show_online_status === 1,
    showStats: row.show_stats === 1,
    showAchievements: row.show_achievements === 1,
    showActivity: row.show_activity === 1,
    showLeaderboard: row.show_leaderboard === 1,
    allowFriendRequests: row.allow_friend_requests === 1,
    notifyFriendRequests: row.notify_friend_requests === 1,
    notifyPrivateMessages: row.notify_private_messages === 1,
    notifyGlobalMentions: row.notify_global_mentions === 1,
    notifyRoomInvites: row.notify_room_invites === 1,
    notifyLeaderboards: row.notify_leaderboards === 1,
  };
}

function toOnlineFlag(showOnline: number | null, lastActiveAt: string | null): boolean | null {
  if (showOnline === 0) return null;
  return isUserOnline(lastActiveAt);
}

export class SqliteSocialRepository implements SocialRepository {
  public readonly provider = 'sqlite' as const;
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  private ensurePrivacyRow(accountId: string): PrivacyRow {
    const existing = this.db
      .prepare('SELECT * FROM user_privacy_settings WHERE account_id = ?')
      .get(accountId) as unknown as PrivacyRow | undefined;
    if (existing) return existing;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT OR IGNORE INTO user_privacy_settings (account_id, updated_at) VALUES (?, ?)`,
      )
      .run(accountId, now);
    return this.db
      .prepare('SELECT * FROM user_privacy_settings WHERE account_id = ?')
      .get(accountId) as unknown as PrivacyRow;
  }

  private getCompletedCasesCount(ownerTokenHash: string): { completed: number; wins: number; perfect: number } {
    const row = this.db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN completed = 1 THEN 1 ELSE 0 END), 0) AS completed_cnt,
           COALESCE(SUM(CASE WHEN perfect_cleared = 1 THEN 1 ELSE 0 END), 0) AS perfect_cnt
         FROM case_progress
         WHERE token_hash = ?`,
      )
      .get(ownerTokenHash) as { completed_cnt: number; perfect_cnt: number } | undefined;
    const completed = Number(row?.completed_cnt ?? 0);
    const perfect = Number(row?.perfect_cnt ?? 0);
    return { completed, wins: completed, perfect };
  }

  private loadCardRow(accountId: string): AccountCardRow | undefined {
    return this.db
      .prepare(
        `SELECT a.id, a.owner_token_hash, a.username, a.display_name, a.photo_url, a.role, a.status, a.created_at,
                COALESCE(p.xp, 0) AS xp, COALESCE(p.achievements_json, '[]') AS achievements_json,
                u.show_online_status, u.last_active_at
         FROM accounts a
         LEFT JOIN players p ON p.token_hash = a.owner_token_hash
         LEFT JOIN user_privacy_settings u ON u.account_id = a.id
         WHERE a.id = ?`,
      )
      .get(accountId) as unknown as AccountCardRow | undefined;
  }

  private mapCard(row: AccountCardRow, viewerAccountId: string | null): PublicPlayerCard {
    const rank = computeCareerRank(Number(row.xp ?? 0));
    const isSelf = viewerAccountId === row.id;
    let isFriend = false;
    let requestState: PublicPlayerCard['requestState'] = 'none';
    let pendingRequestId: string | null = null;

    if (viewerAccountId && !isSelf) {
      if (this.isBlockedBetweenSync(viewerAccountId, row.id)) {
        requestState = 'blocked';
      } else if (this.areFriendsSync(viewerAccountId, row.id)) {
        isFriend = true;
      } else {
        const req = this.db
          .prepare(
            `SELECT id, sender_account_id FROM friend_requests
             WHERE status = 'pending'
               AND ((sender_account_id = ? AND recipient_account_id = ?)
                 OR (sender_account_id = ? AND recipient_account_id = ?))
             LIMIT 1`,
          )
          .get(viewerAccountId, row.id, row.id, viewerAccountId) as
          | { id: string; sender_account_id: string }
          | undefined;
        if (req) {
          pendingRequestId = req.id;
          requestState = req.sender_account_id === viewerAccountId ? 'outgoing' : 'incoming';
        }
      }
    }

    return {
      accountId: row.id,
      username: row.username,
      displayName: row.display_name,
      photoUrl: row.photo_url,
      level: rank.level,
      careerTitle: rank.title,
      online: isSelf ? true : toOnlineFlag(row.show_online_status, row.last_active_at),
      isFriend,
      requestState,
      pendingRequestId,
    };
  }

  private areFriendsSync(a: string, b: string): boolean {
    if (a === b) return false;
    const [p1, p2] = pairAccounts(a, b);
    const row = this.db
      .prepare('SELECT 1 FROM friendships WHERE account_a_id = ? AND account_b_id = ?')
      .get(p1, p2);
    return Boolean(row);
  }

  private isBlockedBetweenSync(a: string, b: string): boolean {
    if (a === b) return false;
    const row = this.db
      .prepare(
        `SELECT 1 FROM user_blocks
         WHERE (blocker_account_id = ? AND blocked_account_id = ?)
            OR (blocker_account_id = ? AND blocked_account_id = ?)
         LIMIT 1`,
      )
      .get(a, b, b, a);
    return Boolean(row);
  }

  private resolveAccountIdByOwnerToken(ownerTokenHash: string): string | null {
    const row = this.db
      .prepare('SELECT id FROM accounts WHERE owner_token_hash = ? LIMIT 1')
      .get(ownerTokenHash) as { id: string } | undefined;
    return row?.id ?? null;
  }

  private createNotificationSync(input: {
    recipientAccountId: string;
    kind: NotificationKind;
    title: string;
    body: string;
    actorAccountId?: string | null;
    linkHash?: string | null;
    dedupeKey?: string | null;
  }): NotificationRecord | null {
    const prefs = this.ensurePrivacyRow(input.recipientAccountId);
    if (input.kind === 'friend_request' || input.kind === 'friend_accepted') {
      if (prefs.notify_friend_requests === 0) return null;
    } else if (input.kind === 'private_message') {
      if (prefs.notify_private_messages === 0) return null;
    } else if (input.kind === 'global_mention') {
      if (prefs.notify_global_mentions === 0) return null;
    } else if (input.kind === 'room_invite' || input.kind === 'room_activity') {
      if (prefs.notify_room_invites === 0) return null;
    } else if (input.kind === 'leaderboard_achievement' || input.kind === 'weekly_win') {
      if (prefs.notify_leaderboards === 0) return null;
    }

    const id = `ntf_${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const safeLink = isValidSafeLinkHash(input.linkHash);

    const res = this.db
      .prepare(
        `INSERT OR IGNORE INTO notifications (
           id, recipient_account_id, kind, title, body, actor_account_id, link_hash, dedupe_key, is_read, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
      )
      .run(
        id,
        input.recipientAccountId,
        input.kind,
        input.title.slice(0, 120),
        input.body.slice(0, 280),
        input.actorAccountId ?? null,
        safeLink,
        input.dedupeKey ?? null,
        now,
      );

    if (Number(res.changes) === 0) return null;
    const actor = input.actorAccountId
      ? (this.db
          .prepare('SELECT username, display_name FROM accounts WHERE id = ?')
          .get(input.actorAccountId) as { username: string | null; display_name: string } | undefined)
      : undefined;

    return {
      id,
      kind: input.kind,
      title: input.title.slice(0, 120),
      body: input.body.slice(0, 280),
      actorAccountId: input.actorAccountId ?? null,
      actorUsername: actor?.username ?? null,
      actorDisplayName: actor?.display_name ?? null,
      linkHash: safeLink,
      isRead: false,
      readAt: null,
      createdAt: now,
    };
  }

  private assertNotMutedSync(accountId: string): void {
    const mute = this.getMuteStateSync(accountId);
    if (mute.muted) {
      throw new SocialError(
        403,
        'CHAT_MUTED',
        mute.mutedUntil
          ? `Your chat privileges are temporarily restricted until ${new Date(mute.mutedUntil).toUTCString()}.`
          : 'Your chat privileges are currently restricted by moderation.',
      );
    }
  }

  private getMuteStateSync(accountId: string): MuteState {
    const row = this.ensurePrivacyRow(accountId);
    if (!row.chat_muted_until) {
      return { muted: false, mutedUntil: null, reason: null };
    }
    const untilMs = Date.parse(row.chat_muted_until);
    if (!Number.isFinite(untilMs) || untilMs <= Date.now()) {
      return { muted: false, mutedUntil: null, reason: null };
    }
    return {
      muted: true,
      mutedUntil: row.chat_muted_until,
      reason: row.chat_mute_reason ?? null,
    };
  }

  // --- Privacy & Presence ---
  async getPrivacySettings(accountId: string): Promise<UserPrivacySettings> {
    return mapPrivacyRow(this.ensurePrivacyRow(accountId));
  }

  async updatePrivacySettings(
    accountId: string,
    patch: Partial<UserPrivacySettings>,
  ): Promise<UserPrivacySettings> {
    const current = mapPrivacyRow(this.ensurePrivacyRow(accountId));
    const next: UserPrivacySettings = {
      profileVisibility:
        patch.profileVisibility === 'public' ||
        patch.profileVisibility === 'friends' ||
        patch.profileVisibility === 'private'
          ? patch.profileVisibility
          : current.profileVisibility,
      showOnlineStatus: patch.showOnlineStatus ?? current.showOnlineStatus,
      showStats: patch.showStats ?? current.showStats,
      showAchievements: patch.showAchievements ?? current.showAchievements,
      showActivity: patch.showActivity ?? current.showActivity,
      showLeaderboard: patch.showLeaderboard ?? current.showLeaderboard,
      allowFriendRequests: patch.allowFriendRequests ?? current.allowFriendRequests,
      notifyFriendRequests: patch.notifyFriendRequests ?? current.notifyFriendRequests,
      notifyPrivateMessages: patch.notifyPrivateMessages ?? current.notifyPrivateMessages,
      notifyGlobalMentions: patch.notifyGlobalMentions ?? current.notifyGlobalMentions,
      notifyRoomInvites: patch.notifyRoomInvites ?? current.notifyRoomInvites,
      notifyLeaderboards: patch.notifyLeaderboards ?? current.notifyLeaderboards,
    };
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE user_privacy_settings
         SET profile_visibility = ?,
             show_online_status = ?,
             show_stats = ?,
             show_achievements = ?,
             show_activity = ?,
             show_leaderboard = ?,
             allow_friend_requests = ?,
             notify_friend_requests = ?,
             notify_private_messages = ?,
             notify_global_mentions = ?,
             notify_room_invites = ?,
             notify_leaderboards = ?,
             updated_at = ?
         WHERE account_id = ?`,
      )
      .run(
        next.profileVisibility,
        next.showOnlineStatus ? 1 : 0,
        next.showStats ? 1 : 0,
        next.showAchievements ? 1 : 0,
        next.showActivity ? 1 : 0,
        next.showLeaderboard ? 1 : 0,
        next.allowFriendRequests ? 1 : 0,
        next.notifyFriendRequests ? 1 : 0,
        next.notifyPrivateMessages ? 1 : 0,
        next.notifyGlobalMentions ? 1 : 0,
        next.notifyRoomInvites ? 1 : 0,
        next.notifyLeaderboards ? 1 : 0,
        now,
        accountId,
      );
    return next;
  }

  async touchUserActive(accountId: string): Promise<void> {
    const row = this.ensurePrivacyRow(accountId);
    const nowMs = Date.now();
    if (row.last_active_at && nowMs - Date.parse(row.last_active_at) < ACTIVE_TOUCH_DEBOUNCE_MS) {
      return;
    }
    const now = new Date(nowMs).toISOString();
    this.db
      .prepare('UPDATE user_privacy_settings SET last_active_at = ?, updated_at = ? WHERE account_id = ?')
      .run(now, now, accountId);
  }

  async getMuteState(accountId: string): Promise<MuteState> {
    return this.getMuteStateSync(accountId);
  }

  // --- XP Ledger & Leaderboards ---
  async recordXpEvent(input: XpEventInput): Promise<boolean> {
    if (!Number.isFinite(input.xpAmount) || input.xpAmount <= 0) return false;
    const createdDate = input.createdAt ? new Date(input.createdAt) : new Date();
    const createdIso = createdDate.toISOString();
    const dayKey = getUtcDayKey(createdDate);
    const weekKey = getUtcIsoWeekKey(createdDate);
    const accountId = this.resolveAccountIdByOwnerToken(input.ownerTokenHash);
    const xpInt = Math.max(0, Math.round(input.xpAmount));
    const scoreInt = Math.max(0, Math.round(input.scoreAmount ?? 0));

    const res = this.db
      .prepare(
        `INSERT OR IGNORE INTO xp_events (
           id, idempotency_key, owner_token_hash, account_id, case_id,
           source, xp_amount, score_amount, is_win, day_key, week_key, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        `xp_${crypto.randomUUID()}`,
        input.idempotencyKey,
        input.ownerTokenHash,
        accountId,
        input.caseId ?? null,
        input.source,
        xpInt,
        scoreInt,
        input.isWin ? 1 : 0,
        dayKey,
        weekKey,
        createdIso,
      );
    return Number(res.changes) > 0;
  }

  async recordActivityEvent(input: ActivityEventInput): Promise<void> {
    const accountId = input.accountId ?? this.resolveAccountIdByOwnerToken(input.ownerTokenHash);
    const createdAt = input.createdAt ?? new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO activity_events (
           id, account_id, owner_token_hash, kind, summary, case_id, meta_json, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        `act_${crypto.randomUUID()}`,
        accountId,
        input.ownerTokenHash,
        input.kind,
        input.summary.slice(0, 220),
        input.caseId ?? null,
        JSON.stringify(input.meta ?? {}),
        createdAt,
      );
  }

  private queryAggregatedLeaderboard(
    column: 'day_key' | 'week_key',
    key: string,
    viewerAccountId: string | null,
    viewerTokenHash: string | null,
    limit: number,
  ): { entries: LeaderboardEntry[]; yourRank: LeaderboardEntry | null } {
    const rows = this.db
      .prepare(
        `SELECT
           e.owner_token_hash,
           SUM(e.xp_amount) AS xp_earned,
           MAX(e.score_amount) AS best_score,
           MIN(e.created_at) AS first_event_at,
           a.id AS account_id,
           a.username,
           a.display_name,
           a.photo_url,
           a.status AS account_status,
           COALESCE(p.xp, 0) AS total_xp,
           p.achievements_json,
           u.show_leaderboard
         FROM xp_events e
         LEFT JOIN accounts a ON a.owner_token_hash = e.owner_token_hash
         LEFT JOIN players p ON p.token_hash = e.owner_token_hash
         LEFT JOIN user_privacy_settings u ON u.account_id = a.id
         WHERE e.${column} = ?
           AND (a.status IS NULL OR a.status = 'active')
           AND (u.show_leaderboard IS NULL OR u.show_leaderboard = 1 OR a.id = ?)
         GROUP BY e.owner_token_hash
         HAVING SUM(e.xp_amount) > 0
         ORDER BY xp_earned DESC, best_score DESC, first_event_at ASC, e.owner_token_hash ASC`,
      )
      .all(key, viewerAccountId ?? '') as unknown as AggregatedRankRow[];

    const mappedAll: LeaderboardEntry[] = rows.map((row, idx) => {
      const achievements = safeJsonParse<AchievementId[]>(row.achievements_json, []);
      const totalXp = Number(row.total_xp ?? 0);
      const rankInfo = computeCareerRank(totalXp);
      const { completed } = this.getCompletedCasesCount(row.owner_token_hash);
      const isYou = Boolean(
        (viewerAccountId && row.account_id === viewerAccountId) ||
          (viewerTokenHash && row.owner_token_hash === viewerTokenHash),
      );

      return {
        rank: idx + 1,
        accountId: row.account_id,
        username: row.username,
        displayName: row.display_name ?? 'Guest Operative',
        photoUrl: row.photo_url,
        xpEarned: Number(row.xp_earned),
        totalXp,
        level: rankInfo.level,
        careerTitle: rankInfo.title,
        bestScore: Number(row.best_score ?? 0),
        casesCompleted: completed,
        achievementCount: achievements.length,
        topBadges: achievements.slice(0, 3),
        isYou,
      };
    });

    const entries = mappedAll.slice(0, limit);
    const yourRank = mappedAll.find((e) => e.isYou) ?? null;
    return { entries, yourRank };
  }

  async getDailyLeaderboard(params: {
    dayKey: string;
    viewerAccountId: string | null;
    viewerTokenHash: string | null;
    limit?: number;
  }): Promise<LeaderboardResponse> {
    const limit = Math.max(1, Math.min(50, params.limit ?? 50));
    const { entries, yourRank } = this.queryAggregatedLeaderboard(
      'day_key',
      params.dayKey,
      params.viewerAccountId,
      params.viewerTokenHash,
      limit,
    );
    return {
      period: 'daily',
      key: params.dayKey,
      label: `${params.dayKey} (UTC)`,
      timezone: 'UTC',
      nextResetAt: getNextDailyResetIso(),
      limit,
      entries,
      champion: entries[0] ?? null,
      yourRank,
      availableKeys: listRecentDayKeys(14),
    };
  }

  async getWeeklyLeaderboard(params: {
    weekKey: string;
    viewerAccountId: string | null;
    viewerTokenHash: string | null;
    limit?: number;
  }): Promise<LeaderboardResponse> {
    const limit = Math.max(1, Math.min(10, params.limit ?? 10));
    const { entries, yourRank } = this.queryAggregatedLeaderboard(
      'week_key',
      params.weekKey,
      params.viewerAccountId,
      params.viewerTokenHash,
      limit,
    );

    const availableKeys = listRecentWeekKeys(12);
    const currentWeekKey = availableKeys[0];
    const previousWinners: Array<{ key: string; label: string; winner: LeaderboardEntry }> = [];
    for (const wk of availableKeys) {
      if (wk === currentWeekKey) continue;
      const past = this.queryAggregatedLeaderboard(
        'week_key',
        wk,
        params.viewerAccountId,
        params.viewerTokenHash,
        1,
      );
      if (past.entries[0]) {
        previousWinners.push({
          key: wk,
          label: formatWeekRangeLabel(wk),
          winner: past.entries[0],
        });
      }
      if (previousWinners.length >= 6) break;
    }

    return {
      period: 'weekly',
      key: params.weekKey,
      label: formatWeekRangeLabel(params.weekKey),
      timezone: 'UTC',
      nextResetAt: getNextWeeklyResetIso(),
      limit,
      entries,
      champion: entries[0] ?? null,
      yourRank,
      availableKeys,
      previousWinners,
    };
  }

  // --- Public Profiles & Search ---
  async getPublicProfile(params: {
    identifier: string;
    viewerAccountId: string | null;
  }): Promise<PublicProfileDetail | null> {
    const trimmed = params.identifier.trim();
    const row = this.db
      .prepare(
        `SELECT a.id, a.owner_token_hash, a.username, a.display_name, a.photo_url, a.role, a.status, a.created_at,
                COALESCE(p.xp, 0) AS xp, COALESCE(p.achievements_json, '[]') AS achievements_json,
                u.show_online_status, u.last_active_at
         FROM accounts a
         LEFT JOIN players p ON p.token_hash = a.owner_token_hash
         LEFT JOIN user_privacy_settings u ON u.account_id = a.id
         WHERE (LOWER(a.username) = LOWER(?) OR a.id = ?)
           AND a.status = 'active'
         LIMIT 1`,
      )
      .get(trimmed, trimmed) as unknown as AccountCardRow | undefined;
    if (!row) return null;

    const privacy = mapPrivacyRow(this.ensurePrivacyRow(row.id));
    const isSelf = params.viewerAccountId === row.id;
    const isFriend = params.viewerAccountId && !isSelf ? this.areFriendsSync(params.viewerAccountId, row.id) : false;
    const isBlocked = Boolean(
      params.viewerAccountId &&
        !isSelf &&
        this.db
          .prepare('SELECT 1 FROM user_blocks WHERE blocker_account_id = ? AND blocked_account_id = ?')
          .get(params.viewerAccountId, row.id),
    );
    const isBlockedByTarget = Boolean(
      params.viewerAccountId &&
        !isSelf &&
        this.db
          .prepare('SELECT 1 FROM user_blocks WHERE blocker_account_id = ? AND blocked_account_id = ?')
          .get(row.id, params.viewerAccountId),
    );

    const card = this.mapCard(row, params.viewerAccountId);
    const canViewDetails =
      isSelf ||
      (!isBlockedByTarget &&
        (privacy.profileVisibility === 'public' ||
          (privacy.profileVisibility === 'friends' && isFriend)));

    if (!canViewDetails) {
      return {
        accountId: row.id,
        username: row.username,
        displayName: row.display_name,
        photoUrl: row.photo_url,
        role: row.role,
        visibility: privacy.profileVisibility,
        restricted: true,
        online: null,
        joinedAt: row.created_at,
        isSelf,
        isFriend,
        isBlocked,
        isBlockedByTarget,
        requestState: card.requestState ?? 'none',
        pendingRequestId: card.pendingRequestId ?? null,
        stats: null,
        achievements: null,
        recentActivity: null,
      };
    }

    const totalXp = Number(row.xp ?? 0);
    const rankInfo = computeCareerRank(totalXp);
    const caseCounts = this.getCompletedCasesCount(row.owner_token_hash);
    const dayKey = getUtcDayKey();
    const weekKey = getUtcIsoWeekKey();
    const daily = this.queryAggregatedLeaderboard('day_key', dayKey, row.id, row.owner_token_hash, 50);
    const weekly = this.queryAggregatedLeaderboard('week_key', weekKey, row.id, row.owner_token_hash, 50);

    const roomsHostedRow = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM coop_rooms WHERE host_token_hash = ?')
      .get(row.owner_token_hash) as { cnt: number };
    const roomsJoinedRow = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM coop_room_members WHERE member_token_hash = ? AND role = ?')
      .get(row.owner_token_hash, 'investigator') as { cnt: number };

    const showStats = isSelf || privacy.showStats;
    const showAchievements = isSelf || privacy.showAchievements;
    const showActivity = isSelf || privacy.showActivity;

    const activityRows = showActivity
      ? (this.db
          .prepare(
            `SELECT id, kind, summary, case_id, created_at
             FROM activity_events
             WHERE account_id = ?
             ORDER BY created_at DESC
             LIMIT 12`,
          )
          .all(row.id) as Array<{
          id: string;
          kind: string;
          summary: string;
          case_id: string | null;
          created_at: string;
        }>)
      : [];

    return {
      accountId: row.id,
      username: row.username,
      displayName: row.display_name,
      photoUrl: row.photo_url,
      role: row.role,
      visibility: privacy.profileVisibility,
      restricted: false,
      online: isSelf ? true : toOnlineFlag(row.show_online_status, row.last_active_at),
      joinedAt: row.created_at,
      isSelf,
      isFriend,
      isBlocked,
      isBlockedByTarget,
      requestState: card.requestState ?? 'none',
      pendingRequestId: card.pendingRequestId ?? null,
      stats: showStats
        ? {
            totalXp,
            level: rankInfo.level,
            careerTitle: rankInfo.title,
            progressPercent: rankInfo.progressPercent,
            nextRankXp: rankInfo.nextRankXp,
            casesCompleted: caseCounts.completed,
            totalWins: caseCounts.wins,
            perfectCases: caseCounts.perfect,
            dailyRank: daily.yourRank?.rank ?? null,
            dailyXp: daily.yourRank?.xpEarned ?? 0,
            weeklyRank: weekly.yourRank?.rank ?? null,
            weeklyXp: weekly.yourRank?.xpEarned ?? 0,
            roomsHosted: Number(roomsHostedRow?.cnt ?? 0),
            roomsJoined: Number(roomsJoinedRow?.cnt ?? 0),
          }
        : null,
      achievements: showAchievements
        ? safeJsonParse<AchievementId[]>(row.achievements_json, [])
        : null,
      recentActivity: showActivity
        ? activityRows.map((a) => ({
            id: a.id,
            kind: a.kind,
            summary: a.summary,
            caseId: a.case_id,
            createdAt: a.created_at,
          }))
        : null,
    };
  }

  async searchPlayers(params: {
    query: string;
    viewerAccountId: string;
    limit?: number;
  }): Promise<PublicPlayerCard[]> {
    const cleaned = params.query.trim().toLowerCase().replace(/^@/, '');
    if (cleaned.length < 1) return [];
    const safeLike = `%${cleaned.replace(/[%_\\]/g, '\\$&')}%`;
    const limit = Math.max(1, Math.min(30, params.limit ?? 20));

    const rows = this.db
      .prepare(
        `SELECT a.id, a.owner_token_hash, a.username, a.display_name, a.photo_url, a.role, a.status, a.created_at,
                COALESCE(p.xp, 0) AS xp, COALESCE(p.achievements_json, '[]') AS achievements_json,
                u.show_online_status, u.last_active_at
         FROM accounts a
         LEFT JOIN players p ON p.token_hash = a.owner_token_hash
         LEFT JOIN user_privacy_settings u ON u.account_id = a.id
         WHERE a.status = 'active'
           AND a.id <> ?
           AND (LOWER(COALESCE(a.username, '')) LIKE ? ESCAPE '\\' OR LOWER(a.display_name) LIKE ? ESCAPE '\\')
           AND NOT EXISTS (
             SELECT 1 FROM user_blocks b
             WHERE (b.blocker_account_id = a.id AND b.blocked_account_id = ?)
           )
         ORDER BY
           CASE WHEN LOWER(COALESCE(a.username, '')) = ? THEN 0 ELSE 1 END,
           COALESCE(p.xp, 0) DESC
         LIMIT ?`,
      )
      .all(params.viewerAccountId, safeLike, safeLike, params.viewerAccountId, cleaned, limit) as unknown as AccountCardRow[];

    return rows.map((row) => this.mapCard(row, params.viewerAccountId));
  }

  // --- Friends & Blocks ---
  async listFriends(accountId: string, search?: string): Promise<PublicPlayerCard[]> {
    const cleaned = (search ?? '').trim().toLowerCase().replace(/^@/, '');
    const rows = this.db
      .prepare(
        `SELECT a.id, a.owner_token_hash, a.username, a.display_name, a.photo_url, a.role, a.status, a.created_at,
                COALESCE(p.xp, 0) AS xp, COALESCE(p.achievements_json, '[]') AS achievements_json,
                u.show_online_status, u.last_active_at
         FROM friendships f
         JOIN accounts a ON a.id = CASE WHEN f.account_a_id = ? THEN f.account_b_id ELSE f.account_a_id END
         LEFT JOIN players p ON p.token_hash = a.owner_token_hash
         LEFT JOIN user_privacy_settings u ON u.account_id = a.id
         WHERE (f.account_a_id = ? OR f.account_b_id = ?)
           AND a.status = 'active'
         ORDER BY LOWER(a.display_name) ASC`,
      )
      .all(accountId, accountId, accountId) as unknown as AccountCardRow[];

    return rows
      .filter((r) => {
        if (!cleaned) return true;
        return (
          (r.username ?? '').toLowerCase().includes(cleaned) ||
          r.display_name.toLowerCase().includes(cleaned)
        );
      })
      .map((r) => ({ ...this.mapCard(r, accountId), isFriend: true, requestState: 'none' as const }));
  }

  async listFriendRequests(accountId: string): Promise<{
    incoming: FriendRequestRecord[];
    outgoing: FriendRequestRecord[];
  }> {
    const rows = this.db
      .prepare(
        `SELECT fr.id, fr.sender_account_id, fr.recipient_account_id, fr.status, fr.created_at, fr.responded_at
         FROM friend_requests fr
         WHERE fr.status = 'pending'
           AND (fr.sender_account_id = ? OR fr.recipient_account_id = ?)
         ORDER BY fr.created_at DESC`,
      )
      .all(accountId, accountId) as Array<{
      id: string;
      sender_account_id: string;
      recipient_account_id: string;
      status: FriendRequestRecord['status'];
      created_at: string;
      responded_at: string | null;
    }>;

    const incoming: FriendRequestRecord[] = [];
    const outgoing: FriendRequestRecord[] = [];
    for (const r of rows) {
      const isIncoming = r.recipient_account_id === accountId;
      const otherId = isIncoming ? r.sender_account_id : r.recipient_account_id;
      const otherRow = this.loadCardRow(otherId);
      if (!otherRow || otherRow.status !== 'active') continue;
      const rec: FriendRequestRecord = {
        id: r.id,
        direction: isIncoming ? 'incoming' : 'outgoing',
        status: r.status,
        player: this.mapCard(otherRow, accountId),
        createdAt: r.created_at,
        respondedAt: r.responded_at,
      };
      if (isIncoming) incoming.push(rec);
      else outgoing.push(rec);
    }
    return { incoming, outgoing };
  }

  async sendFriendRequest(
    senderAccountId: string,
    recipientAccountId: string,
  ): Promise<FriendRequestRecord> {
    if (senderAccountId === recipientAccountId) {
      throw new SocialError(400, 'SELF_FRIEND_REQUEST', 'You cannot send a friend request to yourself.');
    }

    const sender = this.loadCardRow(senderAccountId);
    const recipient = this.loadCardRow(recipientAccountId);
    if (!sender || !recipient || recipient.status !== 'active') {
      throw new SocialError(404, 'PLAYER_NOT_FOUND', 'Player account not found.');
    }
    if (this.isBlockedBetweenSync(senderAccountId, recipientAccountId)) {
      throw new SocialError(403, 'USER_BLOCKED', 'Friend request cannot be sent because one player has blocked the other.');
    }
    const targetPrivacy = mapPrivacyRow(this.ensurePrivacyRow(recipientAccountId));
    if (!targetPrivacy.allowFriendRequests) {
      throw new SocialError(403, 'REQUESTS_DISABLED', 'This player is not accepting friend requests.');
    }
    if (this.areFriendsSync(senderAccountId, recipientAccountId)) {
      throw new SocialError(409, 'ALREADY_FRIENDS', 'You are already friends with this player.');
    }

    const existingAny = this.db
      .prepare(
        `SELECT id, sender_account_id FROM friend_requests
         WHERE status = 'pending'
           AND ((sender_account_id = ? AND recipient_account_id = ?)
             OR (sender_account_id = ? AND recipient_account_id = ?))
         LIMIT 1`,
      )
      .get(senderAccountId, recipientAccountId, recipientAccountId, senderAccountId) as
      | { id: string; sender_account_id: string }
      | undefined;

    if (existingAny) {
      if (existingAny.sender_account_id === senderAccountId) {
        throw new SocialError(409, 'REQUEST_EXISTS', 'Friend request already pending.');
      }
      throw new SocialError(
        409,
        'INCOMING_REQUEST_EXISTS',
        'This player already sent you a friend request. Check your Requests tab to accept it.',
      );
    }

    const id = `fr_${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      this.db
        .prepare(
          `INSERT INTO friend_requests (id, sender_account_id, recipient_account_id, status, created_at)
           VALUES (?, ?, ?, 'pending', ?)`,
        )
        .run(id, senderAccountId, recipientAccountId, now);

      this.createNotificationSync({
        recipientAccountId,
        kind: 'friend_request',
        title: 'New Friend Request',
        body: `${sender.display_name}${sender.username ? ` (@${sender.username})` : ''} wants to connect.`,
        actorAccountId: senderAccountId,
        linkHash: '#/friends',
        dedupeKey: `fr_in_${id}`,
      });
      this.db.exec('COMMIT;');
    } catch (err) {
      try {
        this.db.exec('ROLLBACK;');
      } catch {
        // ignore
      }
      throw err;
    }

    return {
      id,
      direction: 'outgoing',
      status: 'pending',
      player: this.mapCard(recipient, senderAccountId),
      createdAt: now,
      respondedAt: null,
    };
  }

  async respondFriendRequest(params: {
    requestId: string;
    actorAccountId: string;
    action: 'accept' | 'reject' | 'cancel';
  }): Promise<{ status: 'accepted' | 'rejected' | 'cancelled'; otherAccountId: string }> {
    const now = new Date().toISOString();
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const req = this.db
        .prepare(
          'SELECT id, sender_account_id, recipient_account_id, status FROM friend_requests WHERE id = ?',
        )
        .get(params.requestId) as
        | { id: string; sender_account_id: string; recipient_account_id: string; status: string }
        | undefined;
      if (!req || req.status !== 'pending') {
        this.db.exec('ROLLBACK;');
        throw new SocialError(404, 'REQUEST_NOT_FOUND', 'Pending friend request not found.');
      }

      if (params.action === 'cancel') {
        if (req.sender_account_id !== params.actorAccountId) {
          this.db.exec('ROLLBACK;');
          throw new SocialError(403, 'FORBIDDEN', 'Only the sender can cancel this request.');
        }
        this.db
          .prepare(`UPDATE friend_requests SET status = 'cancelled', responded_at = ? WHERE id = ?`)
          .run(now, req.id);
        this.db.exec('COMMIT;');
        return { status: 'cancelled', otherAccountId: req.recipient_account_id };
      }

      if (req.recipient_account_id !== params.actorAccountId) {
        this.db.exec('ROLLBACK;');
        throw new SocialError(403, 'FORBIDDEN', 'Only the recipient can respond to this request.');
      }

      if (params.action === 'reject') {
        this.db
          .prepare(`UPDATE friend_requests SET status = 'rejected', responded_at = ? WHERE id = ?`)
          .run(now, req.id);
        this.db.exec('COMMIT;');
        return { status: 'rejected', otherAccountId: req.sender_account_id };
      }

      if (this.isBlockedBetweenSync(req.sender_account_id, req.recipient_account_id)) {
        this.db.exec('ROLLBACK;');
        throw new SocialError(403, 'USER_BLOCKED', 'Cannot accept a request from a blocked player.');
      }

      const [a, b] = pairAccounts(req.sender_account_id, req.recipient_account_id);
      this.db
        .prepare(`UPDATE friend_requests SET status = 'accepted', responded_at = ? WHERE id = ?`)
        .run(now, req.id);
      this.db
        .prepare(`INSERT OR IGNORE INTO friendships (account_a_id, account_b_id, created_at) VALUES (?, ?, ?)`)
        .run(a, b, now);

      const acceptor = this.loadCardRow(params.actorAccountId);
      this.createNotificationSync({
        recipientAccountId: req.sender_account_id,
        kind: 'friend_accepted',
        title: 'Friend Request Accepted',
        body: `${acceptor?.display_name ?? 'An investigator'} accepted your friend request.`,
        actorAccountId: params.actorAccountId,
        linkHash: '#/friends',
        dedupeKey: `fr_acc_${req.id}`,
      });

      this.db.exec('COMMIT;');
      return { status: 'accepted', otherAccountId: req.sender_account_id };
    } catch (err) {
      try {
        this.db.exec('ROLLBACK;');
      } catch {
        // ignore
      }
      throw err;
    }
  }

  async removeFriend(accountId: string, friendAccountId: string): Promise<boolean> {
    const [a, b] = pairAccounts(accountId, friendAccountId);
    const res = this.db
      .prepare('DELETE FROM friendships WHERE account_a_id = ? AND account_b_id = ?')
      .run(a, b);
    return Number(res.changes) > 0;
  }

  async areFriends(accountA: string, accountB: string): Promise<boolean> {
    return this.areFriendsSync(accountA, accountB);
  }

  async blockUser(blockerAccountId: string, blockedAccountId: string, reason?: string): Promise<void> {
    if (blockerAccountId === blockedAccountId) {
      throw new SocialError(400, 'SELF_BLOCK', 'You cannot block yourself.');
    }
    const target = this.loadCardRow(blockedAccountId);
    if (!target) {
      throw new SocialError(404, 'PLAYER_NOT_FOUND', 'Player account not found.');
    }
    const now = new Date().toISOString();
    const [a, b] = pairAccounts(blockerAccountId, blockedAccountId);

    this.db.exec('BEGIN IMMEDIATE;');
    try {
      this.db
        .prepare(
          `INSERT INTO user_blocks (blocker_account_id, blocked_account_id, reason, created_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(blocker_account_id, blocked_account_id) DO UPDATE SET reason = excluded.reason`,
        )
        .run(blockerAccountId, blockedAccountId, reason?.slice(0, 120) ?? null, now);
      this.db
        .prepare('DELETE FROM friendships WHERE account_a_id = ? AND account_b_id = ?')
        .run(a, b);
      this.db
        .prepare(
          `UPDATE friend_requests
           SET status = 'cancelled', responded_at = ?
           WHERE status = 'pending'
             AND ((sender_account_id = ? AND recipient_account_id = ?)
               OR (sender_account_id = ? AND recipient_account_id = ?))`,
        )
        .run(now, blockerAccountId, blockedAccountId, blockedAccountId, blockerAccountId);
      this.db.exec('COMMIT;');
    } catch (err) {
      try {
        this.db.exec('ROLLBACK;');
      } catch {
        // ignore
      }
      throw err;
    }
  }

  async unblockUser(blockerAccountId: string, blockedAccountId: string): Promise<boolean> {
    const res = this.db
      .prepare('DELETE FROM user_blocks WHERE blocker_account_id = ? AND blocked_account_id = ?')
      .run(blockerAccountId, blockedAccountId);
    return Number(res.changes) > 0;
  }

  async listBlockedUsers(blockerAccountId: string): Promise<BlockedUserRecord[]> {
    const rows = this.db
      .prepare(
        `SELECT a.id, a.username, a.display_name, a.photo_url, b.created_at
         FROM user_blocks b
         JOIN accounts a ON a.id = b.blocked_account_id
         WHERE b.blocker_account_id = ?
         ORDER BY b.created_at DESC`,
      )
      .all(blockerAccountId) as Array<{
      id: string;
      username: string | null;
      display_name: string;
      photo_url: string | null;
      created_at: string;
    }>;
    return rows.map((r) => ({
      accountId: r.id,
      username: r.username,
      displayName: r.display_name,
      photoUrl: r.photo_url,
      blockedAt: r.created_at,
    }));
  }

  async isBlockedBetween(accountA: string, accountB: string): Promise<boolean> {
    return this.isBlockedBetweenSync(accountA, accountB);
  }

  // --- Private 1:1 Chat ---
  private buildConversationSummary(
    conv: {
      id: string;
      participant_a_id: string;
      participant_b_id: string;
      last_message_at: string | null;
      last_message_preview: string;
      participant_a_last_read_id: number;
      participant_b_last_read_id: number;
    },
    viewerAccountId: string,
  ): ConversationSummary | null {
    const isA = conv.participant_a_id === viewerAccountId;
    const otherId = isA ? conv.participant_b_id : conv.participant_a_id;
    const otherRow = this.loadCardRow(otherId);
    if (!otherRow) return null;
    const lastRead = isA ? Number(conv.participant_a_last_read_id) : Number(conv.participant_b_last_read_id);
    const unreadRow = this.db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM private_messages
         WHERE conversation_id = ? AND sender_account_id <> ? AND message_id > ?`,
      )
      .get(conv.id, viewerAccountId, lastRead) as { cnt: number };

    return {
      id: conv.id,
      otherPlayer: this.mapCard(otherRow, viewerAccountId),
      lastMessagePreview: conv.last_message_preview,
      lastMessageAt: conv.last_message_at,
      unreadCount: Number(unreadRow?.cnt ?? 0),
      isBlocked: this.isBlockedBetweenSync(viewerAccountId, otherId),
      isFriend: this.areFriendsSync(viewerAccountId, otherId),
    };
  }

  async getOrCreateConversation(accountA: string, accountB: string): Promise<ConversationSummary> {
    if (accountA === accountB) {
      throw new SocialError(400, 'SELF_CONVERSATION', 'Cannot start a private chat with yourself.');
    }
    if (this.isBlockedBetweenSync(accountA, accountB)) {
      throw new SocialError(403, 'USER_BLOCKED', 'Cannot message a blocked player.');
    }
    if (!this.areFriendsSync(accountA, accountB)) {
      throw new SocialError(
        403,
        'FRIENDS_ONLY',
        'Add this player as a friend first to exchange private messages.',
      );
    }

    const [p1, p2] = pairAccounts(accountA, accountB);
    let conv = this.db
      .prepare('SELECT * FROM private_conversations WHERE participant_a_id = ? AND participant_b_id = ?')
      .get(p1, p2) as
      | {
          id: string;
          participant_a_id: string;
          participant_b_id: string;
          last_message_at: string | null;
          last_message_preview: string;
          participant_a_last_read_id: number;
          participant_b_last_read_id: number;
        }
      | undefined;

    if (!conv) {
      const id = `conv_${crypto.randomUUID()}`;
      const now = new Date().toISOString();
      this.db
        .prepare(
          `INSERT INTO private_conversations (id, participant_a_id, participant_b_id, created_at)
           VALUES (?, ?, ?, ?)`,
        )
        .run(id, p1, p2, now);
      conv = this.db
        .prepare('SELECT * FROM private_conversations WHERE id = ?')
        .get(id) as typeof conv;
    }

    const summary = this.buildConversationSummary(conv!, accountA);
    if (!summary) throw new SocialError(404, 'PLAYER_NOT_FOUND', 'Conversation participant not found.');
    return summary;
  }

  async listConversations(accountId: string, search?: string): Promise<ConversationSummary[]> {
    const cleaned = (search ?? '').trim().toLowerCase().replace(/^@/, '');
    const rows = this.db
      .prepare(
        `SELECT * FROM private_conversations
         WHERE participant_a_id = ? OR participant_b_id = ?
         ORDER BY COALESCE(last_message_at, created_at) DESC`,
      )
      .all(accountId, accountId) as Array<{
      id: string;
      participant_a_id: string;
      participant_b_id: string;
      last_message_at: string | null;
      last_message_preview: string;
      participant_a_last_read_id: number;
      participant_b_last_read_id: number;
    }>;

    const out: ConversationSummary[] = [];
    for (const r of rows) {
      const s = this.buildConversationSummary(r, accountId);
      if (!s) continue;
      if (
        cleaned &&
        !(s.otherPlayer.username ?? '').toLowerCase().includes(cleaned) &&
        !s.otherPlayer.displayName.toLowerCase().includes(cleaned) &&
        !s.lastMessagePreview.toLowerCase().includes(cleaned)
      ) {
        continue;
      }
      out.push(s);
    }
    return out;
  }

  private requireConversationParticipant(conversationId: string, accountId: string) {
    const conv = this.db
      .prepare('SELECT * FROM private_conversations WHERE id = ?')
      .get(conversationId) as
      | {
          id: string;
          participant_a_id: string;
          participant_b_id: string;
          participant_a_last_read_id: number;
          participant_b_last_read_id: number;
        }
      | undefined;
    if (!conv) {
      throw new SocialError(404, 'CONVERSATION_NOT_FOUND', 'Conversation not found.');
    }
    if (conv.participant_a_id !== accountId && conv.participant_b_id !== accountId) {
      throw new SocialError(403, 'CONVERSATION_FORBIDDEN', 'You are not a participant in this conversation.');
    }
    return conv;
  }

  async listPrivateMessages(params: {
    conversationId: string;
    viewerAccountId: string;
    afterMessageId?: number;
    beforeMessageId?: number;
    limit?: number;
  }): Promise<PrivateMessageRecord[]> {
    const conv = this.requireConversationParticipant(params.conversationId, params.viewerAccountId);
    const otherLastRead =
      conv.participant_a_id === params.viewerAccountId
        ? Number(conv.participant_b_last_read_id)
        : Number(conv.participant_a_last_read_id);
    const limit = Math.max(1, Math.min(100, params.limit ?? 50));

    let rows: Array<{
      message_id: number;
      conversation_id: string;
      sender_account_id: string;
      body: string;
      created_at: string;
      username: string | null;
      display_name: string;
      photo_url: string | null;
    }>;

    if (params.afterMessageId && params.afterMessageId > 0) {
      rows = this.db
        .prepare(
          `SELECT m.message_id, m.conversation_id, m.sender_account_id, m.body, m.created_at,
                  a.username, a.display_name, a.photo_url
           FROM private_messages m
           JOIN accounts a ON a.id = m.sender_account_id
           WHERE m.conversation_id = ? AND m.message_id > ?
           ORDER BY m.message_id ASC
           LIMIT ?`,
        )
        .all(params.conversationId, params.afterMessageId, limit) as typeof rows;
    } else if (params.beforeMessageId && params.beforeMessageId > 0) {
      rows = (
        this.db
          .prepare(
            `SELECT m.message_id, m.conversation_id, m.sender_account_id, m.body, m.created_at,
                    a.username, a.display_name, a.photo_url
             FROM private_messages m
             JOIN accounts a ON a.id = m.sender_account_id
             WHERE m.conversation_id = ? AND m.message_id < ?
             ORDER BY m.message_id DESC
             LIMIT ?`,
          )
          .all(params.conversationId, params.beforeMessageId, limit) as typeof rows
      ).reverse();
    } else {
      rows = (
        this.db
          .prepare(
            `SELECT m.message_id, m.conversation_id, m.sender_account_id, m.body, m.created_at,
                    a.username, a.display_name, a.photo_url
             FROM private_messages m
             JOIN accounts a ON a.id = m.sender_account_id
             WHERE m.conversation_id = ?
             ORDER BY m.message_id DESC
             LIMIT ?`,
          )
          .all(params.conversationId, limit) as typeof rows
      ).reverse();
    }

    return rows.map((r) => {
      const isYou = r.sender_account_id === params.viewerAccountId;
      return {
        messageId: Number(r.message_id),
        conversationId: r.conversation_id,
        senderAccountId: r.sender_account_id,
        senderUsername: r.username,
        senderDisplayName: r.display_name,
        senderPhotoUrl: r.photo_url,
        isYou,
        body: r.body,
        deliveryState: isYou && otherLastRead >= Number(r.message_id) ? 'read' : 'sent',
        createdAt: r.created_at,
      };
    });
  }

  async sendPrivateMessage(params: {
    conversationId: string;
    senderAccountId: string;
    body: string;
    clientMsgId?: string | null;
  }): Promise<PrivateMessageRecord> {
    this.assertNotMutedSync(params.senderAccountId);
    const conv = this.requireConversationParticipant(params.conversationId, params.senderAccountId);
    const otherId =
      conv.participant_a_id === params.senderAccountId
        ? conv.participant_b_id
        : conv.participant_a_id;

    if (this.isBlockedBetweenSync(params.senderAccountId, otherId)) {
      throw new SocialError(403, 'USER_BLOCKED', 'Cannot send messages because a block is active.');
    }
    if (!this.areFriendsSync(params.senderAccountId, otherId)) {
      throw new SocialError(403, 'FRIENDS_ONLY', 'You can only send private messages to accepted friends.');
    }

    const sender = this.loadCardRow(params.senderAccountId);
    if (!sender) throw new SocialError(404, 'SENDER_NOT_FOUND', 'Account not found.');

    if (params.clientMsgId) {
      const existing = this.db
        .prepare(
          `SELECT message_id, created_at FROM private_messages
           WHERE conversation_id = ? AND sender_account_id = ? AND client_msg_id = ?`,
        )
        .get(params.conversationId, params.senderAccountId, params.clientMsgId) as
        | { message_id: number; created_at: string }
        | undefined;
      if (existing) {
        return {
          messageId: Number(existing.message_id),
          conversationId: params.conversationId,
          senderAccountId: params.senderAccountId,
          senderUsername: sender.username,
          senderDisplayName: sender.display_name,
          senderPhotoUrl: sender.photo_url,
          isYou: true,
          body: params.body,
          deliveryState: 'sent',
          createdAt: existing.created_at,
        };
      }
    }

    const now = new Date().toISOString();
    let messageId = 0;
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const ins = this.db
        .prepare(
          `INSERT INTO private_messages (conversation_id, sender_account_id, body, client_msg_id, created_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(
          params.conversationId,
          params.senderAccountId,
          params.body,
          params.clientMsgId ?? null,
          now,
        );
      messageId = Number(ins.lastInsertRowid);
      const preview = buildMessagePreview(params.body);
      if (conv.participant_a_id === params.senderAccountId) {
        this.db
          .prepare(
            `UPDATE private_conversations
             SET last_message_at = ?, last_message_preview = ?, participant_a_last_read_id = MAX(participant_a_last_read_id, ?)
             WHERE id = ?`,
          )
          .run(now, preview, messageId, params.conversationId);
      } else {
        this.db
          .prepare(
            `UPDATE private_conversations
             SET last_message_at = ?, last_message_preview = ?, participant_b_last_read_id = MAX(participant_b_last_read_id, ?)
             WHERE id = ?`,
          )
          .run(now, preview, messageId, params.conversationId);
      }

      this.createNotificationSync({
        recipientAccountId: otherId,
        kind: 'private_message',
        title: `Message from ${sender.display_name}`,
        body: preview,
        actorAccountId: params.senderAccountId,
        linkHash: `#/messages/${encodeURIComponent(params.conversationId)}`,
        dedupeKey: `pm_${params.conversationId}_${messageId}`,
      });
      this.db.exec('COMMIT;');
    } catch (err) {
      try {
        this.db.exec('ROLLBACK;');
      } catch {
        // ignore
      }
      throw err;
    }

    return {
      messageId,
      conversationId: params.conversationId,
      senderAccountId: params.senderAccountId,
      senderUsername: sender.username,
      senderDisplayName: sender.display_name,
      senderPhotoUrl: sender.photo_url,
      isYou: true,
      body: params.body,
      deliveryState: 'sent',
      createdAt: now,
    };
  }

  async markConversationRead(
    conversationId: string,
    readerAccountId: string,
    upToMessageId: number,
  ): Promise<void> {
    const conv = this.requireConversationParticipant(conversationId, readerAccountId);
    const safeId = Math.max(0, Math.floor(upToMessageId));
    if (conv.participant_a_id === readerAccountId) {
      this.db
        .prepare(
          'UPDATE private_conversations SET participant_a_last_read_id = MAX(participant_a_last_read_id, ?) WHERE id = ?',
        )
        .run(safeId, conversationId);
    } else {
      this.db
        .prepare(
          'UPDATE private_conversations SET participant_b_last_read_id = MAX(participant_b_last_read_id, ?) WHERE id = ?',
        )
        .run(safeId, conversationId);
    }
  }

  async getUnreadMessageCount(accountId: string): Promise<number> {
    const rows = this.db
      .prepare(
        `SELECT id, participant_a_id, participant_a_last_read_id, participant_b_last_read_id
         FROM private_conversations
         WHERE participant_a_id = ? OR participant_b_id = ?`,
      )
      .all(accountId, accountId) as Array<{
      id: string;
      participant_a_id: string;
      participant_a_last_read_id: number;
      participant_b_last_read_id: number;
    }>;
    let total = 0;
    for (const r of rows) {
      const lastRead =
        r.participant_a_id === accountId
          ? Number(r.participant_a_last_read_id)
          : Number(r.participant_b_last_read_id);
      const cnt = this.db
        .prepare(
          'SELECT COUNT(*) AS cnt FROM private_messages WHERE conversation_id = ? AND sender_account_id <> ? AND message_id > ?',
        )
        .get(r.id, accountId, lastRead) as { cnt: number };
      total += Number(cnt?.cnt ?? 0);
    }
    return total;
  }

  // --- Global Community Chat ---
  async listGlobalMessages(params: {
    viewerAccountId: string | null;
    afterMessageId?: number;
    beforeMessageId?: number;
    limit?: number;
  }): Promise<GlobalChatMessageRecord[]> {
    const limit = Math.max(1, Math.min(100, params.limit ?? 50));
    const viewer = params.viewerAccountId ?? '';
    let rows: Array<{
      message_id: number;
      sender_account_id: string;
      body: string;
      created_at: string;
      username: string | null;
      display_name: string;
      photo_url: string | null;
      role: 'player' | 'admin';
    }>;

    const blockFilter = viewer
      ? `AND NOT EXISTS (
           SELECT 1 FROM user_blocks b
           WHERE b.blocker_account_id = ? AND b.blocked_account_id = g.sender_account_id
         )`
      : '';

    if (params.afterMessageId && params.afterMessageId > 0) {
      const args = viewer
        ? [params.afterMessageId, viewer, limit]
        : [params.afterMessageId, limit];
      rows = this.db
        .prepare(
          `SELECT g.message_id, g.sender_account_id, g.body, g.created_at,
                  a.username, a.display_name, a.photo_url, a.role
           FROM global_chat_messages g
           JOIN accounts a ON a.id = g.sender_account_id
           WHERE g.deleted_at IS NULL AND g.message_id > ? ${blockFilter}
           ORDER BY g.message_id ASC
           LIMIT ?`,
        )
        .all(...args) as typeof rows;
    } else if (params.beforeMessageId && params.beforeMessageId > 0) {
      const args = viewer
        ? [params.beforeMessageId, viewer, limit]
        : [params.beforeMessageId, limit];
      rows = (
        this.db
          .prepare(
            `SELECT g.message_id, g.sender_account_id, g.body, g.created_at,
                    a.username, a.display_name, a.photo_url, a.role
             FROM global_chat_messages g
             JOIN accounts a ON a.id = g.sender_account_id
             WHERE g.deleted_at IS NULL AND g.message_id < ? ${blockFilter}
             ORDER BY g.message_id DESC
             LIMIT ?`,
          )
          .all(...args) as typeof rows
      ).reverse();
    } else {
      const args = viewer ? [viewer, limit] : [limit];
      rows = (
        this.db
          .prepare(
            `SELECT g.message_id, g.sender_account_id, g.body, g.created_at,
                    a.username, a.display_name, a.photo_url, a.role
             FROM global_chat_messages g
             JOIN accounts a ON a.id = g.sender_account_id
             WHERE g.deleted_at IS NULL ${blockFilter}
             ORDER BY g.message_id DESC
             LIMIT ?`,
          )
          .all(...args) as typeof rows
      ).reverse();
    }

    return rows.map((r) => ({
      messageId: Number(r.message_id),
      senderAccountId: r.sender_account_id,
      senderUsername: r.username,
      senderDisplayName: r.display_name,
      senderPhotoUrl: r.photo_url,
      senderRole: r.role,
      isYou: Boolean(viewer && r.sender_account_id === viewer),
      body: r.body,
      createdAt: r.created_at,
    }));
  }

  async sendGlobalMessage(senderAccountId: string, body: string): Promise<GlobalChatMessageRecord> {
    this.assertNotMutedSync(senderAccountId);
    const sender = this.loadCardRow(senderAccountId);
    if (!sender || sender.status !== 'active') {
      throw new SocialError(404, 'SENDER_NOT_FOUND', 'Active account required.');
    }

    // Spam duplicate protection within last 10 seconds
    const prev = this.db
      .prepare(
        `SELECT body, created_at FROM global_chat_messages
         WHERE sender_account_id = ? AND deleted_at IS NULL
         ORDER BY message_id DESC LIMIT 1`,
      )
      .get(senderAccountId) as { body: string; created_at: string } | undefined;
    if (
      prev &&
      Date.now() - Date.parse(prev.created_at) < 10_000 &&
      prev.body.trim().toLowerCase() === body.trim().toLowerCase()
    ) {
      throw new SocialError(429, 'DUPLICATE_MESSAGE', 'Please wait before repeating the same message.');
    }

    const now = new Date().toISOString();
    const res = this.db
      .prepare(
        `INSERT INTO global_chat_messages (sender_account_id, body, created_at)
         VALUES (?, ?, ?)`,
      )
      .run(senderAccountId, body, now);
    const messageId = Number(res.lastInsertRowid);

    this.markGlobalChatReadSync(senderAccountId, messageId);

    // Trigger @mention notifications (bounded to 5 mentions, respecting blocks)
    const mentions = extractMentions(body);
    for (const uname of mentions) {
      const target = this.db
        .prepare(`SELECT id FROM accounts WHERE LOWER(username) = ? AND status = 'active' LIMIT 1`)
        .get(uname) as { id: string } | undefined;
      if (!target || target.id === senderAccountId) continue;
      if (this.isBlockedBetweenSync(senderAccountId, target.id)) continue;
      this.createNotificationSync({
        recipientAccountId: target.id,
        kind: 'global_mention',
        title: `${sender.display_name} mentioned you`,
        body: buildMessagePreview(body),
        actorAccountId: senderAccountId,
        linkHash: '#/chat',
        dedupeKey: `gm_${messageId}_${target.id}`,
      });
    }

    return {
      messageId,
      senderAccountId,
      senderUsername: sender.username,
      senderDisplayName: sender.display_name,
      senderPhotoUrl: sender.photo_url,
      senderRole: sender.role,
      isYou: true,
      body,
      createdAt: now,
    };
  }

  async deleteGlobalMessage(messageId: number, adminAccountId: string): Promise<boolean> {
    const now = new Date().toISOString();
    const res = this.db
      .prepare(
        `UPDATE global_chat_messages
         SET deleted_at = ?, deleted_by_account_id = ?
         WHERE message_id = ? AND deleted_at IS NULL`,
      )
      .run(now, adminAccountId, messageId);
    if (Number(res.changes) > 0) {
      this.db
        .prepare(
          `INSERT INTO audit_logs (id, actor_account_id, action, target_account_id, metadata_json, created_at)
           VALUES (?, ?, 'global_chat_message_deleted', NULL, ?, ?)`,
        )
        .run(`aud_${crypto.randomUUID()}`, adminAccountId, JSON.stringify({ messageId }), now);
      return true;
    }
    return false;
  }

  private markGlobalChatReadSync(accountId: string, upToMessageId: number): void {
    const safeId = Math.max(0, Math.floor(upToMessageId));
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO global_chat_reads (account_id, last_read_message_id, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(account_id) DO UPDATE SET
           last_read_message_id = MAX(last_read_message_id, excluded.last_read_message_id),
           updated_at = excluded.updated_at`,
      )
      .run(accountId, safeId, now);
  }

  async markGlobalChatRead(accountId: string, upToMessageId: number): Promise<void> {
    this.markGlobalChatReadSync(accountId, upToMessageId);
  }

  async getUnreadGlobalCount(accountId: string): Promise<number> {
    const cursorRow = this.db
      .prepare('SELECT last_read_message_id FROM global_chat_reads WHERE account_id = ?')
      .get(accountId) as { last_read_message_id: number } | undefined;
    const lastRead = Number(cursorRow?.last_read_message_id ?? 0);
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM global_chat_messages g
         WHERE g.deleted_at IS NULL
           AND g.sender_account_id <> ?
           AND g.message_id > ?
           AND NOT EXISTS (
             SELECT 1 FROM user_blocks b
             WHERE b.blocker_account_id = ? AND b.blocked_account_id = g.sender_account_id
           )`,
      )
      .get(accountId, lastRead, accountId) as { cnt: number };
    return Number(row?.cnt ?? 0);
  }

  // --- Multiplayer Room Chat ---
  async listRoomMessages(params: {
    roomCode: string;
    viewerTokenHash: string;
    afterMessageId?: number;
    limit?: number;
  }): Promise<CoopRoomChatMessage[]> {
    const code = params.roomCode.toUpperCase();
    const limit = Math.max(1, Math.min(200, params.limit ?? 100));
    let rows: Array<{
      message_id: number;
      room_code: string;
      sender_token_hash: string;
      sender_account_id: string | null;
      sender_display_name: string;
      sender_username: string | null;
      sender_photo_url: string | null;
      body: string;
      created_at: string;
    }>;

    if (params.afterMessageId && params.afterMessageId > 0) {
      rows = this.db
        .prepare(
          `SELECT * FROM coop_room_messages
           WHERE room_code = ? AND message_id > ?
           ORDER BY message_id ASC
           LIMIT ?`,
        )
        .all(code, params.afterMessageId, limit) as typeof rows;
    } else {
      rows = (
        this.db
          .prepare(
            `SELECT * FROM coop_room_messages
             WHERE room_code = ?
             ORDER BY message_id DESC
             LIMIT ?`,
          )
          .all(code, limit) as typeof rows
      ).reverse();
    }

    return rows.map((r) => ({
      messageId: Number(r.message_id),
      roomCode: r.room_code,
      senderAccountId: r.sender_account_id,
      senderDisplayName: r.sender_display_name,
      senderUsername: r.sender_username,
      senderPhotoUrl: r.sender_photo_url,
      isYou: r.sender_token_hash === params.viewerTokenHash,
      body: r.body,
      createdAt: r.created_at,
    }));
  }

  async sendRoomMessage(params: {
    roomCode: string;
    senderTokenHash: string;
    senderAccountId: string | null;
    senderDisplayName: string;
    senderUsername: string | null;
    senderPhotoUrl: string | null;
    body: string;
  }): Promise<{ message: CoopRoomChatMessage; roomEventId: number }> {
    if (params.senderAccountId) {
      this.assertNotMutedSync(params.senderAccountId);
    }
    const code = params.roomCode.toUpperCase();
    const now = new Date().toISOString();
    let messageId = 0;
    let roomEventId = 0;

    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const ins = this.db
        .prepare(
          `INSERT INTO coop_room_messages (
             room_code, sender_token_hash, sender_account_id, sender_display_name,
             sender_username, sender_photo_url, body, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          code,
          params.senderTokenHash,
          params.senderAccountId,
          params.senderDisplayName,
          params.senderUsername,
          params.senderPhotoUrl,
          params.body,
          now,
        );
      messageId = Number(ins.lastInsertRowid);

      // Bounded retention policy: 200 messages per room.
      this.db
        .prepare(
          `DELETE FROM coop_room_messages
           WHERE room_code = ?
             AND message_id NOT IN (
               SELECT message_id FROM coop_room_messages
               WHERE room_code = ?
               ORDER BY message_id DESC
               LIMIT ?
             )`,
        )
        .run(code, code, MAX_ROOM_CHAT_MESSAGES);

      // Emit chat_message event into existing cross-instance coop_room_events outbox.
      const evtRes = this.db
        .prepare(
          `INSERT INTO coop_room_events (room_code, event_type, payload_json, created_at)
           VALUES (?, 'chat_message', ?, ?)`,
        )
        .run(
          code,
          JSON.stringify({ messageId, senderDisplayName: params.senderDisplayName }),
          now,
        );
      roomEventId = Number(evtRes.lastInsertRowid);
      this.db
        .prepare('UPDATE coop_rooms SET updated_at = ? WHERE room_code = ?')
        .run(now, code);

      this.db.exec('COMMIT;');
    } catch (err) {
      try {
        this.db.exec('ROLLBACK;');
      } catch {
        // ignore
      }
      throw err;
    }

    return {
      message: {
        messageId,
        roomCode: code,
        senderAccountId: params.senderAccountId,
        senderDisplayName: params.senderDisplayName,
        senderUsername: params.senderUsername,
        senderPhotoUrl: params.senderPhotoUrl,
        isYou: true,
        body: params.body,
        createdAt: now,
      },
      roomEventId,
    };
  }

  // --- Notifications ---
  async createNotification(input: {
    recipientAccountId: string;
    kind: NotificationKind;
    title: string;
    body: string;
    actorAccountId?: string | null;
    linkHash?: string | null;
    dedupeKey?: string | null;
  }): Promise<NotificationRecord | null> {
    return this.createNotificationSync(input);
  }

  async listNotifications(accountId: string, limit = 40): Promise<{
    notifications: NotificationRecord[];
    unreadCount: number;
  }> {
    const safeLimit = Math.max(1, Math.min(100, limit));
    const rows = this.db
      .prepare(
        `SELECT n.*, a.username AS actor_username, a.display_name AS actor_display_name
         FROM notifications n
         LEFT JOIN accounts a ON a.id = n.actor_account_id
         WHERE n.recipient_account_id = ?
         ORDER BY n.created_at DESC
         LIMIT ?`,
      )
      .all(accountId, safeLimit) as Array<{
      id: string;
      kind: NotificationKind;
      title: string;
      body: string;
      actor_account_id: string | null;
      actor_username: string | null;
      actor_display_name: string | null;
      link_hash: string | null;
      is_read: number;
      read_at: string | null;
      created_at: string;
    }>;

    const unreadRow = this.db
      .prepare(
        'SELECT COUNT(*) AS cnt FROM notifications WHERE recipient_account_id = ? AND is_read = 0',
      )
      .get(accountId) as { cnt: number };

    return {
      notifications: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        title: r.title,
        body: r.body,
        actorAccountId: r.actor_account_id,
        actorUsername: r.actor_username,
        actorDisplayName: r.actor_display_name,
        linkHash: r.link_hash,
        isRead: r.is_read === 1,
        readAt: r.read_at,
        createdAt: r.created_at,
      })),
      unreadCount: Number(unreadRow?.cnt ?? 0),
    };
  }

  async markNotificationRead(accountId: string, notificationId: string): Promise<boolean> {
    const now = new Date().toISOString();
    const res = this.db
      .prepare(
        `UPDATE notifications
         SET is_read = 1, read_at = ?
         WHERE id = ? AND recipient_account_id = ? AND is_read = 0`,
      )
      .run(now, notificationId, accountId);
    return Number(res.changes) > 0;
  }

  async markAllNotificationsRead(accountId: string): Promise<number> {
    const now = new Date().toISOString();
    const res = this.db
      .prepare(
        'UPDATE notifications SET is_read = 1, read_at = ? WHERE recipient_account_id = ? AND is_read = 0',
      )
      .run(now, accountId);
    return Number(res.changes);
  }

  async getStreamSummary(accountId: string): Promise<SocialStreamSummary> {
    const notifRow = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM notifications WHERE recipient_account_id = ? AND is_read = 0')
      .get(accountId) as { cnt: number };
    const reqRow = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM friend_requests WHERE recipient_account_id = ? AND status = ?')
      .get(accountId, 'pending') as { cnt: number };
    const latestGm = this.db
      .prepare('SELECT COALESCE(MAX(message_id), 0) AS max_id FROM global_chat_messages WHERE deleted_at IS NULL')
      .get() as { max_id: number };
    const latestPm = this.db
      .prepare(
        `SELECT COALESCE(MAX(m.message_id), 0) AS max_id
         FROM private_messages m
         JOIN private_conversations c ON c.id = m.conversation_id
         WHERE c.participant_a_id = ? OR c.participant_b_id = ?`,
      )
      .get(accountId, accountId) as { max_id: number };

    return {
      unreadNotifications: Number(notifRow?.cnt ?? 0),
      unreadMessages: await this.getUnreadMessageCount(accountId),
      unreadGlobalChat: await this.getUnreadGlobalCount(accountId),
      pendingFriendRequests: Number(reqRow?.cnt ?? 0),
      latestGlobalMessageId: Number(latestGm?.max_id ?? 0),
      latestPrivateMessageId: Number(latestPm?.max_id ?? 0),
    };
  }

  // --- Reports & Admin Moderation ---
  async createReport(input: {
    reporterAccountId: string;
    targetAccountId?: string | null;
    surface: ReportSurface;
    messageId?: string | null;
    conversationOrRoomId?: string | null;
    reason: string;
    details?: string;
  }): Promise<MessageReportRecord> {
    if (input.targetAccountId && input.targetAccountId === input.reporterAccountId) {
      throw new SocialError(400, 'SELF_REPORT', 'You cannot report yourself.');
    }
    const id = `rpt_${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO message_reports (
           id, reporter_account_id, target_account_id, surface, message_id,
           conversation_or_room_id, reason, details, status, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)`,
      )
      .run(
        id,
        input.reporterAccountId,
        input.targetAccountId ?? null,
        input.surface,
        input.messageId ?? null,
        input.conversationOrRoomId ?? null,
        input.reason.slice(0, 80),
        (input.details ?? '').slice(0, 600),
        now,
      );

    const reporter = this.loadCardRow(input.reporterAccountId);
    const target = input.targetAccountId ? this.loadCardRow(input.targetAccountId) : undefined;
    return {
      id,
      reporterAccountId: input.reporterAccountId,
      reporterUsername: reporter?.username ?? null,
      reporterDisplayName: reporter?.display_name ?? 'Investigator',
      targetAccountId: input.targetAccountId ?? null,
      targetUsername: target?.username ?? null,
      targetDisplayName: target?.display_name ?? null,
      surface: input.surface,
      messageId: input.messageId ?? null,
      conversationOrRoomId: input.conversationOrRoomId ?? null,
      reason: input.reason.slice(0, 80),
      details: (input.details ?? '').slice(0, 600),
      status: 'open',
      reviewedByAccountId: null,
      reviewedAt: null,
      resolutionNote: null,
      createdAt: now,
    };
  }

  async listReports(status?: ReportStatus, limit = 50): Promise<MessageReportRecord[]> {
    const safeLimit = Math.max(1, Math.min(100, limit));
    const whereClause = status ? 'WHERE r.status = ?' : '';
    const args = status ? [status, safeLimit] : [safeLimit];
    const rows = this.db
      .prepare(
        `SELECT r.*,
                rep.username AS reporter_username, rep.display_name AS reporter_display_name,
                tgt.username AS target_username, tgt.display_name AS target_display_name
         FROM message_reports r
         JOIN accounts rep ON rep.id = r.reporter_account_id
         LEFT JOIN accounts tgt ON tgt.id = r.target_account_id
         ${whereClause}
         ORDER BY r.created_at DESC
         LIMIT ?`,
      )
      .all(...args) as Array<{
      id: string;
      reporter_account_id: string;
      reporter_username: string | null;
      reporter_display_name: string;
      target_account_id: string | null;
      target_username: string | null;
      target_display_name: string | null;
      surface: ReportSurface;
      message_id: string | null;
      conversation_or_room_id: string | null;
      reason: string;
      details: string;
      status: ReportStatus;
      reviewed_by_account_id: string | null;
      reviewed_at: string | null;
      resolution_note: string | null;
      created_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      reporterAccountId: r.reporter_account_id,
      reporterUsername: r.reporter_username,
      reporterDisplayName: r.reporter_display_name,
      targetAccountId: r.target_account_id,
      targetUsername: r.target_username,
      targetDisplayName: r.target_display_name,
      surface: r.surface,
      messageId: r.message_id,
      conversationOrRoomId: r.conversation_or_room_id,
      reason: r.reason,
      details: r.details,
      status: r.status,
      reviewedByAccountId: r.reviewed_by_account_id,
      reviewedAt: r.reviewed_at,
      resolutionNote: r.resolution_note,
      createdAt: r.created_at,
    }));
  }

  async resolveReport(params: {
    reportId: string;
    adminAccountId: string;
    status: ReportStatus;
    resolutionNote?: string | null;
  }): Promise<MessageReportRecord | null> {
    const now = new Date().toISOString();
    const res = this.db
      .prepare(
        `UPDATE message_reports
         SET status = ?, reviewed_by_account_id = ?, reviewed_at = ?, resolution_note = ?
         WHERE id = ?`,
      )
      .run(
        params.status,
        params.adminAccountId,
        now,
        params.resolutionNote?.slice(0, 300) ?? null,
        params.reportId,
      );
    if (Number(res.changes) === 0) return null;
    this.db
      .prepare(
        `INSERT INTO audit_logs (id, actor_account_id, action, target_account_id, metadata_json, created_at)
         VALUES (?, ?, 'moderation_report_resolved', NULL, ?, ?)`,
      )
      .run(
        `aud_${crypto.randomUUID()}`,
        params.adminAccountId,
        JSON.stringify({ reportId: params.reportId, status: params.status }),
        now,
      );
    const all = await this.listReports(undefined, 100);
    return all.find((r) => r.id === params.reportId) ?? null;
  }

  async setUserChatMute(params: {
    targetAccountId: string;
    adminAccountId: string;
    mutedUntil: string | null;
    reason: string | null;
  }): Promise<MuteState> {
    const target = this.loadCardRow(params.targetAccountId);
    if (!target) throw new SocialError(404, 'PLAYER_NOT_FOUND', 'Player account not found.');
    this.ensurePrivacyRow(params.targetAccountId);
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE user_privacy_settings
         SET chat_muted_until = ?, chat_mute_reason = ?, updated_at = ?
         WHERE account_id = ?`,
      )
      .run(params.mutedUntil, params.reason?.slice(0, 200) ?? null, now, params.targetAccountId);

    this.db
      .prepare(
        `INSERT INTO audit_logs (id, actor_account_id, action, target_account_id, metadata_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        `aud_${crypto.randomUUID()}`,
        params.adminAccountId,
        params.mutedUntil ? 'user_chat_muted' : 'user_chat_unmuted',
        params.targetAccountId,
        JSON.stringify({ mutedUntil: params.mutedUntil, reason: params.reason }),
        now,
      );

    this.createNotificationSync({
      recipientAccountId: params.targetAccountId,
      kind: 'moderation',
      title: params.mutedUntil ? 'Chat Privileges Restricted' : 'Chat Privileges Restored',
      body: params.mutedUntil
        ? `Chat is muted until ${new Date(params.mutedUntil).toUTCString()}.${params.reason ? ` Reason: ${params.reason}` : ''}`
        : 'Your community and private chat privileges have been restored.',
      actorAccountId: params.adminAccountId,
      linkHash: '#/notifications',
      dedupeKey: null,
    });

    return this.getMuteStateSync(params.targetAccountId);
  }
}
