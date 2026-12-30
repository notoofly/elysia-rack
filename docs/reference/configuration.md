# Configuration reference

This page lists every user-facing option in elysia-rack `0.8.5`. All options are passed in TypeScript code to `rack()`, `dashboard()`, or `reactPlugin()`. There is no configuration file, CLI, or environment variable namespace. Restart the application after changing any option.

For behavior, side effects, errors, and examples per tool, follow the links to the [Tools](/tools/) pages.

## `rack(path, options)` or `rack({ path, ...options })`

`rack()` mounts one resource at a URL prefix. Both call forms accept the options below; the single-object form includes `path` and `model` in one reusable configuration. Calling `rack(path)` without options throws `TypeError("rack options are required")`.

```ts [config.ts]
const productConfig = {
  path: "/catalog/products",
  model: { drizzle: { db, table: products } },
  authorization: { default: false, list: "products.view" },
};

app.use(rack(productConfig));
```

### Top-level options

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `path` | `string` | — | Ya | URL prefix for the resource, as the first argument or the `path` property in the object form. |
| `model` | `Rack.CrudModel` | — | Ya | Selects exactly one adapter: `{ drizzle }`, `{ prisma }`, `{ exceljs }`, or `{ googleSheets }`. |
| `settings` | `Rack.CrudSettings` | see below | Tidak | Primary key, soft delete, and mutation response behavior. |
| `operations` | `Rack.CrudOperationsOptions` | all `true` | Tidak | Enables or removes each CRUD route and related panel controls. |
| `validation` | `Rack.CrudValidationOptions` | none | Tidak | Elysia/TypeBox schemas for request bodies and item params. |
| `authorization` | `Rack.CrudAuthorizationOptions` | allow all | Tidak | Per-operation rules. See [Authorization](/tools/authorization). |
| `query` | `Rack.CrudQueryOptions` | see below | Tidak | Search, filter, sort, and pagination rules. See [Query and filters](/tools/query). |
| `metadata` | `Rack.CrudMetadata` | `id` defaults to `path` | Tidak | Labels, icons, grouping, nesting, hidden fields, and field display config. |
| `actions` | `readonly Rack.CrudAction[]` | none | Tidak | Custom row or toolbar buttons rendered by the panel. |
| `page` | `Rack.CrudPageOptions` | `{ enabled: true, path: "/panel" }` | Tidak | Controls the panel page mounted at `GET {path}`. |
| `idempotency` | `Rack.CrudIdempotencyOptions` | enabled and required | Tidak | Create request replay protection and storage. See [Idempotency](/tools/idempotency). |
| `openapi` | `Rack.CrudOpenAPIOptions` | none | Tidak | Route metadata for an OpenAPI generator. See [OpenAPI metadata](/tools/openapi). |

### `model`

Model shapes are mutually exclusive. Each adapter has its own tool page with full option tables and behavior.

```ts [models.ts]
// Drizzle
model: { drizzle: { db, table: products } }

// Prisma
model: { prisma: { client: prisma, model: prisma.product } }

// ExcelJS — file or in-memory workbook
model: {
  exceljs: {
    file: "./data/products.xlsx",
    workbook,
    worksheet: "Products",
    primaryKey: "id",
    headerRow: 1,
    persist: true,
    createWorksheet: false,
    schema,
  },
}

// Google Sheets
model: {
  googleSheets: {
    auth,
    spreadsheetId: "1abc...",
    worksheet: "Products",
    primaryKey: "id",
    headerRow: 1,
    metadataCacheTtl: 30_000,
    schema,
  },
}
```

See [Drizzle adapter](/tools/drizzle), [Prisma adapter](/tools/prisma), [ExcelJS adapter](/tools/exceljs), and [Google Sheets adapter](/tools/google-sheets).

### `settings`

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `primaryKey` | `string` | `"id"` | Tidak | Column or field used in item routes and lookups. Never auto-detected. ExcelJS and Google Sheets can override it with `model.<adapter>.primaryKey`. |
| `softDelete` | `boolean` | `false` | Tidak | Timestamp deleted rows instead of removing them. Requires a nullable timestamp column; spreadsheet adapters add the header when needed. |
| `deletedAtField` | `string` | `"deletedAt"` | Tidak | Column or field used for the soft-delete timestamp and restore detection. |
| `returning` | `boolean` | not set (returns rows) | Tidak | When `false`, mutation responses omit `data`. When explicitly set, mutation responses include a `returning` field with the value. |

