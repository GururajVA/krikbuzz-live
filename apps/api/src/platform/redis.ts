import { Redis } from 'ioredis';
import type { Logger } from 'pino';

type RedisRole = 'api' | 'producer' | 'worker' | 'subscriber' | 'relay' | 'quota';

export function createRedisConnection(url: string, role: RedisRole, logger: Logger): Redis {
  const connection = new Redis(url, {
    lazyConnect: true,
    connectTimeout: 4_000,
    maxRetriesPerRequest: role === 'worker' ? null : 1,
    retryStrategy: (attempt) => Math.min(attempt * 250, 5_000),
    ...(role === 'worker' ? {} : { commandTimeout: 4_000 }),
    ...(role === 'subscriber' || role === 'relay'
      ? { enableOfflineQueue: false, commandTimeout: 1_000 }
      : {}),
    ...(role === 'subscriber' ? { autoResubscribe: false } : {}),
    ...(role === 'quota'
      ? { enableOfflineQueue: false, autoResendUnfulfilledCommands: false }
      : {}),
  });

  connection.on('error', () => logger.warn({ redisRole: role }, 'Redis connection error'));
  connection.on('ready', () => logger.info({ redisRole: role }, 'Redis connection ready'));
  return connection;
}

export async function closeRedisConnection(connection: Redis): Promise<void> {
  if (connection.status !== 'ready') {
    connection.disconnect();
    return;
  }

  try {
    await connection.quit();
  } finally {
    connection.disconnect();
  }
}
