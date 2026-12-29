import { Router, type Request, type Response } from 'express';
import { agentOrchestrator } from '../agents/orchestrator.js';
import { config } from '../config.js';
import {
  appendSetCookie,
  extractRawGuestToken,
  isSecureRequest,
} from '../auth/cookies.js';
import { getCaseById, loadCase0427 } from '../game/caseLoader.js';
import {
  buildProfileCookieHeader,
  createRawPlayerToken,
  getInvestigationSnapshotForProfile,
  hashPlayerToken,
} from '../game/profileStore.js';
import {
  isValidEvidenceIdForCase,
  isValidStatementId,
  isValidWitnessIdForCase,
  sanitizeQuestion,
  sanitizeUserText,
} from '../game/sanitizers.js';
import {
  appendInterrogationTurnsAsync,
  getSessionAsync,
  getSessionRepository,
  saveSessionAsync,
} from '../game/sessionStore.js';
import {
  getSocialRepository,
  peekSocialRepository,
  recordAuthoritativeActivity,
} from '../repositories/socialRepository.js';
import {
  MAX_ROOM_CHAT_MESSAGE_LEN,
  SocialError,
  sanitizeChatMessage,
  sanitizePlainLine,
} from '../social/socialHelpers.js';
import { getAuthContext } from '../middleware/authMiddleware.js';
import { createIpRateLimiter } from '../middleware/rateLimit.js';
import {
  RoomClosedError,
  RoomForbiddenError,
  RoomFullError,
  RoomVersionConflictError,
  getRoomRepository,
  type RoomRepository,
  type StoredCoopRoom,
} from '../repositories/roomRepository.js';
import type { SessionRepository } from '../repositories/sessionRepository.js';
import type {
  CoopAccusationSummary,
  CoopRoomEventType,
  CoopRoomSnapshot,
  CoopSharedDiscovery,
  EvidenceId,
  GameSession,
  InterrogationMessage,
  StatementId,
} from '../types.js';

const ROOM_CODE_REGEX = /^[A-Z2-9]{6}$/;
const DEFAULT_OUTBOX_POLL_MS = 1_500;

interface SseClient {
  memberTokenHash: string;
  res: Response;
  lastSentEventId: number;
}

interface RoomListenerBucket {
  clients: Set<SseClient>;
  pollTimer: NodeJS.Timeout | null;
  polling: boolean;
}

export interface RoomRouterOptions {
  /** Optional injected repository for isolated multi-instance tests. */
  roomRepo?: RoomRepository;
  /** Optional injected session repository for isolated multi-instance tests. */
  sessionRepo?: SessionRepository;
  /** Outbox poll interval in ms while at least one SSE client is connected. */
  pollIntervalMs?: number;
}

function extractCallerTokenHash(req: Request): string | null {
  const auth = getAuthContext(req);
  if (auth.kind === 'account') return auth.ownerTokenHash;
  const guest = extractRawGuestToken(req);
  return guest ? hashPlayerToken(guest) : null;
}

function resolveOrIssueCallerTokenHash(req: Request, res: Response): string {
  const existing = extractCallerTokenHash(req);
  if (existing) return existing;
  const fresh = createRawPlayerToken();
  appendSetCookie(res, buildProfileCookieHeader(fresh, isSecureRequest(req)));
  return hashPlayerToken(fresh);
}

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

function defaultMemberName(req: Request, fallback: string): string {
  const auth = getAuthContext(req);
  if (auth.kind === 'account' && auth.account.displayName) {
    return sanitizeUserText(auth.account.displayName, 40) || fallback;
  }
  return fallback;
}

function parseNonNegativeEventId(raw: unknown): number {
  if (typeof raw !== 'string' && typeof raw !== 'number') return 0;
  const str = String(raw).trim();
  if (!/^\d+$/.test(str)) return 0;
  const n = Number(str);
  return Number.isSafeInteger(n) && n >= 0 ? n : 0;
}

interface ProjectedSessionContext {
  phase: GameSession['phase'];
  inspectedEvidenceIds: EvidenceId[];
  recentTranscript: InterrogationMessage[];
  accusationSummary: CoopAccusationSummary | null;
}

function projectSessionContext(session: GameSession | null): ProjectedSessionContext {
  if (!session) {
    return {
      phase: 'investigating',
      inspectedEvidenceIds: [],
      recentTranscript: [],
      accusationSummary: null,
    };
  }
  const all = Object.values(session.interrogationHistory).flat();
  all.sort((a, b) => a.id.localeCompare(b.id));

  // Strict spoiler rule: NEVER expose lieLedger, answers, or unrevealed details.
  // Only expose summary score/rank once accusation has legitimately been scored.
  const accusationSummary: CoopAccusationSummary | null =
    (session.phase === 'accused' || session.phase === 'revealed') && session.score
      ? {
          totalScore: session.score.totalScore,
          maxPossibleScore: session.score.maxPossibleScore,
          liesIdentified: session.score.liesIdentified,
          totalLies: session.score.totalLies,
          passed: session.score.passed,
          rankTitle: session.score.rankTitle,
        }
      : null;

  return {
    phase: session.phase,
    inspectedEvidenceIds: [...session.inspectedEvidenceIds],
    recentTranscript: all.slice(-16),
    accusationSummary,
  };
}

