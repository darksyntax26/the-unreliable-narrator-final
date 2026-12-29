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
  XpEventSource,
} from '../types.js';

export interface XpEventInput {
  idempotencyKey: string;
  ownerTokenHash: string;
  caseId?: string | null;
  source: XpEventSource;
  xpAmount: number;
  scoreAmount?: number;
  isWin?: boolean;
  createdAt?: string;
}

export interface ActivityEventInput {
  ownerTokenHash: string;
  accountId?: string | null;
  kind: 'case_completed' | 'perfect_case' | 'room_hosted' | 'room_joined' | 'achievement' | 'weekly_win';
  summary: string;
  caseId?: string | null;
  meta?: Record<string, string | number | boolean | null>;
  createdAt?: string;
}

export interface FriendRequestRecord {
  id: string;
  direction: 'incoming' | 'outgoing';
  status: 'pending' | 'accepted' | 'rejected' | 'cancelled';
  player: PublicPlayerCard;
  createdAt: string;
  respondedAt: string | null;
}

export interface BlockedUserRecord {
  accountId: string;
  username: string | null;
  displayName: string;
  photoUrl: string | null;
  blockedAt: string;
}

export interface ConversationSummary {
  id: string;
  otherPlayer: PublicPlayerCard;
  lastMessagePreview: string;
  lastMessageAt: string | null;
  unreadCount: number;
  isBlocked: boolean;
  isFriend: boolean;
}

export interface PrivateMessageRecord {
  messageId: number;
  conversationId: string;
  senderAccountId: string;
  senderUsername: string | null;
  senderDisplayName: string;
  senderPhotoUrl: string | null;
  isYou: boolean;
  body: string;
  deliveryState: 'sent' | 'read';
  createdAt: string;
}

export interface GlobalChatMessageRecord {
  messageId: number;
  senderAccountId: string;
  senderUsername: string | null;
  senderDisplayName: string;
  senderPhotoUrl: string | null;
  senderRole: 'player' | 'admin';
  isYou: boolean;
  body: string;
  createdAt: string;
}

export interface NotificationRecord {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  actorAccountId: string | null;
  actorUsername: string | null;
  actorDisplayName: string | null;
  linkHash: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface MessageReportRecord {
  id: string;
  reporterAccountId: string;
  reporterUsername: string | null;
  reporterDisplayName: string;
  targetAccountId: string | null;
  targetUsername: string | null;
  targetDisplayName: string | null;
  surface: ReportSurface;
  messageId: string | null;
  conversationOrRoomId: string | null;
  reason: string;
  details: string;
  status: ReportStatus;
  reviewedByAccountId: string | null;
  reviewedAt: string | null;
  resolutionNote: string | null;
  createdAt: string;
}

export interface PublicProfileDetail {
  accountId: string;
  username: string | null;
  displayName: string;
  photoUrl: string | null;
  role: 'player' | 'admin';
  visibility: ProfileVisibility;
  restricted: boolean;
  online: boolean | null;
  joinedAt: string;
  isSelf: boolean;
  isFriend: boolean;
  isBlocked: boolean;
  isBlockedByTarget: boolean;
  requestState: 'none' | 'outgoing' | 'incoming' | 'blocked';
  pendingRequestId: string | null;
  stats: {
    totalXp: number;
    level: number;
    careerTitle: string;
    progressPercent: number;
    nextRankXp: number | null;
    casesCompleted: number;
    totalWins: number;
    perfectCases: number;
    dailyRank: number | null;
    dailyXp: number;
    weeklyRank: number | null;
    weeklyXp: number;
    roomsHosted: number;
    roomsJoined: number;
  } | null;
  achievements: AchievementId[] | null;
  recentActivity: Array<{
    id: string;
    kind: string;
    summary: string;
    caseId: string | null;
    createdAt: string;
  }> | null;
}

export interface LeaderboardResponse {
  period: 'daily' | 'weekly';
  key: string;
  label: string;
  timezone: 'UTC';
  nextResetAt: string;
  limit: number;
  entries: LeaderboardEntry[];
  champion: LeaderboardEntry | null;
  yourRank: LeaderboardEntry | null;
  availableKeys: string[];
  previousWinners?: Array<{
    key: string;
    label: string;
    winner: LeaderboardEntry;
  }>;
}

export interface MuteState {
  muted: boolean;
  mutedUntil: string | null;
  reason: string | null;
}

export interface SocialStreamSummary {
  unreadNotifications: number;
  unreadMessages: number;
  unreadGlobalChat: number;
  pendingFriendRequests: number;
  latestGlobalMessageId: number;
  latestPrivateMessageId: number;
}

export interface SocialRepository {
  readonly provider: 'sqlite' | 'memory' | 'postgres';

