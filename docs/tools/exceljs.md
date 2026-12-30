# ExcelJS adapter

The ExcelJS adapter exposes a worksheet in a local `.xlsx` file or an in-memory ExcelJS workbook as a `rack()` resource. Configure it with `model: { exceljs: { ... } }`; response envelopes report `adapter: "exceljs"`.

## When to use it

Use the ExcelJS adapter for small or medium datasets that already live in a spreadsheet: configuration tables, editorial lists, import staging, local tools, or internal back-office apps where a database is unnecessary.

Do not use it when:

- Multiple processes, servers, or editors must write the same workbook. ExcelJS is not a transactional database and the adapter has no multi-process file lock.
- You need large-scale querying. Every operation reads the worksheet and filters, sorts, and paginates in memory.
- You need joins, transactions, or row-level security. Use [Drizzle](/tools/drizzle) or [Prisma](/tools/prisma) for those.
- You need the package to create your `.xlsx` schema or manage workbook formatting. The adapter edits values in existing worksheets; use ExcelJS directly to author the workbook.

## Quick usage

::: code-group

```bash [terminal — install]
bun add exceljs
```

```ts [server.ts — file-backed resource]
import { Elysia } from "elysia";
import { rack } from "elysia-rack";
import { reactPlugin } from "elysia-rack/react";

const app = new Elysia()
  .use(reactPlugin())
  .use(
    rack("/products", {
      model: {
        exceljs: {
          file: "./data/products.xlsx",
          worksheet: "Products",
          primaryKey: "id",
        },
      },
      metadata: { id: "products", label: "Product", pluralLabel: "Products" },
    }),
  );
```

```ts [server.ts — in-memory workbook]
import ExcelJS from "exceljs";
import { rack } from "elysia-rack";

const workbook = new ExcelJS.Workbook();
await workbook.xlsx.readFile("./data/products.xlsx");

rack("/products", {
  model: {
    exceljs: { workbook, worksheet: "Products", primaryKey: "id" },
  },
});
```

:::

`exceljs` is an optional peer dependency. Install it only when you use this adapter.

## Configuration

### `model.exceljs` options

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `file` | `string` | none | Tidak | Path to the `.xlsx` file. When omitted with `workbook`, the workbook is edited in memory only. When neither is provided, an empty in-memory workbook is created. |
| `workbook` | ExcelJS `Workbook` instance | none | Tidak | In-memory workbook to use. If both `workbook` and `file` are supplied, the provided workbook is used and writes persist to `file` when persistence is enabled; the file is not read into it. |
| `worksheet` | `string` | — | Ya | Worksheet name used as the data source. Throws `MISSING_WORKSHEET` unless `createWorksheet: true`. |
| `primaryKey` | `string` | `rack` `settings.primaryKey` or `"id"` | Tidak | Column used as record identity. When set, it overrides `settings.primaryKey`. |
| `headerRow` | `number` | `1` | Tidak | 1-based row containing column headers. Must be a positive integer. |
| `persist` | `boolean` | `true` when `file` is set; otherwise no-op | Tidak | Write workbook changes back to `file` after every mutation. Persistence only happens when `file` is set. |
| `createWorksheet` | `boolean` | `false` | Tidak | Create the worksheet when it is missing and allow creating a new workbook when `file` does not exist. |
| `schema` | TypeBox/Elysia schema (for example `t.Object(...)`) | none | Tidak | Optional record schema used for field descriptors and panel introspection. It does not add runtime validation to routes; use `rack({ validation })` for that. |

