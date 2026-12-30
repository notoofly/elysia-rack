# Better Auth Admin

`useBetterAuth()` from `elysia-rack/better-auth` turns Better Auth Admin roles and grants into `rack()` authorization rules. Statements, roles, and grants are defined once in Better Auth. The rack maps its six operations to actions from that policy, so changing a user's grant does not require changing the rack configuration.

The example integration was verified with Better Auth `1.7.32` and Elysia `1.4.34`. The adapter is available since elysia-rack `0.8.0`.

## When to use it

Use `useBetterAuth()` when your application already uses the [Better Auth Admin plugin](https://better-auth.com/docs/plugins/admin) and wants rack operation permissions to follow Better Auth's access-control roles and grants.

Do not use it when:

- You do not use Better Auth or its Admin plugin. Use [authorization](/tools/authorization) directly.
- You need row-level filtering. Better Auth decisions here are per operation (list, detail, create, replace, update, delete); they do not filter records by owner or tenant.
- You need login, signup, or role assignment. Keep those in Better Auth and your application. Initializing the adapter does not change roles or write grants to the database.
- You want client-side imports. Import the adapter and `RackAccessPolicy` on the server only; they are not exported from the root `elysia-rack` entry.

## Quick usage

Define statements, roles, and the rack mapping in one module:

```ts [permissions.ts]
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

Configure the Admin plugin with the same access controller and roles. Spread `...defaultRoles` so the built-in `admin` and `user` roles remain available alongside the product roles:

```ts [auth.ts]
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

Use the adapter in the rack configuration:

```ts [server.ts]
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

`auth.handler` is mounted the same way as in Better Auth's Elysia integration. No additional Elysia middleware is needed for the rack. Login screens, account creation, and role assignment belong to your application; assign `reader` or `editor` with Better Auth's Admin API or your existing user administration flow.

## Configuration

`useBetterAuth(options)` returns a `Rack.CrudAuthorizationOptions` object that you pass directly to `rack({ authorization })`.

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `auth` | Better Auth instance with Admin plugin (`auth.api.getSession` and `auth.api.userHasPermission` functions) | — | Ya | Better Auth instance used to resolve the session and evaluate the permission for every mapped operation. |
| `resource` | `string` (nonblank) | — | Ya | Better Auth access-control resource name, paired with the actions declared in your statements. Must match the resource key used by `createAccessControl`. |
| `actions` | `Partial<Record<"list" \| "detail" \| "create" \| "replace" \| "update" \| "delete", string>>` | — (required; an empty object denies all operations) | Ya | Object mapping rack operations to Better Auth action names for `resource`. Each mapped action must be a nonblank string. Operations omitted from the object are explicitly denied with `false`. |

### Operation mapping

| Rack operation | Protected route or behavior | When omitted from `actions` |
|---|---|---|
| `list` | Panel page, `QUERY {path}/data`, and navigation visibility | `false` |
| `detail` | `QUERY {path}/data/:{primaryKey}` | `false` |
| `create` | `POST {path}` | `false` |
| `replace` | `PUT {path}/:{primaryKey}` | `false` |
| `update` | `PATCH {path}/:{primaryKey}`, including soft-delete restore | `false` |
| `delete` | `DELETE {path}/:{primaryKey}` | `false` |

`RackAccessPolicy<typeof statements>` is a TypeScript type helper that keeps the resource name paired with its declared actions. Using `satisfies RackAccessPolicy<typeof statements>` makes a misspelled resource or an action from another resource a compile-time error.

## Behavior and properties

### Decision flow

For every request to a mapped operation, the returned function rule:

1. Calls `auth.api.getSession({ headers: request.headers })` with the incoming request headers.
2. If there is no valid session, returns `false`, which produces `403`.
3. Calls `auth.api.userHasPermission({ body: { userId: session.user.id, permissions: { [resource]: [action] } } })`.
4. Allows the operation only when `decision.success === true`. A denial object `{ success: false, error: ... }` is truthy, but the adapter checks the boolean property, so it denies with `403`.

The mapping is not a grant. In the quick usage example, `reader` can list and read details because Better Auth grants `product.read`; `editor` can also update because it has `product.update`. A signed-in user without the mapped product grant is denied. `create`, `replace`, and `delete` are omitted, so they are always denied with `403` even for an editor. If you remove `product.update` from `editor`, the next request is denied without changing the rack configuration.

### Side effects, mutability, and performance

- `useBetterAuth()` only validates options and builds functions. It does not write roles, grants, users, or sessions, and it does not read the database at configuration time.
- Session and permission checks run on every request to a mapped operation. Decisions are not cached or shared across requests, users, or resources.
- The session lookup follows the behavior of the Better Auth instance you pass, including any session or cookie cache configured there.
- A request can make two Better Auth API calls per checked operation. Navigation filtering can run `list` checks for multiple mounted resources on panel and dashboard requests, so keep Better Auth access checks performant.
- `list` protects the panel page, `QUERY /data`, and the panel/dashboard navigation tree. Detail and mutations use their own rules.
- Operation permissions do not filter rows by tenant, owner, or any other field. Add row-level scoping in your query or data layer.
- The panel response does not include the session cookie or session object.
- Errors from `getSession` or `userHasPermission` propagate to your Elysia error handler and stop the operation before its data handler runs. They are not converted to `403`.

### Validation errors

Invalid `useBetterAuth()` arguments throw a `TypeError` synchronously when the rack is configured:

| Condition | Error message |
|---|---|
| `auth.api.getSession` or `auth.api.userHasPermission` is not a function | `useBetterAuth requires a Better Auth instance with the Admin plugin` |
| `resource` is not a string or is blank after trimming | `Better Auth resource must have a name` |
| `actions` is not a non-null object | `Better Auth actions must be an object` |
| A mapped action is not a string or is blank | `Better Auth action for <operation> must have a name` |

## Examples

::: code-group

```ts [base.ts — map read and update operations]
import { useBetterAuth } from "elysia-rack/better-auth";
import { auth } from "./auth";

rack("/products", {
  model: { drizzle: { db, table: products } },
  authorization: useBetterAuth({
    auth,
    resource: "product",
    actions: {
      list: "read",
      detail: "read",
      update: "update",
    },
  }),
});
```

```ts [advanced.ts — complete operation map with a typed policy]
import type { RackAccessPolicy } from "elysia-rack/better-auth";
import { useBetterAuth } from "elysia-rack/better-auth";
import { auth } from "./auth";
import type { statements } from "./permissions";

const productPolicy = {
  resource: "product",
  actions: {
    list: "read",
    detail: "read",
    create: "create",
    replace: "update",
    update: "update",
    delete: "delete",
  },
} as const satisfies RackAccessPolicy<typeof statements>;

rack("/products", {
  model: { drizzle: { db, table: products } },
  authorization: useBetterAuth({ auth, ...productPolicy }),
});
```

```ts [multi-config.ts — share one Better Auth instance across resources]
import { useBetterAuth } from "elysia-rack/better-auth";
import { auth } from "./auth";

const app = new Elysia()
  .mount(auth.handler)
  .use(
    rack("/catalog/products", {
      model: { drizzle: { db, table: products } },
      authorization: useBetterAuth({
        auth,
        resource: "product",
        actions: {
          list: "read",
          detail: "read",
          create: "create",
          replace: "update",
          update: "update",
          delete: "delete",
        },
      }),
    }),
  )
  .use(
    rack("/catalog/orders", {
      model: { drizzle: { db, table: orders } },
      authorization: useBetterAuth({
        auth,
        resource: "order",
        actions: {
          list: "read",
          detail: "read",
          update: "update",
        },
      }),
    }),
  );
```

```ts [edge-case.ts — omitted operations and invalid configuration]
import { useBetterAuth } from "elysia-rack/better-auth";

// create, replace, and delete are omitted -> always denied with 403.
const rules = useBetterAuth({
  auth,
  resource: "product",
  actions: { list: "read", detail: "read", update: "update" },
});

// Synchronous TypeError when misconfigured:
// useBetterAuth({ auth: {}, resource: "product", actions: {} });
// -> "useBetterAuth requires a Better Auth instance with the Admin plugin"
// useBetterAuth({ auth, resource: " ", actions: {} });
// -> "Better Auth resource must have a name"
// useBetterAuth({ auth, resource: "product", actions: { list: " " } });
// -> "Better Auth action for list must have a name"
```

:::

## Gotchas and best practices

::: warning Unmapped operations are denied, not allowed
The returned object sets all six operations explicitly. Any operation you omit from `actions` is `false`, even `replace`, which is easy to forget when you map `update`. You do not need to set `authorization.default`; it would not override these explicit rules.
:::

::: danger Define permissions in Better Auth, not in rack code
Keep the access controller, roles, and `useBetterAuth` action mapping consistent. The rack only asks Better Auth whether the signed-in user has the named permission. It does not grant permissions or filter rows.
:::

::: info Import from the server subpath
Import `useBetterAuth` and `RackAccessPolicy` from `elysia-rack/better-auth`. They are not exported by `elysia-rack` or `elysia-rack/react`. Keep the module on the server; do not bundle policy code into browser code.
:::

::: warning Check errors separately from denials
A failed session lookup or permission API call propagates as an error (typically `500`), while a missing session or denied permission returns `403`. Add application error handling if Better Auth availability failures need a custom response.
:::

::: tip Protect the dashboard and custom pages separately
`useBetterAuth` rules apply to rack operations and navigation filtering. The dashboard URL and custom React pages still need their own protection in your Elysia application.
:::

## Related

- [Authorization](/tools/authorization)
- [Rack resource](/tools/rack)
- [Dashboard](/tools/dashboard)
- [API routes and responses](/reference/api-routes)
- [Exports and types](/reference/exports)
