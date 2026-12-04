// KVS lock (SHARED.md section 5): FAIL_IF_EXISTS plus an expiry stored in the value, because expired KVS
// entries can linger for up to 48 h. A lock past its expiresAt is deleted and taken once more.
import type { Clock, KvPort } from '../core/ports';

export interface LockValue {
  owner: string;
  expiresAt: number;
}

export type LockOutcome<T> = { acquired: true; value: T } | { acquired: false; heldUntil: number | null };

let counter = 0;
/** Owner token: unique per call within this runtime, never written anywhere but the lock value. */
function ownerToken(clock: Clock): string {
  counter += 1;
  return `${clock.now().toString(36)}-${counter.toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`;
}

export async function acquireLock(kv: KvPort, clock: Clock, key: string, ttlMs: number): Promise<{ owner: string } | { heldUntil: number | null }> {
  const owner = ownerToken(clock);
  const value: LockValue = { owner, expiresAt: clock.now() + ttlMs };
  if (await kv.setIfAbsent(key, value)) return { owner };
  const held = await kv.get<LockValue>(key);
  if (held && typeof held.expiresAt === 'number' && held.expiresAt > clock.now()) return { heldUntil: held.expiresAt };
  // Expired (or unreadable): remove it and try exactly once more.
  await kv.delete(key);
  const retry: LockValue = { owner, expiresAt: clock.now() + ttlMs };
  if (await kv.setIfAbsent(key, retry)) return { owner };
  const again = await kv.get<LockValue>(key);
  return { heldUntil: again?.expiresAt ?? null };
}

export async function releaseLock(kv: KvPort, key: string, owner: string): Promise<void> {
  const held = await kv.get<LockValue>(key);
  if (held && held.owner === owner) await kv.delete(key);
}

/** Run `fn` holding `key`; the lock is released in `finally`. */
export async function withLock<T>(kv: KvPort, clock: Clock, key: string, ttlMs: number, fn: () => Promise<T>): Promise<LockOutcome<T>> {
  const got = await acquireLock(kv, clock, key, ttlMs);
  if (!('owner' in got)) return { acquired: false, heldUntil: got.heldUntil };
  try {
    return { acquired: true, value: await fn() };
  } finally {
    await releaseLock(kv, key, got.owner);
  }
}
