# Drizzle adapter

The Drizzle adapter exposes a Drizzle table as a `rack()` resource. Configure it with `model: { drizzle: { db, table } }`; elysia-rack selects the adapter automatically and reports `adapter: "drizzle"` in response envelopes.

## When to use it

Use the Drizzle adapter when your application already uses Drizzle ORM and has a `db` instance and a Drizzle table object. Queries, filtering, sorting, and pagination are delegated to the database.

Do not use it when:

- You need elysia-rack to create tables, run migrations, or manage transactions. elysia-rack only uses the existing `db` and `table`; schema changes are your responsibility.
- You need multi-table joins or relation loading inside the CRUD operation. Filter and search fields are resolved against columns on the supplied table only.
- You need `PUT` to clear omitted fields. The Drizzle adapter uses update semantics for both `PUT` and `PATCH`; omitted fields stay unchanged.
- You want spreadsheet-style in-memory queries. Use the [ExcelJS adapter](/tools/exceljs) or [Google Sheets adapter](/tools/google-sheets).

## Quick usage

::: code-group

```bash [terminal — install]
bun add drizzle-orm
```

```ts [server.ts]
import { Elysia } from "elysia";
import { rack } from "elysia-rack";
import { reactPlugin } from "elysia-rack/react";
import { db } from "./db";
import { products } from "./schema";

const app = new Elysia()
  .use(reactPlugin())
  .use(
    rack("/catalog/products", {
      model: { drizzle: { db, table: products } },
      settings: { primaryKey: "id" },
      query: {
        searchable: ["name", "sku"],
        filterable: ["status", "categoryId"],
        sortable: ["name", "price", "createdAt"],
        defaultSort: { field: "createdAt", direction: "desc" },
        pagination: { default: 20, max: 100 },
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
curl -X QUERY 'http://localhost:3000/catalog/products/data?status=active&sort=price&order=desc&limit=10'
```

:::

## Configuration

### Model options

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `db` | Drizzle database instance (`drizzle(...)`) | — | Ya | Database handle used for selects, inserts, updates, deletes, and counts. The adapter treats it structurally and does not close it. |
| `table` | Drizzle table object (for example `pgTable(...)` or `sqliteTable(...)`) | — | Ya | Table whose columns define writable fields, queryable fields, and panel field descriptors. |

### Related `rack()` options read by the adapter

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `settings.primaryKey` | `string` | `"id"` | Tidak | Column used in item route lookups and mutations. It is not auto-detected from table primary-key metadata. |
| `settings.softDelete` | `boolean` | `false` | Tidak | When `true`, delete updates the configured timestamp column instead of deleting the row, and reads add an `IS NULL` condition when the column exists. |
| `settings.deletedAtField` | `string` | `"deletedAt"` | Tidak | Soft-delete timestamp column. The database table must already have this column. |
| `settings.returning` | `boolean` | not set (returns rows) | Tidak | When `false`, mutations execute without `.returning()` and omit `data`. When explicitly set, responses include `returning`. |
| `query` | `Rack.CrudQueryOptions` | see [Query and filters](/tools/query) | Tidak | Search, filter, sort, and pagination settings parsed before the adapter runs. |
| `metadata.fields` | `Partial<Record<string, CrudFieldConfig>>` | none | Tidak | Display configuration for fields discovered from the table columns. |

## Behavior and properties

### Field introspection

`describe()` is synchronous and reads every Drizzle `Column` on `table` in object order. It returns descriptors with:

- **Kind**: `enum` when `enumValues` is non-empty; `integer` for column types matching `serial`, `smallint`, `integer`, `bigint`, or `int8`; `number` for `numeric`, `decimal`, `real`, `double`, or `float`; `boolean` when `dataType === "boolean"`; `date` when `dataType === "date"`; `json` when `dataType === "json"`; `integer` for `bigint` or `number` data types; otherwise `text`.
- **Primary key flag**: `col.primary === true`.
- **Auto increment**: serial column types, columns with a non-null `generated` value, or SQLite `INTEGER PRIMARY KEY` columns.
- **Nullable**: `col.notNull !== true`.
- **Enum values**: copied from `col.enumValues` when present.

Non-column table properties are ignored. The panel uses these descriptors for table columns, form inputs, and required fields.

### List queries

`list()` builds a database query rather than reading all rows into memory:

