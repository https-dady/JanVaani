import Redis from 'ioredis';
import { env } from './env.js';
import { logger } from './logger.js';

class InMemoryRedisFallback {
  constructor() {
    this.store = new Map();
    this.ttls = new Map();
  }

  _purgeExpired(key) {
    const exp = this.ttls.get(key);
    if (exp && Date.now() > exp) {
      this.store.delete(key);
      this.ttls.delete(key);
      return true;
    }
    return false;
  }

  async get(key) {
    this._purgeExpired(key);
    return this.store.has(key) ? this.store.get(key) : null;
  }

  async set(key, value, ...args) {
    this.store.set(key, String(value));
    if (args[0] === 'EX' && typeof args[1] === 'number') {
      this.ttls.set(key, Date.now() + args[1] * 1000);
    } else if (args[0] === 'PX' && typeof args[1] === 'number') {
      this.ttls.set(key, Date.now() + args[1]);
    } else {
      this.ttls.delete(key);
    }
    return 'OK';
  }

  async del(...keys) {
    let count = 0;
    for (const k of keys) {
      if (this.store.delete(k)) count += 1;
      this.ttls.delete(k);
    }
    return count;
  }

  async incr(key) {
    this._purgeExpired(key);
    const next = Number.parseInt(this.store.get(key) || '0', 10) + 1;
    this.store.set(key, String(next));
    return next;
  }

  async expire(key, seconds) {
    if (!this.store.has(key)) return 0;
    this.ttls.set(key, Date.now() + seconds * 1000);
    return 1;
  }

  async ttl(key) {
    this._purgeExpired(key);
    if (!this.store.has(key)) return -2;
    const exp = this.ttls.get(key);
    if (!exp) return -1;
    return Math.max(0, Math.ceil((exp - Date.now()) / 1000));
  }

  async keys(pattern) {
    const regex = new RegExp('^' + pattern.replace(/\*/g, '.*') + '$');
    const result = [];
    for (const key of this.store.keys()) {
      this._purgeExpired(key);
      if (this.store.has(key) && regex.test(key)) result.push(key);
    }
    return result;
  }

  async quit() {
    this.store.clear();
    this.ttls.clear();
    return 'OK';
  }
}

let redisClient = null;
let isMemoryFallback = false;

export async function initRedis() {
  if (redisClient) return redisClient;

  if (!env.redisUrl || env.nodeEnv === 'test') {
    isMemoryFallback = true;
    redisClient = new InMemoryRedisFallback();
    if (env.nodeEnv !== 'test') {
      logger.warn('REDIS_URL not configured; using in-process cache/rate-limit fallback (not shared across multiple Node instances)');
    }
    return redisClient;
  }

  const client = new Redis(env.redisUrl, {
    maxRetriesPerRequest: 3,
    lazyConnect: true,
    retryStrategy: (times) => (times > 3 ? null : Math.min(times * 200, 1500))
  });

  try {
    await client.connect();
    await client.ping();
    redisClient = client;
    isMemoryFallback = false;
    logger.info('Connected to Redis');
  } catch (err) {
    logger.warn('Redis unavailable, falling back to in-memory store', { error: err.message });
    await client.quit().catch(() => {});
    isMemoryFallback = true;
    redisClient = new InMemoryRedisFallback();
  }

  return redisClient;
}

export function getRedis() {
  if (!redisClient) {
    isMemoryFallback = true;
    redisClient = new InMemoryRedisFallback();
  }
  return redisClient;
}

export function isUsingRedisFallback() {
  return isMemoryFallback;
}

export async function closeRedis() {
  if (redisClient) {
    await redisClient.quit().catch(() => {});
    redisClient = null;
  }
}
