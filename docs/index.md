---
layout: home

hero:
  name: elysia-rack
  text: Model-driven CRUD for Elysia
  tagline: Turn a database model or spreadsheet into REST + QUERY routes, validation, authorization, OpenAPI metadata, and a server-rendered admin panel.

  actions:
    - theme: brand
      text: Get started
      link: /get-started/
    - theme: alt
      text: Quickstart
      link: /get-started/quickstart
    - theme: alt
      text: Configuration reference
      link: /reference/configuration

features:
  - title: One model, full CRUD
    details: Mount list, detail, create, replace, update, and delete routes from a Drizzle, Prisma, ExcelJS, or Google Sheets model.
  - title: Search, filters, and pagination
    details: Control allowed fields, default sorting, and page limits in one query configuration with consistent list envelopes.
  - title: Authorization that fails closed
    details: Protect each operation with booleans, permission strings, functions, or Better Auth Admin role mappings.
  - title: Built-in idempotency
    details: Require an Idempotency-Key on create requests, optionally scope replay to a verified caller, and plug in a shared store.
  - title: Panel and dashboard
    details: Render a React panel with forms, relations, bulk actions, soft-delete restore, theming, and custom pages.
  - title: OpenAPI-ready metadata
    details: Attach tags, descriptions, summaries, and operation IDs to generated Elysia routes for your OpenAPI plugin.
---

## What elysia-rack does

Describe a data source once with `rack()`. elysia-rack mounts:

- `QUERY` routes under `/data` for list and detail reads.
- `POST`, `PUT`, `PATCH`, and `DELETE` routes for mutations.
- `GET` routes for the resource panel and dashboard when `reactPlugin()` is mounted.
- A configurable, authorization-aware navigation tree built from mounted racks.

The documentation describes version `0.8.5` of the package.

## Documentation map

| Section | Start here | What you will find |
|---|---|---|
| **Get Started** | [Overview](/get-started/) | Prerequisites, installation, configuration basics, and a complete first resource |
| **Guides** | [Guides overview](/guides/) | Day-to-day panel and API usage, common tasks, and production notes |
| **Tools** | [Tools overview](/tools/) | Complete config, behavior, examples, errors, and gotchas for every tool and adapter |
| **Reference** | [Reference overview](/reference/) | Exhaustive configuration, routes and responses, exports and types, and FAQ |
| **Troubleshooting** | [Troubleshooting overview](/troubleshooting/) | Symptom-based diagnosis for panel, API, auth, and adapter problems |

## Main requirements

- Bun 1.0.0 or newer, or Node.js 20.0.0 or newer.
- Elysia 1.4.31 or newer in the 1.x series.
- React and React DOM 18 or newer when you use the panel, dashboard, or React pages.
- Install only the provider package you use: `drizzle-orm`, `exceljs`, or `googleapis`. Prisma needs no extra provider package.
- An existing database table, workbook worksheet, or Google Sheet. elysia-rack does not create tables or run migrations.

## Important limitations

- elysia-rack is a library that runs inside your Elysia server, not a standalone admin application.
- Reads use the non-standard `QUERY` HTTP method. Reverse proxies, load balancers, WAFs, and CDNs must allow it.
- It does not provide authentication or a login system. Add authentication in your application and configure authorization rules.
- The dashboard URL and custom React pages have no built-in authorization check. Navigation is filtered by each resource's `list` rule, but protect those routes in your application when they must be private.
- String permission rules fail closed when no server-trusted permission source exists. The `x-permissions` header is never trusted.
- The default idempotency store is in memory and is not shared between processes. A shared store needs additional atomic coordination for concurrent cross-instance creates.
- Spreadsheet adapters perform filtering, sorting, and pagination in memory and have no database transactions.
- Prisma does not expose runtime schema information, so an empty Prisma table falls back to a raw JSON create form.

## Links

- [Landing page](https://notoofly.github.io/elysia-rack/)
- [GitHub repository](https://github.com/notoofly/elysia-rack)
- [Rack Studio](https://notoofly.github.io/elysia-rack/studio/)
- [LICENSE](../LICENSE)
