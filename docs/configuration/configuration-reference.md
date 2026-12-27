# Configuration reference

This page lists every user-facing option. All options are passed in TypeScript code. Restart the application after any change.

## `rack(path, options)` or `rack({ path, ...options })`

`path` is the URL prefix for the resource, for example `/catalog/products`. Both call forms accept the keys below. The single-object form includes `path` and `model` in one reusable configuration.

```ts
const config = {
  path: "/catalog/products",
  model: { drizzle: { db, table: products } },
  authorization: { default: false, list: "products.view" },
};
app.use(rack(config));
```

| Option | Type | Default | Purpose |
|---|---|---|---|
| `model` | Drizzle, Prisma, ExcelJS, or Google Sheets model object | Required | Selects the adapter and data source |
| `settings` | object | See below | Primary key, soft delete, and response data |
| `operations` | object | All enabled | Turns individual routes on or off |
| `validation` | object | None | Elysia or TypeBox schemas per operation |
| `authorization` | object | Allow all | Access rules per operation |
| `query` | object | See below | Search, filter, sort, and pagination rules |
| `metadata` | object | Path as ID | Labels, icons, grouping, and navigation |
| `page` | object | Panel enabled | Panel page behavior |
| `idempotency` | object | Keys required | Create request replay protection |
| `openapi` | object | None | Route metadata for an OpenAPI generator |

## `model`

Model shapes are mutually exclusive.

Drizzle:

```ts
model: {
  drizzle: {
    db,                 // drizzle(...) database instance
    table: products,    // Drizzle table object
  },
}
```

Prisma:

```ts
model: {
  prisma: {
    client: prisma,        // Prisma client
    model: prisma.product, // model delegate used for queries
  },
}
```

ExcelJS:

```ts
model: {
  exceljs: {
    file: "./data/products.xlsx", // or workbook
    workbook,                      // in-memory Workbook instance
    worksheet: "Products",
    primaryKey: "id",              // optional, defaults to settings.primaryKey/"id"
    headerRow: 1,                  // optional
    persist: true,                 // optional, default true when file is set
    createWorksheet: false,        // optional
  },
}
```

Google Sheets:

```ts
model: {
  googleSheets: {
    auth,                          // GoogleAuth/OAuth2Client/pre-authed client
    spreadsheetId: "...",
    worksheet: "Products",
    primaryKey: "id",              // optional
    headerRow: 1,                  // optional
    metadataCacheTtl: 30_000,      // optional ms, 0 disables cache
  },
}
```

The Drizzle adapter inspects table columns to build panel forms. Prisma does not expose schema at runtime. Spreadsheet adapters infer fields from headers/sample rows when possible; use `metadata.fields` for explicit labels/formats.

## `settings`

| Key | Type | Default | Meaning |
|---|---|---|---|
| `primaryKey` | string | `"id"` | Column used for item routes and lookups |
| `returning` | boolean | Not set | Whether mutations include the row in `data` |
| `softDelete` | boolean | `false` | Timestamp rows instead of deleting them |
| `deletedAtField` | string | `"deletedAt"` | Column used for the soft delete timestamp |

### `primaryKey`

The primary key is not detected from the ORM schema. Set it when the key column is not named `id`.

Example with a slug primary key:

```ts
rack("/catalog/categories", {
  model: { drizzle: { db, table: categories } },
  settings: { primaryKey: "slug" },
});
```

Item routes become `/catalog/categories/:slug`, and detail requests use the same key.

### `returning`

When `returning` is not set, mutation responses include the affected row in `data`.

When `returning` is `false`, responses omit `data`. When `returning` is `true`, responses include `"returning": true`.

### `softDelete`

When `softDelete` is `true`, delete requests write a timestamp to `deletedAtField` instead of removing the row. List and detail requests skip rows that have a non-null value in that column.

The table must have a nullable timestamp column with the configured name. This option does not add the column for you.

```ts
settings: {
  softDelete: true,
  deletedAtField: "deletedAt",
}
```

