# Basic usage

This page covers the tasks most users perform after the first setup: browsing, searching, creating, editing, and deleting records.

Before you start, confirm that `reactPlugin()`, `dashboard()`, and at least one `rack()` resource are mounted as described in [Quickstart](/get-started/quickstart).

## Open the panel

Go to the resource path you passed to `rack()`, for example:

```text [URL]
http://localhost:3000/catalog/products
```

Expected result: a page with a sidebar, breadcrumb, title, record count, toolbar, table, pagination, and a `New record` button.

The panel shows only the operations you enabled. If `create` is disabled, the `New record` button is not shown. If `delete` is disabled, row delete actions and bulk delete are not shown. If `detail` is disabled, rows cannot be opened or edited.

## Browse records

The table displays the columns returned by the adapter. Each page shows up to the configured page size.

At the bottom of the table you see a summary such as:

```text [panel footer]
1-20 of 57 records
```

Use `Previous` and `Next`, or the page numbers, to move between pages.

Expected result: the URL updates with a `page` parameter and the table reloads.

## Search

Search appears when `query.searchable` contains at least one field.

1. Enter text in the `Search` field.
2. Press `Enter` or click `Apply`.

With JavaScript enabled, results update shortly after you stop typing.

Expected result: only records that contain the text in one of the searchable fields are shown.

If search is not shown, no searchable fields are configured. If search produces no change, check that `query.searchable` is set and that your database or worksheet supports the search operation. See [Query and filters](/tools/query) and [Common issues](/troubleshooting/common-issues).

## Filter

Filter inputs appear for each field listed in `query.filterable`.

1. Enter a value in a filter field.
2. Click `Apply`.

Expected result: only records whose field matches the value are shown.

