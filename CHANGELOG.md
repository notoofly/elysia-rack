## [0.8.6] — Unreleased

### TODO

- Complete the comprehensive authorization and source audit, including the remaining cross-unit, history, dependency, and parser reviews; record and independently verify the results.
- Run the security and release validation suite in an isolated container or VM against the final source state.
- Verify external provider integrations and deployment-dependent behavior, including Google Sheets, server authorization policies, and multi-instance idempotency stores.

## [0.8.5] — 2026-12-27

### Authorization and security

- Reserve the configured soft-delete timestamp for DELETE across all four providers. POST, PUT and PATCH can no longer set a deletion timestamp.
- Allow restore only through an authorized PATCH containing the deletion field alone set to `null`. PUT cannot restore a deleted row.
- Skip relation loaders and omit relation options from HTML and response metadata for fields hidden in both the table and forms, unless explicitly used as filters.
- Require a server-granted delete permission in the authorization example and deny unlisted operations, including PUT.
- Reject malformed object, non-finite, fractional, and unsafe list pagination values before they reach database or spreadsheet adapters; invalid pages fall back to page 1 and invalid limits to 1.
- Authorization callbacks now allow access only when they return the boolean `true`.
- Align the README and guides with callback return types, restore permissions, adapter search and write behavior, and panel bulk updates.
- Reject ambiguous numeric IDs in Prisma and numeric Drizzle routes; spreadsheet IDs are matched by their exact string representation.
- Add regression tests for per-object authorization, concurrent requests, and permission revocation.

### Idempotency

- Await `idempotency.scope` so hosts can resolve a verified session asynchronously; keep separate replay namespaces for tenant and principal identities.
- Allow a new reservation for an expired key even when the store is called directly without a preceding lookup. Verify unscoped duplicates during a pending insert and reuse after expiry.
- Limit live and pending keys per verified caller scope in the default memory store. The default is 100 scoped keys per resource and can be set with the second `createMemoryIdempotencyStore` argument.
- Enforce a hard limit of 1,000 pending and live keys by default in the memory store. A full store returns 503 before insertion and keeps existing records until expiry. Set a different limit with `createMemoryIdempotencyStore(maxEntries)`.
- Accept the first unscoped create and store only a conflict marker. Reusing its key during processing or within the TTL returns 409 without the original response, including for records from earlier versions.
- Coordinate requests with the same key before asynchronous store lookup within a rack instance.
- Add regression tests for concurrent lookups, authorization before replay, caller isolation, and retry after a store lookup fails.

### Adapters

- Preserve a private ExcelJS workbook's file mode when replacing it after a write; temporary files start with owner-only access.
- Treat non-finite numeric IDs, fractional Drizzle integer IDs, and IDs outside the PostgreSQL integer column range as missing before querying.
- Return 200 without row data for successful PUT, PATCH and DELETE requests with `returning: false`. Missing rows still return 404.
- Generate a text ID when the next spreadsheet ID would exceed the safe integer range, allowing later inserts to continue.
- Store structured JSON values as literal text in ExcelJS cells so request data cannot create formulas or hyperlinks.
- Verify literal cell types after reopening ExcelJS files and look up successive generated IDs beyond the numeric limit in both spreadsheet adapters.
- Return not found when deleting a row that was already soft-deleted, preserving its original deletion timestamp across Drizzle, Prisma, ExcelJS, and Google Sheets.
- Restrict ordinary Prisma updates and replacements to live rows when soft delete is enabled, while retaining explicit restore.
- Serialize spreadsheet writes to the same resource within one process, including across separate configurations.
- Clear Google Sheets cells correctly for null updates and soft-delete restores.
- Correct the Google Sheets concurrency guide. Cross-process or external row shifts can redirect a write; deployments with per-row authorization require exclusive worksheet ownership.
- Reject gaps in spreadsheet headers and prevent Excel creates from shifting existing data when the primary-key header is missing.

