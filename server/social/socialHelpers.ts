import type { UserPrivacySettings } from '../types.js';

export const ONLINE_WINDOW_MS = 3 * 60 * 1000; // 3 minutes
export const MAX_PRIVATE_MESSAGE_LEN = 1000;
export const MAX_GLOBAL_MESSAGE_LEN = 500;
export const MAX_ROOM_CHAT_MESSAGE_LEN = 500;
export const MAX_ROOM_CHAT_MESSAGES = 200;
export const MAX_REPORT_REASON_LEN = 80;
export const MAX_REPORT_DETAILS_LEN = 600;
export const ACTIVE_TOUCH_DEBOUNCE_MS = 30_000;

export const DEFAULT_PRIVACY_SETTINGS: UserPrivacySettings = {
  profileVisibility: 'public',
  showOnlineStatus: true,
  showStats: true,
  showAchievements: true,
  showActivity: true,
  showLeaderboard: true,
  allowFriendRequests: true,
  notifyFriendRequests: true,
  notifyPrivateMessages: true,
  notifyGlobalMentions: true,
  notifyRoomInvites: true,
  notifyLeaderboards: true,
};

export class SocialError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'SocialError';
    this.status = status;
    this.code = code;
  }
}

export function pairAccounts(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}

export function isUserOnline(lastActiveAt: string | null | undefined, nowMs = Date.now()): boolean {
  if (!lastActiveAt) return false;
  const parsed = Date.parse(lastActiveAt);
  if (!Number.isFinite(parsed)) return false;
  return nowMs - parsed <= ONLINE_WINDOW_MS;
}

/**
 * Strips control characters, trims excessive newlines/whitespace, and bounds length.
 * Messages are always rendered as plain text (React escapes HTML automatically).
 */
export function sanitizeChatMessage(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw
    .replace(/\r\n/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return cleaned.slice(0, maxLen);
}

export function sanitizePlainLine(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function buildMessagePreview(body: string, maxLen = 84): string {
  const flat = body.replace(/\s+/g, ' ').trim();
  if (flat.length <= maxLen) return flat;
  return `${flat.slice(0, maxLen - 1)}…`;
}

export function extractMentions(body: string): string[] {
  const matches = body.matchAll(/@([a-z0-9_]{3,24})/gi);
  const out = new Set<string>();
  for (const m of matches) {
    out.add(m[1].toLowerCase());
  }
  return Array.from(out).slice(0, 5);
}

export function isValidSafeLinkHash(raw: string | null | undefined): string | null {
  if (!raw) return null;
  if (!raw.startsWith('#/') || raw.length > 160) return null;
  if (/[\u0000-\u001F\u007F<>]/.test(raw)) return null;
  return raw;
}

export function isSpamRepeatedMessage(previousBody: string | null, nextBody: string): boolean {
  if (!previousBody) return false;
  return previousBody.trim().toLowerCase() === nextBody.trim().toLowerCase();
}
