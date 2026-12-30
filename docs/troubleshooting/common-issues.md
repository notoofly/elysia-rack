# Common issues

Use this page when elysia-rack does not behave as expected. Each entry follows the same structure: problem, possible cause, solution, and verification. For setup steps, see [Installation](/get-started/installation). For every option and default, see [Configuration reference](/reference/configuration). For short answers, see [FAQ](/reference/faq).

## Panel and dashboard

### The panel URL returns JSON instead of an HTML page

**Problem:** visiting a resource path such as `/catalog/products` returns a JSON object with a `path` and `props` field instead of the panel.

**Possible cause:** `reactPlugin()` is not mounted, or it was mounted after the route that returns the page. Without the plugin, the page descriptor is returned as JSON.

**Solution:**

1. Import the plugin from `elysia-rack/react`.
2. Mount it before `dashboard()` and before any `rack()` call.

```ts [server.ts]
import { reactPlugin } from "elysia-rack/react";

new Elysia()
  .use(reactPlugin())
  .use(dashboard())
  .use(rack("/catalog/products", { model }));
```

**Verification:** reload the resource path. The response should be HTML with the panel layout.

### The dashboard returns JSON

**Problem:** the dashboard path returns a JSON page descriptor.

**Possible cause:** same as the panel issue. `reactPlugin()` is missing or mounted too late.

**Solution:** mount `reactPlugin()` before `dashboard()`.

**Verification:** reload the dashboard path. The response should be HTML.

### Panel styles or scripts return 404

**Problem:** the panel loads without styling or the create, edit, and delete actions do not work. The browser network tab shows `404` for `/__rack/panel.css`, `/__rack/panel-app.js`, or `/__rack/panel-theme.js`.

**Possible cause:** the package assets are missing from the deployment, or the process cannot read the package `dist` directory. The route returns `404` with the text `Panel asset not found`.

**Solution:**

1. Confirm the installed package includes its `dist` directory.
2. Reinstall the package if files are missing.
3. Confirm the application process can read the installed package files.
4. Restart the application after reinstalling.

**Verification:** request each asset and confirm `200`:

```bash [terminal]
curl -I http://localhost:3000/__rack/panel.css
curl -I http://localhost:3000/__rack/panel-app.js
curl -I http://localhost:3000/__rack/panel-theme.js
```

The CSS response should be `text/css`. The script responses should be JavaScript.

### The stylesheet override is not applied

**Problem:** the panel still uses the default appearance after passing `css` or `panelCss` to `reactPlugin()`.

**Possible cause:** a file path was passed but the file does not exist, a plain string without `{` or a newline was treated as a path rather than CSS, the custom CSS was cached from an earlier load, or the server was not restarted.

**Solution:**

1. Use `{ content: "..." }` for raw CSS.
2. Use `{ path: "./file.css" }` for a file path.
3. Confirm the file exists relative to the working directory or the package `dist` directory.
4. Restart the server after changing the CSS; it is cached per `reactPlugin()` instance after the first load.

