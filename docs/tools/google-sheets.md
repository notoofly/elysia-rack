# Google Sheets adapter

The Google Sheets adapter exposes a worksheet in a Google Sheets spreadsheet as a `rack()` resource through the Google Sheets API v4. Configure it with `model: { googleSheets: { ... } }`; response envelopes report `adapter: "google-sheets"`.

## When to use it

Use the Google Sheets adapter when a spreadsheet is the shared source of truth for a small dataset that collaborators already edit in Google Sheets, or when you want a quick CRUD API without provisioning a database.

Do not use it when:

- Independent processes or external editors write concurrently and row-level correctness matters. Writes are serialized only inside one process, and row numbers can shift between the adapter's read and write.
- You need transactions, joins, or ACID guarantees. Google Sheets is not a transactional database.
- You need high-throughput or latency-sensitive reads. Every operation reads worksheet rows and queries run in memory; Google Sheets API quotas apply.
- You need row-level authorization. Operation rules cannot filter rows, and a row can move before a write.

## Quick usage

::: code-group

```bash [terminal — install]
bun add googleapis
```

```ts [server.ts — service account]
import { Elysia } from "elysia";
import { google } from "googleapis";
import { rack } from "elysia-rack";
import { reactPlugin } from "elysia-rack/react";

const auth = new google.auth.GoogleAuth({
  keyFile: "./credentials/service-account.json",
  scopes: ["https://www.googleapis.com/auth/spreadsheets"],
});

const app = new Elysia()
  .use(reactPlugin())
  .use(
    rack("/products", {
      model: {
        googleSheets: {
          auth,
          spreadsheetId: process.env.GOOGLE_SPREADSHEET_ID!,
          worksheet: "Products",
          primaryKey: "id",
        },
      },
      metadata: { id: "products", label: "Product", pluralLabel: "Products" },
    }),
  );
```

```ts [server.ts — OAuth2 client]
import { google } from "googleapis";
import { rack } from "elysia-rack";

const oauth2 = new google.auth.OAuth2(clientId, clientSecret, redirectUri);
oauth2.setCredentials({ refresh_token: process.env.GOOGLE_REFRESH_TOKEN });

rack("/products", {
  model: {
    googleSheets: {
      auth: oauth2,
      spreadsheetId: process.env.GOOGLE_SPREADSHEET_ID!,
      worksheet: "Products",
      primaryKey: "id",
    },
  },
});
```

:::

`googleapis` is an optional peer dependency. Install it only when you use this adapter.

## Google Cloud setup

1. Create or select a Google Cloud project.
2. Enable the **Google Sheets API**.
3. Create credentials: a **service account** for server-to-server access, or an **OAuth2 client** when calls must run as an end user.
4. For service accounts, share the target spreadsheet with the service account email: **Editor** for CRUD, **Viewer** for read-only resources.
5. Keep credentials out of source control. Read them from a secret manager or environment-provided files.

The application owns OAuth consent and token lifecycle. Do not expose credentials or tokens through rack routes.

## Configuration

### `model.googleSheets` options

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `auth` | Google auth client accepted by `google.sheets({ version: "v4", auth })` | — | Ya | `GoogleAuth`, `OAuth2Client`, or compatible pre-authenticated client. |
| `spreadsheetId` | `string` | — | Ya | Spreadsheet ID from the Google Sheets URL. |
| `worksheet` | `string` | — | Ya | Worksheet/tab title used as the data source. Missing titles throw `MISSING_WORKSHEET`. |
| `primaryKey` | `string` | `rack` `settings.primaryKey` or `"id"` | Tidak | Column used as record identity. When set, it overrides `settings.primaryKey`. Must exist in the header row. |
| `headerRow` | `number` | `1` | Tidak | 1-based row containing column headers. Must be a positive integer. |
| `metadataCacheTtl` | `number` (milliseconds) | `30000` | Tidak | How long to cache spreadsheet metadata, sheet ID, headers, and dimensions. Set `0` to disable caching. |
| `schema` | TypeBox/Elysia schema (for example `t.Object(...)`) | none | Tidak | Optional record schema used for field descriptors and panel introspection. It does not add request validation; use `rack({ validation })`. |

### Related `rack()` options

