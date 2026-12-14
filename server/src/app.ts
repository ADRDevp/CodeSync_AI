import type { HealthResponse } from '@codesync/shared';
import cors from 'cors';
import express, { type Express, type Request, type Response } from 'express';
import helmet from 'helmet';
import { allowedOrigins } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/error.middleware.js';
import { authRateLimiter } from './middleware/rate-limit.middleware.js';
import { authRouter } from './routes/auth.routes.js';
import { roomsRouter } from './routes/rooms.routes.js';
import { AppError } from './utils/errors.js';

export function createApp(): Express {
  const app = express();

  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(
    cors({
      origin: (requestOrigin, callback) => {
        if (!requestOrigin || allowedOrigins.includes(requestOrigin)) {
          callback(null, true);
          return;
        }
        callback(
          new AppError(403, `Origin ${requestOrigin} is not allowed by CORS`, 'CORS_FORBIDDEN'),
        );
      },
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '512kb' }));

  app.get('/api/health', (_req: Request, res: Response<HealthResponse>) => {
    res.json({
      status: 'ok',
      service: 'codesync-server',
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/auth', authRateLimiter, authRouter);
  app.use('/api/rooms', roomsRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
