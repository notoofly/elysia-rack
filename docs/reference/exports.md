# Exports and types

This page lists the package subpaths, runtime exports, and TypeScript types available in elysia-rack `0.8.5`.

## Package subpaths

| Import | Provides |
|---|---|
| `elysia-rack` | Root entry: `rack`, `dashboard`, adapters and adapter helpers, authorization, idempotency store, OpenAPI helper, query parser, panel helper, registry helpers, and shared types. |
| `elysia-rack/react` | `reactPlugin`, `page`, `lazyPage`, and `pages`. Requires `react` and `react-dom`. |
| `elysia-rack/exceljs` | `exceljsAdapter` and `CrudExcelJSModel`. Requires the optional peer `exceljs`. |
| `elysia-rack/google-sheets` | `googleSheetsAdapter` and `CrudGoogleSheetsModel`. Requires the optional peer `googleapis`. |
| `elysia-rack/better-auth` | `useBetterAuth` and the `RackAccessPolicy` type. |
| `elysia-rack/package.json` | Package metadata. |

## Installation requirements

| Requirement | Version |
|---|---|
| Bun | `>=1.0.0` |
| Node.js | `>=20.0.0` |
| `elysia` (peer) | `^1.4.31` |
| `react` / `react-dom` (peers) | `>=18` |
| `drizzle-orm` (optional peer) | `^0.45.0` |
| `exceljs` (optional peer) | `^4.4.0` |
| `googleapis` (optional peer) | `^140.0.0` |
| `lucide-react` (direct dependency) | `^1.72.0` |

## Root runtime exports (`elysia-rack`)

### Resource and page mounting

| Export | Signature | Purpose |
|---|---|---|
| `rack` | `rack(path, options)` or `rack({ path, ...options })` | Mount CRUD routes, panel, and registry registration for one resource. |
| `dashboard` | `dashboard(options?)` | Mount a dashboard `GET` route rendering the mounted rack tree. |
| `authorize` | `authorize(operation, rule, ctx)` | Async helper that evaluates an authorization rule outside `rack()` routes. Resolves to `null` when allowed or a `403` response envelope. |
| `getAdapter` | `getAdapter(model)` | Return the `CrudAdapter` selected by the model shape. |
| `resolveAdapter` | `resolveAdapter(model)` | Return `"drizzle"`, `"prisma"`, `"exceljs"`, or `"google-sheets"`. The last is the fallback when no other model key is present. |

### Adapters

| Export | Purpose |
|---|---|
| `drizzleAdapter` | Drizzle ORM adapter. |
| `prismaAdapter` | Prisma adapter. |
| `exceljsAdapter` | ExcelJS adapter (also exported from `elysia-rack/exceljs`). |
| `googleSheetsAdapter` | Google Sheets adapter (also exported from `elysia-rack/google-sheets`). |

Each adapter implements the `CrudAdapter` contract: `name`, `describe`, `list`, `detail`, `create`, `replace`, `update`, and `remove`. See [Adapter options](/tools/drizzle) for the model shapes.

### Registry helpers

| Export | Signature | Purpose |
|---|---|---|
| `listRacks` | `()` | All registrations in registration order. |
| `getRack` | `(id)` | Registration by `metadata.id`, or `undefined`. |
| `getRackTree` | `()` | Process-wide nested tree sorted by order and label. |
| `getMountedRackTree` | `async (ctx)` | Promise of the tree of racks mounted on the serving app that pass each resource's `list` rule for `ctx`. |
| `getAuthorizedRackTree` | `async (ctx)` | Promise of the process-wide tree filtered by list policy for `ctx`. |
| `flatRackTree` | `(tree?)` | Depth-first list of registrations from the tree (or process-wide tree). |
| `buildRackTree` | `(racks)` | Pure tree builder from an explicit registration array. |
| `registerRack` | `(registration, canList?)` | Register or replace a rack resource by path. Normally called by `rack()`. |
| `clearRacks` | `()` | Clear the process-wide registry, mainly for tests. |

### Idempotency, query, OpenAPI, and panel helpers

| Export | Signature | Purpose |
|---|---|---|
| `createMemoryIdempotencyStore` | `(maxEntries = 1000, maxEntriesPerScope = Math.min(100, maxEntries))` | Create a bounded in-memory `CrudIdempotencyStore`. Throws `RangeError("Idempotency capacities must be positive safe integers")` for invalid capacities. |
| `parseListQuery` | `(raw, queryOptions?)` | Normalize URL/body list parameters into `{ search?, filters, sort?, page, limit, includeDeleted? }`. |
| `detailFor` | `(options, operation)` | Build the Elysia `DocumentDecoration` applied as route `detail` for OpenAPI metadata. |
| `panelPage` | `(path, props)` | Build a page descriptor for the built-in panel, equivalent to `page()` from the React entry. |
| `PANEL_PAGE_KEY` | `"@elysia-panel/react"` (string constant) | Key passed to `Symbol.for()` to mark page descriptors; matches the React plugin's page symbol. |

