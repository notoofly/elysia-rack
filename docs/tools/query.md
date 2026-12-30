# Query and filters

The `query` option controls what `QUERY /data` list requests and the panel toolbar may search, filter, sort, and paginate. elysia-rack parses URL query parameters and the optional JSON request body into a normalized `ParsedListQuery` before calling the adapter.

## When to use it

Use `query` when you want to:

- Enable or restrict text search to specific fields.
- Whitelist filterable fields or allow all non-reserved filters.
- Restrict sorting and set a default sort.
- Change page size defaults or cap requested page sizes.

Do not rely on `query` for row-level authorization or tenant isolation. List rules allow or deny the operation as a whole; they do not filter rows. Add row-level scoping in your data layer or adapter.

## Quick usage

::: code-group

```ts [server.ts]
import { Elysia } from "elysia";
import { rack } from "elysia-rack";
import { db, products } from "./db";

const app = new Elysia().use(
  rack("/catalog/products", {
    model: { drizzle: { db, table: products } },
    query: {
      searchable: ["name", "sku"],
      filterable: ["status", "categoryId"],
      sortable: ["name", "price", "createdAt"],
      defaultSort: { field: "createdAt", direction: "desc" },
      pagination: { default: 20, max: 100 },
    },
  }),
);
```

```bash [terminal — list request]
curl -X QUERY 'http://localhost:3000/catalog/products/data?status=active&sort=price&order=desc&limit=10'
```

:::

## Configuration

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `searchable` | `readonly string[]` | not set | Tidak | Fields included by the `search` parameter. When omitted or empty, search has no effect and the panel hides the search box. |
| `filterable` | `readonly string[]` | not set | Tidak | Fields allowed as filters. When omitted, all non-reserved parameters are accepted; when set, unlisted filters are silently dropped. An empty array drops every filter. |
| `sortable` | `readonly string[]` | not set | Tidak | Fields allowed in `sort`. When omitted, any field name is accepted. |
| `defaultSort.field` | `string` | none | Tidak | Field used for sorting when no valid sort field is requested. |
| `defaultSort.direction` | `"asc" \| "desc"` | `"asc"` | Tidak | Direction used with the default sort when no valid direction is requested. |
| `pagination.default` | `number` | `20` | Tidak | Page size used when neither `limit` nor `perPage` is provided. |
| `pagination.max` | `number` | `100` | Tidak | Maximum page size. An invalid max falls back to `100`. |

## Behavior and properties

### List parameters

List parameters may be sent in the URL, in a JSON `QUERY` request body, or both. The JSON body is spread over the URL query values, so body values win on conflicts.

| Parameter | Meaning |
|---|---|
| `search` | Text search across `searchable` fields. Only a non-empty string is considered. |
| `sort` | Field to sort by. Must be allowed by `sortable` when configured. |
| `order` | `asc` or `desc`; takes precedence over `direction`. |
| `direction` | `asc` or `desc`; used when `order` is absent or invalid. |
| `page` | Page number starting at 1. |
| `limit` | Page size. |
| `perPage` | Alias for `limit`; ignored when `limit` is present. |
| `includeDeleted` | Include soft-deleted rows when `softDelete` is enabled. Truthy values are `true`, `"true"`, `1`, and `"1"`. |
| Any other key | A filter candidate, subject to `filterable`. |

Reserved keys are `search`, `sort`, `order`, `direction`, `page`, `limit`, `perPage`, and `includeDeleted`. They are never treated as filters.

Filter values can be arrays for multi-value matching, but send arrays in the JSON body rather than in the URL. When `filterable` is omitted, every non-reserved key is accepted; when it is configured, unlisted keys are dropped without an error.

### Parsing rules and edge cases

