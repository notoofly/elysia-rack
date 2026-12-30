# Authorization

Authorization in elysia-rack is application code, not a login system. Your application authenticates the caller and provides server-trusted permission data; elysia-rack uses that data to allow or deny each CRUD operation, filter navigation, and support guarded custom routes through `authorize()`.

## When to use it

Use `authorization` whenever some callers may perform only some operations on a resource, or when you want the sidebar and dashboard to hide resources the caller cannot list.

Do not use it for:

- **Authentication.** elysia-rack has no login flow, session system, or user management. Authenticate callers in your application first.
- **Row-level security.** Operation rules decide whether a request may perform an operation. They do not filter rows by owner, tenant, or any other field. Enforce row predicates in your database, adapter, or query layer.
- **Protecting custom routes.** The dashboard route, custom React pages, and custom action URLs are plain Elysia routes. Use your own middleware or call `authorize()` inside them.
- **Hiding routes from existence.** `authorization: false` returns `403`. Use `operations.<operation>: false` to remove a route so it returns `404`.

## Quick usage

```ts [server.ts]
import { Elysia } from "elysia";
import { rack } from "elysia-rack";

const app = new Elysia()
  .derive(({ request }) => ({
    permissions: permissionsFor(request), // server-verified session -> string[]
  }))
  .use(
    rack("/catalog/products", {
      model: { drizzle: { db, table: products } },
      authorization: {
        default: false,
        list: "products.view",
        detail: "products.view",
        create: "products.write",
        replace: "products.write",
        update: "products.write",
        delete: false,
      },
    }),
  );
```

`permissionsFor` must derive permissions from a verified session, token, or database lookup, not from a client-supplied role header.

## Configuration

### `authorization` option

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `default` | `boolean \| string \| ((ctx) => boolean \| Promise<boolean>)` | `undefined` | Tidak | Fallback rule for operations without an explicit rule. When omitted too, the operation is allowed. |
| `list` | same as `default` | inherits `default` | Tidak | Protects the panel page, `QUERY {path}/data`, and resource visibility in filtered navigation. |
| `detail` | same as `default` | inherits `default` | Tidak | Protects `QUERY {path}/data/:{primaryKey}`. The panel edit dialog loads rows through this operation. |
| `create` | same as `default` | inherits `default` | Tidak | Protects `POST {path}`. |
| `replace` | same as `default` | inherits `default` | Tidak | Protects `PUT {path}/:{primaryKey}`. |
| `update` | same as `default` | inherits `default` | Tidak | Protects `PATCH {path}/:{primaryKey}`, including soft-delete restore. |
| `delete` | same as `default` | inherits `default` | Tidak | Protects `DELETE {path}/:{primaryKey}`. |

Explicit operation rules take precedence over `default`. If both are omitted, access is allowed.

### Rule forms

| Rule | Result |
|---|---|
| `undefined` (omitted) | Inherit `authorization.default`, or allow when there is no default |
| `true` | Allow |
| `false` | Deny with `403` |
| `string` | Require that exact permission from a server-trusted permission source |
| `function` | Await the function; only the boolean `true` allows, every other result denies with `403` |

### Function rule context

| Field | Type | Meaning |
|---|---|---|
| `operation` | `"list" \| "detail" \| "create" \| "replace" \| "update" \| "delete"` | Operation being checked |
| `request` | `Request` | Incoming request |
| `id` | `string \| undefined` | Item ID on item routes as route text; absent on collection routes |
| `resource` | `TModel` | Exact model object passed to `rack()` |
| `permissions` | `readonly string[] \| undefined` | Server-trusted permission list resolved for this request |
| `store` | not provided | The callback context does not include request `store` or a user object; use `request` and your own lookup |

### Permission sources

String rules read server-trusted permissions from two places:

| Priority | Source | How to provide it |
|---|---|---|
| 1 | `permissions` on the Elysia request context | `app.derive(...)` returning `{ permissions: [...] }`, or `app.decorate("permissions", [...])` for a static list |
| 2 | `store.permissions` | Application state with a string array, for example `app.state("permissions", [...])` |

The caller-controlled `x-permissions` header is never read. If neither source contains the required permission, a string rule denies with `403` (fail closed).

Use `derive` for per-request permissions:

```ts [server.ts]
const app = new Elysia().derive(({ request }) => ({
  permissions: permissionsFor(request),
}));
```

For a static process-wide list:

```ts [server.ts]
app.decorate("permissions", ["products.view", "products.write"]);
```

If you place `derive` in a named Elysia plugin, pass `{ as: "global" }` and mount it before the routes that read permissions. `app.decorate("permissions", fn)` stores the function itself, not an array, so string rules will not find a permission list there.

### `authorize()` helper