### Related `rack()` options

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `settings.softDelete` | `boolean` | `false` | Tidak | Delete writes an ISO timestamp to the configured deletion column instead of removing the row. The column is added to the header row if missing. |
| `settings.deletedAtField` | `string` | `"deletedAt"` | Tidak | Column used for the soft-delete timestamp and restore detection. |
| `settings.returning` | `boolean` | not set (returns rows) | Tidak | When `false`, mutation responses omit `data`. When explicitly set, responses include `returning`. |
| `query` | `Rack.CrudQueryOptions` | see [Query and filters](/tools/query) | Tidak | Search, filter, sort, and pagination settings. Applied in memory after reading rows. |
| `metadata.fields` | `Partial<Record<string, CrudFieldConfig>>` | none | Tidak | Per-field display configuration for headers and inferred fields. |
| `validation` | `Rack.CrudValidationOptions` | none | Tidak | Elysia/TypeBox request validation for create, replace, update, params, and query. |

## Behavior and properties

### Workbook loading and caching

- The workbook is cached per `model.exceljs` configuration object in a `WeakMap`. The first operation loads `workbook.xlsx.readFile(file)`; later operations reuse the cached workbook.
- `file` must exist unless `createWorksheet: true`. A missing file throws `FILE_NOT_FOUND`; an unreadable or invalid `.xlsx` throws `INVALID_FILE`.
- A missing worksheet throws `MISSING_WORKSHEET` unless `createWorksheet: true`, in which case `addWorksheet(worksheet)` creates it.
- `exceljs` is imported lazily on first use. If it is not installed, operations fail with `MISSING_DEPENDENCY`.
- `createWorksheet: true` with a missing file starts a new workbook instead of reading the file. The first successful mutation persists it when `persist` is enabled.
- The adapter never closes, mutates, or replaces the configured workbook object; it edits the worksheet in place and writes the same workbook back to disk.

### Headers, fields, and record identity

- Headers are read from `headerRow` and trimmed. Header names become record field names.
- The header row must have contiguous named columns. An empty column between named headers throws `INVALID_HEADER`; duplicate headers throw `INVALID_HEADER`; a row with no headers throws `INVALID_HEADER`; a non-positive or non-integer `headerRow` throws `INVALID_HEADER`.
- The primary-key column must exist in the headers once data rows exist. Otherwise reads and writes throw `MISSING_PRIMARY_KEY`. When creating in an empty worksheet or a sheet with headers but no data rows, the adapter can add the primary-key column.
- Duplicate primary-key values throw `DUPLICATE_PRIMARY_KEY` on reads and writes.
- Record identity is the primary-key column value compared as an exact string (`String(cell) === routeId`), never the row number. Leading zeroes and numeric types still compare by string value.
- `describe()` returns field descriptors from `schema` when provided, then appends headers that are not declared in the schema, inferring their kinds from sample row values. Without `schema`, it infers kinds from headers and sample values (`boolean`, `integer`, `number`, `date`, `json`, `text`). If reading fails, `describe()` falls back to the schema descriptors or `[]`.
- Field kinds are inferred from sample values: booleans, integer/float numbers, ISO-like date strings, objects/arrays as JSON, and text. All spreadsheet fields are nullable except the primary key; auto-increment is not reported.

### Reading and writing cells

- Formula cells are read using their cached `result` value. Rich text is concatenated from its `text` runs. Hyperlink cells use `text` or fall back to the hyperlink target. Excel error cells are returned as their error string.
- Empty or null cells are returned as `null` in records; completely empty rows are skipped.
- Writes convert objects and arrays to literal JSON text before assigning the cell, so reads return the stored text rather than an object. `Date` values are written as dates.
- `null` values are written as empty cells, which read back as `null`.
- If creation omits a primary key or supplies an empty string, the adapter generates the next key. If every existing key is numeric (or empty), it uses `max + 1`; otherwise, or if `max + 1` exceeds the safe-integer range, it uses a `row_<timestamp>_<random>` string. Supplied primary keys are used as-is.

### CRUD semantics