The panel adds a `Show deleted` toggle (sets `includeDeleted=true` on list queries) and a `Restore` button on deleted rows. Only DELETE can set the timestamp. Restore requires an enabled, authorized PATCH with exactly `{ "deletedAt": null }` (use the configured field name). Allow this shape in your update schema if you support restore. POST and PUT must omit the deletion field. The rack returns 403 for other writes to that field after schema validation.

## `operations`

Every operation is enabled by default. Set an operation to `false` to remove its route and its panel control.

| Key | Route | Default |
|---|---|---|
| `list` | `QUERY {path}/data` and the panel page | `true` |
| `detail` | `QUERY {path}/data/:id` | `true` |
| `create` | `POST {path}` | `true` |
| `replace` | `PUT {path}/:id` | `true` |
| `update` | `PATCH {path}/:id` | `true` |
| `delete` | `DELETE {path}/:id` | `true` |

Example, read-only resource:

```ts
operations: {
  create: false,
  replace: false,
  update: false,
  delete: false,
}
```

Notes:

- Disabling `list` also disables the panel page.
- The edit dialog loads data through the `detail` route.
- The edit dialog saves with `PATCH`. Keep `update` enabled if users should be able to edit from the panel.
- Disabling an operation makes its route return `404`.

## `validation`

Values are Elysia or TypeBox schemas. Validation failures return HTTP `422`.

| Key | Applied to |
|---|---|
| `create` | `POST` request body |
| `replace` | `PUT` request body |
| `update` | `PATCH` request body |
| `params` | Item routes, including detail, replace, update, and delete |
| `query` | `QUERY /data` request body |

Example:

```ts
import { t } from "elysia";

validation: {
  create: t.Object({
    name: t.String({ minLength: 3 }),
    price: t.Numeric({ minimum: 0 }),
  }),
  update: t.Partial(t.Object({
    name: t.String(),
    price: t.Numeric({ minimum: 0 }),
  })),
  params: t.Object({ id: t.String() }),
}
```

Validation checks the shape of the data. It does not enforce ownership or business rules. Implement those in authorization functions or your database layer.

## `authorization`

For a full guide with permission sources, denial responses, and navigation filtering, see [Authorization](../guides/authorization.md). For Better Auth Admin roles, see [Use Better Auth Admin permissions with a rack](../guides/better-auth.md) (available from `elysia-rack/better-auth` since version 0.8.0).

Each operation uses its explicit rule, then falls back to `default`. If both are omitted, access is allowed. Operation rules do not filter rows by tenant or owner; add row-level scoping in your query or data layer.

```ts
authorization: {
  default: false,
  list: true,
  detail: "products.view",
  create: "products.create",
  update: "products.update",
  delete: async ({ request }) => request.headers.get("x-api-key") === "secret",
}
```

| Rule | Effect |
|---|---|
| Omitted | Inherit the default |
| `true` | Allow |
| `false` | Deny with `403` |
| String | Require the named permission |
| Function | Call it and allow only when the result is the boolean `true` |

### String permissions

A string rule is checked against these server-trusted sources, in order:

1. `permissions` decorated on the Elysia context, for example `app.decorate("permissions", ["products.view"])`.
2. `permissions` stored with `app.state("permissions", ["products.view"])`.

The caller-controlled `x-permissions` request header is never trusted and cannot satisfy a string rule. If neither source is present, the request is denied with `403` (fail closed). Mount a permission source before using string rules.

Use `app.derive` for request-scoped permissions. If the `derive` lives inside a named Elysia plugin, pass `{ as: "global" }` and mount the plugin before routes that read permissions; `.decorate("permissions", fn)` stores the function itself instead of an array.

### Function rules

A function rule receives an object with:

| Field | Meaning |
|---|---|
| `operation` | The operation being checked |
| `request` | The incoming `Request` object |
| `id` | The item ID for item routes, otherwise `undefined` |
| `resource` | The model object passed to `rack()` |
| `permissions` | Server-trusted permission list for this request, if configured |

Return the boolean `true` to allow; any other result denies with `403`.

### Panel access and navigation

