import { getRedis } from '../config/redis.js';
import { env } from '../config/env.js';
import { TooManyRequestsError } from '../utils/errors.js';

export function createRateLimiter({
  prefix = 'api',
  windowSeconds = 60,
  maxRequests = 120,
  keyGenerator = (req) => req.ip || 'unknown'
}) {
  return async (req, res, next) => {
    if (env.nodeEnv === 'test' && process.env.ENABLE_TEST_RATE_LIMIT !== 'true') {
      return next();
    }

    try {
      const redis = getRedis();
      const key = `rl:${prefix}:${keyGenerator(req)}`;
      const count = await redis.incr(key);
      if (count === 1) {
        await redis.expire(key, windowSeconds);
      }

      const ttl = await redis.ttl(key);
      res.setHeader('X-RateLimit-Limit', String(maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, maxRequests - count)));
      if (ttl > 0) {
        res.setHeader('X-RateLimit-Reset', String(ttl));
      }

      if (count > maxRequests) {
        return next(
          new TooManyRequestsError('Rate limit exceeded. Please slow down and try again.', {
            retryAfterSeconds: Math.max(ttl, 1)
          })
        );
      }

      return next();
    } catch (err) {
      return next(err);
    }
  };
}