**Verification:** request `/__rack/panel.css` and confirm it contains your rules appended after the default stylesheet. See [React plugin](/tools/react-plugin#assets-and-css-overrides).

### A dashboard or custom page has no built-in authorization

**Problem:** a user can open the dashboard or a custom React page even though resources are hidden from navigation.

**Possible cause:** `authorization` rules only protect `rack()` routes and filter the navigation tree. The dashboard route, custom pages, and custom action URLs are plain Elysia routes.

**Solution:** protect the dashboard path, custom pages, and action endpoints with your own Elysia middleware or by calling `authorize()` inside the route. See [Authorization](/tools/authorization) and [Dashboard](/tools/dashboard).

## Requests and status codes

### Create returns 400

**Problem:** a `POST` request returns `400` with the error `Idempotency-Key header is required` (or the configured header name).

**Possible cause:** idempotency is enabled and required by default, and the request did not include the configured header.

**Solution:** send a unique key per create attempt:

```bash [terminal]
curl -X POST http://localhost:3000/catalog/products \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: 550e8400-e29b-41d4-a716-446655440000' \
  -d '{"name":"Keyboard"}'
```

If your clients cannot send keys, set:

```ts [server.ts]
idempotency: { required: false }
```

To remove the handling entirely, set `enabled: false`.

**Verification:** the same request returns `201`.

### Create returns 409 or 503

**Problem:** `POST` returns `409` `Idempotency key already in use` or `503` `Idempotency store is full`.

**Possible cause:** an unscoped key that is already pending or live within TTL returns `409`. With `idempotency.scope` configured, the same caller and key replays the stored response instead (`201` with `Idempotent-Replayed: true`). A `503` means the store could not reserve a new slot; no row was inserted.

**Solution:**

1. For `409`, check whether the original create succeeded before submitting a new key.
2. To let the same verified caller retry and receive its stored response, configure `idempotency.scope` from a server-verified identity.
3. For `503`, retry with the same key once capacity frees up after TTL expiry, or raise capacity with `createMemoryIdempotencyStore(maxEntries, maxEntriesPerScope)` or use a shared durable store.

**Verification:** repeat the request with the same key and a verified scope; the response should be the stored status and body with `Idempotent-Replayed: true`. See [Idempotency](/tools/idempotency).

### Requests return 403

**Problem:** the API or panel returns `403` with `Forbidden`.

**Possible cause:**

- An authorization rule denied the request (`operation` field identifies it, and string rules include `requiredPermission`).
- The configured `idempotency.scope` callback returned a missing or blank value for a keyed create.
- A create, replace, or update body wrote the soft-delete field in a disallowed shape (not the exact `PATCH` restore body).

**Solution:**

1. Check the `operation` and `requiredPermission` fields in the response body.
2. For a `false` rule, change it to `true`, a function, or a valid permission.
3. For a string rule, provide the permission through `app.decorate`, `app.derive`, or `app.state`, mounted before the resource routes. `x-permissions` is never trusted.
4. For a function rule, return the strict boolean `true`; other truthy values deny.
5. For soft delete, use `DELETE` to delete and only `PATCH` with exactly `{ "<deletedAtField>": null }` to restore.
6. For keyed creates, make `idempotency.scope` return a nonblank string from verified identity.

**Verification:** repeat the request with the required permission or shape. The response should no longer be `403`.

**Note:** string rules fail closed. If no trusted permission source is configured, the request is denied. See [Authorization](/tools/authorization).

### Requests return 422

**Problem:** a create, update, replace, detail, or delete request returns `422`.

**Possible cause:** a validation schema rejected the input. The `params` schema also applies to item routes, including detail and delete. Validation runs before authorization.

**Solution:**

1. Read the validation response body to find the failing field.
2. Send values that match the schema types and constraints.
3. If using soft-delete restore and `validation.update`, allow the restore shape `{ [deletedAtField]: null }`.
4. Adjust the schema only if the restriction is wrong.

**Verification:** the same request with corrected input succeeds.

### An item route returns 404 for an existing row

**Problem:** a record exists, but a detail, update, or delete request returns `404`.

**Possible cause:** the route ID does not match the primary key, the operation or route is disabled, the row is soft-deleted, or the ID has an unsupported type or spelling.

**Solution:**

1. Confirm `settings.primaryKey` (or `model.exceljs.primaryKey` / `model.googleSheets.primaryKey`) matches the real key column or header. The default is `id` and is not detected automatically.
2. Use the value from that column in the URL exactly as returned. Numeric columns reject ambiguous spellings such as `01`, `+1`, and `1e0`; Drizzle also rejects fractional values, unsafe integers, and out-of-range PostgreSQL smallint/integer values. Spreadsheet IDs compare as exact strings.
3. Confirm the operation is enabled; disabled routes return `404`.
4. With soft delete enabled, confirm the row is not deleted unless you are restoring it with the exact `PATCH` shape.

**Verification:** request the row through the list endpoint, copy the primary key value from `data`, and use it in the item URL.

### Adapter or database errors return 500 instead of a rack envelope

**Problem:** a request returns `500` (or your Elysia error handler output) instead of a rack JSON envelope.

**Possible cause:** rack converts only its own known conditions (authorization denial, not found, idempotency conflicts/capacity, reserved deletion-field writes) into responses. Adapter errors, validation errors generated by Elysia, authorization function throws, scope callback throws, and store errors propagate or are handled by Elysia.

**Solution:** add an Elysia `onError` handler, inspect the error message and adapter `.code`, and return the status and body your API expects. See [API routes and responses](/reference/api-routes).

## Queries and data

### A filter is ignored

**Problem:** a query parameter does not change the results.

**Possible cause:** `query.filterable` is configured and does not include that field. Unlisted filters are dropped without an error. Drizzle also ignores filter fields that do not exist on the table; spreadsheet adapters match no rows for unknown fields; Prisma may pass unknown fields through and throw.

**Solution:** add the field to `query.filterable`, or remove `query.filterable` to accept all non-reserved parameters as filters.

**Verification:** request the list with the filter and inspect the `query.filters` object in the response. It should contain the field.

### Search does nothing

**Problem:** the `search` parameter has no effect or the search box does not appear.

**Possible cause:** `query.searchable` is missing or empty. Search appears in the panel only when `searchable` contains at least one field, and adapters ignore search when the field list is empty.

**Solution:** add the fields you want to search:

```ts [server.ts]
query: {
  searchable: ["name", "sku"],
}
```

**Verification:** send a list request with `?search=keyboard`. The response `query.search` should contain the value and the configured field list, and results should be filtered.

### Drizzle search behavior by database

**Problem:** search behavior or failures differ between databases.

**Possible cause:** the Drizzle adapter uses `ILIKE` on PostgreSQL and `LIKE` on SQLite and MySQL. SQLite `LIKE` is case-insensitive only for ASCII by default; other databases follow their collation rules.

**Solution:** configure `query.searchable` with existing columns. Confirm the selected database supports the operator and that the searchable columns exist. PostgreSQL uses `ILIKE`; other drivers use `LIKE`.

**Verification:** send a list request with `?search=...` and inspect the response `query.search`.

### A requested sort is ignored or falls back

**Problem:** sorting uses a different field than requested.

**Possible cause:** `query.sortable` is configured and does not include the requested field. The parser then falls back to `defaultSort.field` when configured, or no sort when not. Drizzle also ignores sort fields that are not table columns.

**Solution:** add the field to `query.sortable` or remove the whitelist. Confirm the field exists in the model.

**Verification:** inspect the `query.sort` object in the list response.

### Page size or page number looks wrong

**Problem:** `limit` or `page` does not behave as sent.

**Possible cause:** invalid, non-positive, non-integer, non-finite, or unsafe values. Invalid `limit`/`perPage` becomes `1`; invalid `page` becomes `1`. `limit` is clamped to `query.pagination.max`, whose default is `100` and whose invalid configured value falls back to `100`. If neither `limit` nor `perPage` is sent, `pagination.default` is used (default `20`).

**Solution:** send positive safe integers and keep `pagination.max` at least as large as the page size you need. Use `limit` or `perPage`; `limit` wins when both are sent.

**Verification:** inspect `query.page` and `query.limit` in the response.

## Panel behavior

### The edit dialog is empty or does not open

**Problem:** clicking `Edit` does nothing, or the dialog has no values.

**Possible cause:** the `detail` operation is disabled, the `update` operation is disabled, the client script cannot load, or a detail request is denied or fails.

**Solution:**

1. Enable `operations.detail`.
2. Enable `operations.update`. The edit dialog loads with `QUERY /data/{id}` and saves with `PATCH`, so an enabled `replace` operation does not make editing work.
3. Confirm `/__rack/panel-app.js` returns `200`.
4. Check the `detail` and `update` authorization rules.

**Verification:** click `Edit`. The dialog should load the current values and `Save` should update the row.

### The create dialog shows a raw JSON field

**Problem:** the `New record` dialog shows a JSON text area instead of individual inputs.

**Possible cause:** the adapter did not return field information. This is expected with Prisma, which does not expose its schema at runtime, when a spreadsheet has no readable headers/sample data, or when a resource is empty and has no schema.

**Solution:**

- With Prisma, enter a valid JSON object for the new record, or seed at least one row so the panel can derive columns from it.
- With ExcelJS or Google Sheets, ensure the header row is valid and configured by `headerRow`, and consider adding a `schema` (and `metadata.fields` for labels/formats).
- With Drizzle, confirm that `table` is a Drizzle table object, not a plain object.

**Verification:** the dialog either shows the expected fields or accepts valid JSON and creates the record.

### Resources do not appear in the sidebar or dashboard

**Problem:** a registered resource is missing from navigation.

**Possible cause:**

- `metadata.hidden` is `true`.
- The resource's `authorization.list` rule denies the current request.
- `metadata.parent` points to an ID that is not registered or is denied; a child of a missing/denied parent becomes a root node, not hidden.
- `rack()` was called after startup or on a different Elysia instance than the one serving the page. The dashboard and panels use `getMountedRackTree(context)`, which only includes rack plugins mounted on the serving application.

**Solution:**

1. Set `metadata.hidden` to `false` or remove it.
2. Check the `list` authorization rule and its permission source.
3. Check that `metadata.parent` matches another resource's `metadata.id`.
4. Register every resource during application startup on the same application that serves the pages.
5. Restart the server after changing registration code.

**Verification:** reload any panel or the dashboard. The resource appears in the expected group and position.

### An action button is visible but its request returns 403

**Problem:** the panel shows a create, edit, delete, restore, or bulk control, but the API request fails with `403`.

**Possible cause:** the panel renders action controls from `operations` flags, not per-caller authorization results. A caller may have a visible control while the corresponding rule denies the request. Custom action URLs are never covered by rack rules.

**Solution:** align `operations` and `authorization` for the intended experience, check the denial response `operation` and `requiredPermission`, and guard custom action endpoints with `authorize()`.

## Spreadsheet adapters

### ExcelJS or Google Sheets reports `MISSING_DEPENDENCY`

**Problem:** requests fail with `MISSING_DEPENDENCY`.

**Possible cause:** the optional peer package is not installed.

**Solution:** install `exceljs` for `model.exceljs` or `googleapis` for `model.googleSheets`. Restart after installing.

**Verification:** a list request returns data or an empty list instead of `MISSING_DEPENDENCY`.

### ExcelJS: file not found or worksheet missing

**Problem:** requests fail with `FILE_NOT_FOUND` or `MISSING_WORKSHEET`.

**Possible cause:** the configured `file` path is wrong, the path is relative to a different working directory, or the workbook has no worksheet with the configured name.

**Solution:** verify `file`, `worksheet`, and `headerRow`. Set `createWorksheet: true` only when creating a new worksheet or file intentionally. With `createWorksheet: true`, a missing file starts a new workbook instead of reading an existing file.

**Verification:** the list endpoint returns records or an empty list, and a create persists when `file` is set.

### ExcelJS: `INVALID_FILE`, `INVALID_HEADER`, `DUPLICATE_PRIMARY_KEY`, or `MISSING_PRIMARY_KEY`

**Problem:** requests fail with one of these adapter error codes.

**Possible cause:**

- `INVALID_FILE`: the file is not a readable `.xlsx` workbook.
- `INVALID_HEADER`: `headerRow` is not a positive integer, the header row is empty, headers contain a gap between named columns, or headers repeat.
- `MISSING_PRIMARY_KEY`: the configured primary-key column is not among the sheet headers.
- `DUPLICATE_PRIMARY_KEY`: two rows share the same primary-key value.

**Solution:** open the workbook and fix the header row or duplicate IDs. Use `model.exceljs.primaryKey` or `settings.primaryKey` to point at the actual key column. Header names are trimmed and compared case-sensitively as stored.

**Verification:** repeat the read or write; the error code should disappear once headers and IDs are valid.

### ExcelJS: persistence failed or concurrent writes

**Problem:** mutations fail with `PERSISTENCE_FAILED`, or concurrent writes overwrite data.

**Possible cause:** file permissions or disk errors, a temporary file cannot be written and renamed in the target directory, or multiple processes are writing the same `.xlsx` file. The write lock is in-process only, and separate workbook objects for the same file can hold stale snapshots.

**Solution:** ensure the process can write the target directory and has disk space. Use a single writer process for file-backed workbooks. Do not create separate in-memory workbook objects for the same file.

**Verification:** repeat the mutation and confirm the `.xlsx` file opens and contains the expected row.

### Google Sheets: auth or permission error

**Problem:** requests fail with `AUTH_FAILURE` or `SPREADSHEET_NOT_FOUND`.

**Possible cause:** invalid credentials, wrong scopes, the Google Sheets API is not enabled, the spreadsheet is not shared with the service account, the OAuth token expired, or the spreadsheet ID is wrong.

**Solution:** verify Google Sheets API is enabled, credentials are valid, and the spreadsheet is shared with the caller. Use `spreadsheets.readonly` for read-only resources and `spreadsheets` for CRUD. Confirm `spreadsheetId` matches the sheet URL. Share service-account spreadsheets with the service account email.

**Verification:** `QUERY /data` returns rows.

### Google Sheets: quota, timeout, or request errors

**Problem:** requests fail with `API_QUOTA`, `NETWORK_TIMEOUT`, or `INVALID_REQUEST`.

**Possible cause:** Google API quota limits, large sheets, network instability, or malformed requests/API errors classified as `INVALID_REQUEST` (including 400 responses and unclassified statuses).

**Solution:** reduce request frequency, keep sheets reasonably sized, cache metadata with `metadataCacheTtl`, and avoid unnecessary writes. Spreadsheet adapters perform one range read and batch writes, and cache metadata briefly, but still read all rows for queries.

**Verification:** retry with lower load; a successful response includes data. See [Google Sheets adapter](/tools/google-sheets#mutability-side-effects-concurrency-performance-and-errors) for the error mapping table.

### Google Sheets or ExcelJS: `INVALID_HEADER` or `MISSING_PRIMARY_KEY`

**Problem:** reads or writes fail with `INVALID_HEADER` or `MISSING_PRIMARY_KEY` (or `DUPLICATE_PRIMARY_KEY`).

**Possible cause:** headers have a blank column between named headers, no header at `headerRow`, duplicate header names, or the configured primary-key column is missing from the header row. Google Sheets does not prepend a missing primary-key column. Duplicate IDs also fail.

**Solution:** fix the header row so names are contiguous, non-empty, and unique, and include the configured primary-key column. For ExcelJS, create on a sheet with no data rows can add the primary-key column when headers exist; for other cases fix the sheet or change `primaryKey`.

**Verification:** `QUERY /data` returns rows and the panel lists fields from the header row/schema.

## Deployment

### The API returns 405 or a proxy error

**Problem:** the panel loads but lists are empty, or a direct read request fails before reaching the application.

**Possible cause:** a proxy, load balancer, WAF, or CDN blocks the `QUERY` method.

**Solution:** allow `QUERY` for the resource paths in every layer in front of the application.

**Verification:** request the list endpoint and confirm `200` with a JSON body. If you control the proxy, check its access log for the rejected method.

### Duplicate records are created in a multi-instance deployment

**Problem:** the same idempotency key creates more than one record.

**Possible cause:** each instance uses its own default in-memory store. A shared `get`/`set` store replays completed responses across instances, but simultaneous creates on different instances are not atomic under that contract. Spreadsheet adapters also serialize writes only inside one process.

**Solution:** configure a shared backend to replay completed responses across instances, and add atomic coordination around creates when simultaneous duplicates must be prevented (for example a database unique constraint or a custom store with atomic reservation semantics). For spreadsheets, use one writer process and give it exclusive control.

**Verification:** test sequential replay and concurrent requests through different instances. Verify the database contains one record when your additional coordination is enabled.

### The package fails to import or reports a peer dependency error

**Problem:** the application fails on startup with a missing module or peer dependency error.

**Possible cause:** one of the required peer packages is missing or older than the supported version.

**Solution:**

1. Confirm Bun 1.0.0 or newer, or Node.js 20.0.0 or newer.
2. Confirm Elysia 1.4.31 or newer in the 1.x series.
3. Confirm React and React DOM 18 or newer if you use the panel or dashboard.
4. Confirm Drizzle ORM 0.45.0 or newer if you use the Drizzle adapter.
5. Confirm `exceljs` 4.4.0 or newer for ExcelJS, and `googleapis` 140.0.0 or newer for Google Sheets.
6. Reinstall dependencies with your package manager.

**Verification:** the import check and application startup succeed. See [Installation](/get-started/installation) and [Prerequisites](/get-started/prerequisites).

### `rack()` throws `TypeError: rack options are required`

**Problem:** starting the server throws because `rack()` was called with a path string but no options object.

**Possible cause:** the `rack("/path", options)` form was called without the second argument, or `rack({ path, model })` was called with `undefined`.

**Solution:** pass the options object with `model` in either form.

**Verification:** the server starts and the resource routes respond.

## Next steps

- [FAQ](/reference/faq)
- [Configuration reference](/reference/configuration)
- [Common workflows](/guides/common-workflows)
- [API routes and responses](/reference/api-routes)
