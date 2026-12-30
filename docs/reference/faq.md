# Frequently asked questions

Short answers about compatibility, configuration, daily usage, access control, data behavior, and deployment. Follow the linked pages for full options and examples.

## General

### Is elysia-rack a standalone admin application?

No. It is a library that runs inside an Elysia application. You install it, configure resources in your code, and start your own server.

### Who is it for?

Developers and administrators who already run an Elysia application with Drizzle ORM, Prisma, ExcelJS, or Google Sheets and want a ready-made JSON API and panel for their data.

### Does it create database tables or migrations?

No. You define the table or model with your ORM. elysia-rack uses what already exists. Spreadsheet adapters can add headers or `deletedAt` columns to worksheets, but they do not create database schemas.

## Installation and compatibility

### Which operating systems are supported?

elysia-rack declares no OS restriction. It runs anywhere Bun 1.0.0 or newer, or Node.js 20.0.0 or newer, runs. The procedures in this documentation were validated on Linux. macOS and Windows were not tested for this documentation.

### Can I use it with Node.js instead of Bun?

Yes. Node.js 20.0.0 and newer is supported. The examples use Bun for convenience.

### Which versions of Elysia and React do I need?

Elysia `^1.4.31` (1.x series) and React and React DOM 18 or newer if you use the panel or dashboard.

### Do I need Drizzle ORM if I use Prisma, ExcelJS, or Google Sheets?

No. Install only the provider package you use: `drizzle-orm ^0.45.0`, `exceljs ^4.4.0`, or `googleapis ^140.0.0`. The three provider peers are optional.

### Can I use Excel files or Google Sheets?

Yes. Configure `model.exceljs` for `.xlsx` workbooks/files or `model.googleSheets` for Google Sheets API v4. Install `exceljs` or `googleapis` respectively. See [ExcelJS adapter](/tools/exceljs) and [Google Sheets adapter](/tools/google-sheets).

### Can I use another ORM?

Supported adapters are Drizzle, Prisma, ExcelJS, and Google Sheets. Other sources need a compatible adapter implementation.

### Does it work with pnpm or Yarn?

The package is on the public npm registry and should install with any npm-compatible package manager. Only Bun and npm were validated for this documentation.

## Configuration

### Do I need a configuration file?

No. Configuration is passed to `rack()`, `dashboard()`, and `reactPlugin()` in your application code.

### Does elysia-rack read environment variables?

No. It reads no environment variables. Your application can read them to build the database connection or Google auth client.

### Which options are required?

`rack()` requires the URL `path` and `model`. Every other options object key has a default. `dashboard()` and `reactPlugin()` are optional and take optional options.

### How do I change the primary key?

