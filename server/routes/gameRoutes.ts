import { Router, type Request, type Response } from 'express';
import { config, isGeminiConfigured } from '../config.js';
import {
  appendSetCookie,
  extractRawGuestToken,
  isSecureRequest,
} from '../auth/cookies.js';
import { agentOrchestrator } from '../agents/orchestrator.js';
import { buildEvidenceIntelligence } from '../services/evidenceIntelligence.js';
import { redactDatabaseError } from '../repositories/postgresClient.js';
import {
  DEFAULT_CASE_ID,
  getCaseById,
  getPublicCaseInfo,
  listCampaignSummaries,
  loadCampaignCases,
  loadCase0427,
} from '../game/caseLoader.js';
import {
  InsufficientTokensError,
  buildProfileCookieHeader,
  combineCluesForProfile,
  consumeHintToken,
  consumeRetryToken,
  consumeScannerCharge,
  createRawPlayerToken,
  discoverClueForProfile,
  getActiveDbProvider,
  getInvestigationSnapshotForProfile,
  getOrCreateProfile,
  grantInvestigationRewards,
  hashPlayerToken,
  inspectHotspotForProfile,
  getProfileRepository,
  recordCaseAttempt,
  recordLocationVisit,
  solvePuzzleForProfile,
  toPublicProfile,
} from '../game/profileStore.js';
import {
  isValidCaseIdFormat,
  isValidEvidenceIdForCase,
  isValidStatementId,
  isValidWitnessIdForCase,
  sanitizeQuestion,
  sanitizeUserText,
  toPublicStatement,
} from '../game/sanitizers.js';
import {
  appendInterrogationTurnsAsync,
  createSessionAsync,
  findLatestSessionByOwnerAsync,
  getSessionAsync,
  getSessionRepository,
  saveSessionAsync,
} from '../game/sessionStore.js';
import {
  attachAuthContext,
  getAuthContext,
  rejectInvalidAuthCookie,
} from '../middleware/authMiddleware.js';
import { createIpRateLimiter } from '../middleware/rateLimit.js';
import type { ManagedProfileRepository } from '../repositories/types.js';
import { hashSessionId } from '../repositories/sessionRepository.js';
import { createAdminRouter } from './adminRoutes.js';
import { createAuthRouter } from './authRoutes.js';
import { createRoomRouter } from './roomRoutes.js';
import { createSocialRouter } from './socialRoutes.js';
import {
  recordAuthoritativeActivity,
  recordAuthoritativeXpEvent,
} from '../repositories/socialRepository.js';
import type {
  CaseDefinition,
  ClueDiscoveryState,
  DetectiveToolId,
  EvidenceId,
  GameSession,
  InterrogationMessage,
  PlayerAccusationInput,
  RevealPayload,
  StatementId,
} from '../types.js';

const VALID_TOOL_IDS = new Set<DetectiveToolId>([
  'magnifying_glass',
  'evidence_camera',
  'document_analysis',
  'uv_flashlight',
  'fingerprint_analysis',
  'audio_analysis',
]);

const VALID_CLUE_STATES = new Set<ClueDiscoveryState>([
  'located',
  'inspected',
  'collected',
  'analysed',
]);

function extractSessionToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    const token = auth.slice(7).trim();
    if (token) return token;
  }
  const headerToken = req.headers['x-session-id'];
  if (typeof headerToken === 'string' && headerToken.trim()) {
    return headerToken.trim();
  }
  return null;
}

function extractCallerPlayerTokenHash(req: Request): string | null {
  const auth = getAuthContext(req);
  if (auth.kind === 'account') {
    return auth.ownerTokenHash;
  }
  const guestToken = extractRawGuestToken(req);
  return guestToken ? hashPlayerToken(guestToken) : null;
}

function resolveOrIssuePlayerTokenHash(req: Request, res: Response): string {
  const auth = getAuthContext(req);
  if (auth.kind === 'account') {
    return auth.ownerTokenHash;
  }
  const existingHash = extractCallerPlayerTokenHash(req);
  if (existingHash) {
    return existingHash;
  }

  const fresh = createRawPlayerToken();
  appendSetCookie(res, buildProfileCookieHeader(fresh, isSecureRequest(req)));
  return hashPlayerToken(fresh);
}

/**
 * Enforces both valid session token AND strict ownership binding against the caller's
 * player cookie / X-Player-Token header, hydrated durably from SessionRepository.
 */
async function requireOwnedSession(req: Request, res: Response): Promise<GameSession | null> {
  const token = extractSessionToken(req);
  const session = await getSessionAsync(token);
  if (!session) {
    res.status(401).json({
      error: 'INVALID_SESSION',
      message: 'Active investigation session not found. Please start a new investigation.',
    });
    return null;
  }

  if (session.playerTokenHash) {
    const callerHash = extractCallerPlayerTokenHash(req);
    if (!callerHash) {
      res.status(401).json({
        error: 'PLAYER_AUTH_REQUIRED',
        message: 'Investigator session credentials are required to access this case.',
      });
      return null;
    }
    if (callerHash !== session.playerTokenHash) {
      res.status(403).json({
        error: 'SESSION_OWNER_MISMATCH',
        message: 'This investigation session belongs to another investigator.',
      });
      return null;
    }
  }

  return session;
}

function createKeyedMutex() {
  const tails = new Map<string, Promise<void>>();
  return async function withKeyLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = tails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chained = prev.then(() => current, () => current);
    tails.set(key, chained);
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (tails.get(key) === chained) {
        tails.delete(key);
      }
    }
  };
}

function resolveSessionCase(caseId: string): CaseDefinition {
  return getCaseById(caseId) ?? loadCase0427();
}

/**
 * Factory creating an isolated Express router with fresh per-instance rate-limit buckets.
 */
