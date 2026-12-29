import { config, type DbProvider } from '../config.js';
import { JsonProfileRepository } from '../game/jsonProfileRepository.js';
import type { AccountRepository } from './accountRepository.js';
import { resolveDefaultSqlitePath, resolveLegacyJsonPath } from './createProfileRepository.js';
import { InMemoryAccountRepository } from './inMemoryAccountRepository.js';
import { InMemorySessionRepository } from './inMemorySessionRepository.js';
import { PostgresAccountRepository } from './postgresAccountRepository.js';
import {
  createPostgresPool,
  isPooledNeonConnectionUrl,
  type PgPoolLike,
} from './postgresClient.js';
import { runPostgresMigrations } from './postgresMigrations.js';
import { PostgresProfileRepository } from './postgresProfileRepository.js';
import { PostgresRoomRepository } from './postgresRoomRepository.js';
import { PostgresSessionRepository } from './postgresSessionRepository.js';
import {
  InMemoryRoomRepository,
  SqliteRoomRepository,
  type RoomRepository,
} from './roomRepository.js';
import { InMemorySocialRepository } from './inMemorySocialRepository.js';
import { PostgresSocialRepository } from './postgresSocialRepository.js';
import type { SocialRepository } from './socialRepository.js';
import { SqliteSocialRepository } from './sqliteSocialRepository.js';
import type { SessionRepository } from './sessionRepository.js';
import { SqliteAccountRepository } from './sqliteAccountRepository.js';
import { openSqliteDatabase } from './sqliteClient.js';
import { SqliteProfileRepository } from './sqliteProfileRepository.js';
import { SqliteSessionRepository } from './sqliteSessionRepository.js';
import type { ManagedProfileRepository } from './types.js';

export interface RepositoryBundle {
  readonly provider: DbProvider;
  readonly profileRepo: ManagedProfileRepository;
  readonly sessionRepo: SessionRepository;
  readonly accountRepo: AccountRepository;
  readonly roomRepo: RoomRepository;
  readonly socialRepo: SocialRepository;
  close(): void | Promise<void>;
}

export interface CreateRepositoriesOptions {
  provider?: DbProvider;
  sqlitePath?: string;
  jsonPath?: string;
  databaseUrl?: string;
  directDatabaseUrl?: string;
  maxProfiles?: number;
  maxSessions?: number;
  skipMigrations?: boolean;
  postgresPool?: PgPoolLike;
}

/**
 * Synchronous factory retained for SQLite and JSON local/test workflows.
 * Throws explicitly for `DB_PROVIDER=postgres` so callers never silently fall back.
 */
export function createRepositories(options?: {
  provider?: DbProvider;
  sqlitePath?: string;
  jsonPath?: string;
  maxProfiles?: number;
  maxSessions?: number;
}): RepositoryBundle {
  const provider = options?.provider ?? config.dbProvider;
  const maxProfiles = options?.maxProfiles ?? config.maxProfiles;
  const maxSessions = options?.maxSessions ?? config.maxSessions;

  if (provider === 'postgres') {
    throw new Error(
      'DB_PROVIDER=postgres requires async initialization. Call createRepositoriesAsync() instead of createRepositories().',
    );
  }

  if (provider === 'json') {
    const jsonRepo = new JsonProfileRepository(options?.jsonPath ?? resolveLegacyJsonPath(), maxProfiles);
    const profileRepo: ManagedProfileRepository = Object.assign(jsonRepo, {
      provider: 'json' as const,
    });
    const sessionRepo = new InMemorySessionRepository(maxSessions);
    const accountRepo = new InMemoryAccountRepository(profileRepo, sessionRepo);
    const roomRepo = new InMemoryRoomRepository();
    const socialRepo = new InMemorySocialRepository();
    jsonRepo.setProtectedTokenHashProvider(() => accountRepo.getProtectedOwnerTokenHashes());
    return {
      provider: 'json',
      profileRepo,
      sessionRepo,
      accountRepo,
      roomRepo,
      socialRepo,
      close() {
        // nothing to close
      },
    };
  }

  const dbPath = options?.sqlitePath ?? resolveDefaultSqlitePath();
  const sharedDb = openSqliteDatabase(dbPath);
  const profileRepo = new SqliteProfileRepository(dbPath, maxProfiles, sharedDb);
  const sessionRepo = new SqliteSessionRepository({ dbPath, db: sharedDb, maxSessions });
  const accountRepo = new SqliteAccountRepository(sharedDb, profileRepo);
  const roomRepo = new SqliteRoomRepository(sharedDb);
  const socialRepo = new SqliteSocialRepository(sharedDb);
  let closed = false;

  return {
    provider: 'sqlite',
    profileRepo,
    sessionRepo,
    accountRepo,
    roomRepo,
    socialRepo,
    close() {
      if (closed) return;
      closed = true;
      sharedDb.close();
    },
  };
}

