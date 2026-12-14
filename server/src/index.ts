import http from 'node:http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { prisma } from './lib/prisma.js';
import { connectRedisClients, disconnectRedisClients } from './lib/redis.js';
import { closeSocketServer, initSocketServer } from './realtime/socket.js';
import { yjsRoomManager } from './realtime/yjs-room-manager.js';

const app = createApp();
const httpServer = http.createServer(app);
let isShuttingDown = false;

async function bootstrap(): Promise<void> {
  const { pubClient, subClient } = await connectRedisClients();
  initSocketServer(httpServer, pubClient, subClient);

  await new Promise<void>((resolve) => {
    httpServer.listen(env.PORT, () => {
      console.log(`CodeSync server listening on port ${env.PORT} (${env.NODE_ENV})`);
      resolve();
    });
  });
}

async function shutdown(signal: string): Promise<void> {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;

  console.log(`Received ${signal}, shutting down gracefully...`);

  await closeSocketServer();
  await yjsRoomManager.flushAllAndDestroy();

  if (httpServer.listening) {
    await new Promise<void>((resolve, reject) => {
      httpServer.close((error) => {
        if (error) {
          reject(error);
          return;
        }
        resolve();
      });
    });
  }

  await disconnectRedisClients();
  await prisma.$disconnect();
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void shutdown(signal)
      .then(() => {
        process.exit(0);
      })
      .catch((error: unknown) => {
        console.error('Error during graceful shutdown:', error);
        process.exit(1);
      });
  });
}

void bootstrap().catch((error: unknown) => {
  console.error('Failed to start CodeSync server:', error);
  void shutdown('STARTUP_FAILURE').finally(() => {
    process.exit(1);
  });
});
