import { requestJson } from './api';
import type { AchievementId } from '../types/game';

export type ProfileVisibility = 'public' | 'friends' | 'private';
export type NotificationKind =
  | 'friend_request'
  | 'friend_accepted'
  | 'private_message'
  | 'global_mention'
  | 'room_invite'
  | 'room_activity'
  | 'leaderboard_achievement'
  | 'weekly_win'
  | 'moderation';
export type ReportSurface = 'private' | 'global' | 'room' | 'profile';
export type ReportStatus = 'open' | 'reviewed' | 'dismissed' | 'actioned';

export interface UserPrivacySettings {
  profileVisibility: ProfileVisibility;
  showOnlineStatus: boolean;
  showStats: boolean;
  showAchievements: boolean;
  showActivity: boolean;
  showLeaderboard: boolean;
  allowFriendRequests: boolean;
  notifyFriendRequests: boolean;
  notifyPrivateMessages: boolean;
  notifyGlobalMentions: boolean;
  notifyRoomInvites: boolean;
  notifyLeaderboards: boolean;
}

export interface MuteState {
  muted: boolean;
  mutedUntil: string | null;
  reason: string | null;
}

export interface PublicPlayerCard {
  accountId: string;
  username: string | null;
  displayName: string;
  photoUrl: string | null;
  level: number;
  careerTitle: string;
  online: boolean | null;
  isFriend?: boolean;
  requestState?: 'none' | 'outgoing' | 'incoming' | 'blocked';
  pendingRequestId?: string | null;
}

