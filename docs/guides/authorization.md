# Authorization

Authorization in elysia-rack is application code, not a login system. Your app authenticates the caller and provides permission data. elysia-rack uses that data to allow or deny each CRUD operation and to build per-caller navigation.

To resolve permissions from Better Auth Admin roles, see [Use Better Auth Admin permissions with a rack](better-auth.md). The adapter is available from `elysia-rack/better-auth` since version 0.8.0.

Rules are configured in the top-level `authorization` option of `rack(path, options)`. They are not nested under `settings`.

## What a rule controls

Each operation has its own rule. Rules are evaluated independently.

| Operation | Routes it protects | Panel effect |
|---|---|---|
| `list` | `GET {path}` and `QUERY {path}/data` | Opens the panel and loads table rows |
| `detail` | `QUERY {path}/data/{pk}` | Loads one row for the detail and edit views |
| `create` | `POST {path}` | Saves a new row |
| `replace` | `PUT {path}/{pk}` | Replaces a row |
| `update` | `PATCH {path}/{pk}` | Patches a row, including soft-delete restore |
| `delete` | `DELETE {path}/{pk}` | Removes or soft-deletes a row |

`{pk}` is `settings.primaryKey` (`id` by default).

Operation rules decide whether a request may perform an operation. They do not filter rows by tenant, owner, or any other field. Add row-level scoping in the query or data layer when callers should only see or modify their own records.

Authorization callbacks run before the adapter operation, not in the same database transaction. If access depends on ownership or grants that can change concurrently, enforce the predicate atomically in the data layer (for example with row-level security or a conditional write). A separate callback lookup cannot guarantee that a later operation sees the same state. List rules also do not filter individual rows.

Item rules receive the route ID as text. Numeric Drizzle and Prisma IDs must use their canonical representation: aliases such as `01`, `+1`, and `1e0` do not resolve to ID `1`. Spreadsheet IDs are compared by their exact string representation. Prisma does not expose primary-key types to this adapter, so ambiguous numeric-looking text IDs are also rejected there.

With soft delete enabled, only DELETE can set the deletion timestamp. Restoring a record requires the `update` grant and a PATCH containing only the configured deletion field set to `null`. A `replace` grant alone cannot restore a record.

There are two ways to restrict an operation.

- `operations.<operation>: false` removes the route. The response is `404`.
- `authorization.<operation>` keeps the route but checks access. A denial is `403`.

`page.enabled: false` removes only the `GET {path}` panel page; the data API stays mounted.

## Rule types

Set `authorization.default` once, then override individual operations. An omitted operation inherits `default`. If both are omitted, access is allowed.

```ts
rack("/catalog/products", {
  model,
  authorization: {
    default: false,
    list: "products.view",
    detail: "products.view",
    create: "products.write",
    update: "products.write",
    replace: "products.write",
    delete: false,
  },
});
```

| Rule | Result |
|---|---|
| Omitted | Inherit `authorization.default`, or allow when there is no default |
| `true` | Allow |
| `false` | Deny with `403` |
| String | Require that permission from a server-trusted source |
| Function | Await it; only the boolean `true` allows, all other results deny with `403` |

Function rules may be synchronous or asynchronous.

### Function rule context

A function rule receives one object:

| Field | Type | Meaning |
|---|---|---|
| `operation` | `Rack.CrudOperation` | Operation being checked |
| `request` | `Request` | Incoming request |
| `id` | `string \| undefined` | Item ID on item routes; absent on collection routes |
| `resource` | `TModel` | Exact model object passed to `rack()` |
| `permissions` | `readonly string[] \| undefined` | Server-trusted permissions for this request |

The context does not include `store` or a `user` object. Read trusted session data in your own application code, or use `request` inside the function. Never trust a client-supplied role header as proof of identity.

```ts
authorization: {
  default: false,
  list: ({ permissions }) => (permissions?.includes("orders.view") ?? false),
  detail: async ({ id, permissions, request }) => {
    if (permissions?.includes("orders.admin") === true) return true;
    return id !== undefined && (await canAccessOrder(request, id));
  },
}
```

`canAccessOrder` is your application function. It should use a verified session and your database, not request headers alone.

## Provide permissions

String rules read permissions from server-trusted sources only:

1. `permissions` on the Elysia context, added with `derive` or `decorate`.
2. `permissions` in app state, added with `app.state("permissions", [...])`.

Use `derive` for per-request permissions:

```ts
import { Elysia } from "elysia";

const app = new Elysia()
  .derive(({ request }) => ({
    permissions: permissionsFor(request),
  }));
```

Use `decorate` when the list is static for the whole process:

```ts
app.decorate("permissions", ["products.view", "products.write"]);
```

`permissionsFor` must derive permissions from a verified session, token, or database lookup. The caller-controlled `x-permissions` header is never read. If no trusted source is present, a string rule denies the request. There is no allow-by-default fallback.

## End-to-end setup

The example below wires a permission source, mounts the dashboard, and protects two resources. `permissionsFor` and `canAccessOrder` come from your application.