export function createGameRouter(): Router {
  const gameRouter = Router();

  const healthLimiter = createIpRateLimiter({ windowMs: 60_000, maxRequests: 120, label: 'health check' });
  const readLimiter = createIpRateLimiter({ windowMs: 60_000, maxRequests: 90, label: 'campaign' });
  const startLimiter = createIpRateLimiter({ windowMs: 60_000, maxRequests: 15, label: 'new investigation' });
  const evidenceLimiter = createIpRateLimiter({ windowMs: 60_000, maxRequests: 60, label: 'evidence' });
  const askLimiter = createIpRateLimiter({ windowMs: 60_000, maxRequests: 25, label: 'interrogation' });
  const toolLimiter = createIpRateLimiter({ windowMs: 60_000, maxRequests: 20, label: 'investigation tool' });
  const accuseLimiter = createIpRateLimiter({ windowMs: 60_000, maxRequests: 15, label: 'accusation' });
  const revealLimiter = createIpRateLimiter({ windowMs: 60_000, maxRequests: 15, label: 'reveal' });
  const investigateLimiter = createIpRateLimiter({ windowMs: 60_000, maxRequests: 60, label: 'investigation' });
  const withSessionLock = createKeyedMutex();

  gameRouter.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  gameRouter.get('/health', healthLimiter, (_req: Request, res: Response) => {
    res.json({
      ok: true,
      version: config.appVersion,
      dbProvider: getActiveDbProvider(),
      sessionProvider: getSessionRepository().provider,
      aiConfigured: isGeminiConfigured(),
      model: isGeminiConfigured() ? config.geminiModel : null,
    });
  });

  /**
   * GET /api/ready
   * Real readiness probe for Cloud Run startup/readiness checks and Docker HEALTHCHECK.
   * Executes a live database ping and verifies campaign case loading without exposing internals.
   */
  gameRouter.get('/ready', healthLimiter, async (_req: Request, res: Response) => {
    let databaseReady = false;
    let casesReady = false;
    let loadedCases = 0;

    try {
      const repo = getProfileRepository() as Partial<ManagedProfileRepository>;
      if (typeof repo.ping === 'function') {
        await repo.ping();
      } else if (typeof repo.count === 'function') {
        await repo.count();
      } else {
        throw new Error('Profile repository does not expose readiness check.');
      }
      databaseReady = true;
    } catch (err) {
      console.error(
        '[GET /api/ready] database check failed:',
        redactDatabaseError(err),
      );
    }

    try {
      const cases = loadCampaignCases();
      loadedCases = cases.length;
      casesReady = loadedCases > 0;
    } catch (err) {
      console.error(
        '[GET /api/ready] case cache check failed:',
        err instanceof Error ? err.message : 'unknown error',
      );
    }

    const ready = databaseReady && casesReady;
    res.status(ready ? 200 : 503).json({
      ok: ready,
      ready,
      dbProvider: getActiveDbProvider(),
      sessionProvider: getSessionRepository().provider,
      checks: {
        database: databaseReady,
        cases: casesReady,
      },
      ...(ready ? { loadedCases } : {}),
    });
  });

  // Resolve HttpOnly auth session cookie before auth, admin, and gameplay routes.
  gameRouter.use(attachAuthContext);
  gameRouter.use('/auth', createAuthRouter());
  gameRouter.use('/admin', createAdminRouter());
  gameRouter.use('/rooms', createRoomRouter());
  gameRouter.use('/social', createSocialRouter());
  // Fail closed when a stale/revoked/invalid auth cookie is presented to gameplay APIs.
  gameRouter.use(rejectInvalidAuthCookie);

  /**
   * GET /api/session/resume
   * Safely rehydrates an active or completed investigation session after page refresh
   * or server restart using a strict whitelist projection (zero pre-reveal secrets).
   */
  gameRouter.get('/session/resume', readLimiter, async (req: Request, res: Response) => {
    const explicitSessionToken = extractSessionToken(req);
    let session: GameSession | null = null;

    if (explicitSessionToken) {
      session = await requireOwnedSession(req, res);
      if (!session) return;
    } else {
      const callerHash = extractCallerPlayerTokenHash(req);
      if (!callerHash) {
        res.status(401).json({
          error: 'PLAYER_AUTH_REQUIRED',
          message: 'Investigator session credentials are required to resume a case.',
        });
        return;
      }
      const latest = await findLatestSessionByOwnerAsync(callerHash);
      if (!latest) {
        res.status(404).json({
          error: 'NO_ACTIVE_SESSION',
          message: 'No active investigation session was found.',
        });
        return;
      }
      session = latest;
    }

    try {
      const caseDef = resolveSessionCase(session.caseId);
      const tokenHash = session.playerTokenHash ?? extractCallerPlayerTokenHash(req)!;
      const profile = await getOrCreateProfile(tokenHash);
      const investigationState = await getInvestigationSnapshotForProfile({ tokenHash, caseDef });

      const interrogationHistory: Record<string, InterrogationMessage[]> = {};
      for (const w of caseDef.witnesses) {
        interrogationHistory[w.id] = session.interrogationHistory[w.id] ?? [];
      }

      res.json({
        resumed: true,
        hasSessionToken: Boolean(explicitSessionToken),
        caseId: session.caseId,
        caseNumber: session.caseNumber,
        phase: session.phase,
        aiConfigured: isGeminiConfigured(),
        aiMode: session.aiModeUsed,
        aiNotice: session.aiNotice ?? null,
        caseInfo: getPublicCaseInfo(caseDef, profile),
        statements: session.statements.map(toPublicStatement),
        evidence: caseDef.evidence,
        inspectedEvidenceIds: session.inspectedEvidenceIds,
        interrogationHistory,
        hintsUsed: session.hintsUsed,
        revealedHints: session.revealedHints,
        scannerUsed: session.scannerUsed,
        scannerLinks: session.scannerUsed && session.scannerResult ? session.scannerResult.links : [],
        retryUsedCount: session.retryUsedCount,
        pressuredWitnessIds: session.pressuredWitnessIds,
        submittedLieIds:
          session.phase !== 'investigating' ? (session.submittedAccusation?.selectedLieIds ?? []) : [],
        submittedRationales:
          session.phase !== 'investigating'
            ? (session.submittedAccusation?.rationaleByStatement ?? {})
            : {},
        generalNote:
          session.phase !== 'investigating' ? (session.submittedAccusation?.generalNote ?? '') : '',
        score: session.phase !== 'investigating' ? (session.score ?? null) : null,
        reveal: session.phase === 'revealed' ? (session.revealedPayload ?? null) : null,
        investigationState,
        profile: toPublicProfile(profile),
      });
    } catch (err) {
      console.error('[GET /api/session/resume] failed:', err instanceof Error ? err.message : 'unknown');
      res.status(500).json({
        error: 'RESUME_FAILED',
        message: 'Unable to resume the investigation session right now.',
      });
    }
  });

/**
 * GET /api/profile
 * Returns the player's server-authoritative progression profile, XP, Career Rank,
 * reward token inventory, unlocked cases, and achievements.
 */
gameRouter.get('/profile', readLimiter, async (req: Request, res: Response) => {
  try {
    const tokenHash = resolveOrIssuePlayerTokenHash(req, res);
    const profile = await getOrCreateProfile(tokenHash);
    res.json({ profile: toPublicProfile(profile) });
  } catch (err) {
    console.error('[GET /api/profile] failed:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({
      error: 'PROFILE_ERROR',
      message: 'Unable to load investigator profile.',
    });
  }
});

/**
 * GET /api/cases
 * Lists all campaign investigations with lock/unlock status and completion summaries.
 * Never returns secret truths, lie ledgers, or culprit data.
 */