### Panel

- Use the list route's pagination limits and aliases on the initial page. Display an empty range on out-of-bounds pages and recognize `includeDeleted=1` on both initial and refreshed views.
- Keep column headers on empty tables so the first live results display correctly. When the schema is unknown, let the server infer the fields from those results.
- Preserve literal row IDs, cell text, action labels, and confirmations on refresh. Text containing `&`, `<`, or quotes now matches the original record.
- Show row delete independently of edit after initial rendering and live refresh. Edit needs detail and PATCH, while bulk updates and restore only need PATCH.
- Add an optional `bun run test:browser` panel check using a local Firefox installation and a temporary browser profile.

### Configuration

- Accept `rack({ path, model, ...options })` so developers can export and reuse a complete resource configuration object. The existing two-argument call remains supported.

### Build

- Fail the client build when either browser bundle or the HTML template is missing, so incomplete assets cannot silently pass the build.

### Upgrade notes

- Configure `idempotency.scope` with a stable, server-verified caller ID to replay a stored 201. Without it, callers share a key namespace and duplicates receive 409.
- Authorization callbacks returning truthy non-boolean values now deny access.
- Numeric aliases such as `01`, `+1`, and `1e0` no longer resolve to numeric IDs. Prisma also rejects ambiguous numeric-looking text IDs because the adapter cannot determine the primary-key type.
- Cross-instance idempotency and authorization tied to mutable ownership require atomic coordination in the application data layer. Spreadsheet write locks do not cover other processes or external editors.

## [0.8.0] — 2026-12-25

### Authorization and security

- Add `authorization.default` as a fallback for operation rules. Explicit rules take precedence.
- Pass trusted application-state permissions to authorization callbacks when request permissions are absent.
- Scope panel and dashboard navigation to the racks mounted on the serving application. Standalone pages default to empty navigation.
- Encode idempotency keys as distinct resource, caller scope, and client key components. Configured caller scopes must be nonempty.
- Require Elysia 1.4.31 or newer in the 1.x series.

### Upgrade notes

- Durable idempotency stores use a new key namespace. Retries across the upgrade can create a second record. See the configuration reference for cutover and migration guidance.
- Custom pages using registry helpers should use `getMountedRackTree(context)` for request-scoped navigation.

## [0.7.2] — 2026-12-25

### CI
- Publish workflow now uses Node 24 so npm CLI >= 11.5.1 can authenticate to npm via OIDC trusted publishing.

## [0.7.1] — 2026-11-21

### Spreadsheet data source adapters
- Added ExcelJS adapter (`model.exceljs`) for local `.xlsx` files and in-memory workbooks. Supports worksheet selection, header mapping, primary-key CRUD, in-memory query processing, atomic file persistence, and per-workbook write serialization.
- Added Google Sheets adapter (`model.googleSheets`) for Google Sheets API v4. Supports GoogleAuth/OAuth2/pre-authenticated clients, worksheet metadata resolution, header mapping, primary-key CRUD, batch reads/writes, metadata caching, and normalized API errors.
- Added optional peer dependencies `exceljs` and `googleapis`, plus subpath exports `elysia-rack/exceljs` and `elysia-rack/google-sheets`.
- Extended adapter resolution/types to `exceljs` and `google-sheets`; `CrudAdapter.describe` may be async for data-source introspection.
- Added spreadsheet integration guides and updated configuration/installation/troubleshooting docs.

# Changelog

## [0.7.0] — 2026-11-19

### Features
- Authorization-aware rack tree: `registerRack()` accepts a list check, `getAuthorizedRackTree(ctx)` filters racks by each rack's `authorization.list` rule, and dashboard/panel routes pass the filtered tree to React. Panels fall back to the full tree when no tree is provided.
- `rack()` now derives the list check from `options.authorization.list`, so sidebar links and pages stay consistent with route authorization.

