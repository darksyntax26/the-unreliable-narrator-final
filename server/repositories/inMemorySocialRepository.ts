import {
  DEFAULT_PRIVACY_SETTINGS,
  SocialError,
} from '../social/socialHelpers.js';
import {
  formatWeekRangeLabel,
  getNextDailyResetIso,
  getNextWeeklyResetIso,
  listRecentDayKeys,
  listRecentWeekKeys,
} from '../social/timeKeys.js';
import type {
  CoopRoomChatMessage,
  NotificationKind,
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

/**
 * Lightweight fallback SocialRepository used solely when DB_PROVIDER=json.
 * Production and local V4 development use SQLite or PostgreSQL (Neon) full durable adapters.
 */
export class InMemorySocialRepository implements SocialRepository {
  public readonly provider = 'memory' as const;
  private privacy = new Map<string, UserPrivacySettings>();
  private notifications = new Map<string, NotificationRecord[]>();

  async getPrivacySettings(accountId: string): Promise<UserPrivacySettings> {
    return { ...(this.privacy.get(accountId) ?? DEFAULT_PRIVACY_SETTINGS) };
  }

  async updatePrivacySettings(accountId: string, patch: Partial<UserPrivacySettings>): Promise<UserPrivacySettings> {
    const next = { ...(await this.getPrivacySettings(accountId)), ...patch };
    this.privacy.set(accountId, next);
    return { ...next };
  }

  async touchUserActive(_accountId: string): Promise<void> {}
  async getMuteState(_accountId: string): Promise<MuteState> {
    return { muted: false, mutedUntil: null, reason: null };
  }
  async recordXpEvent(_input: XpEventInput): Promise<boolean> { return false; }
  async recordActivityEvent(_input: ActivityEventInput): Promise<void> {}

  async getDailyLeaderboard(params: { dayKey: string }): Promise<LeaderboardResponse> {
    return {
      period: 'daily',
      key: params.dayKey,
      label: `${params.dayKey} (UTC)`,
      timezone: 'UTC',
      nextResetAt: getNextDailyResetIso(),
      limit: 50,
      entries: [],
      champion: null,
      yourRank: null,
      availableKeys: listRecentDayKeys(14),
    };
  }

  async getWeeklyLeaderboard(params: { weekKey: string }): Promise<LeaderboardResponse> {
    return {
      period: 'weekly',
      key: params.weekKey,
      label: formatWeekRangeLabel(params.weekKey),
      timezone: 'UTC',
      nextResetAt: getNextWeeklyResetIso(),
      limit: 10,
      entries: [],
      champion: null,
      yourRank: null,
      availableKeys: listRecentWeekKeys(12),
      previousWinners: [],
    };
  }

  async getPublicProfile(): Promise<PublicProfileDetail | null> { return null; }
  async searchPlayers(): Promise<[]> { return []; }
  async listFriends(): Promise<[]> { return []; }
  async listFriendRequests(): Promise<{ incoming: []; outgoing: [] }> { return { incoming: [], outgoing: [] }; }
  async sendFriendRequest(): Promise<FriendRequestRecord> {
    throw new SocialError(503, 'SOCIAL_REQUIRES_DB', 'Social features require SQLite or PostgreSQL storage.');
  }
  async respondFriendRequest(): Promise<{ status: 'rejected'; otherAccountId: string }> {
    throw new SocialError(503, 'SOCIAL_REQUIRES_DB', 'Social features require SQLite or PostgreSQL storage.');
  }
  async removeFriend(): Promise<boolean> { return false; }
  async areFriends(): Promise<boolean> { return false; }
  async blockUser(): Promise<void> {
    throw new SocialError(503, 'SOCIAL_REQUIRES_DB', 'Social features require SQLite or PostgreSQL storage.');
  }
  async unblockUser(): Promise<boolean> { return false; }
  async listBlockedUsers(): Promise<BlockedUserRecord[]> { return []; }
  async isBlockedBetween(): Promise<boolean> { return false; }
  async getOrCreateConversation(): Promise<ConversationSummary> {
    throw new SocialError(503, 'SOCIAL_REQUIRES_DB', 'Social features require SQLite or PostgreSQL storage.');
  }
  async listConversations(): Promise<ConversationSummary[]> { return []; }
  async listPrivateMessages(): Promise<PrivateMessageRecord[]> { return []; }
  async sendPrivateMessage(): Promise<PrivateMessageRecord> {
    throw new SocialError(503, 'SOCIAL_REQUIRES_DB', 'Social features require SQLite or PostgreSQL storage.');
  }
  async markConversationRead(): Promise<void> {}
  async getUnreadMessageCount(): Promise<number> { return 0; }
  async listGlobalMessages(): Promise<GlobalChatMessageRecord[]> { return []; }
  async sendGlobalMessage(): Promise<GlobalChatMessageRecord> {
    throw new SocialError(503, 'SOCIAL_REQUIRES_DB', 'Social features require SQLite or PostgreSQL storage.');
  }
  async deleteGlobalMessage(): Promise<boolean> { return false; }
  async markGlobalChatRead(): Promise<void> {}
  async getUnreadGlobalCount(): Promise<number> { return 0; }
  async listRoomMessages(): Promise<CoopRoomChatMessage[]> { return []; }
  async sendRoomMessage(): Promise<{ message: CoopRoomChatMessage; roomEventId: number }> {
    throw new SocialError(503, 'SOCIAL_REQUIRES_DB', 'Room chat requires SQLite or PostgreSQL storage.');
  }
  async createNotification(_input: { recipientAccountId: string; kind: NotificationKind; title: string; body: string }): Promise<NotificationRecord | null> {
    return null;
  }
  async listNotifications(accountId: string): Promise<{ notifications: NotificationRecord[]; unreadCount: number }> {
    const list = this.notifications.get(accountId) ?? [];
    return { notifications: list, unreadCount: list.filter((n) => !n.isRead).length };
  }
  async markNotificationRead(): Promise<boolean> { return false; }
  async markAllNotificationsRead(): Promise<number> { return 0; }
  async getStreamSummary(): Promise<SocialStreamSummary> {
    return {
      unreadNotifications: 0,
      unreadMessages: 0,
      unreadGlobalChat: 0,
      pendingFriendRequests: 0,
      latestGlobalMessageId: 0,
      latestPrivateMessageId: 0,
    };
  }
  async createReport(_input: { reporterAccountId: string; surface: ReportSurface; reason: string }): Promise<MessageReportRecord> {
    throw new SocialError(503, 'SOCIAL_REQUIRES_DB', 'Moderation requires SQLite or PostgreSQL storage.');
  }
  async listReports(_status?: ReportStatus): Promise<MessageReportRecord[]> { return []; }
  async resolveReport(): Promise<MessageReportRecord | null> { return null; }
  async setUserChatMute(): Promise<MuteState> {
    throw new SocialError(503, 'SOCIAL_REQUIRES_DB', 'Moderation requires SQLite or PostgreSQL storage.');
  }
}
