# Prisma adapter

The Prisma adapter exposes a Prisma model delegate as a `rack()` resource. Configure it with `model: { prisma: { client, model } }`; elysia-rack reports `adapter: "prisma"` in response envelopes.

## When to use it

Use the Prisma adapter when your application already uses Prisma and can pass the generated model delegate (for example `prisma.product`). Prisma performs the database queries and mutations.

Do not use it when:

- You need runtime schema introspection for automatic panel forms. Prisma delegates expose no schema to this adapter; `describe()` returns `[]`, so the panel infers columns from existing rows or falls back to a raw JSON create form when the table is empty.
- You need elysia-rack to run migrations or create tables. Prisma manages the schema; elysia-rack only calls the delegate.
- You need `PUT` and `PATCH` to behave differently. Both call `delegate.update` with the request body.
- You need elysia-rack to validate unknown filter or sort field names for Prisma. Those keys are passed to the delegate, which may throw a Prisma validation error.

## Quick usage

::: code-group

```ts [db.ts]
import { PrismaClient } from "@prisma/client";

export const prisma = new PrismaClient();
```

```ts [server.ts]
import { Elysia } from "elysia";
import { rack } from "elysia-rack";
import { reactPlugin } from "elysia-rack/react";
import { prisma } from "./db";

const app = new Elysia()
  .use(reactPlugin())
  .use(
    rack("/catalog/products", {
      model: { prisma: { client: prisma, model: prisma.product } },
      settings: { primaryKey: "id" },
      query: {
        searchable: ["name", "sku"],
        filterable: ["status", "categoryId"],
        sortable: ["name", "price"],
        defaultSort: { field: "name", direction: "asc" },
      },
      metadata: {
        id: "products",
        label: "Product",
        pluralLabel: "Products",
      },
    }),
  );
```

```bash [terminal — list request]
curl -X QUERY 'http://localhost:3000/catalog/products/data?status=active&sort=price&order=desc'
```

:::

## Configuration

### Model options

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `client` | Prisma client instance | — | Ya (required by the TypeScript model shape) | Included in the model binding for completeness. The adapter queries through `model` and does not call the `client` value directly. |
| `model` | Prisma model delegate (for example `prisma.product`) | — | Ya | Delegate whose `findMany`, `count`, `findFirst`, `create`, `update`, and `delete` methods are called by the adapter. |

### Related `rack()` options read by the adapter

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `settings.primaryKey` | `string` | `"id"` | Tidak | Field used in item route lookups and mutations. It is not detected from Prisma metadata. |
| `settings.softDelete` | `boolean` | `false` | Tidak | When `true`, list/detail/item updates/deletes add `{ deletedAtField: null }` and delete updates the timestamp field instead of deleting. |
| `settings.deletedAtField` | `string` | `"deletedAt"` | Tidak | Soft-delete field name used in filters, writes, and restore detection. The Prisma model must already define it. |
| `settings.returning` | `boolean` | not set (returns rows) | Tidak | When `false`, mutation responses omit `data`. When explicitly set, responses include `returning`. |
| `query` | `Rack.CrudQueryOptions` | see [Query and filters](/tools/query) | Tidak | Search, filter, sort, and pagination settings parsed before the adapter runs. |
| `metadata.fields` | `Partial<Record<string, CrudFieldConfig>>` | none | Tidak | Display configuration for fields inferred from rows or supplied by the panel. |

## Behavior and properties

### Field introspection

`describe()` always returns `[]`. Prisma does not expose runtime model field metadata through the delegate used here. Consequences:

- When a table has rows, the panel server loads the initial rows and derives columns from the first row's keys, so the table and edit forms can render.
- When a table is empty, there are no columns to infer. The create dialog shows a raw JSON body field.
- To render individual inputs for an empty table, create a first row through the JSON form, or use another adapter/UI; `metadata.fields` alone does not add fields that the adapter did not describe.

### List queries

`list()` calls `delegate.findMany` and `delegate.count` in parallel with the same `where` conditions:

- **Soft delete**: when `softDelete` is enabled and `includeDeleted` is not truthy, adds `{ [deletedAtField]: null }`. Filtering by the deletion field is skipped while that hidden condition is active. With `includeDeleted` truthy, no deletion filter is added.
- **Filters**: each non-reserved query parameter is passed as a field condition. Scalar values are passed directly; array values become `{ in: value }`. Unknown fields are passed to Prisma, which may throw instead of ignoring them.
- **Search**: when `searchable` is configured and non-empty, adds `OR: fields.map(field => ({ [field]: { contains: search, mode: "insensitive" } }))`.
- **Sort**: when normalized sort is present, passes `orderBy: { [field]: "asc" | "desc" }`. Without a sort, Prisma/database default ordering applies.
- **Pagination**: passes `skip: (page - 1) * limit` and `take: limit` to `findMany`.
- **Total**: `count` receives the same `where` object. The two calls run with `Promise.all`, not a transaction.

`total` is the matching count before pagination.

### Detail and item IDs

`detail()` rejects ambiguous numeric-looking route IDs before querying and returns `null` (`404`). It then calls `findFirst` with `{ [primaryKey]: coerceIdValue(id), ...deletedAtFilter }`.

ID coercion in the Prisma adapter:

- `isAmbiguousNumericId(id)` rejects non-finite numbers, strings whose `Number(id)` text does not equal the input (such as `01`, `+1`, `1e0`), and unsafe integer spellings. Rejected IDs produce `404`.
- Other numeric-looking strings are converted with `Number`; non-numeric strings are passed as strings.
- Prisma does not expose the primary-key type here, so the adapter cannot convert a numeric string to a different field type or reject a fractional numeric-looking ID before the query. Let Prisma validate type mismatches and handle the resulting error in your application.

Item routes use `settings.primaryKey` in the URL, for example `/data/:id` by default.

### Create

`create()` calls `delegate.create({ data: isJsonRecord(body) ? body : {} })` and returns the created row unless `returning` is `false`. The body is passed without field coercion; date or enum conversions expected by Prisma must be represented as valid JSON values and are otherwise handled/rejected by Prisma. Create errors propagate; `P2025` handling applies only to update, replace, and delete.

### Replace and update

Both `replace` (`PUT`) and `update` (`PATCH`) call `delegate.update` through the same helper:

- `where` uses `{ [primaryKey]: coerceIdValue(id) }` plus `{ [deletedAtField]: null }` when soft delete is active and the request is not restoring.
- A soft-delete restore is detected when `softDelete` is enabled and the body contains `{ [deletedAtField]: null }`. elysia-rack's route layer separately enforces that only `PATCH` with exactly that one key can restore.
- `data` is the JSON object body, or `{}` when the body is not an object. Empty objects are passed to Prisma rather than short-circuited, so Prisma's behavior for `update({ data: {} })` applies.
- `P2025` (record not found) errors are caught and returned as `null`, which becomes `404`. All other errors propagate.
- Ambiguous numeric-looking IDs return `null` before calling Prisma.
- With `returning: false`, the update still runs and returns no row data.

`PUT` does **not** clear omitted fields; it uses the same partial update path as `PATCH`.

### Delete

With `softDelete` disabled, `delete()` calls `delegate.delete({ where: { [primaryKey]: coercedId } })`. With `softDelete` enabled, it calls `delegate.update` with `data: { [deletedAtField]: new Date() }` and a `where` that includes `{ [deletedAtField]: null }`. An already soft-deleted row therefore does not match, its timestamp is preserved, and the route returns `404`.

`P2025` errors are caught and returned as `null` (`404`). Other errors propagate. `returning: false` omits the row from the response.

### Mutability, side effects, performance, and errors

- The only side effects are the Prisma delegate calls issued for each operation.
- The adapter does not modify the Prisma client/delegate, run migrations, open/close connections, or cache query results.
- Reads execute two Prisma calls (`findMany` and `count`); writes execute one delegate call plus any error handling. Prisma/database indices and connection pooling determine performance.
- There is no adapter-level transaction around list/count, authorization, idempotency, or the operation.
- Errors thrown by Prisma other than `P2025` on update/delete propagate to your Elysia error handler. Because the adapter passes filters, search fields, sorts, and body data through, Prisma validation errors are possible for unknown fields or mismatched value types.
- Operation permissions and `query` settings do not filter rows by owner or tenant; add row-level scoping in a Prisma extension/middleware or database policy.

## Examples

::: code-group

