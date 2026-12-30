# Common workflows

Each section on this page solves one practical task. Apply the change in your application code, restart the server, and verify the result.

## Make a resource read-only

**Objective:** allow users to browse and read records without creating, editing, or deleting them.

**Prerequisites:** a working `rack()` resource.

**Steps:**

1. Set the write operations to `false`:

```ts [server.ts]
rack("/catalog/categories", {
  model: { drizzle: { db, table: categories } },
  operations: {
    create: false,
    replace: false,
    update: false,
    delete: false,
  },
});
```

2. Restart the server.

**Expected result:** the panel shows the table and `New record` disappears. Row edit and delete controls, restore, and the bulk bar are hidden. `POST`, `PUT`, `PATCH`, and `DELETE` return `404`.

**Common mistake:** disabling `list` as well. That also removes the panel and the `QUERY /data` route.

See [Rack resource § operations](/tools/rack#operations).

## Use a non-`id` primary key

**Objective:** address records by a column such as `slug` or `code`.

**Prerequisites:** the column is unique and exists in the table or worksheet.

**Steps:**

1. Set `settings.primaryKey`:

```ts [server.ts]
rack("/catalog/categories", {
  model: { drizzle: { db, table: categories } },
  settings: { primaryKey: "slug" },
});
```

For ExcelJS and Google Sheets you can instead set `model.exceljs.primaryKey` or `model.googleSheets.primaryKey`; the model-level value takes precedence over `settings.primaryKey`.

2. Restart the server.

**Expected result:** item routes use the configured key, for example:

```text [routes]
QUERY /catalog/categories/data/peripherals
PUT   /catalog/categories/peripherals
```

**Common mistake:** assuming the key is detected automatically. The default is always `id`. Spreadsheet adapters also require the primary key column to exist in the header row (except that create can add it when the sheet has no data rows).

## Enable soft delete

**Objective:** keep deleted rows in the database while hiding them from reads.

**Prerequisites:** the table has a nullable timestamp column. Spreadsheet adapters add the column header automatically if needed.

**Steps:**

1. Add a nullable timestamp column to your database table, for example `deletedAt`.
2. Enable soft delete and, if needed, name the column:

```ts [server.ts]
rack("/catalog/products", {
  model: { drizzle: { db, table: products } },
  settings: {
    softDelete: true,
    deletedAtField: "deletedAt",
  },
});
```

3. Restart the server.

**Expected result:** deleting a record writes the current timestamp to the column. List and detail requests exclude rows with a non-null timestamp. The delete response includes `"softDelete": true` because the setting was explicitly provided. The panel gains a `Show deleted` toggle and, when `update` is enabled and authorized, a `Restore` control.

**Common mistake:** enabling soft delete on a database table without the timestamp column. The delete request fails because the column does not exist. A database migration is your responsibility.

The only ways to write the deletion column are:

- `DELETE`, which sets the timestamp.
- `PATCH` with exactly one key, `{ [deletedAtField]: null }`, which restores a row when `update` is enabled and authorized.

`POST`, `PUT`, and other `PATCH` bodies that contain the deletion field return `403` after schema validation. Allow the restore shape in `validation.update` if you use update validation.

See [Rack resource § response data and soft delete](/tools/rack#response-data-and-soft-delete) and [Idempotency](/tools/idempotency) for related write behavior.

## Restore a soft-deleted record through the API

**Objective:** restore a hidden record without deleting and recreating it.

**Prerequisites:** `settings.softDelete` is enabled, `operations.update` is enabled, and the `update` authorization rule allows the request.

**Steps:**

1. Send a `PATCH` containing only the deletion field set to `null`:

```bash [terminal]
curl -X PATCH 'http://localhost:3000/catalog/products/1' \
  -H 'Content-Type: application/json' \
  -d '{"deletedAt":null}'
```

If you renamed `deletedAtField`, use that field name.

2. If you use `validation.update`, allow this exact shape. For example, with TypeBox:

```ts [server.ts]
validation: {
  update: t.Union([
    t.Partial(t.Object({ name: t.String(), price: t.Numeric() })),
    t.Object({ deletedAt: t.Null() }),
  ]),
}
```

**Expected result:** `200` with the restored row in `data`. A `PUT` cannot restore a row, and a `PATCH` that also changes other fields is rejected with `403` when it includes the deletion field.

**Common mistake:** omitting `operations.update` or the `update` rule. Restore uses the `update` permission, not `replace`.

## Organize the sidebar

**Objective:** group resources and nest related resources.

**Prerequisites:** each resource has a unique `metadata.id`.

**Steps:**

1. Give related resources the same `group`.
2. Use `order` to control position, lower first.
3. Use `parent` with the parent resource ID to nest children.

```ts [server.ts]
rack("/catalog/products", {
  model,
  metadata: {
    id: "products",
    label: "Product",
    pluralLabel: "Products",
    group: "Catalog",
    order: 1,
    icon: "package",
  },
});

rack("/catalog/variants", {
  model,
  metadata: {
    id: "variants",
    label: "Variant",
    pluralLabel: "Variants",
    group: "Catalog",
    order: 2,
    icon: "tags",
    parent: "products",
  },
});
```

4. Restart the server and open any panel or the dashboard.

**Expected result:** the sidebar shows a `Catalog` group with `Products`, and `Variants` nested under `Products`.

**Common mistake:** using a `parent` value that does not match a registered `metadata.id`. The resource appears at the top level instead. A parent denied by its `list` rule also makes an allowed child appear as a root node.

## Hide a resource from navigation

**Objective:** keep an API available without showing it in the sidebar or dashboard.

**Steps:**

1. Set `metadata.hidden` to `true`:

```ts [server.ts]
metadata: { id: "audit", hidden: true }
```

2. Restart the server.

**Expected result:** the resource disappears from the sidebar and dashboard. Its panel, if enabled, and its data routes still work when opened directly.

## Disable the panel but keep the API

**Objective:** expose only the JSON API for a resource.

**Steps:**

1. Set `page.enabled` to `false`:

```ts [server.ts]
rack("/catalog/products", {
  model,
  page: { enabled: false },
});
```

2. Restart the server.

**Expected result:** `GET /catalog/products` returns `404`. `QUERY /catalog/products/data` and the mutation routes work normally.

**Common mistake:** changing `page.path` and expecting the URL to change. `page.path` is a React page registry key, not a route. The panel is always mounted at the resource's `path`.

## Protect a resource and its panel

**Objective:** require a permission or a custom check before users can read or change records.

**Prerequisites:** your application has a way to determine permissions.

**Steps:**

1. Add authorization rules per operation.
2. Use a string when your application provides permissions through `app.decorate`, `app.state`, or a global `derive`.
3. Use a function when the check needs the request, record ID, or custom logic.

```ts [server.ts]
rack("/catalog/products", {
  model,
  authorization: {
    default: false,
    list: "products.view",
    detail: "products.view",
    create: "products.create",
    update: "products.update",
    delete: ({ permissions, id }) =>
      permissions?.includes("products.delete") === true && id !== "1",
  },
});
```

4. Provide the permission source in your application, for example:

```ts [server.ts]
app.decorate("permissions", ["products.view", "products.create"]);
```

**Expected result:** the panel page uses the `list` rule. The fallback denies unlisted operations, including PUT. DELETE requires `products.delete` and excludes record `1`. Denied requests return `403` with an error envelope.

**Common mistake:** relying on string rules without any permission source. When no trusted source is configured, string rules deny the request. The client-controlled `x-permissions` header is never trusted.

**Important:** the dashboard route and custom React pages do not have built-in authorization. Navigation is filtered by each resource's `list` rule, but protect the dashboard URL and custom pages separately if they must be private.

See [Authorization](/tools/authorization) for the complete rule semantics and `authorize()` helper.

## Customize the panel stylesheet

**Objective:** change colors or spacing without editing package files.

**Steps:**

1. Pass raw CSS or a file path to `reactPlugin`:

```ts [server.ts]
import { reactPlugin } from "elysia-rack/react";

app.use(
  reactPlugin({
    css: { content: ":root{--color-primary:#0055aa}" },
  }),
);
```

You can also point to a file:

```ts [server.ts]
app.use(reactPlugin({ css: { path: "./panel-overrides.css" } }));
```

2. Restart the server and reload the panel.

**Expected result:** `/__rack/panel.css` serves your override. The default stylesheet is served first and your custom CSS is appended after it, so custom rules cascade over the base. Prefer overriding semantic design tokens so dark mode continues to work.

**Common mistake:** passing a plain string path that does not exist. If a plain string is not a valid file and does not look like CSS (contains `{` or a newline), the default stylesheet is used. Use `{ path }` or `{ content }` to be explicit.

The custom CSS is cached after the first load per `reactPlugin()` instance; restart after changing it. See [React plugin](/tools/react-plugin#assets-and-css-overrides).

## Hide the donate link

**Objective:** remove the Ko-fi link from the panel and dashboard.

**Steps:**

1. Disable it for all panels and dashboards:

```ts [server.ts]
app.use(reactPlugin({ donate: false }));
```

Or disable it only for the dashboard:

```ts [server.ts]
app.use(dashboard({ title: "My Panel", donate: false }));
```

2. Restart the server.

**Expected result:** the footer no longer shows the donate link. The `reactPlugin` option sets a process-global default; a dashboard-level option overrides it for that dashboard.

## Make idempotency optional

**Objective:** allow create requests without an idempotency key.

**Steps:**

1. Set `required` to `false`:

```ts [server.ts]
rack("/catalog/products", {
  model,
  idempotency: { required: false },
});
```

2. Restart the server.

**Expected result:** `POST` without a key succeeds. Requests that include a key still use idempotency handling.

To remove idempotency handling entirely, set `enabled: false` instead. This skips the store, key requirement, and replay behavior.

See [Idempotency](/tools/idempotency).

## Use a shared idempotency store

**Objective:** share completed idempotency responses across application instances.

**Prerequisites:** a shared store such as Redis or a database table.

**Steps:**

1. Implement the store contract.
2. Pass it to `idempotency.store` and provide a verified caller scope for replay. In this example, `verifiedUserId` reads the identity established by your authentication middleware.
3. Use the same store from every instance.

```ts [server.ts]
import type { Rack } from "elysia-rack";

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

rack("/catalog/products", {
  model,
  idempotency: {
    store,
    ttl: 3600,
    scope: ({ request }) => verifiedCallerId(request),
  },
});
```

**Expected result:** a key used on one instance is recognized by the others. The stored record expires after the configured TTL.

**Concurrency limitation:** the `get`/`set` contract does not prevent simultaneous creates on different instances, even with a shared store. Strict deduplication requires additional atomic coordination around the create, such as a database constraint or a custom store with atomic reservation semantics.

**Upgrade note:** the `rack-v2/` key namespace differs from older releases. Retries across an upgrade can create a second row unless you pause creates for the longest TTL or migrate live records. See [Idempotency § concurrency and durability](/tools/idempotency#concurrency-and-durability).

## Add OpenAPI documentation

**Objective:** include the generated routes in an OpenAPI document.

**Prerequisites:** an OpenAPI plugin for Elysia, such as `@elysiajs/swagger`.

**Steps:**

1. Add `openapi` metadata to the resource:

```ts [server.ts]
openapi: {
  tags: ["Catalog"],
  description: "Product catalog",
  operations: {
    list: { summary: "List products", operationId: "listProducts" },
    create: { summary: "Create product" },
  },
},
```

2. Mount your OpenAPI plugin on the same Elysia application.

**Expected result:** the generated routes appear in the OpenAPI document with the configured tags, summaries, descriptions, and operation IDs.

**Common mistake:** expecting `openapi` to generate a document by itself. It only attaches Elysia route `detail` metadata.

See [OpenAPI metadata](/tools/openapi).

## Next steps

- [Advanced usage](/guides/advanced-usage): custom pages, registry helpers, and production deployment.
- [Tools overview](/tools/): per-tool configuration, behavior, and edge cases.
- [Configuration reference](/reference/configuration): exact option names and defaults.
