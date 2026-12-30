# Tools

This section documents every configurable part of elysia-rack. Each tool page follows the same structure so you can find an option, understand its behavior, and copy a working example quickly:

1. Summary and purpose.
2. When to use it and when not to.
3. Quick usage.
4. A full configuration table with `Nama Opsi`, `Tipe`, `Default`, `Wajib?`, and `Deskripsi`.
5. Behavior, side effects, mutability, performance, and errors.
6. Base, advanced, multi-config, and error/edge-case examples.
7. Gotchas and best practices.
8. Related links.

## Core tools

| Tool | Import | Use it for |
|---|---|---|
| [Rack resource](/tools/rack) | `elysia-rack` | Mount CRUD routes, panel, metadata, validation, and lifecycle options |
| [Dashboard](/tools/dashboard) | `elysia-rack` | Render a navigation overview of mounted resources |
| [React plugin](/tools/react-plugin) | `elysia-rack/react` | Serve panel assets, render React pages, and customize the stylesheet |
| [Query and filters](/tools/query) | `elysia-rack` | Control search, filtering, sorting, and pagination |
| [Idempotency](/tools/idempotency) | `elysia-rack` | Require create keys, replay scoped responses, and configure stores |
| [OpenAPI metadata](/tools/openapi) | `elysia-rack` | Attach tags, descriptions, summaries, and operation IDs to routes |

## Security tools

| Tool | Import | Use it for |
|---|---|---|
| [Authorization](/tools/authorization) | `elysia-rack` | Protect operations with booleans, permissions, functions, and navigation filtering |
| [Better Auth Admin](/tools/better-auth) | `elysia-rack/better-auth` | Map Better Auth Admin statements and grants to rack operations |

## Data adapters

| Adapter | Model key | Provider package | Use it for |
|---|---|---|---|
| [Drizzle adapter](/tools/drizzle) | `model.drizzle` | `drizzle-orm` | SQL databases through Drizzle ORM |
| [Prisma adapter](/tools/prisma) | `model.prisma` | none | Prisma client model delegates |
| [ExcelJS adapter](/tools/exceljs) | `model.exceljs` | `exceljs` | Local `.xlsx` files and in-memory workbooks |
| [Google Sheets adapter](/tools/google-sheets) | `model.googleSheets` | `googleapis` | Google Sheets API v4 worksheets |

## How the tools fit together

- `rack()` selects exactly one adapter from the `model` shape.
- `reactPlugin()` must be mounted before `dashboard()`, `rack()`, or custom pages that return page descriptors.
- `authorization`, `query`, `idempotency`, `validation`, `settings`, `metadata`, `actions`, `page`, and `openapi` are sibling options of `rack()`, not nested under `settings`.
- `dashboard()` and custom React pages are plain Elysia routes and have no built-in authentication or authorization.

See the [Configuration reference](/reference/configuration) for a single-page list of every option and default.