| Nama Opsi | Tipe | Default | Wajib? | Deskripsi |
|---|---|---|---|---|
| `settings.softDelete` | `boolean` | `false` | Tidak | Delete writes an ISO timestamp to the configured deletion column instead of removing the row. The column and header are added if missing. |
| `settings.deletedAtField` | `string` | `"deletedAt"` | Tidak | Column used for the soft-delete timestamp and restore detection. |
| `settings.returning` | `boolean` | not set (returns rows) | Tidak | When `false`, mutation responses omit `data`. When explicitly set, responses include `returning`. |
| `query` | `Rack.CrudQueryOptions` | see [Query and filters](/tools/query) | Tidak | Search, filter, sort, and pagination settings. Applied in memory after reading worksheet rows. |
| `metadata.fields` | `Partial<Record<string, CrudFieldConfig>>` | none | Tidak | Per-field display configuration for headers and inferred fields. |
| `validation` | `Rack.CrudValidationOptions` | none | Tidak | Elysia/TypeBox request validation for create, replace, update, params, and query. |

## Behavior and properties

### Google API setup and metadata cache

- `googleapis` is imported lazily. A missing package throws `MISSING_DEPENDENCY`.
- A `google.sheets({ version: "v4", auth })` client is created once per `model.googleSheets` configuration and cached in a `WeakMap`.
- Metadata (sheet ID, title, row count, column count, and headers) is fetched with `spreadsheets.get` and the header row is read with `spreadsheets.values.get` using `UNFORMATTED_VALUE` and `dateTimeRenderOption: "FORMATTED_STRING"`.
- Metadata is cached per configuration for `metadataCacheTtl` milliseconds (default `30000`). A TTL of `0` disables reuse. Every adapter write invalidates the cached metadata after it completes.
- If a worksheet's grid properties omit dimensions, the adapter assumes `1000` rows and `26` columns. The API's actual grid dimensions still limit reads.

### Headers, fields, and record identity

- Headers are trimmed. They must contain at least one name; columns between named headers cannot be empty; duplicate names are rejected. All of these throw `INVALID_HEADER`, as does a non-positive or non-integer `headerRow`.
- The configured primary-key column must exist in the headers; otherwise reads and writes throw `MISSING_PRIMARY_KEY`. Unlike ExcelJS, this adapter does not prepend a missing primary-key column on create.
- Duplicate primary-key values throw `DUPLICATE_PRIMARY_KEY` on reads and writes.
- Record identity is the primary-key cell compared as an exact string (`String(value) === routeId`), never the row number.
- `describe()` returns schema descriptors when `schema` is provided and appends headers outside the schema, inferring field kinds from sample values. Without `schema`, it infers kinds from headers and sample values. If reading fails, it falls back to schema descriptors or `[]`.
- Kinds are inferred as `boolean`, `integer`, `number`, `date` (ISO-like date strings), `json` (objects/arrays), or `text`. All fields other than the primary key are nullable; auto-increment is not reported.

### Cell conversion and CRUD semantics

- Read cells use `UNFORMATTED_VALUE`. Empty strings and missing cells become `null` in records; completely empty rows are skipped. Dates use the formatted-string render option when Google returns date-formatted cells.
- Objects and arrays are written as literal JSON text. Numeric `null` values are written as an empty string (`""`) because Sheets treats omitted/null values as "leave unchanged"; empty strings read back as `null`.
- **List**: reads the worksheet range and applies soft-delete filtering, filters, search, sort, and pagination in memory. Search is case-insensitive substring matching across configured `searchable` fields; objects become JSON text and dates become ISO strings. Filters compare string values with numeric coercion attempts; array filters match any element. Sort compares numbers numerically and otherwise uses locale-aware numeric string comparison.
- **Detail**: reads rows and finds the record by primary key. Soft-deleted rows return `null` when soft delete is enabled.
- **Create**: appends one row with `spreadsheets.values.append` using `valueInputOption: "RAW"` and `insertDataOption: "INSERT_ROWS"`. New body fields can extend the headers, in which case the header row is rewritten first. Missing primary keys are generated: if all existing keys are numeric or empty, `max + 1`; otherwise a `row_<timestamp>_<random>` string, also used if `max + 1` exceeds the safe-integer range.
- **Replace (`PUT`)**: clears all existing columns to empty values and writes the supplied fields, preserving the primary key. An empty `PUT` body is a no-op that returns the existing row.
- **Update (`PATCH`)**: overwrites only supplied fields via `spreadsheets.values.update` with `RAW` input, preserving the primary key. An empty body is a no-op that returns the existing row. An explicit `null` clears the cell.
- **Delete**: with `softDelete` off, deletes the row dimension with `spreadsheets.batchUpdate` and `deleteDimension`. With `softDelete` on, it ensures the deletion column exists and updates the row with `new Date().toISOString()`; an already soft-deleted row returns `null`/`404` and keeps its timestamp.
- Soft-delete restore: an update whose body has the deletion field set to `null` can target a deleted row. The rack route allows only `PATCH` with exactly `{ [deletedAtField]: null }`.
- With `settings.returning: false`, mutations still run but omit row data from response envelopes.

