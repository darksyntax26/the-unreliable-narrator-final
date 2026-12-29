import { Router, type Request, type Response } from 'express';
import { extractRawGuestToken } from '../auth/cookies.js';
import { hashPlayerToken } from '../game/profileStore.js';
import { getAuthContext, requireAuth } from '../middleware/authMiddleware.js';
import { createIpRateLimiter } from '../middleware/rateLimit.js';
import { getSocialRepository, type SocialRepository } from '../repositories/socialRepository.js';
import {
  MAX_GLOBAL_MESSAGE_LEN,
  MAX_PRIVATE_MESSAGE_LEN,
  MAX_REPORT_DETAILS_LEN,
  MAX_REPORT_REASON_LEN,
  SocialError,
  sanitizeChatMessage,
  sanitizePlainLine,
} from '../social/socialHelpers.js';
import {
  getUtcDayKey,
  getUtcIsoWeekKey,
  isValidDayKey,
  isValidWeekKey,
} from '../social/timeKeys.js';
import type { ProfileVisibility, ReportSurface, UserPrivacySettings } from '../types.js';

export interface SocialRouterOptions {
  socialRepo?: SocialRepository;
  ssePollIntervalMs?: number;
}

function getViewerIds(req: Request): { accountId: string | null; tokenHash: string | null } {
  const ctx = getAuthContext(req);
  if (ctx.kind === 'account') {
    return { accountId: ctx.account.id, tokenHash: ctx.ownerTokenHash };
  }
  const guest = extractRawGuestToken(req);
  return { accountId: null, tokenHash: guest ? hashPlayerToken(guest) : null };
}

