// KvPort over @forge/kvs (scope storage:app).
import { kvs } from '@forge/kvs';
import type { KvPort } from '../core/ports';

export const forgeKv: KvPort = {
  async get<T>(key: string): Promise<T | undefined> {
    const value = await kvs.get<T>(key);
    return value === undefined || value === null ? undefined : value;
  },
  async set<T>(key: string, value: T): Promise<void> {
    await kvs.set(key, value);
  },
  async setIfAbsent<T>(key: string, value: T): Promise<boolean> {
    try {
      await kvs.set(key, value, { keyPolicy: 'FAIL_IF_EXISTS' });
      return true;
    } catch (e) {
      // The error code for an existing key is not documented; decide from the store itself.
      if ((await kvs.get(key)) !== undefined) return false;
      throw e;
    }
  },
  async delete(key: string): Promise<void> {
    await kvs.delete(key);
  },
};
