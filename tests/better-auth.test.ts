import { afterEach, describe, expect, it } from "bun:test";
import { betterAuth } from "better-auth";
import { admin } from "better-auth/plugins";
import { createAccessControl } from "better-auth/plugins/access";
import { defaultRoles, defaultStatements } from "better-auth/plugins/admin/access";
import { memoryAdapter } from "better-auth/adapters/memory";
import { Elysia } from "elysia";
import { useBetterAuth, type RackAccessPolicy } from "../src/rack/better-auth.ts";
import {
  clearRacks,
  dashboard,
  rack,
  type Rack,
} from "../src/rack/index.ts";

const TEST_PASSWORD = "test-only-password";

const statements = {
  ...defaultStatements,
  product: ["read", "update"],
} as const;

const ac = createAccessControl(statements);

const productAccess = {
  resource: "product",
  actions: { list: "read", detail: "read", update: "update" },
} as const satisfies RackAccessPolicy<typeof statements>;

type TestAuth = ReturnType<typeof createAuth>;

function createAuth(editorCanUpdate = true) {
  const reader = ac.newRole({ product: ["read"] });
  const editor = editorCanUpdate
    ? ac.newRole({ product: ["read", "update"] })
    : ac.newRole({ product: ["read"] });
  return betterAuth({
    baseURL: "http://localhost:3000",
    secret: "a-long-test-only-secret-for-integration-tests",
    database: memoryAdapter({
      user: [],
      session: [],
      verification: [],
      account: [],
    }),
    emailAndPassword: { enabled: true },
    plugins: [
      admin({
        ac,
        defaultRole: "reader",
        roles: { ...defaultRoles, reader, editor },
      }),
    ],
  });
}

interface Row {
  id: number;
  name: string;
}

interface DelegateArgs {
  where?: { id?: number; [key: string]: unknown };
  data?: Record<string, unknown>;
  [key: string]: unknown;
}

function createModel() {
  const rows: Row[] = [{ id: 1, name: "Original" }];
  const calls = {
    findMany: 0,
    count: 0,
    findFirst: 0,
    create: 0,
    update: 0,
    delete: 0,
  };
  const findById = (id: unknown) =>
    rows.find((row) => String(row.id) === String(id));
  const delegate = {
    findMany: async (_args: DelegateArgs): Promise<Row[]> => {
      calls.findMany++;
      return rows.map((row) => ({ ...row }));
    },
    count: async (_args: DelegateArgs): Promise<number> => {
      calls.count++;
      return rows.length;
    },
    findFirst: async (args: DelegateArgs): Promise<Row | null> => {
      calls.findFirst++;
      const row = findById(args.where?.id);
      return row ? { ...row } : null;
    },
    create: async (args: DelegateArgs): Promise<Row> => {
      calls.create++;
      const name = typeof args.data?.name === "string"
        ? args.data.name
        : "Created";
      const row = { id: rows.length + 1, name };
      rows.push(row);
      return { ...row };
    },
    update: async (args: DelegateArgs): Promise<Row> => {
      calls.update++;
      const row = findById(args.where?.id);
      if (!row) throw { code: "P2025" };
      if (typeof args.data?.name === "string") row.name = args.data.name;
      return { ...row };
    },
    delete: async (args: DelegateArgs): Promise<Row> => {
      calls.delete++;
      const index = rows.findIndex(
        (row) => String(row.id) === String(args.where?.id),
      );
      if (index < 0) throw { code: "P2025" };
      const [removed] = rows.splice(index, 1);
      return { ...removed! };
    },
  };
  const model = {
    prisma: { client: {}, model: delegate },
  } satisfies Rack.CrudModel;
  return { rows, calls, model };
}

function createFixture(editorCanUpdate = true) {
  const auth = createAuth(editorCanUpdate);
  const data = createModel();
  const authorization = useBetterAuth({ auth, ...productAccess });
  const app = new Elysia()
    .use(dashboard())
    .use(rack("/products", { model: data.model, authorization }));
  return { auth, data, app };
}

type Handler = {
  handle(request: Request): Response | Promise<Response>;
};

