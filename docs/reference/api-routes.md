# API routes and responses

This page describes the HTTP contract mounted by `rack()`. All routes are prefixed with the resource `path`. Data reads use the `QUERY` HTTP method; `GET` on the resource root serves the panel.

## Route table

| Method and path | Operation | Enabled by | Success status |
|---|---|---|---|
| `GET {path}` | `list` (panel) | `operations.list` and `page.enabled !== false` | `200` HTML, or JSON page descriptor without `reactPlugin()` |
| `QUERY {path}/data` | `list` | `operations.list` | `200` |
| `QUERY {path}/data/:{primaryKey}` | `detail` | `operations.detail` | `200` |
| `POST {path}` | `create` | `operations.create` | `201` |
| `PUT {path}/:{primaryKey}` | `replace` | `operations.replace` | `200` |
| `PATCH {path}/:{primaryKey}` | `update` | `operations.update` | `200` |
| `DELETE {path}/:{primaryKey}` | `delete` | `operations.delete` | `200` |

`:{primaryKey}` is the route parameter name derived from `settings.primaryKey` (default `id`). Disabled operations are not registered, so requests to them return `404` from Elysia.

## Request ordering

For each route, processing follows this order:

1. **Elysia validation** — body and params schemas configured in `validation` run before the handler. Failures return `422`.
2. **Authorization** — the operation rule (or `authorization.default`) runs. Denials return `403`.
3. **Deletion-field guard** — on create, replace, and update, writing the configured soft-delete field is rejected with `403` unless it is the exact restore shape: a `PATCH` body whose only key is the deletion field set to `null`.
4. **Idempotency** — on create only, the key requirement, scope check, in-flight wait, store lookup/reservation, store write, and replay happen before or around the adapter call.
5. **Adapter operation** — the selected adapter runs the data operation. Adapter errors propagate to your Elysia error handler unless caught.

Authorization therefore runs before idempotency, so a denied create never touches the store. Validation runs before authorization, so schema violations return `422` even when the caller would also be denied.

## Response envelope

Except for the panel HTML and validation errors, successful rack responses share this envelope:

```json [envelope]
{
  "resource": "products",
  "operation": "list",
  "adapter": "drizzle",
  "metadata": {
    "id": "products",
    "label": "Product"
  }
}
```

| Field | Present when | Meaning |
|---|---|---|
| `resource` | Always | `metadata.id` when configured, otherwise the mount `path`. |
| `operation` | Always | `"list"`, `"detail"`, `"create"`, `"replace"`, `"update"`, or `"delete"`. |
| `adapter` | Always | `"drizzle"`, `"prisma"`, `"exceljs"`, or `"google-sheets"`. |
| `metadata` | `metadata` option was passed to `rack()` | The metadata object used by the route, including field display transforms when applicable. |
| `data` | Present when a row/rows are available and `returning !== false` | The row, rows array, or result object. |
| `id` | Item detail, replace, update, delete | The route ID as a string. |
| `via` | List only | Always `"QUERY"`. |
| `query` | List only | The normalized list query (`search?`, `filters`, `sort?`, `page`, `limit`, `includeDeleted?`). |
| `total` | List only | Number of matching rows before pagination. |
| `returning` | Create, replace, update when `settings.returning` was explicitly defined | The configured boolean value. |
| `softDelete` | Delete when `settings.softDelete` was explicitly defined | The configured boolean value. |

## List: `QUERY /data`

List parameters can be sent in the URL query string, in a JSON body, or both. Body keys override URL keys when merged. Array filter values are easiest in the JSON body. A non-object body is ignored.

```bash [terminal]
curl -X QUERY 'http://localhost:3000/catalog/products/data?status=active&page=2' \
  -H 'Content-Type: application/json' \
  -d '{"limit":5}'
```

Normalized parameters:

| Parameter | Meaning |
|---|---|
| `search` | Non-empty string search across `query.searchable` fields. |
| `sort` | Field to sort by, subject to `query.sortable`. |
| `order` / `direction` | `asc` or `desc`; `order` wins when both are present. |
| `page` | 1-based page number; invalid values become `1`. |
| `limit` / `perPage` | Page size; `limit` wins over `perPage`. Clamped to `query.pagination.max`. |
| `includeDeleted` | `true`, `"true"`, `1`, or `"1"` includes soft-deleted rows; any other value is false. |
| Any other key | A filter, unless `query.filterable` is configured and excludes it. |

Response:

```json [list response]
{
  "resource": "products",
  "operation": "list",
  "adapter": "drizzle",
  "via": "QUERY",
  "query": {
    "filters": {},
    "sort": { "field": "name", "direction": "asc" },
    "page": 1,
    "limit": 20
  },
  "data": [
    { "id": 1, "name": "Keyboard", "price": 850000 }
  ],
  "total": 1
}
```

## Detail: `QUERY /data/:{primaryKey}`

```bash [terminal]
curl -X QUERY 'http://localhost:3000/catalog/products/data/1'
```

Success returns `{ ...envelope("detail"), id, data: row }`. If the row is missing, soft-deleted, or the ID is invalid by adapter rules, the response is `404`:

```json [not found]
{
  "error": "Not Found",
  "operation": "detail",
  "id": "1"
}
```

Numeric ID rules differ by adapter: Drizzle validates canonical safe-integer spellings and PostgreSQL smallint/integer ranges before querying; Prisma rejects ambiguous numeric spellings; spreadsheet adapters compare IDs as exact strings. See the adapter pages for details.

## Create: `POST {path}`

