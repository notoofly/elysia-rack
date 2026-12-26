# elysia-rack Documentation

elysia-rack is a library for the [Elysia](https://elysiajs.com) web framework. It turns a database model into a complete admin resource: a JSON API, search and filtering, validation, authorization, and a browser panel for creating, editing, and deleting records.

The documentation describes version `0.8.0` of the package.

## What it does

You describe one database table once. elysia-rack then provides:

- REST routes for list, detail, create, replace, update, and delete.
- A `QUERY` read API under `/data` for the panel and for client applications.
- Search, filtering, sorting, and pagination controlled by your configuration.
- Per-operation validation and authorization.
- Idempotent create requests.
- OpenAPI metadata for the generated routes.
- A server-rendered browser panel with table, create, edit, delete, and bulk actions.
- A dashboard page and sidebar built from every resource you register.

## Who should use it

Use elysia-rack if you already have:

- A Bun or Node.js application built with Elysia.
- A data source: Drizzle ORM, Prisma, ExcelJS workbook, or Google Sheets.
- A need for an internal admin API or a small back-office panel.

You do not need to build routes, table pages, or forms by hand. You do need to write a small amount of TypeScript configuration in your application.

## Main requirements

- Bun 1.0.0 or newer, or Node.js 20.0.0 or newer.
- Elysia 1.4.31 or newer in the 1.x series.
- React and React DOM 18 or newer if you use the panel.
- Install only the provider package you use: `drizzle-orm`, `exceljs`, or `googleapis`.
- A database and a table or model that already exist.

## Important limitations

- elysia-rack is a library, not a standalone application. It runs inside your Elysia server.
- It does not create database tables or run migrations.
- It does not provide a login system. You add authentication and authorization rules.
- The dashboard URL and custom pages have no built-in authorization check. Navigation is filtered by each resource's `list` rule, but protect the routes themselves in your application if they must not be public. Custom action endpoints also need their own checks.
- Reads use the non-standard `QUERY` HTTP method. Reverse proxies, load balancers, and CDNs must allow it.
- The default idempotency store is held in memory and is not shared between processes.
- String permission rules fail closed: when no server-trusted permission source is configured, the request is denied. Configure a permission source before relying on them.
- Search with the Drizzle adapter may fail on SQLite because the adapter uses the PostgreSQL `ILIKE` operator. See [Common issues](troubleshooting/common-issues.md).
- Spreadsheet adapters run query filtering/sorting/pagination in memory and have no database transactions.
- Prisma does not expose schema information at runtime, so Prisma-backed panels fall back to row columns and a raw JSON form.

## Documentation map

| Page | Purpose |
|---|---|
| [Getting started](getting-started.md) | Install, configure, and complete a first working operation |
| [Installation](installation/index.md) | Install and remove the package with Bun or npm |
| [Prerequisites](installation/prerequisites.md) | Runtimes, peer dependencies, database, and network requirements |
| [Configuration overview](configuration/index.md) | Where configuration lives and how the parts fit together |
| [Configuration reference](configuration/configuration-reference.md) | Every user-facing option with defaults |
| [Basic usage](guides/basic-usage.md) | Use the panel, API, and dashboard day to day |
| [Common workflows](guides/common-workflows.md) | Read-only resources, soft delete, navigation, protection, and theming |
| [Authorization](guides/authorization.md) | Operation rules, permission sources, denial responses, and navigation filtering |
| [Better Auth Admin (unreleased)](guides/better-auth.md) | Map Better Auth Admin roles and grants to rack operations |
| [Advanced usage](guides/advanced-usage.md) | Custom pages, registry helpers, shared stores, and production setup |
| [ExcelJS integration](guides/exceljs-integration.md) | Use local `.xlsx` files/workbooks as data sources |
| [Google Sheets integration](guides/google-sheets-integration.md) | Use Google Sheets as a remote data source |
| [Common issues](troubleshooting/common-issues.md) | Diagnose installation, configuration, and runtime problems |
| [FAQ](faq.md) | Short answers about compatibility, usage, and limitations |

## License

MIT. See the [LICENSE](../LICENSE) file in the repository.
