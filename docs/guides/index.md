# Guides

These guides explain how to use elysia-rack after the first setup. They focus on workflows and decisions; each linked tool page contains the complete option table, behavior, errors, and examples for that part of the library.

## Start here

| Guide | Use it when you want to |
|---|---|
| [Basic usage](/guides/basic-usage) | Open the panel and dashboard, browse and edit records, and call the JSON API |
| [Common workflows](/guides/common-workflows) | Make a resource read-only, enable soft delete, organize navigation, protect routes, or share an idempotency store |
| [Advanced usage](/guides/advanced-usage) | Render custom React pages, build custom navigation, theme the panel, and deploy safely |

## Find a specific capability

| Capability | Tool page |
|---|---|
| Mount CRUD routes and configure a resource | [Rack resource](/tools/rack) |
| Render a resource overview | [Dashboard](/tools/dashboard) |
| Render React pages and override panel CSS | [React plugin](/tools/react-plugin) |
| Configure search, filters, sorting, and pagination | [Query and filters](/tools/query) |
| Protect operations and filter navigation | [Authorization](/tools/authorization) |
| Map Better Auth Admin roles to rack operations | [Better Auth Admin](/tools/better-auth) |
| Configure create request replay protection | [Idempotency](/tools/idempotency) |
| Add OpenAPI metadata to generated routes | [OpenAPI metadata](/tools/openapi) |
| Connect Drizzle, Prisma, ExcelJS, or Google Sheets | [Data adapters](/tools/#data-adapters) |

## Before production

Read [Advanced usage § Production deployment checklist](/guides/advanced-usage#production-deployment-checklist). The most common deployment problems are proxies blocking the `QUERY` method, missing package assets, and assuming the default in-memory idempotency store works across multiple application instances.