gameRouter.get('/cases', readLimiter, async (req: Request, res: Response) => {
  try {
    const tokenHash = resolveOrIssuePlayerTokenHash(req, res);
    const profile = await getOrCreateProfile(tokenHash);
    res.json({
      cases: listCampaignSummaries(profile),
      profile: toPublicProfile(profile),
    });
  } catch (err) {
    console.error('[GET /api/cases] failed:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({
      error: 'CASES_LOAD_FAILED',
      message: 'Unable to load campaign cases.',
    });
  }
});

/**
 * POST /api/start
 * Starts a fresh game session for the requested unlocked campaign case (defaults to case_0427),
 * creates the secret server-side lie_ledger, and returns ONLY player-visible case details.
 */
gameRouter.post('/start', startLimiter, async (req: Request, res: Response) => {
  try {
    const body = req.body as Record<string, unknown> | undefined;
    const requestedCaseId =
      typeof body?.caseId === 'string' && body.caseId.trim()
        ? body.caseId.trim()
        : DEFAULT_CASE_ID;

    if (!isValidCaseIdFormat(requestedCaseId)) {
      res.status(400).json({
        error: 'INVALID_CASE_ID',
        message: 'Invalid case identifier supplied.',
      });
      return;
    }

    const caseDef = getCaseById(requestedCaseId);
    if (!caseDef) {
      res.status(404).json({
        error: 'CASE_NOT_FOUND',
        message: 'Requested campaign case was not found.',
      });
      return;
    }

    const tokenHash = resolveOrIssuePlayerTokenHash(req, res);
    const profile = await getOrCreateProfile(tokenHash);
    const unlockedSet = new Set<string>([...profile.unlockedCaseIds, DEFAULT_CASE_ID]);
    if (!unlockedSet.has(requestedCaseId)) {
      res.status(403).json({
        error: 'CASE_LOCKED',
        message: `Complete the prerequisite investigation before opening ${caseDef.caseTitle}.`,
      });
      return;
    }

    const generated = await agentOrchestrator.createBriefing(caseDef);
    const session = await createSessionAsync({
      caseId: caseDef.caseId!,
      caseNumber: caseDef.caseNumber,
      witnessIds: caseDef.witnesses.map((w) => w.id),
      playerTokenHash: tokenHash,
      statements: generated.statements,
      lieLedger: generated.lieLedger,
      aiModeUsed: generated.aiMode,
      aiNotice: generated.notice,
    });
    session.telemetry.push(generated.telemetry);
    await saveSessionAsync(session);

    const updatedProfile = await recordCaseAttempt(tokenHash, caseDef.caseId!);
    const investigationState = await getInvestigationSnapshotForProfile({
      tokenHash,
      caseDef,
    });

    res.status(201).json({
      sessionId: session.sessionId,
      caseId: session.caseId,
      phase: session.phase,
      aiConfigured: isGeminiConfigured(),
      aiMode: generated.aiMode,
      aiNotice: generated.notice ?? null,
      caseInfo: getPublicCaseInfo(caseDef, updatedProfile),
      statements: session.statements.map(toPublicStatement),
      evidenceCount: caseDef.evidence.length,
      hintsUsed: session.hintsUsed,
      scannerUsed: session.scannerUsed,
      retryUsedCount: session.retryUsedCount,
      investigationState,
      profile: toPublicProfile(updatedProfile),
    });
  } catch (err) {
    console.error('[POST /api/start] failed:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({
      error: 'START_FAILED',
      message: 'Unable to initialize the case file. Please try again.',
    });
  }
});

/**
 * GET /api/evidence
 * Returns player-visible forensic exhibits for the active session's case (or Case 0427 fallback).
 */
gameRouter.get('/evidence', evidenceLimiter, async (req: Request, res: Response) => {
  const session = await requireOwnedSession(req, res);
  if (!session) return;

  const caseDef = resolveSessionCase(session.caseId);
  const evidenceIdParam = typeof req.query.inspect === 'string' ? req.query.inspect : '';
  if (evidenceIdParam && isValidEvidenceIdForCase(caseDef, evidenceIdParam)) {
    if (!session.inspectedEvidenceIds.includes(evidenceIdParam)) {
      session.inspectedEvidenceIds.push(evidenceIdParam);
      await saveSessionAsync(session);
    }
  }

  res.json({
    caseId: caseDef.caseId,
    caseNumber: caseDef.caseNumber,
    evidence: caseDef.evidence,
    inspectedEvidenceIds: session.inspectedEvidenceIds,
  });
});

/**
 * POST /api/ask
 * Sends a player question to a specific witness grounded strictly in the active case's truth.
 */
gameRouter.post('/ask', askLimiter, async (req: Request, res: Response) => {
  const session = await requireOwnedSession(req, res);
  if (!session) return;

  const caseDef = resolveSessionCase(session.caseId);
  const body = req.body as Record<string, unknown> | undefined;
  const witnessId = body?.witnessId;
  if (!isValidWitnessIdForCase(caseDef, witnessId)) {
    res.status(400).json({
      error: 'INVALID_WITNESS',
      message: 'Please select a valid witness for this case.',
    });
    return;
  }

  const question = sanitizeQuestion(body?.question);
  if (!question || question.length < 3) {
    res.status(400).json({
      error: 'INVALID_QUESTION',
      message: 'Enter a clear question of at least 3 characters before interviewing the witness.',
    });
    return;
  }

  let confrontedEvidenceId: EvidenceId | undefined;
  if (body?.evidenceId !== undefined && body?.evidenceId !== null && body?.evidenceId !== '') {
    if (!isValidEvidenceIdForCase(caseDef, body.evidenceId)) {
      res.status(400).json({
        error: 'INVALID_EVIDENCE_ID',
        message: 'Selected exhibit does not belong to this investigation.',
      });
      return;
    }
    confrontedEvidenceId = body.evidenceId;
  }

  const now = Date.now();
  if (session.lastAskAt && now - session.lastAskAt < config.askCooldownMs) {
    res.status(429).json({
      error: 'TOO_FAST',
      message: 'Give the witness a moment to finish speaking before asking another question.',
    });
    return;
  }
  session.lastAskAt = now;

  try {
    const priorHistory = session.interrogationHistory[witnessId] ?? [];
    session.interrogationHistory[witnessId] = priorHistory;
    const tokenHash = session.playerTokenHash;
    const snapshot = tokenHash
      ? await getInvestigationSnapshotForProfile({ tokenHash, caseDef })
      : null;

    const result = await agentOrchestrator.askWitness({
      session,
      caseDef,
      witnessId,
      question,
      history: priorHistory,
      pressureMode: false,
      confrontedEvidenceId,
      snapshot,
    });

    const timestamp = new Date().toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });

    const detectiveMsg: InterrogationMessage = {
      id: `q-${now}-${Math.random().toString(36).slice(2, 7)}`,
      witnessId,
      sender: 'detective',
      text: question,
      timestamp,
      confrontedEvidenceId: confrontedEvidenceId ?? null,
      confrontedEvidenceLabel: result.confrontedEvidenceLabel ?? null,
    };

    const witnessMsg: InterrogationMessage = {
      id: `a-${now}-${Math.random().toString(36).slice(2, 7)}`,
      witnessId,
      sender: 'witness',
      text: result.reply,
      timestamp,
      mode: result.aiMode,
      confrontedEvidenceId: confrontedEvidenceId ?? null,
      confrontedEvidenceLabel: result.confrontedEvidenceLabel ?? null,
    };

    priorHistory.push(detectiveMsg, witnessMsg);
    if (priorHistory.length > 40) {
      session.interrogationHistory[witnessId] = priorHistory.slice(-40);
    }

    await appendInterrogationTurnsAsync(session.sessionId, witnessId, [detectiveMsg, witnessMsg]);
    await saveSessionAsync(session);

    res.json({
      witnessId,
      reply: result.reply,
      aiMode: result.aiMode,
      aiNotice: result.notice ?? null,
      confrontedEvidenceLabel: result.confrontedEvidenceLabel ?? null,
      stage: result.stage ?? null,
      history: session.interrogationHistory[witnessId],
    });
  } catch (err) {
    console.error('[POST /api/ask] failed:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({
      error: 'INTERROGATION_FAILED',
      message: 'Unable to reach the witness right now. Your transcript is preserved—please try again.',
    });
  }
});

