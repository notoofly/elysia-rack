import { beforeEach, describe, expect, it } from "bun:test";
import { Elysia, t } from "elysia";
import { panelPage, rack, type Rack } from "../src/rack/index.ts";
import { ReactRack } from "../src/react/types.ts";
import {
  categories,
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

const drizzle = () => drizzleModel(db);

function mount(
  path: string,
  options: Rack.RackOptions,
  decorate?: (app: App) => App,
): App {
  let app = new Elysia() as App;
  if (decorate) app = decorate(app);
  return app.use(rack(path, options)) as App;
}

async function call(
  app: App,
  method: string,
  path: string,
  body?: unknown,
  headers?: Record<string, string>,
) {
  const res = await app.handle(
    new Request(`http://localhost${path}`, {
      method,
      ...(body !== undefined
        ? {
            body: JSON.stringify(body),
            headers: { "content-type": "application/json", ...headers },
          }
        : { headers }),
    }),
  );
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, json: json as any };
}

function detailOf(app: App, method: string, path: string): any {
  const route = (app.routes as any[]).find(
    (r) => r.method === method && r.path === path,
  );
  expect(route).toBeDefined();
  return route.hooks.detail;
}

describe("rack data routes", () => {
  it("accepts a reusable single-object rack configuration", async () => {
    const config = {
      path: "/configured",
      model: drizzle(),
      authorization: { default: true },
    } satisfies Rack.RackOptions & { path: string };
    const app = new Elysia().use(rack(config));
    const result = await call(app as App, "QUERY", "/configured/data");
    expect(result.status).toBe(200);
    expect(result.json.operation).toBe("list");
  });
  const cases = [
    { method: "QUERY", path: "/items/data", op: "list", status: 200 },
    { method: "POST", path: "/items", op: "create", status: 201 },
    { method: "QUERY", path: "/items/data/1", op: "detail", status: 200 },
    { method: "PUT", path: "/items/1", op: "replace", status: 200 },
    { method: "PATCH", path: "/items/1", op: "update", status: 200 },
    { method: "DELETE", path: "/items/1", op: "delete", status: 200 },
  ] as const;

  for (const c of cases) {
    it(`${c.method} ${c.path} -> ${c.op} (${c.status})`, async () => {
      const app = mount("/items", { model: drizzle() });
      const { status, json } = await call(
        app,
        c.method,
        c.path,
        { name: "Matrix", price: 1 },
        c.method === "POST" ? { "Idempotency-Key": "case-key" } : undefined,
      );
      expect(status).toBe(c.status);
      expect(json.operation).toBe(c.op);
      expect(json.resource).toBe("/items");
      expect(json.adapter).toBe("drizzle");
    });
  }

  it("uses prisma adapter when prisma model given", async () => {
    const delegate = {
      findMany: async () => [{ id: 1, name: "Mock" }],
      count: async () => 1,
    };
    const app = mount("/things", {
      model: { prisma: { client: {}, model: delegate } } as Rack.CrudModel,
    });
    const { status, json } = await call(app, "QUERY", "/things/data");
    expect(status).toBe(200);
    expect(json.adapter).toBe("prisma");
    expect(json.data).toEqual([{ id: 1, name: "Mock" }]);
    expect(json.total).toBe(1);
  });

  it("resource falls back to path without metadata, metadata echoed when set", async () => {
    const bare = mount("/bare", { model: drizzle() });
    expect((await call(bare, "QUERY", "/bare/data")).json.resource).toBe("/bare");
    expect((await call(bare, "QUERY", "/bare/data")).json.metadata).toBeUndefined();

    const meta = mount("/m", {
      model: drizzle(),
      metadata: { id: "products", label: "Product" },
    });
    const { json } = await call(meta, "QUERY", "/m/data");
    expect(json.resource).toBe("products");
    expect(json.metadata).toEqual({ id: "products", label: "Product" });
  });

  it("disables operations individually", async () => {
    const app = mount("/gated", {
      model: drizzle(),
      operations: {
        list: false,
        detail: false,
        create: false,
        replace: false,
        update: false,
        delete: false,
      },
    });
    for (const [method, path] of [
      ["GET", "/gated"],
      ["QUERY", "/gated/data"],
      ["POST", "/gated"],
      ["QUERY", "/gated/data/1"],
      ["PUT", "/gated/1"],
      ["PATCH", "/gated/1"],
      ["DELETE", "/gated/1"],
    ] as const) {
      expect((await call(app, method, path, {})).status).toBe(404);
    }
  });

  it("supports custom primaryKey", async () => {
    const app = mount("/c", {
      model: { drizzle: { db, table: categories } } as Rack.CrudModel,
      settings: { primaryKey: "slug" },
    });
    const { status, json } = await call(app, "QUERY", "/c/data/hello");
    expect(status).toBe(200);
    expect(json.id).toBe("hello");
    expect(json.data).toMatchObject({ slug: "hello", title: "Hello" });
  });
});

