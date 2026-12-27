import type { JsonValue } from "../json.ts";

export type Awaitable<T> = T | Promise<T>;

export interface CrudIdempotencyRecord {
  status: number;
  /** The stored response envelope (JSON-serializable). */
  body: object;
}

/**
 * Pluggable idempotency store.
 *
 * Keys are already scoped per resource and (when `idempotency.scope` is set)
 * per caller. Treat these versioned keys as opaque strings.
 * Implementations must honor `ttlSeconds` when provided.
 */
export interface CrudIdempotencyStore {
  get(key: string): Awaitable<CrudIdempotencyRecord | undefined>;
  /**
   * Optional admission check after a miss, before the insert. Return a
   * release callback, or undefined to refuse the write with 503. The rack
   * calls release after set or on failure. Keep completed records until expiry.
   */
  tryReserve?(key: string): (() => void) | undefined;
  set(
    key: string,
    record: CrudIdempotencyRecord,
    ttlSeconds?: number,
  ): Awaitable<void>;
}

export interface CrudIdempotencyOptions {
  /**
   * Enable idempotency for POST create.
   *
   * Default: true.
   */
  enabled?: boolean;

  /**
   * Reject POST without an idempotency key.
   *
   * Default: true (idempotency key is mandatory for POST).
   */
  required?: boolean;

  /**
   * Header carrying the client-generated key.
   *
   * Default: 'Idempotency-Key'.
   */
  header?: string;

  /**
   * How long a stored response is replayed, in seconds.
   *
   * Default: 86400 (24h).
   */
  ttl?: number;

  /**
   * Custom store. Defaults to an in-memory store (per rack instance).
   * A shared store persists responses across instances, but get/set alone does
   * not coordinate concurrent creates across instances.
   */
  store?: CrudIdempotencyStore;

  /**
   * Derive a server-trusted caller scope (for example a principal or tenant
   * id) from the request context. A keyed request receives 403 if this
   * callback cannot return a nonempty string.
   *
   * When omitted, keys share one namespace per resource and duplicates
   * receive 409. Only a resolved caller scope enables response replay.
   */
  scope?: (context: {
    request: Request;
    permissions?: readonly string[];
    store?: Record<string, JsonValue>;
  }) => Awaitable<string | undefined>;
}