- **Soft delete**: when `softDelete` is enabled and `includeDeleted` is not truthy, adds `isNull(deletedAtColumn)` if the configured deletion column exists on the table. It does not add the column automatically.
- **Filters**: each non-reserved query parameter becomes `eq(column, value)` or, for an array value, `inArray(column, values)`. Filters for columns that do not exist on the table are silently ignored. Filter values are passed to Drizzle without extra type coercion.
- **Search**: when `searchable` is configured and non-empty, each existing searchable column gets a `LIKE` pattern `%value%` with `\`, `%`, and `_` escaped. PostgreSQL columns (whose `columnType` starts with `Pg`) use `ilike`; others use `like`. The conditions are combined with `OR`. Missing searchable columns are skipped; if every searchable column is missing, no search condition is added.
- **Sort**: if the normalized query has a sort field and that column exists, applies `asc` or `desc` on it. Unknown sort fields are ignored. Without a sort, the database chooses the order.
- **Pagination**: applies `limit(limit)` and `offset((page - 1) * limit)` to the data query.
- **Total**: runs a separate `count()` query with the same `where` conditions but no limit/offset. The two queries are not wrapped in a transaction.

`total` is the matching row count before pagination. Empty results return `{ data: [], total: 0 }`.

### Detail and item IDs

`detail()` looks up one row by primary key with the alive condition added when soft delete is active.

Drizzle numeric columns must receive a canonical safe integer route ID:

- Route IDs arrive as strings. The adapter checks for ambiguous numeric spellings before coercion: non-finite values, leading signs or zeroes such as `+1` or `01`, exponent forms such as `1e0`, fractional values, and unsafe integers return `404` for numeric columns.
- For PostgreSQL `PgSmallInt` / `PgSmallSerial`, values outside `-32768..32767` return `404` before querying. For `PgInteger` / `PgSerial`, values outside `-2147483648..2147483647` return `404`.
- Non-numeric columns pass the route ID through as a string.
- A non-numeric ID on a numeric column resolves to `404` rather than throwing a database cast error.

Item routes use the `settings.primaryKey` name in the URL, for example `/data/:id` by default.

### Create

`create()` converts `dataType === "date"` string values to `Date` objects before writing. Invalid date strings are left as strings and will be handled or rejected by Drizzle/the database. Other values are passed through. If the request body is not a JSON object, it is treated as an empty record, so database defaults apply.

With `returning` omitted or `true`, the inserted row is returned in `data`. With `returning: false`, the insert still runs, no `.returning()` is requested, and `data` is omitted from the response. Create errors propagate to your Elysia error handler.

### Replace and update

Both `replace` (`PUT`) and `update` (`PATCH`) use the same `db.update(table).set(body)` path:

- Omitted fields stay unchanged; `PUT` is **not** a full replacement in this adapter.
- The route primary key is matched in the `where` clause; the body cannot change which row is targeted.
- When soft delete is enabled and the body explicitly sets the deletion field to `null`, the alive condition is lifted so a tombstoned row can be restored. elysia-rack's route layer separately restricts restore to a `PATCH` whose only key is the configured deletion field set to `null`, and rejects `PUT` or other writes that include that field.
- An empty body does not run an update. The adapter reads the live existing row and returns it, or `null` if it is missing/deleted. With `returning: false`, the row representation is omitted.
- The update uses `.returning()` unless `returning` is `false`. A missing row returns `null`, which the route maps to `404`.

### Delete

With `softDelete` disabled, `delete()` runs `db.delete(table).where(primaryKey = key)` with `.returning()`. With `softDelete: true`, it runs `db.update(table).set({ [deletedAtField]: new Date() }).where(...)` with the alive condition, so an already soft-deleted row is not found and keeps its original timestamp.

`returning: false` omits `.returning()` and returns no row data. Missing rows return `null` and `404`.

### Mutability, side effects, performance, and errors

- The only side effects are the database queries and mutations issued through the configured `db`.
- The adapter does not mutate the `table` or `db` configuration and does not create, migrate, or close the database connection.
- Reads and writes run as individual database operations. There is no adapter-level transaction across list/count, authorization, idempotency, or mutations.
- Cost is database-driven. Index the columns you use in `filterable`, `sortable`, and `searchable`. `LIKE`/`ILIKE` with a leading wildcard can prevent index usage on large tables.
- Database and Drizzle errors are not caught by the adapter; they propagate to your Elysia error handler. Unknown filter, search, and sort fields are ignored, but a missing configured primary-key column can surface a Drizzle error when the query is built or executed.
- `metadata.fields` is presentation configuration only; it does not change the table schema or validation.

## Examples

::: code-group

```ts [base.ts — Drizzle SQLite resource]
import { Elysia } from "elysia";
import { rack } from "elysia-rack";
import { db, products } from "./db";

