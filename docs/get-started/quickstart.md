# Quickstart

This tutorial builds a complete first resource: a SQLite database with Drizzle, an Elysia server, a JSON API, and a browser panel.

The example uses Bun and its built-in SQLite driver. If you use Node.js or another database, keep the elysia-rack configuration and replace the database setup with your own Drizzle or Prisma setup.

## 1. Install the dependencies

Create a new directory and install the packages:

```bash [terminal]
mkdir my-shop
cd my-shop
bun init -y
bun add elysia-rack elysia react react-dom drizzle-orm
```

The documentation describes version `0.8.5`. See [Prerequisites](/get-started/prerequisites) for supported versions and optional provider packages.

## 2. Create the application file

Create a file named `app.ts`:

```ts [app.ts]
import { Elysia } from "elysia";
import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { dashboard, rack } from "elysia-rack";
import { reactPlugin } from "elysia-rack/react";

const products = sqliteTable("products", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  price: integer("price").notNull().default(0),
  status: text("status").notNull().default("active"),
});

const sqlite = new Database("app.db");
sqlite.run(`
  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    price INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'active'
  )
`);

const db = drizzle(sqlite);

const app = new Elysia()
  .use(reactPlugin())
  .use(dashboard({ title: "My Shop", path: "/" }))
  .use(
    rack("/catalog/products", {
      model: { drizzle: { db, table: products } },
      query: {
        filterable: ["status"],
        sortable: ["name", "price"],
        defaultSort: { field: "name", direction: "asc" },
        pagination: { default: 20, max: 100 },
      },
      metadata: {
        id: "products",
        label: "Product",
        pluralLabel: "Products",
        group: "Catalog",
        order: 1,
        icon: "package",
      },
    }),
  )
  .listen(3000);

console.log("Panel: http://localhost:3000/catalog/products");
console.log("Dashboard: http://localhost:3000/");
```

What the important parts do:

- `reactPlugin()` serves the panel assets and turns page descriptors into HTML. Mount it before `dashboard()` and `rack()`.
- `dashboard()` mounts the dashboard at `/`.
- `rack("/catalog/products", ...)` mounts the resource at `/catalog/products`.
- `model` selects the Drizzle adapter and the table to use.
- `metadata` controls the display name, sidebar group, order, and icon.
- `query` controls which filters and sorts users can request. Search is not enabled because `searchable` is not set.

This example uses SQLite. Drizzle search uses `LIKE` on SQLite and MySQL, and `ILIKE` on PostgreSQL. See the [Drizzle adapter](/tools/drizzle) for details.

## 3. Start the server

```bash [terminal]
bun run app.ts
```

Expected output:

```text [terminal output]
Panel: http://localhost:3000/catalog/products
Dashboard: http://localhost:3000/
```

Keep the process running while you complete the next steps.

## 4. Open the dashboard

Visit `http://localhost:3000/` in a browser.

Expected result: a page titled `My Shop` with a sidebar and a resource table. The `Products` row links to the panel. The table also shows the resource path and enabled operations.

## 5. Open the panel

Visit `http://localhost:3000/catalog/products`.

Expected result: a page titled `Products` with:

- A toolbar containing the `status` filter and sort controls, with no search box.
- An empty table with the message `No records found.`
- A `New record` button.
- A `◐ Theme` button for dark and light mode.

## 6. Create the first record

Click `New record`. A dialog opens with fields derived from the table columns. The `id` field is optional because it is generated automatically.

Enter:

- `name`: `Keyboard`
- `price`: `850000`
- `status`: `active`

Click `Create`.

Expected result: the dialog closes and the table shows one row. The record count changes to `1 record`.

The panel sends the create request with an automatically generated `Idempotency-Key` header.

## 7. Verify the API

List the records:

```bash [terminal]
curl -X QUERY 'http://localhost:3000/catalog/products/data'
```

Expected response:

```json [response]
{
  "resource": "products",
  "operation": "list",
  "adapter": "drizzle",
  "metadata": {
    "id": "products",
    "label": "Product",
    "pluralLabel": "Products",
    "group": "Catalog",
    "order": 1,
    "icon": "package"
  },
  "via": "QUERY",
  "query": {
    "filters": {},
    "sort": {
      "field": "name",
      "direction": "asc"
    },
    "page": 1,
    "limit": 20
  },
  "data": [
    {
      "id": 1,
      "name": "Keyboard",
      "price": 850000,
      "status": "active"
    }
  ],
  "total": 1
}
```

Fetch one record:

```bash [terminal]
curl -X QUERY 'http://localhost:3000/catalog/products/data/1'
```

Filter and sort:

```bash [terminal]
curl -X QUERY 'http://localhost:3000/catalog/products/data?status=active&sort=price&order=desc&limit=10'
```

## 8. Create a record through the API

Create requests require an idempotency key by default:

```bash [terminal]
curl -X POST 'http://localhost:3000/catalog/products' \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: first-api-create' \
  -d '{"name":"Mouse","price":250000,"status":"active"}'
```

Expected status: `201`.

Expected response includes the created row:

```json [response]
{
  "resource": "products",
  "operation": "create",
  "adapter": "drizzle",
  "metadata": {
    "id": "products",
    "label": "Product",
    "pluralLabel": "Products",
    "group": "Catalog",
    "order": 1,
    "icon": "package"
  },
  "data": {
    "id": 2,
    "name": "Mouse",
    "price": 250000,
    "status": "active"
  }
}
```

Repeating this request with the same key returns `409` and leaves the original record intact. To replay the original response, configure a verified caller scope. See [Idempotency](/tools/idempotency#examples).

## 9. Edit and delete records

In the panel:

1. Click `Edit` on a row. The edit dialog loads the current values.
2. Change a value and click `Save`. The panel sends a partial `PATCH` request.
3. Click `Delete` on a row and confirm. The record is removed.

Expected result: the table and record count update after each action.

## 10. Stop the server

Press `Ctrl+C` in the terminal where the server is running.

## Next steps

- [Configuration basics](/get-started/configuration) explains where each option belongs.
- [Basic usage](/guides/basic-usage) covers every panel and API operation.
- [Tools overview](/tools/) documents each option, behavior, and error case individually.
- [Configuration reference](/reference/configuration) lists every option and default.