/**
 * POST /api/retry-question
 * Consumes 1 Interrogation Retry token to press a witness under heightened scrutiny (Agent 2 pressureMode).
 */
gameRouter.post('/retry-question', toolLimiter, async (req: Request, res: Response) => {
  const session = await requireOwnedSession(req, res);
  if (!session) return;
  if (session.phase !== 'investigating') {
    res.status(403).json({
      error: 'SESSION_LOCKED',
      message: 'Interrogation retries are only available before submitting your accusation.',
    });
    return;
  }

  const caseDef = resolveSessionCase(session.caseId);
  const body = req.body as Record<string, unknown> | undefined;
  const witnessId = body?.witnessId;
  if (!isValidWitnessIdForCase(caseDef, witnessId)) {
    res.status(400).json({
      error: 'INVALID_WITNESS',
      message: 'Please select a valid witness for this case.',
    });
    return;
  }

  const question = sanitizeQuestion(body?.question);
  if (!question || question.length < 3) {
    res.status(400).json({
      error: 'INVALID_QUESTION',
      message: 'Enter a clear follow-up challenge of at least 3 characters.',
    });
    return;
  }

  let confrontedEvidenceId: EvidenceId | undefined;
  if (body?.evidenceId !== undefined && body?.evidenceId !== null && body?.evidenceId !== '') {
    if (!isValidEvidenceIdForCase(caseDef, body.evidenceId)) {
      res.status(400).json({
        error: 'INVALID_EVIDENCE_ID',
        message: 'Selected exhibit does not belong to this investigation.',
      });
      return;
    }
    confrontedEvidenceId = body.evidenceId;
  }

  const now = Date.now();
  if (session.lastAskAt && now - session.lastAskAt < 300) {
    res.status(429).json({
      error: 'TOO_FAST',
      message: 'Wait a brief moment before pressing the witness again.',
    });
    return;
  }
  session.lastAskAt = now;

  const tokenHash = session.playerTokenHash ?? resolveOrIssuePlayerTokenHash(req, res);

  try {
    const inventory = await consumeRetryToken(tokenHash);
    const priorHistory = session.interrogationHistory[witnessId] ?? [];
    session.interrogationHistory[witnessId] = priorHistory;

    const snapshot = tokenHash
      ? await getInvestigationSnapshotForProfile({ tokenHash, caseDef })
      : null;

    const result = await agentOrchestrator.askWitness({
      session,
      caseDef,
      witnessId,
      question,
      history: priorHistory,
      pressureMode: true,
      confrontedEvidenceId,
      snapshot,
    });

    session.retryUsedCount += 1;
    if (!session.pressuredWitnessIds.includes(witnessId)) {
      session.pressuredWitnessIds.push(witnessId);
    }

    const timestamp = new Date().toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });

    const detectiveMsg: InterrogationMessage = {
      id: `qp-${now}-${Math.random().toString(36).slice(2, 7)}`,
      witnessId,
      sender: 'detective',
      text: question,
      timestamp,
      pressured: true,
      confrontedEvidenceId: confrontedEvidenceId ?? null,
      confrontedEvidenceLabel: result.confrontedEvidenceLabel ?? null,
    };

    const witnessMsg: InterrogationMessage = {
      id: `ap-${now}-${Math.random().toString(36).slice(2, 7)}`,
      witnessId,
      sender: 'witness',
      text: result.reply,
      timestamp,
      mode: result.aiMode,
      pressured: true,
      confrontedEvidenceId: confrontedEvidenceId ?? null,
      confrontedEvidenceLabel: result.confrontedEvidenceLabel ?? null,
    };

    priorHistory.push(detectiveMsg, witnessMsg);
    if (priorHistory.length > 40) {
      session.interrogationHistory[witnessId] = priorHistory.slice(-40);
    }

    await appendInterrogationTurnsAsync(session.sessionId, witnessId, [detectiveMsg, witnessMsg]);
    await saveSessionAsync(session);

    res.json({
      witnessId,
      reply: result.reply,
      aiMode: result.aiMode,
      aiNotice: result.notice ?? null,
      confrontedEvidenceLabel: result.confrontedEvidenceLabel ?? null,
      stage: result.stage ?? null,
      history: session.interrogationHistory[witnessId],
      retryUsedCount: session.retryUsedCount,
      inventory,
    });
  } catch (err) {
    if (err instanceof InsufficientTokensError) {
      res.status(409).json({
        error: 'INSUFFICIENT_TOKENS',
        message: err.message,
      });
      return;
    }
    console.error('[POST /api/retry-question] failed:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({
      error: 'RETRY_FAILED',
      message: 'Unable to press the witness right now.',
    });
  }
});

/**
 * POST /api/hint
 * Consumes 1 Hint Token atomically and returns a subtle directional clue via Agent 1 (Narrator).
 */