describe("rack panel page", () => {
  it("omits hidden relation options from panel, navigation and data metadata", async () => {
    const relation = { options: [{ value: 1, label: "Private relation" }] };
    const app = mount("/descriptors", {
      model: drizzle(),
      metadata: { hiddenFields: ["price"], fields: { price: { relation } } },
    });
    const panel = await call(app, "GET", "/descriptors");
    expect(panel.status).toBe(200);
    expect(JSON.stringify(panel.json.props)).not.toContain("Private relation");
    const list = await call(app, "QUERY", "/descriptors/data");
    expect(list.status).toBe(200);
    expect(list.json.metadata.fields.price).not.toHaveProperty("relation");
    expect(relation.options[0]?.label).toBe("Private relation");
  });

  it("GET / returns a panel page descriptor, not data", async () => {
    const app = mount("/items", {
      model: drizzle(),
      metadata: { id: "products", label: "Product" },
    });
    const { status, json } = await call(app, "GET", "/items");
    expect(status).toBe(200);
    expect(json.path).toBe("/panel");
    expect(json.operation).toBeUndefined();
    expect(json.props.resource).toBe("products");
    expect(json.props.metadata).toEqual({ id: "products", label: "Product" });
    expect(json.props.primaryKey).toBe("id");
    expect(json.props.queryUrl).toBe("/items/data");
    expect(json.props.fields).toHaveLength(5);
    expect(json.props.fields[0]).toMatchObject({
      name: "id",
      kind: "integer",
      primary: true,
      autoIncrement: true,
      nullable: false,
    });
    expect(json.props.fields[1]).toMatchObject({
      name: "name",
      kind: "text",
      autoIncrement: false,
    });
  });

  it("panelPage() uses the same symbol as ReactRack.PAGE", async () => {
    const d = panelPage("/panel", { resource: "x" });
    expect(d[ReactRack.PAGE]).toBe(true);
    expect(d.path).toBe("/panel");
  });

  it("supports custom page.path", async () => {
    const app = mount("/items", {
      model: drizzle(),
      page: { path: "/custom" },
    });
    expect((await call(app, "GET", "/items")).json.path).toBe("/custom");
  });

  it("skips the panel when page.enabled is false", async () => {
    const app = mount("/items", {
      model: drizzle(),
      page: { enabled: false },
    });
    expect((await call(app, "GET", "/items")).status).toBe(404);
    expect((await call(app, "QUERY", "/items/data")).status).toBe(200);
  });

  it("denies the panel via the list authorization rule", async () => {
    const app = mount("/items", {
      model: drizzle(),
      authorization: { list: false },
    });
    const { status, json } = await call(app, "GET", "/items");
    expect(status).toBe(403);
    expect(json.operation).toBe("list");
  });
});