### Fixes
- Request-scoped permissions in the playground now come from `.derive({ as: "global" }, ...)` instead of a `.decorate()` function, avoiding `ctx.permissions.includes is not a function`.
- Playground transactions are admin-only; product reads stay public and the product duplicate action still requires admin.
- The Show/Hide deleted toggle now updates its label, link, and hidden field after client-side data refreshes, without a page reload.

### Tests & docs
- Added regression tests for globally derived permissions and authorization-aware rack filtering.
- Documentation now targets version `0.7.0` and documents `getAuthorizedRackTree(ctx)`.

## [0.6.3] — 2026-11-16

### Fixes
- Drizzle adapter coerces string date values (e.g. from JSON bodies or panel forms) to `Date` for date-kind columns such as `integer(..., { mode: "timestamp" })` on create/replace/update. Previously these produced `500: value.getTime is not a function`.

### Typing
- `rack()` is now generic over the bound model: field-name types flow from the drizzle table into `query` (`searchable`, `filterable`, `sortable`, `defaultSort.field`), `metadata` (`hiddenFields`, `fields`), and `settings` (`primaryKey`, `deletedAtField`). Unknown keys are compile errors; prisma resources fall back to `string`.
- Drizzle field names are extracted from the table's internal `_.columns` record, so only real columns are accepted (not drizzle internals like `$inferSelect` or `getSQL`).
- Authorization rule functions receive a typed `ctx` with `resource` matching the bound model, plus `permissions` and `store`.
- All `any` types removed from `src/`; adapters use minimal structural interfaces (drizzle query-builder surface, prisma delegate) instead of untyped handles. The DOM client bundle is fully typed with standard `HTMLElement`/`HTMLDialogElement` DOM types.
- Zero type-erasing `unknown`: dynamic data (request bodies, rows, query maps, stores, idempotency records) now uses precise `JsonValue`/`Cell`/`RowData` contracts with validating guards (`isJsonValue`, `isJsonRecord`) instead of `Record<string, unknown>`. `unknown` remains only as type-guard parameters — the standard narrowing pattern.
- Namespace type re-exports (`Rack.CrudOptions<TModel>`, …) forward model generics; `_`-prefixed module aliases removed.

## [0.6.2] — 2026-11-16

### Fixes
- Drizzle `describe()` now uses drizzle's `is()` helper instead of `instanceof`, so panel create/edit forms render correctly even when the app and elysia-rack resolve separate `drizzle-orm` copies (duplicate class identity broke the `instanceof` check and caused a JSON-textarea fallback in the "New record" dialog).

## [0.6.1] — 2026-11-16

### Build & module system
- Switch `tsconfig.json` to `moduleResolution: "NodeNext"` and `module: "NodeNext"` for standard Node.js ESM resolution.
- All relative imports now use explicit `.ts` / `.tsx` extensions; dynamic imports use `.js` for `bun build` runtime resolution.
- `tsconfig.build.json` updated to `module: "NodeNext"` with `allowImportingTsExtensions: true` for declaration emission.

### Authorization context
- `CrudAuthorizationContext` now includes `permissions?: unknown`, so authorization rule functions can access auth payloads decorated on the Elysia context (e.g. by an auth plugin).
- `authorize()` passes `permissions` through to rule functions.

### Fixes
- Playground: explicit `ctx` types on authorization callbacks and route handlers (`params`, `status`, `body`).
- `tests/react.test.tsx`: corrected `.tsx` extensions for React component imports.
- `src/react/render.tsx` and `src/react/page/*`: corrected `.tsx` extensions for component imports.
- Dashboard request handler tests with typed `res.json()` casts.

### Coverage
- Added tests for `getRack`, `buildRackTree`, `flatRackTree`, and `dashboard` request handling.
- `src/rack/dashboard.ts` and `src/rack/registry.ts` now at 100% line coverage.

## [0.6.0] — 2026-11-15

Security fixes from the run-1 audit. Some changes are breaking.

