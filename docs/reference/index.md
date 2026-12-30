# Reference

This section collects lookup material: every configuration option, the HTTP route and response contract, package exports and types, and short answers to common questions.

## Reference pages

| Page | Use it for |
|---|---|
| [Configuration reference](/reference/configuration) | Every option for `rack()`, `dashboard()`, `reactPlugin()`, registry helpers, and related utilities |
| [API routes and responses](/reference/api-routes) | Route paths, methods, success envelopes, status codes, and error bodies |
| [Exports and types](/reference/exports) | Package subpaths, runtime exports, TypeScript types, and helper contracts |
| [FAQ](/reference/faq) | Compatibility, configuration, usage, access control, deployment, and data questions |

## Per-tool documentation

The [Tools](/tools/) section explains behavior, side effects, performance, and edge cases for each capability, with copy-pasteable examples. Start there when you need to understand a component, and use this reference when you need an exact name or default.

## Documentation version

These docs describe elysia-rack `0.8.5`. The package requires Bun `>=1.0.0` or Node.js `>=20.0.0`, Elysia `^1.4.31`, and React/React DOM `>=18` for the panel. Provider packages are optional peers: `drizzle-orm ^0.45.0`, `exceljs ^4.4.0`, and `googleapis ^140.0.0`.