const app = new Elysia().use(
  rack("/catalog/products", {
    model: { drizzle: { db, table: products } },
    metadata: { id: "products", label: "Product", pluralLabel: "Products" },
  }),
);
```

```ts [advanced.ts — query, soft delete, returning]
import { Elysia } from "elysia";
import { rack } from "elysia-rack";
import { db, products } from "./db";

const app = new Elysia().use(
  rack("/catalog/products", {
    model: { drizzle: { db, table: products } },
    settings: {
      primaryKey: "id",
      softDelete: true,
      deletedAtField: "deletedAt",
      returning: true,
    },
    query: {
      searchable: ["name", "sku"],
      filterable: ["status", "categoryId"],
      sortable: ["name", "price", "createdAt"],
      defaultSort: { field: "createdAt", direction: "desc" },
      pagination: { default: 25, max: 200 },
    },
    metadata: {
      id: "products",
      label: "Product",
      pluralLabel: "Products",
      fields: {
        name: { label: "Product name", order: 1 },
        price: { format: "currency", currency: "USD" },
      },
    },
  }),
);
```

```ts [multi-config.ts — shared Drizzle setup]
import { rack } from "elysia-rack";
import { db } from "./db";
import { categories, products } from "./schema";

const catalogQuery = {
  pagination: { default: 25, max: 200 },
};

const app = new Elysia()
  .use(
    rack("/catalog/products", {
      model: { drizzle: { db, table: products } },
      query: {
        ...catalogQuery,
        searchable: ["name"],
        filterable: ["status", "categoryId"],
        sortable: ["name", "price"],
      },
      metadata: { id: "products", label: "Product", pluralLabel: "Products", group: "Catalog" },
    }),
  )
  .use(
    rack("/catalog/categories", {
      model: { drizzle: { db, table: categories } },
      query: { ...catalogQuery, sortable: ["name"] },
      metadata: { id: "categories", label: "Category", pluralLabel: "Categories", group: "Catalog" },
    }),
  );
```

```ts [edge-case.ts — PUT does not clear fields and IDs are canonical]
// PATCH /catalog/products/1 with {"price": 900} keeps every other column unchanged.
// PUT /catalog/products/1 with {"price": 900} also keeps every other column unchanged.
// Empty PUT or PATCH returns the existing row without writing.
//
// These return 404 before querying a numeric primary key:
// QUERY /catalog/products/data/01
// QUERY /catalog/products/data/+1
// QUERY /catalog/products/data/1e0
// QUERY /catalog/products/data/not-a-number
//
// Unknown filter/sort/search columns are ignored by the adapter:
// ?nonexistent=value returns unfiltered rows.
//
// Database errors propagate:
const app = new Elysia()
  .onError(({ error, set }) => {
    console.error(error);
    set.status = 500;
    return { error: "Database request failed" };
  })
  .use(rack("/catalog/products", { model: { drizzle: { db, table: products } } }));
```

:::

## Gotchas and best practices

::: warning `PUT` is not a full replacement
The Drizzle adapter maps both `PUT` and `PATCH` to `db.update(...).set(body)`. Omitted fields stay unchanged. If you need replacement semantics, implement a custom route or adapter that clears fields explicitly.
:::

::: warning Use canonical numeric route IDs
Numeric columns reject `01`, `+1`, `1e0`, fractional values, unsafe integers, and out-of-range PostgreSQL smallint/integer values as `404` before querying. Use the string representation returned in `data`, for example `1`.
:::

::: info Unknown query fields are silently skipped
Filters, search fields, and sorts that do not exist on the table are ignored rather than rejected. Check your `query` field names against the table schema and inspect the returned `query` object when results are unexpected.
:::

::: tip Soft delete needs a real nullable timestamp column
`settings.softDelete` does not add or migrate the column. Add a nullable timestamp column with a migration before enabling it, and account for soft-deleted rows in retention and reporting tools.
:::

::: danger No transaction wraps authorization, idempotency, or the operation
Authorization and idempotency run outside the database transaction. For ownership checks or strict exactly-once writes, enforce the condition atomically in the database (for example with row-level security, a unique constraint, or a conditional write).
:::

## Related

- [Rack resource](/tools/rack)
- [Query and filters](/tools/query)
- [Authorization](/tools/authorization)
- [Idempotency](/tools/idempotency)
- [Prisma adapter](/tools/prisma)
- [API routes and responses](/reference/api-routes)
- [Exports and types](/reference/exports)