- **List**: reads all worksheet rows and applies soft-delete filtering, filters, search, sort, and pagination in memory. Search is case-insensitive substring matching across the configured `searchable` fields; objects are stringified as JSON and dates as ISO strings. Filters compare string representations and attempt numeric coercion; array filter values match any element. Sort compares numbers numerically and otherwise uses locale-aware numeric string comparison.
- **Detail**: finds the row by primary key. Soft-deleted rows return `null` unless `includeDeleted` applies to list queries only; detail excludes them when soft delete is enabled.
- **Create**: appends a row after the current data, extending headers with any new fields supplied in the body. The request body is a JSON object; a non-object is treated as an empty record.
- **Replace (`PUT`)**: clears all existing columns to `null` and writes only the supplied fields, preserving the primary key. An empty body returns the existing row without writing and does not clear it.
- **Update (`PATCH`)**: copies the existing row and overwrites only the supplied fields, preserving the primary key. An empty body returns the existing row without writing.
- **Delete**: with `softDelete` off, splices the row out of the worksheet. With `softDelete` on, it writes `new Date().toISOString()` to `deletedAtField` (adding the column header if needed), and deleting an already soft-deleted row returns `null`/`404` without changing its timestamp.
- Soft-delete restore: when enabled, an update whose body contains the deletion field set to `null` can reach a deleted row; the rack route allows only a `PATCH` whose sole key is `{ [deletedAtField]: null }`.
- With `settings.returning: false`, mutations still run but return no row data, so response envelopes omit `data`.

### Mutability, side effects, concurrency, performance, and errors

- Mutation methods edit the cached worksheet in place and, when persistence is enabled, write the file; those are the adapter's side effects. The configuration object and workbook reference are not replaced.
- `persist` defaults to `true` whenever `file` is set. Each successful mutation writes the workbook to a temporary file in the same directory, then renames it over the target. The target file's existing permission mode is preserved; new files use `0600`. Temporary files are removed on failure. Persistence failures throw `PERSISTENCE_FAILED`.
- Writes are serialized in-process. With a file and workbook, both the resolved file path and workbook identity are locked; with only one, that key is locked. Distinct path aliases, including symlinks, are not coordinated, and other processes or spreadsheet editors do not share the lock.
- Do not create separate in-memory workbook instances for the same file: each can hold a stale snapshot even though writes within one process are serialized.
- Every read loads the full worksheet into memory. Large workbooks are slow and memory-heavy. There is no query pushdown, transaction, or multi-row atomicity.
- The adapter raises `SpreadsheetAdapterError` with `name: "SpreadsheetAdapterError"`, `.code`, and optional `.cause`. Codes used by this adapter include `MISSING_DEPENDENCY`, `FILE_NOT_FOUND`, `INVALID_FILE`, `MISSING_WORKSHEET`, `INVALID_HEADER`, `MISSING_PRIMARY_KEY`, `DUPLICATE_PRIMARY_KEY`, `PERSISTENCE_FAILED`, `INVALID_CELL_VALUE`, `CONCURRENT_WRITE`, `PERMISSION_DENIED`, `INVALID_RANGE`, `CONCURRENT_MODIFICATION`, and shared spreadsheet/auth codes. Errors propagate to your Elysia error handler; they are not converted to HTTP responses by the adapter.

## Examples

::: code-group

```ts [base.ts — file-backed products]
import { Elysia } from "elysia";
import { rack } from "elysia-rack";
import { reactPlugin } from "elysia-rack/react";

const app = new Elysia()
  .use(reactPlugin())
  .use(
    rack("/products", {
      model: {
        exceljs: {
          file: "./data/products.xlsx",
          worksheet: "Products",
          primaryKey: "id",
        },
      },
      metadata: { id: "products", label: "Product", pluralLabel: "Products" },
    }),
  );
```