### Mutability, side effects, concurrency, performance, and errors

- Reads make no changes. Writes update or append cells, delete row dimensions on hard delete, and invalidate cached metadata; those are the adapter's side effects. The adapter does not modify its configuration object.
- Writes are serialized in-process by `[spreadsheetId, worksheet]`, including across separate model configurations that point at the same tab. Reads are not serialized with writes.
- Each write re-reads current rows and resolves the primary key to a 1-based row number before issuing the API write. External editors or other processes can insert or remove rows between the read and the write, causing an update or delete to target the wrong row. The in-process lock does not coordinate across processes or Google Sheets editors.
- Query filtering, sorting, and pagination run in memory after reading all rows in the used range. Fetching the range is a single API read, but network latency, row volume, and quotas limit throughput. Avoid high-frequency polling; Google Sheets API has per-project quotas.
- API failures are normalized to `SpreadsheetAdapterError` (`name: "SpreadsheetAdapterError"`, `.code`, `.cause`) using safe details; credentials and tokens are not attached by the adapter.

| Condition | Error code |
|---|---|
| `googleapis` is not installed | `MISSING_DEPENDENCY` |
| API returns 401 or 403 | `AUTH_FAILURE` |
| API returns 404 | `SPREADSHEET_NOT_FOUND` |
| Worksheet title is not in the spreadsheet | `MISSING_WORKSHEET` |
| Header row is invalid, empty, gapped, or duplicated | `INVALID_HEADER` |
| Primary-key column is missing | `MISSING_PRIMARY_KEY` |
| Primary-key values repeat | `DUPLICATE_PRIMARY_KEY` |
| API returns 429 | `API_QUOTA` |
| API returns 400 or another unclassified error | `INVALID_REQUEST` |
| API returns 408 or the message indicates a timeout | `NETWORK_TIMEOUT` |

Other spreadsheet error codes declared by this adapter include `INVALID_RANGE`, `INVALID_CELL_VALUE`, `CONCURRENT_WRITE`, `PERMISSION_DENIED`, `PERSISTENCE_FAILED`, and `CONCURRENT_MODIFICATION`. Adapter errors propagate to your Elysia error handler unless you catch them.

## Examples

::: code-group

```ts [base.ts — service-account resource]
import { Elysia } from "elysia";
import { google } from "googleapis";
import { rack } from "elysia-rack";
import { reactPlugin } from "elysia-rack/react";

const auth = new google.auth.GoogleAuth({
  keyFile: "./credentials/service-account.json",
  scopes: ["https://www.googleapis.com/auth/spreadsheets"],
});

const app = new Elysia()
  .use(reactPlugin())
  .use(
    rack("/products", {
      model: {
        googleSheets: {
          auth,
          spreadsheetId: process.env.GOOGLE_SPREADSHEET_ID!,
          worksheet: "Products",
          primaryKey: "id",
        },
      },
      metadata: { id: "products", label: "Product", pluralLabel: "Products" },
    }),
  );
```

