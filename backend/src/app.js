import compression from 'compression';
import cors from 'cors';
import express from 'express';
import fs from 'fs';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env.js';
import { createRateLimiter } from './middleware/rateLimit.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import authRoutes from './routes/authRoutes.js';
import issueRoutes from './routes/issueRoutes.js';
import authorityRoutes from './routes/authorityRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import moderationRoutes from './routes/moderationRoutes.js';
import { analyticsRouter, notificationRouter } from './routes/sharedRoutes.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  fs.mkdirSync(env.uploadDir, { recursive: true });

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' }
    })
  );
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          callback(null, true);
          return;
        }
        if (env.corsOrigins.includes('*') || env.corsOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        if (env.nodeEnv !== 'production' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true
    })
  );
  app.use(compression());
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  if (env.nodeEnv !== 'test') {
    app.use(morgan('combined'));
  }

  app.use('/uploads', express.static(env.uploadDir));

  app.get('/health', (_req, res) => {
    res.json({
      success: true,
      service: 'janvaani-backend',
      environment: env.nodeEnv,
      timestamp: new Date().toISOString()
    });
  });

  const apiLimiter = createRateLimiter({
    prefix: 'global',
    windowSeconds: 60,
    maxRequests: 240
  });

  app.use('/api/v1', apiLimiter);
  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/issues', issueRoutes);
  app.use('/api/v1/authority', authorityRoutes);
  app.use('/api/v1/admin', adminRoutes);
  app.use('/api/v1/moderation', moderationRoutes);
  app.use('/api/v1/notifications', notificationRouter);
  app.use('/api/v1/analytics', analyticsRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