describe("rack authorization", () => {
  it("enforces per-object rules for every item operation", async () => {
    const rule: Rack.CrudAuthorizationRule = ({ id, request }) =>
      id === request.headers.get("x-test-owned-id");
    const app = mount("/owned", {
      model: drizzle(),
      authorization: { detail: rule, replace: rule, update: rule, delete: rule },
    });
    for (const [method, path] of [
      ["QUERY", "/owned/data/1"],
      ["PUT", "/owned/1"],
      ["PATCH", "/owned/1"],
      ["DELETE", "/owned/1"],
    ] as const) {
      expect((await call(app, method, path, { name: "unauthorized" }, { "x-test-owned-id": "2" })).status).toBe(403);
    }
    const own = await call(app, "QUERY", "/owned/data/1", undefined, { "x-test-owned-id": "1" });
    expect(own.status).toBe(200);
    expect(own.json.data.name).not.toBe("unauthorized");
  });

  it("does not resolve an authorized numeric alias to another object", async () => {
    const app = mount("/aliases", {
      model: drizzle(),
      authorization: { default: ({ id }) => id === "01" },
    });
    for (const [method, path] of [
      ["QUERY", "/aliases/data/01"], ["PUT", "/aliases/01"],
      ["PATCH", "/aliases/01"], ["DELETE", "/aliases/01"],
    ] as const) {
      expect((await call(app, method, path, { name: "wrong-object" })).status).toBe(404);
    }
  });

  it("keeps concurrent asynchronous authorization contexts isolated", async () => {
    let release!: () => void;
    let entered!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const started = new Promise<void>((resolve) => { entered = resolve; });
    const app = mount("/concurrent-auth", {
      model: drizzle(),
      authorization: { detail: async ({ id, request }) => {
        if (request.headers.get("x-test-user") === "slow") { entered(); await gate; }
        return id === request.headers.get("x-test-owned-id");
      } },
    });
    const slow = call(app, "QUERY", "/concurrent-auth/data/1", undefined, {
      "x-test-user": "slow", "x-test-owned-id": "2",
    });
    await started;
    const fast = await call(app, "QUERY", "/concurrent-auth/data/1", undefined, {
      "x-test-user": "fast", "x-test-owned-id": "1",
    });
    release();
    expect(fast.status).toBe(200);
    expect((await slow).status).toBe(403);
  });

  it("denies a request when permission is revoked while its check is pending", async () => {
    let release!: () => void;
    let entered!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const started = new Promise<void>((resolve) => { entered = resolve; });
    let granted = true;
    const app = mount("/revocation", {
      model: drizzle(),
      authorization: { update: async () => { entered(); await gate; return granted; } },
    });
    const pending = call(app, "PATCH", "/revocation/1", { name: "forbidden" });
    await started;
    granted = false;
    release();
    expect((await pending).status).toBe(403);
    const result = await call(app, "QUERY", "/revocation/data/1");
    expect(result.status).toBe(200);
    expect(result.json.data.name).not.toBe("forbidden");
  });
  it("denies every entry point when the default policy denies access", async () => {
    const app = mount("/locked-all", { model: drizzle(), authorization: { default: false } });
    for (const [method, path, operation] of [
      ["GET", "/locked-all", "list"],
      ["QUERY", "/locked-all/data", "list"],
      ["QUERY", "/locked-all/data/1", "detail"],
      ["POST", "/locked-all", "create"],
      ["PUT", "/locked-all/1", "replace"],
      ["PATCH", "/locked-all/1", "update"],
      ["DELETE", "/locked-all/1", "delete"],
    ] as const) {
      const result = await call(app, method, path, { name: "blocked" }, { "Idempotency-Key": "key" });
      expect(result.status).toBe(403);
      expect(result.json).toEqual({ error: "Forbidden", operation });
    }
  });
  it("uses the default rule on data and panel routes, with explicit operation overrides", async () => {
    const app = mount("/limited", {
      model: drizzle(),
      authorization: { default: false, detail: true },
    });

    for (const [method, path] of [
      ["GET", "/limited"],
      ["QUERY", "/limited/data"],
      ["DELETE", "/limited/1"],
    ] as const) {
      expect((await call(app, method, path)).status).toBe(403);
    }
    expect((await call(app, "QUERY", "/limited/data/1")).status).toBe(200);
  });

  it("keeps an explicit false override when the default allows access", async () => {
    const app = mount("/limited", {
      model: drizzle(),
      authorization: { default: true, delete: false },
    });

    expect((await call(app, "DELETE", "/limited/1")).status).toBe(403);
  });

  it("passes trusted store permissions to callbacks and prioritizes request permissions", async () => {
    const options = {
      model: drizzle(),
      authorization: {
        list: ({ permissions }) => permissions?.includes("products.view") === true,
      },
    } satisfies Rack.RackOptions;

    const allowed = mount("/items", options, (app) => app.state("permissions", ["products.view"]));
    const denied = mount("/items", options, (app) =>
      app.state("permissions", ["products.view"]).decorate("permissions", []),
    );

    expect((await call(allowed, "QUERY", "/items/data")).status).toBe(200);
    expect((await call(denied, "QUERY", "/items/data")).status).toBe(403);
  });

  it("allows undefined and true rules", async () => {
    const app = mount("/open", {
      model: drizzle(),
      authorization: { list: true, create: true },
    });
    expect((await call(app, "QUERY", "/open/data")).status).toBe(200);
    expect(
      (
        await call(
          app,
          "POST",
          "/open",
          { name: "Open" },
          { "Idempotency-Key": "open-key" },
        )
      ).status,
    ).toBe(201);
  });

  it("denies false rules with 403 envelope", async () => {
    const app = mount("/locked", {
      model: drizzle(),
      authorization: { delete: false },
    });
    const { status, json } = await call(app, "DELETE", "/locked/1");
    expect(status).toBe(403);
    expect(json).toEqual({ error: "Forbidden", operation: "delete" });
  });

  it("awaits sync and async function rules", async () => {
    const app = mount("/fn", {
      model: drizzle(),
      authorization: {
        list: () => true,
        detail: () => false,
        create: async () => true,
        delete: async () => false,
      },
    });
    expect((await call(app, "QUERY", "/fn/data")).status).toBe(200);
    expect((await call(app, "QUERY", "/fn/data/1")).status).toBe(403);
    expect(
      (
        await call(
          app,
          "POST",
          "/fn",
          { name: "Fn" },
          { "Idempotency-Key": "fn-key" },
        )
      ).status,
    ).toBe(201);
    expect((await call(app, "DELETE", "/fn/1")).status).toBe(403);
  });

  it("denies malformed truthy results from authorization callbacks", async () => {
    for (const value of ["false", 1, {}, []]) {
      const app = mount("/invalid-rule", {
        model: drizzle(),
        authorization: { list: (() => value) as unknown as Rack.CrudAuthorizationRule },
      });
      expect((await call(app, "QUERY", "/invalid-rule/data")).status).toBe(403);
    }
  });

  it("passes operation, id, resource and request to function rules", async () => {
    let seen: any = null;
    const model = drizzle();
    const app = mount("/ctx", {
      model,
      authorization: {
        delete: async (ctx) => {
          seen = ctx;
          return true;
        },
      },
    });
    expect((await call(app, "DELETE", "/ctx/1")).status).toBe(200);
    expect(seen.operation).toBe("delete");
    expect(seen.id).toBe("1");
    expect(seen.resource).toBe(model);
    expect(seen.request).toBeInstanceOf(Request);
  });

  it("denies string rule when no auth source is wired", async () => {
    const app = mount("/dev", {
      model: drizzle(),
      authorization: { list: "products.view" },
    });
    const { status, json } = await call(app, "QUERY", "/dev/data");
    expect(status).toBe(403);
    expect(json.requiredPermission).toBe("products.view");
  });

  it("requires the documented delete grant, protects record 1, and denies unlisted PUT", async () => {
    const options: Rack.RackOptions = {
      model: drizzle(),
      authorization: {
        default: false,
        list: "products.view",
        detail: "products.view",
        create: "products.create",
        update: "products.update",
        delete: ({ permissions, id }) =>
          permissions?.includes("products.delete") === true && id !== "1",
      },
    };
    const path = "/catalog/products";
    const buyer = mount(path, options, (app) => app.decorate("permissions", ["products.view"]));
    expect((await call(buyer, "DELETE", path + "/2")).status).toBe(403);
    expect((await call(buyer, "PUT", path + "/2", { name: "Changed" })).status).toBe(403);
    const admin = mount(path, options, (app) => app.decorate("permissions", ["products.delete"]));
    expect((await call(admin, "DELETE", path + "/1")).status).toBe(403);
    expect((await call(admin, "DELETE", path + "/2")).status).toBe(200);
  });

  it("ignores the caller-controlled x-permissions header", async () => {
    const app = mount("/perm", {
      model: drizzle(),
      authorization: { list: "products.view" },
    });
    const { status, json } = await call(
      app,
      "QUERY",
      "/perm/data",
      undefined,
      { "x-permissions": "products.view" },
    );
    expect(status).toBe(403);
    expect(json).toEqual({
      error: "Forbidden",
      operation: "list",
      requiredPermission: "products.view",
    });
  });

  it("enforces string rule against decorated permissions", async () => {
    const allow = mount(
      "/d",
      { model: drizzle(), authorization: { list: "products.view" } },
      (app) => app.decorate("permissions", ["products.view"]),
    );
    expect((await call(allow, "QUERY", "/d/data")).status).toBe(200);

    const deny = mount(
      "/d",
      { model: drizzle(), authorization: { list: "products.view" } },
      (app) => app.decorate("permissions", ["other"]),
    );
    const { status, json } = await call(deny, "QUERY", "/d/data");
    expect(status).toBe(403);
    expect(json.requiredPermission).toBe("products.view");
  });

  it("uses permissions derived in a global scoped auth plugin", async () => {
    const app = new Elysia()
      .use(
        new Elysia({ name: "deriveAuthPlugin" }).derive({ as: "global" }, () => ({
          permissions: ["admin"],
        })),
      )
      .use(
        rack("/derived", {
          model: drizzle(),
          authorization: {
            create: (ctx) => ctx.permissions?.includes("admin") === true,
          },
        }),
      ) as App;

    const { status } = await call(
      app,
      "POST",
      "/derived",
      { name: "Derived", price: 1 },
      { "Idempotency-Key": "derive-key" },
    );
    expect(status).toBe(201);
  });

  it("enforces string rule against store permissions", async () => {
    const deny = mount(
      "/s",
      { model: drizzle(), authorization: { list: "products.view" } },
      (app) => app.state("permissions", ["other"]),
    );
    const { status, json } = await call(deny, "QUERY", "/s/data");
    expect(status).toBe(403);
    expect(json.requiredPermission).toBe("products.view");

    const allow = mount(
      "/s",
      { model: drizzle(), authorization: { list: "products.view" } },
      (app) => app.state("permissions", ["products.view"]),
    );
    expect((await call(allow, "QUERY", "/s/data")).status).toBe(200);
  });
});