Soft delete details:

- Reads exclude rows whose deletion field is non-null unless the list request sets `includeDeleted`, following the truthy rules in [Query and filters](/tools/query). `includeDeleted` values accepted are `true`, `"true"`, `1`, and `"1"`.
- `DELETE` sets the deletion field to the current timestamp (`Date` for Drizzle/Prisma, ISO string for spreadsheet adapters). Deleting an already soft-deleted row returns `404` and preserves its original timestamp.
- Restore is only possible through an authorized `PATCH {path}/:{primaryKey}` whose JSON body has exactly one key, `{ [deletedAtField]: null }`, with `operations.update` enabled. `PUT` and other writes to the deletion field return `403` after schema validation.
- If `validation.update` is configured, allow the restore shape in that schema.
- The database table must already have the timestamp column; elysia-rack does not run migrations. Spreadsheet adapters add the column header when deleting or restoring.

### `operations`

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `list` | `boolean` | `true` | Tidak | Registers `GET {path}` (panel) when `page.enabled !== false` and `QUERY {path}/data`. Disabling it removes both. |
| `detail` | `boolean` | `true` | Tidak | Registers `QUERY {path}/data/:{primaryKey}` and lets the panel edit dialog load rows. |
| `create` | `boolean` | `true` | Tidak | Registers `POST {path}` and the panel create control. |
| `replace` | `boolean` | `true` | Tidak | Registers `PUT {path}/:{primaryKey}`. |
| `update` | `boolean` | `true` | Tidak | Registers `PATCH {path}/:{primaryKey}` and enables panel edits, bulk updates, and soft-delete restore. |
| `delete` | `boolean` | `true` | Tidak | Registers `DELETE {path}/:{primaryKey}` and panel delete controls. |

Disabled operations are not registered, so requests to those routes return `404`. Panel controls are hidden or disabled according to the operation flags. `PUT` (`replace`) and `PATCH` (`update`) are separate operations; disabling `replace` does not affect panel editing.

### `validation`

Values are Elysia or TypeBox schemas. Validation failures return HTTP `422`.

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `create` | Elysia/TypeBox schema | none | Tidak | Validates the `POST` request body. |
| `replace` | Elysia/TypeBox schema | none | Tidak | Validates the `PUT` request body. |
| `update` | Elysia/TypeBox schema | none | Tidak | Validates the `PATCH` request body, including the soft-delete restore shape if used. |
| `params` | Elysia/TypeBox schema | none | Tidak | Validates item route params for detail, replace, update, and delete. |
| `query` | Elysia/TypeBox schema | none | Tidak | Validates the `QUERY /data` request body. |

Validation checks shapes and types only. Authorization runs after Elysia validation and before the adapter operation. For row ownership or state transitions, use authorization functions or database constraints.

### `authorization`

Each operation uses its explicit rule, then `authorization.default`. If both are omitted, access is allowed.

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `default` | `boolean \| string \| (ctx) => boolean \| Promise<boolean>` | `undefined` | Tidak | Fallback rule for operations without an explicit rule. |
| `list` | same as `default` | inherits `default` | Tidak | Protects the panel page, `QUERY {path}/data`, and navigation visibility in filtered trees. |
| `detail` | same as `default` | inherits `default` | Tidak | Protects `QUERY {path}/data/:{primaryKey}`. |
| `create` | same as `default` | inherits `default` | Tidak | Protects `POST {path}`. |
| `replace` | same as `default` | inherits `default` | Tidak | Protects `PUT {path}/:{primaryKey}`. |
| `update` | same as `default` | inherits `default` | Tidak | Protects `PATCH {path}/:{primaryKey}`, including restore. |
| `delete` | same as `default` | inherits `default` | Tidak | Protects `DELETE {path}/:{primaryKey}`. |

Rule semantics:

| Rule | Effect |
|---|---|
| `undefined` | Inherit `default`; allow if there is no default. |
| `true` | Allow. |
| `false` | Deny with `403` `{ error: "Forbidden", operation }`. |
| `string` | Require that exact permission from server-trusted `permissions` on the context or a string array in `store.permissions`. Fail closed with `403` and `requiredPermission`. The `x-permissions` header is never trusted. |
| Function | Awaited; only a strict boolean `true` allows. Any other result denies with `403`. Errors propagate. |

