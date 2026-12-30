# Dashboard

`dashboard(options)` mounts a `GET` route that renders a navigation overview of the rack resources mounted on the serving application. It lists resources in a table and shows a grouped sidebar built from the same registry tree.

## When to use it

Use `dashboard()` as an internal landing page or admin overview. It is useful when you want one entry point that links to every panel and shows each resource's mount path and enabled operations.

Do not use it as a data view: it does not display records. It also has no built-in authentication or authorization gate. Protect its route in your application if it must not be public.

## Quick usage

::: code-group

```ts [server.ts]
import { Elysia } from "elysia";
import { dashboard, rack } from "elysia-rack";
import { reactPlugin } from "elysia-rack/react";
import { db, products } from "./db";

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

:::

`reactPlugin()` must be mounted before `dashboard()`. Without it, the route returns a JSON page descriptor instead of HTML.

## Configuration

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `path` | `string` | `"/"` | Tidak | URL where the dashboard `GET` route is mounted. |
| `title` | `string` | `"Panel"` in the rendered UI | Tidak | Title shown in the dashboard sidebar and masthead. When omitted, the component uses `"Panel"`. |
| `pagePath` | `string` | `"/dashboard"` | Tidak | React page registry key rendered at `path`. It is not a URL. |
| `donate` | `boolean` | `true` | Tidak | Shows or hides the Ko-fi link for this dashboard. When omitted, it follows the global value set by `reactPlugin({ donate })`. |

## Behavior and properties

### Rendered content

The dashboard server-renders:

- A sidebar with groups sorted by group name and resources nested by `metadata.parent`.
- A resource table with columns for the resource label (linking to its mount path), mount path, and enabled operation summary.
- A resource and group count in the masthead.
- A footer with the donate link when enabled.

Resources with `metadata.hidden: true` are excluded from both navigation and the table. Operation summaries are `Read only` when no write operation is enabled, `Full` when create, update, replace, and delete are all enabled, or a comma-separated list of the enabled write operations.

### Authorization and navigation filtering

`dashboard()` asks `getMountedRackTree(context)` for the tree on every request. That helper:

- Includes only rack plugins mounted on the serving Elysia application.
- Evaluates each resource's `authorization.list` rule with the request context.
- Returns a tree sorted by `metadata.order`, then plural label, label, or resource ID.

Because filtering happens before rendering, denied resources are absent from the sidebar and the rendered HTML. The dashboard route itself is not protected by `authorization`: add your own authentication, middleware, or network restriction if the dashboard should be private. Custom React pages need the same protection.

If a parent resource is denied by its `list` rule but a child is allowed and still points `metadata.parent` at that parent, the child becomes a root node. Resources are registered in memory during startup.

### Rendering and errors

`dashboard()` returns a page descriptor containing the current filtered rack tree, title, optional donate override, and the `resource` query string value. `reactPlugin()` intercepts that descriptor and renders it to HTML.

| Condition | Result |
|---|---|
| `reactPlugin()` is not mounted | The route returns the JSON page descriptor |
| `pagePath` does not exist in the page registry | `404` with plain text `Page Not Found` |
| A `list` rule throws | The error propagates to your Elysia error handler |
| `path` collides with another route | Normal Elysia route precedence/conflict behavior applies |

### Mutability, side effects, and performance

- Options are read when `dashboard()` mounts its route. Restart the server after changing `path`, `title`, `pagePath`, or `donate`; the mounted rack tree is rebuilt for each request.
- The route has no side effects on data or the registry. It reads the mounted rack tree and evaluates `list` rules.
- Reading the rack tree is in memory; the cost is the async `list` rule evaluation for each mounted resource per request.
- Keep `authorization.list` rules free of side effects and expensive work. They may run multiple times per page request (for example, once for the panel route and again while building navigation).
- The combined set of mounted racks is evaluated on each dashboard request; register resources during startup.

## Examples

::: code-group

```ts [base.ts — root dashboard]
import { Elysia } from "elysia";
import { dashboard } from "elysia-rack";
import { reactPlugin } from "elysia-rack/react";