  // --- Privacy & Presence ---
  getPrivacySettings(accountId: string): Promise<UserPrivacySettings>;
  updatePrivacySettings(
    accountId: string,
    patch: Partial<UserPrivacySettings>,
  ): Promise<UserPrivacySettings>;
  touchUserActive(accountId: string): Promise<void>;
  getMuteState(accountId: string): Promise<MuteState>;

  // --- XP Ledger & Leaderboards ---
  recordXpEvent(input: XpEventInput): Promise<boolean>;
  recordActivityEvent(input: ActivityEventInput): Promise<void>;
  getDailyLeaderboard(params: {
    dayKey: string;
    viewerAccountId: string | null;
    viewerTokenHash: string | null;
    limit?: number;
  }): Promise<LeaderboardResponse>;
  getWeeklyLeaderboard(params: {
    weekKey: string;
    viewerAccountId: string | null;
    viewerTokenHash: string | null;
    limit?: number;
  }): Promise<LeaderboardResponse>;

  // --- Public Profiles & Search ---
  getPublicProfile(params: {
    identifier: string; // username or accountId
    viewerAccountId: string | null;
  }): Promise<PublicProfileDetail | null>;
  searchPlayers(params: {
    query: string;
    viewerAccountId: string;
    limit?: number;
  }): Promise<PublicPlayerCard[]>;

  // --- Friends & Blocks ---
  listFriends(accountId: string, search?: string): Promise<PublicPlayerCard[]>;
  listFriendRequests(accountId: string): Promise<{
    incoming: FriendRequestRecord[];
    outgoing: FriendRequestRecord[];
  }>;
  sendFriendRequest(senderAccountId: string, recipientAccountId: string): Promise<FriendRequestRecord>;
  respondFriendRequest(params: {
    requestId: string;
    actorAccountId: string;
    action: 'accept' | 'reject' | 'cancel';
  }): Promise<{ status: 'accepted' | 'rejected' | 'cancelled'; otherAccountId: string }>;
  removeFriend(accountId: string, friendAccountId: string): Promise<boolean>;
  areFriends(accountA: string, accountB: string): Promise<boolean>;
  blockUser(blockerAccountId: string, blockedAccountId: string, reason?: string): Promise<void>;
  unblockUser(blockerAccountId: string, blockedAccountId: string): Promise<boolean>;
  listBlockedUsers(blockerAccountId: string): Promise<BlockedUserRecord[]>;
  isBlockedBetween(accountA: string, accountB: string): Promise<boolean>;

  // --- Private 1:1 Chat ---
  getOrCreateConversation(accountA: string, accountB: string): Promise<ConversationSummary>;
  listConversations(accountId: string, search?: string): Promise<ConversationSummary[]>;
  listPrivateMessages(params: {
    conversationId: string;
    viewerAccountId: string;
    afterMessageId?: number;
    beforeMessageId?: number;
    limit?: number;
  }): Promise<PrivateMessageRecord[]>;
  sendPrivateMessage(params: {
    conversationId: string;
    senderAccountId: string;
    body: string;
    clientMsgId?: string | null;
  }): Promise<PrivateMessageRecord>;
  markConversationRead(conversationId: string, readerAccountId: string, upToMessageId: number): Promise<void>;
  getUnreadMessageCount(accountId: string): Promise<number>;