`authorize(operation, rule, ctx)` is async and resolves a rule outside `rack()` routes. It resolves to `null` when allowed or the same `403` response envelope used by rack routes.

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `operation` | `CrudOperation` | — | Ya | Operation name included in the denial envelope. |
| `rule` | `CrudAuthorizationRule \| undefined` | — | Ya | Rule to evaluate. `undefined` or `true` allows; `false` denies; a string requires a trusted permission; a function must return `true`. |
| `ctx.request` | `Request` | — | Ya | Incoming request, passed to function rules. |
| `ctx.id` | `string` | `undefined` | Tidak | Record ID for item operations, passed to function rules. |
| `ctx.resource` | `TModel` | — | Ya | Model object, passed to function rules as `resource`. |
| `ctx.permissions` | `readonly string[]` | `undefined` | Tidak | Server-trusted permissions. Also accepted from `ctx.store.permissions` when this is absent. |
| `ctx.store` | `Record<string, JsonValue>` | `undefined` | Tidak | Elysia request store used only as a fallback permission source (`store.permissions` must be a string array). It is not passed to function rule callbacks. |

## Behavior and properties

### Evaluation order and side effects

- Rules are evaluated per request before the adapter operation runs. Authorization runs before idempotency handling, so a denied create does not read, reserve, or write an idempotency record.
- A function rule may be synchronous or asynchronous. elysia-rack awaits it and allows only when the resolved value is strictly `true`. `truthy` objects, strings, numbers, and `undefined` deny.
- Errors thrown by a function rule propagate to your Elysia error handler; they do not become a `403`.
- Authorization callbacks run outside the adapter operation, not in the same database transaction. For ownership or mutable grants, enforce the predicate atomically in the data layer (row-level security or conditional writes).
- Item rules receive the route ID as a string. Numeric Drizzle and Prisma IDs must use canonical text: aliases such as `01`, `+1`, and `1e0` do not resolve to ID `1`. Spreadsheet IDs are compared as exact strings.
- Rules do not filter rows. A listed operation returns the same rows for every authorized caller unless your query or adapter layer adds scoping.

### Denial responses and errors

```json [permission string denial]
{
  "error": "Forbidden",
  "operation": "list",
  "requiredPermission": "products.view"
}
```

`false` or a non-`true` function result returns `403` with `{ "error": "Forbidden", "operation": "<operation>" }`. A missing permission from a string rule includes `requiredPermission`.

| Condition | Result |
|---|---|
| Explicit rule missing and `default` missing | Allow |
| `false` rule | `403` |
| String rule with no trusted permission source | `403` with `requiredPermission`; fail closed |
| String rule with permission absent from source | `403` with `requiredPermission` |
| Function returns `true` | Allow |
| Function returns anything else | `403` |
| Function throws | Error propagates to Elysia error handler |
| `operations.<op>: false` | Route is not registered; request returns `404` |

### Mutability and performance

- Authorization options are captured when `rack()` runs. Changing rules requires restarting the server.
- Rule functions run per request and can run more than once on panel or dashboard requests while navigation trees are built. Keep them pure, fast, and free of writes; cache expensive permission lookups in your application.
- Authorization runs before the adapter operation and outside any database transaction. A rule that checks mutable data can race with the write it guards.
- The rack does not cache allow or deny decisions.

### Authorization and the panel

- The panel page (`GET {path}`) checks the `list` rule before rendering.
- The edit dialog needs `detail` to load a row and `update` to save with `PATCH`. It does not need `replace`.
- Soft-delete restore uses the `update` rule and `operations.update`. A `replace` grant cannot restore a row.
- The panel renders action controls from `operations` flags, not per-caller rule results. A button can be visible while its API call returns `403`. Keep `operations` and `authorization` aligned for the experience you want.
- `dashboard()` and the panel build navigation with `getMountedRackTree(context)`, which opens the panel or dashboard request's own app context and includes a mounted resource only when its `list` rule allows that request. Deleted or unauthorized resources are absent from rendered HTML navigation.
- The panel evaluates its own `list` rule and then evaluates mounted resources' `list` rules while building the tree, so a `list` function can run more than once per page request. Keep rules side-effect free and fast.
- `metadata.hidden: true` still removes a resource from rendered navigation after authorization filtering.
- If a parent resource is denied by its `list` rule but an authorized child points `metadata.parent` at it, the child becomes a root node.
- The dashboard route itself and custom React pages are **not** authorization-gated. Protect those routes in your application if they must be private.
- `getAuthorizedRackTree(context)` is a separate helper that filters the process-wide registry by list policy across all registered apps. Prefer `getMountedRackTree(context)` for request-scoped navigation.

### Custom actions and pages