Function rules receive `{ operation, request, id?, resource, permissions }`. The `resource` is the exact model object passed to `rack()`. The callback does not receive the request `store` or a user object. See [Authorization](/tools/authorization) and [Better Auth Admin](/tools/better-auth).

### `query`

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `searchable` | `readonly string[]` | not set | Tidak | Fields used by the `search` parameter. If omitted or empty, search has no effect (adapters ignore it). |
| `filterable` | `readonly string[]` | not set | Tidak | Allowed filter fields. If omitted, every non-reserved parameter is accepted as a filter. If set, unlisted filters are dropped. |
| `sortable` | `readonly string[]` | not set | Tidak | Allowed sort fields. If omitted, any requested field is accepted. |
| `defaultSort` | `{ field: string; direction?: "asc" \| "desc" }` | not set | Tidak | Sort used when no valid sort is requested, or when a requested sort field is disallowed. |
| `pagination.default` | `number` | `20` | Tidak | Page size when neither `limit` nor `perPage` is supplied. |
| `pagination.max` | `number` | `100` | Tidak | Maximum page size. Invalid values fall back to `100`. |

List parameters are `search`, `sort`, `order` or `direction`, `page`, `limit` or `perPage`, `includeDeleted`, plus filter keys. Reserved keys are exactly `search`, `sort`, `order`, `direction`, `page`, `limit`, `perPage`, and `includeDeleted`. See [Query and filters](/tools/query) for parsing rules, coercion, and edge cases.

### `metadata`

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `id` | `string` | mount `path` | Tidak | Unique resource ID, response `resource` value, and `parent` reference target. |
| `label` | `string` | none | Tidak | Singular display name. Also feeds OpenAPI tag fallback. |
| `pluralLabel` | `string` | none | Tidak | Plural display name used in navigation, panel titles, and sorting. |
| `group` | `string` | `"General"` | Tidak | Sidebar group name. |
| `parent` | `string` | none | Tidak | ID of another resource to nest under. Missing or self parents become roots. |
| `icon` | `string` | none | Tidak | Lucide icon name such as `package` or `ShoppingCart`; unknown names render as text. Also used for the panel favicon. |
| `order` | `number` | `0` | Tidak | Sort weight in navigation, lower first; ties use plural label, label, or ID. |
| `hidden` | `boolean` | `false` | Tidak | Hides the resource from rendered sidebar and dashboard navigation; its routes still work. |
| `hiddenFields` | `readonly string[]` | none | Tidak | Hides fields from table columns, create/edit forms, and the bulk field picker. |
| `fields` | `Partial<Record<string, CrudFieldConfig>>` | none | Tidak | Per-field display configuration keyed by field name. |

#### `metadata.fields`

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `label` | `string` | field name | Tidak | Table header and form label. |
| `format` | `"text" \| "number" \| "currency" \| "date" \| "datetime" \| "boolean" \| "badge" \| "json"` | by field kind | Tidak | Cell and detail formatter. |
| `currency` | `string` | `"USD"` | Tidak | ISO currency code used with `format: "currency"`. |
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
| `method` | `string` | none | Tidak | When set, the panel calls `href` with `fetch` using this method and refreshes the table; otherwise it renders a plain link. |
| `confirm` | `string` | none | Tidak | Native confirmation prompt shown before running a `method` action. |
| `scope` | `"row" \| "toolbar"` | `"row"` | Tidak | Where the action appears: beside row Edit/Delete or in the page header toolbar. |

Custom action URLs are not covered by rack authorization. Guard the route that serves the action with `authorize()` or your own middleware.

### `page`

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `path` | `string` | `"/panel"` | Tidak | React page registry key rendered at `GET {path}`. It is not a URL prefix. |
| `enabled` | `boolean` | `true` | Tidak | Set to `false` to remove the panel page; the data API stays mounted. |
| `component` | `string` | none | Tidak | Declared per-resource page customization field; not applied by `rack()` in `0.8.5`. |

To render a custom component, register a page under a key and point `page.path` at that key (or use `dashboard().pagePath`). An unknown page key renders `404` `Page Not Found`.