  // --- Global Community Chat ---
  listGlobalMessages(params: {
    viewerAccountId: string | null;
    afterMessageId?: number;
    beforeMessageId?: number;
    limit?: number;
  }): Promise<GlobalChatMessageRecord[]>;
  sendGlobalMessage(senderAccountId: string, body: string): Promise<GlobalChatMessageRecord>;
  deleteGlobalMessage(messageId: number, adminAccountId: string): Promise<boolean>;
  markGlobalChatRead(accountId: string, upToMessageId: number): Promise<void>;
  getUnreadGlobalCount(accountId: string): Promise<number>;

  // --- Multiplayer Room Chat ---
  listRoomMessages(params: {
    roomCode: string;
    viewerTokenHash: string;
    afterMessageId?: number;
    limit?: number;
  }): Promise<CoopRoomChatMessage[]>;
  sendRoomMessage(params: {
    roomCode: string;
    senderTokenHash: string;
    senderAccountId: string | null;
    senderDisplayName: string;
    senderUsername: string | null;
    senderPhotoUrl: string | null;
    body: string;
  }): Promise<{ message: CoopRoomChatMessage; roomEventId: number }>;

  // --- Notifications ---
  createNotification(input: {
    recipientAccountId: string;
    kind: NotificationKind;
    title: string;
    body: string;
    actorAccountId?: string | null;
    linkHash?: string | null;
    dedupeKey?: string | null;
  }): Promise<NotificationRecord | null>;
  listNotifications(accountId: string, limit?: number): Promise<{
    notifications: NotificationRecord[];
    unreadCount: number;
  }>;
  markNotificationRead(accountId: string, notificationId: string): Promise<boolean>;
  markAllNotificationsRead(accountId: string): Promise<number>;
  getStreamSummary(accountId: string): Promise<SocialStreamSummary>;

  // --- Reports & Admin Moderation ---
  createReport(input: {
    reporterAccountId: string;
    targetAccountId?: string | null;
    surface: ReportSurface;
    messageId?: string | null;
    conversationOrRoomId?: string | null;
    reason: string;
    details?: string;
  }): Promise<MessageReportRecord>;
  listReports(status?: ReportStatus, limit?: number): Promise<MessageReportRecord[]>;
  resolveReport(params: {
    reportId: string;
    adminAccountId: string;
    status: ReportStatus;
    resolutionNote?: string | null;
  }): Promise<MessageReportRecord | null>;
  setUserChatMute(params: {
    targetAccountId: string;
    adminAccountId: string;
    mutedUntil: string | null;
    reason: string | null;
  }): Promise<MuteState>;
}

let activeSocialRepo: SocialRepository | null = null;

export function setSocialRepository(repo: SocialRepository): void {
  activeSocialRepo = repo;
}

export function peekSocialRepository(): SocialRepository | null {
  return activeSocialRepo;
}

export function getSocialRepository(): SocialRepository {
  if (!activeSocialRepo) {
    throw new Error('SocialRepository has not been initialized yet.');
  }
  return activeSocialRepo;
}

/**
 * Best-effort XP ledger hook called strictly from authoritative server reward paths.
 * Never throws into gameplay if social repo isn't initialized in minimal legacy tests.
 */
export async function recordAuthoritativeXpEvent(input: XpEventInput): Promise<void> {
  if (!activeSocialRepo || input.xpAmount <= 0) return;
  try {
    await activeSocialRepo.recordXpEvent(input);
  } catch (err) {
    console.error('[social xp_events] record failed:', err instanceof Error ? err.message : 'unknown');
  }
}

export async function recordAuthoritativeActivity(input: ActivityEventInput): Promise<void> {
  if (!activeSocialRepo) return;
  try {
    await activeSocialRepo.recordActivityEvent(input);
  } catch (err) {
    console.error('[social activity] record failed:', err instanceof Error ? err.message : 'unknown');
  }
}
