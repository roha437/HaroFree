import crypto from 'node:crypto';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface RateLimiter {
  check(key: string): RateLimitResult;
}

/**
 * In-memory sliding-window rate limiter keyed by client IP.
 * Keeps map size bounded by pruning expired entries automatically.
 */
export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  maxKeys?: number;
}): RateLimiter {
  const { windowMs, maxRequests, maxKeys = 500 } = options;
  const buckets = new Map<string, number[]>();

  const prune = (now: number) => {
    for (const [key, timestamps] of buckets.entries()) {
      const fresh = timestamps.filter((t) => now - t < windowMs);
      if (fresh.length === 0) {
        buckets.delete(key);
      } else {
        buckets.set(key, fresh);
      }
    }
  };

  return {
    check(key: string): RateLimitResult {
      const now = Date.now();
      if (buckets.size > maxKeys) {
        prune(now);
      }

      const existing = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
      if (existing.length >= maxRequests) {
        const oldest = existing[0] ?? now;
        const retryAfterMs = Math.max(1000, windowMs - (now - oldest));
        buckets.set(key, existing);
        return {
          allowed: false,
          remaining: 0,
          retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
        };
      }

      existing.push(now);
      buckets.set(key, existing);
      return {
        allowed: true,
        remaining: Math.max(0, maxRequests - existing.length),
        retryAfterSeconds: 0,
      };
    },
  };
}

/**
 * Short-lived response cache keyed strictly by SHA-256 hash of input text.
 * Never stores raw client message text in cache keys.
 */
export function createResponseCache<T>(options: {
  ttlMs: number;
  maxEntries?: number;
}) {
  const { ttlMs, maxEntries = 50 } = options;
  const store = new Map<string, { value: T; expiresAt: number }>();

  const hashKey = (input: string) =>
    crypto.createHash('sha256').update(input).digest('hex');

  return {
    hashKey,
    get(key: string): T | null {
      const entry = store.get(key);
      if (!entry) return null;
      if (Date.now() > entry.expiresAt) {
        store.delete(key);
        return null;
      }
      return entry.value;
    },
    set(key: string, value: T): void {
      if (store.size >= maxEntries) {
        const oldestKey = store.keys().next().value;
        if (oldestKey !== undefined) {
          store.delete(oldestKey);
        }
      }
      store.set(key, { value, expiresAt: Date.now() + ttlMs });
    },
  };
}