```ts
import { Elysia } from "elysia";
import { dashboard, rack } from "elysia-rack";
import { reactPlugin } from "elysia-rack/react";

function permissionsFor(request: Request): string[] {
  const session = getSessionFromCookie(request.headers.get("cookie"));
  return session?.permissions ?? [];
}

const app = new Elysia()
  .use(reactPlugin())
  .derive(({ request }) => ({ permissions: permissionsFor(request) }))
  .use(dashboard({ title: "Shop" }))
  .use(
    rack("/catalog/products", {
      model: productsModel,
      metadata: { id: "products", label: "Product", group: "Catalog", order: 1 },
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
  )
  .use(
    rack("/catalog/orders", {
      model: ordersModel,
      metadata: { id: "orders", label: "Order", group: "Catalog", order: 2 },
      authorization: {
        default: false,
        list: "orders.view",
        detail: async ({ id, permissions, request }) => {
          if (permissions?.includes("orders.admin") === true) return true;
          return id !== undefined && (await canAccessOrder(request, id));
        },
        create: "orders.write",
        update: "orders.write",
        delete: false,
      },
    }),
  )
  .listen(3000);
```

Mount the permission source before the racks that use it. With the setup above:

- A caller without `products.view` gets `403` on both the product panel and `QUERY /catalog/products/data`.
- A caller with `products.view` but not `products.write` can open the product panel but gets `403` when creating or editing.
- No caller can delete products or orders because those rules are `false`.
- The dashboard and panel navigation show only resources whose `list` rule allows the current caller.

## Denial responses

A denial is a `403` response with a small JSON envelope.

A `false` or failing function rule returns:

```json
{ "error": "Forbidden", "operation": "delete" }
```

A `string` rule that is not satisfied returns the required permission:

```json
{
  "error": "Forbidden",
  "operation": "list",
  "requiredPermission": "products.view"
}
```

Check the `operation` field in client error handling. It names the rule that denied the request, not necessarily the route the user clicked.

The panel renders action buttons from `operations` flags. It does not receive per-caller rule results. A button can therefore be visible while its API call returns `403`; keep `operations` and `authorization` aligned for the experience you want.

## Dashboard and navigation filtering

`dashboard()` and the panel route filter navigation with `getMountedRackTree(context)` before rendering. Each mounted resource's `authorization.list` rule is evaluated against the same request context used by the data routes. Unauthorized resources are absent from the dashboard and panel navigation and from the rendered HTML.

The panel route checks its own `list` rule before building the tree, so that rule can run more than once per panel request. Dashboard and panel navigation also evaluate each mounted resource's `list` rule. Keep function rules free of side effects.

`getRackTree()` remains the raw, unfiltered registry helper. Use it for trusted server-side tooling. For request-scoped navigation in your own routes, use `getMountedRackTree(context)`:

```ts
import { getMountedRackTree } from "elysia-rack";

app.get("/my-nav", (context) => getMountedRackTree(context));
```

The built-in dashboard and panel use the same app-scoped helper. `getAuthorizedRackTree(ctx)` is also available when you intentionally want a trusted process-wide registry filtered by list policy across all registered apps.

Rules are also used for `list` on the panel page itself. The dashboard URL is not otherwise protected: if the shell itself must be private, protect that route in your application. Custom React pages are plain Elysia routes and need the same application-level protection.

`metadata.hidden` still removes a resource from the rendered navigation after authorization filtering. If a parent resource is denied but an authorized child has `metadata.parent` pointing to it, the child becomes a root node.

## Custom actions and custom pages

Custom action URLs are not covered by rack rules. Call the exported `authorize()` helper in the route that serves the action:

```ts
import { authorize } from "elysia-rack";

app.post("/catalog/products/:id/duplicate", async (context) => {
  const denied = await authorize("update", "products.write", {
    request: context.request,
    id: context.params.id,
    resource: productsModel,
    permissions: context.permissions,
    store: context.store,
  });
  if (denied) return denied;

  return duplicateProduct(context.params.id);
});
```

`authorize()` returns `null` when allowed, or the same `403` envelope used by rack routes. Use the operation name that matches the business action; `update` is common for duplicate and similar edits.

For a custom page that displays records, either protect the URL with your application middleware or call `authorize("list", rule, ctx)` before returning the page descriptor.

## Common recipes

| Goal | Configuration |
|---|---|
| Public reads, authenticated writes | `default: false`, `list: true`, `detail: true`, write rules as strings or functions |
| Read-only resource | `default: false`, `list: true`, `detail: true` |
| Static public reference data | Omit `authorization`; all operations allow |
| Hide from navigation but keep API | `metadata.hidden: true` |
| Remove a route entirely | `operations.<operation>: false` |
| Per-row ownership | Function rule using `id` and a verified session lookup |

## Verification checklist

- [ ] The permission source is mounted before the racks that use string rules.
- [ ] Every operation has an explicit rule, including `replace` if you support `PUT`, or a safe `authorization.default`.
- [ ] Denied requests return `403` with the expected `operation`.
- [ ] The dashboard and panel navigation show only resources the caller may list.
- [ ] Custom actions and custom pages have their own checks.
- [ ] The `QUERY` method is allowed through every proxy in front of the app.
