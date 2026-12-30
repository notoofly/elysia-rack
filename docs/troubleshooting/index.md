# Troubleshooting

Use this section when something behaves differently from what you expect. Each issue page entry follows the same structure: problem, possible cause, solution, and verification.

## Start here

| Symptom | Go to |
|---|---|
| Panel or dashboard returns JSON; styles or scripts return 404 | [Common issues § Panel and dashboard](/troubleshooting/common-issues#panel-and-dashboard) |
| `400`, `403`, `409`, or `503` on create or item routes | [Common issues § Requests and status codes](/troubleshooting/common-issues#requests-and-status-codes) |
| Search, filters, sorting, or pagination do not apply | [Common issues § Queries and data](/troubleshooting/common-issues#queries-and-data) |
| Records are missing, edits do not save, or dialogs are empty | [Common issues § Panel behavior](/troubleshooting/common-issues#panel-behavior) |
| ExcelJS or Google Sheets failures | [ExcelJS](/tools/exceljs) or [Google Sheets](/tools/google-sheets) error tables, and [Common issues § Spreadsheet adapters](/troubleshooting/common-issues#spreadsheet-adapters) |
| Proxy 405 or multi-instance duplicate creates | [Common issues § Deployment](/troubleshooting/common-issues#deployment) |

## Diagnostic basics

1. Confirm `reactPlugin()` is mounted before `dashboard()` and `rack()`.
2. Confirm the route path in your request matches the first argument to `rack()`.
3. Read the JSON error body: `operation`, `requiredPermission`, and adapter `code` identify the failing layer.
4. Check the server logs or Elysia `onError` handler for adapter, database, authorization-function, or idempotency-store errors that propagate rather than becoming rack status codes.
5. Reproduce with `curl` using `QUERY` for reads and an `Idempotency-Key` for creates.

## Related

- [FAQ](/reference/faq)
- [API routes and responses](/reference/api-routes)
- [Configuration reference](/reference/configuration)
- [Common workflows](/guides/common-workflows)
- [Common issues](/troubleshooting/common-issues)