gameRouter.post('/hint', toolLimiter, async (req: Request, res: Response) => {
  const session = await requireOwnedSession(req, res);
  if (!session) return;
  if (session.phase !== 'investigating') {
    res.status(403).json({
      error: 'SESSION_LOCKED',
      message: 'Hints can only be requested before submitting your accusation.',
    });
    return;
  }

  const alreadyHintedIds = session.revealedHints
    .map((h) => h.statementId)
    .filter((id): id is StatementId => Boolean(id));
  if (alreadyHintedIds.length >= session.lieLedger.length) {
    res.status(409).json({
      error: 'ALL_HINTS_USED',
      message: 'All three directional hints for this investigation have already been revealed.',
    });
    return;
  }

  const body = req.body as Record<string, unknown> | undefined;
  const preferredStatementId = isValidStatementId(body?.statementId) ? body.statementId : undefined;
  const tokenHash = session.playerTokenHash ?? resolveOrIssuePlayerTokenHash(req, res);

  try {
    const inventory = await consumeHintToken(tokenHash);
    const caseDef = resolveSessionCase(session.caseId);
    const snapshot = await getInvestigationSnapshotForProfile({ tokenHash, caseDef });
    const generated = await agentOrchestrator.createHint({
      session,
      caseDef,
      preferredStatementId,
      snapshot,
    });

    const entry = {
      statementId: generated.statementId,
      hint: generated.hint,
      mode: generated.aiMode,
      stage: generated.stage,
      createdAt: new Date().toISOString(),
    };
    session.hintsUsed += 1;
    session.revealedHints.push(entry);
    await saveSessionAsync(session);

    res.json({
      hint: entry,
      hintsUsed: session.hintsUsed,
      revealedHints: session.revealedHints,
      inventory,
    });
  } catch (err) {
    if (err instanceof InsufficientTokensError) {
      res.status(409).json({
        error: 'INSUFFICIENT_TOKENS',
        message: err.message,
      });
      return;
    }
    console.error('[POST /api/hint] failed:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({
      error: 'HINT_FAILED',
      message: 'Unable to retrieve a hint right now.',
    });
  }
});

/**
 * POST /api/scan
 * Consumes 1 Evidence Scanner charge once per session to reveal potentially relevant
 * statement-to-exhibit connections on the interactive Evidence Board.
 */
gameRouter.post('/scan', toolLimiter, async (req: Request, res: Response) => {
  const session = await requireOwnedSession(req, res);
  if (!session) return;
  if (session.phase !== 'investigating') {
    res.status(403).json({
      error: 'SESSION_LOCKED',
      message: 'Evidence Scanner is available only while investigating.',
    });
    return;
  }

  const tokenHash = session.playerTokenHash ?? resolveOrIssuePlayerTokenHash(req, res);

  // Never double-charge for scanning the same session twice.
  if (session.scannerUsed && session.scannerResult) {
    const profile = await getOrCreateProfile(tokenHash);
    res.json({
      alreadyScanned: true,
      links: session.scannerResult.links,
      createdAt: session.scannerResult.createdAt,
      inventory: { ...profile.inventory },
    });
    return;
  }

  try {
    const inventory = await consumeScannerCharge(tokenHash);
    const caseDef = resolveSessionCase(session.caseId);
    const links = caseDef.scannerLinks ?? [];
    const createdAt = new Date().toISOString();

    session.scannerUsed = true;
    session.scannerResult = { links, createdAt };
    session.telemetry.push({
      agent: 'narrator',
      action: 'evidence_scan',
      mode: 'fallback',
      durationMs: 0,
      fallbackUsed: true,
    });
    await saveSessionAsync(session);

    res.json({
      alreadyScanned: false,
      links,
      createdAt,
      inventory,
    });
  } catch (err) {
    if (err instanceof InsufficientTokensError) {
      res.status(409).json({
        error: 'INSUFFICIENT_TOKENS',
        message: err.message,
      });
      return;
    }
    console.error('[POST /api/scan] failed:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({
      error: 'SCAN_FAILED',
      message: 'Unable to run Evidence Scanner right now.',
    });
  }
});

/**
 * POST /api/accuse
 * Validates submitted statement IDs and exhibit citations, evaluates authoritatively
 * against the server-side lie_ledger, and prevents duplicate scoring.
 */
gameRouter.post('/accuse', accuseLimiter, async (req: Request, res: Response) => {
  const initialSession = await requireOwnedSession(req, res);
  if (!initialSession) return;
  const sessionKey = hashSessionId(initialSession.sessionId);

  await withSessionLock(sessionKey, async () => {
    const session = (await getSessionAsync(initialSession.sessionId)) ?? initialSession;

    if (session.phase === 'accused' || session.phase === 'revealed') {
      if (session.score) {
        res.json({
          phase: session.phase,
          score: {
            ...session.score,
            duplicatePrevented: true,
          },
          aiNotice: 'Your accusation was already locked and scored. Duplicate scoring is disabled.',
        });
        return;
      }
    }

    const body = req.body as Record<string, unknown> | undefined;
    const rawIds = body?.selectedLieIds;
    if (!Array.isArray(rawIds) || rawIds.length === 0) {
      res.status(400).json({
        error: 'MISSING_ACCUSATIONS',
        message: 'Select the narrator statements you accuse of being lies before submitting.',
      });
      return;
    }

    const dedupedIds: StatementId[] = [];
    for (const id of rawIds) {
      if (!isValidStatementId(id)) {
        res.status(400).json({
          error: 'INVALID_STATEMENT_ID',
          message: 'Invalid statement ID supplied. Expected one of S1 through S6.',
        });
        return;
      }
      if (!dedupedIds.includes(id)) {
        dedupedIds.push(id);
      }
    }

    if (dedupedIds.length > 3) {
      res.status(400).json({
        error: 'TOO_MANY_ACCUSATIONS',
        message: 'Exactly three lies are hidden in the briefing. Select at most three statements to accuse.',
      });
      return;
    }

    const caseDef = resolveSessionCase(session.caseId);
    const sanitizedRationales: PlayerAccusationInput['rationaleByStatement'] = {};
    const rawRationales = body?.rationaleByStatement;
    if (rawRationales && typeof rawRationales === 'object' && !Array.isArray(rawRationales)) {
      for (const [key, val] of Object.entries(rawRationales as Record<string, unknown>)) {
        if (!isValidStatementId(key) || !dedupedIds.includes(key) || !val || typeof val !== 'object') {
          continue;
        }
        const entry = val as Record<string, unknown>;
        let evId: EvidenceId | '' = '';
        if (entry.evidenceId !== undefined && entry.evidenceId !== null && entry.evidenceId !== '') {
          if (!isValidEvidenceIdForCase(caseDef, entry.evidenceId)) {
            res.status(400).json({
              error: 'INVALID_EVIDENCE_ID',
              message: 'Invalid evidence ID supplied for supporting proof.',
            });
            return;
          }
          evId = entry.evidenceId;
        }
        const explanation = sanitizeUserText(entry.explanation, config.maxExplanationLength);
        sanitizedRationales[key] = {
          evidenceId: evId,
          explanation,
        };
      }
    }

    const accusationInput: PlayerAccusationInput = {
      selectedLieIds: dedupedIds,
      rationaleByStatement: sanitizedRationales,
      generalNote: sanitizeUserText(body?.generalNote, config.maxGeneralNoteLength),
    };

    try {
      const { score, notice } = await agentOrchestrator.judgeAccusation({
        session,
        caseDef,
        input: accusationInput,
      });

      session.submittedAccusation = accusationInput;
      session.score = score;
      session.phase = 'accused';
      await saveSessionAsync(session);

      res.json({
        phase: session.phase,
        score,
        aiNotice: notice ?? null,
      });
    } catch (err) {
      console.error('[POST /api/accuse] failed:', err instanceof Error ? err.message : 'unknown');
      res.status(500).json({
        error: 'ACCUSATION_FAILED',
        message: 'Failed to evaluate your accusation. Please try again.',
      });
    }
  });
});