### `idempotency`

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `enabled` | `boolean` | `true` | Tidak | Enables or disables create idempotency handling, including the key requirement and replay. |
| `required` | `boolean` | `true` | Tidak | Rejects `POST` without the configured header. Set to `false` to allow creates without a key while still protecting keyed requests. |
| `header` | `string` | `"Idempotency-Key"` | Tidak | Header carrying the client-generated key. |
| `ttl` | `number` | `86400` | Tidak | Replay window in seconds (24 hours by default). |
| `store` | `Rack.CrudIdempotencyStore` | in-memory store per rack | Tidak | Custom store with `get`, `set`, and optional `tryReserve`. |
| `scope` | `(context) => string \| undefined \| Promise<string \| undefined>` | none | Tidak | Derives a server-trusted caller scope from the verified request context. A keyed request returns `403` if a configured callback does not return a nonblank string. |

Without `scope`, keys share one namespace per resource, and duplicates return `409` without replay. With a scope, retries from the same caller replay the stored status and body with `Idempotent-Replayed: true`. The default store is created per rack and holds up to `1000` pending and live keys, with up to `100` per verified scope. See [Idempotency](/tools/idempotency) for keys, errors, concurrency, and custom stores.

### `openapi`

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `tags` | `readonly string[]` | fallback: `metadata.label`, then `metadata.id`, then none | Tidak | Tags applied to all generated routes for this resource. |
| `description` | `string` | none | Tidak | Resource-level description applied to all operations. |
| `operations` | `Partial<Record<CrudOperation, CrudOpenAPIOperation>>` | none | Tidak | Per-operation overrides for `summary`, `description`, `tags`, `operationId`, and `deprecated`. |

Per-operation fields override the resource-level values. `openapi` only attaches Elysia route `detail` metadata; it does not generate an OpenAPI document itself. See [OpenAPI metadata](/tools/openapi).

## `dashboard(options)`

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `path` | `string` | `"/"` | Tidak | URL where the dashboard `GET` route is mounted. |
| `title` | `string` | `"Panel"` in the rendered UI | Tidak | Title shown in the dashboard sidebar and masthead. |
| `pagePath` | `string` | `"/dashboard"` | Tidak | React page registry key rendered at `path`. It is not a URL. |
| `donate` | `boolean` | `true` | Tidak | Shows or hides the Ko-fi link for this dashboard. Overrides the global `reactPlugin({ donate })` value when set. |

The dashboard route uses `getMountedRackTree(context)` to filter mounted resources by each resource's `list` rule. The dashboard route itself has no built-in authorization. It requires `reactPlugin()` to be mounted earlier to render HTML; otherwise it returns a JSON page descriptor. See [Dashboard](/tools/dashboard).

## `reactPlugin(options)`

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `pages` | `Record<string, PageEntry> \| Record<string, PageEntry>[]` | built-in pages | Tidak | Additional React pages. Arrays are merged in order, with later entries winning. Built-ins are merged first, so custom keys replace them. |
| `views` | `{ path: string; component: PageEntry; props?: object }[]` | none | Tidak | Pages auto-mounted as `GET {path}` routes. Views are merged after `pages`, so a view with the same key wins. |
| `css` | `string \| { path?: string; content?: string }` | default `panel.css` | Tidak | Override for the panel stylesheet. Alias: `panelCss`. |
| `panelCss` | same as `css` | none | Tidak | Alias for `css`; used only when `css` is not provided. |
| `donate` | `boolean` | `true` | Tidak | Process-global default for showing the Ko-fi link in panels and dashboards. |

Behavior summary:

- Built-in page keys are `"/dashboard"` and `"/panel"`. `page(path, props)` returns a descriptor rendered by the plugin. `lazyPage(() => import("./Page"))` marks a dynamic import as a lazy page; a plain function entry in `pages` is treated as a component.
- `views` register a real Elysia `GET` route at `view.path` and render immediately; `page()` is not needed for those routes.
- The plugin serves `/__rack/panel.css`, `/__rack/panel-app.js`, and `/__rack/panel-theme.js` with `Cache-Control: public, max-age=3600`. Unknown names or missing files return `404` `"Panel asset not found"`. Unknown page keys render `404` `"Page Not Found"`.
- CSS resolution: `{ content }` is raw CSS; `{ path }` reads the file (relative to the working directory or package `dist`), falling back to the default when unreadable; a plain string is treated as a file if it exists, otherwise as raw CSS when it contains `{` or a newline, otherwise falls back to the default. Custom CSS is appended after the default stylesheet, not substituted for it.
- The custom stylesheet is cached per `reactPlugin()` instance after first load; restart the server to pick up changes.
- `reactPlugin()` must be mounted before `dashboard()`, `rack()`, or custom routes that return page descriptors. Without it, those routes return the raw descriptor as JSON.