```bash [terminal]
curl -X POST 'http://localhost:3000/catalog/products' \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: create-001' \
  -d '{"name":"Keyboard","price":850000}'
```

Success returns `201` with `{ ...envelope("create"), data? }` and, if `settings.returning` was explicitly set, `returning`.

Idempotency behavior:

- With defaults, a missing `Idempotency-Key` returns `400`:

  ```json [missing key]
  {
    "error": "Idempotency-Key header is required",
    "operation": "create"
  }
  ```

- With `idempotency.scope` configured, a keyed request whose scope callback returns no nonblank string returns `403` `{ error: "Forbidden", operation: "create" }`.
- An unscoped duplicate key (in flight or within TTL) returns `409` `{ error: "Idempotency key already in use", operation: "create" }`.
- A scoped duplicate returns the stored status and body with header `Idempotent-Replayed: true`.
- If the store is full, the request returns `503` `{ error: "Idempotency store is full", operation: "create" }` before creating a row.
- Setting `idempotency.enabled: false` skips the key requirement, store, and replay. Setting `required: false` allows requests without a key while keyed requests still use idempotency.

## Replace: `PUT /:pk`

`PUT` is authorized by the `replace` rule. The route ID determines the target row, and the adapter preserves the existing primary-key value. Field semantics depend on the adapter:

- **Drizzle and Prisma**: `PUT` uses the same partial update path as `PATCH`; omitted fields stay unchanged. Drizzle returns the existing row without writing for an empty body. Prisma passes `{ data: {} }` to `delegate.update`.
- **ExcelJS and Google Sheets**: `PUT` clears every existing column omitted from the body (except the primary key) to null/empty, then writes the supplied fields. An empty `PUT` body is a no-op that returns the existing row without clearing it.

Success returns `{ ...envelope("replace"), id, data?, returning? }`. Missing rows return `404` with `{ error: "Not Found", operation: "replace", id }`. Bodies containing the soft-delete field return `403` `{ error: "Forbidden", operation: "replace" }` unless validation already rejected them.

## Update: `PATCH /:pk`

`PATCH` is authorized by the `update` rule. It updates provided fields and preserves the primary key. Omitted fields stay unchanged for every adapter. Empty-body behavior: Drizzle and spreadsheet adapters return the existing row without writing; Prisma passes `{ data: {} }` to `delegate.update`.

**Soft-delete restore** uses this route:

```bash [terminal]
curl -X PATCH 'http://localhost:3000/catalog/products/1' \
  -H 'Content-Type: application/json' \
  -d '{"deletedAt":null}'
```

The body must contain exactly the configured deletion field set to `null`. Any other body containing the deletion field returns `403` `{ error: "Forbidden", operation: "update" }`. The operation requires `operations.update` and passes the `update` authorization rule. `PUT` cannot restore a row.

Success returns `{ ...envelope("update"), id, data?, returning? }`. Missing or non-restorable deleted rows return `404` with `{ error: "Not Found", operation: "update", id }`.

## Delete: `DELETE /:pk`

`DELETE` is authorized by the `delete` rule. With soft delete off, the row is physically removed. With `softDelete` on, the deletion field receives the current timestamp and the row is hidden from reads. Deleting an already soft-deleted row returns `404` and keeps its timestamp.

```bash [terminal]
curl -X DELETE 'http://localhost:3000/catalog/products/1'
```

Success returns `{ ...envelope("delete"), id, data?, softDelete? }`. `softDelete` is present only when `settings.softDelete` was explicitly configured, and reflects the configured boolean. A missing row returns `404` `{ error: "Not Found", operation: "delete", id }`.

## Authorization errors

A denied operation returns `403` with one of these bodies:

```json [boolean or function denial]
{ "error": "Forbidden", "operation": "update" }
```

```json [string permission denial]
{
  "error": "Forbidden",
  "operation": "list",
  "requiredPermission": "products.view"
}
```

Soft-delete field guard denials also use `403` with `{ error: "Forbidden", operation }`, without `requiredPermission`.

## Status code summary

| Status | When |
|---|---|
| `200` | Panel render, list, detail, replace, update, or delete succeeded. |
| `201` | Create succeeded, including scoped idempotent replay of the original `201`. |
| `400` | Create was sent without the configured idempotency header while required. |
| `403` | Authorization denied; scope callback returned no identity; or a non-restore write touched the soft-delete field. |
| `404` | Disabled route; missing record; invalid/ambiguous item ID; or unknown panel page key. |
| `409` | Unscoped duplicate idempotency key in flight or within TTL. |
| `422` | Elysia validation failed for body or params. |
| `503` | Idempotency store is full; no row was created. |

Adapter, database, authorization-function, scope-callback, and custom store errors propagate to your Elysia error handler; rack does not convert them to these status codes.

## Panel and page routes

- `GET {path}` renders the panel only when `operations.list` and `page.enabled !== false`. It evaluates the `list` rule and calls the adapter's `list` operation with parsed URL query parameters for server-rendered data. Without `reactPlugin()`, the route returns the page descriptor JSON.
- `dashboard(options)` mounts `GET {path}` (default `/`) with no built-in authorization. It includes only mounted resources whose `list` rule allows the request in its navigation. An unknown `pagePath` key returns `404` `Page Not Found`.
- `/__rack/panel.css`, `/__rack/panel-theme.js`, and `/__rack/panel-app.js` are served by `reactPlugin()` with `Cache-Control: public, max-age=3600`. Missing or unknown asset names return `404` `Panel asset not found`.

See [Authorization](/tools/authorization) for custom actions and pages.