```ts [advanced.ts — schema, query, soft delete, cache TTL]
import { t } from "elysia";
import { Elysia } from "elysia";
import { rack } from "elysia-rack";
import { auth } from "./google-auth";

const productSchema = t.Object({
  id: t.Integer(),
  name: t.String(),
  status: t.Union([t.Literal("active"), t.Literal("archived")]),
  price: t.Number(),
});

const app = new Elysia().use(
  rack("/products", {
    model: {
      googleSheets: {
        auth,
        spreadsheetId: process.env.GOOGLE_SPREADSHEET_ID!,
        worksheet: "Products",
        primaryKey: "id",
        headerRow: 1,
        metadataCacheTtl: 60_000,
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

```ts [multi-config.ts — share one authenticated client]
import { Elysia } from "elysia";
import { rack } from "elysia-rack";
import { auth } from "./google-auth";

const spreadsheetId = process.env.GOOGLE_SPREADSHEET_ID!;

const app = new Elysia()
  .use(
    rack("/products", {
      model: {
        googleSheets: {
          auth,
          spreadsheetId,
          worksheet: "Products",
          primaryKey: "id",
        },
      },
      metadata: { id: "products", label: "Product", pluralLabel: "Products", group: "Catalog" },
    }),
  )
  .use(
    rack("/categories", {
      model: {
        googleSheets: {
          auth,
          spreadsheetId,
          worksheet: "Categories",
          primaryKey: "id",
        },
      },
      metadata: { id: "categories", label: "Category", pluralLabel: "Categories", group: "Catalog" },
    }),
  );
```

```ts [edge-case.ts — handle normalized errors]
import { Elysia } from "elysia";
import { rack } from "elysia-rack";
import { auth } from "./google-auth";

const app = new Elysia()
  .onError(({ error, set }) => {
    if (error instanceof Error && "code" in error) {
      const code = String((error as { code?: unknown }).code);
      if (code === "AUTH_FAILURE" || code === "SPREADSHEET_NOT_FOUND") {
        set.status = 403;
      } else if (code === "API_QUOTA" || code === "NETWORK_TIMEOUT") {
        set.status = 503;
      } else {
        set.status = 502;
      }
      return { error: code, message: error.message };
    }
  })
  .use(
    rack("/products", {
      model: {
        googleSheets: {
          auth,
          spreadsheetId: process.env.GOOGLE_SPREADSHEET_ID!,
          worksheet: "Products",
          primaryKey: "id",
        },
      },
    }),
  );

// Header row problems throw INVALID_HEADER; a missing id header throws
// MISSING_PRIMARY_KEY; duplicate IDs throw DUPLICATE_PRIMARY_KEY.
// Google API 401/403 -> AUTH_FAILURE, 404 -> SPREADSHEET_NOT_FOUND,
// 429 -> API_QUOTA, 400 -> INVALID_REQUEST, timeout -> NETWORK_TIMEOUT.
```

:::

## Gotchas and best practices

::: warning Row numbers are not stable
The adapter converts a primary key to a row number before writing. External edits or other processes can shift rows between the read and the write, so an update or delete can hit the wrong record. Give a single writer exclusive control, or use a transactional database for concurrent writers.
:::

::: danger `PUT` clears omitted columns, `PATCH` preserves them
Both preserve the primary key. `PUT` clears every existing column not present in the body, except the primary key. An empty `PUT` body is a no-op that returns the existing row. `PATCH` updates only supplied fields; sending `null` clears a cell because it is written as an empty value.
:::

::: tip Prefer least-privilege scopes and service accounts
Use `https://www.googleapis.com/auth/spreadsheets.readonly` for read-only resources. Share only the required spreadsheets with the service account. Keep credential files and refresh tokens in a secret manager, never in source control.
:::

::: info Primary key must already be a header
The header row must be valid, contiguous, unique, and include the configured primary-key column before the adapter can read or write. `metadataCacheTtl` caches that header layout but not record rows indefinitely.
:::

::: warning Errors propagate unless handled
Google API failures are normalized to `SpreadsheetAdapterError` with a `.code`. Add an Elysia `onError` handler if you want `AUTH_FAILURE`, `API_QUOTA`, and `NETWORK_TIMEOUT` mapped to HTTP statuses instead of the default server error response.
:::

## Related

- [Rack resource](/tools/rack)
- [Query and filters](/tools/query)
- [ExcelJS adapter](/tools/exceljs)
- [Drizzle adapter](/tools/drizzle)
- [Prisma adapter](/tools/prisma)
- [API routes and responses](/reference/api-routes)
- [Common issues](/troubleshooting/common-issues)