Set `settings.primaryKey`. It defaults to `id` and is not detected from the database schema. ExcelJS and Google Sheets also accept `model.exceljs.primaryKey` or `model.googleSheets.primaryKey`, which take precedence over `settings.primaryKey`. See [Use a non-`id` primary key](/guides/common-workflows#use-a-non-id-primary-key).

### How do I turn off one operation?

Set that operation to `false` in `operations`. Disabled routes return `404` and their panel controls are hidden.

### How do I make the panel read-only?

Enable `list` and `detail` (or leave them enabled), and disable `create`, `replace`, `update`, and `delete`. See [Make a resource read-only](/guides/common-workflows#make-a-resource-read-only).

### How do I disable the panel but keep the API?

Set `page: { enabled: false }` for that resource. Data routes stay mounted.

### Can I configure one rack once and reuse it?

Yes. `rack({ path, model, ...options })` accepts the path in the options object. See [Rack resource](/tools/rack).

## Daily usage

### Why do reads use `QUERY` instead of `GET`?

`QUERY` is the read method implemented by elysia-rack. Use `QUERY` for `/data` endpoints. `GET` on the resource path serves the panel, not data. See [API routes and responses](/reference/api-routes).

### Does the panel work without JavaScript?

List navigation, search/filter/sort forms, and pagination links continue to work. Create, edit, delete, restore, and bulk actions require JavaScript. See [Basic usage](/guides/basic-usage).

### Why does `POST` require a header?

Create requests use idempotency keys by default to prevent duplicates when a client retries. Send a unique `Idempotency-Key`, or set `idempotency.required` to `false`. Set `idempotency.enabled: false` to remove handling completely.

### Can I reuse the same idempotency key on different resources?

Yes. Keys are scoped per resource. Within a resource, unscoped callers share one namespace and duplicate keys return `409`. Set `idempotency.scope` from a verified caller identity to isolate keys and enable replay for the same caller.

### How long are idempotency keys remembered?

The default TTL is `86400` seconds (24 hours). Change it with `idempotency.ttl`. The default memory store accepts up to 1,000 pending and live keys, with a limit of 100 per verified caller scope. A new key returns `503` when either limit is reached. See [Idempotency](/tools/idempotency).

### Why does search not appear in the panel?

Search appears only when `query.searchable` contains fields. If `searchable` is omitted, adapters ignore the search parameter.

### How does Drizzle search work across databases?

The adapter uses `ILIKE` on PostgreSQL and `LIKE` on SQLite and MySQL. See [Drizzle adapter](/tools/drizzle).

### Why is a filter ignored?

If `query.filterable` is set, only listed fields are accepted. Unlisted filters are dropped silently. If `filterable` is omitted, non-reserved parameters are accepted as filters. See [Query and filters](/tools/query).

### Why can a record not be edited from the panel?

Editing needs `detail` to load the row and `update` to save it with `PATCH`. Check both operations. `replace` is not used by the panel edit dialog.

### What appears in the create dialog for Prisma?

Prisma does not expose runtime field metadata, so `describe()` returns `[]`. On a non-empty table the panel derives columns from existing rows; on an empty table it shows a raw JSON body field. See [Prisma adapter](/tools/prisma).

### Can I delete real columns or rows with soft delete enabled?

No. Delete writes a timestamp and reads skip that row. Use a separate retention or purge job if records must be physically removed.

## Access control

### Is authentication included?

No. You add authentication in your application and provide a server-trusted `permissions` list or function rules.

### Does the panel respect authorization rules?

The panel page uses the `list` rule. Panel actions use the matching create, update, and delete rules. Detail loading uses the `detail` rule. The panel still renders controls from `operations` flags, so an action can be visible while its API call returns `403`.

### Does the dashboard respect authorization rules?

Navigation is filtered by each resource's `list` rule, but the dashboard route and custom pages have no built-in authorization. Protect their URLs yourself.

### Can I use Better Auth Admin roles?

Yes, with the `elysia-rack/better-auth` subpath. `useBetterAuth()` maps rack operations to Better Auth Admin resource actions and checks the session and permission on every request. Unmapped operations are denied. See [Better Auth Admin](/tools/better-auth).

### Why do string permission rules deny requests?

String rules fail closed: when no server-trusted permission source exists, the request is denied. Provide `permissions` through `app.derive`, `app.decorate`, or `app.state` before relying on them. The `x-permissions` header is not trusted. See [Authorization](/tools/authorization).

## Data and behavior

### Does it validate input?

Yes, when you attach schemas to `validation`. Validation failures return `422`. Validation checks shapes, not ownership or business rules.

### Does it enforce ownership or tenancy?

Not by itself. Authorization rules decide whether a caller may perform an operation; they do not filter rows. Use authorization functions for operation-level checks and your database layer for row-level scoping.

### What happens when I delete with soft delete enabled?

The record is timestamped in the configured column and hidden from reads. It is not physically removed. A `PATCH` whose only key is `{ [deletedAtField]: null }` restores it when `update` is enabled and authorized.

### Why is `PUT` not clearing omitted fields with Drizzle or Prisma?

Those adapters use update semantics for both `PUT` and `PATCH`; omitted fields stay unchanged. Spreadsheet adapters do clear omitted columns on `PUT`. See the adapter pages for exact behavior.

### What error shape do spreadsheet adapters return?

Adapter failures are `SpreadsheetAdapterError` objects with `name: "SpreadsheetAdapterError"`, a `.code` such as `FILE_NOT_FOUND`, `INVALID_HEADER`, `AUTH_FAILURE`, or `API_QUOTA`, and an optional `.cause`. They propagate to your Elysia error handler unless caught. See [ExcelJS adapter](/tools/exceljs) and [Google Sheets adapter](/tools/google-sheets).

### Can I use a custom stylesheet?

Yes. Pass `css` or `panelCss` to `reactPlugin`. The override is appended after the default panel stylesheet, so custom rules cascade over the base. Restart to pick up CSS changes.

### Can I hide the donate link?

Yes. Use `reactPlugin({ donate: false })` for the global default or `dashboard({ donate: false })` for one dashboard.

## Deployment and updates

### Do I need to configure my proxy for anything?

Yes. Every proxy, load balancer, WAF, and CDN must allow the `QUERY` method.

### How do I update elysia-rack?

Run `bun update elysia-rack` or `npm update elysia-rack`, review the release notes, then restart the application and verify list, create, update, and delete. See [Upgrade planning](/guides/advanced-usage#upgrade-planning).

### How do I uninstall it?

Run `bun remove elysia-rack` or `npm uninstall elysia-rack`, then remove the `.use(rack(...))` calls from your application. Uninstalling does not change your database or spreadsheet files.

### Is there a hosted or managed version?

No. You host the Elysia application yourself.

### Is it suitable for multiple server instances?

Yes, with conditions: configure a shared idempotency store, register resources during startup on every instance, and remember that the `get`/`set` store contract does not prevent simultaneous creates across instances. Spreadsheet write locks are also in-process only. See [Production deployment checklist](/guides/advanced-usage#production-deployment-checklist).

## License

### What license is elysia-rack under?

MIT. See the [LICENSE](https://github.com/notoofly/elysia-rack/blob/main/LICENSE) file in the repository.
