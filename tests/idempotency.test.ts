import { beforeEach, describe, expect, it } from "bun:test";
import { Elysia } from "elysia";
import {
  createMemoryIdempotencyStore,
  rack,
  type Rack,
} from "../src/rack/index.ts";
import {
  countProducts,
  createTestDb,
  drizzleModel,
  seedProducts,
  type TestDb,
} from "./helpers.ts";

type App = Elysia<any, any, any, any, any, any, any>;

let db!: TestDb;

beforeEach(async () => {
  db ??= await createTestDb();
  await seedProducts(db);
});

function mount(path: string, options: Rack.RackOptions): App {
  return new Elysia().use(rack(path, options)) as App;
}

const model = () => drizzleModel(db);

async function call(
  app: App,
  path: string,
  body?: unknown,
  key?: string,
  header = "Idempotency-Key",
) {
  const res = await app.handle(
    new Request(`http://localhost${path}`, {
      method: "POST",
      ...(body !== undefined
        ? {
            body: JSON.stringify(body),
            headers: {
              "content-type": "application/json",
              ...(key !== undefined ? { [header]: key } : {}),
            },
          }
        : {
            ...(key !== undefined ? { headers: { [header]: key } } : {}),
          }),
    }),
  );
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, json: json as any, headers: res.headers };
}