function toRoomSnapshot(
  room: StoredCoopRoom,
  viewerTokenHash: string,
  projected: ProjectedSessionContext,
): CoopRoomSnapshot {
  return {
    roomCode: room.roomCode,
    caseId: room.caseId,
    caseNumber: room.caseNumber,
    phase: projected.phase,
    status: room.status,
    version: room.version,
    latestEventId: room.latestEventId,
    isHost: room.hostTokenHash === viewerTokenHash,
    members: room.members.map((m) => ({
      displayName: m.displayName,
      role: m.role,
      connected: m.connected,
      isYou: m.memberTokenHash === viewerTokenHash,
      lastSeenAt: m.lastSeenAt,
    })),
    sharedFlags: room.sharedFlags,
    sharedNotes: room.sharedNotes,
    sharedRationales: room.sharedRationales,
    sharedDiscoveries: room.sharedDiscoveries,
    inspectedEvidenceIds: projected.inspectedEvidenceIds,
    recentTranscript: projected.recentTranscript,
    accusationSummary: projected.accusationSummary,
    updatedAt: room.updatedAt,
    expiresAt: room.expiresAt,
  };
}

function requireRoomCode(req: Request, res: Response): string | null {
  const raw = typeof req.params.code === 'string' ? req.params.code.trim().toUpperCase() : '';
  if (!ROOM_CODE_REGEX.test(raw)) {
    res.status(400).json({ error: 'INVALID_ROOM_CODE', message: 'Invalid room code format.' });
    return null;
  }
  return raw;
}

/**
 * Private Co-op Investigation Rooms API with durable DB-backed outbox fan-out.
 *
 * Cross-instance SSE synchronization:
 * - Every room mutation writes an event row into `coop_room_events` inside the same
 *   database transaction (SQLite v6 / PostgreSQL v6).
 * - Each server instance keeps an in-process listener map for instant local push AND
 *   runs a lightweight DB outbox poller only while at least one client is connected
 *   to that room on that instance — delivering events from OTHER Cloud Run instances
 *   with monotonic `id:` frames and `Last-Event-ID` reconnect replay at zero extra cost.
 * - Strictly enforces membership, optimistic version concurrency, 4-member cap,
 *   host-only room closure, and zero `lieLedger`/answer leakage.
 */
