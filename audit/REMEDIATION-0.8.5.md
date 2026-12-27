# Remediation verification for 0.8.5, with follow-up items for 0.8.6

The historical [source review](../../../security-audit-skill/elysia-rack/run-2/FINAL-REPORT.md) records nine candidate findings against commit `b845326fb2cc42d231c057253ce0272639e1dcd9`. This document describes changes in the current, uncommitted worktree. It does not revise that historical report or certify a production deployment.

| Historical finding | Current mitigation | Direct evidence |
| --- | --- | --- |
| F-c8e8da3f53 | POST, PUT and ordinary PATCH reject the configured soft-delete field. Restore is a dedicated PATCH containing only that field set to null and requires update authorization. | `src/rack/index.ts`, `tests/rack.test.ts` |
| X-4832525963 | The same route-level check covers all four adapters before mutation. | `src/rack/index.ts`, `tests/rack.test.ts` |
| X-b24d99a76d | PUT cannot restore a deleted row. PATCH restore requires its own update rule. | `src/rack/index.ts`, `tests/rack.test.ts` |
| F-91167cec40 | ExcelJS serializes JSON objects and arrays into literal cell strings. A regression test reopens the workbook and checks cell types for formula-shaped and hyperlink-shaped values. | `src/rack/adapters/exceljs.ts`, `tests/adapters/exceljs.test.ts` |
| F-19d859572f | With no caller scope, the first keyed POST returns 201 and stores a conflict marker. Later matching requests return 409 without the first response. With a verified scope, replay remains available. The scope callback can await server-side session verification. | `src/rack/index.ts`, `tests/idempotency.test.ts` |
| X-141af643ba | The documented delete rule uses server-trusted permissions and a default-deny fallback, including PUT. | `docs/guides/common-workflows.md`, `tests/rack.test.ts` |
| F-5385f5d399 | Relation loaders and metadata omit hidden, non-filterable relation options from panel rendering and response envelopes. | `src/rack/page.ts`, `src/react/page/components/panelFields.ts`, `tests/react.test.tsx`, `tests/rack.test.ts` |
| F-663e02f79a | Spreadsheet automatic IDs switch to text when the next numeric ID would be unsafe. Both spreadsheet adapters can create and retrieve successive rows. | `src/rack/adapters/spreadsheet.ts`, `tests/adapters/exceljs.test.ts`, `tests/adapters/google-sheets.test.ts` |
| F-378d6b3909 | The memory store has a hard pending/live key capacity. A new key receives 503 before insertion when full. | `src/rack/idempotency.ts`, `tests/idempotency.test.ts` |

Verification on 2026-12-27 used an offline Docker container with a read-only source copy and separate temporary write area. `bun test --coverage` passed 208 tests in 15 files with 861 expectations, 0 failures and 91.41% line coverage. TypeScript, the library build, the documentation build, a Node and Bun consumer check of the packaged exports and assets, and the local Firefox panel check passed. The Docker copy used Bun 1.4.5 and Node 26.15.1. CI specifies Bun 1.3.10, which was not separately exercised here.

The mitigations correspond to OWASP ASVS 5 authorization and input-validation controls, OWASP API Security Top 10 2023 API1, API3, API4 and API5, and the CWE categories named in the historical report. These are control mappings, not certification against every requirement in those standards.

The original review remains marked incomplete. Its history, dependency parser and further source passes have no completed verification record. Real Google Sheets, external spreadsheet clients, deployed authorization policies and multi-instance stores were not exercised. A shared key can still collide across users when `idempotency.scope` is absent, as explicitly chosen for this release. A custom get/set store and its database insertion also need atomic coordination for exactly-once behavior across processes.

## Follow-up review paused at the owner's request

The later source review under `/home/manu/security-audit-skill/elysia-rack/run-3` reviewed six units and completed a second check. Three conditional findings were confirmed. Workbook replacement now preserves private file modes. The default in-memory idempotency store now limits keys from a verified caller scope to 100 by default. A Google Sheets row can still move after primary-key lookup if another process or external editor changes the worksheet. The integration guide now states that limitation and requires exclusive worksheet ownership for records protected by per-row authorization. This last condition is not a verified code-level fix. The owner asked to stop the audit before its remaining passes were completed.
