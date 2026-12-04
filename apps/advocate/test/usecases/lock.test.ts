import { describe, expect, it } from 'vitest';
import { acquireLock, releaseLock, withLock } from '../../src/usecases/lock';
import { FakeClock, FakeKv } from '../support/fakes';

describe('KVS lock (SHARED.md section 5)', () => {
  it('acquires a free key and refuses a held one', async () => {
    const kv = new FakeKv();
    const clock = new FakeClock();
    const a = await acquireLock(kv, clock, 'lock:x', 1000);
    expect('owner' in a).toBe(true);
    const b = await acquireLock(kv, clock, 'lock:x', 1000);
    expect(b).toEqual({ heldUntil: clock.now() + 1000 });
  });

  it('takes over an expired lock even though the KVS entry lingers', async () => {
    const kv = new FakeKv();
    const clock = new FakeClock();
    await acquireLock(kv, clock, 'lock:x', 1000);
    clock.advance(1001);
    expect('owner' in (await acquireLock(kv, clock, 'lock:x', 1000))).toBe(true);
  });

  it('only the owner releases', async () => {
    const kv = new FakeKv();
    const clock = new FakeClock();
    const a = await acquireLock(kv, clock, 'lock:x', 1000);
    await releaseLock(kv, 'lock:x', 'someone-else');
    expect(await kv.get('lock:x')).toBeDefined();
    await releaseLock(kv, 'lock:x', (a as { owner: string }).owner);
    expect(await kv.get('lock:x')).toBeUndefined();
  });

  it('withLock releases in finally, also when fn throws', async () => {
    const kv = new FakeKv();
    const clock = new FakeClock();
    await expect(withLock(kv, clock, 'lock:x', 1000, async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    expect(await kv.get('lock:x')).toBeUndefined();
    expect(await withLock(kv, clock, 'lock:x', 1000, async () => 7)).toEqual({ acquired: true, value: 7 });
  });
});