See [React plugin](/tools/react-plugin).

## `page(path, props)` and `lazyPage(loader)`

These exports from `elysia-rack/react` build custom page routes.

```ts [server.ts]
import { Elysia } from "elysia";
import { lazyPage, page, reactPlugin } from "elysia-rack/react";

const app = new Elysia()
  .use(
    reactPlugin({
      pages: { "/hello": lazyPage(() => import("./Hello")) },
    }),
  )
  .get("/hello", () => page("/hello", { name: "Ada" }));
```

`page()` returns a descriptor marked with `PANEL_PAGE_KEY`; the plugin's response hook renders it to HTML. The first argument is a key in the page registry, not a URL. `props` is passed to the React component. Lazy pages must be wrapped in `lazyPage()` so the plugin does not mistake the loader function for a component.

## Registry helpers

| Helper | Returns |
|---|---|
| `listRacks()` | All registrations in registration order. |
| `getRack(id)` | One registration by `metadata.id`, or `undefined`. |
| `getRackTree()` | Process-wide nested tree sorted by `order`, then plural label, label, or ID. |
| `getMountedRackTree(ctx)` | Promise of the tree of rack plugins mounted on the serving application whose `list` rule allows `ctx`. Used by the dashboard and panels. |
| `getAuthorizedRackTree(ctx)` | Promise of the process-wide tree filtered by list policy across all registered apps. |
| `flatRackTree(tree?)` | Depth-first list of registrations without `children`. |
| `buildRackTree(racks)` | Pure tree builder from an explicit registration list. |
| `registerRack(registration, canList?)` | Registers or replaces a resource by path (normally called by `rack()`). |
| `clearRacks()` | Clears the process-wide registry, mainly for tests. |

The registry lives in memory and is filled when `rack()` runs during startup. It is not persisted. `ctx` for the tree helpers is `{ request, permissions?, store? }`.

## Adapter and utility exports

| Export | Source | Purpose |
|---|---|---|
| `drizzleAdapter` | `elysia-rack` | Drizzle ORM adapter. |
| `prismaAdapter` | `elysia-rack` | Prisma adapter. |
| `exceljsAdapter` | `elysia-rack` and `elysia-rack/exceljs` | ExcelJS adapter. |
| `googleSheetsAdapter` | `elysia-rack` and `elysia-rack/google-sheets` | Google Sheets adapter. |
| `getAdapter(model)` | `elysia-rack` | Returns the `CrudAdapter` selected by `model`. |
| `resolveAdapter(model)` | `elysia-rack` | Returns the adapter name: `"drizzle"`, `"prisma"`, `"exceljs"`, or `"google-sheets"` (the fallback when no other model key is present). |
| `createMemoryIdempotencyStore(maxEntries?, maxEntriesPerScope?)` | `elysia-rack` | Creates a bounded in-memory idempotency store. Defaults are `1000` total entries and `Math.min(100, maxEntries)` per scope. Both must be positive safe integers or the factory throws `RangeError("Idempotency capacities must be positive safe integers")`. |
| `authorize(operation, rule, ctx)` | `elysia-rack` | Async helper that evaluates an authorization rule outside `rack()` routes; resolves to `null` when allowed or the `403` response envelope. |
| `detailFor(options, operation)` | `elysia-rack` | Builds the Elysia OpenAPI `detail` decoration for a rack operation. |
| `parseListQuery(raw, queryOptions?)` | `elysia-rack` | Parses list parameters into the normalized query object used by adapters. |
| `panelPage(path, props)` | `elysia-rack` | Builds a page descriptor equivalent to `page()` for the built-in panel. |
| `PANEL_PAGE_KEY` | `elysia-rack` | The `@elysia-panel/react` symbol key used to mark page descriptors. |

See [Exports and types](/reference/exports) for every export and subpath.
