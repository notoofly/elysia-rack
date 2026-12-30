# Advanced usage

This page covers custom pages, navigation helpers, production deployment, and behavior that matters when you run elysia-rack with real users.

## Add a custom React page

elysia-rack can render your own React components with the same HTML shell and panel stylesheet used by the built-in pages.

**Objective:** render a custom page at `/hello`.

**Steps:**

1. Create a component that default-exports a React component.

```tsx [Hello.tsx]
export default function Hello({ name }: { name: string }) {
  return <main style={{ padding: 24 }}>Hello {name}</main>;
}
```

2. Register the page with `reactPlugin`.
3. Return a page descriptor from a route.

```ts [server.ts]
import { Elysia } from "elysia";
import { lazyPage, page, reactPlugin } from "elysia-rack/react";

const myPages = {
  "/hello": lazyPage(() => import("./Hello")),
};

const app = new Elysia()
  .use(reactPlugin({ pages: myPages }))
  .get("/hello", () => page("/hello", { name: "Ada" }));
```

**Expected result:** visiting `/hello` returns server-rendered HTML from your component.

**Shorter:** pass the component directly, or auto-mount it with `views`:

```ts [server.ts]
import Hello from "./Hello";

// a) component directly in the registry
app.use(reactPlugin({ pages: { "/hello": Hello } }));

// b) auto-mounted at its URL — no page() call
app.use(
  reactPlugin({
    views: [{ path: "/hello", component: Hello, props: { name: "Ada" } }],
  }),
);
```

Wrap dynamic imports with `lazyPage(() => import(...))`; a plain function in `pages` is treated as a component.

**Limits:**

- Custom pages are server-rendered only. Only the built-in panel ships a browser bundle for live actions.
- A page key that collides with a built-in key replaces the built-in page.
- A `views` entry with the same path as a `pages` key wins because views are merged last.
- Custom pages and views have no built-in authorization. Protect them with your own middleware or `authorize()`.

See [React plugin](/tools/react-plugin).

## Merge several page registries

Pass one registry or an array. Arrays are merged in order, and later entries win on key collisions.

```ts [server.ts]
import { lazyPage, pages, reactPlugin } from "elysia-rack/react";

const adminPages = {
  "/admin": lazyPage(() => import("./Admin")),
};

app.use(reactPlugin({ pages: [pages, adminPages] }));
```

The built-in `"/dashboard"` and `"/panel"` pages remain available when you add your own pages because the built-ins are merged first.

## Use a different dashboard page

`dashboard({ pagePath })` selects which React page key is rendered at the dashboard URL. The default is `"/dashboard"`.

```ts [server.ts]
app.use(
  dashboard({
    path: "/admin",
    title: "Operations",
    pagePath: "/dashboard",
  }),
);
```

To use a custom dashboard, register a page under a new key and point `pagePath` at it:

```ts [server.ts]
const customDashboard = {
  "/operations": MyDashboard,
};

app.use(
  reactPlugin({ pages: customDashboard }),
);
app.use(
  dashboard({
    path: "/admin",
    pagePath: "/operations",
  }),
);
```

An unknown `pagePath` key renders a `404` `Page Not Found` response.

## Build custom navigation from the registry

Use the request context to obtain the same app-scoped and permission-filtered navigation used by the sidebar and dashboard.

```ts [server.ts]
import { getMountedRackTree } from "elysia-rack";

app.get("/navigation", (context) => getMountedRackTree(context));
```

Each node contains:

| Field | Meaning |
|---|---|
| `path` | Mount path of the resource |
| `metadata` | Registration metadata, including resolved `id` and any display configuration |
| `operations` | Resolved operation flags |
| `children` | Nested child nodes |

You can pass the tree to your own component for a custom menu. Resources registered with `hidden: true` are still present in the tree. Filter them out yourself if needed. The tree includes only rack plugins mounted on the serving application whose `list` rule allows the request.

For trusted server-side inspection, `getRackTree()` and `getAuthorizedRackTree(context)` read the process-wide registry. Register resources during startup. See [Exports and types](/reference/exports).

## Understand adapter differences

| Behavior | Drizzle | Prisma | ExcelJS / Google Sheets |
|---|---|---|---|
| Panel form fields | Built from table columns | Built from existing row columns, or raw JSON for an empty table | Built from `schema` and headers, or headers and sample values |
| Search | `ILIKE` on PostgreSQL; `LIKE` on SQLite and MySQL | `contains` with insensitive mode | Case-insensitive substring over configured fields |
| Unknown filter field | Ignored | Passed to the Prisma delegate | Matches no rows |
| Unknown sort field | Ignored | Passed to the Prisma delegate | Compares `undefined` values |
| Unknown or malformed item ID | Invalid numeric IDs and ambiguous numeric spellings return `404` | Ambiguous numeric-looking IDs return `404`; other IDs are coerced when possible | Exact string comparison |
| Missing row | `404` | `404`, including Prisma `P2025` update/delete errors | `404` |
| Empty replace or update body | Returns the existing row without writing | Passed to Prisma | Returns the existing row without writing |
| Replace (`PUT`) behavior | Uses the same update path as `PATCH`; omitted fields stay unchanged | Uses `update` with the provided body | Clears fields omitted from the body |
| Soft delete | Updates the configured timestamp column | Updates the configured timestamp column | Writes an ISO timestamp, adding the column if needed |
| Query execution | Database queries, including `count` | Prisma delegate queries | Reads worksheet rows and filters/sorts/paginates in memory |

