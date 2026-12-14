import { Redis } from 'ioredis';
import { env } from '../config/env.js';

let pubClientInstance: Redis | null = null;
let subClientInstance: Redis | null = null;

function attachErrorHandler(client: Redis, label: string): void {
  client.on('error', (error: Error) => {
    console.error(`[Redis:${label}] error:`, error.message);
  });
}

export async function connectRedisClients(): Promise<{ pubClient: Redis; subClient: Redis }> {
  if (pubClientInstance && subClientInstance) {
    return { pubClient: pubClientInstance, subClient: subClientInstance };
  }

  const pubClient = new Redis(env.REDIS_URL, {
    lazyConnect: true,
    maxRetriesPerRequest: null,
  });
  const subClient = pubClient.duplicate({
    lazyConnect: true,
    maxRetriesPerRequest: null,
  });

  attachErrorHandler(pubClient, 'pub');
  attachErrorHandler(subClient, 'sub');

  await Promise.all([pubClient.connect(), subClient.connect()]);

  pubClientInstance = pubClient;
  subClientInstance = subClient;

  return { pubClient, subClient };
}

export async function disconnectRedisClients(): Promise<void> {
  const clients = [pubClientInstance, subClientInstance];
  pubClientInstance = null;
  subClientInstance = null;

  await Promise.all(
    clients.map(async (client) => {
      if (!client) {
        return;
      }
      try {
        await client.quit();
      } catch {
        client.disconnect();
      }
    }),
  );
}
