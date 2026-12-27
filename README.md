# elysia-rack

[![npm version](https://img.shields.io/npm/v/elysia-rack)](https://www.npmjs.com/package/elysia-rack) [![license: MIT](https://img.shields.io/npm/l/elysia-rack)](LICENSE) [![Ko-fi Donate](https://img.shields.io/badge/Ko--fi-Donate-ff5e5b?logo=ko-fi&logoColor=white)](https://ko-fi.com/notoofly_manu)

Model-driven CRUD rack for [Elysia](https://elysiajs.com): declare a database model once and get REST routes, a `QUERY` read API, validation, authorization, OpenAPI metadata, and a React admin panel — running on [Bun](https://bun.com) or Node.js 20+.

End-user documentation covers installation, configuration, daily usage, and troubleshooting: [docs/index.md](docs/index.md).

## What it does

elysia-rack turns a single database table or model into a complete admin resource. You describe the model once with `rack()` and you get:

- **Routes**: `GET /` (panel), `QUERY /data` (list), `QUERY /data/:id` (detail), `POST /` (create), `PUT /:id` (replace), `PATCH /:id` (update), `DELETE /:id` (delete).
- **A React panel**: table, create/edit/detail dialogs, soft-delete restore, bulk delete and field updates, search, filtering, sorting, and pagination.
- **Safety**: per-operation validation (TypeBox via Elysia), per-operation authorization, idempotent creates, and OpenAPI metadata for generated routes.
- **Data source support**: Drizzle (Postgres, SQLite, …), Prisma, ExcelJS workbooks (`.xlsx`), and Google Sheets. Panel assets are served under `/__rack/*` after `bun run build`.

The panel reads and writes through the custom `QUERY` HTTP method, so reverse proxies, load balancers, and CDNs must allow it. There is no built-in login system — you add authentication and authorization rules yourself.

## Install

```bash
bun add elysia-rack elysia react react-dom
# or
npm i elysia-rack elysia react react-dom
```

`elysia`, `react`, and `react-dom` are peer dependencies. `drizzle-orm`, `exceljs`, and `googleapis` are optional peers (install only the provider you use).

Supported runtimes: Bun >= 1.0.0, or Node.js >= 20.0.0. Elysia ^1.4.31 and React >= 18 are required.

## Quick start

```ts
import { Elysia } from "elysia";
import { rack } from "elysia-rack";
import { reactPlugin } from "elysia-rack/react";

// `db` is your Drizzle instance; `products` is your drizzle-orm table.
const app = new Elysia()
  .use(reactPlugin())
  .use(
    rack("/catalog/products", {
      model: { drizzle: { db, table: products } },
      metadata: {
        id: "products",
        label: "Product",
        pluralLabel: "Products",
        group: "Catalog",
        icon: "package",
      },
      settings: { primaryKey: "id", returning: true },
    }),
  )
  .listen(3000);
```

That gives you `GET /catalog/products` (panel), `QUERY /catalog/products/data` (list), `POST /catalog/products` (create), and `PUT/PATCH/DELETE /catalog/products/:id`.

## Routes

| Operation | Method | Path | Gated by |
|---|---|---|---|
| Panel | `GET` | `/` | `operations.list` + `page.enabled` |
| List | `QUERY` | `/data` | `operations.list` |
| Detail | `QUERY` | `/data/:id` | `operations.detail` |
| Create | `POST` | `/` | `operations.create` |
| Replace | `PUT` | `/:id` | `operations.replace` |
| Update | `PATCH` | `/:id` | `operations.update` |
| Delete | `DELETE` | `/:id` | `operations.delete` |

All operations default to `true`. Turn any off with `operations: { create: false }`, etc.

## Configuration

`rack(path, options)` and `rack({ path, ...options })` accept the same configuration. The single-object form is convenient when a resource's configuration is exported from another module.

```ts
const productsRack = {
  path: "/catalog/products",
  model: { drizzle: { db, table: products } },
  authorization: { default: false, list: "products.read" },
};
app.use(rack(productsRack));
```

Available options include:

| Option | Purpose |
|---|---|
| `model` | `{ drizzle: { db, table } }`, `{ prisma: { client, model } }`, `{ exceljs: { file/workbook, worksheet } }`, or `{ googleSheets: { auth, spreadsheetId, worksheet } }` |
| `validation` | TypeBox schemas for `create`, `replace`, `update`, `params`, `query` |
| `authorization` | Per-operation rule: `true`/`false`/permission string/function |
| `query` | `searchable`, `filterable`, `sortable`, `defaultSort`, `pagination` |
| `operations` | Which CRUD operations to enable (all on by default) |
| `metadata` | `id`, `label`, `pluralLabel`, `group`, `icon`, `order`, `parent`, `hidden`, `hiddenFields`, `fields` |
| `actions` | Custom row/toolbar buttons (`label`, `href` with `:id`, `method`, `confirm`, `icon`, `scope`) |
| `settings` | `primaryKey` (default `"id"`), `softDelete`, `deletedAtField` (default `"deletedAt"`), `returning` |
| `page` | Panel route: `{ enabled?: boolean, path?: string }` (default path `"/panel"`) |
| `openapi` | `tags`, `description`, per-operation summaries |
| `idempotency` | `enabled`, `required` (default `true`), `header` (default `"Idempotency-Key"`), `ttl` seconds (default `86400`), `store`, `scope` |

### Fields and relations

`metadata.fields` configures per-field display:

```ts
metadata: {
  fields: {
    name: { label: "Product name", order: 1 },
    price: { format: "currency", currency: "USD", order: 2 },
    status: { format: "badge", order: 3 },
    categoryId: {
      label: "Category",
      order: 4,
      relation: {
        load: async () => loadCategories(), // or static options: [...]
      },
    },
    cost: { hideInTable: true }, // editable in forms, not listed
  },
}
```

Supported `format` values: `text`, `number`, `currency`, `date`, `datetime`, `boolean`, `badge`, `json`. A `relation` renders a `<select>` in forms and shows the related label in the table and detail view. `hiddenFields` hides a field from table columns, forms, and the bulk picker.

### Custom actions

Add extra buttons to the panel:

```ts
actions: [
  {
    label: "Duplicate",
    href: "/catalog/products/:id/duplicate",
    method: "POST",
    confirm: "Duplicate this product?",
  },
  { label: "Export CSV", href: "/catalog/products/export", scope: "toolbar", icon: "download" },
]
```

`:id` in `href` is replaced with the row primary key. Row actions (`scope: "row"`, the default) sit next to Edit/Delete; `scope: "toolbar"` actions sit in the page header. Without `method` the button is a plain link; with `method` the panel calls it via `fetch` and refreshes the table. `confirm` shows a native confirmation first.

Custom action endpoints are yours to protect — the rack's `authorization` rules do not apply to them. Guard the route that handles the action URL yourself.

### Idempotency (create)

`POST /` requires an idempotency key by default:

```bash
curl -X POST localhost:3000/catalog/products \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: 550e8400-e29b-41d4-a716-446655440000' \
  -d '{"name":"Keyboard"}'
```

The first request returns `201`. A missing required key returns `400`. Without `idempotency.scope`, a duplicate key returns `409` and the original response stays private. Use a unique key for each new create.

For replay, have `scope` return a stable caller ID from a verified session. A retry by that caller returns the stored `201` and `Idempotent-Replayed: true`. A configured scope that cannot identify the caller returns `403`.
The callback may be asynchronous. In multi-tenant applications, include both verified tenant and user IDs in the scope. See the [configuration example](docs/configuration/configuration-reference.md#idempotency).

The default memory store holds up to 1,000 pending and live keys per rack, with a limit of 100 per verified caller scope. At capacity, new keys return `503` before insertion. See the [store configuration](docs/configuration/configuration-reference.md#idempotency) for sizing and coordination across instances.

### Soft delete

`settings: { softDelete: true }` makes DELETE write a timestamp to `deletedAt` (override `deletedAtField`). Ordinary reads skip deleted rows. The panel adds a `Show deleted` toggle and a `Restore` button. Restore requires an authorized PATCH containing only `{ "deletedAt": null }`. Omit the field on POST and PUT.

## Data adapters

- **Drizzle** (Postgres, SQLite, …) uses `model: { drizzle: { db, table } }` and requires `drizzle-orm`. Search uses `ILIKE` on PostgreSQL and `LIKE` on SQLite and MySQL.
- **Prisma**: `model: { prisma: { client, model: prisma.product } }`. No extra peer dependency. Prisma does not expose schema info at runtime, so panels fall back to row columns and a raw JSON form body.
- **ExcelJS** uses `model: { exceljs: { file, worksheet, primaryKey } }` and requires `exceljs`. Writes to the same local file or workbook are serialized within one process.
- **Google Sheets**: `model: { googleSheets: { auth, spreadsheetId, worksheet, primaryKey } }`. Requires `googleapis`. Uses Google Sheets API v4 with batch reads/writes and metadata caching. See [docs/guides/google-sheets-integration.md](docs/guides/google-sheets-integration.md).

## Authorization

For rule semantics, permission sources, denial responses, and navigation filtering, see the [Authorization guide](docs/guides/authorization.md).

Set `authorization.default` once, then override individual operations. An omitted operation inherits the default. Without a default, omitted operations allow access.

- `true` / `undefined` — allow
- `false` — 403
- A permission string such as `"products.delete"` — checked against context `permissions` (`app.decorate`/`app.state`); fails closed when no server-trusted source is wired. The `x-permissions` header is not trusted.
- A function receiving `{ operation, request, id, resource, permissions }` must return or resolve to the boolean `true` to allow access. Other results receive `403`.

```ts
authorization: {
  default: false,
  list: "products.read",
  detail: "products.read",
  update: "products.edit",
}
```

Operation rules do not filter rows by tenant or owner. Add row-level scoping in your query or data layer when needed.

### Better Auth Admin roles

The `elysia-rack/better-auth` subpath is available since version 0.8.0. It maps Better Auth Admin roles and grants to rack rules, with statements and roles defined once in Better Auth. See [Use Better Auth Admin permissions with a rack](docs/guides/better-auth.md) for the complete setup. Login screens, account provisioning, and role assignment belong to your application.

```ts
// permissions.ts — one source of resource and action names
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

```ts
// auth.ts — pass the same ac and roles to the Admin plugin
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
    admin({ ac, defaultRole: "reader", roles: { ...defaultRoles, reader, editor } }),
  ],
});
```

```ts
// server.ts — register the rack; unmapped operations deny
import { Elysia } from "elysia";
import { dashboard, rack } from "elysia-rack";
import { useBetterAuth } from "elysia-rack/better-auth";
import { auth } from "./auth";
import { db, products } from "./db";
import { productAccess } from "./permissions";

export const app = new Elysia()
  .mount(auth.handler)
  .use(dashboard())
  .use(rack("/products", {
    model: { drizzle: { db, table: products } },
    authorization: useBetterAuth({ auth, ...productAccess }),
  }));
```

## Dashboard and panels

`dashboard()` renders a navigation overview of the resources registered with `rack()` that the current caller may list:

```ts
import { dashboard, rack } from "elysia-rack";
import { reactPlugin } from "elysia-rack/react";

const app = new Elysia()
  .use(reactPlugin())
  .use(dashboard({ title: "My Shop", path: "/" }))
  .use(
    rack("/catalog/products", {
      model,
      metadata: { id: "products", group: "Catalog", order: 1 },
    }),
  )
  .use(
    rack("/catalog/variants", {
      model,
      metadata: {
        id: "variants",
        parent: "products",
        group: "Catalog",
        order: 2,
      },
    }),
  )
  .listen(3000);
```

`metadata.parent` nests resources under another id; children render nested in the sidebar, ordered by `order` then label. The panel also shows the tree sidebar and breadcrumb. Both sidebar trees are filtered server-side by `authorization.list` against the request context (`permissions` from `app.decorate`/`app.state`).

Dashboard options: `path` (default `"/"`), `title` (default `"Panel"`), `pagePath` (default `"/dashboard"`), `donate` (default `true` — shows the Ko-fi link in the footer; set `false` to hide).

Use `getMountedRackTree(ctx)` inside an Elysia route to build custom navigation from resources mounted on that app and allowed for the request. For trusted process-wide registry inspection and tree construction, the library exports `listRacks()`, `getRack(id)`, `getRackTree()`, `getAuthorizedRackTree(ctx)`, `flatRackTree()`, `buildRackTree(racks)`, `clearRacks()`.

## Pages and theming (`elysia-rack/react`)

`reactPlugin()` bridges Elysia and React and serves panel assets under `/__rack/*` (`panel.css`, `panel-theme.js`, `panel-app.js`). Default pages are `"/dashboard"` and `"/panel"`; custom pages are merged in.

```ts
import { lazyPage, pages, reactPlugin, page } from "elysia-rack/react";

new Elysia().use(reactPlugin()); // defaults only

// extend defaults with your own page
const myPages = { "/hello": lazyPage(() => import("./Hello")) };
new Elysia().use(reactPlugin({ pages: myPages }));

// auto-mount a component at a path (no page() call needed)
new Elysia().use(
  reactPlugin({
    views: [{ path: "/hello", component: Hello, props: { name: "Ada" } }],
  }),
);

// override panel.css (file path, raw CSS string, or { path } / { content })
// Custom CSS is appended after the default panel.css, so it cascades over
// the default instead of replacing it — useful for changing only a few
// tokens or rules.
new Elysia().use(reactPlugin({ css: "./my-panel.css" }));
```

Use `page(path, props)` to return a rendered page from a route, e.g. `.get("/", () => page("/dashboard", { name: "My Shop" }))`.

Dark mode follows `localStorage` or `prefers-color-scheme`, with a theme toggle in the masthead. Components use semantic utilities (`bg-background`, `text-foreground`, …) so themes swap without touching React code.

## Documentation

- [docs/index.md](docs/index.md) — documentation index
- [docs/configuration/configuration-reference.md](docs/configuration/configuration-reference.md) — every user-facing option with defaults
- [docs/getting-started.md](docs/getting-started.md) — install, configure, first operation
- [docs/guides/basic-usage.md](docs/guides/basic-usage.md) and [docs/guides/common-workflows.md](docs/guides/common-workflows.md) — daily usage
- [docs/installation/index.md](docs/installation/index.md) — install and remove with Bun or npm
- [docs/faq.md](docs/faq.md) and [docs/troubleshooting/common-issues.md](docs/troubleshooting/common-issues.md) — common issues

## Contributing

```bash
bun install        # install dependencies
bun run dev        # run playground/basic.ts
bun run dev:exceljs
bun run dev:google-sheets
bun test           # unit tests (bun:test)
bun run test:browser  # optional panel integration check with local Firefox
bun run typecheck  # tsc --noEmit
bun run build      # dist/ (js via bun build + .d.ts via tsc)
```

Open an issue or pull request at [github.com/notoofly/elysia-rack](https://github.com/notoofly/elysia-rack).

## License

MIT © notoofly

## Additional resources

- Package: [npmjs.com/package/elysia-rack](https://www.npmjs.com/package/elysia-rack)
- Issues: [github.com/notoofly/elysia-rack/issues](https://github.com/notoofly/elysia-rack/issues)
- Support: [ko-fi.com/notoofly_manu](https://ko-fi.com/notoofly_manu)