export interface LeaderboardEntry {
  rank: number;
  accountId: string | null;
  username: string | null;
  displayName: string;
  photoUrl: string | null;
  xpEarned: number;
  totalXp: number;
  level: number;
  careerTitle: string;
  bestScore: number;
  casesCompleted: number;
  achievementCount: number;
  topBadges: AchievementId[];
  isYou: boolean;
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

export interface CoopRoomChatMessage {
  messageId: number;
  roomCode: string;
  senderAccountId: string | null;
  senderDisplayName: string;
  senderUsername: string | null;
  senderPhotoUrl: string | null;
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

export interface SocialStreamSummary {
  unreadNotifications: number;
  unreadMessages: number;
  unreadGlobalChat: number;
  pendingFriendRequests: number;
  latestGlobalMessageId: number;
  latestPrivateMessageId: number;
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

export const socialApi = {
  // Leaderboards
  getDailyLeaderboard(day?: string) {
    const q = day ? `?day=${encodeURIComponent(day)}` : '';
    return requestJson<LeaderboardResponse>(`/api/social/leaderboards/daily${q}`);
  },
  getWeeklyLeaderboard(week?: string) {
    const q = week ? `?week=${encodeURIComponent(week)}` : '';
    return requestJson<LeaderboardResponse>(`/api/social/leaderboards/weekly${q}`);
  },

  // Profiles & Search
  searchPlayers(q: string) {
    return requestJson<{ players: PublicPlayerCard[] }>(
      `/api/social/players/search?q=${encodeURIComponent(q)}`,
    );
  },
  getPublicProfile(identifier: string) {
    return requestJson<{ profile: PublicProfileDetail }>(
      `/api/social/players/${encodeURIComponent(identifier)}`,
    );
  },

  // Privacy & Notification Prefs
  getPrivacy() {
    return requestJson<{ settings: UserPrivacySettings; mute: MuteState }>('/api/social/privacy');
  },
  updatePrivacy(patch: Partial<UserPrivacySettings>) {
    return requestJson<{ settings: UserPrivacySettings }>('/api/social/privacy', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  // Friends & Blocks
  getFriends(search?: string) {
    const q = search ? `?q=${encodeURIComponent(search)}` : '';
    return requestJson<{
      friends: PublicPlayerCard[];
      incoming: FriendRequestRecord[];
      outgoing: FriendRequestRecord[];
      blocked: BlockedUserRecord[];
    }>(`/api/social/friends${q}`);
  },
  sendFriendRequest(targetAccountId: string) {
    return requestJson<{ request: FriendRequestRecord }>('/api/social/friends/requests', {
      method: 'POST',
      body: JSON.stringify({ targetAccountId }),
    });
  },
  respondFriendRequest(requestId: string, action: 'accept' | 'reject' | 'cancel') {
    return requestJson<{ status: 'accepted' | 'rejected' | 'cancelled'; otherAccountId: string }>(
      `/api/social/friends/requests/${encodeURIComponent(requestId)}/respond`,
      { method: 'POST', body: JSON.stringify({ action }) },
    );
  },
  removeFriend(accountId: string) {
    return requestJson<{ ok: boolean; removed: boolean }>(
      `/api/social/friends/${encodeURIComponent(accountId)}`,
      { method: 'DELETE' },
    );
  },
  blockUser(targetAccountId: string, reason?: string) {
    return requestJson<{ ok: boolean }>('/api/social/blocks', {
      method: 'POST',
      body: JSON.stringify({ targetAccountId, reason }),
    });
  },
  unblockUser(accountId: string) {
    return requestJson<{ ok: boolean; unblocked: boolean }>(
      `/api/social/blocks/${encodeURIComponent(accountId)}`,
      { method: 'DELETE' },
    );
  },

  // Private Conversations
  listConversations(search?: string) {
    const q = search ? `?q=${encodeURIComponent(search)}` : '';
    return requestJson<{ conversations: ConversationSummary[] }>(`/api/social/conversations${q}`);
  },
  openConversation(targetAccountId: string) {
    return requestJson<{ conversation: ConversationSummary }>('/api/social/conversations', {
      method: 'POST',
      body: JSON.stringify({ targetAccountId }),
    });
  },
  listPrivateMessages(conversationId: string, opts?: { after?: number; before?: number; limit?: number }) {
    const params = new URLSearchParams();
    if (opts?.after) params.set('after', String(opts.after));
    if (opts?.before) params.set('before', String(opts.before));
    if (opts?.limit) params.set('limit', String(opts.limit));
    const qs = params.toString();
    return requestJson<{ messages: PrivateMessageRecord[] }>(
      `/api/social/conversations/${encodeURIComponent(conversationId)}/messages${qs ? `?${qs}` : ''}`,
    );
  },
  sendPrivateMessage(conversationId: string, body: string, clientMsgId?: string) {
    return requestJson<{ message: PrivateMessageRecord }>(
      `/api/social/conversations/${encodeURIComponent(conversationId)}/messages`,
      { method: 'POST', body: JSON.stringify({ body, clientMsgId }) },
    );
  },
  markConversationRead(conversationId: string, upToMessageId: number) {
    return requestJson<{ ok: boolean }>(
      `/api/social/conversations/${encodeURIComponent(conversationId)}/read`,
      { method: 'POST', body: JSON.stringify({ upToMessageId }) },
    );
  },

  // Global Chat
  listGlobalMessages(opts?: { after?: number; before?: number; limit?: number }) {
    const params = new URLSearchParams();
    if (opts?.after) params.set('after', String(opts.after));
    if (opts?.before) params.set('before', String(opts.before));
    if (opts?.limit) params.set('limit', String(opts.limit));
    const qs = params.toString();
    return requestJson<{ messages: GlobalChatMessageRecord[]; mute: MuteState | null }>(
      `/api/social/global-chat/messages${qs ? `?${qs}` : ''}`,
    );
  },
  sendGlobalMessage(body: string) {
    return requestJson<{ message: GlobalChatMessageRecord }>('/api/social/global-chat/messages', {
      method: 'POST',
      body: JSON.stringify({ body }),
    });
  },
  markGlobalChatRead(upToMessageId: number) {
    return requestJson<{ ok: boolean }>('/api/social/global-chat/read', {
      method: 'POST',
      body: JSON.stringify({ upToMessageId }),
    });
  },

  // Notifications & Summary
  listNotifications() {
    return requestJson<{ notifications: NotificationRecord[]; unreadCount: number }>(
      '/api/social/notifications',
    );
  },
  markNotificationRead(id: string) {
    return requestJson<{ ok: boolean }>(
      `/api/social/notifications/${encodeURIComponent(id)}/read`,
      { method: 'POST' },
    );
  },
  markAllNotificationsRead() {
    return requestJson<{ ok: boolean; count: number }>('/api/social/notifications/read-all', {
      method: 'POST',
    });
  },
  getSummary() {
    return requestJson<SocialStreamSummary>('/api/social/summary');
  },

  // Room Chat & Invites
  listRoomMessages(roomCode: string, after?: number) {
    const q = after ? `?after=${after}` : '';
    return requestJson<{ messages: CoopRoomChatMessage[] }>(
      `/api/rooms/${encodeURIComponent(roomCode)}/chat${q}`,
    );
  },
  sendRoomMessage(roomCode: string, body: string) {
    return requestJson<{ message: CoopRoomChatMessage; roomEventId: number }>(
      `/api/rooms/${encodeURIComponent(roomCode)}/chat`,
      { method: 'POST', body: JSON.stringify({ body }) },
    );
  },
  inviteFriendToRoom(roomCode: string, targetAccountId: string) {
    return requestJson<{ ok: boolean }>(`/api/rooms/${encodeURIComponent(roomCode)}/invite`, {
      method: 'POST',
      body: JSON.stringify({ targetAccountId }),
    });
  },

  // Reports & Admin Moderation
  createReport(input: {
    targetAccountId?: string | null;
    surface: ReportSurface;
    messageId?: string | null;
    conversationOrRoomId?: string | null;
    reason: string;
    details?: string;
  }) {
    return requestJson<{ report: MessageReportRecord }>('/api/social/reports', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  adminGetStatus() {
    return requestJson<{
      ok: boolean;
      dbProvider: string;
      sessionProvider: string;
      accountProvider: string;
      totalAccounts: number;
      totalProfiles: number;
      activeInvestigationSessions: number;
      openReportsCount: number;
      recentAuditEvents: Array<{
        id: string;
        action: string;
        actorAccountId: string | null;
        targetAccountId: string | null;
        metadata: Record<string, string | number | boolean | null>;
        createdAt: string;
      }>;
    }>('/api/admin/status');
  },
  adminListReports(status?: ReportStatus) {
    const q = status ? `?status=${encodeURIComponent(status)}` : '';
    return requestJson<{ reports: MessageReportRecord[] }>(`/api/admin/reports${q}`);
  },
  adminResolveReport(reportId: string, status: ReportStatus, resolutionNote?: string) {
    return requestJson<{ report: MessageReportRecord }>(
      `/api/admin/reports/${encodeURIComponent(reportId)}/resolve`,
      { method: 'POST', body: JSON.stringify({ status, resolutionNote }) },
    );
  },
  adminDeleteGlobalMessage(messageId: number) {
    return requestJson<{ ok: boolean; messageId: number }>(
      `/api/admin/global-chat/${messageId}`,
      { method: 'DELETE' },
    );
  },
  adminSetMute(targetAccountId: string, durationHours: number, reason?: string) {
    return requestJson<{ ok: boolean; mute: MuteState }>('/api/admin/moderation/mute', {
      method: 'POST',
      body: JSON.stringify({ targetAccountId, durationHours, reason }),
    });
  },
};