/**
 * POST /api/reveal
 * Releases the secret lie_ledger, full evidence breakdown, narrator's confession,
 * and idempotent server-authoritative campaign rewards/unlocks.
 */
gameRouter.post('/reveal', revealLimiter, async (req: Request, res: Response) => {
  const initialSession = await requireOwnedSession(req, res);
  if (!initialSession) return;
  const sessionKey = hashSessionId(initialSession.sessionId);

  await withSessionLock(sessionKey, async () => {
    const session = (await getSessionAsync(initialSession.sessionId)) ?? initialSession;

    if (session.phase === 'investigating' || !session.score) {
      res.status(403).json({
        error: 'ACCUSATION_REQUIRED',
        message: 'Submit your formal accusation before unlocking the secret ledger and confession.',
      });
      return;
    }

    if (session.revealedPayload) {
      res.json(session.revealedPayload);
      return;
    }

    try {
      const caseDef = resolveSessionCase(session.caseId);
      const selectedSet = new Set<StatementId>(session.submittedAccusation?.selectedLieIds ?? []);
      const evalById = new Map(session.score.statementEvaluations.map((ev) => [ev.statementId, ev]));

      const snapshot = session.playerTokenHash
        ? await getInvestigationSnapshotForProfile({ tokenHash: session.playerTokenHash, caseDef })
        : null;

      const { confession, aiMode } = await agentOrchestrator.unsealConfession({
        session,
        caseDef,
        snapshot,
      });

      const culpritWitness = caseDef.witnesses.find((w) => w.isCulprit);
      const culprit = caseDef.culprit ?? {
        name: culpritWitness?.name ?? 'Unknown Culprit',
        role: culpritWitness?.role ?? 'Suspect',
        motive: 'Exposed by physical evidence.',
      };

      let rewards;
      const tokenHash = session.playerTokenHash;
      if (tokenHash) {
        rewards = await grantInvestigationRewards({
          tokenHash,
          session,
          caseDef,
          sessionRepo: getSessionRepository(),
        });
        session.rewardGrant = rewards;
        if (!rewards.alreadyClaimed) {
          if (rewards.xpEarned > 0) {
            await recordAuthoritativeXpEvent({
              idempotencyKey: `reveal:${session.sessionId}`,
              ownerTokenHash: tokenHash,
              caseId: caseDef.caseId ?? session.caseId,
              source: rewards.firstClear ? 'case_clear' : 'case_retry',
              xpAmount: rewards.xpEarned,
              scoreAmount: session.score.totalScore,
              isWin: Boolean(rewards.passed),
            });
          }
          if (rewards.passed) {
            await recordAuthoritativeActivity({
              ownerTokenHash: tokenHash,
              kind: rewards.firstPerfect ? 'perfect_case' : 'case_completed',
              summary: rewards.firstPerfect
                ? `Achieved a flawless 60/60 on Case ${caseDef.caseNumber}: ${caseDef.caseTitle}`
                : `Solved Case ${caseDef.caseNumber}: ${caseDef.caseTitle} (${session.score.totalScore}/${session.score.maxPossibleScore})`,
              caseId: caseDef.caseId ?? session.caseId,
            });
          }
        }
      }

      const payload: RevealPayload = {
        caseId: caseDef.caseId ?? `case_${caseDef.caseNumber}`,
        caseNumber: caseDef.caseNumber,
        caseTitle: caseDef.caseTitle,
        levelNumber: caseDef.levelNumber ?? 1,
        difficulty: caseDef.difficulty ?? 'Easy',
        score: session.score,
        culprit: {
          name: culprit.name,
          role: culprit.role,
          motive: culprit.motive,
        },
        establishedTruth: caseDef.establishedTruth,
        lieLedger: session.lieLedger.map((entry) => {
          const evalItem = evalById.get(entry.statementId);
          return {
            ...entry,
            playerCaughtLie: selectedSet.has(entry.statementId),
            evidenceBonusEarned: Boolean(evalItem?.evidenceBonusAwarded),
          };
        }),
        trueStatements: session.statements
          .filter((s) => !s.isLie)
          .sort((a, b) => a.order - b.order)
          .map((s) => ({
            statementId: s.id,
            text: s.text,
            verificationNote: s.explanation,
            playerMarkedTrue: !selectedSet.has(s.id),
          })),
        confession,
        caseResolutionSummary: caseDef.caseResolutionSummary,
        aiMode,
        rewards,
      };

      session.revealedPayload = payload;
      session.phase = 'revealed';
      await saveSessionAsync(session);

      res.json(payload);
    } catch (err) {
      console.error('[POST /api/reveal] failed:', err instanceof Error ? err.message : 'unknown');
      res.status(500).json({
        error: 'REVEAL_FAILED',
        message: 'Unable to unseal the confession right now. Please try again.',
      });
    }
  });
});

/**
 * GET /api/investigation/intelligence
 * Returns deterministic, spoiler-free Evidence Intelligence computed strictly
 * from player-discovered exhibits, revealed clues, completed deductions, timeline
 * events, and interrogation progress. Never reads lieLedger or unrevealed secrets.
 */