async function signInAs(
  auth: TestAuth,
  email: string,
  role: "reader" | "editor" | "user",
): Promise<string> {
  await auth.api.createUser({
    body: { email, password: TEST_PASSWORD, name: role, role },
  });
  const response = await auth.api.signInEmail({
    body: { email, password: TEST_PASSWORD },
    asResponse: true,
  });
  expect(response.status).toBe(200);
  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  expect(cookie.length).toBeGreaterThan(0);
  return cookie;
}

function cookieValue(cookie: string): string {
  const first = cookie.split(";")[0] ?? "";
  return first.slice(first.indexOf("=") + 1);
}

function send(
  app: Handler,
  method: string,
  path: string,
  options: { cookie?: string; body?: unknown } = {},
) {
  const headers: Record<string, string> = {};
  if (options.cookie !== undefined) headers.cookie = options.cookie;
  if (options.body !== undefined) headers["content-type"] = "application/json";
  return app.handle(
    new Request(`http://localhost:3000${path}`, {
      method,
      headers,
      ...(options.body !== undefined
        ? { body: JSON.stringify(options.body) }
        : {}),
    }),
  );
}

async function racksOf(response: Response): Promise<unknown[]> {
  const body = await response.json() as {
    props?: { racks?: unknown[] };
  };
  return body.props?.racks ?? [];
}

async function expectForbidden(response: Response, operation: string) {
  expect(response.status).toBe(403);
  expect(await response.json()).toEqual({
    error: "Forbidden",
    operation,
  });
}

const mutationCases = [
  { method: "POST", path: "/products", body: { name: "Created" } },
  { method: "PUT", path: "/products/1", body: { name: "Replaced" } },
  { method: "PATCH", path: "/products/1", body: { name: "Patched" } },
  { method: "DELETE", path: "/products/1" },
] as const;

afterEach(() => {
  clearRacks();
});

describe("useBetterAuth configuration", () => {
  it("fills unmapped operations with false and maps configured operations", () => {
    const auth = createAuth();
    const rules = useBetterAuth({
      auth,
      resource: "product",
      actions: { list: "read" },
    });
    expect(rules.list).toBeTypeOf("function");
    expect(rules.detail).toBe(false);
    expect(rules.create).toBe(false);
    expect(rules.replace).toBe(false);
    expect(rules.update).toBe(false);
    expect(rules.delete).toBe(false);
  });

  it("validates resource name, action names, and the Admin API when configured", () => {
    const auth = createAuth();
    const plain = betterAuth({ baseURL: "http://localhost:3000" });
    // @ts-expect-error a blank resource is not a valid statement key
    expect(() => useBetterAuth({ auth, resource: " ", actions: {} })).toThrow(/resource/i);
    // @ts-expect-error a blank action is not a valid product action
    expect(() => useBetterAuth({ auth, resource: "product", actions: { list: " " } })).toThrow(/action/i);
    expect(() =>
      // @ts-expect-error a plain Better Auth instance has no Admin permission API
      useBetterAuth({ auth: plain, resource: "product", actions: {} })
    ).toThrow(/Admin plugin/i);
  });

  it("keeps resource and action names paired in the public policy type", () => {
    const auth = createAuth();
    const check = () => {
      useBetterAuth({ auth, ...productAccess });
      // @ts-expect-error "ban" belongs to the user resource, not product
      useBetterAuth({ auth, resource: "product", actions: { update: "ban" } });
      // @ts-expect-error "revoke" belongs to the session resource, not product
      useBetterAuth({ auth, resource: "product", actions: { list: "revoke" } });
      // @ts-expect-error operation names come from Rack
      useBetterAuth({ auth, resource: "product", actions: { save: "update" } });
      // @ts-expect-error unknown resource
      useBetterAuth({ auth, resource: "inventory", actions: {} });
      const badPolicy = {
        resource: "product",
        actions: { update: "delete" },
        // @ts-expect-error product does not define the "delete" action
      } as const satisfies RackAccessPolicy<typeof statements>;
      void badPolicy;
    };
    expect(check).toBeTypeOf("function");
    expect(typeof useBetterAuth({ auth, ...productAccess }).list).toBe("function");
  });

  it("does not call Better Auth while building the rule object", () => {
    const auth = {
      api: {
        getSession: (_input: { headers: Headers }): Promise<{ user: { id: string } } | null> => {
          throw new Error("getSession must wait until a request");
        },
        userHasPermission: (_input: {
          body: { userId: string; permissions: Record<string, string[]> };
        }): Promise<{ success: boolean }> => {
          throw new Error("userHasPermission must wait until a request");
        },
      },
    };
    const rules = useBetterAuth({ auth, ...productAccess });
    expect(rules.list).toBeTypeOf("function");
    expect(rules.update).toBeTypeOf("function");
  });
});