If a filter is ignored, the field is not in `query.filterable`, or `query.filterable` is omitted and another parameter is being used. When `query.filterable` is configured, unlisted filters are dropped silently. See [Query and filters](/tools/query#behavior-and-properties).

## Sort

Sort controls appear when `query.sortable` is set.

1. Choose a field in the `Sort` list.
2. Choose `Ascending` or `Descending` in the `Order` list.
3. Click `Apply`.

You can also click a sortable column heading. The arrow next to the heading shows the active direction.

Expected result: the table is ordered by the selected field.

If no sort is requested, `defaultSort` is used when configured. Otherwise the adapter or database decides the order. If a requested sort field is not allowed, the parser falls back to `defaultSort.field` when one is configured.

## Change the page size

Add a `limit` parameter to the panel URL:

```text [URL]
http://localhost:3000/catalog/products?limit=50
```

Expected result: up to 50 records per page, subject to `pagination.max`. Invalid limits become `1`; the default page size is `20` when neither `limit` nor `perPage` is sent.

## Create a record

1. Click `New record`.
2. Fill in the dialog fields.
3. Click `Create`.

Expected result: the dialog closes, the table refreshes, and the new record appears.

Behavior details:

- The primary key field is omitted from the create form when the adapter marks it as auto-incrementing.
- Required fields are based on adapter metadata: Drizzle column nullability, spreadsheet schema, or existing rows.
- The panel sends `POST {path}` with an automatically generated `Idempotency-Key`.
- If the adapter has no field information and there are no rows to infer from, the dialog shows a raw JSON field instead of individual inputs. This is expected for an empty Prisma table.

If a create request fails, the dialog shows the HTTP status and a short error message.

## Edit a record

1. Click `Edit` on a row.
2. Change one or more values.
3. Click `Save`.

Expected result: the dialog closes and the table shows the updated values.

Behavior details:

- The panel loads the row through `QUERY {path}/data/{id}` before opening the dialog.
- Saving sends `PATCH {path}/{id}`.
- Empty inputs are skipped, so the update is partial.
- Editing requires both the `detail` operation to load the row and the `update` operation to save it.
- Disabling `replace` does not disable panel editing, because the panel saves with `PATCH`.

## Delete a record

1. Click `Delete` on a row.
2. Confirm the browser prompt.

Expected result: the row is removed and the table refreshes.

When `settings.softDelete` is enabled, the record is timestamped instead of removed. It disappears from the panel and API reads but remains in the database. A `Show deleted` toggle becomes available and deleted rows show a `Restore` button when `update` is enabled.

## Bulk actions

Select rows with the checkboxes to show the bulk bar.

Available actions:

| Action | Result |
|---|---|
| `Delete selected` | Deletes each selected record after confirmation |
| Field and value plus `Apply` | Sends one partial `PATCH` to each selected record |
| `Clear` | Clears the current selection |

Bulk updates convert the entered value using the field metadata and send one `PATCH` per selected record. If some requests fail, the panel reports how many failed and refreshes the table. Use the edit dialog when a record needs several changes at once or the values need field-specific formatting.

## Use the dashboard

Visit the path passed to `dashboard()`, by default:

```text [URL]
http://localhost:3000/
```

Expected result: a page with a sidebar and a table of every mounted resource visible to the current request. Each row shows the resource label, mount path, and enabled operations.

The dashboard is a navigation overview. It does not display records. Navigation is filtered by each resource's `authorization.list` rule, but the dashboard route itself has no built-in authorization. See [Dashboard](/tools/dashboard).

## Switch between dark and light mode

Click `◐ Theme` in the page header.

The panel stores your choice in the browser. If you have no stored choice, it follows the operating system or browser preference.

## Use the JSON API

All data reads use the `QUERY` method. `GET` on a resource path serves the panel, not data.

List records:

```bash [terminal]
curl -X QUERY 'http://localhost:3000/catalog/products/data'
```

Get one record:

```bash [terminal]
curl -X QUERY 'http://localhost:3000/catalog/products/data/1'
```

Create a record:

```bash [terminal]
curl -X POST 'http://localhost:3000/catalog/products' \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: create-001' \
  -d '{"name":"Keyboard","price":850000}'
```

Replace a record:

```bash [terminal]
curl -X PUT 'http://localhost:3000/catalog/products/1' \
  -H 'Content-Type: application/json' \
  -d '{"name":"Keyboard v2","price":900000}'
```

Update a record:

```bash [terminal]
curl -X PATCH 'http://localhost:3000/catalog/products/1' \
  -H 'Content-Type: application/json' \
  -d '{"price":950000}'
```

Delete a record:

```bash [terminal]
curl -X DELETE 'http://localhost:3000/catalog/products/1'
```

### Read parameters

You can send list parameters in the URL, in a JSON body, or both. Body values override URL values.

```bash [terminal]
curl -X QUERY 'http://localhost:3000/catalog/products/data?page=2' \
  -H 'Content-Type: application/json' \
  -d '{"limit":5}'
```

Multi-value filters are easiest to send in the JSON body:

```bash [terminal]
curl -X QUERY 'http://localhost:3000/catalog/products/data' \
  -H 'Content-Type: application/json' \
  -d '{"status":["active","draft"],"limit":25}'
```

### Response envelope

Data responses share this structure:

```json [example envelope]
{
  "resource": "products",
  "operation": "list",
  "adapter": "drizzle"
}
```

- `resource` is `metadata.id` when set, otherwise the mount path.
- `operation` is the operation that ran.
- `adapter` is `drizzle`, `prisma`, `exceljs`, or `google-sheets`.
- `metadata` is echoed from the configured `metadata` object when you passed one to `rack()`.
- `data` contains the row or rows when available. It is omitted when `settings.returning` is `false`.
- `returning` appears on create, replace, and update responses only when `settings.returning` is explicitly set.
- `softDelete` appears on delete responses only when `settings.softDelete` is explicitly set.

A list response also includes `via: "QUERY"`, the normalized `query`, and `total`. `total` is the number of matching records before pagination.

For exact envelopes and status codes, see [API routes and responses](/reference/api-routes).

## Expected status codes

| Status | Meaning |
|---|---|
| `200` | List, detail, replace, update, or delete succeeded |
| `201` | Create succeeded |
| `400` | Create was sent without the required idempotency key |
| `403` | Authorization failed, the configured caller scope was unavailable, or the request wrote the reserved deletion field |
| `404` | The route is disabled, or the record or ID was not found |
| `409` | An unscoped POST reused a key that is pending or still within its TTL |
| `422` | Validation failed |
| `503` | The idempotency store has no free slot for a new key. No row was inserted |

## Common mistakes

- Using `GET` for data reads. Use `QUERY`.
- Sending `POST` without an `Idempotency-Key`.
- Forgetting to enable `update` while expecting panel edits to save.
- Forgetting to enable `detail` while expecting the edit dialog to load.
- Using an ID that does not match the type of the primary key column.
- Expecting `PUT` to clear omitted fields in Drizzle, Prisma, ExcelJS, or Google Sheets. Their adapters all use update semantics; only spreadsheet replacement clears fields omitted from the body.

## Next steps

- [Common workflows](/guides/common-workflows): configure read-only resources, soft delete, and access control.
- [Advanced usage](/guides/advanced-usage): custom pages, shared stores, and production settings.
- [Tools overview](/tools/): per-tool configuration and edge cases.