export function createRoomRouter(options?: RoomRouterOptions): Router {
  const router = Router();
  const roomListeners = new Map<string, RoomListenerBucket>();
  const pollIntervalMs = Math.max(200, Math.min(10_000, options?.pollIntervalMs ?? DEFAULT_OUTBOX_POLL_MS));

  const resolveRoomRepo = (): RoomRepository => options?.roomRepo ?? getRoomRepository();
  const resolveSession = async (sessionId: string | null): Promise<GameSession | null> => {
    if (!sessionId) return null;
    if (options?.sessionRepo) {
      return (await options.sessionRepo.findBySessionId(sessionId)) ?? null;
    }
    return (await getSessionAsync(sessionId)) ?? null;
  };
  const persistSession = async (session: GameSession): Promise<void> => {
    if (options?.sessionRepo) {
      await options.sessionRepo.save(session, config.sessionTtlMs);
      return;
    }
    await saveSessionAsync(session);
  };
  const persistTurns = async (
    sessionId: string,
    witnessId: string,
    turns: InterrogationMessage[],
  ): Promise<void> => {
    if (options?.sessionRepo) {
      await options.sessionRepo.appendTurns(sessionId, witnessId, turns);
      return;
    }
    await appendInterrogationTurnsAsync(sessionId, witnessId, turns);
  };

  const loadProjected = async (sessionId: string): Promise<ProjectedSessionContext> => {
    const session = await resolveSession(sessionId);
    return projectSessionContext(session);
  };

  const writeSseEvent = (
    client: SseClient,
    eventId: number,
    eventType: CoopRoomEventType | 'snapshot',
    room: StoredCoopRoom,
    projected: ProjectedSessionContext,
  ): boolean => {
    const payload = JSON.stringify({
      type: 'snapshot',
      eventId,
      eventType,
      room: toRoomSnapshot(room, client.memberTokenHash, projected),
    });
    try {
      if (eventId > 0) {
        client.res.write(`id: ${eventId}\n`);
      }
      client.res.write(`data: ${payload}\n\n`);
      if (eventType === 'room_closed' || room.status === 'closed') {
        client.res.write(`event: closed\nid: ${eventId}\ndata: ${JSON.stringify({ roomCode: room.roomCode })}\n\n`);
      }
      if (eventId > client.lastSentEventId) {
        client.lastSentEventId = eventId;
      }
      return true;
    } catch {
      return false;
    }
  };

  const stopBucketIfEmpty = (roomCode: string): void => {
    const bucket = roomListeners.get(roomCode);
    if (!bucket || bucket.clients.size > 0) return;
    if (bucket.pollTimer) {
      clearInterval(bucket.pollTimer);
      bucket.pollTimer = null;
    }
    roomListeners.delete(roomCode);
  };

  const broadcastRoomUpdate = async (
    room: StoredCoopRoom,
    eventType: CoopRoomEventType | 'snapshot' = 'snapshot',
    eventId = room.latestEventId,
  ): Promise<void> => {
    const bucket = roomListeners.get(room.roomCode);
    if (!bucket || bucket.clients.size === 0) return;
    const projected = await loadProjected(room.sessionId);
    for (const client of Array.from(bucket.clients)) {
      if (eventId > 0 && client.lastSentEventId >= eventId) continue;
      const ok = writeSseEvent(client, eventId, eventType, room, projected);
      if (!ok) {
        bucket.clients.delete(client);
      } else if (room.status === 'closed') {
        bucket.clients.delete(client);
        try {
          client.res.end();
        } catch {
          // ignore
        }
      }
    }
    stopBucketIfEmpty(room.roomCode);
  };

  const pollRoomOutbox = async (roomCode: string): Promise<void> => {
    const bucket = roomListeners.get(roomCode);
    if (!bucket || bucket.clients.size === 0 || bucket.polling) return;
    bucket.polling = true;
    try {
      let minSeen = Number.POSITIVE_INFINITY;
      for (const client of bucket.clients) {
        if (client.lastSentEventId < minSeen) minSeen = client.lastSentEventId;
      }
      if (!Number.isFinite(minSeen)) return;

      const repo = resolveRoomRepo();
      const events = await repo.listRoomEventsSince(roomCode, minSeen, 50);
      if (events.length === 0) return;

      const room = await repo.findRoom(roomCode);
      if (!room) {
        // Room expired or removed — close waiting SSE clients cleanly.
        for (const client of Array.from(bucket.clients)) {
          try {
            client.res.write(`event: closed\ndata: ${JSON.stringify({ roomCode, expired: true })}\n\n`);
            client.res.end();
          } catch {
            // ignore
          }
          bucket.clients.delete(client);
        }
        stopBucketIfEmpty(roomCode);
        return;
      }

      const projected = await loadProjected(room.sessionId);
      const latestEvt = events[events.length - 1];
      for (const client of Array.from(bucket.clients)) {
        const missed = events.filter((e) => e.eventId > client.lastSentEventId);
        if (missed.length === 0) continue;
        // Emit latest authoritative snapshot tagged with the newest monotonic eventId
        // to avoid flooding slow clients while preserving reconnect ordering.
        const ok = writeSseEvent(client, latestEvt.eventId, latestEvt.eventType, room, projected);
        if (!ok) {
          bucket.clients.delete(client);
        } else if (room.status === 'closed') {
          bucket.clients.delete(client);
          try {
            client.res.end();
          } catch {
            // ignore
          }
        }
      }
      stopBucketIfEmpty(roomCode);
    } catch (err) {
      console.error(
        '[rooms outbox poll] failed:',
        err instanceof Error ? err.message : 'unknown',
      );
    } finally {
      bucket.polling = false;
    }
  };

  const ensureBucket = (roomCode: string): RoomListenerBucket => {
    let bucket = roomListeners.get(roomCode);
    if (!bucket) {
      bucket = { clients: new Set(), pollTimer: null, polling: false };
      bucket.pollTimer = setInterval(() => {
        void pollRoomOutbox(roomCode);
      }, pollIntervalMs);
      bucket.pollTimer.unref();
      roomListeners.set(roomCode, bucket);
    }
    return bucket;
  };

  const roomLimiter = createIpRateLimiter({
    windowMs: 60_000,
    maxRequests: 90,
    label: 'co-op room',
  });
  const roomAskLimiter = createIpRateLimiter({
    windowMs: 60_000,
    maxRequests: 20,
    label: 'co-op interrogation',
  });

  /**
   * POST /api/rooms
   * Creates a private room bound to the host's active owned investigation session.
   */
  router.post('/', roomLimiter, async (req: Request, res: Response) => {
    const sessionToken = extractSessionToken(req);
    const session = await resolveSession(sessionToken);
    if (!session) {
      res.status(401).json({
        error: 'INVALID_SESSION',
        message: 'Start a case before creating a private co-op room.',
      });
      return;
    }
    const callerHash = extractCallerTokenHash(req);
    if (!callerHash || (session.playerTokenHash && session.playerTokenHash !== callerHash)) {
      res.status(403).json({
        error: 'SESSION_OWNER_MISMATCH',
        message: 'You can only host a room for your own active investigation.',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const requestedName = sanitizeUserText(body?.displayName, 40);
    const hostDisplayName = requestedName || defaultMemberName(req, 'Lead Investigator');

    try {
      const room = await resolveRoomRepo().createRoom({
        caseId: session.caseId,
        caseNumber: session.caseNumber,
        hostTokenHash: callerHash,
        hostDisplayName,
        sessionId: session.sessionId,
      });
      void recordAuthoritativeActivity({
        ownerTokenHash: callerHash,
        kind: 'room_hosted',
        summary: `Opened private co-op room for Case ${session.caseNumber}`,
        caseId: session.caseId,
      });
      res.status(201).json({
        room: toRoomSnapshot(room, callerHash, projectSessionContext(session)),
      });
    } catch (err) {
      console.error('[POST /api/rooms] failed:', err instanceof Error ? err.message : 'unknown');
      res.status(500).json({ error: 'ROOM_CREATE_FAILED', message: 'Unable to create private room.' });
    }
  });

  /**
   * POST /api/rooms/:code/join
   */
  router.post('/:code/join', roomLimiter, async (req: Request, res: Response) => {
    const roomCode = requireRoomCode(req, res);
    if (!roomCode) return;

    const callerHash = resolveOrIssueCallerTokenHash(req, res);
    const body = req.body as Record<string, unknown> | undefined;
    const requestedName = sanitizeUserText(body?.displayName, 40);
    const displayName = requestedName || defaultMemberName(req, 'Investigator');

    try {
      const room = await resolveRoomRepo().joinRoom(roomCode, callerHash, displayName);
      if (!room) {
        res.status(404).json({
          error: 'ROOM_NOT_FOUND',
          message: 'Private room not found or expired.',
        });
        return;
      }
      if (room.hostTokenHash !== callerHash) {
        void recordAuthoritativeActivity({
          ownerTokenHash: callerHash,
          kind: 'room_joined',
          summary: `Joined co-op investigation on Case ${room.caseNumber}`,
          caseId: room.caseId,
        });
      }
      await broadcastRoomUpdate(room, 'member_joined', room.latestEventId);
      const projected = await loadProjected(room.sessionId);
      res.json({ room: toRoomSnapshot(room, callerHash, projected) });
    } catch (err) {
      if (err instanceof RoomClosedError) {
        res.status(409).json({ error: 'ROOM_CLOSED', message: err.message });
        return;
      }
      if (err instanceof RoomFullError) {
        res.status(409).json({ error: 'ROOM_FULL', message: err.message });
        return;
      }
      console.error('[POST /api/rooms/:code/join] failed:', err instanceof Error ? err.message : 'unknown');
      res.status(500).json({ error: 'ROOM_JOIN_FAILED', message: 'Unable to join private room.' });
    }
  });

  /**
   * GET /api/rooms/:code
   */
  router.get('/:code', roomLimiter, async (req: Request, res: Response) => {
    const roomCode = requireRoomCode(req, res);
    if (!roomCode) return;

    const callerHash = extractCallerTokenHash(req);
    if (!callerHash) {
      res.status(401).json({ error: 'PLAYER_AUTH_REQUIRED', message: 'Investigator session required.' });
      return;
    }

    const room = await resolveRoomRepo().findRoom(roomCode);
    if (!room) {
      res.status(404).json({ error: 'ROOM_NOT_FOUND', message: 'Private room not found or expired.' });
      return;
    }
    if (!room.members.some((m) => m.memberTokenHash === callerHash)) {
      res.status(403).json({
        error: 'ROOM_ACCESS_DENIED',
        message: 'Join this private room with its room code before viewing its dossier.',
      });
      return;
    }

    const projected = await loadProjected(room.sessionId);
    res.json({ room: toRoomSnapshot(room, callerHash, projected) });
  });

  /**
   * POST /api/rooms/:code/sync
   * Optimistically versioned update of shared flags, deductions/notes, or discovered items.
   */
  router.post('/:code/sync', roomLimiter, async (req: Request, res: Response) => {
    const roomCode = requireRoomCode(req, res);
    if (!roomCode) return;

    const callerHash = extractCallerTokenHash(req);
    if (!callerHash) {
      res.status(401).json({ error: 'PLAYER_AUTH_REQUIRED', message: 'Investigator session required.' });
      return;
    }

    const repo = resolveRoomRepo();
    const existing = await repo.findRoom(roomCode);
    if (!existing) {
      res.status(404).json({ error: 'ROOM_NOT_FOUND', message: 'Private room not found or expired.' });
      return;
    }
    const member = existing.members.find((m) => m.memberTokenHash === callerHash);
    if (!member) {
      res.status(403).json({ error: 'ROOM_ACCESS_DENIED', message: 'Not a member of this room.' });
      return;
    }
    if (existing.status === 'closed') {
      res.status(409).json({ error: 'ROOM_CLOSED', message: 'This room has been closed by the host.' });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const expectedVersion = Number(body?.expectedVersion);
    if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
      res.status(400).json({ error: 'INVALID_VERSION', message: 'Valid expectedVersion is required.' });
      return;
    }

    const caseDef = getCaseById(existing.caseId) ?? loadCase0427();
    let sharedFlags: StatementId[] | undefined;
    if (Array.isArray(body?.sharedFlags)) {
      const deduped: StatementId[] = [];
      for (const id of body.sharedFlags) {
        if (!isValidStatementId(id)) {
          res.status(400).json({ error: 'INVALID_STATEMENT_ID', message: 'Invalid statement ID.' });
          return;
        }
        if (!deduped.includes(id)) deduped.push(id);
      }
      if (deduped.length > 3) {
        res.status(400).json({ error: 'TOO_MANY_FLAGS', message: 'Flag at most 3 statements.' });
        return;
      }
      sharedFlags = deduped;
    }

    let sharedNotes: string | undefined;
    if (typeof body?.sharedNotes === 'string') {
      sharedNotes = sanitizeUserText(body.sharedNotes, 1200);
    }

    let sharedRationales: Partial<Record<StatementId, EvidenceId | ''>> | undefined;
    if (body?.sharedRationales && typeof body.sharedRationales === 'object' && !Array.isArray(body.sharedRationales)) {
      sharedRationales = {};
      for (const [k, v] of Object.entries(body.sharedRationales as Record<string, unknown>)) {
        if (!isValidStatementId(k)) continue;
        if (v === '') {
          sharedRationales[k] = '';
        } else if (isValidEvidenceIdForCase(caseDef, v)) {
          sharedRationales[k] = v;
        }
      }
    }

    let discovery: CoopSharedDiscovery | undefined;
    if (body?.discovery && typeof body.discovery === 'object' && !Array.isArray(body.discovery)) {
      const d = body.discovery as Record<string, unknown>;
      const kind = d.kind === 'exhibit' || d.kind === 'clue' || d.kind === 'note' ? d.kind : null;
      const id = sanitizeUserText(d.id, 64);
      const label = sanitizeUserText(d.label, 120);
      if (kind && id && label) {
        discovery = {
          kind,
          id,
          label,
          sharedBy: member.displayName,
          sharedAt: new Date().toISOString(),
        };
      }
    }

    try {
      const updated = await repo.syncRoomState({
        roomCode,
        expectedVersion,
        sharedFlags,
        sharedNotes,
        sharedRationales,
        discovery,
      });
      if (!updated) {
        res.status(404).json({ error: 'ROOM_NOT_FOUND', message: 'Private room not found.' });
        return;
      }
      await broadcastRoomUpdate(updated, 'state_synced', updated.latestEventId);
      const projected = await loadProjected(updated.sessionId);
      res.json({ room: toRoomSnapshot(updated, callerHash, projected) });
    } catch (err) {
      if (err instanceof RoomClosedError) {
        res.status(409).json({ error: 'ROOM_CLOSED', message: err.message });
        return;
      }
      if (err instanceof RoomVersionConflictError) {
        const projected = await loadProjected(err.latest.sessionId);
        res.status(409).json({
          error: 'VERSION_CONFLICT',
          message: err.message,
          room: toRoomSnapshot(err.latest, callerHash, projected),
        });
        return;
      }
      console.error('[POST /api/rooms/:code/sync] failed:', err instanceof Error ? err.message : 'unknown');
      res.status(500).json({ error: 'ROOM_SYNC_FAILED', message: 'Unable to sync room state.' });
    }
  });

  /**
   * POST /api/rooms/:code/ask
   * Collaborative witness interrogation executed against the room's authoritative session.
   */
  router.post('/:code/ask', roomAskLimiter, async (req: Request, res: Response) => {
    const roomCode = requireRoomCode(req, res);
    if (!roomCode) return;

    const callerHash = extractCallerTokenHash(req);
    if (!callerHash) {
      res.status(401).json({ error: 'PLAYER_AUTH_REQUIRED', message: 'Investigator session required.' });
      return;
    }

    const repo = resolveRoomRepo();
    const room = await repo.findRoom(roomCode);
    if (!room) {
      res.status(404).json({ error: 'ROOM_NOT_FOUND', message: 'Private room not found or expired.' });
      return;
    }
    const member = room.members.find((m) => m.memberTokenHash === callerHash);
    if (!member) {
      res.status(403).json({ error: 'ROOM_ACCESS_DENIED', message: 'Not a member of this room.' });
      return;
    }
    if (room.status === 'closed') {
      res.status(409).json({ error: 'ROOM_CLOSED', message: 'This room has been closed by the host.' });
      return;
    }

    const session = await resolveSession(room.sessionId);
    if (!session) {
      res.status(404).json({ error: 'SESSION_EXPIRED', message: 'Host investigation session expired.' });
      return;
    }

    const caseDef = getCaseById(session.caseId) ?? loadCase0427();
    const body = req.body as Record<string, unknown> | undefined;
    const witnessId = body?.witnessId;
    if (!isValidWitnessIdForCase(caseDef, witnessId)) {
      res.status(400).json({ error: 'INVALID_WITNESS', message: 'Invalid witness for this case.' });
      return;
    }

    const question = sanitizeQuestion(body?.question);
    if (!question || question.length < 3) {
      res.status(400).json({ error: 'INVALID_QUESTION', message: 'Enter at least 3 characters.' });
      return;
    }

    let confrontedEvidenceId: EvidenceId | undefined;
    if (body?.evidenceId !== undefined && body?.evidenceId !== null && body?.evidenceId !== '') {
      if (!isValidEvidenceIdForCase(caseDef, body.evidenceId)) {
        res.status(400).json({ error: 'INVALID_EVIDENCE_ID', message: 'Invalid exhibit for this case.' });
        return;
      }
      confrontedEvidenceId = body.evidenceId;
    }

    try {
      const priorHistory = session.interrogationHistory[witnessId] ?? [];
      const snapshot = session.playerTokenHash
        ? await getInvestigationSnapshotForProfile({ tokenHash: session.playerTokenHash, caseDef })
        : null;

      const result = await agentOrchestrator.askWitness({
        session,
        caseDef,
        witnessId,
        question,
        history: priorHistory,
        confrontedEvidenceId,
        snapshot,
      });

      const now = Date.now();
      const timestamp = new Date().toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });

      const detectiveMsg: InterrogationMessage = {
        id: `rq-${now}-${Math.random().toString(36).slice(2, 7)}`,
        witnessId,
        sender: 'detective',
        text: `[${member.displayName}] ${question}`,
        timestamp,
        confrontedEvidenceId: confrontedEvidenceId ?? null,
        confrontedEvidenceLabel: result.confrontedEvidenceLabel ?? null,
      };
      const witnessMsg: InterrogationMessage = {
        id: `ra-${now}-${Math.random().toString(36).slice(2, 7)}`,
        witnessId,
        sender: 'witness',
        text: result.reply,
        timestamp,
        mode: result.aiMode,
        confrontedEvidenceId: confrontedEvidenceId ?? null,
        confrontedEvidenceLabel: result.confrontedEvidenceLabel ?? null,
      };

      priorHistory.push(detectiveMsg, witnessMsg);
      session.interrogationHistory[witnessId] = priorHistory.slice(-40);
      await persistTurns(session.sessionId, witnessId, [detectiveMsg, witnessMsg]);
      await persistSession(session);

      const touched =
        (await repo.touchRoomVersion(roomCode, {
          eventType: 'witness_asked',
          payload: { witnessId, askedBy: member.displayName },
        })) ?? room;
      await broadcastRoomUpdate(touched, 'witness_asked', touched.latestEventId);
      const projected = projectSessionContext(session);
      res.json({
        reply: result.reply,
        aiMode: result.aiMode,
        room: toRoomSnapshot(touched, callerHash, projected),
      });
    } catch (err) {
      console.error('[POST /api/rooms/:code/ask] failed:', err instanceof Error ? err.message : 'unknown');
      res.status(500).json({ error: 'ROOM_ASK_FAILED', message: 'Unable to question witness in room.' });
    }
  });

  /**
   * GET /api/rooms/:code/chat
   * Room-scoped chat history — strictly enforces membership so players from
   * other rooms can never read messages.
   */
  router.get('/:code/chat', roomLimiter, async (req: Request, res: Response) => {
    const roomCode = requireRoomCode(req, res);
    if (!roomCode) return;

    const callerHash = extractCallerTokenHash(req);
    if (!callerHash) {
      res.status(401).json({ error: 'PLAYER_AUTH_REQUIRED', message: 'Investigator session required.' });
      return;
    }

    const room = await resolveRoomRepo().findRoom(roomCode);
    if (!room) {
      res.status(404).json({ error: 'ROOM_NOT_FOUND', message: 'Private room not found or expired.' });
      return;
    }
    if (!room.members.some((m) => m.memberTokenHash === callerHash)) {
      res.status(403).json({
        error: 'ROOM_ACCESS_DENIED',
        message: 'Join this private room before viewing its chat.',
      });
      return;
    }

    const social = peekSocialRepository();
    if (!social) {
      res.json({ messages: [] });
      return;
    }

    const after = parseNonNegativeEventId(req.query.after);
    const messages = await social.listRoomMessages({
      roomCode,
      viewerTokenHash: callerHash,
      afterMessageId: after > 0 ? after : undefined,
      limit: 100,
    });
    res.json({ messages });
  });

  /**
   * POST /api/rooms/:code/chat
   * Sends a message into this room's bounded history and broadcasts a `chat_message`
   * event via the durable `coop_room_events` outbox for cross-instance sync.
   */
  router.post('/:code/chat', roomAskLimiter, async (req: Request, res: Response) => {
    const roomCode = requireRoomCode(req, res);
    if (!roomCode) return;

    const callerHash = extractCallerTokenHash(req);
    if (!callerHash) {
      res.status(401).json({ error: 'PLAYER_AUTH_REQUIRED', message: 'Investigator session required.' });
      return;
    }

    const room = await resolveRoomRepo().findRoom(roomCode);
    if (!room) {
      res.status(404).json({ error: 'ROOM_NOT_FOUND', message: 'Private room not found or expired.' });
      return;
    }
    const member = room.members.find((m) => m.memberTokenHash === callerHash);
    if (!member) {
      res.status(403).json({ error: 'ROOM_ACCESS_DENIED', message: 'Not a member of this room.' });
      return;
    }
    if (room.status === 'closed') {
      res.status(409).json({ error: 'ROOM_CLOSED', message: 'This room has been closed by the host.' });
      return;
    }

    const body = sanitizeChatMessage(
      (req.body as Record<string, unknown> | undefined)?.body,
      MAX_ROOM_CHAT_MESSAGE_LEN,
    );
    if (!body) {
      res.status(400).json({ error: 'EMPTY_MESSAGE', message: 'Enter a message before sending.' });
      return;
    }

    const social = peekSocialRepository();
    if (!social) {
      res.status(503).json({ error: 'CHAT_UNAVAILABLE', message: 'Room chat storage is unavailable.' });
      return;
    }

    const auth = getAuthContext(req);
    try {
      const { message, roomEventId } = await social.sendRoomMessage({
        roomCode,
        senderTokenHash: callerHash,
        senderAccountId: auth.kind === 'account' ? auth.account.id : null,
        senderDisplayName: member.displayName,
        senderUsername: auth.kind === 'account' ? auth.account.username : null,
        senderPhotoUrl: auth.kind === 'account' ? auth.account.photoUrl : null,
        body,
      });

      // Notify connected SSE listeners on this instance; other instances receive it via outbox poll.
      const updatedRoom = (await resolveRoomRepo().findRoom(roomCode)) ?? room;
      await broadcastRoomUpdate(
        { ...updatedRoom, latestEventId: Math.max(updatedRoom.latestEventId, roomEventId) },
        'chat_message',
        Math.max(updatedRoom.latestEventId, roomEventId),
      );
      res.status(201).json({ message, roomEventId });
    } catch (err) {
      if (err instanceof SocialError) {
        res.status(err.status).json({ error: err.code, message: err.message });
        return;
      }
      console.error('[POST /api/rooms/:code/chat] failed:', err instanceof Error ? err.message : 'unknown');
      res.status(500).json({ error: 'ROOM_CHAT_FAILED', message: 'Unable to send room message.' });
    }
  });

  /**
   * POST /api/rooms/:code/invite
   * Invites an accepted friend into this active private room via notification.
   */
  router.post('/:code/invite', roomLimiter, async (req: Request, res: Response) => {
    const roomCode = requireRoomCode(req, res);
    if (!roomCode) return;

    const auth = getAuthContext(req);
    if (auth.kind !== 'account') {
      res.status(401).json({ error: 'AUTH_REQUIRED', message: 'Sign in to invite friends to a room.' });
      return;
    }

    const room = await resolveRoomRepo().findRoom(roomCode);
    if (!room) {
      res.status(404).json({ error: 'ROOM_NOT_FOUND', message: 'Private room not found or expired.' });
      return;
    }
    if (!room.members.some((m) => m.memberTokenHash === auth.ownerTokenHash)) {
      res.status(403).json({ error: 'ROOM_ACCESS_DENIED', message: 'Not a member of this room.' });
      return;
    }
    if (room.status === 'closed') {
      res.status(409).json({ error: 'ROOM_CLOSED', message: 'Cannot invite to a closed room.' });
      return;
    }

    const targetAccountId = sanitizePlainLine(
      (req.body as Record<string, unknown> | undefined)?.targetAccountId,
      80,
    );
    if (!targetAccountId) {
      res.status(400).json({ error: 'INVALID_TARGET', message: 'Friend account ID is required.' });
      return;
    }

    const social = getSocialRepository();
    if (!(await social.areFriends(auth.account.id, targetAccountId))) {
      res.status(403).json({ error: 'FRIENDS_ONLY', message: 'You can only invite accepted friends.' });
      return;
    }
    if (await social.isBlockedBetween(auth.account.id, targetAccountId)) {
      res.status(403).json({ error: 'USER_BLOCKED', message: 'Cannot invite this player.' });
      return;
    }

    await social.createNotification({
      recipientAccountId: targetAccountId,
      kind: 'room_invite',
      title: 'Co-op Room Invitation',
      body: `${auth.account.displayName} invited you to investigate Case ${room.caseNumber} (Room ${room.roomCode}).`,
      actorAccountId: auth.account.id,
      linkHash: `#/room/${room.roomCode}`,
      dedupeKey: `rinv_${room.roomCode}_${targetAccountId}`,
    });

    res.status(201).json({ ok: true });
  });

  /**
   * POST /api/rooms/:code/close
   * Host-only endpoint to close a room permanently and notify all connected instances.
   */
  router.post('/:code/close', roomLimiter, async (req: Request, res: Response) => {
    const roomCode = requireRoomCode(req, res);
    if (!roomCode) return;

    const callerHash = extractCallerTokenHash(req);
    if (!callerHash) {
      res.status(401).json({ error: 'PLAYER_AUTH_REQUIRED', message: 'Investigator session required.' });
      return;
    }

    try {
      const closed = await resolveRoomRepo().closeRoom(roomCode, callerHash);
      if (!closed) {
        res.status(404).json({ error: 'ROOM_NOT_FOUND', message: 'Private room not found or expired.' });
        return;
      }
      await broadcastRoomUpdate(closed, 'room_closed', closed.latestEventId);
      const projected = await loadProjected(closed.sessionId);
      res.json({ room: toRoomSnapshot(closed, callerHash, projected) });
    } catch (err) {
      if (err instanceof RoomForbiddenError) {
        res.status(403).json({ error: 'ROOM_HOST_REQUIRED', message: err.message });
        return;
      }
      console.error('[POST /api/rooms/:code/close] failed:', err instanceof Error ? err.message : 'unknown');
      res.status(500).json({ error: 'ROOM_CLOSE_FAILED', message: 'Unable to close room.' });
    }
  });

  /**
   * POST /api/rooms/:code/leave
   */
  router.post('/:code/leave', roomLimiter, async (req: Request, res: Response) => {
    const roomCode = requireRoomCode(req, res);
    if (!roomCode) return;

    const callerHash = extractCallerTokenHash(req);
    if (!callerHash) {
      res.status(401).json({ error: 'PLAYER_AUTH_REQUIRED', message: 'Investigator session required.' });
      return;
    }

    const updated = await resolveRoomRepo().setMemberConnected(roomCode, callerHash, false);
    if (updated) {
      await broadcastRoomUpdate(updated, 'member_presence', updated.latestEventId);
    }
    res.json({ ok: true });
  });

  /**
   * GET /api/rooms/:code/events/poll?after=N
   * Lightweight JSON catch-up fallback for SSE-buffered proxies or manual sync.
   */
  router.get('/:code/events/poll', roomLimiter, async (req: Request, res: Response) => {
    const roomCode = requireRoomCode(req, res);
    if (!roomCode) return;

    const callerHash = extractCallerTokenHash(req);
    if (!callerHash) {
      res.status(401).json({ error: 'PLAYER_AUTH_REQUIRED', message: 'Investigator session required.' });
      return;
    }

    const repo = resolveRoomRepo();
    const room = await repo.findRoom(roomCode);
    if (!room) {
      res.status(404).json({ error: 'ROOM_NOT_FOUND', message: 'Private room not found or expired.' });
      return;
    }
    if (!room.members.some((m) => m.memberTokenHash === callerHash)) {
      res.status(403).json({ error: 'ROOM_ACCESS_DENIED', message: 'Not a member of this room.' });
      return;
    }

    const after = parseNonNegativeEventId(req.query.after);
    const events = await repo.listRoomEventsSince(roomCode, after, 50);
    const projected = await loadProjected(room.sessionId);
    res.json({
      events: events.map((e) => ({
        eventId: e.eventId,
        eventType: e.eventType,
        createdAt: e.createdAt,
      })),
      latestEventId: room.latestEventId,
      room: toRoomSnapshot(room, callerHash, projected),
    });
  });

  /**
   * GET /api/rooms/:code/events
   * Real-time Server-Sent Events stream with membership verification, Last-Event-ID replay,
   * and DB outbox polling for cross-instance fan-out across Cloud Run replicas.
   */
  router.get('/:code/events', async (req: Request, res: Response) => {
    const roomCode = requireRoomCode(req, res);
    if (!roomCode) return;

    const callerHash = extractCallerTokenHash(req);
    if (!callerHash) {
      res.status(401).json({ error: 'PLAYER_AUTH_REQUIRED', message: 'Investigator session required.' });
      return;
    }

    const repo = resolveRoomRepo();
    const room = await repo.findRoom(roomCode);
    if (!room) {
      res.status(404).json({ error: 'ROOM_NOT_FOUND', message: 'Private room not found or expired.' });
      return;
    }
    if (!room.members.some((m) => m.memberTokenHash === callerHash)) {
      res.status(403).json({ error: 'ROOM_ACCESS_DENIED', message: 'Not a member of this room.' });
      return;
    }

    const requestedAfter = Math.max(
      parseNonNegativeEventId(req.headers['last-event-id']),
      parseNonNegativeEventId(req.query.lastEventId),
    );

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const client: SseClient = { memberTokenHash: callerHash, res, lastSentEventId: 0 };
    const connectedRoom =
      room.status === 'active'
        ? (await repo.setMemberConnected(roomCode, callerHash, true)) ?? room
        : room;

    const projected = await loadProjected(connectedRoom.sessionId);
    const initialEventId = connectedRoom.latestEventId;
    writeSseEvent(
      client,
      initialEventId,
      connectedRoom.status === 'closed'
        ? 'room_closed'
        : requestedAfter > 0 && initialEventId > requestedAfter
          ? 'state_synced'
          : 'snapshot',
      connectedRoom,
      projected,
    );

    if (connectedRoom.status === 'closed') {
      res.end();
      return;
    }

    const bucket = ensureBucket(roomCode);
    bucket.clients.add(client);

    // Push immediate presence update to other already-connected local listeners.
    for (const other of Array.from(bucket.clients)) {
      if (other === client) continue;
      if (initialEventId > 0 && other.lastSentEventId >= initialEventId) continue;
      const ok = writeSseEvent(other, initialEventId, 'member_presence', connectedRoom, projected);
      if (!ok) bucket.clients.delete(other);
    }

    const pingTimer = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(pingTimer);
      }
    }, 20_000);
    pingTimer.unref();

    req.on('close', () => {
      clearInterval(pingTimer);
      const currentBucket = roomListeners.get(roomCode);
      currentBucket?.clients.delete(client);
      const stillConnected = Array.from(currentBucket?.clients ?? []).some(
        (c) => c.memberTokenHash === callerHash,
      );
      stopBucketIfEmpty(roomCode);
      if (!stillConnected) {
        void Promise.resolve(repo.setMemberConnected(roomCode, callerHash, false))
          .then((disconnected) => {
            if (disconnected && disconnected.status === 'active') {
              void broadcastRoomUpdate(disconnected, 'member_presence', disconnected.latestEventId);
            }
          })
          .catch(() => {
            // ignore disconnect update race during shutdown
          });
      }
    });
  });

  return router;
}
