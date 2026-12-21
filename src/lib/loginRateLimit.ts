const WINDOW_MS = 15 * 60 * 1000;
const MAX_PER_PAIR = 10;
const MAX_PER_ADDRESS = 40;

type Bucket = { count: number; startedAt: number };
const attempts = new Map<string, Bucket>();

function bump(key: string, now: number): Bucket {
  const existing = attempts.get(key);
  if (!existing || now - existing.startedAt >= WINDOW_MS) {
    const fresh = { count: 1, startedAt: now };
    attempts.set(key, fresh);
    return fresh;
  }
  existing.count += 1;
  return existing;
}

export function getLoginRateLimit(username: string, address: string): number {
  const now = Date.now();
  const pair = attempts.get(`login:${address}:${username}`);
  const ip = attempts.get(`address:${address}`);
  const bucket = pair && pair.count >= MAX_PER_PAIR ? pair : ip && ip.count >= MAX_PER_ADDRESS ? ip : null;
  return bucket ? Math.max(1, Math.ceil((WINDOW_MS - (now - bucket.startedAt)) / 1000)) : 0;
}

export function recordFailedLogin(username: string, address: string): void {
  const now = Date.now();
  bump(`login:${address}:${username}`, now);
  bump(`address:${address}`, now);
  // Prevent stale keys from accumulating indefinitely in a long-lived process.
  if (attempts.size > 5000) {
    for (const [key, bucket] of attempts) if (now - bucket.startedAt >= WINDOW_MS) attempts.delete(key);
  }
}

export function clearFailedLogin(username: string, address: string): void {
  attempts.delete(`login:${address}:${username}`);
}
