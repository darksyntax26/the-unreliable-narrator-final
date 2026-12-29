import { Router, type Request, type Response } from 'express';
import { getAccountRepository } from '../auth/accountStore.js';
import { getActiveDbProvider, getProfileRepository } from '../game/profileStore.js';
import { getSessionRepository } from '../game/sessionStore.js';
import { getAuthContext, requireAdmin, requireAuth } from '../middleware/authMiddleware.js';
import { createIpRateLimiter } from '../middleware/rateLimit.js';
import { getSocialRepository, peekSocialRepository } from '../repositories/socialRepository.js';
import { SocialError, sanitizePlainLine } from '../social/socialHelpers.js';
import type { ReportStatus } from '../types.js';

const VALID_REPORT_STATUSES = new Set<ReportStatus>(['open', 'reviewed', 'dismissed', 'actioned']);

/**
 * RBAC-protected admin router exposing operational status and V4 moderation actions.
 * Every endpoint enforces requireAuth + requireAdmin server-side and writes audit logs.
 */
export function createAdminRouter(): Router {
  const router = Router();
  const adminLimiter = createIpRateLimiter({
    windowMs: 60_000,
    maxRequests: 40,
    label: 'admin moderation',
  });

  router.use(adminLimiter, requireAuth, requireAdmin);

  router.get('/status', async (req: Request, res: Response) => {
    const ctx = getAuthContext(req);
    if (ctx.kind !== 'account' || ctx.account.role !== 'admin') {
      res.status(403).json({
        error: 'ADMIN_REQUIRED',
        message: 'Administrator privileges are required to access this resource.',
      });
      return;
    }

    try {
      const accountRepo = getAccountRepository();
      const profileRepo = getProfileRepository();
      const sessionRepo = getSessionRepository();

      const socialRepo = peekSocialRepository();
      const [totalAccounts, totalProfiles, activeInvestigationSessions, auditLogs, openReports] =
        await Promise.all([
          accountRepo.count(),
          profileRepo.count(),
          sessionRepo.count(),
          accountRepo.listAuditLogs(20),
          socialRepo ? socialRepo.listReports('open', 100) : Promise.resolve([]),
        ]);

      await accountRepo.appendAuditLog?.({
        actorAccountId: ctx.account.id,
        action: 'admin_status_viewed',
        targetAccountId: null,
      });

      res.status(200).json({
        ok: true,
        dbProvider: getActiveDbProvider(),
        sessionProvider: sessionRepo.provider,
        accountProvider: accountRepo.provider,
        totalAccounts,
        totalProfiles,
        activeInvestigationSessions,
        openReportsCount: openReports.length,
        recentAuditEvents: auditLogs.map((entry) => ({
          id: entry.id,
          action: entry.action,
          actorAccountId: entry.actorAccountId,
          targetAccountId: entry.targetAccountId,
          metadata: entry.metadata,
          createdAt: entry.createdAt,
        })),
      });
    } catch (err) {
      console.error(
        '[GET /api/admin/status] failed:',
        err instanceof Error ? err.message : 'unknown error',
      );
      res.status(500).json({
        error: 'INTERNAL_ERROR',
        message: 'Unable to retrieve administrative status.',
      });
    }
  });

  router.get('/reports', async (req: Request, res: Response) => {
    try {
      const rawStatus = typeof req.query.status === 'string' ? req.query.status.trim() : '';
      const status =
        rawStatus && VALID_REPORT_STATUSES.has(rawStatus as ReportStatus)
          ? (rawStatus as ReportStatus)
          : undefined;
      const reports = await getSocialRepository().listReports(status, 80);
      res.json({ reports });
    } catch (err) {
      console.error('[GET /api/admin/reports] failed:', err instanceof Error ? err.message : 'unknown');
      res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Unable to load reports.' });
    }
  });

  router.post('/reports/:id/resolve', async (req: Request, res: Response) => {
    const ctx = getAuthContext(req);
    if (ctx.kind !== 'account') return;
    try {
      const reportId = sanitizePlainLine(req.params.id, 80);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const status = String(body.status ?? '') as ReportStatus;
      if (!VALID_REPORT_STATUSES.has(status)) {
        res.status(400).json({ error: 'INVALID_STATUS', message: 'Invalid report resolution status.' });
        return;
      }
      const resolutionNote = sanitizePlainLine(body.resolutionNote, 300) || null;
      const report = await getSocialRepository().resolveReport({
        reportId,
        adminAccountId: ctx.account.id,
        status,
        resolutionNote,
      });
      if (!report) {
        res.status(404).json({ error: 'REPORT_NOT_FOUND', message: 'Report not found.' });
        return;
      }
      res.json({ report });
    } catch (err) {
      console.error('[POST /api/admin/reports/:id/resolve] failed:', err instanceof Error ? err.message : 'unknown');
      res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Unable to update report.' });
    }
  });

  router.delete('/global-chat/:messageId', async (req: Request, res: Response) => {
    const ctx = getAuthContext(req);
    if (ctx.kind !== 'account') return;
    try {
      const messageId = Number(req.params.messageId);
      if (!Number.isSafeInteger(messageId) || messageId <= 0) {
        res.status(400).json({ error: 'INVALID_MESSAGE_ID', message: 'Valid messageId required.' });
        return;
      }
      const deleted = await getSocialRepository().deleteGlobalMessage(messageId, ctx.account.id);
      if (!deleted) {
        res.status(404).json({ error: 'MESSAGE_NOT_FOUND', message: 'Message not found or already deleted.' });
        return;
      }
      res.json({ ok: true, messageId });
    } catch (err) {
      console.error('[DELETE /api/admin/global-chat/:messageId] failed:', err instanceof Error ? err.message : 'unknown');
      res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Unable to delete message.' });
    }
  });

  router.post('/moderation/mute', async (req: Request, res: Response) => {
    const ctx = getAuthContext(req);
    if (ctx.kind !== 'account') return;
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const targetAccountId = sanitizePlainLine(body.targetAccountId, 80);
      if (!targetAccountId) {
        res.status(400).json({ error: 'INVALID_TARGET', message: 'Target account ID is required.' });
        return;
      }
      const durationHours = body.durationHours === null ? 0 : Number(body.durationHours ?? 0);
      if (!Number.isFinite(durationHours) || durationHours < 0 || durationHours > 720) {
        res.status(400).json({ error: 'INVALID_DURATION', message: 'Mute duration must be between 0 and 720 hours.' });
        return;
      }
      const reason = sanitizePlainLine(body.reason, 200) || null;
      const mutedUntil =
        durationHours > 0 ? new Date(Date.now() + durationHours * 3_600_000).toISOString() : null;
      const mute = await getSocialRepository().setUserChatMute({
        targetAccountId,
        adminAccountId: ctx.account.id,
        mutedUntil,
        reason,
      });
      res.json({ ok: true, mute });
    } catch (err) {
      if (err instanceof SocialError) {
        res.status(err.status).json({ error: err.code, message: err.message });
        return;
      }
      console.error('[POST /api/admin/moderation/mute] failed:', err instanceof Error ? err.message : 'unknown');
      res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Unable to update mute status.' });
    }
  });

  return router;
}