describe("POST idempotency key", () => {
  it("rejects POST without key by default", async () => {
    const app = mount("/items", { model: model() });
    const { status, json } = await call(app, "/items", { name: "X" });
    expect(status).toBe(400);
    expect(json).toEqual({
      error: "Idempotency-Key header is required",
      operation: "create",
    });
  });

  it("returns a conflict instead of a stored response without a caller scope", async () => {
    const app = mount("/items", { model: model() });
    const first = await call(app, "/items", { name: "Private" }, "same");
    expect(first.status).toBe(201);
    expect(first.json.data.name).toBe("Private");
    const duplicate = await call(app, "/items", { name: "Other" }, "same");
    expect(duplicate.status).toBe(409);
    expect(duplicate.headers.get("idempotent-replayed")).toBeNull();
    expect(duplicate.json).toEqual({ error: "Idempotency key already in use", operation: "create" });
    expect(await countProducts(db)).toBe(4);
  });

  it("refuses an unscoped duplicate during a successful insert without waiting for the result", async () => {
    const started = Promise.withResolvers<void>();
    const proceed = Promise.withResolvers<void>();
    let inserts = 0;
    const delegate = {
      async create() {
        inserts++;
        started.resolve();
        await proceed.promise;
        return { id: 1, name: "First caller" };
      },
    };
    const app = mount("/pending", {
      model: { prisma: { client: {}, model: delegate } },
      idempotency: { store: createMemoryIdempotencyStore(1) },
    });
    const first = call(app, "/pending", { name: "First caller" }, "same");
    await started.promise;
    try {
      const duplicate = await call(app, "/pending", { name: "Other caller" }, "same");
      expect(duplicate.status).toBe(409);
      expect(duplicate.headers.get("idempotent-replayed")).toBeNull();
      expect(duplicate.json).toEqual({ operation: "create", error: "Idempotency key already in use" });
    } finally {
      proceed.resolve();
    }
    const response = await first;
    expect(response.status).toBe(201);
    expect(response.json.data.name).toBe("First caller");
    expect((await call(app, "/pending", {}, "same")).status).toBe(409);
    expect(inserts).toBe(1);
  });

  it("accepts the same unscoped key again once the conflict marker expires", async () => {
    const app = mount("/expire", {
      model: model(),
      idempotency: { ttl: 0, store: createMemoryIdempotencyStore(1) },
    });
    for (const name of ["First", "Second"]) {
      const created = await call(app, "/expire", { name }, "same");
      expect(created.status).toBe(201);
      expect(created.json.data.name).toBe(name);
      expect(created.headers.get("idempotent-replayed")).toBeNull();
    }
    expect(await countProducts(db)).toBe(5);
  });

  it("keeps unscoped responses private even with a legacy store or a pending lookup", async () => {
    let resolve!: (value: Rack.CrudIdempotencyRecord) => void;
    const lookup = new Promise<Rack.CrudIdempotencyRecord>((done) => { resolve = done; });
    let started!: () => void;
    const ready = new Promise<void>((done) => { started = done; });
    const app = mount("/legacy", {
      model: model(),
      idempotency: { store: {
        get() { started(); return lookup; },
        set() { throw new Error("unexpected write"); },
      } },
    });
    const first = call(app, "/legacy", { name: "A" }, "same");
    await ready;
    const second = await call(app, "/legacy", { name: "B" }, "same");
    resolve({ status: 201, body: { data: { name: "Private" } } });
    for (const response of [await first, second]) {
      expect(response.status).toBe(409);
      expect(response.json).not.toHaveProperty("data");
      expect(response.headers.get("idempotent-replayed")).toBeNull();
    }
    expect(await countProducts(db)).toBe(3);
  });

  it("executes once and replays the stored response for the same caller", async () => {
    const app = mount("/items", { model: model(), idempotency: { scope: () => "A" } });
    const first = await call(app, "/items", { name: "One" }, "k-1");
    expect(first.status).toBe(201);
    expect(first.headers.get("idempotent-replayed")).toBeNull();

    const replay = await call(app, "/items", { name: "Two" }, "k-1");
    expect(replay.status).toBe(201);
    expect(replay.json).toEqual(first.json);
    expect(replay.json.data.name).toBe("One");
    expect(replay.headers.get("idempotent-replayed")).toBe("true");
    expect(await countProducts(db)).toBe(4);
  });

  it("treats different keys independently", async () => {
    const app = mount("/items", { model: model() });
    const a = await call(app, "/items", { name: "A" }, "k-a");
    const b = await call(app, "/items", { name: "B" }, "k-b");
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(b.json.data.name).toBe("B");
    expect(await countProducts(db)).toBe(5);
  });

  it("scopes keys per resource", async () => {
    const one = new Elysia().use(rack("/one", { model: model() })) as App;
    const two = new Elysia().use(rack("/two", { model: model() })) as App;
    expect((await call(one, "/one", { name: "A" }, "same")).status).toBe(201);
    const other = await call(two, "/two", { name: "B" }, "same");
    expect(other.status).toBe(201);
    expect(other.json.data.name).toBe("B");
  });

  it("runs auth before idempotency", async () => {
    const app = mount("/locked", {
      model: model(),
      authorization: { create: false },
    });
    expect((await call(app, "/locked", { name: "X" }, "k-auth")).status).toBe(
      403,
    );
  });

  it("allows keyless POST when required is false", async () => {
    const app = mount("/opt", {
      model: model(),
      idempotency: { required: false },
    });
    expect((await call(app, "/opt", { name: "X" })).status).toBe(201);
  });

  it("skips the store when disabled", async () => {
    let calls = 0;
    const store: Rack.CrudIdempotencyStore = {
      get() {
        calls++;
        return undefined;
      },
      set() {
        calls++;
      },
    };
    const app = mount("/off", {
      model: model(),
      idempotency: { enabled: false, store },
    });
    expect((await call(app, "/off", { name: "X" })).status).toBe(201);
    expect(calls).toBe(0);
  });

  it("supports a custom header name", async () => {
    const app = mount("/custom", {
      model: model(),
      idempotency: { header: "X-Idempotency-Key", scope: () => "A" },
    });
    const missing = await call(app, "/custom", { name: "X" }, undefined);
    expect(missing.status).toBe(400);
    expect(missing.json.error).toContain("X-Idempotency-Key");

    const first = await call(app, "/custom", { name: "A" }, "ck", "X-Idempotency-Key");
    const replay = await call(app, "/custom", { name: "B" }, "ck", "X-Idempotency-Key");
    expect(first.status).toBe(201);
    expect(replay.json.data.name).toBe("A");
  });

  it("stores only a conflict marker and ttl without a scope", async () => {
    const seen: { op: string; key?: string; ttl?: number }[] = [];
    const data = new Map<string, Rack.CrudIdempotencyRecord>();
    const store: Rack.CrudIdempotencyStore = {
      get(key) {
        seen.push({ op: "get", key });
        return data.get(key);
      },
      set(key, record, ttlSeconds) {
        seen.push({ op: "set", key, ttl: ttlSeconds });
        data.set(key, record);
      },
    };
    const app = mount("/cs", {
      model: model(),
      idempotency: { store, ttl: 60 },
    });
    await call(app, "/cs", { name: "A" }, "k-custom");
    await call(app, "/cs", { name: "B" }, "k-custom");
    const key = "rack-v2/" + encodeURIComponent(JSON.stringify(["/cs", null, "k-custom"]));
    expect(data.get(key)).toEqual({
      status: 409,
      body: { error: "Idempotency key already in use", operation: "create" },
    });
    expect(seen).toEqual([
      { op: "get", key },
      { op: "set", key, ttl: 60 },
      { op: "get", key },
    ]);
  });

  it("deduplicates concurrent requests with the same key", async () => {
    const app = mount("/race", { model: model(), idempotency: { scope: () => "A" } });
    const [a, b] = await Promise.all([
      call(app, "/race", { name: "A" }, "k-race"),
      call(app, "/race", { name: "B" }, "k-race"),
    ]);
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(a.json.data).toEqual(b.json.data);
  });

  it("coordinates requests before an asynchronous store lookup completes", async () => {
    let release!: () => void;
    let started!: () => void;
    const blocked = new Promise<void>((resolve) => { release = resolve; });
    const lookupStarted = new Promise<void>((resolve) => { started = resolve; });
    let lookups = 0;
    const app = mount("/async-store", {
      model: model(),
      idempotency: { scope: () => "A", store: {
        async get() { lookups++; started(); await blocked; return undefined; },
        set() {},
      } },
    });
    const first = call(app, "/async-store", { name: "First" }, "same");
    await lookupStarted;
    const second = call(app, "/async-store", { name: "Second" }, "same");
    // Let the second request reach the blocked lookup before releasing it.
    await new Promise<void>((resolve) => setImmediate(resolve));
    release();
    const [a, b] = await Promise.all([first, second]);
    expect(lookups).toBe(1);
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(a.json.data).toEqual(b.json.data);
    expect(await countProducts(db)).toBe(4);
  });

  it("checks authorization again before replaying a stored response", async () => {
    let allowed = true;
    const app = mount("/revoked", {
      model: model(),
      authorization: { create: () => allowed },
      idempotency: { scope: () => "A" },
    });
    expect((await call(app, "/revoked", { name: "First" }, "same")).status).toBe(201);
    allowed = false;
    expect((await call(app, "/revoked", { name: "Second" }, "same")).status).toBe(403);
    expect(await countProducts(db)).toBe(4);
  });

  it("releases an in-flight key after a store lookup fails", async () => {
    let attempts = 0;
    const app = mount("/retry-store", {
      model: model(),
      idempotency: { store: {
        get() { if (++attempts === 1) throw new Error("store unavailable"); return undefined; },
        set() {},
      } },
    });
    expect((await call(app, "/retry-store", { name: "First" }, "same")).status).toBe(500);
    expect((await call(app, "/retry-store", { name: "Retry" }, "same")).status).toBe(201);
    expect(await countProducts(db)).toBe(4);
  });

  it("reserves the last slot before insert and replays the completed record at capacity", async () => {
    let release!: () => void;
    let started!: () => void;
    const gate = new Promise<void>((done) => { release = done; });
    const inserting = new Promise<void>((done) => { started = done; });
    let inserts = 0;
    const delegate = {
      async create() {
        inserts++;
        started();
        await gate;
        return { id: 1 };
      },
    };
    const app = mount("/capacity", {
      model: { prisma: { client: {}, model: delegate } },
      idempotency: { store: createMemoryIdempotencyStore(1), scope: () => "A" },
    });
    const first = call(app, "/capacity", {}, "first");
    await inserting;
    try {
      expect((await call(app, "/capacity", {}, "other")).status).toBe(503);
    } finally {
      release();
    }
    expect((await first).status).toBe(201);
    expect((await call(app, "/capacity", {}, "other")).status).toBe(503);
    const replay = await call(app, "/capacity", {}, "first");
    expect(replay.status).toBe(201);
    expect(replay.headers.get("idempotent-replayed")).toBe("true");
    expect(inserts).toBe(1);
  });

  it("releases a failed insert reservation and preserves unscoped conflicts at capacity", async () => {
    const app = mount("/failed", {
      model: model(),
      idempotency: { store: createMemoryIdempotencyStore(1) },
    });
    // The products table requires a non-null name.
    expect((await call(app, "/failed", { name: null }, "invalid")).status).toBe(500);
    expect((await call(app, "/failed", { name: "A" }, "valid")).status).toBe(201);
    expect((await call(app, "/failed", { name: "B" }, "valid")).status).toBe(409);
    expect((await call(app, "/failed", { name: "C" }, "other")).status).toBe(503);
    expect(await countProducts(db)).toBe(4);
  });

  it("requires a resolved scope before storing a keyed request", async () => {
    let caller: string | undefined;
    const app = mount("/scoped", {
      model: model(),
      idempotency: { scope: () => caller },
    });

    for (caller of [undefined, "", "   "]) {
      expect((await call(app, "/scoped", { name: "Pending" }, "key")).status).toBe(403);
    }
    expect(await countProducts(db)).toBe(3);
  });

  it("preserves punctuation within resource, scope and client key components", async () => {
    const keys: string[] = [];
    const app = mount("/items", {
      model: model(),
      metadata: { id: "Sales::East" },
      idempotency: {
        scope: () => "Workspace::A",
        store: { get: () => undefined, set: (key) => { keys.push(key); } },
      },
    });

    expect((await call(app, "/items", { name: "Order" }, "Batch::1")).status).toBe(201);
    expect(keys).toEqual(["rack-v2/" + encodeURIComponent(JSON.stringify(["Sales::East", "Workspace::A", "Batch::1"]))]);
  });

  it("isolates callers that share a key via the scope callback", async () => {
    let caller = "A";
    const app = mount("/scoped", {
      model: model(),
      idempotency: { scope: () => caller },
    });
    const a = await call(app, "/scoped", { name: "A-record" }, "shared");
    caller = "B";
    const b = await call(app, "/scoped", { name: "B-record" }, "shared");
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(b.json.data.name).toBe("B-record");
    expect(b.json).not.toEqual(a.json);
    expect(await countProducts(db)).toBe(5);
  });

  it("awaits a trusted caller scope and isolates users in the same tenant", async () => {
    let principal = "alice";
    const app = mount("/scoped-async", {
      model: model(),
      idempotency: {
        scope: async () => {
          await Promise.resolve();
          return `tenant-1/${principal}`;
        },
      },
    });
    const first = await call(app, "/scoped-async", { name: "Alice" }, "shared");
    expect(first.status).toBe(201);
    principal = "bob";
    const second = await call(app, "/scoped-async", { name: "Bob" }, "shared");
    expect(second.status).toBe(201);
    expect(second.json.data.name).toBe("Bob");
    principal = "alice";
    const replay = await call(app, "/scoped-async", { name: "Alice" }, "shared");
    expect(replay.status).toBe(201);
    expect(replay.headers.get("idempotent-replayed")).toBe("true");
    expect(replay.json).toEqual(first.json);
  });

  it("isolates concurrent callers sharing an idempotency key", async () => {
    const app = mount("/parallel-scopes", {
      model: model(),
      idempotency: { scope: ({ request }) => request.headers.get("x-test-principal") ?? undefined },
    });
    const send = async (principal: string) => {
      const response = await app.handle(new Request("http://localhost/parallel-scopes", {
        method: "POST",
        headers: { "content-type": "application/json", "Idempotency-Key": "shared", "x-test-principal": principal },
        body: JSON.stringify({ name: principal }),
      }));
      return { status: response.status, body: await response.json() as any };
    };
    const [a, b] = await Promise.all([send("A"), send("B")]);
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(a.body.data.name).toBe("A");
    expect(b.body.data.name).toBe("B");
    expect(await countProducts(db)).toBe(5);
  });
});

