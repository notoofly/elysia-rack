import type { Rack } from "./types/index.ts";

interface MemoryEntry {
  record?: Rack.CrudIdempotencyRecord;
  expiresAt: number;
}

/**
 * In-memory idempotency store with lazy expiry.
 *
 * Pending inserts and live records share one hard limit. Reserve before
 * creating a row so a full store cannot leave an untracked insert behind.
 */
export function createMemoryIdempotencyStore(
  maxEntries = 1000,
  maxEntriesPerScope = Math.min(100, maxEntries),
): Rack.CrudIdempotencyStore {
  if (!Number.isSafeInteger(maxEntries) || maxEntries < 1 ||
      !Number.isSafeInteger(maxEntriesPerScope) || maxEntriesPerScope < 1) {
    throw new RangeError("Idempotency capacities must be positive safe integers");
  }
  const entries = new Map<string, MemoryEntry>();

  function callerScope(key: string): string | undefined {
    if (!key.startsWith("rack-v2/")) return undefined;
    try {
      const tuple: unknown = JSON.parse(decodeURIComponent(key.slice(8)));
      if (!Array.isArray(tuple) || typeof tuple[0] !== "string" ||
          typeof tuple[1] !== "string") return undefined;
      return JSON.stringify([tuple[0], tuple[1]]);
    } catch {
      return undefined;
    }
  }

  function liveEntry(key: string, now: number) {
    const entry = entries.get(key);
    if (entry && now >= entry.expiresAt) {
      entries.delete(key);
      return undefined;
    }
    return entry;
  }

  function hasRoom(now: number, key: string) {
    for (const [key, entry] of entries) {
      if (now >= entry.expiresAt) entries.delete(key);
    }
    if (entries.size >= maxEntries) return false;
    const scope = callerScope(key);
    if (scope === undefined) return true;
    let used = 0;
    for (const existingKey of entries.keys()) {
      if (callerScope(existingKey) === scope && ++used >= maxEntriesPerScope)
        return false;
    }
    return true;
  }

  return {
    get(key) {
      return liveEntry(key, Date.now())?.record;
    },

    tryReserve(key) {
      const now = Date.now();
      if (liveEntry(key, now) || !hasRoom(now, key)) return undefined;
      const reservation = { expiresAt: Infinity };
      entries.set(key, reservation);
      return () => {
        if (entries.get(key) === reservation) entries.delete(key);
      };
    },

    set(key, record, ttlSeconds = 86400) {
      const now = Date.now();
      if (!entries.has(key) && !hasRoom(now, key)) {
        throw new RangeError("Idempotency store is full");
      }
      entries.set(key, {
        record,
        expiresAt: now + ttlSeconds * 1000,
      });
    },
  };
}
