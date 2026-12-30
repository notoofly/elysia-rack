# Get Started

This section takes you from an empty Elysia application to a working resource with a JSON API and browser panel.

## Choose your path

| Goal | Page |
|---|---|
| Check runtimes, peer packages, and network requirements | [Prerequisites](/get-started/prerequisites) |
| Add and verify the package | [Installation](/get-started/installation) |
| Build a complete first resource with Drizzle and SQLite | [Quickstart](/get-started/quickstart) |
| Understand where every option lives and when it is read | [Configuration basics](/get-started/configuration) |

## The three building blocks

| Function | Import | Role |
|---|---|---|
| `rack(path, options)` | `elysia-rack` | Registers one resource, mounts its routes, and stores navigation metadata |
| `dashboard(options)` | `elysia-rack` | Mounts a dashboard page that lists registered resources |
| `reactPlugin(options)` | `elysia-rack/react` | Serves panel assets and renders React pages to HTML |
| `page(path, props)` | `elysia-rack/react` | Describes a React page for a custom route |

Only `rack()` and its `model` option are required to expose an API. The panel and dashboard are optional.

## Recommended setup order

Mount `reactPlugin()` before `dashboard()` and any `rack()` calls so the React page hook is registered before the routes that return page descriptors:

```ts [server.ts]
import { Elysia } from "elysia";
import { dashboard, rack } from "elysia-rack";
import { reactPlugin } from "elysia-rack/react";

const app = new Elysia()
  .use(reactPlugin())
  .use(dashboard({ title: "My Panel", path: "/" }))
  .use(rack("/catalog/products", { model }))
  .use(rack("/catalog/categories", { model }));
```

Without `reactPlugin()`, a panel or dashboard route returns a JSON page descriptor instead of HTML. The data API still works.

::: tip Next step
Complete [Prerequisites](/get-started/prerequisites), then follow the [Quickstart](/get-started/quickstart) for a full working example.
:::