const app = new Elysia()
  .use(reactPlugin())
  .use(dashboard());
// GET / renders a dashboard titled "Panel".
```

```ts [advanced.ts — custom path, title, donate, and query resource]
import { Elysia } from "elysia";
import { dashboard } from "elysia-rack";
import { reactPlugin } from "elysia-rack/react";

const app = new Elysia()
  .use(reactPlugin({ donate: true }))
  .use(
    dashboard({
      path: "/admin",
      title: "Operations",
      donate: false,
    }),
  );
// GET /admin and GET /admin?resource=products highlight the products resource.
```

```ts [multi-config.ts — grouped and nested resource configuration]
import { Elysia } from "elysia";
import { dashboard, rack } from "elysia-rack";
import { reactPlugin } from "elysia-rack/react";
import { categories, db, products, variants } from "./db";

const app = new Elysia()
  .use(reactPlugin())
  .use(dashboard({ title: "Catalog Admin" }))
  .use(
    rack("/catalog/products", {
      model: { drizzle: { db, table: products } },
      metadata: { id: "products", label: "Product", pluralLabel: "Products", group: "Catalog", order: 1 },
    }),
    rack("/catalog/variants", {
      model: { drizzle: { db, table: variants } },
      metadata: { id: "variants", label: "Variant", pluralLabel: "Variants", group: "Catalog", order: 2, parent: "products" },
    }),
    rack("/catalog/categories", {
      model: { drizzle: { db, table: categories } },
      metadata: { id: "categories", label: "Category", pluralLabel: "Categories", group: "Catalog", order: 3 },
    }),
  );
```

```ts [custom-page.ts — register a custom dashboard component]
import { Elysia } from "elysia";
import { dashboard, rack } from "elysia-rack";
import { reactPlugin } from "elysia-rack/react";
import OpsDashboard from "./ops-dashboard";
import { db, products } from "./db";

const app = new Elysia()
  .use(
    reactPlugin({
      pages: { "/ops": OpsDashboard },
    }),
  )
  .use(
    dashboard({
      path: "/ops",
      pagePath: "/ops",
      title: "Operations",
      donate: false,
    }),
  )
  .use(
    rack("/catalog/products", {
      model: { drizzle: { db, table: products } },
    }),
  );
// GET /ops renders OpsDashboard with the mounted, list-filtered racks.
```

```ts [edge-case.ts — protect the dashboard route]
import { Elysia } from "elysia";
import { dashboard } from "elysia-rack";
import { reactPlugin } from "elysia-rack/react";

const app = new Elysia()
  .use(reactPlugin())
  .use(
    dashboard({ path: "/admin", title: "Admin" }),
  )
  .onBeforeHandle(({ request, set, path }) => {
    if (path !== "/admin") return;
    if (!isSignedIn(request)) {
      set.status = 401;
      return { error: "Unauthorized" };
    }
  });
// isSignedIn is your application's session check.
```

:::

## Gotchas and best practices

::: warning No built-in auth
The dashboard route filters *navigation* with each resource's `list` rule, but the dashboard route itself is not protected. Protect it in your application when it should be private.
:::

::: tip Mount React first
Mount `reactPlugin()` before `dashboard()`. Otherwise the dashboard route returns the raw page descriptor as JSON.
:::

::: info `pagePath` is a registry key
`dashboard({ pagePath: "/custom" })` looks up `/custom` in the React page registry. To render a custom dashboard component, register it with `reactPlugin({ pages: { "/custom": MyDashboard } })` (or `views`) and point `pagePath` at it.
:::

::: warning Registration time
Resources registered after startup are not persisted in the registry and may not appear consistently in already-rendered pages. Register every rack during startup.
:::

## Related

- [React plugin](/tools/react-plugin)
- [Rack resource](/tools/rack)
- [Authorization](/tools/authorization)
- [Registry exports](/reference/exports)