function handleError(res: Response, err: unknown, fallbackLabel: string): void {
  if (err instanceof SocialError) {
    res.status(err.status).json({ error: err.code, message: err.message });
    return;
  }
  console.error(`[${fallbackLabel}] failed:`, err instanceof Error ? err.message : 'unknown');
  res.status(500).json({ error: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' });
}

function parseOptionalPositiveInt(raw: unknown): number | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const str = String(raw).trim();
  if (!/^\d+$/.test(str)) return undefined;
  const num = Number(str);
  return Number.isSafeInteger(num) && num > 0 ? num : undefined;
}

const VALID_VISIBILITIES = new Set<ProfileVisibility>(['public', 'friends', 'private']);
const VALID_SURFACES = new Set<ReportSurface>(['private', 'global', 'room', 'profile']);

export function createSocialRouter(options?: SocialRouterOptions): Router {
  const router = Router();
  const repo = (): SocialRepository => options?.socialRepo ?? getSocialRepository();
  const ssePollMs = Math.max(500, Math.min(10_000, options?.ssePollIntervalMs ?? 2_000));

  const readLimiter = createIpRateLimiter({ windowMs: 60_000, maxRequests: 120, label: 'social' });
  const writeLimiter = createIpRateLimiter({ windowMs: 60_000, maxRequests: 40, label: 'social action' });
  const chatLimiter = createIpRateLimiter({ windowMs: 60_000, maxRequests: 25, label: 'chat message' });
  const reportLimiter = createIpRateLimiter({ windowMs: 60_000, maxRequests: 10, label: 'report' });

  // Touch active presence (debounced inside repository) for authenticated callers.
  router.use((req, _res, next) => {
    const ctx = getAuthContext(req);
    if (ctx.kind === 'account') {
      void repo().touchUserActive(ctx.account.id).catch(() => {});
    }
    next();
  });

  // ------------------------------------------------------------------
  // 1. Leaderboards (Public read; privacy-filtered server-side)
  // ------------------------------------------------------------------
  router.get('/leaderboards/daily', readLimiter, async (req: Request, res: Response) => {
    try {
      const requested = typeof req.query.day === 'string' ? req.query.day.trim() : '';
      const dayKey = requested && isValidDayKey(requested) ? requested : getUtcDayKey();
      if (requested && !isValidDayKey(requested)) {
        res.status(400).json({ error: 'INVALID_DATE', message: 'Use YYYY-MM-DD UTC date format.' });
        return;
      }
      const { accountId, tokenHash } = getViewerIds(req);
      const board = await repo().getDailyLeaderboard({
        dayKey,
        viewerAccountId: accountId,
        viewerTokenHash: tokenHash,
        limit: 50,
      });
      res.json(board);
    } catch (err) {
      handleError(res, err, 'GET /api/social/leaderboards/daily');
    }
  });

  router.get('/leaderboards/weekly', readLimiter, async (req: Request, res: Response) => {
    try {
      const requested = typeof req.query.week === 'string' ? req.query.week.trim() : '';
      const weekKey = requested && isValidWeekKey(requested) ? requested : getUtcIsoWeekKey();
      if (requested && !isValidWeekKey(requested)) {
        res.status(400).json({ error: 'INVALID_WEEK', message: 'Use YYYY-Www ISO week format.' });
        return;
      }
      const { accountId, tokenHash } = getViewerIds(req);
      const board = await repo().getWeeklyLeaderboard({
        weekKey,
        viewerAccountId: accountId,
        viewerTokenHash: tokenHash,
        limit: 10,
      });
      res.json(board);
    } catch (err) {
      handleError(res, err, 'GET /api/social/leaderboards/weekly');
    }
  });

  // ------------------------------------------------------------------
  // 2. Public Player Profiles & Search
  // ------------------------------------------------------------------
  router.get('/players/search', requireAuth, readLimiter, async (req: Request, res: Response) => {
    try {
      const ctx = getAuthContext(req);
      if (ctx.kind !== 'account') return;
      const query = sanitizePlainLine(req.query.q, 40);
      if (!query) {
        res.json({ players: [] });
        return;
      }
      const players = await repo().searchPlayers({ query, viewerAccountId: ctx.account.id, limit: 20 });
      res.json({ players });
    } catch (err) {
      handleError(res, err, 'GET /api/social/players/search');
    }
  });

  router.get('/players/:identifier', readLimiter, async (req: Request, res: Response) => {
    try {
      const identifier = sanitizePlainLine(req.params.identifier, 64);
      if (!identifier) {
        res.status(400).json({ error: 'INVALID_IDENTIFIER', message: 'Valid username or player ID required.' });
        return;
      }
      const { accountId } = getViewerIds(req);
      const profile = await repo().getPublicProfile({ identifier, viewerAccountId: accountId });
      if (!profile) {
        res.status(404).json({ error: 'PLAYER_NOT_FOUND', message: 'Player profile not found.' });
        return;
      }
      res.json({ profile });
    } catch (err) {
      handleError(res, err, 'GET /api/social/players/:identifier');
    }
  });

  // ------------------------------------------------------------------
  // 3. Privacy & Notification Preferences + Mute State
  // ------------------------------------------------------------------
  router.get('/privacy', requireAuth, readLimiter, async (req: Request, res: Response) => {
    try {
      const ctx = getAuthContext(req);
      if (ctx.kind !== 'account') return;
      const [settings, mute] = await Promise.all([
        repo().getPrivacySettings(ctx.account.id),
        repo().getMuteState(ctx.account.id),
      ]);
      res.json({ settings, mute });
    } catch (err) {
      handleError(res, err, 'GET /api/social/privacy');
    }
  });

  router.patch('/privacy', requireAuth, writeLimiter, async (req: Request, res: Response) => {
    try {
      const ctx = getAuthContext(req);
      if (ctx.kind !== 'account') return;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const patch: Partial<UserPrivacySettings> = {};
      if (typeof body.profileVisibility === 'string') {
        if (!VALID_VISIBILITIES.has(body.profileVisibility as ProfileVisibility)) {
          res.status(400).json({ error: 'INVALID_VISIBILITY', message: 'Choose public, friends, or private.' });
          return;
        }
        patch.profileVisibility = body.profileVisibility as ProfileVisibility;
      }
      const boolKeys: Array<Exclude<keyof UserPrivacySettings, 'profileVisibility'>> = [
        'showOnlineStatus',
        'showStats',
        'showAchievements',
        'showActivity',
        'showLeaderboard',
        'allowFriendRequests',
        'notifyFriendRequests',
        'notifyPrivateMessages',
        'notifyGlobalMentions',
        'notifyRoomInvites',
        'notifyLeaderboards',
      ];
      for (const k of boolKeys) {
        if (typeof body[k] === 'boolean') {
          patch[k] = body[k] as boolean;
        }
      }
      const settings = await repo().updatePrivacySettings(ctx.account.id, patch);
      res.json({ settings });
    } catch (err) {
      handleError(res, err, 'PATCH /api/social/privacy');
    }
  });

  // ------------------------------------------------------------------
  // 4. Friends, Requests & Blocks
  // ------------------------------------------------------------------
  router.get('/friends', requireAuth, readLimiter, async (req: Request, res: Response) => {
    try {
      const ctx = getAuthContext(req);
      if (ctx.kind !== 'account') return;
      const search = sanitizePlainLine(req.query.q, 40);
      const [friends, requests, blocked] = await Promise.all([
        repo().listFriends(ctx.account.id, search),
        repo().listFriendRequests(ctx.account.id),
        repo().listBlockedUsers(ctx.account.id),
      ]);
      res.json({ friends, incoming: requests.incoming, outgoing: requests.outgoing, blocked });
    } catch (err) {
      handleError(res, err, 'GET /api/social/friends');
    }
  });

  router.post('/friends/requests', requireAuth, writeLimiter, async (req: Request, res: Response) => {
    try {
      const ctx = getAuthContext(req);
      if (ctx.kind !== 'account') return;
      const targetAccountId = sanitizePlainLine((req.body as Record<string, unknown>)?.targetAccountId, 80);
      if (!targetAccountId) {
        res.status(400).json({ error: 'INVALID_TARGET', message: 'Target player ID is required.' });
        return;
      }
      const request = await repo().sendFriendRequest(ctx.account.id, targetAccountId);
      res.status(201).json({ request });
    } catch (err) {
      handleError(res, err, 'POST /api/social/friends/requests');
    }
  });

  router.post('/friends/requests/:id/respond', requireAuth, writeLimiter, async (req: Request, res: Response) => {
    try {
      const ctx = getAuthContext(req);
      if (ctx.kind !== 'account') return;
      const requestId = sanitizePlainLine(req.params.id, 80);
      const action = (req.body as Record<string, unknown>)?.action;
      if (action !== 'accept' && action !== 'reject' && action !== 'cancel') {
        res.status(400).json({ error: 'INVALID_ACTION', message: 'Action must be accept, reject, or cancel.' });
        return;
      }
      const result = await repo().respondFriendRequest({
        requestId,
        actorAccountId: ctx.account.id,
        action,
      });
      res.json(result);
    } catch (err) {
      handleError(res, err, 'POST /api/social/friends/requests/:id/respond');
    }
  });

  router.delete('/friends/:accountId', requireAuth, writeLimiter, async (req: Request, res: Response) => {
    try {
      const ctx = getAuthContext(req);
      if (ctx.kind !== 'account') return;
      const friendAccountId = sanitizePlainLine(req.params.accountId, 80);
      const removed = await repo().removeFriend(ctx.account.id, friendAccountId);
      res.json({ ok: true, removed });
    } catch (err) {
      handleError(res, err, 'DELETE /api/social/friends/:accountId');
    }
  });

  router.post('/blocks', requireAuth, writeLimiter, async (req: Request, res: Response) => {
    try {
      const ctx = getAuthContext(req);
      if (ctx.kind !== 'account') return;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const targetAccountId = sanitizePlainLine(body.targetAccountId, 80);
      const reason = sanitizePlainLine(body.reason, 120);
      if (!targetAccountId) {
        res.status(400).json({ error: 'INVALID_TARGET', message: 'Target player ID is required.' });
        return;
      }
      await repo().blockUser(ctx.account.id, targetAccountId, reason || undefined);
      res.status(201).json({ ok: true });
    } catch (err) {
      handleError(res, err, 'POST /api/social/blocks');
    }
  });

  router.delete('/blocks/:accountId', requireAuth, writeLimiter, async (req: Request, res: Response) => {
    try {
      const ctx = getAuthContext(req);
      if (ctx.kind !== 'account') return;
      const targetAccountId = sanitizePlainLine(req.params.accountId, 80);
      const unblocked = await repo().unblockUser(ctx.account.id, targetAccountId);
      res.json({ ok: true, unblocked });
    } catch (err) {
      handleError(res, err, 'DELETE /api/social/blocks/:accountId');
    }
  });

  // ------------------------------------------------------------------
  // 5. Private 1:1 Friend Messaging
  // ------------------------------------------------------------------
  router.get('/conversations', requireAuth, readLimiter, async (req: Request, res: Response) => {
    try {
      const ctx = getAuthContext(req);
      if (ctx.kind !== 'account') return;
      const search = sanitizePlainLine(req.query.q, 40);
      const conversations = await repo().listConversations(ctx.account.id, search);
      res.json({ conversations });
    } catch (err) {
      handleError(res, err, 'GET /api/social/conversations');
    }
  });

  router.post('/conversations', requireAuth, writeLimiter, async (req: Request, res: Response) => {
    try {
      const ctx = getAuthContext(req);
      if (ctx.kind !== 'account') return;
      const targetAccountId = sanitizePlainLine((req.body as Record<string, unknown>)?.targetAccountId, 80);
      if (!targetAccountId) {
        res.status(400).json({ error: 'INVALID_TARGET', message: 'Friend account ID is required.' });
        return;
      }
      const conversation = await repo().getOrCreateConversation(ctx.account.id, targetAccountId);
      res.status(201).json({ conversation });
    } catch (err) {
      handleError(res, err, 'POST /api/social/conversations');
    }
  });

  router.get('/conversations/:id/messages', requireAuth, readLimiter, async (req: Request, res: Response) => {
    try {
      const ctx = getAuthContext(req);
      if (ctx.kind !== 'account') return;
      const conversationId = sanitizePlainLine(req.params.id, 80);
      const messages = await repo().listPrivateMessages({
        conversationId,
        viewerAccountId: ctx.account.id,
        afterMessageId: parseOptionalPositiveInt(req.query.after),
        beforeMessageId: parseOptionalPositiveInt(req.query.before),
        limit: parseOptionalPositiveInt(req.query.limit) ?? 50,
      });
      res.json({ messages });
    } catch (err) {
      handleError(res, err, 'GET /api/social/conversations/:id/messages');
    }
  });

  router.post('/conversations/:id/messages', requireAuth, chatLimiter, async (req: Request, res: Response) => {
    try {
      const ctx = getAuthContext(req);
      if (ctx.kind !== 'account') return;
      const conversationId = sanitizePlainLine(req.params.id, 80);
      const bodyObj = (req.body ?? {}) as Record<string, unknown>;
      const body = sanitizeChatMessage(bodyObj.body, MAX_PRIVATE_MESSAGE_LEN);
      if (!body) {
        res.status(400).json({ error: 'EMPTY_MESSAGE', message: 'Enter a message before sending.' });
        return;
      }
      const clientMsgId = sanitizePlainLine(bodyObj.clientMsgId, 64) || null;
      const message = await repo().sendPrivateMessage({
        conversationId,
        senderAccountId: ctx.account.id,
        body,
        clientMsgId,
      });
      res.status(201).json({ message });
    } catch (err) {
      handleError(res, err, 'POST /api/social/conversations/:id/messages');
    }
  });

  router.post('/conversations/:id/read', requireAuth, writeLimiter, async (req: Request, res: Response) => {
    try {
      const ctx = getAuthContext(req);
      if (ctx.kind !== 'account') return;
      const conversationId = sanitizePlainLine(req.params.id, 80);
      const upToMessageId = parseOptionalPositiveInt((req.body as Record<string, unknown>)?.upToMessageId) ?? 0;
      await repo().markConversationRead(conversationId, ctx.account.id, upToMessageId);
      res.json({ ok: true });
    } catch (err) {
      handleError(res, err, 'POST /api/social/conversations/:id/read');
    }
  });

  // ------------------------------------------------------------------
  // 6. Global Community Chat
  // ------------------------------------------------------------------
  router.get('/global-chat/messages', readLimiter, async (req: Request, res: Response) => {
    try {
      const { accountId } = getViewerIds(req);
      const messages = await repo().listGlobalMessages({
        viewerAccountId: accountId,
        afterMessageId: parseOptionalPositiveInt(req.query.after),
        beforeMessageId: parseOptionalPositiveInt(req.query.before),
        limit: parseOptionalPositiveInt(req.query.limit) ?? 50,
      });
      const mute = accountId ? await repo().getMuteState(accountId) : null;
      res.json({ messages, mute });
    } catch (err) {
      handleError(res, err, 'GET /api/social/global-chat/messages');
    }
  });

  router.post('/global-chat/messages', requireAuth, chatLimiter, async (req: Request, res: Response) => {
    try {
      const ctx = getAuthContext(req);
      if (ctx.kind !== 'account') return;
      const body = sanitizeChatMessage((req.body as Record<string, unknown>)?.body, MAX_GLOBAL_MESSAGE_LEN);
      if (!body) {
        res.status(400).json({ error: 'EMPTY_MESSAGE', message: 'Enter a message before sending.' });
        return;
      }
      const message = await repo().sendGlobalMessage(ctx.account.id, body);
      res.status(201).json({ message });
    } catch (err) {
      handleError(res, err, 'POST /api/social/global-chat/messages');
    }
  });

  router.post('/global-chat/read', requireAuth, writeLimiter, async (req: Request, res: Response) => {
    try {
      const ctx = getAuthContext(req);
      if (ctx.kind !== 'account') return;
      const upToMessageId = parseOptionalPositiveInt((req.body as Record<string, unknown>)?.upToMessageId) ?? 0;
      await repo().markGlobalChatRead(ctx.account.id, upToMessageId);
      res.json({ ok: true });
    } catch (err) {
      handleError(res, err, 'POST /api/social/global-chat/read');
    }
  });

  // ------------------------------------------------------------------
  // 7. Notifications & Real-Time Cross-Instance Social Stream (SSE)
  // ------------------------------------------------------------------
  router.get('/notifications', requireAuth, readLimiter, async (req: Request, res: Response) => {
    try {
      const ctx = getAuthContext(req);
      if (ctx.kind !== 'account') return;
      const data = await repo().listNotifications(ctx.account.id, 50);
      res.json(data);
    } catch (err) {
      handleError(res, err, 'GET /api/social/notifications');
    }
  });

  router.post('/notifications/:id/read', requireAuth, writeLimiter, async (req: Request, res: Response) => {
    try {
      const ctx = getAuthContext(req);
      if (ctx.kind !== 'account') return;
      const notificationId = sanitizePlainLine(req.params.id, 80);
      const updated = await repo().markNotificationRead(ctx.account.id, notificationId);
      res.json({ ok: true, updated });
    } catch (err) {
      handleError(res, err, 'POST /api/social/notifications/:id/read');
    }
  });

  router.post('/notifications/read-all', requireAuth, writeLimiter, async (req: Request, res: Response) => {
    try {
      const ctx = getAuthContext(req);
      if (ctx.kind !== 'account') return;
      const count = await repo().markAllNotificationsRead(ctx.account.id);
      res.json({ ok: true, count });
    } catch (err) {
      handleError(res, err, 'POST /api/social/notifications/read-all');
    }
  });

  router.get('/summary', requireAuth, readLimiter, async (req: Request, res: Response) => {
    try {
      const ctx = getAuthContext(req);
      if (ctx.kind !== 'account') return;
      const summary = await repo().getStreamSummary(ctx.account.id);
      res.json(summary);
    } catch (err) {
      handleError(res, err, 'GET /api/social/summary');
    }
  });

  /**
   * GET /api/social/stream
   * Lightweight authenticated SSE stream polling the DB summary while connected
   * so unread counts, DMs, friend requests, and global chat stay synchronized across
   * multiple server instances without extra broker infrastructure.
   */
  router.get('/stream', requireAuth, async (req: Request, res: Response) => {
    const ctx = getAuthContext(req);
    if (ctx.kind !== 'account') return;
    const accountId = ctx.account.id;

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let lastPayload = '';
    const emitSummary = async () => {
      try {
        const summary = await repo().getStreamSummary(accountId);
        const serialized = JSON.stringify(summary);
        if (serialized !== lastPayload) {
          lastPayload = serialized;
          res.write(`event: summary\ndata: ${serialized}\n\n`);
        }
      } catch {
        // swallow transient poll errors while client stays open
      }
    };

    await emitSummary();

    const pollTimer = setInterval(() => {
      void emitSummary();
    }, ssePollMs);
    pollTimer.unref();

    const pingTimer = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(pingTimer);
      }
    }, 20_000);
    pingTimer.unref();

    req.on('close', () => {
      clearInterval(pollTimer);
      clearInterval(pingTimer);
    });
  });

  // ------------------------------------------------------------------
  // 8. User Reporting (Any authenticated player; reviewed by admins)
  // ------------------------------------------------------------------
  router.post('/reports', requireAuth, reportLimiter, async (req: Request, res: Response) => {
    try {
      const ctx = getAuthContext(req);
      if (ctx.kind !== 'account') return;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const surface = String(body.surface ?? '') as ReportSurface;
      if (!VALID_SURFACES.has(surface)) {
        res.status(400).json({ error: 'INVALID_SURFACE', message: 'Invalid report surface.' });
        return;
      }
      const reason = sanitizePlainLine(body.reason, MAX_REPORT_REASON_LEN);
      if (!reason || reason.length < 3) {
        res.status(400).json({ error: 'INVALID_REASON', message: 'Please provide a brief reason for the report.' });
        return;
      }
      const details = sanitizeChatMessage(body.details, MAX_REPORT_DETAILS_LEN);
      const targetAccountId = sanitizePlainLine(body.targetAccountId, 80) || null;
      const messageId = sanitizePlainLine(body.messageId, 40) || null;
      const conversationOrRoomId = sanitizePlainLine(body.conversationOrRoomId, 80) || null;

      const report = await repo().createReport({
        reporterAccountId: ctx.account.id,
        targetAccountId,
        surface,
        messageId,
        conversationOrRoomId,
        reason,
        details,
      });
      res.status(201).json({ report });
    } catch (err) {
      handleError(res, err, 'POST /api/social/reports');
    }
  });

  return router;
}
