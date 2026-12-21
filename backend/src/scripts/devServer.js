import http from 'http';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../app.js';
import { connectDB, disconnectDB } from '../config/db.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { closeRedis, initRedis } from '../config/redis.js';
import { startBackgroundWorkers, stopBackgroundWorkers } from '../services/escalationService.js';
import { initSocketIO } from '../sockets/index.js';
import { runSeed } from './seed.js';

async function startLocalStack() {
  const mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  await connectDB(uri);
  await initRedis();
  await runSeed();

  const app = createApp();
  const server = http.createServer(app);
  initSocketIO(server);
  startBackgroundWorkers();

  await new Promise((resolve) => server.listen(env.port, '127.0.0.1', resolve));
  logger.info(`JanVaani Local Dev Server running at http://127.0.0.1:${env.port}`, { mongoUri: uri });

  const shutdown = async (sig) => {
    logger.info(`Stopping local dev server (${sig})...`);
    stopBackgroundWorkers();
    server.close(async () => {
      await closeRedis();
      await disconnectDB();
      await mongod.stop();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startLocalStack().catch((err) => {
  logger.error('Failed to start local stack', { error: err.message, stack: err.stack });
  process.exit(1);
});