The panel page uses the `list` rule. Dashboard and panel navigation include only mounted resources whose `list` rule allows the request, using the same app-scoped lookup as `getMountedRackTree(context)`. The dashboard URL and custom pages are plain Elysia routes without a built-in authorization check; protect them in your application when needed.

## `query`

Controls what clients may search, filter, sort, and paginate.

```ts
query: {
  searchable: ["name", "sku"],
  filterable: ["status", "categoryId"],
  sortable: ["name", "price", "createdAt"],
  defaultSort: { field: "createdAt", direction: "desc" },
  pagination: { default: 20, max: 100 },
}
```

| Key | Type | Default | Meaning |
|---|---|---|---|
| `searchable` | string array | Not set | Fields used by the `search` parameter |
| `filterable` | string array | Not set | Fields allowed as filters |
| `sortable` | string array | Not set | Fields allowed in `sort` |
| `defaultSort` | object | Not set | Sort used when no valid sort is requested |
| `pagination.default` | number | `20` | Records per page when `limit` is omitted |
| `pagination.max` | number | `100` | Maximum allowed page size |

Behavior:

- If `searchable` is omitted or empty, the `search` parameter has no effect.
- If `filterable` is omitted, any non-reserved parameter is accepted as a filter. If it is set, unlisted filters are silently ignored.
- If `sortable` is omitted, any field name is accepted as a sort field.
- If a requested sort is not allowed, `defaultSort` is used instead.
- If `defaultSort` is omitted, no sorting is applied unless a valid sort is requested.
- Page numbers start at 1. Non-integer, non-finite, and unsafe values fall back to page 1.
- Page size is clamped between 1 and `pagination.max`. Non-integer, non-finite, and unsafe limits become 1.

### List parameters

| Parameter | Meaning |
|---|---|
| `search` | Text search across `searchable` fields |
| `sort` | Field to sort by |
| `order` or `direction` | `asc` or `desc` |
| `page` | Page number, starting at 1 |
| `limit` or `perPage` | Page size |
| `includeDeleted` | Include soft-deleted rows when `softDelete` is enabled |
| Any other key | A filter, subject to `filterable` |

Reserved keys are `search`, `sort`, `order`, `direction`, `page`, `limit`, `perPage`, and `includeDeleted`. Every other key is a filter candidate.

When a filter value is an array, it is treated as a multi-value filter. Send arrays in the JSON request body, not in the URL.

## `metadata`

Controls labels, icons, and navigation.

```ts
metadata: {
  id: "products",
  label: "Product",
  pluralLabel: "Products",
  group: "Catalog",
  parent: "catalog-root",
  icon: "package",
  order: 1,
  hidden: false,
  hiddenFields: ["cost"],
  fields: {
    name: { label: "Product name", order: 1 },
    price: { format: "currency", currency: "USD" },
    cost: { hideInTable: true },
    categoryId: { relation: { options: [{ value: 1, label: "Shoes" }] } },
  },
}
```

| Key | Type | Default | Meaning |
|---|---|---|---|
| `id` | string | Mount path | Unique resource ID and response `resource` value |
| `label` | string | None | Singular display name |
| `pluralLabel` | string | None | Plural display name used in the sidebar |
| `group` | string | `"General"` | Sidebar group name |
| `parent` | string | None | ID of another resource to nest under |
| `icon` | string | None | Lucide icon name such as `package` or `ShoppingCart` |
| `order` | number | `0` | Sort order within the group, lower first |
| `hidden` | boolean | `false` | Hide from the sidebar and dashboard |
| `hiddenFields` | string[] | None | Hide fields from the table, forms and bulk picker. An explicit `filterable` entry still exposes filter options. |
| `fields` | object | None | Per-field display config keyed by field name (see below) |

### `metadata.fields`

