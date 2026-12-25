# Use Better Auth Admin permissions with a rack

Available on the unreleased feature branch based on 0.8.0. The example uses Better Auth 1.7.32. Import `useBetterAuth` from `elysia-rack/better-auth` on the server.

If your application already defines roles and statements, use those definitions. Here is a product policy for a new application:

```ts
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

Configure the server's Admin plugin with the same `ac` and roles. For example, an application using the built-in admin and user roles can add the two product roles with `admin({ ac, roles: { ...defaultRoles, reader, editor } })`. Import `admin` from `better-auth/plugins` and `defaultRoles` from `better-auth/plugins/admin/access`. Assign the appropriate role through your application's existing user administration flow.

```ts
import { rack } from "elysia-rack";
import { useBetterAuth } from "elysia-rack/better-auth";
import { auth } from "./auth";
import { productAccess } from "./permissions";
import { db, products } from "./db";

export const productRack = rack("/products", {
  model: { drizzle: { db, table: products } },
  authorization: useBetterAuth({ auth, ...productAccess }),
});
```

Mount the rack with `app.use(productRack)`. It reads the caller's session using the incoming request headers, then checks the mapped permission for that user's ID. A reader can list products and open the panel. An editor can also update a product. Removing the editor's update grant in Better Auth changes the result with the same rack configuration.

Missing sessions, denied permissions, and unmapped operations return `403`. A service error propagates to the server's error handler before the data operation runs. Dashboard navigation uses the list permission. Product permissions apply to the operation across the resource; scope queries in your data layer when users should see only their own rows.
