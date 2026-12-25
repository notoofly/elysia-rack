import { describe, expect, it } from "bun:test";
import { betterAuth } from "better-auth";
import { admin } from "better-auth/plugins";
import { createAccessControl } from "better-auth/plugins/access";
import { defaultStatements } from "better-auth/plugins/admin/access";
import { memoryAdapter } from "better-auth/adapters/memory";
import { useBetterAuth, type RackAccessPolicy } from "../src/rack/better-auth.ts";
import { Elysia } from "elysia";
import { dashboard, rack, type Rack } from "../src/rack/index.ts";

const statements = { ...defaultStatements, product: ["read", "update"] } as const;
const ac = createAccessControl(statements);
const policy = {
  resource: "product",
  actions: { list: "read", detail: "read", update: "update" },
} as const satisfies RackAccessPolicy<typeof statements>;

function setup(editable: boolean) {
  const auth = betterAuth({
    baseURL: "http://localhost:3000",
    secret: "a-long-test-only-secret-for-integration-tests",
    database: memoryAdapter({ user: [], session: [], verification: [], account: [] }),
    emailAndPassword: { enabled: true },
    plugins: [admin({ ac, defaultRole: "member", roles: {
      member: ac.newRole({ product: editable ? ["read", "update"] : ["read"] }),
      admin: ac.newRole(statements),
    } })],
  });
  const authorization = useBetterAuth({ auth, ...policy });
  if (false) {
    // @ts-expect-error product has no revoke action
    useBetterAuth({ auth, resource: "product", actions: { update: "revoke" } });
    // @ts-expect-error a plain Better Auth instance has no Admin permission API
    useBetterAuth({ auth: betterAuth({}), ...policy });
    // @ts-expect-error operation names come from Rack
    useBetterAuth({ auth, resource: "product", actions: { save: "update" } });
    // @ts-expect-error unknown resource
    useBetterAuth({ auth, resource: "inventory", actions: {} });
  }
  const rows = [{ id: 1, name: "Original" }];
  const model = { prisma: { client: {}, model: {
    findFirst: async () => rows[0], findMany: async () => rows, count: async () => rows.length,
    update: async () => { rows[0]!.name = "Edited"; return rows[0]; },
  } } } satisfies Rack.CrudModel;
  return { auth, rows, app: new Elysia().use(dashboard()).use(rack("/products", { model, authorization })) };
}

describe("Better Auth Admin authorization", () => {
  for (const editable of [false, true]) {
    it(`uses the configured role grants (update: ${editable})`, async () => {
      const { auth, app, rows } = setup(editable);
      const url = "http://localhost:3000/products";
      const send = (method: string, path: string, cookie = "") =>
        app.handle(new Request(url + path, { method, headers: { cookie } }));
      const navigation = async (cookie: string) => (await app.handle(new Request(
        "http://localhost:3000/", { headers: { cookie } },
      ))).json();
      expect((await navigation("")).props.racks).toHaveLength(0);
      expect((await send("QUERY", "/data")).status).toBe(403);
      const signup = await auth.api.signUpEmail({ body: {
        name: "Test", email: "member@example.com", password: "test-only-password",
      }, asResponse: true });
      expect(signup.status).toBe(200);
      const cookie = signup.headers.getSetCookie().map(v => v.split(";")[0]).join("; ");
      expect((await send("QUERY", "/data", cookie)).status).toBe(200);
      expect((await navigation(cookie)).props.racks).toHaveLength(1);
      expect((await send("GET", "", cookie)).status).toBe(200);
      expect((await send("QUERY", "/data/1", cookie)).status).toBe(200);
      for (const [method, path] of [["POST", ""], ["PUT", "/1"], ["DELETE", "/1"]] as const) {
        expect((await send(method, path, cookie)).status).toBe(403);
      }
      expect((await send("PATCH", "/1", cookie)).status).toBe(editable ? 200 : 403);
      expect(rows[0]!.name).toBe(editable ? "Edited" : "Original");
    });
  }
});