| Key | Type | Default | Meaning |
|---|---|---|---|
| `label` | string | Field name | Table header and form label |
| `format` | `"text"` \| `"number"` \| `"currency"` \| `"date"` \| `"datetime"` \| `"boolean"` \| `"badge"` \| `"json"` | By kind | Cell/detail formatter |
| `currency` | string | `"USD"` | ISO code for `format: "currency"` |
| `readOnly` | boolean | `false` | Show in table, hide from create/edit forms |
| `hideInTable` | boolean | `false` | Hide the column but keep it editable in forms |
| `hideInForm` | boolean | `false` | Hide from create/edit forms but keep the column |
| `order` | number | Field index | Sort weight, lower first |
| `relation.options` | array of `{ value, label }` | None | Static select options for a relation field |
| `relation.load` | `async () => options` | None | Async options loader resolved while the panel renders |

Behavior:

- Resources with the same `group` appear together. Groups are sorted by name.
- A `parent` that is not registered makes the resource a root item.
- Children are sorted by `order`, then by label.
- `hidden` removes a resource from navigation, but its routes continue to work.
- Unknown icon names render as text instead of an icon.
- `icon` is also emitted as an inline SVG favicon in the page `<head>`.

## `actions`

Extra custom buttons rendered in the generated panel.

| Key | Type | Default | Meaning |
|---|---|---|---|
| `label` | string | Required | Button text |
| `href` | string | Required | Target URL; `:id` is replaced with the row primary key |
| `icon` | string | None | Lucide icon name (toolbar actions only) |
| `method` | string | None | When set, the action runs via `fetch` and refreshes the table; otherwise it is a plain link |
| `confirm` | string | None | Native confirmation prompt before a `method` action runs |
| `scope` | `"row"` \| `"toolbar"` | `"row"` | Row actions sit beside Edit/Delete; toolbar actions sit in the page header |

Custom action URLs are not covered by the rack's `authorization` options. Apply `authorize()` or your own guard inside the route that serves the action.

## `page`

Controls the panel page mounted at `GET {path}`.

| Key | Type | Default | Meaning |
|---|---|---|---|
| `path` | string | `"/panel"` | React page registry key to render |
| `enabled` | boolean | `true` | Set to `false` to remove the panel page |
| `component` | string | None | Declared per-resource page customization (a type-level field; not yet applied by `rack()`). |

`page.path` is a key in the React page registry, not an additional URL. The panel is always mounted at the resource path. To render a custom component, register a page under a new key and point `page.path` (or `page.component`) at it.

Disabling the panel keeps the data API available.

## `idempotency`

Controls replay protection for `POST` create requests.

| Key | Type | Default | Meaning |
|---|---|---|---|
| `enabled` | boolean | `true` | Enable or disable idempotency handling |
| `required` | boolean | `true` | Reject creates that have no key |
| `header` | string | `"Idempotency-Key"` | Header that carries the client key |
| `ttl` | number | `86400` | Replay window in seconds |
| `store` | object | In-memory store | Custom shared store |
| `scope` | sync or async function | none | Derive a server-trusted caller scope from a verified principal and tenant |

Behavior:

- Keys are scoped per resource, so the same key can be used on different resources.
- When `scope` returns a value, keys are also scoped per caller: two callers that send the same key do not see each other's stored response.
- Without `scope`, the first successful request stores only a conflict marker. A duplicate during processing or within the TTL returns `409`, even if the store still contains a response from an older release. Callers can still collide on a shared key.
- With a verified scope, a retry returns the stored status and body with the header `Idempotent-Replayed: true`. Concurrent retries for the same caller and key on one rack instance wait for the first insert.
- The default memory store holds up to 1,000 pending and live keys per rack, with up to 100 keys per verified caller scope. Set both limits with `createMemoryIdempotencyStore(maxEntries, maxEntriesPerScope)`. At capacity it purges expired records and returns `503` before an insert if no slot is available. Existing records survive until expiry or process restart. Unscoped requests share a single namespace, so the per-caller limit requires a verified scope.
- The create and store write are separate operations. If the create succeeds but the store write fails or the process stops before it completes, a retry may create another record. For a durable exactly-once guarantee, coordinate the idempotency record and create atomically in the application data layer.

For authenticated applications, resolve identity from your verified session. This example uses an application-provided session lookup and includes both tenant and user IDs.

