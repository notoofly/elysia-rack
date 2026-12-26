# Use Better Auth Admin permissions with a rack

**Unreleased.** No published package version includes `elysia-rack/better-auth` yet. The example was verified with Better Auth `1.7.32` and Elysia `1.4.34`.

`useBetterAuth()` turns Better Auth Admin roles and grants into `rack()` authorization rules. Statements, roles, and grants are defined once in Better Auth. The rack only maps its six operations to actions from that policy, so changing a user's grant does not require changing the rack configuration. Initializing the adapter does not change roles or write grants to the database.

Import `useBetterAuth` and the `RackAccessPolicy` type from `elysia-rack/better-auth` on the server. They are not part of the root `elysia-rack` entry.

## Define the policy once

Put the statements, access control, roles, and Rack mapping in the same module. If your application already defines statements and roles, import those definitions instead.

```ts
// permissions.ts
import { createAccessControl } from "better-auth/plugins/access";
import { defaultStatements } from "better-auth/plugins/admin/access";
import type { RackAccessPolicy } from "elysia-rack/better-auth";

export const statements = {
  ...defaultStatements,
  product: ["read", "update"],
} as const;

export const ac = createAccessControl(statements);
export const reader = ac.newRole({ product: ["read"] });
export const editor = ac.newRole({ product: ["read", "update"] });

export const productAccess = {
  resource: "product",
  actions: { list: "read", detail: "read", update: "update" },
} as const satisfies RackAccessPolicy<typeof statements>;
```

The `satisfies RackAccessPolicy<typeof statements>` check pairs the resource name with the actions declared for that resource. A misspelled resource or an action from another resource is a TypeScript error. The six operation keys are `list`, `detail`, `create`, `replace`, `update`, and `delete`; operations omitted from `actions` are set to `false`.

## Configure the Admin plugin and the rack

Pass the same `ac` and roles to the server's Admin plugin. Spread `...defaultRoles` so the built-in `admin` and `user` roles remain available when you add the product roles. Use your application's existing Better Auth database setup.

```ts
// auth.ts
import { betterAuth } from "better-auth";
import { admin } from "better-auth/plugins";
import { defaultRoles } from "better-auth/plugins/admin/access";
import { database } from "./db";
import { ac, editor, reader } from "./permissions";

export const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL,
  secret: process.env.BETTER_AUTH_SECRET,
  database,
  emailAndPassword: { enabled: true },
  plugins: [
    admin({
      ac,
      roles: { ...defaultRoles, reader, editor },
      // Optional: choose the role new accounts receive.
      // defaultRole: "reader",
    }),
  ],
});
```

Login screens, account creation, and role assignment belong to your application. Assign `reader` or `editor` with Better Auth's Admin API or your existing user administration flow.

```ts
// server.ts
import { Elysia } from "elysia";
import { dashboard, rack } from "elysia-rack";
import { useBetterAuth } from "elysia-rack/better-auth";
import { auth } from "./auth";
import { db, products } from "./db";
import { productAccess } from "./permissions";

const productRack = rack("/products", {
  model: { drizzle: { db, table: products } },
  authorization: useBetterAuth({ auth, ...productAccess }),
});

export const app = new Elysia()
  .mount(auth.handler)
  .use(dashboard())
  .use(productRack);
```

`auth.handler` is mounted the same way as in [Better Auth's Elysia integration](https://better-auth.com/docs/integrations/elysia). No additional Elysia middleware is needed for the rack. `./db` above is your application's existing database module; Better Auth and the rack both use the database connection your app already configures.

## How decisions are made

For each mapped operation, the rule uses the incoming request:

1. Calls `auth.api.getSession({ headers: request.headers })`. Without a valid session, the operation is denied with `403`.
2. Calls `auth.api.userHasPermission({ body: { userId, permissions: { [resource]: [action] } } })` with the user ID from the session.
3. Allows the operation only when `decision.success === true`. A denial object from Better Auth is `{ success: false, error: ... }`, which is truthy; the adapter checks the boolean property instead of the object.

The mapping is not a grant. In the example, `reader` can list and read details because Better Auth grants `product.read`, while `editor` can also update because it has `product.update`. A signed-in user without the mapped product grant is denied. `create`, `replace`, and `delete` are unmapped in the example, so they are always denied with `403` even for an editor. If you remove `product.update` from the `editor` role in Better Auth, the next request is denied with the same rack configuration.

Errors from `getSession` or `userHasPermission` propagate to your Elysia error handler and stop the operation before its data handler runs. Session lookups follow the session and cache behavior of the Better Auth instance you pass; the adapter does not share decisions across requests, users, or resources.

`list` protects the panel page, `QUERY /products/data`, and dashboard/sidebar navigation. Detail and mutations use their own rules. Operation permissions do not filter rows by tenant, owner, or any other row field. Add row-level scoping in your query or data layer when users should only see their own records. The panel response does not include the session cookie or session object.
