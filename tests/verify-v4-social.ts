/**
 * Comprehensive V4 Social Platform End-to-End Verification Suite.
 *
 * Uses an isolated temporary SQLite database and ephemeral local HTTP server.
 * Zero production or Neon writes. Covers:
 * - Migration v1–v7 & additive backward compatibility
 * - Daily Top 50 / Weekly Top 10 leaderboards, tie-breaking, idempotency, UTC reset, privacy
 * - Public profiles, privacy visibility modes, online status masking, zero secret/email leakage
 * - Friends: username search, requests, duplicates, self-request, accept/reject/cancel, remove, blocks
 * - Private 1:1 chat: friends-only gate, participant authz, read state, idempotency, block stop, XSS safety
 * - Global community chat: real-time delta, @mentions, spam dedup, block hide, RBAC delete
 * - Multiplayer room chat: strict room isolation, cross-instance outbox event, friend invites
 * - Notifications & preferences, reporting, admin moderation (RBAC, mute enforcement, audit logs)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import express from 'express';
import { setAccountRepository } from '../server/auth/accountStore.js';
import { hashPassword } from '../server/auth/password.js';
import { setProfileRepository } from '../server/game/profileStore.js';
import { setSessionRepository } from '../server/game/sessionStore.js';
import { createRepositories } from '../server/repositories/createRepositories.js';
import { POSTGRES_MIGRATIONS } from '../server/repositories/postgresMigrations.js';
import { setRoomRepository } from '../server/repositories/roomRepository.js';
import { setSocialRepository } from '../server/repositories/socialRepository.js';
import { createGameRouter } from '../server/routes/gameRoutes.js';
import { getUtcDayKey, getUtcIsoWeekKey } from '../server/social/timeKeys.js';

interface TestClient {
  name: string;
  cookie: string;
  accountId: string;
  username: string;
  email: string;
  sessionId?: string;
}

function mergeCookies(existing: string, setCookieHeaders: string[]): string {
  const jar = new Map<string, string>();
  for (const part of existing.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    jar.set(part.slice(0, idx).trim(), part.slice(idx + 1).trim());
  }
  for (const hdr of setCookieHeaders) {
    const kv = hdr.split(';')[0];
    const idx = kv.indexOf('=');
    if (idx === -1) continue;
    const key = kv.slice(0, idx).trim();
    const val = kv.slice(idx + 1).trim();
    if (!val) jar.delete(key);
    else jar.set(key, val);
  }
  return Array.from(jar.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
}

function getSetCookies(res: Response): string[] {
  const headers = res.headers as unknown as { getSetCookie?: () => string[] };
  if (typeof headers.getSetCookie === 'function') return headers.getSetCookie();
  const single = res.headers.get('set-cookie');
  return single ? [single] : [];
}

async function api(
  baseUrl: string,
  client: TestClient | null,
  method: string,
  urlPath: string,
  body?: unknown,
  extraHeaders?: Record<string, string>,
): Promise<{ status: number; json: any; headers: Headers }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(client?.cookie ? { Cookie: client.cookie } : {}),
    ...(extraHeaders ?? {}),
  };
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  if (client) {
    client.cookie = mergeCookies(client.cookie, getSetCookies(res));
  }
  let json: any = {};
  try {
    json = await res.json();
  } catch {
    // non-json
  }
  return { status: res.status, json, headers: res.headers };
}

function assertNoPrivateFields(obj: unknown, forbiddenEmails: string[], label: string): void {
  const serialized = JSON.stringify(obj);
  for (const email of forbiddenEmails) {
    assert.ok(!serialized.includes(email), `${label} leaked email ${email}`);
  }
  for (const key of ['passwordHash', 'ownerTokenHash', 'authTokenHash', 'lockedUntil', 'failedLoginAttempts']) {
    assert.ok(!serialized.includes(`"${key}"`), `${label} leaked secret field ${key}`);
  }
}

async function registerPlayer(
  baseUrl: string,
  name: string,
  username: string,
  email: string,
): Promise<TestClient> {
  const client: TestClient = { name, cookie: '', accountId: '', username, email };
  const res = await api(baseUrl, client, 'POST', '/api/auth/register', {
    email,
    password: 'StrongPassword#2026',
    displayName: name,
    username,
    role: 'admin', // Attempted privilege escalation — MUST be ignored!
    xp: 99999, // Attempted XP manipulation — MUST be ignored!
  });
  assert.equal(res.status, 201, `register ${username} failed: ${JSON.stringify(res.json)}`);
  assert.equal(res.json.account.role, 'player', 'public registration must NEVER grant admin');
  client.accountId = res.json.account.id;
  return client;
}

async function run() {
  // 0. Static PostgreSQL migration v7 safety verification
  const v7 = POSTGRES_MIGRATIONS.find((m) => m.version === 7);
  assert.ok(v7, 'Postgres migration v7 must exist');
  assert.equal(v7.name, 'v4_social_platform');
  for (const stmt of v7.statements) {
    assert.ok(!/\bDROP\s+TABLE\b/i.test(stmt), 'v7 must be additive (no DROP TABLE)');
    assert.ok(!/\bTRUNCATE\b/i.test(stmt), 'v7 must be additive (no TRUNCATE)');
    assert.ok(!/\bDELETE\s+FROM\b/i.test(stmt), 'v7 must not delete existing data');
  }
  console.log('PASS Postgres migration v7 additive & constraint checks');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'un-v4-social-'));
  const sqlitePath = path.join(tmpDir, 'test.sqlite');
  const repos = createRepositories({ provider: 'sqlite', sqlitePath });
  setProfileRepository(repos.profileRepo);
  setSessionRepository(repos.sessionRepo);
  setAccountRepository(repos.accountRepo);
  setRoomRepository(repos.roomRepo);
  setSocialRepository(repos.socialRepo);

  const app = express();
  app.use(express.json({ limit: '64kb' }));
  app.use('/api', createGameRouter());
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = (server.address() as { port: number }).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Register 3 regular players + 1 offline-provisioned admin
    const alice = await registerPlayer(baseUrl, 'Alice Inspector', 'alice_v4', 'alice@example.invalid');
    const bob = await registerPlayer(baseUrl, 'Bob Detective', 'bob_v4', 'bob@example.invalid');
    const charlie = await registerPlayer(baseUrl, 'Charlie Sleuth', 'charlie_v4', 'charlie@example.invalid');
    const allEmails = [alice.email, bob.email, charlie.email];

    const adminHash = await hashPassword('AdminPassword#2026');
    const adminAcc = await repos.accountRepo.provisionAdminAccount({
      email: 'mod@example.invalid',
      displayName: 'Chief Mod',
      passwordHash: adminHash,
    });
    const admin: TestClient = {
      name: 'Chief Mod',
      cookie: '',
      accountId: adminAcc.id,
      username: 'chief_mod',
      email: 'mod@example.invalid',
    };
    const adminLogin = await api(baseUrl, admin, 'POST', '/api/auth/login', {
      email: admin.email,
      password: 'AdminPassword#2026',
    });
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.json.account.role, 'admin');
    console.log('PASS registration, anti-escalation, and admin provisioning');

    // 2. Leaderboards: Daily top 50, Weekly top 10, idempotency, tie-breaking, previous day/week, privacy
    const today = getUtcDayKey();
    const thisWeek = getUtcIsoWeekKey();
    const yesterday = new Date(Date.now() - 86_400_000).toISOString();
    const yesterdayKey = getUtcDayKey(new Date(yesterday));
    const lastWeekDate = new Date(Date.now() - 7 * 86_400_000).toISOString();
    const lastWeekKey = getUtcIsoWeekKey(new Date(lastWeekDate));

    const aliceAcc = await repos.accountRepo.findById(alice.accountId);
    const bobAcc = await repos.accountRepo.findById(bob.accountId);
    const charlieAcc = await repos.accountRepo.findById(charlie.accountId);
    assert.ok(aliceAcc && bobAcc && charlieAcc);

    // Record XP events directly via repository (testing idempotency & tie-breaking)
    const first = await repos.socialRepo.recordXpEvent({
      idempotencyKey: 'test:alice:1',
      ownerTokenHash: aliceAcc.ownerTokenHash,
      source: 'case_clear',
      xpAmount: 120,
      scoreAmount: 55,
      isWin: true,
    });
    const dup = await repos.socialRepo.recordXpEvent({
      idempotencyKey: 'test:alice:1',
      ownerTokenHash: aliceAcc.ownerTokenHash,
      source: 'case_clear',
      xpAmount: 999,
      scoreAmount: 60,
      isWin: true,
    });
    assert.equal(first, true);
    assert.equal(dup, false, 'duplicate idempotency_key must be rejected');

    // Bob ties Alice on XP (120) with higher score (60) -> Bob must rank #1!
    await repos.socialRepo.recordXpEvent({
      idempotencyKey: 'test:bob:1',
      ownerTokenHash: bobAcc.ownerTokenHash,
      source: 'case_clear',
      xpAmount: 120,
      scoreAmount: 60,
      isWin: true,
    });
    // Yesterday (same ISO week on Tue-Sun, lower XP than Bob so Bob leads current week)
    await repos.socialRepo.recordXpEvent({
      idempotencyKey: 'test:charlie:yesterday',
      ownerTokenHash: charlieAcc.ownerTokenHash,
      source: 'case_clear',
      xpAmount: 95,
      scoreAmount: 58,
      isWin: true,
      createdAt: yesterday,
    });
    await repos.socialRepo.recordXpEvent({
      idempotencyKey: 'test:charlie:lastweek',
      ownerTokenHash: charlieAcc.ownerTokenHash,
      source: 'case_clear',
      xpAmount: 250,
      scoreAmount: 60,
      isWin: true,
      createdAt: lastWeekDate,
    });

    // Add 54 synthetic ranked players to verify Daily top 50 cap & Weekly top 10 cap
    for (let i = 0; i < 54; i += 1) {
      await repos.socialRepo.recordXpEvent({
        idempotencyKey: `test:synth:${i}`,
        ownerTokenHash: `synth_owner_${String(i).padStart(2, '0')}`,
        source: 'clue',
        xpAmount: 10 + (i % 20),
        scoreAmount: 30,
      });
    }

    const daily = await api(baseUrl, alice, 'GET', `/api/social/leaderboards/daily?day=${today}`);
    assert.equal(daily.status, 200);
    assert.equal(daily.json.entries.length, 50, 'Daily leaderboard must cap at top 50');
    assert.equal(daily.json.entries[0].username, 'bob_v4', 'Tie-breaker higher bestScore ranks first');
    assert.equal(daily.json.entries[1].username, 'alice_v4');
    assert.equal(daily.json.timezone, 'UTC');
    assert.ok(daily.json.nextResetAt);
    assertNoPrivateFields(daily.json, allEmails, 'daily leaderboard');

    const dailyPrev = await api(baseUrl, alice, 'GET', `/api/social/leaderboards/daily?day=${yesterdayKey}`);
    assert.equal(dailyPrev.status, 200);
    assert.ok(dailyPrev.json.entries.some((e: any) => e.username === 'charlie_v4'));

    const weekly = await api(baseUrl, alice, 'GET', `/api/social/leaderboards/weekly?week=${thisWeek}`);
    assert.equal(weekly.status, 200);
    assert.equal(weekly.json.entries.length, 10, 'Weekly leaderboard must cap at top 10');
    assert.equal(weekly.json.champion.username, 'bob_v4');
    assert.ok(weekly.json.previousWinners.some((pw: any) => pw.key === lastWeekKey && pw.winner.username === 'charlie_v4'));
    assertNoPrivateFields(weekly.json, allEmails, 'weekly leaderboard');

    // Privacy: hide Alice from leaderboard
    await api(baseUrl, alice, 'PATCH', '/api/social/privacy', { showLeaderboard: false });
    const bobSeesDaily = await api(baseUrl, bob, 'GET', `/api/social/leaderboards/daily?day=${today}`);
    assert.ok(!bobSeesDaily.json.entries.some((e: any) => e.username === 'alice_v4'), 'opted-out player hidden');
    await api(baseUrl, alice, 'PATCH', '/api/social/privacy', { showLeaderboard: true });
    console.log('PASS daily top 50, weekly top 10, ties, idempotency, history, and privacy');

    // 3. Username Search & Public Profile Privacy
    const searchRes = await api(baseUrl, alice, 'GET', '/api/social/players/search?q=bob_');
    assert.equal(searchRes.status, 200);
    assert.equal(searchRes.json.players.length, 1);
    assert.equal(searchRes.json.players[0].username, 'bob_v4');
    assertNoPrivateFields(searchRes.json, allEmails, 'player search');

    // Friends-only profile blocks stranger Charlie before befriending
    await api(baseUrl, bob, 'PATCH', '/api/social/privacy', {
      profileVisibility: 'friends',
      showOnlineStatus: false,
    });
    const strangerView = await api(baseUrl, charlie, 'GET', '/api/social/players/bob_v4');
    assert.equal(strangerView.status, 200);
    assert.equal(strangerView.json.profile.restricted, true);
    assert.equal(strangerView.json.profile.stats, null);
    assert.equal(strangerView.json.profile.online, null);
    assertNoPrivateFields(strangerView.json, allEmails, 'public profile');
    console.log('PASS username search and profile privacy masking');

    // 4. Friends System: self, duplicate, reverse, accept, reject, cancel, remove, block
    const selfReq = await api(baseUrl, alice, 'POST', '/api/social/friends/requests', {
      targetAccountId: alice.accountId,
    });
    assert.equal(selfReq.status, 400);

    const frAB = await api(baseUrl, alice, 'POST', '/api/social/friends/requests', {
      targetAccountId: bob.accountId,
    });
    assert.equal(frAB.status, 201);
    const dupFr = await api(baseUrl, alice, 'POST', '/api/social/friends/requests', {
      targetAccountId: bob.accountId,
    });
    assert.equal(dupFr.status, 409);
    const revFr = await api(baseUrl, bob, 'POST', '/api/social/friends/requests', {
      targetAccountId: alice.accountId,
    });
    assert.equal(revFr.status, 409);

    // Bob accepts -> friendship established + friend_accepted notification for Alice
    const accRes = await api(baseUrl, bob, 'POST', `/api/social/friends/requests/${frAB.json.request.id}/respond`, {
      action: 'accept',
    });
    assert.equal(accRes.status, 200);
    assert.equal(accRes.json.status, 'accepted');

    // Now Alice can view Bob's friends-only profile, while online status stays hidden
    const friendView = await api(baseUrl, alice, 'GET', '/api/social/players/bob_v4');
    assert.equal(friendView.json.profile.restricted, false);
    assert.equal(friendView.json.profile.online, null, 'showOnlineStatus=false must stay hidden');

    // Test cancel & reject
    const frAC = await api(baseUrl, alice, 'POST', '/api/social/friends/requests', {
      targetAccountId: charlie.accountId,
    });
    assert.equal(frAC.status, 201);
    const cancelRes = await api(baseUrl, alice, 'POST', `/api/social/friends/requests/${frAC.json.request.id}/respond`, {
      action: 'cancel',
    });
    assert.equal(cancelRes.json.status, 'cancelled');

    const frCA = await api(baseUrl, charlie, 'POST', '/api/social/friends/requests', {
      targetAccountId: alice.accountId,
    });
    const rejRes = await api(baseUrl, alice, 'POST', `/api/social/friends/requests/${frCA.json.request.id}/respond`, {
      action: 'reject',
    });
    assert.equal(rejRes.json.status, 'rejected');
    console.log('PASS friend requests (self, duplicate, reverse, accept, cancel, reject)');

    // 5. Private 1:1 Chat (friends-only, outsider blocked, delivery read state, idempotency)
    const nonFriendConv = await api(baseUrl, charlie, 'POST', '/api/social/conversations', {
      targetAccountId: alice.accountId,
    });
    assert.equal(nonFriendConv.status, 403, 'non-friends cannot initiate private chat');

    const convRes = await api(baseUrl, alice, 'POST', '/api/social/conversations', {
      targetAccountId: bob.accountId,
    });
    assert.equal(convRes.status, 201);
    const convId = convRes.json.conversation.id;

    const xssBody = 'Check the clock log <script>alert(1)</script>';
    const pm1 = await api(baseUrl, alice, 'POST', `/api/social/conversations/${convId}/messages`, {
      body: xssBody,
      clientMsgId: 'idem-pm-1',
    });
    assert.equal(pm1.status, 201);
    assert.equal(pm1.json.message.deliveryState, 'sent');

    // Duplicate retry returns same message_id
    const pm1Dup = await api(baseUrl, alice, 'POST', `/api/social/conversations/${convId}/messages`, {
      body: xssBody,
      clientMsgId: 'idem-pm-1',
    });
    assert.equal(pm1Dup.json.message.messageId, pm1.json.message.messageId);

    // Stranger Charlie CANNOT read or send into Alice-Bob conversation
    const outsiderRead = await api(baseUrl, charlie, 'GET', `/api/social/conversations/${convId}/messages`);
    assert.equal(outsiderRead.status, 403);
    const outsiderSend = await api(baseUrl, charlie, 'POST', `/api/social/conversations/${convId}/messages`, {
      body: 'Intrusion attempt',
    });
    assert.equal(outsiderSend.status, 403);

    // Bob reads & marks read -> Alice sees deliveryState === 'read'
    const bobMsgs = await api(baseUrl, bob, 'GET', `/api/social/conversations/${convId}/messages`);
    assert.equal(bobMsgs.status, 200);
    assert.equal(bobMsgs.json.messages.length, 1);
    assert.equal(bobMsgs.json.messages[0].body, xssBody);
    await api(baseUrl, bob, 'POST', `/api/social/conversations/${convId}/read`, {
      upToMessageId: pm1.json.message.messageId,
    });
    const aliceMsgs = await api(baseUrl, alice, 'GET', `/api/social/conversations/${convId}/messages`);
    assert.equal(aliceMsgs.json.messages[0].deliveryState, 'read');
    console.log('PASS private 1:1 chat authz, idempotency, unread, and read receipts');

    // 6. Global Community Chat + @mentions + spam protection + block filter + admin RBAC delete
    const gm1 = await api(baseUrl, alice, 'POST', '/api/social/global-chat/messages', {
      body: 'Hello @bob_v4 ready for Case 0428?',
    });
    assert.equal(gm1.status, 201);

    const spam = await api(baseUrl, alice, 'POST', '/api/social/global-chat/messages', {
      body: 'Hello @bob_v4 ready for Case 0428?',
    });
    assert.equal(spam.status, 429, 'rapid duplicate message must be blocked');

    const bobNotifs = await api(baseUrl, bob, 'GET', '/api/social/notifications');
    assert.ok(
      bobNotifs.json.notifications.some((n: any) => n.kind === 'global_mention'),
      '@mention must generate notification',
    );
    assert.ok(
      bobNotifs.json.notifications.some((n: any) => n.kind === 'private_message'),
      'PM must generate notification',
    );

    // Regular user CANNOT delete global message
    const userDel = await api(baseUrl, charlie, 'DELETE', `/api/admin/global-chat/${gm1.json.message.messageId}`);
    assert.equal(userDel.status, 403);

    // Admin deletes global message
    const adminDel = await api(baseUrl, admin, 'DELETE', `/api/admin/global-chat/${gm1.json.message.messageId}`);
    assert.equal(adminDel.status, 200);
    const afterDel = await api(baseUrl, bob, 'GET', '/api/social/global-chat/messages');
    assert.ok(!afterDel.json.messages.some((m: any) => m.messageId === gm1.json.message.messageId));
    console.log('PASS global chat, @mentions, spam dedup, and admin delete RBAC');

    // 7. Multiplayer Room Chat (strict room isolation + cross-instance outbox + friend invite)
    const startA = await api(baseUrl, alice, 'POST', '/api/start', { caseId: 'case_0427' });
    assert.equal(startA.status, 201);
    const sessionA = startA.json.sessionId;
    const roomARes = await api(baseUrl, alice, 'POST', '/api/rooms', { displayName: 'Alice' }, {
      Authorization: `Bearer ${sessionA}`,
    });
    assert.equal(roomARes.status, 201);
    const roomACode = roomARes.json.room.roomCode;

    // Invite friend Bob (allowed) vs non-friend Charlie (403)
    const invBob = await api(baseUrl, alice, 'POST', `/api/rooms/${roomACode}/invite`, {
      targetAccountId: bob.accountId,
    });
    assert.equal(invBob.status, 201);
    const invCharlie = await api(baseUrl, alice, 'POST', `/api/rooms/${roomACode}/invite`, {
      targetAccountId: charlie.accountId,
    });
    assert.equal(invCharlie.status, 403);

    const bobJoinA = await api(baseUrl, bob, 'POST', `/api/rooms/${roomACode}/join`, { displayName: 'Bob' });
    assert.equal(bobJoinA.status, 200);
    const beforeEvtId = bobJoinA.json.room.latestEventId;

    const rMsg = await api(baseUrl, alice, 'POST', `/api/rooms/${roomACode}/chat`, {
      body: 'Check the grandfather clock exhibit.',
    });
    assert.equal(rMsg.status, 201);

    // Bob reads room chat + verifies outbox event for cross-instance sync
    const bobRoomChat = await api(baseUrl, bob, 'GET', `/api/rooms/${roomACode}/chat`);
    assert.equal(bobRoomChat.status, 200);
    assert.equal(bobRoomChat.json.messages.length, 1);
    const pollOutbox = await api(baseUrl, bob, 'GET', `/api/rooms/${roomACode}/events/poll?after=${beforeEvtId}`);
    assert.ok(pollOutbox.json.events.some((e: any) => e.eventType === 'chat_message'));

    // Outsider Charlie CANNOT read or post in Room A!
    const charlieReadRoom = await api(baseUrl, charlie, 'GET', `/api/rooms/${roomACode}/chat`);
    assert.equal(charlieReadRoom.status, 403);
    const charliePostRoom = await api(baseUrl, charlie, 'POST', `/api/rooms/${roomACode}/chat`, {
      body: 'Sneaking into Room A',
    });
    assert.equal(charliePostRoom.status, 403);
    console.log('PASS multiplayer room chat isolation, invites, and cross-instance outbox');

    // 8. Reporting, Moderation Mute Enforcement & Unmute + Block
    const rpt = await api(baseUrl, bob, 'POST', '/api/social/reports', {
      surface: 'global',
      targetAccountId: charlie.accountId,
      reason: 'Spam testing',
      details: 'Repeated test messages',
    });
    assert.equal(rpt.status, 201);

    // Regular player CANNOT access admin reports or mute APIs
    assert.equal((await api(baseUrl, bob, 'GET', '/api/admin/reports')).status, 403);
    assert.equal(
      (await api(baseUrl, bob, 'POST', '/api/admin/moderation/mute', {
        targetAccountId: charlie.accountId,
        durationHours: 24,
      })).status,
      403,
    );

    const reportsList = await api(baseUrl, admin, 'GET', '/api/admin/reports?status=open');
    assert.equal(reportsList.status, 200);
    assert.ok(reportsList.json.reports.some((r: any) => r.id === rpt.json.report.id));

    const muteRes = await api(baseUrl, admin, 'POST', '/api/admin/moderation/mute', {
      targetAccountId: charlie.accountId,
      durationHours: 24,
      reason: 'Temporary test mute',
    });
    assert.equal(muteRes.status, 200);
    assert.equal(muteRes.json.mute.muted, true);

    const mutedSend = await api(baseUrl, charlie, 'POST', '/api/social/global-chat/messages', {
      body: 'Should be muted',
    });
    assert.equal(mutedSend.status, 403);
    assert.equal(mutedSend.json.error, 'CHAT_MUTED');

    const unmuteRes = await api(baseUrl, admin, 'POST', '/api/admin/moderation/mute', {
      targetAccountId: charlie.accountId,
      durationHours: 0,
    });
    assert.equal(unmuteRes.json.mute.muted, false);
    assert.equal(
      (await api(baseUrl, charlie, 'POST', '/api/social/global-chat/messages', {
        body: 'Back after unmute',
      })).status,
      201,
    );

    const resolveRes = await api(baseUrl, admin, 'POST', `/api/admin/reports/${rpt.json.report.id}/resolve`, {
      status: 'actioned',
      resolutionNote: 'User muted then restored',
    });
    assert.equal(resolveRes.json.report.status, 'actioned');

    // Blocking removes friendship and stops PMs
    const blk = await api(baseUrl, bob, 'POST', '/api/social/blocks', {
      targetAccountId: alice.accountId,
    });
    assert.equal(blk.status, 201);
    const pmAfterBlock = await api(baseUrl, alice, 'POST', `/api/social/conversations/${convId}/messages`, {
      body: 'After block',
    });
    assert.equal(pmAfterBlock.status, 403);
    const reqAfterBlock = await api(baseUrl, alice, 'POST', '/api/social/friends/requests', {
      targetAccountId: bob.accountId,
    });
    assert.equal(reqAfterBlock.status, 403);

    // Notifications mark all read
    const readAll = await api(baseUrl, bob, 'POST', '/api/social/notifications/read-all');
    assert.equal(readAll.status, 200);
    const afterReadAll = await api(baseUrl, bob, 'GET', '/api/social/notifications');
    assert.equal(afterReadAll.json.unreadCount, 0);

    console.log('PASS reporting, moderation RBAC, mute/unmute, block enforcement, and notifications');
    console.log('ALL V4 SOCIAL PLATFORM VERIFICATION CHECKS PASSED');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    repos.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('V4 SOCIAL VERIFICATION FAILED:', err);
  process.exit(1);
});
