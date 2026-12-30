# React plugin

`reactPlugin()` from `elysia-rack/react` turns React page descriptors into server-rendered HTML, serves the built-in panel assets under `/__rack/*`, and optionally mounts custom React pages. The package also exports `page()`, `lazyPage()`, and the built-in `pages` registry from the same entry.

## When to use it

Use `reactPlugin()` whenever you want the browser panel, dashboard, or custom React pages rendered as HTML.

You do not need `reactPlugin()` when you only use the JSON API. Without it, panel and dashboard routes return page descriptors as JSON. Do not use `reactPlugin()` as an authentication layer: custom pages have no built-in authorization.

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
    }),
  )
  .listen(3000);
```

```ts [custom-page.tsx]
export default function Hello({ name }: { name: string }) {
  return <main style={{ padding: 24 }}>Hello {name}</main>;
}
```

```ts [register-page.ts]
import { Elysia } from "elysia";
import { lazyPage, page, reactPlugin } from "elysia-rack/react";

const myPages = {
  "/hello": lazyPage(() => import("./hello")),
};

const app = new Elysia()
  .use(reactPlugin({ pages: myPages }))
  .get("/hello", () => page("/hello", { name: "Ada" }));
```

:::

## Configuration

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `pages` | `Record<string, Component \| Loader> \| Record<string, Component \| Loader>[]` | built-in `pages` (`"/dashboard"`, `"/panel"`) | Tidak | Additional React page registry entries. Arrays are merged in order; later entries win on key collisions. |
| `views` | `{ path: string; component: Component \| Loader; props?: object }[]` | none | Tidak | Pages auto-mounted at their `path` with a `GET` route. No `page()` call is needed. |
| `css` | `string \| { path?: string; content?: string }` | built-in `dist/panel.css` | Tidak | Overrides the panel stylesheet; custom CSS is appended after the default stylesheet. |
| `panelCss` | `string \| { path?: string; content?: string }` | `undefined` | Tidak | Alias for `css`; ignored when `css` is also provided. |
| `donate` | `boolean` | `true` | Tidak | Sets the global default for the Ko-fi link shown by panels and dashboards. |

### `views` entry

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `path` | `string` | — | Ya | URL path where a `GET` route is mounted. |
| `component` | React component or `lazyPage()` loader | — | Ya | Component rendered for the route. |
| `props` | `object` | `{}` | Tidak | Props passed to the component. |

## Behavior and properties

### Page registry and rendering

The plugin starts with two built-in page keys:

- `"/dashboard"` — the dashboard component.
- `"/panel"` — the resource panel component.

Custom `pages` are merged over those defaults; a custom component using the same key replaces the built-in page. `views` are appended after `pages`, so a view with the same path key wins over a `pages` entry. All entries are resolved at startup.

`page(path, props)` returns a page descriptor `{ [symbol]: true, path, props }`. When a route returns that descriptor, the plugin's `onAfterHandle` hook server-renders the matching registry entry with the same HTML shell used by the built-in pages. Unknown keys return `404` with plain text `Page Not Found`.

`lazyPage(loader)` marks a `() => import(...)` function as a lazy loader. A function entry that is not marked with `lazyPage` is treated as a React component.

Page titles are resolved from `props.metadata.pluralLabel`, then `props.metadata.label`, then the page key. When `props.metadata.icon` is present, the renderer also emits an inline SVG favicon.

### Assets and CSS overrides

The plugin mounts `GET /__rack/:name` for:

| URL | Content type | Source |
|---|---|---|
| `/__rack/panel.css` | `text/css; charset=utf-8` | Built-in `panel.css` plus any custom CSS override |
| `/__rack/panel-theme.js` | `text/javascript; charset=utf-8` | Built-in browser theme toggle |
| `/__rack/panel-app.js` | `text/javascript; charset=utf-8` | Built-in browser panel actions |

Responses include `Cache-Control: public, max-age=3600`. Unknown asset names or missing files return `404` with `Panel asset not found`. Assets are resolved from the package `dist` directory or, when present, `dist` in the current working directory.

Custom CSS rules:

- `reactPlugin({ css })` takes precedence over `panelCss` when both are set.
- `{ content: "..." }` is always raw CSS.
- `{ path: "..." }` is always treated as a file path; the path is checked as given, relative to `process.cwd()`, and relative to the package `dist` directory.
- A plain string is treated as a file if one of those paths exists. Otherwise it is treated as raw CSS when it contains `{` or a newline; otherwise it falls back to the default stylesheet.
- A missing or unreadable file falls back to the default stylesheet.
- Custom CSS is cached in memory after the first load. Restart the server after changing it.
- Custom CSS is appended after the built-in stylesheet with a `/* Custom panel.css overrides */` comment. It never replaces the base styles.

### Donate global

`reactPlugin({ donate })` updates a process-global donate default. Panels use that default; `dashboard({ donate })` can override it per dashboard. Because the value is global, the last `reactPlugin()` call during startup sets the default for panels rendered in that process.

### Mutability, side effects, performance, and errors

- Options are merged into the page registry and view routes when `reactPlugin()` runs. Restart the server to pick up changes. The custom CSS override is cached after its first load.
- The plugin has process-level side effects: it sets the global donate default, mounts `GET /__rack/:name`, and mounts a route for each `views` entry. The global donate value is shared by panels in the process, so the last `reactPlugin()` call wins.
- Missing asset names or files return `404` `Panel asset not found`; an unknown page key returns `404` `Page Not Found`; a missing or unreadable CSS file falls back to the default stylesheet. Component render errors, failed lazy imports, and authorization errors are not caught by the plugin and follow Elysia error handling.
- Custom pages are server-rendered on each request and do not ship a browser hydration bundle. Only the built-in panel includes the browser bundle for live actions.
- Each rendered response streams React HTML and reuses the cached HTML template and CSS override.
- `views` mount regular routes when the plugin is created; avoid `path` collisions with your own routes or rack mount paths.
- Custom pages and custom views have no built-in authorization or CSRF protection. Protect them in your application.

## Examples

::: code-group

```ts [base.ts — default plugin]
import { Elysia } from "elysia";
import { dashboard } from "elysia-rack";
import { reactPlugin } from "elysia-rack/react";

const app = new Elysia()
  .use(reactPlugin())
  .use(dashboard());
```

```tsx [advanced.tsx — custom page, lazy loader, CSS, donate]
// hello.tsx
export default function Hello({ name }: { name: string }) {
  return <main style={{ padding: 24 }}>Hello {name}</main>;
}
```

```ts [advanced.ts — register page and CSS]
import { Elysia } from "elysia";
import { dashboard } from "elysia-rack";
import { lazyPage, page, reactPlugin } from "elysia-rack/react";

const app = new Elysia()
  .use(
    reactPlugin({
      pages: {
        "/hello": lazyPage(() => import("./hello")),
      },
      css: {
        content: ":root { --color-primary: #0055aa; }",
      },
      donate: false,
    }),
  )
  .use(dashboard())
  .get("/hello", () => page("/hello", { name: "Ada" }));
```

```ts [multi-config.ts — merge registries and auto-mounted views]
import { Elysia } from "elysia";
import Hello from "./hello";
import Admin from "./admin";
import { pages, reactPlugin } from "elysia-rack/react";

const adminPages = {
  "/admin": Admin,
  "/hello": Hello,
};

const app = new Elysia().use(
  reactPlugin({
    pages: [pages, adminPages],
    views: [
      { path: "/hello", component: Hello, props: { name: "Ada" } },
    ],
    panelCss: { path: "./panel-overrides.css" },
  }),
);
```

```ts [edge-case.ts — unknown page or missing CSS file]
import { Elysia } from "elysia";
import { page, reactPlugin } from "elysia-rack/react";

const app = new Elysia()
  .use(reactPlugin({ css: { path: "./missing-panel.css" } }))
  .get("/missing-page", () => page("/not-registered"));
// /missing-page returns 404 "Page Not Found".
// The missing CSS file falls back to the default panel stylesheet.
```

:::

## Gotchas and best practices

::: warning Mount order
Mount `reactPlugin()` before `dashboard()`, `rack()`, and custom routes that return `page()`. Without the hook, descriptors are returned as JSON instead of HTML.
:::

::: tip Prefer explicit CSS forms
Use `{ content: "..." }` for raw CSS and `{ path: "..." }` for files. Plain string heuristics can surprise you when a value has no `{` or newline and is not an existing file.
:::

::: info Custom pages are server-rendered only
Only the built-in panel ships a browser bundle for create, edit, delete, bulk, and restore actions. Custom pages render HTML without client hydration.
:::

::: danger Protect custom pages and actions
`reactPlugin()` does not add authentication to custom pages or views. Use your application's middleware or call [`authorize()`](/tools/authorization) before rendering protected content.
:::

::: warning Lazy loaders need `lazyPage()`
Wrap dynamic imports with `lazyPage(() => import("./Page"))`. A bare function is treated as a React component and will not be awaited as a loader.
:::

## Related

- [Dashboard](/tools/dashboard)
- [Rack resource](/tools/rack)
- [Authorization](/tools/authorization)
- [Exports and types](/reference/exports)