```ts
idempotency: {
  scope: async ({ request }) => {
    const session = await verifiedSessionFor(request);
    if (!session) return undefined;
    return JSON.stringify([session.tenantId, session.userId]);
  },
}
```

`verifiedSessionFor` must validate the session server-side. Never derive a replay scope from a user-supplied header, request body, or unverified token claim. Keep the identity stable across retries and distinct across callers. A configured callback that cannot resolve an identity returns 403 for keyed POST requests.

Custom store contract:

```ts
import type { Rack } from "elysia-rack";

const store: Rack.CrudIdempotencyStore = {
  async get(key) {
    return undefined; // return the stored record or undefined
  },
  async set(key, record, ttlSeconds) {
    // store the record and honor ttlSeconds
  },
};
```

The store receives opaque keys scoped to the resource and, when configured, to the caller. It must honor the TTL. A configured scope callback must return a nonblank string from a verified identity for keyed requests or the rack returns HTTP 403. Switching from shared keys to caller scopes creates new keys, so allow outstanding retries to finish before that switch.

Bounded stores can implement `tryReserve(key)` after a cache miss. Return a synchronous cleanup function to accept the insert, or `undefined` to return 503. The rack calls cleanup on both success and failure. Cleanup should release only an outstanding reservation and preserve a completed record.

**Upgrading a durable store.** The versioned `rack-v2/` namespace uses an encoded tuple of resource, caller scope, and client key. Existing entries in the older delimiter-based format expire under their original TTL. A retry across the upgrade can execute a create again. For a cutover that preserves replay guarantees, pause creates across all instances for the longest outstanding TTL before switching versions, or migrate live records using independently recorded resource, scope, and client key values. Preserve their remaining TTL and switch all writers together. The old key alone cannot reliably recover its components.

## `openapi`

Adds metadata to the generated Elysia routes. It does not generate an OpenAPI document by itself. Use an OpenAPI plugin such as `@elysiajs/swagger` to expose one.

```ts
openapi: {
  tags: ["Catalog"],
  description: "Product catalog",
  operations: {
    list: { summary: "List products", operationId: "listProducts" },
    create: { summary: "Create product" },
    detail: { description: "Fetch one product" },
  },
}
```

| Key | Meaning |
|---|---|
| `tags` | Tags applied to all routes for the resource |
| `description` | Resource-level description |
| `operations` | Per-operation overrides |

Per-operation values override the resource-level values. If `openapi.tags` is omitted, the adapter falls back to `metadata.label`, then `metadata.id`, then no tag.

## `dashboard(options)`

| Option | Type | Default | Meaning |
|---|---|---|---|
| `path` | string | `"/"` | URL where the dashboard is mounted |
| `title` | string | `"Panel"` | Title shown in the dashboard header and sidebar |
| `pagePath` | string | `"/dashboard"` | React page registry key to render |
| `donate` | boolean | `true` | Show or hide the Ko-fi link |

The dashboard renders every registered resource as a table with a sidebar. It reads the registry when the page is rendered, so resources can be registered before or after the dashboard is mounted.

The dashboard has no built-in authorization. Protect its path in your application if it should not be public.

## `reactPlugin(options)`

| Option | Type | Default | Meaning |
|---|---|---|---|
| `pages` | object or array | Built-in pages | Additional React pages, merged with the defaults |
| `views` | array | None | Pages auto-mounted at their `path`; `page()` is not needed for these. Each entry: `{ path, component, props? }` |
| `css` | string or object | `dist/panel.css` | Override the panel stylesheet |
| `panelCss` | string or object | None | Alias for `css` |
| `donate` | boolean | `true` | Show or hide the Ko-fi link globally |

The built-in page keys are:

- `"/dashboard"`
- `"/panel"`

Custom pages are merged with these defaults. If a custom page uses the same key, the custom page wins.

The plugin serves these assets:

| URL | Source |
|---|---|
| `/__rack/panel.css` | `dist/panel.css` or your override |
| `/__rack/panel-app.js` | `dist/panel-app.js` |
| `/__rack/panel-theme.js` | `dist/panel-theme.js` |

