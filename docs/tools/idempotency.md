# Idempotency

`idempotency` controls replay protection for `POST` create requests. By default, every create must include an `Idempotency-Key` header. When a caller has a server-verified scope, repeating a request with the same key returns the stored status and body with `Idempotent-Replayed: true`.

## When to use it

Use the default configuration when clients retry network requests and you want to prevent duplicate creates. Configure `idempotency.scope` when you need replay for the same verified caller, and configure a shared `store` when multiple application instances must recognize the same keys.

Do not treat the default in-memory store as cross-instance coordination. For durable exactly-once behavior, coordinate the idempotency record and the row creation atomically in your data layer.

## Quick usage

::: code-group

```ts [server.ts]
import { Elysia } from "elysia";
import { rack } from "elysia-rack";
import { db, products } from "./db";

const app = new Elysia().use(
  rack("/catalog/products", {
    model: { drizzle: { db, table: products } },
    idempotency: {
      required: true,
      ttl: 86400,
    },
  }),
);
```

```bash [terminal — create with key]
curl -X POST 'http://localhost:3000/catalog/products' \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: 550e8400-e29b-41d4-a716-446655440000' \
  -d '{"name":"Keyboard"}'
```

:::

## Configuration

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `enabled` | `boolean` | `true` | Tidak | Enables or disables idempotency handling for `POST` create requests. |
| `required` | `boolean` | `true` | Tidak | Rejects `POST` creates when the configured header is absent. Set to `false` to allow creates without a key while still protecting keyed requests. |
| `header` | `string` | `"Idempotency-Key"` | Tidak | Header carrying the client-generated key. |
| `ttl` | `number` | `86400` | Tidak | Replay window in seconds. The default is 24 hours. |
| `store` | `Rack.CrudIdempotencyStore` | in-memory store per rack | Tidak | Custom store implementing `get`, `set`, and optionally `tryReserve`. |
| `scope` | `(context) => string \| undefined \| Promise<...>` | none | Tidak | Derives a server-trusted caller scope from the request context. A keyed request receives `403` if the callback returns a missing or blank value. |

### `scope` callback context

| Field | Type | Meaning |
|---|---|---|
| `request` | `Request` | Incoming request; use it with your verified session lookup. |
| `permissions` | `readonly string[] \| undefined` | Server-trusted permission list for this request, if configured. |
| `store` | `Record<string, JsonValue> \| undefined` | Elysia request store, if present. |

The callback may be synchronous or asynchronous; the rack awaits it.

### Custom store contract

| Method | Signature | Required? | Description |
|---|---|---|---|
| `get` | `(key: string) => Awaitable<CrudIdempotencyRecord \| undefined>` | Ya | Returns the stored `{ status, body }` record or `undefined`. |
| `set` | `(key: string, record: CrudIdempotencyRecord, ttlSeconds?: number) => Awaitable<void>` | Ya | Stores the record and honors `ttlSeconds`. |
| `tryReserve` | `(key: string) => (() => void) \| undefined` | Tidak | Called after a cache miss. Return a synchronous cleanup function to admit the insert, or `undefined` to reject with `503`. |

## Behavior and properties

### Key handling

- Idempotency applies only to `POST {path}` creates. Other operations do not use it.
- Keys are scoped per resource. The same client key can be used on different resources without collision.
- The internal key is versioned under `rack-v2/` and encodes `[resource, scope ?? null, clientKey]` with URI-encoded JSON.
- Without `scope`, the first successful create stores only a conflict marker. A duplicate key during processing or within the TTL returns `409` and does **not** replay the original response.
- With `scope` returning a nonblank string, a retry within the TTL returns the stored status and body with the response header `Idempotent-Replayed: true`.
- Concurrent requests with the same key on one rack instance wait for the in-flight request. With a verified scope, the waiting requests receive the replay; without a scope they receive `409`.
- Authorization runs before idempotency handling. A denied caller does not create a record or touch the store for that request.
- When `enabled: false`, the rack skips the store, key requirement, and replay completely.
- When `enabled` is `true` and `required` is `false`, a request without the key creates normally; a request with the key uses the store and replay behavior.
- Switching scope rules changes keys. Allow outstanding retries to finish before enabling or changing a scope callback.

### Errors and responses

| Condition | Result |
|---|---|
| `POST` without the configured header while `enabled` and `required` are `true` | `400` `{ error: "<Header> header is required", operation: "create" }` |
| `scope` configured and returns a non-string or blank value for a keyed request | `403` `{ error: "Forbidden", operation: "create" }` |
| Unscoped duplicate key is pending or live within TTL | `409` `{ error: "Idempotency key already in use", operation: "create" }` |
| Store is at capacity and cannot reserve a slot | `503` `{ error: "Idempotency store is full", operation: "create" }`; no row is inserted |
| Scoped replay | Stored status and body, with `Idempotent-Replayed: true` |
| Store `get`/`set`/`tryReserve` throws | Error propagates to your Elysia error handler |
| `scope` throws | Error propagates to your Elysia error handler |

### Memory store

The default store is created per rack with `createMemoryIdempotencyStore(maxEntries?, maxEntriesPerScope?)`:

