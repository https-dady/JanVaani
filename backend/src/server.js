import http from 'http';
import { createApp } from './app.js';
import { connectDB, disconnectDB } from './config/db.js';
import { env, validateProductionConfig } from './config/env.js';
import { logger } from './config/logger.js';
import { closeRedis, initRedis } from './config/redis.js';
import { startBackgroundWorkers, stopBackgroundWorkers } from './services/escalationService.js';
import { initSocketIO } from './sockets/index.js';
import { bootstrapSuperAdmin } from './scripts/bootstrapSuperAdmin.js';

async function main() {
  validateProductionConfig();
  await connectDB();
  await initRedis();
  await bootstrapSuperAdmin();

  const app = createApp();
  const server = http.createServer(app);
  initSocketIO(server);
  startBackgroundWorkers();

  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;
  server.listen({ port: env.port, backlog: 2048 }, () => {
    logger.info(`JanVaani API listening on port ${env.port}`);
  });

  const shutdown = async (signal) => {
    logger.info(`Received ${signal}, shutting down gracefully...`);
    stopBackgroundWorkers();
    server.close(async () => {
      await closeRedis();
      await disconnectDB();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.error('Fatal startup error', { error: err.message, stack: err.stack });
  process.exit(1);
});