/**
 * Async repository factory supporting `sqlite`, `json`, and production `postgres`.
 * Under PostgreSQL, runs advisory-locked versioned migrations (`v1`–`v5`) and shares
 * one pool across all four repositories. Never silently falls back to SQLite or memory.
 */
export async function createRepositoriesAsync(
  options?: CreateRepositoriesOptions,
): Promise<RepositoryBundle> {
  const provider = options?.provider ?? config.dbProvider;
  if (provider !== 'postgres') {
    return createRepositories(options);
  }

  const maxProfiles = options?.maxProfiles ?? config.maxProfiles;
  const maxSessions = options?.maxSessions ?? config.maxSessions;
  const ownsPool = !options?.postgresPool;
  const pool =
    options?.postgresPool ??
    (await createPostgresPool({
      connectionString: options?.databaseUrl,
    }));

  try {
    if (!options?.skipMigrations) {
      const runtimeUrl = (options?.databaseUrl ?? config.databaseUrl).trim();
      const directUrl = (options?.directDatabaseUrl ?? config.directDatabaseUrl).trim();
      let migrationResult;

      if (!options?.postgresPool && directUrl) {
        // Use Neon's direct (non-pooled) endpoint for session-level advisory-locked DDL migrations.
        const migrationPool = await createPostgresPool({
          connectionString: directUrl,
          max: 1,
          envLabel: 'DIRECT_DATABASE_URL',
        });
        try {
          migrationResult = await runPostgresMigrations(migrationPool);
        } finally {
          await migrationPool.end();
        }
      } else {
        if (!options?.postgresPool && runtimeUrl && isPooledNeonConnectionUrl(runtimeUrl)) {
          console.warn(
            '[postgres] Pooled connection URL detected without DIRECT_DATABASE_URL. Set DIRECT_DATABASE_URL for safest session-level advisory-locked migrations.',
          );
        }
        migrationResult = await runPostgresMigrations(pool);
      }

      if (migrationResult.appliedVersions.length > 0) {
        console.log(
          `[postgres] Applied schema migration(s): ${migrationResult.appliedVersions.join(', ')}`,
        );
      }
    }

    const profileRepo = new PostgresProfileRepository(pool, maxProfiles, false);
    const sessionRepo = new PostgresSessionRepository(pool, maxSessions, false);
    const accountRepo = new PostgresAccountRepository(pool, profileRepo);
    const roomRepo = new PostgresRoomRepository(pool);
    const socialRepo = new PostgresSocialRepository(pool);
    let closed = false;

    return {
      provider: 'postgres',
      profileRepo,
      sessionRepo,
      accountRepo,
      roomRepo,
      socialRepo,
      async close() {
        if (closed) return;
        closed = true;
        if (ownsPool) {
          await pool.end();
        }
      },
    };
  } catch (err) {
    if (ownsPool) {
      try {
        await pool.end();
      } catch {
        // ignore close failure during startup rollback
      }
    }
    throw err;
  }
}