Static assets are cached by the browser for one hour. If an asset is missing, the route returns `404`.

### CSS override forms

```ts
reactPlugin({ css: "./my-panel.css" });
reactPlugin({ css: { path: "./my-panel.css" } });
reactPlugin({ css: { content: ":root{--color-primary:#c00}" } });
reactPlugin({ panelCss: "body{padding:0}" });
```

| Form | Behavior |
|---|---|
| Plain string | Used as a file if the file exists, otherwise served as raw CSS when it contains `{` or a newline |
| `{ path }` | Always treated as a file path |
| `{ content }` | Always treated as raw CSS |
| Missing or unreadable file | Falls back to the default stylesheet |

Custom CSS is **appended** after the default `panel.css`, so custom rules cascade over and override specific tokens or rules without losing the base panel styles. It does not replace the default stylesheet.

## `page(path, props)`

`page()` describes a page for `reactPlugin()` to render. Custom routes can return it:

```ts
import { page } from "elysia-rack/react";

new Elysia()
  .use(reactPlugin())
  .get("/hello", () => page("/hello", { name: "Ada" }));
```

The first argument is a key in the page registry. The second argument is passed to the React component as props.

## Registry helpers

Use `getMountedRackTree(ctx)` with the complete Elysia request context for custom navigation. The built-in dashboard and panel use this same app-scoped helper.

| Helper | Returns |
|---|---|
| `listRacks()` | All registrations in registration order |
| `getRack(id)` | One registration by `metadata.id`, or `undefined` |
| `getRackTree()` | Nested tree sorted by `order` then label |
| `getMountedRackTree(ctx)` | Tree of rack plugins mounted on the serving app that allow this request to list |
| `getAuthorizedRackTree(ctx)` | Trusted process-wide lookup filtered by list policy across all registered apps |
| `flatRackTree()` | Depth-first list of registrations |
| `buildRackTree(racks)` | Tree built from an explicit registration list |
| `clearRacks()` | Clears the registry, mainly for tests |

The registry lives in memory and is filled when `rack()` runs during startup. It is not persisted.

## Exported utilities

These helpers are exported from `elysia-rack` and are useful when you need direct access to the adapter layer or the idempotency store.

### Data adapters

| Export | Source | Purpose |
|---|---|---|
| `drizzleAdapter` | `elysia-rack` | Drizzle ORM adapter (Postgres, SQLite, …) |
| `prismaAdapter` | `elysia-rack` | Prisma adapter |
| `exceljsAdapter` | `elysia-rack` / `elysia-rack/exceljs` | ExcelJS workbook/file adapter |
| `googleSheetsAdapter` | `elysia-rack` / `elysia-rack/google-sheets` | Google Sheets API adapter |
| `getAdapter(model)` | `elysia-rack` | Returns the `CrudAdapter` for a model |
| `resolveAdapter(model)` | `elysia-rack` | Returns adapter name for a model |

Each adapter implements the `CrudAdapter` contract: `describe`, `list`, `detail`, `create`, `replace`, `update`, and `remove`. The `rack()` function selects the adapter automatically based on the `model` shape.

### Idempotency store

| Export | Source | Purpose |
|---|---|---|
| `createMemoryIdempotencyStore(maxEntries?)` | `elysia-rack` | In-memory store with a hard limit of 1,000 pending and live keys by default |

Pass the result to `idempotency.store` to control capacity or share a store within one process. Set `maxEntries` to a positive safe integer. The limit counts keys, so memory usage also depends on response size. Direct calls to `set` throw `RangeError` when a new key would exceed the limit. A durable shared store can replay scoped responses across instances and restarts. Concurrent creates across instances require atomic coordination around the insert.

### React page utilities

| Export | Source | Purpose |
|---|---|---|
| `page(path, props)` | `elysia-rack/react` | Describes a React page to render from a custom route |
| `lazyPage(loader)` | `elysia-rack/react` | Marks a `() => import(...)` loader as lazy so it is not treated as a component |
| `pages` | `elysia-rack/react` | Built-in page registry with `"/dashboard"` and `"/panel"` |