describe("createMemoryIdempotencyStore", () => {
  it("returns undefined on miss and round-trips records", async () => {
    const store = createMemoryIdempotencyStore();
    expect(await store.get("nope")).toBeUndefined();
    await store.set("k", { status: 201, body: { a: 1 } });
    expect(await store.get("k")).toEqual({ status: 201, body: { a: 1 } });
  });

  it("expires entries past ttl", async () => {
    const store = createMemoryIdempotencyStore();
    await store.set("k", { status: 201, body: { retry: true } }, 0);
    expect(await store.get("k")).toBeUndefined();
  });

  it("refuses overflow while keeping live records and allowing overwrites in place", async () => {
    const store = createMemoryIdempotencyStore(1);
    await store.set("a", { status: 201, body: { n: 1 } });
    expect(() => store.set("b", { status: 201, body: { n: 2 } })).toThrow(RangeError);
    expect(await store.get("a")).toEqual({ status: 201, body: { n: 1 } });
    expect(await store.get("b")).toBeUndefined();
    await store.set("a", { status: 201, body: { n: 3 } });
    expect(await store.get("a")).toEqual({ status: 201, body: { n: 3 } });
  });

  it("requires a finite positive integer capacity", () => {
    for (const limit of [0, -1, 1.5, Infinity, NaN]) {
      expect(() => createMemoryIdempotencyStore(limit)).toThrow(RangeError);
    }
  });

  it("allows a new reservation for the same key once the previous record expires", async () => {
    const store = createMemoryIdempotencyStore(1);
    await store.set("old", { status: 201, body: {} }, 0);
    const release = store.tryReserve!("old");
    expect(release).toBeFunction();
    expect(store.tryReserve!("old")).toBeUndefined();
    release!();
    expect(await store.get("old")).toBeUndefined();
  });

  it("preserves slots for another verified caller when one scope reaches its limit", async () => {
    const store = createMemoryIdempotencyStore(4, 2);
    const key = (caller: string, name: string) =>
      "rack-v2/" + encodeURIComponent(JSON.stringify(["/items", caller, name]));
    const record = { status: 201, body: {} };
    await store.set(key("alice", "1"), record);
    await store.set(key("alice", "2"), record);
    expect(store.tryReserve!(key("alice", "3"))).toBeUndefined();
    const release = store.tryReserve!(key("bob", "1"));
    expect(release).toBeFunction();
    release!();
    expect(store.get(key("alice", "1"))).toEqual(record);
  });

  it("purges expired entries when full", async () => {
    const store = createMemoryIdempotencyStore(1);
    await store.set("old", { status: 201, body: { n: 1 } }, 0);
    await store.set("new", { status: 201, body: { n: 2 } });
    expect(await store.get("old")).toBeUndefined();
    expect(await store.get("new")).toEqual({ status: 201, body: { n: 2 } });
  });
});
