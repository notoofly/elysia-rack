# Authorization source review

Baseline commit `16c74863af8d2d138eecf75cf20d86d6f613c35f`. Findings below refer to that revision. The protected resources are CRUD rows, stored create responses and navigation metadata. Callers control request headers, query arguments, bodies and item identifiers. The host application establishes principal identity and trusted permission decorations.

| Surface | Source evidence | Authorization decision |
| --- | --- | --- |
| Collection and panel | src/rack/index.ts, src/rack/query.ts | GET panel and QUERY collection both evaluate list before loading data. List grants collection access. Row filtering requires a separate application or data-layer policy. |
| Item reads and mutations | src/rack/index.ts | Detail, replace, update and delete each evaluate their specific rule with the configured primary-key parameter before calling their adapter. |
| Create and replay | src/rack/index.ts, src/rack/types/idempotency.ts | Create authorization runs before lookup, in-flight replay and insertion. Cached results also require caller isolation where multiple users can create. |
| Permission source | src/rack/authorization.ts | String rules consult decorated permissions followed by application state. Raw request headers confer no permission. Missing rules allow operations. Function rules receive request, resource, operation and item ID. At baseline they receive only decorated permissions even though the context type also documents state permissions. |
| Dashboard and panel | src/rack/dashboard.ts, src/rack/page.ts, src/react/page/Dashboard.tsx, src/react/page/Panel.tsx | The built-in route handlers supply an authorization-filtered tree to the renderer. Other rendering entry points have different defaults as described below. |
| Actions and registration | src/rack/types/actions.ts, src/rack/registry.ts, src/react/index.ts | Actions describe links or requests. Each destination handler owns its authorization. Raw server-side registry helpers have no caller context. |

## Source observations at baseline

**Scoped replay keys can alias.** In src/rack/index.ts the create handler concatenates resource, optional scope and client key using a separator permitted inside each component. The encoding loses component boundaries. A create-authorized caller can receive another caller’s cached create response or join the same pending result if the component combinations coincide. This requires a common store or in-flight map and colliding inputs. Encode the complete tuple unambiguously and account for the TTL of old persisted records during migration.

**Direct panel and dashboard rendering can expose restricted resource metadata.** The React plugin's static view route in src/react/index.ts renders configured props. When the caller mounts either built-in component without a racks prop, both components fall back to getRackTree(), which enumerates the unfiltered global registry. A viewer can receive paths, labels or other metadata for list-denied resources. The ordinary dashboard and rack routes pass a filtered array. Make the component default empty and pass authorized navigation explicitly from request-aware routes.

**Registries mix applications sharing one module instance.** Registration and visibility checks live in module-level maps in src/rack/registry.ts. Every dashboard enumerates the same entries and applies checks with its own application's context. Independently mounted apps can disclose each other's resource metadata when one app grants the same permission name as another or when a rack permits listing within its host app. Scope registrations and lookups to the serving app when hosts have independent trust boundaries.

## Coverage limits

This source review covers the library's built-in server authorization and the rendering and replay paths that consume its decisions. Verification of host identity middleware, permissions in deployment, tenant ownership constraints in a database, and authorization inside external action endpoints requires application-specific evidence. The pre-existing AUDIT_REPORT.md describes an older permission-header fallback and is historical documentation. Use the resolver and its tests for the audited revision.

## Dependency and history review

The lockfile resolves Elysia 1.4.30. Upstream's 1.4.31 release lists authorization-relevant advisories GHSA-8fvr-j2m8-w3g5, GHSA-3xqr-x7wh-2j94 and GHSA-wc83-j7p2-6rv9. Application exposure depends on host middleware and configuration. Review the peer floor and lockfile against a patched release. [Elysia 1.4.31 release notes](https://github.com/elysiajs/elysia/releases/tag/1.4.31)

Historical changes 928e795 and 4d5425d tightened permission sourcing and navigation filtering. The current built-in routes retain both controls. The standalone renderer uses a separate entry point.

## Independent remediation review

| Baseline observation | Working-tree disposition |
| --- | --- |
| Scoped replay key encoding | The create handler serializes the resource, scope and key as a tuple in a versioned namespace. A configured scope must produce a nonempty string. Deployments using durable replay records need the cutover procedure in the configuration reference. |
| Standalone navigation | Both default React renderers use an empty tree when navigation is omitted. Explicit navigation remains the host’s responsibility. |
| Cross-app navigation | Rack and dashboard routes enumerate registrations decorated on the current context and apply each list rule. Direct global registry helpers retain process-wide behavior for existing callers. |
| Elysia advisories | The peer minimum is 1.4.31 and the test lockfile resolves 1.4.34. Deployed hosts supply their own peer dependency and middleware. |

The default authorization rule now feeds all CRUD entry points and menu visibility. Explicit operation rules take precedence, including boolean false; string and callback policies use the same permission source. A reviewer independently checked the changes and ran the rack, registry, idempotency and React suites (95 passed).

## Audit records

The [coverage ledger](audit/authorization/coverage-ledger.json) contains five scoped units. The [baseline records](audit/authorization/findings.json) describe four source observations whose historical deployment exposure requires host evidence. Both security-audit validators passed with repository-path checks. This report covers the authorization sector through source inspection and functional tests. No deployment or external action endpoint was assessed.