Custom action URLs declared in `actions` are not wrapped by rack authorization. Call `authorize()` in the route that serves the action, using the host Elysia context's request, params, permissions, and store.

## Examples

::: code-group

```ts [base.ts — default-deny with permissions]
import { Elysia } from "elysia";
import { rack } from "elysia-rack";

const app = new Elysia()
  .derive(({ request }) => ({ permissions: permissionsFor(request) }))
  .use(
    rack("/catalog/products", {
      model: { drizzle: { db, table: products } },
      authorization: {
        default: false,
        list: "products.view",
        detail: "products.view",
        create: "products.write",
        replace: "products.write",
        update: "products.write",
        delete: false,
      },
    }),
  );
```

```ts [advanced.ts — function rules and request context]
import { Elysia } from "elysia";
import { rack } from "elysia-rack";

const app = new Elysia()
  .derive(({ request }) => ({ permissions: permissionsFor(request) }))
  .use(
    rack("/catalog/orders", {
      model: { drizzle: { db, table: orders } },
      authorization: {
        default: false,
        list: ({ permissions }) => permissions?.includes("orders.view") ?? false,
        detail: async ({ id, permissions, request }) => {
          if (permissions?.includes("orders.admin") === true) return true;
          return id !== undefined && (await canAccessOrder(request, id));
        },
        create: "orders.write",
        update: "orders.write",
        delete: ({ permissions }) => permissions?.includes("orders.delete") === true,
      },
    }),
  );
```

```ts [multi-config.ts — shared rule factory]
import { rack } from "elysia-rack";

function readWriteRules(prefix: string) {
  return {
    default: false,
    list: `${prefix}.view`,
    detail: `${prefix}.view`,
    create: `${prefix}.write`,
    replace: `${prefix}.write`,
    update: `${prefix}.write`,
    delete: `${prefix}.delete`,
  } as const;
}

const app = new Elysia()
  .derive(({ request }) => ({ permissions: permissionsFor(request) }))
  .use(
    rack("/catalog/products", {
      model: { drizzle: { db, table: products } },
      authorization: readWriteRules("products"),
    }),
  )
  .use(
    rack("/catalog/categories", {
      model: { drizzle: { db, table: categories } },
      authorization: readWriteRules("categories"),
    }),
  );
```

```ts [edge-case.ts — protect a custom action with authorize()]
import { authorize } from "elysia-rack";

app.post("/catalog/products/:id/duplicate", async (context) => {
  const denied = await authorize("update", "products.write", {
    request: context.request,
    id: context.params.id,
    resource: { drizzle: { db, table: products } },
    permissions: context.permissions,
    store: context.store,
  });
  if (denied) return denied;

  return duplicateProduct(context.params.id);
});
```

:::

## Common recipes

| Goal | Configuration |
|---|---|
| Public reads, protected writes | `default: false`, `list: true`, `detail: true`, write rules as strings or functions |
| Read-only resource | `default: false`, `list: true`, `detail: true` |
| Static public reference data | Omit `authorization`; all operations allow |
| Hide from navigation but keep API | `metadata.hidden: true` |
| Remove a route entirely | `operations.<operation>: false` |
| Per-row ownership | Function rule using `id` and a verified session lookup |

::: tip Verification checklist
- Permission source mounted before racks that use string rules.
- Every operation has an explicit rule (including `replace` if `PUT` is enabled) or a safe `authorization.default`.
- Denied requests return `403` with the expected `operation`.
- Dashboard and panel navigation show only resources the caller may list.
- Custom actions and custom pages have their own checks.
- The `QUERY` method is allowed through every proxy in front of the app.
:::

## Gotchas and best practices

::: warning Always set a safe default for guarded resources
Set `authorization.default: false` (or provide every operation) so a newly added operation is not accidentally public. `PUT` is easy to forget: it has its own `replace` rule and does not inherit `update`.
:::

::: danger Never trust client headers as permissions
String rules ignore `x-permissions` and any client-supplied role header. Derive `permissions` from a verified session or server lookup. Function rules should do the same.
:::

::: warning Navigation filtering is not route protection
The dashboard route and custom pages render even when no resources are visible. Add your own authentication or network restriction when the shell or custom pages must be private.
:::

::: info Operation rules are not row filters
Authorization decides whether a caller may call an operation at all. To restrict orders to the current tenant or owner, add predicates in your database layer or custom adapter/query handling.
:::

::: tip Keep list rules cheap and side-effect free
The panel and dashboard may evaluate `list` rules multiple times per request while building the navigation tree.
:::

## Related

- [Better Auth Admin](/tools/better-auth)
- [Rack resource](/tools/rack)
- [Dashboard](/tools/dashboard)
- [React plugin](/tools/react-plugin)
- [API routes and responses](/reference/api-routes)
- [Exports and types](/reference/exports)