describe("rack query parsing", () => {
  const query: Rack.CrudQueryOptions = {
    searchable: ["name"],
    filterable: ["status"],
    sortable: ["price"],
    defaultSort: { field: "createdAt", direction: "desc" },
    pagination: { default: 10, max: 50 },
  };

  async function list(qs: string) {
    const app = mount("/q", { model: drizzle(), query });
    return (await call(app, "QUERY", `/q/data${qs}`)).json.query;
  }

  it("clamps limit to max and defaults page/limit", async () => {
    expect(await list("?limit=200")).toMatchObject({ limit: 50, page: 1 });
    expect(await list("")).toMatchObject({ limit: 10, page: 1 });
    expect(await list("?perPage=5")).toMatchObject({ limit: 5 });
    expect(await list("?limit=abc")).toMatchObject({ limit: 1 });
    expect(await list("?page=3")).toMatchObject({ page: 3 });
    expect(await list("?page=xyz")).toMatchObject({ page: 1 });
    expect(await list("?page=Infinity")).toMatchObject({ page: 1 });
    expect(await list("?page=1.5&limit=2.5")).toMatchObject({ page: 1, limit: 1 });
    expect(await list("?page=9007199254740992")).toMatchObject({ page: 1 });
    expect(await list("?page=9007199254740991&limit=50")).toMatchObject({ page: 1, limit: 50 });
    expect(await list("?limit=Infinity")).toMatchObject({ limit: 1 });
    const malformed = await call(mount("/query-input", { model: drizzle(), query }), "QUERY", "/query-input/data", {
      page: { toString: null },
      limit: { toString: null },
    });
    expect(malformed.status).toBe(200);
    expect(malformed.json.query).toMatchObject({ page: 1, limit: 1 });
  });

  it("echoes search with searchable fields", async () => {
    expect(await list("?search=phone")).toEqual(
      expect.objectContaining({
        search: { value: "phone", fields: ["name"] },
      }),
    );
    expect((await list("?search=")).search).toBeUndefined();
    expect((await list("")).search).toBeUndefined();
  });

  it("sorts by whitelist, direction params, and defaultSort fallback", async () => {
    expect((await list("?sort=price")).sort).toEqual({
      field: "price",
      direction: "desc",
    });
    expect((await list("?sort=price&order=asc")).sort).toEqual({
      field: "price",
      direction: "asc",
    });
    expect((await list("?sort=price&direction=desc")).sort).toEqual({
      field: "price",
      direction: "desc",
    });
    expect((await list("?sort=name")).sort).toEqual({
      field: "createdAt",
      direction: "desc",
    });
    expect(await list("")).toEqual(
      expect.objectContaining({
        sort: { field: "createdAt", direction: "desc" },
      }),
    );
  });

  it("allows any sort without whitelist and defaults direction to asc", async () => {
    const app = mount("/q2", { model: drizzle() });
    const { json } = await call(app, "QUERY", "/q2/data?sort=name");
    expect(json.query.sort).toEqual({ field: "name", direction: "asc" });
    const bare = await call(app, "QUERY", "/q2/data");
    expect(bare.json.query.sort).toBeUndefined();
  });

  it("filters by whitelist and skips reserved keys", async () => {
    const q = await list("?status=active&secret=1&search=x&page=1&limit=5");
    expect(q.filters).toEqual({ status: "active" });
  });

  it("passes all filters without whitelist", async () => {
    const app = mount("/q3", { model: drizzle() });
    const { json } = await call(app, "QUERY", "/q3/data?a=1&search=x");
    expect(json.query.filters).toEqual({ a: "1" });
  });
});