```ts [advanced.ts — schema, query, soft delete]
import { t } from "elysia";
import { Elysia } from "elysia";
import { rack } from "elysia-rack";

const productSchema = t.Object({
  id: t.Integer(),
  name: t.String(),
  status: t.Union([t.Literal("active"), t.Literal("archived")]),
  price: t.Number(),
});

const app = new Elysia().use(
  rack("/products", {
    model: {
      exceljs: {
        file: "./data/products.xlsx",
        worksheet: "Products",
        primaryKey: "id",
        headerRow: 1,
        schema: productSchema,
      },
    },
    settings: { softDelete: true, deletedAtField: "deletedAt" },
    query: {
      searchable: ["name"],
      filterable: ["status"],
      sortable: ["name", "price"],
      defaultSort: { field: "name", direction: "asc" },
      pagination: { default: 25, max: 100 },
    },
    metadata: {
      id: "products",
      label: "Product",
      pluralLabel: "Products",
      fields: {
        price: { format: "currency", currency: "USD" },
      },
    },
  }),
);
```

```ts [multi-config.ts — two worksheets in one workbook]
import { Elysia } from "elysia";
import { rack } from "elysia-rack";

const workbookFile = "./data/catalog.xlsx";

const app = new Elysia()
  .use(
    rack("/products", {
      model: {
        exceljs: { file: workbookFile, worksheet: "Products", primaryKey: "id" },
      },
      metadata: { id: "products", label: "Product", pluralLabel: "Products", group: "Catalog" },
    }),
  )
  .use(
    rack("/categories", {
      model: {
        exceljs: { file: workbookFile, worksheet: "Categories", primaryKey: "id" },
      },
      metadata: { id: "categories", label: "Category", pluralLabel: "Categories", group: "Catalog" },
    }),
  );
```

```ts [edge-case.ts — create a missing file/worksheet and handle errors]
import { Elysia } from "elysia";
import { rack } from "elysia-rack";

const app = new Elysia()
  .onError(({ error, set }) => {
    if (error instanceof Error && "code" in error) {
      const code = String((error as { code?: unknown }).code);
      set.status = code === "MISSING_WORKSHEET" || code === "FILE_NOT_FOUND" ? 404 : 500;
      return { error: code, message: error.message };
    }
  })
  .use(
    rack("/products", {
      model: {
        exceljs: {
          file: "./data/new-products.xlsx",
          worksheet: "Products",
          primaryKey: "id",
          createWorksheet: true,
        },
      },
    }),
  );

// With an existing file, headerRow must point at a row with contiguous,
// unique, non-empty headers. Duplicate IDs in the sheet fail with
// DUPLICATE_PRIMARY_KEY; an empty column between headers fails with
// INVALID_HEADER; a missing primary-key column fails with MISSING_PRIMARY_KEY.
```

:::

## Gotchas and best practices

::: warning One writer process per `.xlsx` file
Writes are serialized only inside one Node/Bun process. Multiple processes or people editing the file in Excel can overwrite each other's changes. Use a database when more than one writer is possible.
:::

::: warning `PUT` clears omitted columns, `PATCH` preserves them
Both operations preserve the primary key. `PUT` clears every existing column not present in the body (except the primary key) before writing the supplied fields. An empty `PUT` body is a no-op that returns the existing row and does not clear fields. `PATCH` changes only supplied fields.
:::

::: info Existing files require a primary-key column
The primary key defaults to `id`. Set `model.exceljs.primaryKey` or `settings.primaryKey` to another existing column. A missing primary-key column produces `MISSING_PRIMARY_KEY` once data rows exist.
:::

::: tip Schema improves forms without adding validation
`model.exceljs.schema` gives stable field types and enum values in the panel. It does not validate requests by itself; configure `rack({ validation })` when you need `422` validation on writes.
:::

::: danger Formula and rich cells are read as values
Formula cells return their cached result; rich text is concatenated; hyperlinks return display text or the link target. Writing an object or array stores literal JSON text, not an Excel formula or rich-text structure.
:::

## Related

- [Rack resource](/tools/rack)
- [Query and filters](/tools/query)
- [Google Sheets adapter](/tools/google-sheets)
- [Drizzle adapter](/tools/drizzle)
- [Prisma adapter](/tools/prisma)
- [API routes and responses](/reference/api-routes)
- [Common issues](/troubleshooting/common-issues)