- **Search**: `search` is set only for a non-empty string. If `searchable` is omitted or empty, the parsed search has no fields and adapters ignore it. Drizzle uses `ILIKE` on PostgreSQL and `LIKE` on other databases, escaping `\`, `%`, and `_`. Prisma uses `contains` with `mode: "insensitive"` in an `OR` across searchable fields. Spreadsheet adapters perform case-insensitive substring matching across the configured fields.
- **Filters**: Drizzle skips filter, search, and sort fields that do not exist on the table. Prisma passes filter keys to its delegate, including arrays as `{ in: value }`. Spreadsheet adapters compare values by string or numeric equivalence, with arrays matching any element and `Date` values compared by ISO string.
- **Sort fallback**: A requested `sort` field is accepted when `sortable` is omitted or includes it. Otherwise the field falls back to `defaultSort.field`. Direction resolution is `order`, then `direction`, then `defaultSort.direction`, then `"asc"`. If there is no accepted requested field and no `defaultSort.field`, no sort is applied. If `sortable: []` and `defaultSort.field` is set, requests can still use the default sort field.
- **Pagination**: `page` starts at 1. A non-integer, non-finite, non-positive, unsafe, or overflowed page falls back to `1`. A non-integer, non-finite, non-positive, or unsafe `limit`/`perPage` becomes `1`; otherwise it is clamped to `1..pagination.max`. `pagination.max` falls back to `100` when it is not a positive safe integer. The adapter returns `total` before applying `page` and `limit`.
- **Soft delete**: `includeDeleted` is passed to the query only when one of the recognized truthy values is present. Adapters still apply it only when `softDelete` is enabled. `QUERY /data/:pk` (detail) does not accept `includeDeleted`; deleted rows are not found.

### Panel behavior

The panel uses the same parser for initial rendering and client-side refreshes. The search box appears when `searchable` contains at least one field. Filter controls appear for `filterable` fields, and sort controls appear when `sortable` is configured. The initial URL parameters, including `limit`, `page`, and `includeDeleted`, follow the same clamping and fallback rules.

### Mutability, side effects, and performance

- Query options are read when `rack()` mounts the resource; changing them requires restarting the server.
- `parseListQuery` returns a new object and does not mutate the raw URL query or JSON body. The `filters` object is new and holds values from those inputs.
- Parsing runs once per list request and once for the panel's initial render; its cost is linear in the number of parameters. Adapters bear the filtering, sorting, and pagination cost, and spreadsheet adapters do that work in memory over all rows.

### Errors

Invalid pagination and filter values do not return validation errors by default; they are coerced, clamped, or ignored as described above. If you attach `validation.query`, Elysia validates the `QUERY` request body and rejects invalid bodies with `422` before the list query runs. Adapter/database errors propagate to your Elysia error handler.

## Examples

::: code-group

```ts [base.ts — common list controls]
query: {
  searchable: ["name", "sku"],
  filterable: ["status", "categoryId"],
  sortable: ["name", "price", "createdAt"],
  defaultSort: { field: "createdAt", direction: "desc" },
  pagination: { default: 20, max: 100 },
}
```

```ts [advanced.ts — relation filter and JSON body]
const app = new Elysia().use(
  rack("/catalog/products", {
    model: { drizzle: { db, table: products } },
    query: {
      searchable: ["name"],
      filterable: ["categoryId", "status"],
      sortable: ["name", "price"],
      defaultSort: { field: "name", direction: "asc" },
    },
    metadata: {
      fields: {
        categoryId: {
          label: "Category",
          relation: {
            load: async () => loadCategories(),
          },
        },
      },
    },
  }),
);
// Send multi-value filters in the JSON body:
// curl -X QUERY http://localhost:3000/catalog/products/data \
//   -H 'Content-Type: application/json' \
//   -d '{"status":["active","draft"],"limit":25,"page":2}'
```

```ts [multi-config.ts — shared query defaults]
const listQuery = {
  pagination: { default: 25, max: 200 },
};

const app = new Elysia()
  .use(
    rack("/catalog/products", {
      model: { drizzle: { db, table: products } },
      query: {
        ...listQuery,
        searchable: ["name", "sku"],
        sortable: ["name", "price"],
        defaultSort: { field: "name", direction: "asc" },
      },
    }),
  )
  .use(
    rack("/catalog/categories", {
      model: { drizzle: { db, table: categories } },
      query: {
        ...listQuery,
        filterable: ["parentId"],
        sortable: ["name"],
        defaultSort: { field: "name", direction: "asc" },
      },
    }),
  );
```

```ts [edge-case.ts — invalid values and array filters]
import { Elysia } from "elysia";
import { rack } from "elysia-rack";
import { db, products } from "./db";

const app = new Elysia().use(
  rack("/products", {
    model: { drizzle: { db, table: products } },
    query: {},
  }),
);
// Requests below do not throw; elysia-rack normalizes them:
// ?page=0&limit=abc -> page 1, limit 1
// ?limit=99999 with pagination.max=100 -> limit 100
// ?sort=notAllowed -> defaultSort.field when configured, otherwise no sort
// `status` is dropped when filterable is configured without it
//
// With filterable omitted, send an array filter in the JSON body:
// curl -X QUERY http://localhost:3000/products/data \
//   -H 'Content-Type: application/json' \
//   -d '{"status":["active","archived"]}'
```

:::

## Gotchas and best practices

::: tip Omitted versus empty arrays
Omitting `filterable` accepts all non-reserved filters. Setting `filterable: []` accepts none. Omitting `sortable` accepts any sort field; `sortable: []` accepts none, but `defaultSort` still applies when configured.
:::

::: warning Search needs fields
`query.searchable` is required for search to do anything. Without it, `?search=keyboard` is parsed but ignored by every adapter and hidden in the panel.
:::

::: info `defaultSort` bypasses `sortable`
The parser accepts `defaultSort.field` without checking whether it appears in `sortable`. Make sure the default field exists in your data source.
:::

::: warning Pagination validation is lenient
Malformed pages and limits are normalized rather than rejected. If you need strict `400`/`422` responses, validate the request in your own middleware or attach a `validation.query` schema for the JSON body.
:::

::: danger Not a row security boundary
Operation authorization and `query` limits do not filter rows by owner or tenant. Scope rows in your database or adapter layer.
:::

## Related

- [Rack resource](/tools/rack)
- [API routes and responses](/reference/api-routes)
- [Drizzle adapter](/tools/drizzle)
- [Prisma adapter](/tools/prisma)
- [ExcelJS adapter](/tools/exceljs)
- [Google Sheets adapter](/tools/google-sheets)