describe("rack QUERY method", () => {
  it("merges url query and body, body wins", async () => {
    const app = mount("/qy", { model: drizzle() });
    const { status, json } = await call(app, "QUERY", "/qy/data?limit=5", {
      search: "tab",
      limit: 7,
    });
    expect(status).toBe(200);
    expect(json.via).toBe("QUERY");
    expect(json.query).toMatchObject({
      limit: 7,
      search: expect.objectContaining({ value: "tab" }),
    });
  });

  it("works without body", async () => {
    const app = mount("/qy", { model: drizzle() });
    expect((await call(app, "QUERY", "/qy/data")).status).toBe(200);
  });

  it("enforces validation.query", async () => {
    const app = mount("/qv", {
      model: drizzle(),
      validation: { query: t.Object({ limit: t.Number() }) },
    });
    expect((await call(app, "QUERY", "/qv/data", { limit: 5 })).status).toBe(200);
    expect((await call(app, "QUERY", "/qv/data", { limit: "x" })).status).toBe(422);
  });
});

describe("rack mutations and settings", () => {
  it("echoes returning and softDelete when configured", async () => {
    const app = mount("/s", {
      model: drizzle(),
      settings: { returning: true, softDelete: true },
    });
    expect(
      (
        await call(
          app,
          "POST",
          "/s",
          { name: "S", price: 1 },
          { "Idempotency-Key": "s-key" },
        )
      ).json.returning,
    ).toBe(true);
    expect(
      (await call(app, "PUT", "/s/1", { name: "S", price: 2 })).json.returning,
    ).toBe(true);
    expect((await call(app, "PATCH", "/s/1", { price: 3 })).json.returning).toBe(
      true,
    );
    expect((await call(app, "DELETE", "/s/1")).json.softDelete).toBe(true);
  });

  it("omits returning and softDelete when not configured", async () => {
    const app = mount("/ns", { model: drizzle() });
    const created = (
      await call(
        app,
        "POST",
        "/ns",
        { name: "NoRet" },
        { "Idempotency-Key": "ns-key" },
      )
    ).json;
    expect("returning" in created).toBe(false);
    expect("softDelete" in (await call(app, "DELETE", "/ns/1")).json).toBe(
      false,
    );
  });

  it("returns updated rows on replace/update", async () => {
    const app = mount("/m", { model: drizzle() });
    const put = (
      await call(app, "PUT", "/m/1", { name: "Renamed", price: 1 })
    ).json;
    expect(put).toMatchObject({ id: "1", data: { name: "Renamed", price: 1 } });
    const patch = (await call(app, "PATCH", "/m/1", { price: 111 })).json;
    expect(patch).toMatchObject({
      id: "1",
      data: { name: "Renamed", price: 111 },
    });
  });

  it("returns 404 for missing rows", async () => {
    const app = mount("/nf", { model: drizzle() });
    expect((await call(app, "QUERY", "/nf/data/999")).status).toBe(404);
    expect((await call(app, "PUT", "/nf/999", { name: "X" })).status).toBe(404);
    expect((await call(app, "PATCH", "/nf/999", { price: 1 })).status).toBe(
      404,
    );
    expect((await call(app, "DELETE", "/nf/999")).status).toBe(404);
  });

  it("lists rows with total and details a single row", async () => {
    const app = mount("/rows", { model: drizzle() });
    const list = (await call(app, "QUERY", "/rows/data")).json;
    expect(list.total).toBe(3);
    expect(list.data).toHaveLength(3);
    const detail = (await call(app, "QUERY", "/rows/data/1")).json;
    expect(detail.data).toMatchObject({ id: 1, name: "Phone" });
  });

  it("omits data when returning is disabled", async () => {
    const app = mount("/nr", {
      model: drizzle(),
      settings: { returning: false },
    });
    const created = (
      await call(
        app,
        "POST",
        "/nr",
        { name: "NoData" },
        { "Idempotency-Key": "nr-key" },
      )
    ).json;
    expect("data" in created).toBe(false);
    for (const method of ["PUT", "PATCH"]) {
      for (const body of [{ name: method }, {}]) {
        const result = await call(app, method, "/nr/1", body);
        expect(result.status).toBe(200);
        expect(result.json).not.toHaveProperty("data");
      }
      expect((await call(app, "QUERY", "/nr/data/1")).json.data.name).toBe(method);
      expect((await call(app, method, "/nr/999", {})).status).toBe(404);
    }
    const deleted = await call(app, "DELETE", "/nr/1");
    expect(deleted.status).toBe(200);
    expect(deleted.json).not.toHaveProperty("data");
    expect((await call(app, "DELETE", "/nr/1")).status).toBe(404);
  });

  it("soft-deletes and hides rows when enabled", async () => {
    const app = mount("/sd", {
      model: drizzle(),
      settings: { softDelete: true },
    });
    const deleted = (await call(app, "DELETE", "/sd/1")).json;
    expect(deleted.softDelete).toBe(true);
    expect(deleted.data.deletedAt).toBeDefined();
    expect((await call(app, "QUERY", "/sd/data")).json.total).toBe(2);
    expect((await call(app, "QUERY", "/sd/data/1")).status).toBe(404);
  });

  it("reserves the soft-delete marker for DELETE and a restore-only PATCH", async () => {
    const app = mount("/protected", {
      model: drizzle(),
      settings: { softDelete: true },
      authorization: { delete: false, create: true, replace: true, update: true },
      idempotency: { enabled: false },
    });
    const marker = { deletedAt: "2026-01-01T00:00:00Z", name: "Changed" };
    expect((await call(app, "POST", "/protected", marker)).status).toBe(403);
    for (const method of ["PUT", "PATCH"]) {
      expect((await call(app, method, "/protected/1", marker)).status).toBe(403);
    }
    expect((await call(app, "DELETE", "/protected/1")).status).toBe(403);
    expect((await call(app, "QUERY", "/protected/data")).json.total).toBe(3);
    expect((await call(app, "QUERY", "/protected/data/1")).json.data.name).toBe("Phone");
  });

  it("prevents restore via replace and requires the update grant on PATCH", async () => {
    let mayRestore = false;
    const app = mount("/restore", {
      model: drizzle(),
      settings: { softDelete: true },
      authorization: { replace: true, update: () => mayRestore },
    });
    expect((await call(app, "DELETE", "/restore/1")).status).toBe(200);
    const body = { deletedAt: null };
    for (const method of ["PUT", "PATCH"]) {
      expect((await call(app, method, "/restore/1", body)).status).toBe(403);
    }
    mayRestore = true;
    expect((await call(app, "PATCH", "/restore/1", { ...body, name: "Changed" })).status).toBe(403);
    expect((await call(app, "QUERY", "/restore/data/1")).status).toBe(404);
    const restored = await call(app, "PATCH", "/restore/1", body);
    expect(restored.status).toBe(200);
    expect(restored.json.data).toMatchObject({ name: "Phone", deletedAt: null });
  });

  it("checks the configured deletion field before calling any provider", async () => {
    const models: Rack.CrudModel[] = [
      drizzle(),
      { prisma: { client: {}, model: {} } },
      { exceljs: { workbook: {}, worksheet: "Items" } },
      { googleSheets: { auth: {}, spreadsheetId: "local", worksheet: "Items" } },
    ];
    for (const model of models) {
      const app = mount("/custom", {
        model,
        settings: { softDelete: true, deletedAtField: "removedAt" },
        idempotency: { enabled: false },
      });
      expect((await call(app, "PUT", "/custom/1", { removedAt: null })).status).toBe(403);
      expect((await call(app, "PATCH", "/custom/1", { removedAt: { set: "value" } })).status).toBe(403);
      expect((await call(app, "POST", "/custom", { removedAt: "value" })).status).toBe(403);
    }
  });

  it("enforces validation schemas with 422", async () => {
    const schema = t.Object({ name: t.String({ minLength: 3 }) });
    const app = mount("/v", {
      model: drizzle(),
      validation: {
        create: schema,
        replace: schema,
        update: schema,
        params: t.Object({ id: t.String({ minLength: 5 }) }),
      },
    });
    expect(
      (
        await call(
          app,
          "POST",
          "/v",
          { name: "ok-name" },
          { "Idempotency-Key": "v-valid" },
        )
      ).status,
    ).toBe(201);
    expect(
      (
        await call(
          app,
          "POST",
          "/v",
          { name: "x" },
          { "Idempotency-Key": "v-invalid" },
        )
      ).status,
    ).toBe(422);
    expect((await call(app, "PUT", "/v/abcde", { name: "x" })).status).toBe(
      422,
    );
    expect((await call(app, "PATCH", "/v/abcde", { name: "x" })).status).toBe(
      422,
    );
    expect((await call(app, "QUERY", "/v/data/abc")).status).toBe(422);
    expect((await call(app, "QUERY", "/v/data/12345")).status).toBe(404);
  });
});