For Drizzle, search uses `LIKE` on SQLite and MySQL and `ILIKE` on PostgreSQL. For spreadsheet-specific limits, see [ExcelJS adapter](/tools/exceljs) and [Google Sheets adapter](/tools/google-sheets).

## Production deployment checklist

### Allow the `QUERY` method

The panel and the read API use `QUERY`. Configure every reverse proxy, load balancer, WAF, and CDN in front of the application to allow it.

Verification:

```bash [terminal]
curl -i -X QUERY 'https://your-host/catalog/products/data'
```

A successful response has status `200` and a JSON body. A `405` or a proxy error means the method is blocked before it reaches Elysia.

### Share the idempotency store

The default store is per process and in memory. With two or more instances, a client can send the same key to different instances and create duplicate records.

Use `idempotency.store` with a shared backend and the same TTL on every instance. See [Use a shared idempotency store](/guides/common-workflows#use-a-shared-idempotency-store).

Without a caller scope, a duplicate key returns `409`. Set `idempotency.scope` to a stable, server-verified identity to enable replay. Include the tenant and principal when user IDs are local to a tenant.

### Register resources during startup

The registry is not persisted. Call `rack()` while the application starts. Resources added later are not available to already-rendered pages and may produce inconsistent navigation.

### Protect the dashboard and custom pages

Only `rack()` routes use the authorization rules. The dashboard and custom pages are plain Elysia routes. Add authentication or a network restriction in your application if they expose sensitive navigation or data. Navigation filtering is not a substitute for route protection.

### Configure permissions before using string rules

String rules deny requests when no server-trusted permission source exists. In production, mount your authentication or authorization plugin so `permissions` is available on the context, or use function rules. The `x-permissions` header is never trusted.

### Keep validation separate from business rules

Validation checks types and shapes. It does not check ownership, tenancy, or state transitions. Put those checks in authorization functions or the database layer. Authorization callbacks run before the adapter operation and outside any database transaction; enforce ownership predicates atomically in the data layer when they can change concurrently.

### Control response data

Use `settings.returning: false` when mutation responses should omit row data. This reduces accidental exposure of columns that clients do not need and avoids returning a representation when the database or sheet only needs to confirm the write.

### Review soft delete behavior

Soft delete requires a nullable timestamp column in a database. Queries exclude soft-deleted rows, but the rows remain in the database and may still be visible to other tools. Plan retention and purge jobs separately. The panel hides the deletion column from forms; restore uses a dedicated `PATCH` request.

### Check asset availability

The published package includes the panel assets. Confirm that your deployment includes the package `dist` directory and that `/__rack/panel.css`, `/__rack/panel-app.js`, and `/__rack/panel-theme.js` return `200`.

### Control spreadsheet concurrency

ExcelJS and Google Sheets are not transactional databases. Spreadsheet write locks are in-process only. Do not let multiple processes write the same `.xlsx` file. For Google Sheets, external editors and other processes can shift rows between read and write; use a transactional database when independent writers or row-level authorization require strict concurrency.

## Theme customization

The panel is styled with semantic design tokens. Prefer overriding token values instead of component rules so dark mode continues to work.

```ts [server.ts]
app.use(
  reactPlugin({
    css: {
      content: `
        :root {
          --color-primary: #0055aa;
        }
      `,
    },
  }),
);
```

The panel also stores a dark or light preference in the browser and otherwise follows the operating system setting.

## Upgrade planning

1. Read the release notes for the target version.
2. Back up your database and application configuration.
3. Update the package with Bun or npm.
4. Run your application tests.
5. Restart the application.
6. Open the panel and dashboard, then verify a list, create, update, and delete operation.

The documentation targets version `0.8.5`. Configuration names may change between releases, so review the [Configuration reference](/reference/configuration) after an upgrade.

### Changes to check when upgrading to 0.8.x

- Authorization function rules now allow only when they return the boolean `true`. Truthy non-boolean values deny.
- Numeric IDs must use canonical spellings. `01`, `+1`, and `1e0` do not resolve to numeric IDs. Prisma also rejects ambiguous numeric-looking text IDs.
- Idempotency keys use the `rack-v2/` namespace. Durable stores need a cutover plan; older records expire under their original TTL.
- Configure `idempotency.scope` with a verified caller identity to replay stored `201` responses. Without a scope, duplicates return `409`.
- Restore a soft-deleted row only through an authorized `PATCH` containing the deletion field alone set to `null`. `PUT` cannot restore.
- Spreadsheet adapters are available (`model.exceljs` and `model.googleSheets`) and use optional peer packages.

## Verify a deployment

Use these checks after deploying:

| Check | Command | Expected |
|---|---|---|
| Panel loads | `curl -I https://your-host/catalog/products` | `200` and `text/html` |
| List API works | `curl -X QUERY https://your-host/catalog/products/data` | `200` and JSON |
| Create requires a key | Send `POST` without a key | `400` |
| Create works with a key | Send `POST` with `Idempotency-Key` | `201` |
| Duplicate key without scope | Repeat the same request | `409` without the original response |
| Scoped replay works | Repeat the request as the same verified caller | `201` with `Idempotent-Replayed: true` |
| Panel assets load | Request `/__rack/panel.css` | `200` and `text/css` |
| Authorization denies | Request with a denied rule | `403` |

## Next steps

- [Common issues](/troubleshooting/common-issues): diagnose failures.
- [FAQ](/reference/faq): short answers about compatibility and limitations.
- [API routes and responses](/reference/api-routes): exact route and error contracts.
