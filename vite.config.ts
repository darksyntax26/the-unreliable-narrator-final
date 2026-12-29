import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { config, isGeminiConfigured } from './server/config.js';
import { setAccountRepository } from './server/auth/accountStore.js';
import { createGracefulShutdown } from './server/lifecycle/gracefulShutdown.js';
import { setProfileRepository } from './server/game/profileStore.js';
import { setSessionRepository } from './server/game/sessionStore.js';
import { setRoomRepository } from './server/repositories/roomRepository.js';
import { setSocialRepository } from './server/repositories/socialRepository.js';
import { resolveLegacyJsonPath } from './server/repositories/createProfileRepository.js';
import { createRepositoriesAsync } from './server/repositories/createRepositories.js';
import { migrateJsonProfilesToSqlite } from './server/repositories/migrateJsonToSqlite.js';
import { SqliteProfileRepository } from './server/repositories/sqliteProfileRepository.js';
import { gameRouter } from './server/routes/gameRoutes.js';

async function bootstrap() {
  const repositories = await createRepositoriesAsync();
  setProfileRepository(repositories.profileRepo);
  setSessionRepository(repositories.sessionRepo);
  setAccountRepository(repositories.accountRepo);
  setRoomRepository(repositories.roomRepo);
  setSocialRepository(repositories.socialRepo);

  if (repositories.profileRepo instanceof SqliteProfileRepository) {
    const migration = await migrateJsonProfilesToSqlite(
      resolveLegacyJsonPath(),
      repositories.profileRepo,
    );
    if (migration.profilesMigrated > 0) {
      console.log(
        `[db] Migrated ${migration.profilesMigrated} profile(s) from legacy profiles.json into SQLite (source file preserved read-only).`,
      );
    }
  }

  const app = express();

  app.disable('x-powered-by');
  if (config.nodeEnv === 'production') {
    app.set('trust proxy', 1);
  }
  app.use(express.json({ limit: '64kb' }));

  // Security headers suited for standalone HTTPS deployment (e.g. Cloud Run) & iframe preview
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=(), payment=()');
    if (
      config.nodeEnv === 'production' &&
      (req.secure || req.headers['x-forwarded-proto'] === 'https')
    ) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  app.use('/api', gameRouter);

  // Explicit JSON 404 for unknown API paths
  app.use('/api/*', (_req, res) => {
    res.status(404).json({
      error: 'NOT_FOUND',
      message: 'API endpoint not found.',
    });
  });

  const distPath = path.resolve(process.cwd(), 'dist');

  if (config.nodeEnv === 'production' && fs.existsSync(distPath)) {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: ['the-unreliable-narrator-final.onrender.com', '.onrender.com'],
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.use((err: Error & { status?: number; statusCode?: number; type?: string }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err instanceof SyntaxError && (err.status === 400 || err.statusCode === 400) && 'body' in err) {
      res.status(400).json({
        error: 'INVALID_JSON',
        message: 'Malformed JSON request body.',
      });
      return;
    }
    if (err.type === 'entity.too.large' || err.status === 413 || err.statusCode === 413) {
      res.status(413).json({
        error: 'PAYLOAD_TOO_LARGE',
        message: 'Request body exceeds the allowed size limit.',
      });
      return;
    }
    console.error('[server error]', err.message);
    res.status(500).json({
      error: 'INTERNAL_ERROR',
      message: 'An unexpected server error occurred.',
    });
  });

  const server = app.listen(config.port, '0.0.0.0', () => {
    console.log(
      `The Unreliable Narrator server running on http://localhost:${config.port} (mode=${config.nodeEnv}, db=${repositories.provider}, sessions=${repositories.sessionRepo.provider}, gemini=${isGeminiConfigured() ? config.geminiModel : 'fallback'})`,
    );
  });

  const shutdown = createGracefulShutdown({
    server,
    onCleanup: async () => {
      await repositories.close();
    },
    timeoutMs: 8000,
  });
  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

bootstrap().catch((err) => {
  console.error('Fatal server startup failure:', err);
  process.exit(1);
});
