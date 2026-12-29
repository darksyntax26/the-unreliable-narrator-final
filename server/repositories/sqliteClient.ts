import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Thin SQLite database wrapper built on Node's native `node:sqlite`.
 * Schema uses portable ANSI SQL types (TEXT / INTEGER / PRIMARY KEY / FOREIGN KEY)
 * and parameterized queries to keep the future PostgreSQL adapter straightforward.
 */
export function openSqliteDatabase(dbPath: string): DatabaseSync {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  runSchemaMigrations(db);
  return db;
}

function runSchemaMigrations(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const applied = new Set<number>(
    (db.prepare('SELECT version FROM schema_migrations').all() as Array<{ version: number }>).map(
      (row) => Number(row.version),
    ),
  );

  if (!applied.has(1)) {
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(`
        CREATE TABLE IF NOT EXISTS players (
          token_hash TEXT PRIMARY KEY,
          xp INTEGER NOT NULL DEFAULT 0,
          hint_tokens INTEGER NOT NULL DEFAULT 2,
          scanner_charges INTEGER NOT NULL DEFAULT 1,
          retry_tokens INTEGER NOT NULL DEFAULT 2,
          unlocked_case_ids_json TEXT NOT NULL,
          unlocked_tools_json TEXT NOT NULL,
          achievements_json TEXT NOT NULL,
          first_clear_case_ids_json TEXT NOT NULL,
          first_perfect_case_ids_json TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS case_progress (
          token_hash TEXT NOT NULL,
          case_id TEXT NOT NULL,
          attempts INTEGER NOT NULL DEFAULT 0,
          completed INTEGER NOT NULL DEFAULT 0,
          perfect_cleared INTEGER NOT NULL DEFAULT 0,
          best_score INTEGER NOT NULL DEFAULT 0,
          best_lies_identified INTEGER NOT NULL DEFAULT 0,
          discovered_clues_json TEXT NOT NULL,
          inspected_hotspots_json TEXT NOT NULL,
          visited_locations_json TEXT NOT NULL,
          unlocked_locations_json TEXT NOT NULL,
          solved_puzzles_json TEXT NOT NULL,
          completed_combos_json TEXT NOT NULL,
          rewarded_clues_json TEXT NOT NULL,
          rewarded_puzzles_json TEXT NOT NULL,
          last_played_at TEXT NOT NULL,
          first_cleared_at TEXT,
          PRIMARY KEY (token_hash, case_id),
          FOREIGN KEY (token_hash) REFERENCES players (token_hash) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS claimed_sessions (
          session_id TEXT NOT NULL,
          token_hash TEXT NOT NULL,
          claimed_at TEXT NOT NULL,
          PRIMARY KEY (token_hash, session_id),
          FOREIGN KEY (token_hash) REFERENCES players (token_hash) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_players_updated_at ON players (updated_at);
        CREATE INDEX IF NOT EXISTS idx_claimed_sessions_token ON claimed_sessions (token_hash);
      `);

      db.prepare(
        'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
      ).run(1, 'v3_phase1_initial_profile_schema', new Date().toISOString());
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  if (!applied.has(2)) {
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(`
        CREATE TABLE IF NOT EXISTS sessions (
          session_id_hash TEXT PRIMARY KEY,
          owner_token_hash TEXT NOT NULL,
          case_id TEXT NOT NULL,
          case_number TEXT NOT NULL,
          case_source TEXT NOT NULL DEFAULT 'official',
          phase TEXT NOT NULL,
          ai_mode_used TEXT NOT NULL,
          ai_notice TEXT,
          statements_json TEXT NOT NULL,
          lie_ledger_json TEXT NOT NULL,
          inspected_evidence_json TEXT NOT NULL,
          hints_used INTEGER NOT NULL DEFAULT 0,
          revealed_hints_json TEXT NOT NULL,
          scanner_used INTEGER NOT NULL DEFAULT 0,
          scanner_result_json TEXT,
          retry_used_count INTEGER NOT NULL DEFAULT 0,
          pressured_witness_ids_json TEXT NOT NULL,
          submitted_accusation_json TEXT,
          score_json TEXT,
          reveal_json TEXT,
          reward_grant_json TEXT,
          reward_claimed_at TEXT,
          telemetry_json TEXT NOT NULL,
          last_ask_at INTEGER,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          expires_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS interrogation_turns (
          id TEXT PRIMARY KEY,
          session_id_hash TEXT NOT NULL,
          witness_id TEXT NOT NULL,
          turn_index INTEGER NOT NULL,
          sender TEXT NOT NULL,
          text TEXT NOT NULL,
          timestamp_label TEXT NOT NULL,
          ai_mode TEXT,
          pressured INTEGER NOT NULL DEFAULT 0,
          confronted_evidence_id TEXT,
          confronted_evidence_label TEXT,
          input_modality TEXT NOT NULL DEFAULT 'text',
          created_at TEXT NOT NULL,
          FOREIGN KEY (session_id_hash) REFERENCES sessions (session_id_hash) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_sessions_owner_updated
          ON sessions (owner_token_hash, updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_sessions_expires
          ON sessions (expires_at);
        CREATE INDEX IF NOT EXISTS idx_turns_session_witness_idx
          ON interrogation_turns (session_id_hash, witness_id, turn_index ASC);
      `);

      db.prepare(
        'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
      ).run(2, 'v3_phase2a_durable_sessions', new Date().toISOString());
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  if (!applied.has(3)) {
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(`
        CREATE TABLE IF NOT EXISTS accounts (
          id TEXT PRIMARY KEY,
          owner_token_hash TEXT NOT NULL UNIQUE,
          email TEXT NOT NULL UNIQUE,
          display_name TEXT NOT NULL,
          photo_url TEXT,
          password_hash TEXT,
          role TEXT NOT NULL DEFAULT 'player' CHECK (role IN ('player', 'admin')),
          status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
          email_verified INTEGER NOT NULL DEFAULT 0,
          failed_login_attempts INTEGER NOT NULL DEFAULT 0,
          locked_until TEXT,
          last_login_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          FOREIGN KEY (owner_token_hash) REFERENCES players (token_hash) ON DELETE RESTRICT
        );

        CREATE TABLE IF NOT EXISTS auth_identities (
          provider TEXT NOT NULL,
          provider_subject TEXT NOT NULL,
          account_id TEXT NOT NULL,
          created_at TEXT NOT NULL,
          PRIMARY KEY (provider, provider_subject),
          FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS auth_sessions (
          auth_token_hash TEXT PRIMARY KEY,
          account_id TEXT NOT NULL,
          user_agent_hash TEXT,
          created_at TEXT NOT NULL,
          last_seen_at TEXT NOT NULL,
          expires_at TEXT NOT NULL,
          revoked_at TEXT,
          FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS linked_guests (
          guest_token_hash TEXT PRIMARY KEY,
          account_id TEXT NOT NULL,
          linked_at TEXT NOT NULL,
          summary_json TEXT NOT NULL,
          FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS audit_logs (
          id TEXT PRIMARY KEY,
          actor_account_id TEXT,
          action TEXT NOT NULL,
          target_account_id TEXT,
          metadata_json TEXT NOT NULL,
          created_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_auth_identities_account
          ON auth_identities (account_id);
        CREATE INDEX IF NOT EXISTS idx_auth_sessions_account
          ON auth_sessions (account_id);
        CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires
          ON auth_sessions (expires_at);
        CREATE INDEX IF NOT EXISTS idx_linked_guests_account
          ON linked_guests (account_id);
        CREATE INDEX IF NOT EXISTS idx_audit_logs_created
          ON audit_logs (created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_audit_logs_target
          ON audit_logs (target_account_id);
      `);

      db.prepare(
        'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
      ).run(3, 'v3_phase2b_accounts_identity_rbac', new Date().toISOString());
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  if (!applied.has(4)) {
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(`
        ALTER TABLE accounts ADD COLUMN username TEXT;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_accounts_username
          ON accounts (username)
          WHERE username IS NOT NULL;
      `);

      db.prepare(
        'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
      ).run(4, 'v3_phase2b_account_username', new Date().toISOString());
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  if (!applied.has(5)) {
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(`
        CREATE TABLE IF NOT EXISTS coop_rooms (
          room_code TEXT PRIMARY KEY,
          case_id TEXT NOT NULL,
          case_number TEXT NOT NULL,
          host_token_hash TEXT NOT NULL,
          session_id TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed')),
          version INTEGER NOT NULL DEFAULT 1,
          shared_flags_json TEXT NOT NULL,
          shared_notes TEXT NOT NULL DEFAULT '',
          shared_rationales_json TEXT NOT NULL,
          shared_discoveries_json TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          expires_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS coop_room_members (
          room_code TEXT NOT NULL,
          member_token_hash TEXT NOT NULL,
          display_name TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'investigator' CHECK (role IN ('host', 'investigator')),
          connected INTEGER NOT NULL DEFAULT 1,
          joined_at TEXT NOT NULL,
          last_seen_at TEXT NOT NULL,
          PRIMARY KEY (room_code, member_token_hash),
          FOREIGN KEY (room_code) REFERENCES coop_rooms (room_code) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_coop_rooms_expires
          ON coop_rooms (expires_at);
        CREATE INDEX IF NOT EXISTS idx_coop_room_members_token
          ON coop_room_members (member_token_hash);
      `);

      db.prepare(
        'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
      ).run(5, 'v3_phase7_coop_rooms', new Date().toISOString());
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  if (!applied.has(6)) {
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(`
        CREATE TABLE IF NOT EXISTS coop_room_events (
          event_id INTEGER PRIMARY KEY AUTOINCREMENT,
          room_code TEXT NOT NULL,
          event_type TEXT NOT NULL,
          payload_json TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL,
          FOREIGN KEY (room_code) REFERENCES coop_rooms (room_code) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_coop_room_events_room_id
          ON coop_room_events (room_code, event_id ASC);
      `);

      db.prepare(
        'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
      ).run(6, 'v3_v6_coop_room_events', new Date().toISOString());
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  if (!applied.has(7)) {
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(`
        CREATE TABLE IF NOT EXISTS user_privacy_settings (
          account_id TEXT PRIMARY KEY,
          profile_visibility TEXT NOT NULL DEFAULT 'public' CHECK (profile_visibility IN ('public', 'friends', 'private')),
          show_online_status INTEGER NOT NULL DEFAULT 1,
          show_stats INTEGER NOT NULL DEFAULT 1,
          show_achievements INTEGER NOT NULL DEFAULT 1,
          show_activity INTEGER NOT NULL DEFAULT 1,
          show_leaderboard INTEGER NOT NULL DEFAULT 1,
          allow_friend_requests INTEGER NOT NULL DEFAULT 1,
          notify_friend_requests INTEGER NOT NULL DEFAULT 1,
          notify_private_messages INTEGER NOT NULL DEFAULT 1,
          notify_global_mentions INTEGER NOT NULL DEFAULT 1,
          notify_room_invites INTEGER NOT NULL DEFAULT 1,
          notify_leaderboards INTEGER NOT NULL DEFAULT 1,
          chat_muted_until TEXT,
          chat_mute_reason TEXT,
          last_active_at TEXT,
          updated_at TEXT NOT NULL,
          FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS xp_events (
          id TEXT PRIMARY KEY,
          idempotency_key TEXT NOT NULL UNIQUE,
          owner_token_hash TEXT NOT NULL,
          account_id TEXT,
          case_id TEXT,
          source TEXT NOT NULL,
          xp_amount INTEGER NOT NULL CHECK (xp_amount >= 0),
          score_amount INTEGER NOT NULL DEFAULT 0,
          is_win INTEGER NOT NULL DEFAULT 0,
          day_key TEXT NOT NULL,
          week_key TEXT NOT NULL,
          created_at TEXT NOT NULL,
          FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE SET NULL
        );

        CREATE INDEX IF NOT EXISTS idx_xp_events_day ON xp_events (day_key, xp_amount DESC);
        CREATE INDEX IF NOT EXISTS idx_xp_events_week ON xp_events (week_key, xp_amount DESC);
        CREATE INDEX IF NOT EXISTS idx_xp_events_owner_time ON xp_events (owner_token_hash, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_xp_events_account_day ON xp_events (account_id, day_key);
        CREATE INDEX IF NOT EXISTS idx_xp_events_account_week ON xp_events (account_id, week_key);

        CREATE TABLE IF NOT EXISTS friend_requests (
          id TEXT PRIMARY KEY,
          sender_account_id TEXT NOT NULL,
          recipient_account_id TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected', 'cancelled')),
          created_at TEXT NOT NULL,
          responded_at TEXT,
          CHECK (sender_account_id <> recipient_account_id),
          FOREIGN KEY (sender_account_id) REFERENCES accounts (id) ON DELETE CASCADE,
          FOREIGN KEY (recipient_account_id) REFERENCES accounts (id) ON DELETE CASCADE
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_friend_requests_pending_pair
          ON friend_requests (sender_account_id, recipient_account_id)
          WHERE status = 'pending';
        CREATE INDEX IF NOT EXISTS idx_friend_requests_recipient
          ON friend_requests (recipient_account_id, status, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_friend_requests_sender
          ON friend_requests (sender_account_id, status, created_at DESC);

        CREATE TABLE IF NOT EXISTS friendships (
          account_a_id TEXT NOT NULL,
          account_b_id TEXT NOT NULL,
          created_at TEXT NOT NULL,
          PRIMARY KEY (account_a_id, account_b_id),
          CHECK (account_a_id < account_b_id),
          FOREIGN KEY (account_a_id) REFERENCES accounts (id) ON DELETE CASCADE,
          FOREIGN KEY (account_b_id) REFERENCES accounts (id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_friendships_a ON friendships (account_a_id);
        CREATE INDEX IF NOT EXISTS idx_friendships_b ON friendships (account_b_id);

        CREATE TABLE IF NOT EXISTS user_blocks (
          blocker_account_id TEXT NOT NULL,
          blocked_account_id TEXT NOT NULL,
          reason TEXT,
          created_at TEXT NOT NULL,
          PRIMARY KEY (blocker_account_id, blocked_account_id),
          CHECK (blocker_account_id <> blocked_account_id),
          FOREIGN KEY (blocker_account_id) REFERENCES accounts (id) ON DELETE CASCADE,
          FOREIGN KEY (blocked_account_id) REFERENCES accounts (id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_user_blocks_blocked ON user_blocks (blocked_account_id);

        CREATE TABLE IF NOT EXISTS private_conversations (
          id TEXT PRIMARY KEY,
          participant_a_id TEXT NOT NULL,
          participant_b_id TEXT NOT NULL,
          last_message_at TEXT,
          last_message_preview TEXT NOT NULL DEFAULT '',
          participant_a_last_read_id INTEGER NOT NULL DEFAULT 0,
          participant_b_last_read_id INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          UNIQUE (participant_a_id, participant_b_id),
          CHECK (participant_a_id < participant_b_id),
          FOREIGN KEY (participant_a_id) REFERENCES accounts (id) ON DELETE CASCADE,
          FOREIGN KEY (participant_b_id) REFERENCES accounts (id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_private_conversations_a ON private_conversations (participant_a_id, last_message_at DESC);
        CREATE INDEX IF NOT EXISTS idx_private_conversations_b ON private_conversations (participant_b_id, last_message_at DESC);

        CREATE TABLE IF NOT EXISTS private_messages (
          message_id INTEGER PRIMARY KEY AUTOINCREMENT,
          conversation_id TEXT NOT NULL,
          sender_account_id TEXT NOT NULL,
          body TEXT NOT NULL,
          client_msg_id TEXT,
          created_at TEXT NOT NULL,
          FOREIGN KEY (conversation_id) REFERENCES private_conversations (id) ON DELETE CASCADE,
          FOREIGN KEY (sender_account_id) REFERENCES accounts (id) ON DELETE CASCADE
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_private_messages_client_id
          ON private_messages (conversation_id, sender_account_id, client_msg_id)
          WHERE client_msg_id IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_private_messages_conv_id
          ON private_messages (conversation_id, message_id DESC);

        CREATE TABLE IF NOT EXISTS global_chat_messages (
          message_id INTEGER PRIMARY KEY AUTOINCREMENT,
          sender_account_id TEXT NOT NULL,
          body TEXT NOT NULL,
          deleted_at TEXT,
          deleted_by_account_id TEXT,
          created_at TEXT NOT NULL,
          FOREIGN KEY (sender_account_id) REFERENCES accounts (id) ON DELETE CASCADE,
          FOREIGN KEY (deleted_by_account_id) REFERENCES accounts (id) ON DELETE SET NULL
        );

        CREATE INDEX IF NOT EXISTS idx_global_chat_messages_id
          ON global_chat_messages (message_id DESC);

        CREATE TABLE IF NOT EXISTS global_chat_reads (
          account_id TEXT PRIMARY KEY,
          last_read_message_id INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL,
          FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS coop_room_messages (
          message_id INTEGER PRIMARY KEY AUTOINCREMENT,
          room_code TEXT NOT NULL,
          sender_token_hash TEXT NOT NULL,
          sender_account_id TEXT,
          sender_display_name TEXT NOT NULL,
          sender_username TEXT,
          sender_photo_url TEXT,
          body TEXT NOT NULL,
          created_at TEXT NOT NULL,
          FOREIGN KEY (room_code) REFERENCES coop_rooms (room_code) ON DELETE CASCADE,
          FOREIGN KEY (sender_account_id) REFERENCES accounts (id) ON DELETE SET NULL
        );

        CREATE INDEX IF NOT EXISTS idx_coop_room_messages_room_id
          ON coop_room_messages (room_code, message_id DESC);

        CREATE TABLE IF NOT EXISTS notifications (
          id TEXT PRIMARY KEY,
          recipient_account_id TEXT NOT NULL,
          kind TEXT NOT NULL,
          title TEXT NOT NULL,
          body TEXT NOT NULL,
          actor_account_id TEXT,
          link_hash TEXT,
          dedupe_key TEXT,
          is_read INTEGER NOT NULL DEFAULT 0,
          read_at TEXT,
          created_at TEXT NOT NULL,
          FOREIGN KEY (recipient_account_id) REFERENCES accounts (id) ON DELETE CASCADE,
          FOREIGN KEY (actor_account_id) REFERENCES accounts (id) ON DELETE SET NULL
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_dedupe
          ON notifications (recipient_account_id, dedupe_key)
          WHERE dedupe_key IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_notifications_recipient_unread
          ON notifications (recipient_account_id, is_read, created_at DESC);

        CREATE TABLE IF NOT EXISTS message_reports (
          id TEXT PRIMARY KEY,
          reporter_account_id TEXT NOT NULL,
          target_account_id TEXT,
          surface TEXT NOT NULL CHECK (surface IN ('private', 'global', 'room', 'profile')),
          message_id TEXT,
          conversation_or_room_id TEXT,
          reason TEXT NOT NULL,
          details TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'dismissed', 'actioned')),
          reviewed_by_account_id TEXT,
          reviewed_at TEXT,
          resolution_note TEXT,
          created_at TEXT NOT NULL,
          FOREIGN KEY (reporter_account_id) REFERENCES accounts (id) ON DELETE CASCADE,
          FOREIGN KEY (target_account_id) REFERENCES accounts (id) ON DELETE SET NULL,
          FOREIGN KEY (reviewed_by_account_id) REFERENCES accounts (id) ON DELETE SET NULL
        );

        CREATE INDEX IF NOT EXISTS idx_message_reports_status_created
          ON message_reports (status, created_at DESC);

        CREATE TABLE IF NOT EXISTS activity_events (
          id TEXT PRIMARY KEY,
          account_id TEXT,
          owner_token_hash TEXT NOT NULL,
          kind TEXT NOT NULL,
          summary TEXT NOT NULL,
          case_id TEXT,
          meta_json TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL,
          FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_activity_events_account_time
          ON activity_events (account_id, created_at DESC);
      `);

      db.prepare(
        'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
      ).run(7, 'v4_social_platform', new Date().toISOString());
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }
}
