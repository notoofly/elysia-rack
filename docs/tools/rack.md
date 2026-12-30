# Rack resource

`rack()` is the main entry point of elysia-rack. It binds one model to a URL prefix, selects the matching adapter, registers the resource in the in-memory navigation registry, and mounts the enabled CRUD routes and panel page.

```ts [signature]
rack(path, options)
rack({ path, ...options })
```

## When to use it

Use `rack()` when you want to expose an existing Drizzle table, Prisma model delegate, ExcelJS worksheet, or Google Sheets worksheet as a JSON API, with an optional browser panel.

Do not use `rack()` for non-CRUD routes, login flows, or arbitrary database logic. Add those as ordinary Elysia routes and call [`authorize()`](/tools/authorization#custom-actions-and-pages) when they need to reuse a rack rule.

## Quick usage

::: code-group

```ts [server.ts]
import { Elysia } from "elysia";
import { dashboard, rack } from "elysia-rack";
import { reactPlugin } from "elysia-rack/react";
import { db } from "./db";
import { products } from "./schema";

const app = new Elysia()
  .use(reactPlugin())
  .use(dashboard({ title: "Shop Admin" }))
  .use(
    rack("/catalog/products", {
      model: { drizzle: { db, table: products } },
      metadata: {
        id: "products",
        label: "Product",
        pluralLabel: "Products",
        group: "Catalog",
      },
    }),
  );
```

```ts [resource.ts — reusable object form]
import { rack } from "elysia-rack";
import { db } from "./db";
import { products } from "./schema";

export const productRack = rack({
  path: "/catalog/products",
  model: { drizzle: { db, table: products } },
  metadata: { id: "products", label: "Product", pluralLabel: "Products" },
});
```

:::

## Configuration

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `path` | `string` | — | Ya | URL prefix for the resource, either as the first argument or as `path` in the object form. `rack()` throws `TypeError("rack options are required")` when called with a path and no options. |
| `model` | `Rack.CrudModel` | — | Ya | Selects exactly one adapter: `{ drizzle }`, `{ prisma }`, `{ exceljs }`, or `{ googleSheets }`. |
| `settings` | `Rack.CrudSettings` | see below | Tidak | Primary key, soft delete, and mutation response behavior. |
| `operations` | `Rack.CrudOperationsOptions` | all `true` | Tidak | Enables or removes each of the six CRUD operations. |
| `validation` | `Rack.CrudValidationOptions` | none | Tidak | Elysia/TypeBox schemas for request bodies and item params. |
| `authorization` | `Rack.CrudAuthorizationOptions` | allow all | Tidak | Per-operation rules, functions, and permission strings. See [Authorization](/tools/authorization). |
| `query` | `Rack.CrudQueryOptions` | see below | Tidak | Searchable, filterable, and sortable fields plus pagination. See [Query and filters](/tools/query). |
| `metadata` | `Rack.CrudMetadata` | `id` defaults to `path` | Tidak | Labels, icons, grouping, nesting, hidden fields, and field display config. |
| `actions` | `readonly Rack.CrudAction[]` | none | Tidak | Custom row or toolbar buttons rendered by the panel. |
| `page` | `Rack.CrudPageOptions` | `{ enabled: true, path: "/panel" }` | Tidak | Controls the panel page mounted at `GET {path}`. |
| `idempotency` | `Rack.CrudIdempotencyOptions` | enabled and required | Tidak | Create replay protection and storage. See [Idempotency](/tools/idempotency). |
| `openapi` | `Rack.CrudOpenAPIOptions` | none | Tidak | Route metadata for an OpenAPI plugin. See [OpenAPI metadata](/tools/openapi). |

### `settings`

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `primaryKey` | `string` | `"id"` | Tidak | Column used in item routes and lookups. It is not auto-detected. |
| `softDelete` | `boolean` | `false` | Tidak | Timestamp rows instead of removing them. Drizzle and Prisma require an existing nullable timestamp column; spreadsheet adapters add the header when needed. |
| `deletedAtField` | `string` | `"deletedAt"` | Tidak | Column used for the soft-delete timestamp and include-deleted filtering. |
| `returning` | `boolean` | not set (returns data) | Tidak | When `false`, mutation responses omit `data`. When explicitly set, mutation responses include a `returning` flag. |

### `operations`

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `list` | `boolean` | `true` | Tidak | Registers `GET {path}` (panel) and `QUERY {path}/data`. Disabling it removes both. |
| `detail` | `boolean` | `true` | Tidak | Registers `QUERY {path}/data/:{primaryKey}` and lets the panel edit dialog load a row. |
| `create` | `boolean` | `true` | Tidak | Registers `POST {path}` and the panel create control. |
| `replace` | `boolean` | `true` | Tidak | Registers `PUT {path}/:{primaryKey}`. |
| `update` | `boolean` | `true` | Tidak | Registers `PATCH {path}/:{primaryKey}` and enables panel edits, bulk updates, and soft-delete restore. |
| `delete` | `boolean` | `true` | Tidak | Registers `DELETE {path}/:{primaryKey}` and panel delete controls. |

### `validation`

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `create` | Elysia/TypeBox schema | none | Tidak | Validates the `POST` request body. |
| `replace` | Elysia/TypeBox schema | none | Tidak | Validates the `PUT` request body. |
| `update` | Elysia/TypeBox schema | none | Tidak | Validates the `PATCH` request body. |
| `params` | Elysia/TypeBox schema | none | Tidak | Validates item route params for detail, replace, update, and delete. |
| `query` | Elysia/TypeBox schema | none | Tidak | Validates the `QUERY /data` request body. |

### `metadata`

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `id` | `string` | mount `path` | Tidak | Unique resource ID, response `resource` value, and parent reference target. |
| `label` | `string` | none | Tidak | Singular display name. |
| `pluralLabel` | `string` | none | Tidak | Plural display name used in navigation and panel titles. |
| `group` | `string` | `"General"` | Tidak | Sidebar group name. |
| `parent` | `string` | none | Tidak | ID of another resource to nest under. Missing or self parents become roots. |
| `icon` | `string` | none | Tidak | Lucide icon name such as `package` or `ShoppingCart`. Also used for the panel favicon. |
| `order` | `number` | `0` | Tidak | Sort weight in navigation, lower first; ties use plural label, label, or ID. |
| `hidden` | `boolean` | `false` | Tidak | Hides the resource from sidebar and dashboard navigation; routes still work. |
| `hiddenFields` | `readonly string[]` | none | Tidak | Hides fields from table columns, forms, and the bulk field picker. |
| `fields` | `Partial<Record<string, CrudFieldConfig>>` | none | Tidak | Per-field display configuration keyed by field name. |

### `metadata.fields`

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `label` | `string` | field name | Tidak | Table header and form label. |
| `format` | `"text" \| "number" \| "currency" \| "date" \| "datetime" \| "boolean" \| "badge" \| "json"` | by field kind | Tidak | Cell and detail formatter. |
| `currency` | `string` | `"USD"` | Tidak | ISO 4217 code used when `format` is `"currency"`. |
| `readOnly` | `boolean` | `false` | Tidak | Shows the field in the table but hides it from create/edit forms. |
| `hideInTable` | `boolean` | `false` | Tidak | Hides the table column while keeping the field in forms. |
| `hideInForm` | `boolean` | `false` | Tidak | Hides the field from create/edit forms while keeping the table column. |
| `order` | `number` | field index | Tidak | Sort weight for fields and table columns, lower first. |
| `relation.options` | `readonly { value: string \| number; label: string }[]` | none | Tidak | Static options rendered as a select and filter control. |
| `relation.load` | `() => Promise<readonly { value: string \| number; label: string }[]>` | none | Tidak | Async options loader awaited while the panel renders. |

### `actions`

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `label` | `string` | — | Ya | Button text. |
| `href` | `string` | — | Ya | Target URL. `:id` is replaced with the row primary key. |
| `icon` | `string` | none | Tidak | Lucide icon name; rendered for toolbar actions only. |
| `method` | `string` | none | Tidak | When set, the panel calls `href` with `fetch` using this method and refreshes the table. |
| `confirm` | `string` | none | Tidak | Native confirmation prompt shown before a method action runs. |
| `scope` | `"row" \| "toolbar"` | `"row"` | Tidak | Places the action beside row buttons or in the page header. |

### `page`

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `path` | `string` | `"/panel"` | Tidak | React page registry key to render, not a URL. |
| `enabled` | `boolean` | `true` | Tidak | Set to `false` to remove `GET {path}` while keeping the data API. |
| `component` | `string` | none | Tidak | Type-level customization field; it is not currently applied by `rack()`. |

## Behavior and properties

### Routes

Item routes use `settings.primaryKey` as the parameter name. The default is `/:id`.

| Operation | Method and path | Notes |
|---|---|---|
| `list` | `GET {path}` | Panel HTML page when `operations.list` is enabled, `page.enabled` is not `false`, and `reactPlugin()` is mounted. |
| `list` | `QUERY {path}/data` | Returns `{ data, total, query, via: "QUERY", ... }`. |
| `detail` | `QUERY {path}/data/:{primaryKey}` | Returns the row or `404` `{ error: "Not Found", operation: "detail", id }`. |
| `create` | `POST {path}` | Returns `201`; idempotency rules apply by default. |
| `replace` | `PUT {path}/:{primaryKey}` | Calls the adapter's `replace`. |
| `update` | `PATCH {path}/:{primaryKey}` | Calls the adapter's `update`; also the only mutation that can restore a soft-deleted row. |
| `delete` | `DELETE {path}/:{primaryKey}` | Calls the adapter's `remove`; soft-deletes when enabled. |

Disabled operations are not registered. Requests to their routes return `404`.

### Registration, side effects, and mutability

- Calling `rack()` has two startup side effects: it registers the resource in the process-wide in-memory registry and mounts the enabled Elysia routes.
- `rack()` replaces any previous registry entry with the same `path`.
- The registry is in memory and not persisted. Register resources during startup, not during live requests.
- `metadata.parent`, `metadata.group`, and `metadata.order` affect only navigation and the dashboard.
- `metadata.hidden: true` removes the resource from rendered navigation but does not remove its routes.
- `metadata.fields.relation.load` runs while the panel renders. For hidden relation fields that are not explicitly `filterable`, the relation config is stripped before rendering, so the loader is skipped.
- `actions` are rendered by the panel. Row actions replace `:id` with the row primary key. Method actions run in the browser and refresh the table.

### Response data and soft delete

When `settings.returning` is omitted, mutation responses include the affected row in `data`. When it is `false`, adapters return no row data and responses omit `data`, though missing rows still return `404`. When `returning` is explicitly set, create, replace, and update responses include `returning: <value>`.

With `settings.softDelete: true`:

- `DELETE` writes a timestamp to `deletedAtField` instead of removing the row.
- List reads skip rows with a non-null timestamp unless the request sets `includeDeleted` to `true`, `"true"`, `1`, or `"1"` (the last two can come from a JSON body or URL). Detail reads always hide deleted rows.
- Restore is allowed only through `PATCH` with exactly one key: `{ [deletedAtField]: null }`, and only when `operations.update` is enabled and authorized.
- `POST`, `PUT`, and other `PATCH` writes that include the deletion field return `403` after schema validation.
- Deleting an already soft-deleted row returns `404` and preserves its original timestamp.
- Drizzle and Prisma tables must already have a nullable timestamp column; elysia-rack does not run migrations. ExcelJS and Google Sheets add the deletion column header when needed.

### Errors and performance

| Condition | Result |
|---|---|
| `rack("/products")` without options | Throws `TypeError("rack options are required")` |
| Validation failure | `422` |
| Authorization denial | `403` with `{ error: "Forbidden", operation, ... }` |
| Operation or panel disabled | `404` |
| Missing row or unresolvable item ID | `404` with `{ error: "Not Found", operation, id }` |
| Create without a required idempotency key | `400` with `{ error: "<Header> header is required", operation: "create" }` |
| Unscoped duplicate create key | `409` with `{ error: "Idempotency key already in use", operation: "create" }` |
| Idempotency store full | `503` with `{ error: "Idempotency store is full", operation: "create" }` |

Performance is adapter-driven. Drizzle and Prisma delegate filtering, sorting, and pagination to the database or client; spreadsheet adapters read the worksheet and process queries in memory. Panel rendering awaits `describe()` and any relation loaders, so keep custom loaders fast and cached.

## Examples

::: code-group

```ts [base.ts — Drizzle resource]
import { Elysia } from "elysia";
import { rack } from "elysia-rack";
import { db, products } from "./db";

const app = new Elysia().use(
  rack("/catalog/products", {
    model: { drizzle: { db, table: products } },
    metadata: { id: "products", label: "Product", pluralLabel: "Products" },
  }),
);
```

```ts [advanced.ts — metadata, validation, actions, soft delete]
import { Elysia, t } from "elysia";
import { rack } from "elysia-rack";
import { db, products } from "./db";

const app = new Elysia().use(
  rack("/catalog/products", {
    model: { drizzle: { db, table: products } },
    settings: { softDelete: true, deletedAtField: "deletedAt" },
    operations: { delete: true },
    validation: {
      create: t.Object({
        name: t.String({ minLength: 2 }),
        price: t.Numeric({ minimum: 0 }),
      }),
      update: t.Partial(
        t.Object({ name: t.String(), price: t.Numeric({ minimum: 0 }) }),
      ),
    },
    metadata: {
      id: "products",
      label: "Product",
      pluralLabel: "Products",
      group: "Catalog",
      order: 1,
      icon: "package",
      hiddenFields: ["internalCost"],
      fields: {
        price: { format: "currency", currency: "USD" },
        categoryId: {
          label: "Category",
          relation: {
            options: [
              { value: 1, label: "Shoes" },
              { value: 2, label: "Accessories" },
            ],
          },
        },
      },
    },
    actions: [
      {
        label: "Duplicate",
        href: "/catalog/products/:id/duplicate",
        method: "POST",
        confirm: "Duplicate this product?",
        icon: "copy",
      },
      {
        label: "Import CSV",
        href: "/catalog/products/import",
        scope: "toolbar",
      },
    ],
    page: { enabled: true },
  }),
);
```

```ts [multi-config.ts — reusable resource configs]
import { rack } from "elysia-rack";
import { db, categories, products } from "./db";

const resources = [
  {
    path: "/catalog/products",
    model: { drizzle: { db, table: products } },
    metadata: { id: "products", label: "Product", group: "Catalog", order: 1 },
  },
  {
    path: "/catalog/categories",
    model: { drizzle: { db, table: categories } },
    metadata: { id: "categories", label: "Category", group: "Catalog", order: 2 },
  },
] as const;

const app = new Elysia().use(rack(resources[0])).use(rack(resources[1]));
```

```ts [edge-case.ts — read-only API without panel]
import { Elysia } from "elysia";
import { rack } from "elysia-rack";
import { db, products } from "./db";

const app = new Elysia().use(
  rack("/catalog/products", {
    model: { drizzle: { db, table: products } },
    page: { enabled: false },
    operations: {
      create: false,
      replace: false,
      update: false,
      delete: false,
    },
  }),
);
```

:::

## Gotchas and best practices

::: warning Top-level options are siblings
`authorization`, `query`, `idempotency`, `validation`, `metadata`, `actions`, `page`, and `openapi` are top-level options of `rack()`. They are not nested under `settings`.
:::

::: tip Default operations are destructive
All six operations are enabled by default. Set explicit `operations` and `authorization` rules for any resource that should not allow public or authenticated writes.
:::

::: danger Soft delete still needs a real column
Add a nullable timestamp column before enabling `softDelete` with Drizzle or Prisma; spreadsheet adapters can add the header but still need an existing workbook or sheet. A `PATCH` restore body must contain only the deletion field set to `null`, and your `validation.update` schema must allow that shape. `POST` and `PUT` bodies must omit the deletion field.
:::

::: info Panel path versus URL
`page.path` is a React page registry key, not a route. The panel is mounted at the resource path `GET {path}`. Use `page: { enabled: false }` to remove it without disabling `QUERY /data` or mutations.
:::

::: warning Custom actions are not protected
The rack's `authorization` rules do not wrap custom action URLs. Protect the route serving each action, for example with [`authorize()`](/tools/authorization#custom-actions-and-pages).
:::

## Related

- [Dashboard](/tools/dashboard)
- [React plugin](/tools/react-plugin)
- [Query and filters](/tools/query)
- [Authorization](/tools/authorization)
- [Idempotency](/tools/idempotency)
- [OpenAPI metadata](/tools/openapi)
- [Configuration reference](/reference/configuration)
