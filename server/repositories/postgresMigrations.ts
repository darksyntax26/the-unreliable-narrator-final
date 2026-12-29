import type { PgClientLike, PgPoolLike } from './postgresClient.js';

export interface PostgresMigrationDefinition {
  readonly version: number;
  readonly name: string;
  readonly statements: readonly string[];
}

export interface PostgresMigrationResult {
  appliedVersions: number[];
  skippedVersions: number[];
  currentVersions: number[];
}

/**
 * Stable 64-bit advisory lock key scoped to The Unreliable Narrator schema migrations
 * so concurrent Cloud Run instances cannot execute migrations simultaneously.
 */
export const POSTGRES_MIGRATION_LOCK_KEY = 84270427;

/**
 * Independent versioned PostgreSQL schema migrations mirroring SQLite v1–v5 faithfully:
 * - v1: players, case_progress, claimed_sessions
 * - v2: sessions, interrogation_turns
 * - v3: accounts, auth_identities, auth_sessions, linked_guests, audit_logs
 * - v4: accounts.username + partial unique index
 * - v5: coop_rooms, coop_room_members
 * - v6: coop_room_events (durable cross-instance SSE outbox)
 */
export const POSTGRES_MIGRATIONS: readonly PostgresMigrationDefinition[] = [
  {
    version: 1,
    name: 'v3_phase1_initial_profile_schema',
    statements: [
      `CREATE TABLE IF NOT EXISTS players (
        token_hash TEXT PRIMARY KEY,
        xp INTEGER NOT NULL DEFAULT 0,
        hint_tokens INTEGER NOT NULL DEFAULT 2,
        scanner_charges INTEGER NOT NULL DEFAULT 1,
        retry_tokens INTEGER NOT NULL DEFAULT 2,
        unlocked_case_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        unlocked_tools_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        achievements_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        first_clear_case_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        first_perfect_case_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        created_at TIMESTAMPTZ NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS case_progress (
        token_hash TEXT NOT NULL,
        case_id TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        completed BOOLEAN NOT NULL DEFAULT FALSE,
        perfect_cleared BOOLEAN NOT NULL DEFAULT FALSE,
        best_score INTEGER NOT NULL DEFAULT 0,
        best_lies_identified INTEGER NOT NULL DEFAULT 0,
        discovered_clues_json JSONB NOT NULL DEFAULT '{}'::jsonb,
        inspected_hotspots_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        visited_locations_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        unlocked_locations_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        solved_puzzles_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        completed_combos_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        rewarded_clues_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        rewarded_puzzles_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        last_played_at TIMESTAMPTZ NOT NULL,
        first_cleared_at TIMESTAMPTZ,
        PRIMARY KEY (token_hash, case_id),
        FOREIGN KEY (token_hash) REFERENCES players (token_hash) ON DELETE CASCADE
      )`,
      `CREATE TABLE IF NOT EXISTS claimed_sessions (
        session_id TEXT NOT NULL,
        token_hash TEXT NOT NULL,
        claimed_at TIMESTAMPTZ NOT NULL,
        PRIMARY KEY (token_hash, session_id),
        FOREIGN KEY (token_hash) REFERENCES players (token_hash) ON DELETE CASCADE
      )`,
      `CREATE INDEX IF NOT EXISTS idx_players_updated_at ON players (updated_at)`,
      `CREATE INDEX IF NOT EXISTS idx_claimed_sessions_token ON claimed_sessions (token_hash)`,
    ],
  },
  {
    version: 2,
    name: 'v3_phase2a_durable_sessions',
    statements: [
      `CREATE TABLE IF NOT EXISTS sessions (
        session_id_hash TEXT PRIMARY KEY,
        owner_token_hash TEXT NOT NULL,
        case_id TEXT NOT NULL,
        case_number TEXT NOT NULL,
        case_source TEXT NOT NULL DEFAULT 'official',
        phase TEXT NOT NULL,
        ai_mode_used TEXT NOT NULL,
        ai_notice TEXT,
        statements_json JSONB NOT NULL,
        lie_ledger_json JSONB NOT NULL,
        inspected_evidence_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        hints_used INTEGER NOT NULL DEFAULT 0,
        revealed_hints_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        scanner_used BOOLEAN NOT NULL DEFAULT FALSE,
        scanner_result_json JSONB,
        retry_used_count INTEGER NOT NULL DEFAULT 0,
        pressured_witness_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        submitted_accusation_json JSONB,
        score_json JSONB,
        reveal_json JSONB,
        reward_grant_json JSONB,
        reward_claimed_at TIMESTAMPTZ,
        telemetry_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        last_ask_at BIGINT,
        created_at TIMESTAMPTZ NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS interrogation_turns (
        id TEXT PRIMARY KEY,
        session_id_hash TEXT NOT NULL,
        witness_id TEXT NOT NULL,
        turn_index INTEGER NOT NULL,
        sender TEXT NOT NULL,
        text TEXT NOT NULL,
        timestamp_label TEXT NOT NULL,
        ai_mode TEXT,
        pressured BOOLEAN NOT NULL DEFAULT FALSE,
        confronted_evidence_id TEXT,
        confronted_evidence_label TEXT,
        input_modality TEXT NOT NULL DEFAULT 'text',
        created_at TIMESTAMPTZ NOT NULL,
        FOREIGN KEY (session_id_hash) REFERENCES sessions (session_id_hash) ON DELETE CASCADE
      )`,
      `CREATE INDEX IF NOT EXISTS idx_sessions_owner_updated ON sessions (owner_token_hash, updated_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions (expires_at)`,
      `CREATE INDEX IF NOT EXISTS idx_turns_session_witness_idx ON interrogation_turns (session_id_hash, witness_id, turn_index ASC)`,
    ],
  },
  {
    version: 3,
    name: 'v3_phase2b_accounts_identity_rbac',
    statements: [
      `CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY,
        owner_token_hash TEXT NOT NULL UNIQUE,
        email TEXT NOT NULL UNIQUE,
        display_name TEXT NOT NULL,
        photo_url TEXT,
        password_hash TEXT,
        role TEXT NOT NULL DEFAULT 'player' CHECK (role IN ('player', 'admin')),
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
        email_verified BOOLEAN NOT NULL DEFAULT FALSE,
        failed_login_attempts INTEGER NOT NULL DEFAULT 0,
        locked_until TIMESTAMPTZ,
        last_login_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL,
        FOREIGN KEY (owner_token_hash) REFERENCES players (token_hash) ON DELETE RESTRICT
      )`,
      `CREATE TABLE IF NOT EXISTS auth_identities (
        provider TEXT NOT NULL,
        provider_subject TEXT NOT NULL,
        account_id TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL,
        PRIMARY KEY (provider, provider_subject),
        FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE CASCADE
      )`,
      `CREATE TABLE IF NOT EXISTS auth_sessions (
        auth_token_hash TEXT PRIMARY KEY,
        account_id TEXT NOT NULL,
        user_agent_hash TEXT,
        created_at TIMESTAMPTZ NOT NULL,
        last_seen_at TIMESTAMPTZ NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL,
        revoked_at TIMESTAMPTZ,
        FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE CASCADE
      )`,
      `CREATE TABLE IF NOT EXISTS linked_guests (
        guest_token_hash TEXT PRIMARY KEY,
        account_id TEXT NOT NULL,
        linked_at TIMESTAMPTZ NOT NULL,
        summary_json JSONB NOT NULL,
        FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE CASCADE
      )`,
      `CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        actor_account_id TEXT,
        action TEXT NOT NULL,
        target_account_id TEXT,
        metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_auth_identities_account ON auth_identities (account_id)`,
      `CREATE INDEX IF NOT EXISTS idx_auth_sessions_account ON auth_sessions (account_id)`,
      `CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires ON auth_sessions (expires_at)`,
      `CREATE INDEX IF NOT EXISTS idx_linked_guests_account ON linked_guests (account_id)`,
      `CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs (created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_audit_logs_target ON audit_logs (target_account_id)`,
    ],
  },
  {
    version: 4,
    name: 'v3_phase2b_account_username',
    statements: [
      `ALTER TABLE accounts ADD COLUMN IF NOT EXISTS username TEXT`,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_accounts_username ON accounts (username) WHERE username IS NOT NULL`,
    ],
  },
  {
    version: 5,
    name: 'v3_phase7_coop_rooms',
    statements: [
      `CREATE TABLE IF NOT EXISTS coop_rooms (
        room_code TEXT PRIMARY KEY,
        case_id TEXT NOT NULL,
        case_number TEXT NOT NULL,
        host_token_hash TEXT NOT NULL,
        session_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed')),
        version INTEGER NOT NULL DEFAULT 1,
        shared_flags_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        shared_notes TEXT NOT NULL DEFAULT '',
        shared_rationales_json JSONB NOT NULL DEFAULT '{}'::jsonb,
        shared_discoveries_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        created_at TIMESTAMPTZ NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS coop_room_members (
        room_code TEXT NOT NULL,
        member_token_hash TEXT NOT NULL,
        display_name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'investigator' CHECK (role IN ('host', 'investigator')),
        connected BOOLEAN NOT NULL DEFAULT TRUE,
        joined_at TIMESTAMPTZ NOT NULL,
        last_seen_at TIMESTAMPTZ NOT NULL,
        PRIMARY KEY (room_code, member_token_hash),
        FOREIGN KEY (room_code) REFERENCES coop_rooms (room_code) ON DELETE CASCADE
      )`,
      `CREATE INDEX IF NOT EXISTS idx_coop_rooms_expires ON coop_rooms (expires_at)`,
      `CREATE INDEX IF NOT EXISTS idx_coop_room_members_token ON coop_room_members (member_token_hash)`,
    ],
  },
  {
    version: 6,
    name: 'v3_v6_coop_room_events',
    statements: [
      `CREATE TABLE IF NOT EXISTS coop_room_events (
        event_id BIGSERIAL PRIMARY KEY,
        room_code TEXT NOT NULL,
        event_type TEXT NOT NULL,
        payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL,
        FOREIGN KEY (room_code) REFERENCES coop_rooms (room_code) ON DELETE CASCADE
      )`,
      `CREATE INDEX IF NOT EXISTS idx_coop_room_events_room_id ON coop_room_events (room_code, event_id ASC)`,
    ],
  },
  {
    version: 7,
    name: 'v4_social_platform',
    statements: [
      `CREATE TABLE IF NOT EXISTS user_privacy_settings (
        account_id TEXT PRIMARY KEY REFERENCES accounts (id) ON DELETE CASCADE,
        profile_visibility TEXT NOT NULL DEFAULT 'public' CHECK (profile_visibility IN ('public', 'friends', 'private')),
        show_online_status BOOLEAN NOT NULL DEFAULT TRUE,
        show_stats BOOLEAN NOT NULL DEFAULT TRUE,
        show_achievements BOOLEAN NOT NULL DEFAULT TRUE,
        show_activity BOOLEAN NOT NULL DEFAULT TRUE,
        show_leaderboard BOOLEAN NOT NULL DEFAULT TRUE,
        allow_friend_requests BOOLEAN NOT NULL DEFAULT TRUE,
        notify_friend_requests BOOLEAN NOT NULL DEFAULT TRUE,
        notify_private_messages BOOLEAN NOT NULL DEFAULT TRUE,
        notify_global_mentions BOOLEAN NOT NULL DEFAULT TRUE,
        notify_room_invites BOOLEAN NOT NULL DEFAULT TRUE,
        notify_leaderboards BOOLEAN NOT NULL DEFAULT TRUE,
        chat_muted_until TIMESTAMPTZ,
        chat_mute_reason TEXT,
        last_active_at TIMESTAMPTZ,
        updated_at TIMESTAMPTZ NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS xp_events (
        id TEXT PRIMARY KEY,
        idempotency_key TEXT NOT NULL UNIQUE,
        owner_token_hash TEXT NOT NULL,
        account_id TEXT REFERENCES accounts (id) ON DELETE SET NULL,
        case_id TEXT,
        source TEXT NOT NULL,
        xp_amount INTEGER NOT NULL CHECK (xp_amount >= 0),
        score_amount INTEGER NOT NULL DEFAULT 0,
        is_win BOOLEAN NOT NULL DEFAULT FALSE,
        day_key TEXT NOT NULL,
        week_key TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_xp_events_day ON xp_events (day_key, xp_amount DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_xp_events_week ON xp_events (week_key, xp_amount DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_xp_events_owner_time ON xp_events (owner_token_hash, created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_xp_events_account_day ON xp_events (account_id, day_key)`,
      `CREATE INDEX IF NOT EXISTS idx_xp_events_account_week ON xp_events (account_id, week_key)`,
      `CREATE TABLE IF NOT EXISTS friend_requests (
        id TEXT PRIMARY KEY,
        sender_account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
        recipient_account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected', 'cancelled')),
        created_at TIMESTAMPTZ NOT NULL,
        responded_at TIMESTAMPTZ,
        CHECK (sender_account_id <> recipient_account_id)
      )`,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_friend_requests_pending_pair ON friend_requests (sender_account_id, recipient_account_id) WHERE status = 'pending'`,
      `CREATE INDEX IF NOT EXISTS idx_friend_requests_recipient ON friend_requests (recipient_account_id, status, created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_friend_requests_sender ON friend_requests (sender_account_id, status, created_at DESC)`,
      `CREATE TABLE IF NOT EXISTS friendships (
        account_a_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
        account_b_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
        created_at TIMESTAMPTZ NOT NULL,
        PRIMARY KEY (account_a_id, account_b_id),
        CHECK (account_a_id < account_b_id)
      )`,
      `CREATE INDEX IF NOT EXISTS idx_friendships_a ON friendships (account_a_id)`,
      `CREATE INDEX IF NOT EXISTS idx_friendships_b ON friendships (account_b_id)`,
      `CREATE TABLE IF NOT EXISTS user_blocks (
        blocker_account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
        blocked_account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
        reason TEXT,
        created_at TIMESTAMPTZ NOT NULL,
        PRIMARY KEY (blocker_account_id, blocked_account_id),
        CHECK (blocker_account_id <> blocked_account_id)
      )`,
      `CREATE INDEX IF NOT EXISTS idx_user_blocks_blocked ON user_blocks (blocked_account_id)`,
      `CREATE TABLE IF NOT EXISTS private_conversations (
        id TEXT PRIMARY KEY,
        participant_a_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
        participant_b_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
        last_message_at TIMESTAMPTZ,
        last_message_preview TEXT NOT NULL DEFAULT '',
        participant_a_last_read_id BIGINT NOT NULL DEFAULT 0,
        participant_b_last_read_id BIGINT NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL,
        UNIQUE (participant_a_id, participant_b_id),
        CHECK (participant_a_id < participant_b_id)
      )`,
      `CREATE INDEX IF NOT EXISTS idx_private_conversations_a ON private_conversations (participant_a_id, last_message_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_private_conversations_b ON private_conversations (participant_b_id, last_message_at DESC)`,
      `CREATE TABLE IF NOT EXISTS private_messages (
        message_id BIGSERIAL PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES private_conversations (id) ON DELETE CASCADE,
        sender_account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
        body TEXT NOT NULL,
        client_msg_id TEXT,
        created_at TIMESTAMPTZ NOT NULL
      )`,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_private_messages_client_id ON private_messages (conversation_id, sender_account_id, client_msg_id) WHERE client_msg_id IS NOT NULL`,
      `CREATE INDEX IF NOT EXISTS idx_private_messages_conv_id ON private_messages (conversation_id, message_id DESC)`,
      `CREATE TABLE IF NOT EXISTS global_chat_messages (
        message_id BIGSERIAL PRIMARY KEY,
        sender_account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
        body TEXT NOT NULL,
        deleted_at TIMESTAMPTZ,
        deleted_by_account_id TEXT REFERENCES accounts (id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_global_chat_messages_id ON global_chat_messages (message_id DESC)`,
      `CREATE TABLE IF NOT EXISTS global_chat_reads (
        account_id TEXT PRIMARY KEY REFERENCES accounts (id) ON DELETE CASCADE,
        last_read_message_id BIGINT NOT NULL DEFAULT 0,
        updated_at TIMESTAMPTZ NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS coop_room_messages (
        message_id BIGSERIAL PRIMARY KEY,
        room_code TEXT NOT NULL REFERENCES coop_rooms (room_code) ON DELETE CASCADE,
        sender_token_hash TEXT NOT NULL,
        sender_account_id TEXT REFERENCES accounts (id) ON DELETE SET NULL,
        sender_display_name TEXT NOT NULL,
        sender_username TEXT,
        sender_photo_url TEXT,
        body TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_coop_room_messages_room_id ON coop_room_messages (room_code, message_id DESC)`,
      `CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        recipient_account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        actor_account_id TEXT REFERENCES accounts (id) ON DELETE SET NULL,
        link_hash TEXT,
        dedupe_key TEXT,
        is_read BOOLEAN NOT NULL DEFAULT FALSE,
        read_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL
      )`,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_dedupe ON notifications (recipient_account_id, dedupe_key) WHERE dedupe_key IS NOT NULL`,
      `CREATE INDEX IF NOT EXISTS idx_notifications_recipient_unread ON notifications (recipient_account_id, is_read, created_at DESC)`,
      `CREATE TABLE IF NOT EXISTS message_reports (
        id TEXT PRIMARY KEY,
        reporter_account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
        target_account_id TEXT REFERENCES accounts (id) ON DELETE SET NULL,
        surface TEXT NOT NULL CHECK (surface IN ('private', 'global', 'room', 'profile')),
        message_id TEXT,
        conversation_or_room_id TEXT,
        reason TEXT NOT NULL,
        details TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'dismissed', 'actioned')),
        reviewed_by_account_id TEXT REFERENCES accounts (id) ON DELETE SET NULL,
        reviewed_at TIMESTAMPTZ,
        resolution_note TEXT,
        created_at TIMESTAMPTZ NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_message_reports_status_created ON message_reports (status, created_at DESC)`,
      `CREATE TABLE IF NOT EXISTS activity_events (
        id TEXT PRIMARY KEY,
        account_id TEXT REFERENCES accounts (id) ON DELETE CASCADE,
        owner_token_hash TEXT NOT NULL,
        kind TEXT NOT NULL,
        summary TEXT NOT NULL,
        case_id TEXT,
        meta_json JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_activity_events_account_time ON activity_events (account_id, created_at DESC)`,
    ],
  },
];

async function applySingleMigration(
  client: PgClientLike,
  migration: PostgresMigrationDefinition,
): Promise<void> {
  await client.query('BEGIN');
  try {
    for (const stmt of migration.statements) {
      await client.query(stmt);
    }
    await client.query(
      'INSERT INTO schema_migrations (version, name, applied_at) VALUES ($1, $2, $3)',
      [migration.version, migration.name, new Date().toISOString()],
    );
    await client.query('COMMIT');
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore rollback error on broken socket
    }
    throw err;
  }
}

/**
 * Executes pending PostgreSQL migrations safely using a session-level advisory lock.
 * Safe for repeated startups and simultaneous multi-instance Cloud Run boot.
 */
export async function runPostgresMigrations(pool: PgPoolLike): Promise<PostgresMigrationResult> {
  const client = await pool.connect();
  let locked = false;
  let brokenConnection = false;
  const appliedVersions: number[] = [];
  const skippedVersions: number[] = [];

  try {
    await client.query('SELECT pg_advisory_lock($1)', [POSTGRES_MIGRATION_LOCK_KEY]);
    locked = true;

    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL
      )
    `);

    const existing = await client.query<{ version: number }>(
      'SELECT version FROM schema_migrations ORDER BY version ASC',
    );
    const appliedSet = new Set<number>(existing.rows.map((r) => Number(r.version)));

    for (const migration of POSTGRES_MIGRATIONS) {
      if (appliedSet.has(migration.version)) {
        skippedVersions.push(migration.version);
        continue;
      }
      await applySingleMigration(client, migration);
      appliedVersions.push(migration.version);
      appliedSet.add(migration.version);
    }

    return {
      appliedVersions,
      skippedVersions,
      currentVersions: Array.from(appliedSet).sort((a, b) => a - b),
    };
  } catch (err) {
    brokenConnection = true;
    throw err;
  } finally {
    if (locked && !brokenConnection) {
      try {
        await client.query('SELECT pg_advisory_unlock($1)', [POSTGRES_MIGRATION_LOCK_KEY]);
      } catch {
        brokenConnection = true;
      }
    }
    client.release(brokenConnection);
  }
}