- `maxEntries` defaults to `1000` total pending and live keys.
- `maxEntriesPerScope` defaults to `Math.min(100, maxEntries)`.
- Both arguments must be positive safe integers; otherwise the factory throws `RangeError("Idempotency capacities must be positive safe integers")`.
- Expired entries are removed lazily when capacity or lookup checks run.
- A full store purges expired records, then returns no reservation (`503`) before an insert. Existing live records remain until expiry or process restart.
- Unscoped requests share one namespace. The per-scope limit applies only to keys carrying a verified scope tuple.
- Direct calls to `set` throw `RangeError("Idempotency store is full")` when a new key would exceed capacity.
- The memory store is process-local and does not coordinate across application instances.

### Mutability, side effects, and performance

- Idempotency options are read when `rack()` builds the route. Changing them requires restarting the server.
- The store is mutable shared state. Each keyed create performs a `get`, an optional `tryReserve`, the create, and a `set`. The default memory store keeps up to its configured capacity and removes expired entries lazily.
- `scope` runs only for keyed creates, after authorization and the required-header check, and is awaited once per request. Same-key in-flight requests wait on a per-rack map; different keys proceed independently.
- Keys include the resource and scope, so keys from different resources do not collide. The store counts entries, not bytes; stored response size affects memory usage.

### Concurrency and durability

The create operation and the store write are separate. If the create succeeds but the store write fails or the process stops before it completes, a retry can create another record. Across multiple instances, the `get`/`set` contract does not prevent simultaneous creates for the same key. Strict deduplication requires atomic coordination in your data layer or a custom store that provides atomic reservation semantics.

The memory store's `tryReserve` provides in-process admission control, and the rack coordinates same-key requests within one instance. Neither protects multiple processes. Upgrading from an older key format changes the key namespace; retries across the upgrade can execute a create again. Pause creates for the longest outstanding TTL or migrate live records with their remaining TTL.

## Examples

::: code-group

```ts [base.ts — default required key]
const app = new Elysia().use(
  rack("/catalog/products", {
    model: { drizzle: { db, table: products } },
  }),
);
// POST without Idempotency-Key -> 400
// POST with a unique Idempotency-Key -> 201
// Reusing the key within TTL without a scope -> 409
```

```ts [advanced.ts — verified caller scope]
import type { Rack } from "elysia-rack";

async function verifiedSessionFor(request: Request) {
  return getVerifiedSession(request); // your session lookup
}

const app = new Elysia().use(
  rack("/catalog/products", {
    model: { drizzle: { db, table: products } },
    idempotency: {
      ttl: 3600,
      scope: async ({ request }) => {
        const session = await verifiedSessionFor(request);
        if (!session) return undefined;
        return JSON.stringify([session.tenantId, session.userId]);
      },
    },
  }),
);
```

```ts [multi-config.ts — shared Redis store with limits]
const store: Rack.CrudIdempotencyStore = {
  async get(key) {
    const value = await redis.get(key);
    return value ? JSON.parse(value) : undefined;
  },
  async set(key, record, ttlSeconds) {
    await redis.set(key, JSON.stringify(record), {
      EX: ttlSeconds ?? 86400,
    });
  },
};

const app = new Elysia()
  .use(
    rack("/catalog/products", {
      model: { drizzle: { db, table: products } },
      idempotency: { store, ttl: 3600, scope: resolveCallerScope },
    }),
  )
  .use(
    rack("/catalog/categories", {
      model: { drizzle: { db, table: categories } },
      idempotency: { store, ttl: 3600, scope: resolveCallerScope },
    }),
  );
```

```ts [edge-case.ts — optional keys, custom header, capacity]
import { createMemoryIdempotencyStore } from "elysia-rack";

const store = createMemoryIdempotencyStore(500, 50);

const app = new Elysia().use(
  rack("/catalog/products", {
    model: { drizzle: { db, table: products } },
    idempotency: {
      header: "X-Create-Key",
      required: false,
      store,
      ttl: 600,
    },
  }),
);
// POST without X-Create-Key -> 201
// POST with X-Create-Key -> stored and replayed only when scope is also returned
// Store at 500 live keys -> new keyed POST returns 503 before insertion
```

:::

## Gotchas and best practices

::: danger Do not trust client headers for scope
`scope` must derive from a server-verified session or token. Never use a caller-supplied role, tenant, or user header as proof of identity. Include both tenant and principal when user IDs are local to a tenant, and return a stable string across retries.
:::

::: warning Without `scope`, there is no response replay
An unscoped duplicate returns `409`, not the original `201`. Set `idempotency.scope` with a verified identity to replay stored responses for the same caller.
:::

::: info Header name changes the error message
When you change `header`, the `400` error uses that configured name: `{ error: "<Header> header is required", operation: "create" }`.
:::

::: warning Multi-instance limits
The default store is in memory and per rack instance. Use a shared store for sequential replay across instances, and add atomic coordination around the insert if concurrent requests from different instances must not create duplicates.
:::

::: tip Capacity is counted in keys
`createMemoryIdempotencyStore(maxEntries, maxEntriesPerScope)` counts keys, not bytes. Memory usage also depends on stored response size. Direct `set` throws `RangeError` when a new key exceeds capacity.
:::

## Related

- [Rack resource](/tools/rack)
- [API routes and responses](/reference/api-routes)
- [Exports and types](/reference/exports)
- [Common issues](/troubleshooting/common-issues)