```ts [base.ts — Prisma resource]
import { Elysia } from "elysia";
import { rack } from "elysia-rack";
import { prisma } from "./db";

const app = new Elysia().use(
  rack("/catalog/products", {
    model: { prisma: { client: prisma, model: prisma.product } },
    metadata: { id: "products", label: "Product", pluralLabel: "Products" },
  }),
);
```

```ts [advanced.ts — soft delete, search, array filters]
import { Elysia } from "elysia";
import { rack } from "elysia-rack";
import { prisma } from "./db";

const app = new Elysia().use(
  rack("/catalog/products", {
    model: { prisma: { client: prisma, model: prisma.product } },
    settings: {
      softDelete: true,
      deletedAtField: "deletedAt",
      returning: false,
    },
    query: {
      searchable: ["name", "sku"],
      filterable: ["status", "categoryId"],
      sortable: ["name", "price", "createdAt"],
      defaultSort: { field: "createdAt", direction: "desc" },
    },
    metadata: {
      id: "products",
      label: "Product",
      pluralLabel: "Products",
      fields: {
        name: { label: "Product name" },
        price: { format: "currency", currency: "USD" },
      },
    },
  }),
);
```

```ts [multi-config.ts — share one Prisma client]
import { rack } from "elysia-rack";
import { prisma } from "./db";

const app = new Elysia()
  .use(
    rack("/catalog/products", {
      model: { prisma: { client: prisma, model: prisma.product } },
      query: { searchable: ["name"], sortable: ["name", "price"] },
      metadata: { id: "products", label: "Product", pluralLabel: "Products", group: "Catalog" },
    }),
  )
  .use(
    rack("/catalog/categories", {
      model: { prisma: { client: prisma, model: prisma.category } },
      query: { sortable: ["name"] },
      metadata: { id: "categories", label: "Category", pluralLabel: "Categories", group: "Catalog" },
    }),
  );
```

```ts [edge-case.ts — raw JSON on empty tables and canonical IDs]
// On an empty table, describe() returns []:
// the panel create dialog shows a JSON body field.
// POST with {"name":"Keyboard","price":250000} creates the first row.
// After refreshing, the panel derives columns from that row.
//
// Ambiguous numeric IDs return 404 before Prisma is called:
// QUERY /catalog/products/data/01
// QUERY /catalog/products/data/+1
// QUERY /catalog/products/data/1e0
//
// Unknown filter/sort fields are passed to Prisma and may throw:
// QUERY /catalog/products/data?unknownField=value
//
// Non-P2025 errors propagate to the Elysia error handler:
const app = new Elysia()
  .onError(({ error, set }) => {
    console.error(error);
    set.status = 500;
    return { error: "Product operation failed" };
  })
  .use(rack("/catalog/products", {
    model: { prisma: { client: prisma, model: prisma.product } },
  }));
```

:::

## Gotchas and best practices

::: warning Empty tables show a raw JSON create form
Because `describe()` returns `[]`, the panel has no field metadata until it sees a row. A raw JSON create form on an empty Prisma resource is expected. Create one valid record first if you want field-derived inputs afterward.
:::

::: warning Unknown query fields can throw
Unlike the Drizzle adapter, Prisma filters, searchable fields, and sorts are passed to the delegate. A misspelled field name can produce a Prisma validation error rather than being ignored. Keep `searchable`, `filterable`, and `sortable` aligned with your Prisma schema.
:::

::: info `PUT` uses partial update behavior
Both `PUT` and `PATCH` call `delegate.update` with the provided body. Omitted fields stay unchanged.
:::

::: warning Numeric-looking IDs are coerced without schema information
Ambiguous spellings such as `01`, `+1`, `1e0`, non-finite values, and unsafe integers return `404` before querying. Other numeric-looking strings are coerced with `Number`; Prisma validates the field type. Use the exact ID value returned from the API.
:::

::: danger Soft delete relies on Prisma model support
The model must have the configured deletion field as a nullable timestamp. The adapter adds `{ deletedAt: null }` filters, writes `new Date()` on delete, and catches only `P2025` as not found. Apply row-level scoping in Prisma middleware/extensions or database RLS when needed.
:::

## Related

- [Rack resource](/tools/rack)
- [Query and filters](/tools/query)
- [Authorization](/tools/authorization)
- [Idempotency](/tools/idempotency)
- [Drizzle adapter](/tools/drizzle)
- [API routes and responses](/reference/api-routes)