## Root type exports (`elysia-rack`)

### Shared namespace and model types

- `Rack` namespace, including `Rack.CrudModel`, `Rack.CrudOptions`, `Rack.CrudSettings`, `Rack.CrudOperationsOptions`, `Rack.CrudValidationOptions`, `Rack.CrudAuthorizationRule`, `Rack.CrudAuthorizationOptions`, `Rack.CrudQueryOptions`, `Rack.CrudMetadata`, `Rack.CrudAction`, `Rack.CrudFieldConfig`, `Rack.CrudOpenAPIOptions`, `Rack.CrudPageOptions`, `Rack.CrudIdempotencyOptions`, `Rack.CrudIdempotencyStore`, `Rack.CrudIdempotencyRecord`, `Rack.CrudAdapter`, and related aliases.
- Model types: `CrudModel`, `CrudFieldName`, `CrudDrizzleModel`, `CrudDrizzleFieldNames`, `CrudPrismaModel`, `CrudExcelJSModel`, `CrudGoogleSheetsModel`.

### Named type exports

| Type | Meaning |
|---|---|
| `RackTreeNode` | Tree node extending a registration with resolved `children`. |
| `RackRegistration` | Stored registration with mount `path`, resolved `metadata` (always includes `id`), and resolved `operations`. |
| `RackTreeAuthContext` | `{ request, permissions?, store? }` passed to tree permission checks. |
| `DashboardOptions` | Options accepted by `dashboard()`. |
| `AuthCheck` | Context accepted by `authorize()` (`request`, `id?`, `resource`, `permissions?`, `store?`). |
| `AdapterOptions` | Internal adapter call options (`primaryKey`, `deletedAtField?`, `returning?`, `softDelete?`). |
| `CrudAdapter` | Adapter contract (`name`, `describe`, `list`, `detail`, `create`, `replace`, `update`, `remove`). |
| `FieldDescriptor` | Field descriptor `{ name, kind, primary, autoIncrement, nullable, enumValues? }`. |
| `FieldKind` | `"text" \| "integer" \| "number" \| "boolean" \| "date" \| "enum" \| "json"`. |
| `ListResult` | `{ data, total }`. |
| `PanelPageProps` | Props accepted by `panelPage()` and the built-in panel page. |

## React entry (`elysia-rack/react`)

| Export | Signature | Purpose |
|---|---|---|
| `reactPlugin` | `reactPlugin(options?)` | Elysia plugin that serves panel assets and renders page descriptors to HTML. |
| `page` | `page(path, props?)` | Build a page descriptor to return from a custom route. |
| `lazyPage` | `lazyPage(loader)` | Mark a `() => import(...)` loader as a lazy page component. |
| `pages` | `Record<string, PageEntry>` | Built-in page registry containing `"/dashboard"` and `"/panel"`. |

Page entries are either React component functions or lazy loaders wrapped in `lazyPage()`. See [React plugin](/tools/react-plugin).

## ExcelJS and Google Sheets subpaths

```ts [adapters.ts]
import { exceljsAdapter, type CrudExcelJSModel } from "elysia-rack/exceljs";
import { googleSheetsAdapter, type CrudGoogleSheetsModel } from "elysia-rack/google-sheets";
```

- `elysia-rack/exceljs` exports the `exceljsAdapter` instance and the `CrudExcelJSModel` type.
- `elysia-rack/google-sheets` exports the `googleSheetsAdapter` instance and the `CrudGoogleSheetsModel` type.
- Both adapters are also exported from the root entry, but the subpaths are useful for explicit imports and keep the optional provider association clear.

## Better Auth subpath (`elysia-rack/better-auth`)

```ts [permissions.ts]
import { useBetterAuth, type RackAccessPolicy } from "elysia-rack/better-auth";

const rules = useBetterAuth({
  auth,
  resource: "product",
  actions: { list: "read", detail: "read", update: "update" },
});
```

`useBetterAuth(options)` returns `Rack.CrudAuthorizationOptions`, with every operation explicitly set: operations present in `actions` get an async rule that checks `auth.api.getSession` and `auth.api.userHasPermission`; omitted operations are `false`. `RackAccessPolicy<S>` pairs resource names with action names from a statements object for compile-time checking.

## Related

- [Rack resource](/tools/rack)
- [React plugin](/tools/react-plugin)
- [Dashboard](/tools/dashboard)
- [Configuration reference](/reference/configuration)
- [API routes and responses](/reference/api-routes)