### Authorization (breaking)
- String permission rules now fail closed and trust only server-side sources: `permissions` decorated on the context (`app.decorate`) or `app.state`. The caller-controlled `x-permissions` header is no longer accepted, and a string rule with no permission source now returns `403` instead of allowing the request. Mount a permission source before using string rules.

### Soft delete
- Drizzle: `update` and `replace` now include the alive predicate (`deletedAt IS NULL`), so soft-deleted rows return `404` and cannot be mutated. Restoring a row still requires an explicit authorized write.
- Prisma: caller filters can no longer overwrite the `deletedAt` alive predicate, so list/count cannot reveal soft-deleted rows.

### Idempotency
- New `idempotency.scope` callback namespaces keys per server-trusted caller (e.g. principal or tenant). Keys become `<resource>::<scope>::<key>`. Without `scope`, callers share one namespace; set it when multiple principals use a rack instance.
- The in-memory store no longer evicts live entries within their TTL, so the execute-once guarantee holds for the process lifetime. `maxEntries` is a soft ceiling that triggers an expired-entry purge. Use a durable shared store for strict execute-once across restarts or multiple instances.

## [0.5.8] — 2026-11-14

- Bump to 0.5.8.

## [0.5.5] — 2026-11-13

- Fix custom `panel.css`: previously replaced the default stylesheet entirely; now it is appended after the default `panel.css`, so custom rules cascade over and override specific tokens/rules without losing the base panel styles.

## [0.5.4] — 2026-11-13

- Docs: rewritten README.md — project header, key features, routes/configuration tables, custom actions, idempotency, soft delete, ORM adapters, authorization, dashboard, pages/theming, docs links, contributing, license, resources.

## [0.5.3] — 2026-11-13

- Release of CHANGELOG.md and docs/playground updates.

## [0.5.2] — 2026-11-13

- Docs: expanded README examples (`metadata.fields`, `actions`) and `src/playground.ts` demo (category relation field, Duplicate row action, Export CSV toolbar action, `includeDeleted`).

## [0.5.1] — 2026-11-13

### Panel actions
- New `actions` option: row actions and toolbar actions with `label`, `href` (`:id` placeholder), `method`, `confirm`, `icon`, `scope` (`row` | `toolbar`). Actions with a `method` issue a fetch and refresh the table; without a `method` they open a link.
- Custom actions are gated by per-operation authorization (same `authorization` config as CRUD operations).

### Panel UI & metadata
- Favicon: `metadata.icon` (Lucide icon name) rendered as an inline SVG `<link rel="icon">` in `<head>` via the `<!--app-head-->` marker.
- Field config: `metadata.fields` supports `label`, `format` (`text` | `number` | `currency` | `date` | `datetime` | `boolean` | `badge` | `json`), `currency`, `readOnly`, `hideInTable`, `hideInForm`, `order`, and `relation`.
  - `relation` renders a `<select>`; provide static `options` or an async `load()` function. The relation label is shown in table and detail views.
- `hiddenFields` keeps a field out of both table and form (shortcut for `hideInTable` + `hideInForm`).
- Detail view: panel dialog via `QUERY /data/:id`.

### Filters, bulk edit, soft delete
- Type-aware filter widgets: enum/boolean picks a select, dates get a date picker, numbers get numeric inputs, relations get a select. Column labels and sorting come from field config.
- Bulk edit: type-aware coercion and validation (`coerceFieldValue` handles number, boolean, JSON).
- Soft delete: `Show deleted` toggle passes `includeDeleted` through Drizzle and Prisma adapters, plus a `Restore` button (`PATCH` clearing `deletedAt`) gated on `operations.update !== false`.

### Fixes
- `deletedAtField` is no longer hardcoded ("deletedAt"); it now uses the configured field name.

## [0.4.0] — 2026-11-12 (baseline)

- Fix `ilike` search on SQLite/MySQL; easier React views via component + views.