gameRouter.get('/investigation/intelligence', investigateLimiter, async (req: Request, res: Response) => {
  const session = await requireOwnedSession(req, res);
  if (!session) return;

  try {
    const tokenHash = session.playerTokenHash ?? resolveOrIssuePlayerTokenHash(req, res);
    const caseDef = resolveSessionCase(session.caseId);
    const snapshot = await getInvestigationSnapshotForProfile({ tokenHash, caseDef });
    const intelligence = buildEvidenceIntelligence({ session, caseDef, snapshot });
    res.json({ intelligence });
  } catch (err) {
    console.error('[GET /api/investigation/intelligence] failed:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'INTELLIGENCE_ERROR', message: 'Unable to compute evidence intelligence.' });
  }
});

/**
 * GET /api/investigation/state
 * Returns server-authoritative locations, clues (unrevealed secrets stripped),
 * puzzles (solutions stripped), combinations, and unlocked tools for the active session.
 */
gameRouter.get('/investigation/state', investigateLimiter, async (req: Request, res: Response) => {
  const session = await requireOwnedSession(req, res);
  if (!session) return;

  try {
    const tokenHash = session.playerTokenHash ?? resolveOrIssuePlayerTokenHash(req, res);
    const caseDef = resolveSessionCase(session.caseId);
    const snapshot = await getInvestigationSnapshotForProfile({ tokenHash, caseDef });
    res.json({ investigationState: snapshot });
  } catch (err) {
    console.error('[GET /api/investigation/state] failed:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'STATE_ERROR', message: 'Unable to load investigation state.' });
  }
});

/**
 * POST /api/location/visit
 * Records a visit to an unlocked location node in the active investigation.
 */
gameRouter.post('/location/visit', investigateLimiter, async (req: Request, res: Response) => {
  const session = await requireOwnedSession(req, res);
  if (!session) return;

  const body = req.body as Record<string, unknown> | undefined;
  const locationId = typeof body?.locationId === 'string' ? body.locationId.trim() : '';
  if (!locationId || locationId.length > 64) {
    res.status(400).json({ error: 'INVALID_LOCATION', message: 'Valid locationId is required.' });
    return;
  }

  try {
    const tokenHash = session.playerTokenHash ?? resolveOrIssuePlayerTokenHash(req, res);
    const caseDef = resolveSessionCase(session.caseId);
    const result = await recordLocationVisit({ tokenHash, caseDef, locationId });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error, message: result.message });
      return;
    }
    res.json({
      investigationState: result.snapshot,
      profile: result.profile,
    });
  } catch (err) {
    console.error('[POST /api/location/visit] failed:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'VISIT_FAILED', message: 'Unable to navigate to that room.' });
  }
});

/**
 * POST /api/clue/discover
 * Server-authoritative clue discovery / tool inspection / camera collection.
 * Validates tool ownership, prerequisites, and monotonic state progression.
 */