describe("Better Auth Admin authorization", () => {
  it("authorizes each operation per user and keeps data handlers off on denial", async () => {
    const { auth, data, app } = createFixture();
    const readerCookie = await signInAs(auth, "reader@example.com", "reader");
    const editorCookie = await signInAs(auth, "editor@example.com", "editor");
    const guestCookie = await signInAs(auth, "guest@example.com", "user");
    const readerToken = cookieValue(readerCookie);

    for (const cookie of [undefined, "better-auth.session_token=invalid"]) {
      const response = await send(app, "QUERY", "/products/data", { cookie });
      await expectForbidden(response, "list");
      expect(await racksOf(await send(app, "GET", "/", { cookie }))).toHaveLength(0);
      await expectForbidden(
        await send(app, "GET", "/products", { cookie }),
        "list",
      );
    }
    expect(data.calls).toEqual({
      findMany: 0,
      count: 0,
      findFirst: 0,
      create: 0,
      update: 0,
      delete: 0,
    });

    for (const cookie of [readerCookie, editorCookie]) {
      const dashboardResponse = await send(app, "GET", "/", { cookie });
      expect(dashboardResponse.status).toBe(200);
      expect(await racksOf(dashboardResponse)).toHaveLength(1);

      const panelResponse = await send(app, "GET", "/products", { cookie });
      expect(panelResponse.status).toBe(200);
      const panelText = await panelResponse.text();
      expect(panelText).not.toContain(readerToken);
      expect(panelText).not.toContain("reader@example.com");
      expect(panelText).not.toContain("editor@example.com");
      expect(panelText).not.toContain(readerCookie);
      expect(JSON.parse(panelText).props.racks).toHaveLength(1);
    }

    // A valid session without the product grant cannot list the resource.
    await expectForbidden(
      await send(app, "QUERY", "/products/data", { cookie: guestCookie }),
      "list",
    );
    expect(await racksOf(await send(app, "GET", "/", { cookie: guestCookie }))).toHaveLength(0);
    await expectForbidden(
      await send(app, "GET", "/products", { cookie: guestCookie }),
      "list",
    );
    expect(data.calls.findMany).toBe(0);

    // Reader: list and detail are allowed; all mutations are denied.
    let response = await send(app, "QUERY", "/products/data", { cookie: readerCookie });
    expect(response.status).toBe(200);
    expect((await response.json()).data).toEqual([{ id: 1, name: "Original" }]);
    expect(data.calls.findMany).toBe(1);

    response = await send(app, "QUERY", "/products/data/1", { cookie: readerCookie });
    expect(response.status).toBe(200);
    expect(data.calls.findFirst).toBe(1);

    for (const [method, operation] of [
      ["POST", "create"],
      ["PUT", "replace"],
      ["PATCH", "update"],
      ["DELETE", "delete"],
    ] as const) {
      const item = mutationCases.find((entry) => entry.method === method)!;
      response = await send(app, item.method, item.path, {
        cookie: readerCookie,
        ...("body" in item ? { body: item.body } : {}),
      });
      await expectForbidden(response, operation);
    }
    expect(data.calls.create).toBe(0);
    expect(data.calls.update).toBe(0);
    expect(data.calls.delete).toBe(0);
    expect(data.rows[0]!.name).toBe("Original");

    // Editor: list, detail, and update are allowed; unmapped writes are denied.
    expect((await send(app, "QUERY", "/products/data", { cookie: editorCookie })).status).toBe(200);
    expect((await send(app, "QUERY", "/products/data/1", { cookie: editorCookie })).status).toBe(200);

    for (const item of mutationCases.filter((item) => item.method !== "PATCH")) {
      response = await send(app, item.method, item.path, {
        cookie: editorCookie,
        ...("body" in item ? { body: item.body } : {}),
      });
      await expectForbidden(response, ({
        POST: "create",
        PUT: "replace",
        PATCH: "update",
        DELETE: "delete",
      } as const)[item.method]);
    }
    expect(data.calls.create).toBe(0);
    expect(data.calls.update).toBe(0);
    expect(data.calls.delete).toBe(0);

    response = await send(app, "PATCH", "/products/1", {
      cookie: editorCookie,
      body: { name: "Edited" },
    });
    expect(response.status).toBe(200);
    expect(data.calls.update).toBe(1);
    expect(data.rows[0]!.name).toBe("Edited");

    // A previous editor decision does not leak into the reader's next request.
    response = await send(app, "PATCH", "/products/1", {
      cookie: readerCookie,
      body: { name: "Reader edit" },
    });
    await expectForbidden(response, "update");
    expect(data.calls.update).toBe(1);
    expect(data.rows[0]!.name).toBe("Edited");
  });

  it("denies operations omitted from the mapping even when other actions are granted", async () => {
    const auth = createAuth();
    const data = createModel();
    const authorization = useBetterAuth({
      auth,
      resource: "product",
      actions: { list: "read" },
    });
    expect(authorization.detail).toBe(false);
    expect(authorization.create).toBe(false);
    expect(authorization.replace).toBe(false);
    expect(authorization.update).toBe(false);
    expect(authorization.delete).toBe(false);

    const app = new Elysia().use(
      rack("/products", { model: data.model, authorization }),
    );
    const cookie = await signInAs(auth, "editor-omitted@example.com", "editor");

    expect((await send(app, "QUERY", "/products/data", { cookie })).status).toBe(200);
    await expectForbidden(
      await send(app, "QUERY", "/products/data/1", { cookie }),
      "detail",
    );
    for (const item of mutationCases) {
      const response = await send(app, item.method, item.path, {
        cookie,
        ...("body" in item ? { body: item.body } : {}),
      });
      await expectForbidden(response, ({
        POST: "create",
        PUT: "replace",
        PATCH: "update",
        DELETE: "delete",
      } as const)[item.method]);
    }
    expect(data.calls.findFirst).toBe(0);
    expect(data.calls.create).toBe(0);
    expect(data.calls.update).toBe(0);
    expect(data.calls.delete).toBe(0);
  });

  it("never calls Better Auth for operations omitted from the mapping", async () => {
    const data = createModel();
    const auth = {
      api: {
        getSession: async (_input: { headers: Headers }) => ({
          user: { id: "user-1" },
        }),
        userHasPermission: async (_input: {
          body: { userId: string; permissions: Record<string, string[]> };
        }) => {
          throw new Error("unmapped operations must not call Better Auth");
        },
      },
    };
    const app = new Elysia().use(
      rack("/products", {
        model: data.model,
        authorization: useBetterAuth({
          auth,
          resource: "product",
          actions: { list: "read" },
        }),
      }),
    );
    for (const item of mutationCases) {
      const response = await send(app, item.method, item.path, {
        cookie: "session=value",
        ...("body" in item ? { body: item.body } : {}),
      });
      await expectForbidden(response, ({
        POST: "create",
        PUT: "replace",
        PATCH: "update",
        DELETE: "delete",
      } as const)[item.method]);
    }
    expect(data.calls.create).toBe(0);
    expect(data.calls.update).toBe(0);
    expect(data.calls.delete).toBe(0);
  });

  it("sends request headers and the session user ID to the Admin permission API", async () => {
    const data = createModel();
    const sessions: Headers[] = [];
    const checks: Array<{
      userId: string;
      permissions: Record<string, string[]>;
    }> = [];
    const auth = {
      api: {
        getSession: async (input: { headers: Headers }) => {
          sessions.push(input.headers);
          return { user: { id: "user-42" } };
        },
        userHasPermission: async (input: {
          body: { userId: string; permissions: Record<string, string[]> };
        }) => {
          checks.push(input.body);
          return { success: true };
        },
      },
    };
    const app = new Elysia().use(
      rack("/products", {
        model: data.model,
        authorization: useBetterAuth({ auth, ...productAccess }),
      }),
    );
    const response = await send(app, "PATCH", "/products/1", {
      cookie: "session=verified",
      body: { name: "Updated" },
    });
    expect(response.status).toBe(200);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]!.get("cookie")).toBe("session=verified");
    expect(checks).toEqual([
      { userId: "user-42", permissions: { product: ["update"] } },
    ]);
    expect(data.calls.update).toBe(1);
  });

  it("re-evaluates a removed editor grant with identical Rack mapping", async () => {
    const allowedFixture = createFixture(true);
    const deniedFixture = createFixture(false);
    const allowedCookie = await signInAs(
      allowedFixture.auth,
      "editor-allowed@example.com",
      "editor",
    );
    const deniedCookie = await signInAs(
      deniedFixture.auth,
      "editor-denied@example.com",
      "editor",
    );

    const allowed = await send(allowedFixture.app, "PATCH", "/products/1", {
      cookie: allowedCookie,
      body: { name: "Allowed" },
    });
    expect(allowed.status).toBe(200);
    expect(allowedFixture.data.rows[0]!.name).toBe("Allowed");
    expect(allowedFixture.data.calls.update).toBe(1);

    const denied = await send(deniedFixture.app, "PATCH", "/products/1", {
      cookie: deniedCookie,
      body: { name: "Denied" },
    });
    await expectForbidden(denied, "update");
    expect(deniedFixture.data.rows[0]!.name).toBe("Original");
    expect(deniedFixture.data.calls.update).toBe(0);

    // The list mapping is unchanged and still works in the second config.
    expect(
      (await send(deniedFixture.app, "QUERY", "/products/data", { cookie: deniedCookie })).status,
    ).toBe(200);
  });

  it("accepts only decision.success === true from object responses", async () => {
    const data = createModel();
    const auth = {
      api: {
        getSession: async (_input: { headers: Headers }) => ({
          user: { id: "user-1" },
        }),
        userHasPermission: async (_input: {
          body: { userId: string; permissions: Record<string, string[]> };
        }): Promise<{ success: boolean; error: string }> => ({
          success: false,
          error: "not allowed",
        }),
      },
    };
    const app = new Elysia().use(
      rack("/products", {
        model: data.model,
        authorization: useBetterAuth({ auth, ...productAccess }),
      }),
    );
    const response = await send(app, "PATCH", "/products/1", {
      cookie: "session=value",
      body: { name: "Denied" },
    });
    await expectForbidden(response, "update");
    expect(data.calls.update).toBe(0);
    expect(data.rows[0]!.name).toBe("Original");
  });

  it("surfaces service errors to the server error handler before running data handlers", async () => {
    const { auth } = createFixture();
    const cookie = await signInAs(auth, "editor-error@example.com", "editor");
    const cases = [
      {
        message: "session lookup failed",
        api: {
          getSession: async (_input: { headers: Headers }): Promise<{ user: { id: string } } | null> => {
            throw new Error("session lookup failed");
          },
          userHasPermission: async (_input: {
            body: { userId: string; permissions: Record<string, string[]> };
          }): Promise<{ success: boolean }> => ({ success: true }),
        },
      },
      {
        message: "permission check failed",
        api: {
          getSession: async (_input: { headers: Headers }): Promise<{ user: { id: string } } | null> => ({
            user: { id: "user-1" },
          }),
          userHasPermission: async (_input: {
            body: { userId: string; permissions: Record<string, string[]> };
          }): Promise<{ success: boolean }> => {
            throw new Error("permission check failed");
          },
        },
      },
    ];

    for (const item of cases) {
      const data = createModel();
      const errors: unknown[] = [];
      const app = new Elysia()
        .onError(({ error, set }) => {
          errors.push(error);
          set.status = 503;
          return { error: "Auth service unavailable" };
        })
        .use(
          rack("/products", {
            model: data.model,
            authorization: useBetterAuth({ auth: { api: item.api }, ...productAccess }),
          }),
        );

      const response = await send(app, "PATCH", "/products/1", {
        cookie,
        body: { name: "Should not apply" },
      });
      expect(response.status).toBe(503);
      expect(errors).toHaveLength(1);
      expect(String(errors[0])).toContain(item.message);
      expect(data.calls.update).toBe(0);
      expect(data.rows[0]!.name).toBe("Original");
    }
  });
});