describe("rack openapi detail", () => {
  it("uses openapi.tags for all operations", async () => {
    const app = mount("/o", {
      model: drizzle(),
      openapi: { tags: ["Catalog"] },
    });
    expect(detailOf(app, "GET", "/o/").tags).toEqual(["Catalog"]);
  });

  it("falls back to metadata label, then id, then nothing", async () => {
    const byLabel = mount("/l", {
      model: drizzle(),
      metadata: { label: "Product" },
    });
    expect(detailOf(byLabel, "GET", "/l/").tags).toEqual(["Product"]);

    const byId = mount("/i", { model: drizzle(), metadata: { id: "items" } });
    expect(detailOf(byId, "GET", "/i/").tags).toEqual(["items"]);

    const none = mount("/n", { model: drizzle() });
    expect(detailOf(none, "GET", "/n/")).toEqual({});
  });

  it("merges resource description with per-operation overrides", async () => {
    const app = mount("/d", {
      model: drizzle(),
      openapi: {
        description: "Resource desc",
        operations: {
          list: {
            summary: "List them",
            operationId: "listThings",
            deprecated: true,
            tags: ["Custom"],
          },
          detail: { description: "Detail desc" },
        },
      },
    });
    expect(detailOf(app, "GET", "/d/")).toEqual({
      tags: ["Custom"],
      description: "Resource desc",
      summary: "List them",
      operationId: "listThings",
      deprecated: true,
    });
    expect(detailOf(app, "QUERY", "/d/data").summary).toBe("List them");
    expect(detailOf(app, "QUERY", "/d/data/:id").description).toBe("Detail desc");
  });
});