gameRouter.post('/clue/discover', investigateLimiter, async (req: Request, res: Response) => {
  const session = await requireOwnedSession(req, res);
  if (!session) return;

  const body = req.body as Record<string, unknown> | undefined;
  const clueId = typeof body?.clueId === 'string' ? body.clueId.trim() : '';
  if (!clueId || clueId.length > 80) {
    res.status(400).json({ error: 'INVALID_CLUE_ID', message: 'Valid clueId is required.' });
    return;
  }

  let toolId: DetectiveToolId | undefined;
  if (typeof body?.toolId === 'string' && body.toolId.trim()) {
    const candidate = body.toolId.trim() as DetectiveToolId;
    if (!VALID_TOOL_IDS.has(candidate)) {
      res.status(400).json({ error: 'INVALID_TOOL', message: 'Unknown detective tool.' });
      return;
    }
    toolId = candidate;
  }

  let desiredState: ClueDiscoveryState | undefined;
  if (typeof body?.state === 'string' && body.state.trim()) {
    const candState = body.state.trim() as ClueDiscoveryState;
    if (!VALID_CLUE_STATES.has(candState)) {
      res.status(400).json({ error: 'INVALID_CLUE_STATE', message: 'Unsupported discovery state.' });
      return;
    }
    desiredState = candState;
  }

  try {
    const tokenHash = session.playerTokenHash ?? resolveOrIssuePlayerTokenHash(req, res);
    const caseDef = resolveSessionCase(session.caseId);
    const result = await discoverClueForProfile({
      tokenHash,
      caseDef,
      clueId,
      toolId,
      desiredState,
    });
    if (!result.ok) {
      const status =
        result.errorCode === 'CLUE_NOT_FOUND'
          ? 404
          : result.errorCode === 'TOOL_LOCKED' || result.errorCode === 'LOCATION_LOCKED'
            ? 403
            : 400;
      res.status(status).json({ error: result.errorCode, message: result.message });
      return;
    }

    // Also auto-log linked exhibit into session inspectedEvidenceIds
    const clueDef = caseDef.clues?.find((c) => c.id === clueId);
    if (clueDef?.linkedEvidenceId && !session.inspectedEvidenceIds.includes(clueDef.linkedEvidenceId)) {
      session.inspectedEvidenceIds.push(clueDef.linkedEvidenceId);
      await saveSessionAsync(session);
    }

    if (result.xpAwarded > 0) {
      await recordAuthoritativeXpEvent({
        idempotencyKey: `clue:${tokenHash}:${caseDef.caseId ?? session.caseId}:${clueId}`,
        ownerTokenHash: tokenHash,
        caseId: caseDef.caseId ?? session.caseId,
        source: 'clue',
        xpAmount: result.xpAwarded,
      });
    }

    res.json({
      message: result.message,
      newState: result.newState,
      xpAwarded: result.xpAwarded,
      revealDetail: result.revealDetail ?? null,
      unlockedLocationIds: result.unlockedLocationIds,
      newlyUnlockedAchievements: result.newlyUnlockedAchievements,
      investigationState: result.snapshot,
      profile: result.profile,
      inspectedEvidenceIds: session.inspectedEvidenceIds,
    });
  } catch (err) {
    console.error('[POST /api/clue/discover] failed:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'DISCOVER_FAILED', message: 'Unable to record clue discovery.' });
  }
});

/**
 * POST /api/clue/combine
 * Validates and records a 2-clue deduction combination on the server.
 */
/**
 * POST /api/hotspot/inspect
 * Server-authoritative crime scene hotspot inspection.
 * Validates location unlock, prerequisite clues, and required detective tools before
 * returning hiddenDetail and granting any linked clue.
 */
gameRouter.post('/hotspot/inspect', investigateLimiter, async (req: Request, res: Response) => {
  const session = await requireOwnedSession(req, res);
  if (!session) return;

  const body = req.body as Record<string, unknown> | undefined;
  const hotspotId = typeof body?.hotspotId === 'string' ? body.hotspotId.trim() : '';
  if (!hotspotId || hotspotId.length > 80) {
    res.status(400).json({ error: 'INVALID_HOTSPOT_ID', message: 'Valid hotspotId is required.' });
    return;
  }

  let toolId: DetectiveToolId | undefined;
  if (typeof body?.toolId === 'string' && body.toolId.trim()) {
    const candidate = body.toolId.trim() as DetectiveToolId;
    if (!VALID_TOOL_IDS.has(candidate)) {
      res.status(400).json({ error: 'INVALID_TOOL', message: 'Unknown detective tool.' });
      return;
    }
    toolId = candidate;
  }

  try {
    const tokenHash = session.playerTokenHash ?? resolveOrIssuePlayerTokenHash(req, res);
    const caseDef = resolveSessionCase(session.caseId);
    const result = await inspectHotspotForProfile({
      tokenHash,
      caseDef,
      hotspotId,
      toolId,
    });
    if (!result.ok) {
      const status =
        result.errorCode === 'HOTSPOT_NOT_FOUND'
          ? 404
          : result.errorCode === 'TOOL_LOCKED' || result.errorCode === 'LOCATION_LOCKED'
            ? 403
            : 400;
      res.status(status).json({ error: result.errorCode, message: result.message });
      return;
    }

    if (
      result.linkedEvidenceId &&
      !session.inspectedEvidenceIds.includes(result.linkedEvidenceId)
    ) {
      session.inspectedEvidenceIds.push(result.linkedEvidenceId);
      await saveSessionAsync(session);
    }

    if (result.xpAwarded > 0) {
      await recordAuthoritativeXpEvent({
        idempotencyKey: `hotspot:${tokenHash}:${caseDef.caseId ?? session.caseId}:${hotspotId}`,
        ownerTokenHash: tokenHash,
        caseId: caseDef.caseId ?? session.caseId,
        source: 'hotspot',
        xpAmount: result.xpAwarded,
      });
    }

    res.json({
      message: result.message,
      hotspotId: result.hotspotId,
      hiddenDetail: result.hiddenDetail ?? null,
      linkedEvidenceId: result.linkedEvidenceId ?? null,
      xpAwarded: result.xpAwarded,
      unlockedLocationIds: result.unlockedLocationIds,
      grantedClueId: result.grantedClueId ?? null,
      newClueState: result.newClueState ?? null,
      newlyUnlockedAchievements: result.newlyUnlockedAchievements,
      investigationState: result.snapshot,
      profile: result.profile,
      inspectedEvidenceIds: session.inspectedEvidenceIds,
    });
  } catch (err) {
    console.error('[POST /api/hotspot/inspect] failed:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'INSPECT_FAILED', message: 'Unable to record hotspot inspection.' });
  }
});

gameRouter.post('/clue/combine', investigateLimiter, async (req: Request, res: Response) => {
  const session = await requireOwnedSession(req, res);
  if (!session) return;

  const body = req.body as Record<string, unknown> | undefined;
  const clueA = typeof body?.clueA === 'string' ? body.clueA.trim() : '';
  const clueB = typeof body?.clueB === 'string' ? body.clueB.trim() : '';
  if (!clueA || !clueB) {
    res.status(400).json({ error: 'INVALID_PAIR', message: 'Select two clues to compare.' });
    return;
  }

  try {
    const tokenHash = session.playerTokenHash ?? resolveOrIssuePlayerTokenHash(req, res);
    const caseDef = resolveSessionCase(session.caseId);
    const result = await combineCluesForProfile({ tokenHash, caseDef, clueA, clueB });
    if (!result.ok) {
      res.status(400).json({ error: result.errorCode, message: result.message });
      return;
    }
    if (result.xpAwarded > 0 && result.combination?.id) {
      await recordAuthoritativeXpEvent({
        idempotencyKey: `combo:${tokenHash}:${caseDef.caseId ?? session.caseId}:${result.combination.id}`,
        ownerTokenHash: tokenHash,
        caseId: caseDef.caseId ?? session.caseId,
        source: 'combo',
        xpAmount: result.xpAwarded,
      });
    }
    res.json({
      alreadyCombined: result.alreadyCombined,
      message: result.message,
      xpAwarded: result.xpAwarded,
      combination: result.combination,
      investigationState: result.snapshot,
      profile: result.profile,
    });
  } catch (err) {
    console.error('[POST /api/clue/combine] failed:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'COMBINE_FAILED', message: 'Unable to compare those clues right now.' });
  }
});

/**
 * POST /api/puzzle/solve
 * Server-authoritative validation for all 7 investigative puzzle types.
 * Never returns expected answers on incorrect attempts.
 */
gameRouter.post('/puzzle/solve', investigateLimiter, async (req: Request, res: Response) => {
  const session = await requireOwnedSession(req, res);
  if (!session) return;

  const body = req.body as Record<string, unknown> | undefined;
  const puzzleId = typeof body?.puzzleId === 'string' ? body.puzzleId.trim() : '';
  if (!puzzleId || puzzleId.length > 80) {
    res.status(400).json({ error: 'INVALID_PUZZLE_ID', message: 'Valid puzzleId is required.' });
    return;
  }

  const selection = Array.isArray(body?.selection)
    ? body.selection.filter((v): v is string => typeof v === 'string').slice(0, 20)
    : undefined;
  const orderedIds = Array.isArray(body?.orderedIds)
    ? body.orderedIds.filter((v): v is string => typeof v === 'string').slice(0, 20)
    : undefined;
  const choice = typeof body?.choice === 'string' ? body.choice.slice(0, 64) : undefined;

  try {
    const tokenHash = session.playerTokenHash ?? resolveOrIssuePlayerTokenHash(req, res);
    const caseDef = resolveSessionCase(session.caseId);
    const result = await solvePuzzleForProfile({
      tokenHash,
      caseDef,
      puzzleId,
      selection,
      orderedIds,
      choice,
    });

    const status = !result.ok
      ? result.errorCode === 'PUZZLE_NOT_FOUND'
        ? 404
        : result.errorCode === 'TOOL_REQUIRED' ||
            result.errorCode === 'PUZZLE_LOCKED' ||
            result.errorCode === 'LOCATION_LOCKED'
          ? 403
          : 400
      : 200;

    if (result.ok && result.solved && !result.alreadySolved && result.xpAwarded > 0) {
      await recordAuthoritativeXpEvent({
        idempotencyKey: `puzzle:${tokenHash}:${caseDef.caseId ?? session.caseId}:${puzzleId}`,
        ownerTokenHash: tokenHash,
        caseId: caseDef.caseId ?? session.caseId,
        source: 'puzzle',
        xpAmount: result.xpAwarded,
      });
    }

    res.status(status).json({
      ok: result.ok,
      solved: result.solved,
      alreadySolved: Boolean(result.alreadySolved),
      error: result.errorCode,
      message: result.message,
      rewardMessage: result.rewardMessage ?? null,
      xpAwarded: result.xpAwarded,
      rewardClueId: result.rewardClueId ?? null,
      unlockedLocationId: result.unlockedLocationId ?? null,
      newlyUnlockedAchievements: result.newlyUnlockedAchievements,
      investigationState: result.snapshot,
      profile: result.profile,
    });
  } catch (err) {
    console.error('[POST /api/puzzle/solve] failed:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'PUZZLE_FAILED', message: 'Unable to validate analysis.' });
  }
});

  return gameRouter;
}

export const gameRouter = createGameRouter();
