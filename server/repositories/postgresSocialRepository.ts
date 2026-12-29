import crypto from 'node:crypto';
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
import type { PgClientLike, PgPoolLike } from './postgresClient.js';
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

function iso(v: string | Date | null | undefined): string {
  if (!v) return new Date().toISOString();
  return v instanceof Date ? v.toISOString() : String(v);
}

function isoOpt(v: string | Date | null | undefined): string | null {
  if (!v) return null;
  return v instanceof Date ? v.toISOString() : String(v);
}

function parseAchievements(raw: unknown): AchievementId[] {
  if (Array.isArray(raw)) return raw as AchievementId[];
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as AchievementId[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

interface PgPrivacyRow {
  account_id: string;
  profile_visibility: ProfileVisibility;
  show_online_status: boolean;
  show_stats: boolean;
  show_achievements: boolean;
  show_activity: boolean;
  show_leaderboard: boolean;
  allow_friend_requests: boolean;
  notify_friend_requests: boolean;
  notify_private_messages: boolean;
  notify_global_mentions: boolean;
  notify_room_invites: boolean;
  notify_leaderboards: boolean;
  chat_muted_until: string | Date | null;
  chat_mute_reason: string | null;
  last_active_at: string | Date | null;
}

interface PgAccountCardRow {
  id: string;
  owner_token_hash: string;
  username: string | null;
  display_name: string;
  photo_url: string | null;
  role: 'player' | 'admin';
  status: 'active' | 'disabled';
  created_at: string | Date;
  xp: number | string;
  achievements_json: unknown;
  show_online_status: boolean | null;
  last_active_at: string | Date | null;
}

function mapPgPrivacy(row?: PgPrivacyRow): UserPrivacySettings {
  if (!row) return { ...DEFAULT_PRIVACY_SETTINGS };
  return {
    profileVisibility: row.profile_visibility,
    showOnlineStatus: Boolean(row.show_online_status),
    showStats: Boolean(row.show_stats),
    showAchievements: Boolean(row.show_achievements),
    showActivity: Boolean(row.show_activity),
    showLeaderboard: Boolean(row.show_leaderboard),
    allowFriendRequests: Boolean(row.allow_friend_requests),
    notifyFriendRequests: Boolean(row.notify_friend_requests),
    notifyPrivateMessages: Boolean(row.notify_private_messages),
    notifyGlobalMentions: Boolean(row.notify_global_mentions),
    notifyRoomInvites: Boolean(row.notify_room_invites),
    notifyLeaderboards: Boolean(row.notify_leaderboards),
  };
}

function toOnlineFlag(showOnline: boolean | null, lastActiveAt: string | Date | null): boolean | null {
  if (showOnline === false) return null;
  return isUserOnline(isoOpt(lastActiveAt));
}

export class PostgresSocialRepository implements SocialRepository {
  public readonly provider = 'postgres' as const;
  private readonly pool: PgPoolLike;

  constructor(pool: PgPoolLike) {
    this.pool = pool;
  }

  private async withTx<T>(fn: (client: PgClientLike) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    let broken = false;
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        broken = true;
      }
      throw err;
    } finally {
      client.release(broken);
    }
  }

  private async ensurePrivacyRow(accountId: string, q: PgPoolLike | PgClientLike = this.pool): Promise<PgPrivacyRow> {
    const existing = await q.query<PgPrivacyRow>(
      'SELECT * FROM user_privacy_settings WHERE account_id = $1',
      [accountId],
    );
    if (existing.rows[0]) return existing.rows[0];
    await q.query(
      `INSERT INTO user_privacy_settings (account_id, updated_at)
       VALUES ($1, $2) ON CONFLICT (account_id) DO NOTHING`,
      [accountId, new Date().toISOString()],
    );
    const refetched = await q.query<PgPrivacyRow>(
      'SELECT * FROM user_privacy_settings WHERE account_id = $1',
      [accountId],
    );
    return refetched.rows[0];
  }

  private async getCompletedCounts(ownerTokenHash: string): Promise<{ completed: number; wins: number; perfect: number }> {
    const res = await this.pool.query<{ completed_cnt: string | number; perfect_cnt: string | number }>(
      `SELECT
         COALESCE(SUM(CASE WHEN completed THEN 1 ELSE 0 END), 0) AS completed_cnt,
         COALESCE(SUM(CASE WHEN perfect_cleared THEN 1 ELSE 0 END), 0) AS perfect_cnt
       FROM case_progress WHERE token_hash = $1`,
      [ownerTokenHash],
    );
    const completed = Number(res.rows[0]?.completed_cnt ?? 0);
    const perfect = Number(res.rows[0]?.perfect_cnt ?? 0);
    return { completed, wins: completed, perfect };
  }

  private async loadCardRow(accountId: string, q: PgPoolLike | PgClientLike = this.pool): Promise<PgAccountCardRow | undefined> {
    const res = await q.query<PgAccountCardRow>(
      `SELECT a.id, a.owner_token_hash, a.username, a.display_name, a.photo_url, a.role, a.status, a.created_at,
              COALESCE(p.xp, 0) AS xp, COALESCE(p.achievements_json, '[]'::jsonb) AS achievements_json,
              u.show_online_status, u.last_active_at
       FROM accounts a
       LEFT JOIN players p ON p.token_hash = a.owner_token_hash
       LEFT JOIN user_privacy_settings u ON u.account_id = a.id
       WHERE a.id = $1`,
      [accountId],
    );
    return res.rows[0];
  }

  private async areFriendsInternal(a: string, b: string, q: PgPoolLike | PgClientLike = this.pool): Promise<boolean> {
    if (a === b) return false;
    const [p1, p2] = pairAccounts(a, b);
    const res = await q.query(
      'SELECT 1 FROM friendships WHERE account_a_id = $1 AND account_b_id = $2',
      [p1, p2],
    );
    return res.rows.length > 0;
  }

  private async isBlockedInternal(a: string, b: string, q: PgPoolLike | PgClientLike = this.pool): Promise<boolean> {
    if (a === b) return false;
    const res = await q.query(
      `SELECT 1 FROM user_blocks
       WHERE (blocker_account_id = $1 AND blocked_account_id = $2)
          OR (blocker_account_id = $2 AND blocked_account_id = $1)
       LIMIT 1`,
      [a, b],
    );
    return res.rows.length > 0;
  }

  private async mapCard(row: PgAccountCardRow, viewerAccountId: string | null): Promise<PublicPlayerCard> {
    const rank = computeCareerRank(Number(row.xp ?? 0));
    const isSelf = viewerAccountId === row.id;
    let isFriend = false;
    let requestState: PublicPlayerCard['requestState'] = 'none';
    let pendingRequestId: string | null = null;

    if (viewerAccountId && !isSelf) {
      if (await this.isBlockedInternal(viewerAccountId, row.id)) {
        requestState = 'blocked';
      } else if (await this.areFriendsInternal(viewerAccountId, row.id)) {
        isFriend = true;
      } else {
        const reqRes = await this.pool.query<{ id: string; sender_account_id: string }>(
          `SELECT id, sender_account_id FROM friend_requests
           WHERE status = 'pending'
             AND ((sender_account_id = $1 AND recipient_account_id = $2)
               OR (sender_account_id = $2 AND recipient_account_id = $1))
           LIMIT 1`,
          [viewerAccountId, row.id],
        );
        const req = reqRes.rows[0];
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

  private async getMuteStateInternal(accountId: string, q: PgPoolLike | PgClientLike = this.pool): Promise<MuteState> {
    const row = await this.ensurePrivacyRow(accountId, q);
    const until = isoOpt(row.chat_muted_until);
    if (!until) return { muted: false, mutedUntil: null, reason: null };
    const untilMs = Date.parse(until);
    if (!Number.isFinite(untilMs) || untilMs <= Date.now()) {
      return { muted: false, mutedUntil: null, reason: null };
    }
    return { muted: true, mutedUntil: until, reason: row.chat_mute_reason ?? null };
  }

  private async assertNotMuted(accountId: string, q: PgPoolLike | PgClientLike = this.pool): Promise<void> {
    const mute = await this.getMuteStateInternal(accountId, q);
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

  private async createNotificationInternal(
    input: {
      recipientAccountId: string;
      kind: NotificationKind;
      title: string;
      body: string;
      actorAccountId?: string | null;
      linkHash?: string | null;
      dedupeKey?: string | null;
    },
    q: PgPoolLike | PgClientLike = this.pool,
  ): Promise<NotificationRecord | null> {
    const prefs = await this.ensurePrivacyRow(input.recipientAccountId, q);
    if ((input.kind === 'friend_request' || input.kind === 'friend_accepted') && !prefs.notify_friend_requests) return null;
    if (input.kind === 'private_message' && !prefs.notify_private_messages) return null;
    if (input.kind === 'global_mention' && !prefs.notify_global_mentions) return null;
    if ((input.kind === 'room_invite' || input.kind === 'room_activity') && !prefs.notify_room_invites) return null;
    if ((input.kind === 'leaderboard_achievement' || input.kind === 'weekly_win') && !prefs.notify_leaderboards) return null;

    const id = `ntf_${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const safeLink = isValidSafeLinkHash(input.linkHash);

    const res = await q.query(
      `INSERT INTO notifications (
         id, recipient_account_id, kind, title, body, actor_account_id, link_hash, dedupe_key, is_read, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, FALSE, $9)
       ON CONFLICT (recipient_account_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`,
      [
        id,
        input.recipientAccountId,
        input.kind,
        input.title.slice(0, 120),
        input.body.slice(0, 280),
        input.actorAccountId ?? null,
        safeLink,
        input.dedupeKey ?? null,
        now,
      ],
    );
    if ((res.rowCount ?? 0) === 0) return null;

    const actorRes = input.actorAccountId
      ? await q.query<{ username: string | null; display_name: string }>(
          'SELECT username, display_name FROM accounts WHERE id = $1',
          [input.actorAccountId],
        )
      : { rows: [] };
    const actor = actorRes.rows[0];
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

  // --- Privacy & Presence ---
  async getPrivacySettings(accountId: string): Promise<UserPrivacySettings> {
    return mapPgPrivacy(await this.ensurePrivacyRow(accountId));
  }

  async updatePrivacySettings(accountId: string, patch: Partial<UserPrivacySettings>): Promise<UserPrivacySettings> {
    const current = mapPgPrivacy(await this.ensurePrivacyRow(accountId));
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
    await this.pool.query(
      `UPDATE user_privacy_settings
       SET profile_visibility = $1,
           show_online_status = $2,
           show_stats = $3,
           show_achievements = $4,
           show_activity = $5,
           show_leaderboard = $6,
           allow_friend_requests = $7,
           notify_friend_requests = $8,
           notify_private_messages = $9,
           notify_global_mentions = $10,
           notify_room_invites = $11,
           notify_leaderboards = $12,
           updated_at = $13
       WHERE account_id = $14`,
      [
        next.profileVisibility,
        next.showOnlineStatus,
        next.showStats,
        next.showAchievements,
        next.showActivity,
        next.showLeaderboard,
        next.allowFriendRequests,
        next.notifyFriendRequests,
        next.notifyPrivateMessages,
        next.notifyGlobalMentions,
        next.notifyRoomInvites,
        next.notifyLeaderboards,
        new Date().toISOString(),
        accountId,
      ],
    );
    return next;
  }

  async touchUserActive(accountId: string): Promise<void> {
    const row = await this.ensurePrivacyRow(accountId);
    const lastMs = row.last_active_at ? Date.parse(iso(row.last_active_at)) : 0;
    const nowMs = Date.now();
    if (lastMs && nowMs - lastMs < ACTIVE_TOUCH_DEBOUNCE_MS) return;
    const now = new Date(nowMs).toISOString();
    await this.pool.query(
      'UPDATE user_privacy_settings SET last_active_at = $1, updated_at = $1 WHERE account_id = $2',
      [now, accountId],
    );
  }

  async getMuteState(accountId: string): Promise<MuteState> {
    return this.getMuteStateInternal(accountId);
  }

  // --- XP Ledger & Leaderboards ---
  async recordXpEvent(input: XpEventInput): Promise<boolean> {
    if (!Number.isFinite(input.xpAmount) || input.xpAmount <= 0) return false;
    const createdDate = input.createdAt ? new Date(input.createdAt) : new Date();
    const createdIso = createdDate.toISOString();
    const accRes = await this.pool.query<{ id: string }>(
      'SELECT id FROM accounts WHERE owner_token_hash = $1 LIMIT 1',
      [input.ownerTokenHash],
    );
    const accountId = accRes.rows[0]?.id ?? null;
    const res = await this.pool.query(
      `INSERT INTO xp_events (
         id, idempotency_key, owner_token_hash, account_id, case_id,
         source, xp_amount, score_amount, is_win, day_key, week_key, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       ON CONFLICT (idempotency_key) DO NOTHING`,
      [
        `xp_${crypto.randomUUID()}`,
        input.idempotencyKey,
        input.ownerTokenHash,
        accountId,
        input.caseId ?? null,
        input.source,
        Math.max(0, Math.round(input.xpAmount)),
        Math.max(0, Math.round(input.scoreAmount ?? 0)),
        Boolean(input.isWin),
        getUtcDayKey(createdDate),
        getUtcIsoWeekKey(createdDate),
        createdIso,
      ],
    );
    return (res.rowCount ?? 0) > 0;
  }

  async recordActivityEvent(input: ActivityEventInput): Promise<void> {
    let accountId = input.accountId ?? null;
    if (!accountId) {
      const accRes = await this.pool.query<{ id: string }>(
        'SELECT id FROM accounts WHERE owner_token_hash = $1 LIMIT 1',
        [input.ownerTokenHash],
      );
      accountId = accRes.rows[0]?.id ?? null;
    }
    await this.pool.query(
      `INSERT INTO activity_events (
         id, account_id, owner_token_hash, kind, summary, case_id, meta_json, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)`,
      [
        `act_${crypto.randomUUID()}`,
        accountId,
        input.ownerTokenHash,
        input.kind,
        input.summary.slice(0, 220),
        input.caseId ?? null,
        JSON.stringify(input.meta ?? {}),
        input.createdAt ?? new Date().toISOString(),
      ],
    );
  }

  private async queryLeaderboard(
    column: 'day_key' | 'week_key',
    key: string,
    viewerAccountId: string | null,
    viewerTokenHash: string | null,
    limit: number,
  ): Promise<{ entries: LeaderboardEntry[]; yourRank: LeaderboardEntry | null }> {
    const res = await this.pool.query<{
      owner_token_hash: string;
      xp_earned: string | number;
      best_score: string | number;
      first_event_at: string | Date;
      account_id: string | null;
      username: string | null;
      display_name: string | null;
      photo_url: string | null;
      total_xp: string | number;
      achievements_json: unknown;
      cases_completed: string | number;
    }>(
      `SELECT
         e.owner_token_hash,
         SUM(e.xp_amount) AS xp_earned,
         MAX(e.score_amount) AS best_score,
         MIN(e.created_at) AS first_event_at,
         a.id AS account_id,
         a.username,
         a.display_name,
         a.photo_url,
         COALESCE(p.xp, 0) AS total_xp,
         COALESCE(p.achievements_json, '[]'::jsonb) AS achievements_json,
         (SELECT COALESCE(SUM(CASE WHEN cp.completed THEN 1 ELSE 0 END), 0)
          FROM case_progress cp WHERE cp.token_hash = e.owner_token_hash) AS cases_completed
       FROM xp_events e
       LEFT JOIN accounts a ON a.owner_token_hash = e.owner_token_hash
       LEFT JOIN players p ON p.token_hash = e.owner_token_hash
       LEFT JOIN user_privacy_settings u ON u.account_id = a.id
       WHERE e.${column} = $1
         AND (a.status IS NULL OR a.status = 'active')
         AND (u.show_leaderboard IS NULL OR u.show_leaderboard = TRUE OR a.id = $2)
       GROUP BY e.owner_token_hash, a.id, a.username, a.display_name, a.photo_url, p.xp, p.achievements_json
       HAVING SUM(e.xp_amount) > 0
       ORDER BY xp_earned DESC, best_score DESC, first_event_at ASC, e.owner_token_hash ASC`,
      [key, viewerAccountId ?? ''],
    );

    const all: LeaderboardEntry[] = res.rows.map((row, idx) => {
      const achievements = parseAchievements(row.achievements_json);
      const totalXp = Number(row.total_xp ?? 0);
      const rankInfo = computeCareerRank(totalXp);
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
        casesCompleted: Number(row.cases_completed ?? 0),
        achievementCount: achievements.length,
        topBadges: achievements.slice(0, 3),
        isYou,
      };
    });

    return { entries: all.slice(0, limit), yourRank: all.find((e) => e.isYou) ?? null };
  }

  async getDailyLeaderboard(params: {
    dayKey: string;
    viewerAccountId: string | null;
    viewerTokenHash: string | null;
    limit?: number;
  }): Promise<LeaderboardResponse> {
    const limit = Math.max(1, Math.min(50, params.limit ?? 50));
    const { entries, yourRank } = await this.queryLeaderboard(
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
    const { entries, yourRank } = await this.queryLeaderboard(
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
      const past = await this.queryLeaderboard('week_key', wk, params.viewerAccountId, params.viewerTokenHash, 1);
      if (past.entries[0]) {
        previousWinners.push({ key: wk, label: formatWeekRangeLabel(wk), winner: past.entries[0] });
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
    const res = await this.pool.query<PgAccountCardRow>(
      `SELECT a.id, a.owner_token_hash, a.username, a.display_name, a.photo_url, a.role, a.status, a.created_at,
              COALESCE(p.xp, 0) AS xp, COALESCE(p.achievements_json, '[]'::jsonb) AS achievements_json,
              u.show_online_status, u.last_active_at
       FROM accounts a
       LEFT JOIN players p ON p.token_hash = a.owner_token_hash
       LEFT JOIN user_privacy_settings u ON u.account_id = a.id
       WHERE (LOWER(a.username) = LOWER($1) OR a.id = $1)
         AND a.status = 'active'
       LIMIT 1`,
      [trimmed],
    );
    const row = res.rows[0];
    if (!row) return null;

    const privacy = mapPgPrivacy(await this.ensurePrivacyRow(row.id));
    const isSelf = params.viewerAccountId === row.id;
    const isFriend = params.viewerAccountId && !isSelf ? await this.areFriendsInternal(params.viewerAccountId, row.id) : false;
    const isBlocked = params.viewerAccountId && !isSelf
      ? (await this.pool.query('SELECT 1 FROM user_blocks WHERE blocker_account_id = $1 AND blocked_account_id = $2', [params.viewerAccountId, row.id])).rows.length > 0
      : false;
    const isBlockedByTarget = params.viewerAccountId && !isSelf
      ? (await this.pool.query('SELECT 1 FROM user_blocks WHERE blocker_account_id = $1 AND blocked_account_id = $2', [row.id, params.viewerAccountId])).rows.length > 0
      : false;

    const card = await this.mapCard(row, params.viewerAccountId);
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
        joinedAt: iso(row.created_at),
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
    const caseCounts = await this.getCompletedCounts(row.owner_token_hash);
    const [daily, weekly, hostedRes, joinedRes] = await Promise.all([
      this.queryLeaderboard('day_key', getUtcDayKey(), row.id, row.owner_token_hash, 50),
      this.queryLeaderboard('week_key', getUtcIsoWeekKey(), row.id, row.owner_token_hash, 50),
      this.pool.query<{ cnt: string | number }>('SELECT COUNT(*) AS cnt FROM coop_rooms WHERE host_token_hash = $1', [row.owner_token_hash]),
      this.pool.query<{ cnt: string | number }>(`SELECT COUNT(*) AS cnt FROM coop_room_members WHERE member_token_hash = $1 AND role = 'investigator'`, [row.owner_token_hash]),
    ]);

    const showStats = isSelf || privacy.showStats;
    const showAchievements = isSelf || privacy.showAchievements;
    const showActivity = isSelf || privacy.showActivity;
    const actRes = showActivity
      ? await this.pool.query<{ id: string; kind: string; summary: string; case_id: string | null; created_at: string | Date }>(
          `SELECT id, kind, summary, case_id, created_at FROM activity_events
           WHERE account_id = $1 ORDER BY created_at DESC LIMIT 12`,
          [row.id],
        )
      : { rows: [] };

    return {
      accountId: row.id,
      username: row.username,
      displayName: row.display_name,
      photoUrl: row.photo_url,
      role: row.role,
      visibility: privacy.profileVisibility,
      restricted: false,
      online: isSelf ? true : toOnlineFlag(row.show_online_status, row.last_active_at),
      joinedAt: iso(row.created_at),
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
            roomsHosted: Number(hostedRes.rows[0]?.cnt ?? 0),
            roomsJoined: Number(joinedRes.rows[0]?.cnt ?? 0),
          }
        : null,
      achievements: showAchievements ? parseAchievements(row.achievements_json) : null,
      recentActivity: showActivity
        ? actRes.rows.map((a) => ({
            id: a.id,
            kind: a.kind,
            summary: a.summary,
            caseId: a.case_id,
            createdAt: iso(a.created_at),
          }))
        : null,
    };
  }

  async searchPlayers(params: { query: string; viewerAccountId: string; limit?: number }): Promise<PublicPlayerCard[]> {
    const cleaned = params.query.trim().toLowerCase().replace(/^@/, '');
    if (cleaned.length < 1) return [];
    const safeLike = `%${cleaned.replace(/[%_\\]/g, '\\$&')}%`;
    const limit = Math.max(1, Math.min(30, params.limit ?? 20));
    const res = await this.pool.query<PgAccountCardRow>(
      `SELECT a.id, a.owner_token_hash, a.username, a.display_name, a.photo_url, a.role, a.status, a.created_at,
              COALESCE(p.xp, 0) AS xp, COALESCE(p.achievements_json, '[]'::jsonb) AS achievements_json,
              u.show_online_status, u.last_active_at
       FROM accounts a
       LEFT JOIN players p ON p.token_hash = a.owner_token_hash
       LEFT JOIN user_privacy_settings u ON u.account_id = a.id
       WHERE a.status = 'active'
         AND a.id <> $1
         AND (LOWER(COALESCE(a.username, '')) LIKE $2 ESCAPE '\\' OR LOWER(a.display_name) LIKE $2 ESCAPE '\\')
         AND NOT EXISTS (
           SELECT 1 FROM user_blocks b WHERE b.blocker_account_id = a.id AND b.blocked_account_id = $1
         )
       ORDER BY CASE WHEN LOWER(COALESCE(a.username, '')) = $3 THEN 0 ELSE 1 END, COALESCE(p.xp, 0) DESC
       LIMIT $4`,
      [params.viewerAccountId, safeLike, cleaned, limit],
    );
    const out: PublicPlayerCard[] = [];
    for (const row of res.rows) out.push(await this.mapCard(row, params.viewerAccountId));
    return out;
  }

  // --- Friends & Blocks ---
  async listFriends(accountId: string, search?: string): Promise<PublicPlayerCard[]> {
    const cleaned = (search ?? '').trim().toLowerCase().replace(/^@/, '');
    const res = await this.pool.query<PgAccountCardRow>(
      `SELECT a.id, a.owner_token_hash, a.username, a.display_name, a.photo_url, a.role, a.status, a.created_at,
              COALESCE(p.xp, 0) AS xp, COALESCE(p.achievements_json, '[]'::jsonb) AS achievements_json,
              u.show_online_status, u.last_active_at
       FROM friendships f
       JOIN accounts a ON a.id = CASE WHEN f.account_a_id = $1 THEN f.account_b_id ELSE f.account_a_id END
       LEFT JOIN players p ON p.token_hash = a.owner_token_hash
       LEFT JOIN user_privacy_settings u ON u.account_id = a.id
       WHERE (f.account_a_id = $1 OR f.account_b_id = $1) AND a.status = 'active'
       ORDER BY LOWER(a.display_name) ASC`,
      [accountId],
    );
    const out: PublicPlayerCard[] = [];
    for (const r of res.rows) {
      if (cleaned && !(r.username ?? '').toLowerCase().includes(cleaned) && !r.display_name.toLowerCase().includes(cleaned)) continue;
      out.push({ ...(await this.mapCard(r, accountId)), isFriend: true, requestState: 'none' });
    }
    return out;
  }

  async listFriendRequests(accountId: string): Promise<{ incoming: FriendRequestRecord[]; outgoing: FriendRequestRecord[] }> {
    const res = await this.pool.query<{
      id: string;
      sender_account_id: string;
      recipient_account_id: string;
      status: FriendRequestRecord['status'];
      created_at: string | Date;
      responded_at: string | Date | null;
    }>(
      `SELECT id, sender_account_id, recipient_account_id, status, created_at, responded_at
       FROM friend_requests
       WHERE status = 'pending' AND (sender_account_id = $1 OR recipient_account_id = $1)
       ORDER BY created_at DESC`,
      [accountId],
    );
    const incoming: FriendRequestRecord[] = [];
    const outgoing: FriendRequestRecord[] = [];
    for (const r of res.rows) {
      const isIncoming = r.recipient_account_id === accountId;
      const otherRow = await this.loadCardRow(isIncoming ? r.sender_account_id : r.recipient_account_id);
      if (!otherRow || otherRow.status !== 'active') continue;
      const rec: FriendRequestRecord = {
        id: r.id,
        direction: isIncoming ? 'incoming' : 'outgoing',
        status: r.status,
        player: await this.mapCard(otherRow, accountId),
        createdAt: iso(r.created_at),
        respondedAt: isoOpt(r.responded_at),
      };
      if (isIncoming) incoming.push(rec);
      else outgoing.push(rec);
    }
    return { incoming, outgoing };
  }

  async sendFriendRequest(senderAccountId: string, recipientAccountId: string): Promise<FriendRequestRecord> {
    if (senderAccountId === recipientAccountId) {
      throw new SocialError(400, 'SELF_FRIEND_REQUEST', 'You cannot send a friend request to yourself.');
    }
    const sender = await this.loadCardRow(senderAccountId);
    const recipient = await this.loadCardRow(recipientAccountId);
    if (!sender || !recipient || recipient.status !== 'active') {
      throw new SocialError(404, 'PLAYER_NOT_FOUND', 'Player account not found.');
    }
    if (await this.isBlockedInternal(senderAccountId, recipientAccountId)) {
      throw new SocialError(403, 'USER_BLOCKED', 'Friend request cannot be sent because a block is active.');
    }
    if (!(await this.getPrivacySettings(recipientAccountId)).allowFriendRequests) {
      throw new SocialError(403, 'REQUESTS_DISABLED', 'This player is not accepting friend requests.');
    }
    if (await this.areFriendsInternal(senderAccountId, recipientAccountId)) {
      throw new SocialError(409, 'ALREADY_FRIENDS', 'You are already friends with this player.');
    }

    const existing = await this.pool.query<{ id: string; sender_account_id: string }>(
      `SELECT id, sender_account_id FROM friend_requests
       WHERE status = 'pending'
         AND ((sender_account_id = $1 AND recipient_account_id = $2)
           OR (sender_account_id = $2 AND recipient_account_id = $1))
       LIMIT 1`,
      [senderAccountId, recipientAccountId],
    );
    if (existing.rows[0]) {
      throw new SocialError(
        409,
        existing.rows[0].sender_account_id === senderAccountId ? 'REQUEST_EXISTS' : 'INCOMING_REQUEST_EXISTS',
        existing.rows[0].sender_account_id === senderAccountId
          ? 'Friend request already pending.'
          : 'This player already sent you a friend request.',
      );
    }

    const id = `fr_${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    await this.withTx(async (client) => {
      await client.query(
        `INSERT INTO friend_requests (id, sender_account_id, recipient_account_id, status, created_at)
         VALUES ($1, $2, $3, 'pending', $4)`,
        [id, senderAccountId, recipientAccountId, now],
      );
      await this.createNotificationInternal(
        {
          recipientAccountId,
          kind: 'friend_request',
          title: 'New Friend Request',
          body: `${sender.display_name}${sender.username ? ` (@${sender.username})` : ''} wants to connect.`,
          actorAccountId: senderAccountId,
          linkHash: '#/friends',
          dedupeKey: `fr_in_${id}`,
        },
        client,
      );
    });

    return {
      id,
      direction: 'outgoing',
      status: 'pending',
      player: await this.mapCard(recipient, senderAccountId),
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
    return this.withTx(async (client) => {
      const reqRes = await client.query<{
        id: string;
        sender_account_id: string;
        recipient_account_id: string;
        status: string;
      }>('SELECT id, sender_account_id, recipient_account_id, status FROM friend_requests WHERE id = $1 FOR UPDATE', [
        params.requestId,
      ]);
      const req = reqRes.rows[0];
      if (!req || req.status !== 'pending') {
        throw new SocialError(404, 'REQUEST_NOT_FOUND', 'Pending friend request not found.');
      }
      if (params.action === 'cancel') {
        if (req.sender_account_id !== params.actorAccountId) {
          throw new SocialError(403, 'FORBIDDEN', 'Only the sender can cancel this request.');
        }
        await client.query(`UPDATE friend_requests SET status = 'cancelled', responded_at = $1 WHERE id = $2`, [now, req.id]);
        return { status: 'cancelled' as const, otherAccountId: req.recipient_account_id };
      }
      if (req.recipient_account_id !== params.actorAccountId) {
        throw new SocialError(403, 'FORBIDDEN', 'Only the recipient can respond to this request.');
      }
      if (params.action === 'reject') {
        await client.query(`UPDATE friend_requests SET status = 'rejected', responded_at = $1 WHERE id = $2`, [now, req.id]);
        return { status: 'rejected' as const, otherAccountId: req.sender_account_id };
      }
      if (await this.isBlockedInternal(req.sender_account_id, req.recipient_account_id, client)) {
        throw new SocialError(403, 'USER_BLOCKED', 'Cannot accept a request from a blocked player.');
      }
      const [a, b] = pairAccounts(req.sender_account_id, req.recipient_account_id);
      await client.query(`UPDATE friend_requests SET status = 'accepted', responded_at = $1 WHERE id = $2`, [now, req.id]);
      await client.query(
        `INSERT INTO friendships (account_a_id, account_b_id, created_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [a, b, now],
      );
      const acceptor = await this.loadCardRow(params.actorAccountId, client);
      await this.createNotificationInternal(
        {
          recipientAccountId: req.sender_account_id,
          kind: 'friend_accepted',
          title: 'Friend Request Accepted',
          body: `${acceptor?.display_name ?? 'An investigator'} accepted your friend request.`,
          actorAccountId: params.actorAccountId,
          linkHash: '#/friends',
          dedupeKey: `fr_acc_${req.id}`,
        },
        client,
      );
      return { status: 'accepted' as const, otherAccountId: req.sender_account_id };
    });
  }

  async removeFriend(accountId: string, friendAccountId: string): Promise<boolean> {
    const [a, b] = pairAccounts(accountId, friendAccountId);
    const res = await this.pool.query('DELETE FROM friendships WHERE account_a_id = $1 AND account_b_id = $2', [a, b]);
    return (res.rowCount ?? 0) > 0;
  }

  async areFriends(accountA: string, accountB: string): Promise<boolean> {
    return this.areFriendsInternal(accountA, accountB);
  }

  async blockUser(blockerAccountId: string, blockedAccountId: string, reason?: string): Promise<void> {
    if (blockerAccountId === blockedAccountId) {
      throw new SocialError(400, 'SELF_BLOCK', 'You cannot block yourself.');
    }
    const target = await this.loadCardRow(blockedAccountId);
    if (!target) throw new SocialError(404, 'PLAYER_NOT_FOUND', 'Player account not found.');
    const now = new Date().toISOString();
    const [a, b] = pairAccounts(blockerAccountId, blockedAccountId);
    await this.withTx(async (client) => {
      await client.query(
        `INSERT INTO user_blocks (blocker_account_id, blocked_account_id, reason, created_at)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (blocker_account_id, blocked_account_id) DO UPDATE SET reason = EXCLUDED.reason`,
        [blockerAccountId, blockedAccountId, reason?.slice(0, 120) ?? null, now],
      );
      await client.query('DELETE FROM friendships WHERE account_a_id = $1 AND account_b_id = $2', [a, b]);
      await client.query(
        `UPDATE friend_requests SET status = 'cancelled', responded_at = $1
         WHERE status = 'pending'
           AND ((sender_account_id = $2 AND recipient_account_id = $3)
             OR (sender_account_id = $3 AND recipient_account_id = $2))`,
        [now, blockerAccountId, blockedAccountId],
      );
    });
  }

  async unblockUser(blockerAccountId: string, blockedAccountId: string): Promise<boolean> {
    const res = await this.pool.query(
      'DELETE FROM user_blocks WHERE blocker_account_id = $1 AND blocked_account_id = $2',
      [blockerAccountId, blockedAccountId],
    );
    return (res.rowCount ?? 0) > 0;
  }

  async listBlockedUsers(blockerAccountId: string): Promise<BlockedUserRecord[]> {
    const res = await this.pool.query<{
      id: string;
      username: string | null;
      display_name: string;
      photo_url: string | null;
      created_at: string | Date;
    }>(
      `SELECT a.id, a.username, a.display_name, a.photo_url, b.created_at
       FROM user_blocks b JOIN accounts a ON a.id = b.blocked_account_id
       WHERE b.blocker_account_id = $1 ORDER BY b.created_at DESC`,
      [blockerAccountId],
    );
    return res.rows.map((r) => ({
      accountId: r.id,
      username: r.username,
      displayName: r.display_name,
      photoUrl: r.photo_url,
      blockedAt: iso(r.created_at),
    }));
  }

  async isBlockedBetween(accountA: string, accountB: string): Promise<boolean> {
    return this.isBlockedInternal(accountA, accountB);
  }

  // --- Private 1:1 Chat ---
  private async buildConversationSummary(
    conv: {
      id: string;
      participant_a_id: string;
      participant_b_id: string;
      last_message_at: string | Date | null;
      last_message_preview: string;
      participant_a_last_read_id: string | number;
      participant_b_last_read_id: string | number;
    },
    viewerAccountId: string,
  ): Promise<ConversationSummary | null> {
    const isA = conv.participant_a_id === viewerAccountId;
    const otherId = isA ? conv.participant_b_id : conv.participant_a_id;
    const otherRow = await this.loadCardRow(otherId);
    if (!otherRow) return null;
    const lastRead = Number(isA ? conv.participant_a_last_read_id : conv.participant_b_last_read_id);
    const cntRes = await this.pool.query<{ cnt: string | number }>(
      `SELECT COUNT(*) AS cnt FROM private_messages
       WHERE conversation_id = $1 AND sender_account_id <> $2 AND message_id > $3`,
      [conv.id, viewerAccountId, lastRead],
    );
    return {
      id: conv.id,
      otherPlayer: await this.mapCard(otherRow, viewerAccountId),
      lastMessagePreview: conv.last_message_preview,
      lastMessageAt: isoOpt(conv.last_message_at),
      unreadCount: Number(cntRes.rows[0]?.cnt ?? 0),
      isBlocked: await this.isBlockedInternal(viewerAccountId, otherId),
      isFriend: await this.areFriendsInternal(viewerAccountId, otherId),
    };
  }

  async getOrCreateConversation(accountA: string, accountB: string): Promise<ConversationSummary> {
    if (accountA === accountB) {
      throw new SocialError(400, 'SELF_CONVERSATION', 'Cannot start a private chat with yourself.');
    }
    if (await this.isBlockedInternal(accountA, accountB)) {
      throw new SocialError(403, 'USER_BLOCKED', 'Cannot message a blocked player.');
    }
    if (!(await this.areFriendsInternal(accountA, accountB))) {
      throw new SocialError(403, 'FRIENDS_ONLY', 'Add this player as a friend first to exchange private messages.');
    }
    const [p1, p2] = pairAccounts(accountA, accountB);
    const now = new Date().toISOString();
    await this.pool.query(
      `INSERT INTO private_conversations (id, participant_a_id, participant_b_id, created_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (participant_a_id, participant_b_id) DO NOTHING`,
      [`conv_${crypto.randomUUID()}`, p1, p2, now],
    );
    const convRes = await this.pool.query<{
      id: string;
      participant_a_id: string;
      participant_b_id: string;
      last_message_at: string | Date | null;
      last_message_preview: string;
      participant_a_last_read_id: string | number;
      participant_b_last_read_id: string | number;
    }>('SELECT * FROM private_conversations WHERE participant_a_id = $1 AND participant_b_id = $2', [p1, p2]);
    const summary = await this.buildConversationSummary(convRes.rows[0], accountA);
    if (!summary) throw new SocialError(404, 'PLAYER_NOT_FOUND', 'Participant not found.');
    return summary;
  }

  async listConversations(accountId: string, search?: string): Promise<ConversationSummary[]> {
    const cleaned = (search ?? '').trim().toLowerCase().replace(/^@/, '');
    const res = await this.pool.query<{
      id: string;
      participant_a_id: string;
      participant_b_id: string;
      last_message_at: string | Date | null;
      last_message_preview: string;
      participant_a_last_read_id: string | number;
      participant_b_last_read_id: string | number;
    }>(
      `SELECT * FROM private_conversations
       WHERE participant_a_id = $1 OR participant_b_id = $1
       ORDER BY COALESCE(last_message_at, created_at) DESC`,
      [accountId],
    );
    const out: ConversationSummary[] = [];
    for (const r of res.rows) {
      const s = await this.buildConversationSummary(r, accountId);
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

  private async requireConversationParticipant(conversationId: string, accountId: string, q: PgPoolLike | PgClientLike = this.pool) {
    const res = await q.query<{
      id: string;
      participant_a_id: string;
      participant_b_id: string;
      participant_a_last_read_id: string | number;
      participant_b_last_read_id: string | number;
    }>('SELECT * FROM private_conversations WHERE id = $1', [conversationId]);
    const conv = res.rows[0];
    if (!conv) throw new SocialError(404, 'CONVERSATION_NOT_FOUND', 'Conversation not found.');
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
    const conv = await this.requireConversationParticipant(params.conversationId, params.viewerAccountId);
    const otherLastRead = Number(
      conv.participant_a_id === params.viewerAccountId
        ? conv.participant_b_last_read_id
        : conv.participant_a_last_read_id,
    );
    const limit = Math.max(1, Math.min(100, params.limit ?? 50));

    type Row = {
      message_id: string | number;
      conversation_id: string;
      sender_account_id: string;
      body: string;
      created_at: string | Date;
      username: string | null;
      display_name: string;
      photo_url: string | null;
    };

    let rows: Row[];
    if (params.afterMessageId && params.afterMessageId > 0) {
      const res = await this.pool.query<Row>(
        `SELECT m.message_id, m.conversation_id, m.sender_account_id, m.body, m.created_at,
                a.username, a.display_name, a.photo_url
         FROM private_messages m JOIN accounts a ON a.id = m.sender_account_id
         WHERE m.conversation_id = $1 AND m.message_id > $2
         ORDER BY m.message_id ASC LIMIT $3`,
        [params.conversationId, params.afterMessageId, limit],
      );
      rows = res.rows;
    } else if (params.beforeMessageId && params.beforeMessageId > 0) {
      const res = await this.pool.query<Row>(
        `SELECT m.message_id, m.conversation_id, m.sender_account_id, m.body, m.created_at,
                a.username, a.display_name, a.photo_url
         FROM private_messages m JOIN accounts a ON a.id = m.sender_account_id
         WHERE m.conversation_id = $1 AND m.message_id < $2
         ORDER BY m.message_id DESC LIMIT $3`,
        [params.conversationId, params.beforeMessageId, limit],
      );
      rows = res.rows.reverse();
    } else {
      const res = await this.pool.query<Row>(
        `SELECT m.message_id, m.conversation_id, m.sender_account_id, m.body, m.created_at,
                a.username, a.display_name, a.photo_url
         FROM private_messages m JOIN accounts a ON a.id = m.sender_account_id
         WHERE m.conversation_id = $1
         ORDER BY m.message_id DESC LIMIT $2`,
        [params.conversationId, limit],
      );
      rows = res.rows.reverse();
    }

    return rows.map((r) => {
      const msgId = Number(r.message_id);
      const isYou = r.sender_account_id === params.viewerAccountId;
      return {
        messageId: msgId,
        conversationId: r.conversation_id,
        senderAccountId: r.sender_account_id,
        senderUsername: r.username,
        senderDisplayName: r.display_name,
        senderPhotoUrl: r.photo_url,
        isYou,
        body: r.body,
        deliveryState: isYou && otherLastRead >= msgId ? 'read' : 'sent',
        createdAt: iso(r.created_at),
      };
    });
  }

  async sendPrivateMessage(params: {
    conversationId: string;
    senderAccountId: string;
    body: string;
    clientMsgId?: string | null;
  }): Promise<PrivateMessageRecord> {
    await this.assertNotMuted(params.senderAccountId);
    const conv = await this.requireConversationParticipant(params.conversationId, params.senderAccountId);
    const otherId = conv.participant_a_id === params.senderAccountId ? conv.participant_b_id : conv.participant_a_id;
    if (await this.isBlockedInternal(params.senderAccountId, otherId)) {
      throw new SocialError(403, 'USER_BLOCKED', 'Cannot send messages because a block is active.');
    }
    if (!(await this.areFriendsInternal(params.senderAccountId, otherId))) {
      throw new SocialError(403, 'FRIENDS_ONLY', 'You can only send private messages to accepted friends.');
    }
    const sender = await this.loadCardRow(params.senderAccountId);
    if (!sender) throw new SocialError(404, 'SENDER_NOT_FOUND', 'Account not found.');

    if (params.clientMsgId) {
      const existing = await this.pool.query<{ message_id: string | number; created_at: string | Date }>(
        `SELECT message_id, created_at FROM private_messages
         WHERE conversation_id = $1 AND sender_account_id = $2 AND client_msg_id = $3`,
        [params.conversationId, params.senderAccountId, params.clientMsgId],
      );
      if (existing.rows[0]) {
        return {
          messageId: Number(existing.rows[0].message_id),
          conversationId: params.conversationId,
          senderAccountId: params.senderAccountId,
          senderUsername: sender.username,
          senderDisplayName: sender.display_name,
          senderPhotoUrl: sender.photo_url,
          isYou: true,
          body: params.body,
          deliveryState: 'sent',
          createdAt: iso(existing.rows[0].created_at),
        };
      }
    }

    const now = new Date().toISOString();
    const messageId = await this.withTx(async (client) => {
      const ins = await client.query<{ message_id: string | number }>(
        `INSERT INTO private_messages (conversation_id, sender_account_id, body, client_msg_id, created_at)
         VALUES ($1, $2, $3, $4, $5) RETURNING message_id`,
        [params.conversationId, params.senderAccountId, params.body, params.clientMsgId ?? null, now],
      );
      const id = Number(ins.rows[0].message_id);
      const preview = buildMessagePreview(params.body);
      const col = conv.participant_a_id === params.senderAccountId ? 'participant_a_last_read_id' : 'participant_b_last_read_id';
      await client.query(
        `UPDATE private_conversations
         SET last_message_at = $1, last_message_preview = $2, ${col} = GREATEST(${col}, $3)
         WHERE id = $4`,
        [now, preview, id, params.conversationId],
      );
      await this.createNotificationInternal(
        {
          recipientAccountId: otherId,
          kind: 'private_message',
          title: `Message from ${sender.display_name}`,
          body: preview,
          actorAccountId: params.senderAccountId,
          linkHash: `#/messages/${encodeURIComponent(params.conversationId)}`,
          dedupeKey: `pm_${params.conversationId}_${id}`,
        },
        client,
      );
      return id;
    });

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

  async markConversationRead(conversationId: string, readerAccountId: string, upToMessageId: number): Promise<void> {
    const conv = await this.requireConversationParticipant(conversationId, readerAccountId);
    const col = conv.participant_a_id === readerAccountId ? 'participant_a_last_read_id' : 'participant_b_last_read_id';
    await this.pool.query(
      `UPDATE private_conversations SET ${col} = GREATEST(${col}, $1) WHERE id = $2`,
      [Math.max(0, Math.floor(upToMessageId)), conversationId],
    );
  }

  async getUnreadMessageCount(accountId: string): Promise<number> {
    const res = await this.pool.query<{ cnt: string | number }>(
      `SELECT COUNT(*) AS cnt
       FROM private_messages m
       JOIN private_conversations c ON c.id = m.conversation_id
       WHERE (c.participant_a_id = $1 OR c.participant_b_id = $1)
         AND m.sender_account_id <> $1
         AND m.message_id > CASE WHEN c.participant_a_id = $1 THEN c.participant_a_last_read_id ELSE c.participant_b_last_read_id END`,
      [accountId],
    );
    return Number(res.rows[0]?.cnt ?? 0);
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
    type Row = {
      message_id: string | number;
      sender_account_id: string;
      body: string;
      created_at: string | Date;
      username: string | null;
      display_name: string;
      photo_url: string | null;
      role: 'player' | 'admin';
    };

    const blockSql = viewer
      ? `AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE b.blocker_account_id = $2 AND b.blocked_account_id = g.sender_account_id)`
      : '';
    let rows: Row[];
    if (params.afterMessageId && params.afterMessageId > 0) {
      const res = viewer
        ? await this.pool.query<Row>(
            `SELECT g.message_id, g.sender_account_id, g.body, g.created_at, a.username, a.display_name, a.photo_url, a.role
             FROM global_chat_messages g JOIN accounts a ON a.id = g.sender_account_id
             WHERE g.deleted_at IS NULL AND g.message_id > $1 ${blockSql} ORDER BY g.message_id ASC LIMIT $3`,
            [params.afterMessageId, viewer, limit],
          )
        : await this.pool.query<Row>(
            `SELECT g.message_id, g.sender_account_id, g.body, g.created_at, a.username, a.display_name, a.photo_url, a.role
             FROM global_chat_messages g JOIN accounts a ON a.id = g.sender_account_id
             WHERE g.deleted_at IS NULL AND g.message_id > $1 ORDER BY g.message_id ASC LIMIT $2`,
            [params.afterMessageId, limit],
          );
      rows = res.rows;
    } else if (params.beforeMessageId && params.beforeMessageId > 0) {
      const res = viewer
        ? await this.pool.query<Row>(
            `SELECT g.message_id, g.sender_account_id, g.body, g.created_at, a.username, a.display_name, a.photo_url, a.role
             FROM global_chat_messages g JOIN accounts a ON a.id = g.sender_account_id
             WHERE g.deleted_at IS NULL AND g.message_id < $1 ${blockSql} ORDER BY g.message_id DESC LIMIT $3`,
            [params.beforeMessageId, viewer, limit],
          )
        : await this.pool.query<Row>(
            `SELECT g.message_id, g.sender_account_id, g.body, g.created_at, a.username, a.display_name, a.photo_url, a.role
             FROM global_chat_messages g JOIN accounts a ON a.id = g.sender_account_id
             WHERE g.deleted_at IS NULL AND g.message_id < $1 ORDER BY g.message_id DESC LIMIT $2`,
            [params.beforeMessageId, limit],
          );
      rows = res.rows.reverse();
    } else {
      const res = viewer
        ? await this.pool.query<Row>(
            `SELECT g.message_id, g.sender_account_id, g.body, g.created_at, a.username, a.display_name, a.photo_url, a.role
             FROM global_chat_messages g JOIN accounts a ON a.id = g.sender_account_id
             WHERE g.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE b.blocker_account_id = $1 AND b.blocked_account_id = g.sender_account_id)
             ORDER BY g.message_id DESC LIMIT $2`,
            [viewer, limit],
          )
        : await this.pool.query<Row>(
            `SELECT g.message_id, g.sender_account_id, g.body, g.created_at, a.username, a.display_name, a.photo_url, a.role
             FROM global_chat_messages g JOIN accounts a ON a.id = g.sender_account_id
             WHERE g.deleted_at IS NULL ORDER BY g.message_id DESC LIMIT $1`,
            [limit],
          );
      rows = res.rows.reverse();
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
      createdAt: iso(r.created_at),
    }));
  }

  async sendGlobalMessage(senderAccountId: string, body: string): Promise<GlobalChatMessageRecord> {
    await this.assertNotMuted(senderAccountId);
    const sender = await this.loadCardRow(senderAccountId);
    if (!sender || sender.status !== 'active') throw new SocialError(404, 'SENDER_NOT_FOUND', 'Active account required.');

    const prevRes = await this.pool.query<{ body: string; created_at: string | Date }>(
      `SELECT body, created_at FROM global_chat_messages
       WHERE sender_account_id = $1 AND deleted_at IS NULL ORDER BY message_id DESC LIMIT 1`,
      [senderAccountId],
    );
    const prev = prevRes.rows[0];
    if (
      prev &&
      Date.now() - Date.parse(iso(prev.created_at)) < 10_000 &&
      prev.body.trim().toLowerCase() === body.trim().toLowerCase()
    ) {
      throw new SocialError(429, 'DUPLICATE_MESSAGE', 'Please wait before repeating the same message.');
    }

    const now = new Date().toISOString();
    const ins = await this.pool.query<{ message_id: string | number }>(
      `INSERT INTO global_chat_messages (sender_account_id, body, created_at) VALUES ($1, $2, $3) RETURNING message_id`,
      [senderAccountId, body, now],
    );
    const messageId = Number(ins.rows[0].message_id);
    await this.markGlobalChatRead(senderAccountId, messageId);

    for (const uname of extractMentions(body)) {
      const targetRes = await this.pool.query<{ id: string }>(
        `SELECT id FROM accounts WHERE LOWER(username) = $1 AND status = 'active' LIMIT 1`,
        [uname],
      );
      const targetId = targetRes.rows[0]?.id;
      if (!targetId || targetId === senderAccountId) continue;
      if (await this.isBlockedInternal(senderAccountId, targetId)) continue;
      await this.createNotificationInternal({
        recipientAccountId: targetId,
        kind: 'global_mention',
        title: `${sender.display_name} mentioned you`,
        body: buildMessagePreview(body),
        actorAccountId: senderAccountId,
        linkHash: '#/chat',
        dedupeKey: `gm_${messageId}_${targetId}`,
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
    const res = await this.pool.query(
      `UPDATE global_chat_messages SET deleted_at = $1, deleted_by_account_id = $2 WHERE message_id = $3 AND deleted_at IS NULL`,
      [now, adminAccountId, messageId],
    );
    if ((res.rowCount ?? 0) > 0) {
      await this.pool.query(
        `INSERT INTO audit_logs (id, actor_account_id, action, target_account_id, metadata_json, created_at)
         VALUES ($1, $2, 'global_chat_message_deleted', NULL, $3::jsonb, $4)`,
        [`aud_${crypto.randomUUID()}`, adminAccountId, JSON.stringify({ messageId }), now],
      );
      return true;
    }
    return false;
  }

  async markGlobalChatRead(accountId: string, upToMessageId: number): Promise<void> {
    await this.pool.query(
      `INSERT INTO global_chat_reads (account_id, last_read_message_id, updated_at)
       VALUES ($1, $2, $3)
       ON CONFLICT (account_id) DO UPDATE SET
         last_read_message_id = GREATEST(global_chat_reads.last_read_message_id, EXCLUDED.last_read_message_id),
         updated_at = EXCLUDED.updated_at`,
      [accountId, Math.max(0, Math.floor(upToMessageId)), new Date().toISOString()],
    );
  }

  async getUnreadGlobalCount(accountId: string): Promise<number> {
    const res = await this.pool.query<{ cnt: string | number }>(
      `SELECT COUNT(*) AS cnt FROM global_chat_messages g
       WHERE g.deleted_at IS NULL
         AND g.sender_account_id <> $1
         AND g.message_id > COALESCE((SELECT last_read_message_id FROM global_chat_reads WHERE account_id = $1), 0)
         AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE b.blocker_account_id = $1 AND b.blocked_account_id = g.sender_account_id)`,
      [accountId],
    );
    return Number(res.rows[0]?.cnt ?? 0);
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
    type Row = {
      message_id: string | number;
      room_code: string;
      sender_token_hash: string;
      sender_account_id: string | null;
      sender_display_name: string;
      sender_username: string | null;
      sender_photo_url: string | null;
      body: string;
      created_at: string | Date;
    };
    const res =
      params.afterMessageId && params.afterMessageId > 0
        ? await this.pool.query<Row>(
            `SELECT * FROM coop_room_messages WHERE room_code = $1 AND message_id > $2 ORDER BY message_id ASC LIMIT $3`,
            [code, params.afterMessageId, limit],
          )
        : await this.pool.query<Row>(
            `SELECT * FROM coop_room_messages WHERE room_code = $1 ORDER BY message_id DESC LIMIT $2`,
            [code, limit],
          );
    const rows = params.afterMessageId && params.afterMessageId > 0 ? res.rows : res.rows.reverse();
    return rows.map((r) => ({
      messageId: Number(r.message_id),
      roomCode: r.room_code,
      senderAccountId: r.sender_account_id,
      senderDisplayName: r.sender_display_name,
      senderUsername: r.sender_username,
      senderPhotoUrl: r.sender_photo_url,
      isYou: r.sender_token_hash === params.viewerTokenHash,
      body: r.body,
      createdAt: iso(r.created_at),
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
    if (params.senderAccountId) await this.assertNotMuted(params.senderAccountId);
    const code = params.roomCode.toUpperCase();
    const now = new Date().toISOString();
    const out = await this.withTx(async (client) => {
      const ins = await client.query<{ message_id: string | number }>(
        `INSERT INTO coop_room_messages (
           room_code, sender_token_hash, sender_account_id, sender_display_name,
           sender_username, sender_photo_url, body, created_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING message_id`,
        [
          code,
          params.senderTokenHash,
          params.senderAccountId,
          params.senderDisplayName,
          params.senderUsername,
          params.senderPhotoUrl,
          params.body,
          now,
        ],
      );
      const messageId = Number(ins.rows[0].message_id);
      await client.query(
        `DELETE FROM coop_room_messages
         WHERE room_code = $1
           AND message_id NOT IN (
             SELECT message_id FROM coop_room_messages WHERE room_code = $1 ORDER BY message_id DESC LIMIT $2
           )`,
        [code, MAX_ROOM_CHAT_MESSAGES],
      );
      const evt = await client.query<{ event_id: string | number }>(
        `INSERT INTO coop_room_events (room_code, event_type, payload_json, created_at)
         VALUES ($1, 'chat_message', $2::jsonb, $3) RETURNING event_id`,
        [code, JSON.stringify({ messageId, senderDisplayName: params.senderDisplayName }), now],
      );
      await client.query('UPDATE coop_rooms SET updated_at = $1 WHERE room_code = $2', [now, code]);
      return { messageId, roomEventId: Number(evt.rows[0].event_id) };
    });

    return {
      message: {
        messageId: out.messageId,
        roomCode: code,
        senderAccountId: params.senderAccountId,
        senderDisplayName: params.senderDisplayName,
        senderUsername: params.senderUsername,
        senderPhotoUrl: params.senderPhotoUrl,
        isYou: true,
        body: params.body,
        createdAt: now,
      },
      roomEventId: out.roomEventId,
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
    return this.createNotificationInternal(input);
  }

  async listNotifications(accountId: string, limit = 40): Promise<{ notifications: NotificationRecord[]; unreadCount: number }> {
    const safeLimit = Math.max(1, Math.min(100, limit));
    const [rowsRes, unreadRes] = await Promise.all([
      this.pool.query<{
        id: string;
        kind: NotificationKind;
        title: string;
        body: string;
        actor_account_id: string | null;
        actor_username: string | null;
        actor_display_name: string | null;
        link_hash: string | null;
        is_read: boolean;
        read_at: string | Date | null;
        created_at: string | Date;
      }>(
        `SELECT n.*, a.username AS actor_username, a.display_name AS actor_display_name
         FROM notifications n LEFT JOIN accounts a ON a.id = n.actor_account_id
         WHERE n.recipient_account_id = $1 ORDER BY n.created_at DESC LIMIT $2`,
        [accountId, safeLimit],
      ),
      this.pool.query<{ cnt: string | number }>(
        'SELECT COUNT(*) AS cnt FROM notifications WHERE recipient_account_id = $1 AND is_read = FALSE',
        [accountId],
      ),
    ]);
    return {
      notifications: rowsRes.rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        title: r.title,
        body: r.body,
        actorAccountId: r.actor_account_id,
        actorUsername: r.actor_username,
        actorDisplayName: r.actor_display_name,
        linkHash: r.link_hash,
        isRead: Boolean(r.is_read),
        readAt: isoOpt(r.read_at),
        createdAt: iso(r.created_at),
      })),
      unreadCount: Number(unreadRes.rows[0]?.cnt ?? 0),
    };
  }

  async markNotificationRead(accountId: string, notificationId: string): Promise<boolean> {
    const res = await this.pool.query(
      `UPDATE notifications SET is_read = TRUE, read_at = $1 WHERE id = $2 AND recipient_account_id = $3 AND is_read = FALSE`,
      [new Date().toISOString(), notificationId, accountId],
    );
    return (res.rowCount ?? 0) > 0;
  }

  async markAllNotificationsRead(accountId: string): Promise<number> {
    const res = await this.pool.query(
      `UPDATE notifications SET is_read = TRUE, read_at = $1 WHERE recipient_account_id = $2 AND is_read = FALSE`,
      [new Date().toISOString(), accountId],
    );
    return res.rowCount ?? 0;
  }

  async getStreamSummary(accountId: string): Promise<SocialStreamSummary> {
    const [notifRes, reqRes, unreadMessages, unreadGlobalChat, maxGmRes, maxPmRes] = await Promise.all([
      this.pool.query<{ cnt: string | number }>('SELECT COUNT(*) AS cnt FROM notifications WHERE recipient_account_id = $1 AND is_read = FALSE', [accountId]),
      this.pool.query<{ cnt: string | number }>(`SELECT COUNT(*) AS cnt FROM friend_requests WHERE recipient_account_id = $1 AND status = 'pending'`, [accountId]),
      this.getUnreadMessageCount(accountId),
      this.getUnreadGlobalCount(accountId),
      this.pool.query<{ max_id: string | number }>('SELECT COALESCE(MAX(message_id), 0) AS max_id FROM global_chat_messages WHERE deleted_at IS NULL'),
      this.pool.query<{ max_id: string | number }>(
        `SELECT COALESCE(MAX(m.message_id), 0) AS max_id FROM private_messages m
         JOIN private_conversations c ON c.id = m.conversation_id
         WHERE c.participant_a_id = $1 OR c.participant_b_id = $1`,
        [accountId],
      ),
    ]);
    return {
      unreadNotifications: Number(notifRes.rows[0]?.cnt ?? 0),
      unreadMessages,
      unreadGlobalChat,
      pendingFriendRequests: Number(reqRes.rows[0]?.cnt ?? 0),
      latestGlobalMessageId: Number(maxGmRes.rows[0]?.max_id ?? 0),
      latestPrivateMessageId: Number(maxPmRes.rows[0]?.max_id ?? 0),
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
    await this.pool.query(
      `INSERT INTO message_reports (
         id, reporter_account_id, target_account_id, surface, message_id,
         conversation_or_room_id, reason, details, status, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'open', $9)`,
      [
        id,
        input.reporterAccountId,
        input.targetAccountId ?? null,
        input.surface,
        input.messageId ?? null,
        input.conversationOrRoomId ?? null,
        input.reason.slice(0, 80),
        (input.details ?? '').slice(0, 600),
        now,
      ],
    );
    const reporter = await this.loadCardRow(input.reporterAccountId);
    const target = input.targetAccountId ? await this.loadCardRow(input.targetAccountId) : undefined;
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
    const res = status
      ? await this.pool.query<any>(
          `SELECT r.*, rep.username AS reporter_username, rep.display_name AS reporter_display_name,
                  tgt.username AS target_username, tgt.display_name AS target_display_name
           FROM message_reports r
           JOIN accounts rep ON rep.id = r.reporter_account_id
           LEFT JOIN accounts tgt ON tgt.id = r.target_account_id
           WHERE r.status = $1 ORDER BY r.created_at DESC LIMIT $2`,
          [status, safeLimit],
        )
      : await this.pool.query<any>(
          `SELECT r.*, rep.username AS reporter_username, rep.display_name AS reporter_display_name,
                  tgt.username AS target_username, tgt.display_name AS target_display_name
           FROM message_reports r
           JOIN accounts rep ON rep.id = r.reporter_account_id
           LEFT JOIN accounts tgt ON tgt.id = r.target_account_id
           ORDER BY r.created_at DESC LIMIT $1`,
          [safeLimit],
        );
    return res.rows.map((r: any) => ({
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
      reviewedAt: isoOpt(r.reviewed_at),
      resolutionNote: r.resolution_note,
      createdAt: iso(r.created_at),
    }));
  }

  async resolveReport(params: {
    reportId: string;
    adminAccountId: string;
    status: ReportStatus;
    resolutionNote?: string | null;
  }): Promise<MessageReportRecord | null> {
    const now = new Date().toISOString();
    const res = await this.pool.query(
      `UPDATE message_reports SET status = $1, reviewed_by_account_id = $2, reviewed_at = $3, resolution_note = $4 WHERE id = $5`,
      [params.status, params.adminAccountId, now, params.resolutionNote?.slice(0, 300) ?? null, params.reportId],
    );
    if ((res.rowCount ?? 0) === 0) return null;
    await this.pool.query(
      `INSERT INTO audit_logs (id, actor_account_id, action, target_account_id, metadata_json, created_at)
       VALUES ($1, $2, 'moderation_report_resolved', NULL, $3::jsonb, $4)`,
      [`aud_${crypto.randomUUID()}`, params.adminAccountId, JSON.stringify({ reportId: params.reportId, status: params.status }), now],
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
    const target = await this.loadCardRow(params.targetAccountId);
    if (!target) throw new SocialError(404, 'PLAYER_NOT_FOUND', 'Player account not found.');
    await this.ensurePrivacyRow(params.targetAccountId);
    const now = new Date().toISOString();
    await this.pool.query(
      `UPDATE user_privacy_settings SET chat_muted_until = $1, chat_mute_reason = $2, updated_at = $3 WHERE account_id = $4`,
      [params.mutedUntil, params.reason?.slice(0, 200) ?? null, now, params.targetAccountId],
    );
    await this.pool.query(
      `INSERT INTO audit_logs (id, actor_account_id, action, target_account_id, metadata_json, created_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
      [
        `aud_${crypto.randomUUID()}`,
        params.adminAccountId,
        params.mutedUntil ? 'user_chat_muted' : 'user_chat_unmuted',
        params.targetAccountId,
        JSON.stringify({ mutedUntil: params.mutedUntil, reason: params.reason }),
        now,
      ],
    );
    await this.createNotificationInternal({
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
    return this.getMuteStateInternal(params.targetAccountId);
  }
}
