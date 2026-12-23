import Redis from 'ioredis';
import { config } from '../config.js';
import { logger } from './logger.js';

/** Redis cache that silently falls back to the database when Redis is down. */
export function createCache(url = config.redisUrl) {
  const redis = new Redis(url, {
    enableOfflineQueue: false, maxRetriesPerRequest: 1, commandTimeout: 500,
    retryStrategy: (n) => Math.min(n * 500, 5000),
  });
  redis.on('error', (e) => logger.debug({ err: e.message }, 'redis error'));
  const key = (tenantId, name) => `t:${tenantId}:${name}`;
  const stale = new Set(); // keys whose delete failed; never serve them
  return {
    redis,
    async remember(tenantId, name, ttl, load) {
      const k = key(tenantId, name);
      const started = process.hrtime.bigint();
      const ms = () => Number(process.hrtime.bigint() - started) / 1e6;
      try {
        if (stale.has(k)) { await redis.del(k); stale.delete(k); }
        const hit = await redis.get(k);
        if (hit) return { value: JSON.parse(hit), hit: true, ms: ms() };
      } catch { /* fall back to MongoDB */ }
      const value = await load();
      redis.set(k, JSON.stringify(value), 'EX', ttl).catch(() => {});
      return { value, hit: false, ms: ms() };
    },
    async invalidate(tenantId, name) {
      const k = key(tenantId, name);
      try { await redis.del(k); } catch { stale.add(k); }
    },
    close: () => redis.disconnect(),
  };
}
