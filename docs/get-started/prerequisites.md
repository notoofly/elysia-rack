# Prerequisites

Before installing elysia-rack, confirm that your environment meets the requirements on this page.

## Supported runtimes

| Runtime | Minimum version | Notes |
|---|---|---|
| Bun | 1.0.0 | Recommended for the examples in this documentation |
| Node.js | 20.0.0 | Supported by the published package |
| Elysia | 1.4.31 | Required peer dependency |

elysia-rack declares no operating system restriction. It can run anywhere Bun or Node.js runs, including Linux, macOS, and Windows. The procedures in this documentation were executed on Linux. Other operating systems were not tested while preparing this documentation.

## Peer dependencies

elysia-rack requires these packages in your application:

| Package | Version | Required |
|---|---|---|
| `elysia` | `^1.4.31` | Yes |
| `react` | 18 or newer | Yes if you use the panel, dashboard, or any React page |
| `react-dom` | 18 or newer | Yes if you use the panel, dashboard, or any React page |
| `drizzle-orm` | `^0.45.0` | Yes only when you use the Drizzle adapter |
| `exceljs` | `^4.4.0` | Yes only when you use the ExcelJS adapter |
| `googleapis` | `^140.0.0` | Yes only when you use the Google Sheets adapter |

Prisma needs no extra provider package. Install only the providers you configure. `lucide-react` is installed automatically as a dependency of elysia-rack.

The published package includes the built panel stylesheet and browser scripts. You do not need a separate build step after installing from a package registry.

## Data source requirements

elysia-rack does not create tables or sheets and does not run migrations. You need an existing data source:

- **Drizzle**: a database handle and a Drizzle table object.
- **Prisma**: a Prisma client and a model delegate.
- **ExcelJS**: a readable `.xlsx` file or in-memory workbook, a worksheet, and a header row.
- **Google Sheets**: a Google Cloud project with the Sheets API enabled, a credential or auth client, and a spreadsheet shared with the caller as needed.

Spreadsheet adapters are not transactional databases. Plan for concurrency, quota, and file-lock limits. See [ExcelJS adapter](/tools/exceljs) and [Google Sheets adapter](/tools/google-sheets).

## Network requirements

elysia-rack does not open its own port. It registers routes inside your existing Elysia server, so the listening port is the one you pass to `app.listen()`.

The panel and dashboard use these URL patterns:

| URL | Purpose |
|---|---|
| `/{resource path}` | Server-rendered panel for a resource |
| `/{resource path}/data` | `QUERY` list endpoint |
| `/{resource path}/data/{id}` | `QUERY` detail endpoint |
| `/__rack/panel.css` | Panel stylesheet |
| `/__rack/panel-app.js` | Panel browser actions |
| `/__rack/panel-theme.js` | Dark and light theme toggle |

Reverse proxies, load balancers, WAFs, and CDNs must allow the `QUERY` HTTP method. Some infrastructure blocks non-standard methods by default.

## Permissions

The application process needs:

- Read and write access to the database or database file.
- Permission to bind the port passed to `app.listen()`.
- Read access to the installed package files so the panel assets can be served.

No elevated operating system privileges are required.

## Version checking

Check your installed versions before reporting a problem:

```bash [terminal]
bun --version
node --version
```

Check the installed package version:

```bash [terminal]
bun pm ls | grep elysia-rack
# or
npm ls elysia-rack
```

## Next step

Continue to [Installation](/get-started/installation).
