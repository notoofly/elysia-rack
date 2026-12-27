import { Elysia, status, type AnySchema } from "elysia";
import { resolveAdapter } from "./adapter.ts";
import {
  getAdapter,
  type AdapterOptions,
  type CrudAdapter,
  type FieldDescriptor,
  type FieldKind,
  type JsonBody,
  type ListResult,
} from "./adapters/index.ts";
import { drizzleAdapter } from "./adapters/drizzle.ts";
import { prismaAdapter } from "./adapters/prisma.ts";
import { exceljsAdapter } from "./adapters/exceljs.ts";
import { googleSheetsAdapter } from "./adapters/google-sheets.ts";
import { authorize, type AuthCheck } from "./authorization.ts";
import { isJsonRecord, isJsonValue, type JsonValue, type RowData } from "./json.ts";
import { createMemoryIdempotencyStore } from "./idempotency.ts";
import { detailFor } from "./openapi.ts";
import { panelFieldConfig, panelPage, type PanelPageProps } from "./page.ts";
import { parseListQuery } from "./query.ts";
import {
  getMountedRackTree,
  MountedRegistration,
  registerRack,
  type RackTreeAuthContext,
} from "./registry.ts";
import type { Rack } from "./types/index.ts";

export type { Rack } from "./types/index.ts";
export type * from "./models/index.ts";
export {
  buildRackTree,
  clearRacks,
  flatRackTree,
  getAuthorizedRackTree,
  getMountedRackTree,
  getRack,
  getRackTree,
  listRacks,
  registerRack,
  type RackRegistration,
  type RackTreeAuthContext,
  type RackTreeNode,
} from "./registry.ts";
export { dashboard, type DashboardOptions } from "./dashboard.ts";
export { resolveAdapter } from "./adapter.ts";
export {
  getAdapter,
  drizzleAdapter,
  prismaAdapter,
  exceljsAdapter,
  googleSheetsAdapter,
  type AdapterOptions,
  type CrudAdapter,
  type FieldDescriptor,
  type FieldKind,
  type ListResult,
} from "./adapters/index.ts";
export { authorize, type AuthCheck } from "./authorization.ts";
export { createMemoryIdempotencyStore } from "./idempotency.ts";
export { detailFor } from "./openapi.ts";
export { panelPage, PANEL_PAGE_KEY, type PanelPageProps } from "./page.ts";
export { parseListQuery } from "./query.ts";

const DEFAULT_OPERATIONS: Required<Rack.CrudOperationsOptions> = {
  list: true,
  detail: true,
  create: true,
  replace: true,
  update: true,
  delete: true,
};

/**
 * The slice of the Elysia route context the auth check relies on.
 * The full Elysia `Context` is assignable to this shape; request bodies
 * are read from the inferred context and validated with `isJsonRecord`.
 */
interface RackContext {
  request: Request;
  params?: Record<string, string>;
  query?: Record<string, string>;
  store?: Record<string, JsonValue>;
  permissions?: readonly string[];
  set?: { headers?: Record<string, string | number | string[]> };
}

function buildRack<TModel extends Rack.CrudModel>(
  path: string,
  options: Rack.RackOptions<TModel>,
) {
  const operations = { ...DEFAULT_OPERATIONS, ...options.operations };
  const primaryKey = options.settings?.primaryKey ?? "id";
  const itemPath = `/:${primaryKey}`;
  const resource = options.metadata?.id ?? path;
  const adapter = resolveAdapter(options.model);
  const ruleFor = (operation: Rack.CrudOperation) =>
    options.authorization?.[operation] ?? options.authorization?.default;
  const canList = async (ctx: RackTreeAuthContext) => {
    const rule = ruleFor("list");
    return (
      rule === undefined ||
      (await authorize("list", rule, {
        request: ctx.request,
        resource: options.model,
        permissions: ctx.permissions,
        store: ctx.store,
      })) === null
    );
  };
  const metadata = options.metadata?.fields
    ? {
        ...options.metadata,
        fields: panelFieldConfig(options.metadata.fields, options.metadata.hiddenFields, options.query?.filterable),
      }
    : options.metadata;
  const registration = { path, metadata: { ...metadata, id: resource }, operations };
  registerRack(registration, canList);
  const dataAdapter = getAdapter(options.model);
  const adapterOpts: AdapterOptions = {
    primaryKey,
    deletedAtField: options.settings?.deletedAtField,
    returning: options.settings?.returning,
    softDelete: options.settings?.softDelete,
  };

  const app = new Elysia({ name: `rack:${path}`, prefix: path });

  const mounted = new MountedRegistration(registration, canList);
  app.decorate(mounted.key, mounted);

  const notFound = (operation: Rack.CrudOperation, id: string) =>
    status(404, { error: "Not Found", operation, id });

  const envelope = (operation: Rack.CrudOperation) => ({
    resource,
    operation,
    adapter,
    ...(metadata !== undefined ? { metadata } : {}),
  });

  const authContext = (
    context: RackContext,
    operation: Rack.CrudOperation,
  ): AuthCheck<TModel> => ({
    request: context.request,
    id:
      context.params?.[primaryKey] !== undefined
        ? String(context.params[primaryKey])
        : undefined,
    resource: options.model,
    permissions: context.permissions,
    store: context.store,
  });

  /** Route bodies arrive untyped from the platform; validate to JSON. */
  const jsonBodyOf = (value: unknown): JsonBody =>
    isJsonValue(value) ? value : undefined;

  // DELETE owns the timestamp. The panel restores with a dedicated PATCH.
  const checkDeletionField = (
    operation: "create" | "replace" | "update",
    body: unknown,
  ) => {
    const field = adapterOpts.deletedAtField ?? "deletedAt";
    if (!adapterOpts.softDelete || !isJsonRecord(body) || !Object.hasOwn(body, field))
      return null;
    if (operation === "update" && body[field] === null && Object.keys(body).length === 1)
      return null;
    return status(403, { error: "Forbidden", operation });
  };

  const maybeBody = (schema?: AnySchema) =>
    schema !== undefined ? { body: schema } : {};
  const maybeParams = () =>
    options.validation?.params !== undefined
      ? { params: options.validation.params }
      : {};

  // -- PANEL: GET / displays the React panel, not data ----------------------
  if (operations.list && options.page?.enabled !== false)
    app.get(
      "/",
      async (context) => {
        const denied = await authorize(
          "list",
          ruleFor("list"),
          authContext(context, "list"),
        );
        if (denied) return denied;
        return panelPage(options.page?.path ?? "/panel", {
          racks: await getMountedRackTree(context),
          resource,
          metadata,
          actions: options.actions,
          query: options.query,
          operations,
          primaryKey,
          params: { ...(context.query ?? {}) },
          queryUrl: `${path.replace(/\/$/, "")}/data`,
          fields: await dataAdapter.describe(options.model),
          softDelete: options.settings?.softDelete ?? false,
          deletedAtField: options.settings?.deletedAtField ?? "deletedAt",
          load: (input) =>
            dataAdapter
              .list(
                options.model,
                parseListQuery(input, options.query),
                adapterOpts,
              )
              .then(({ data, total }) => ({ data, total })),
        });
      },
      { detail: detailFor(options, "list") },
    );

  // -- LIST: QUERY /data (custom method, body-driven list) -------------------
  if (operations.list)
    app.route(
      "QUERY",
      "/data",
      async (context) => {
        const denied = await authorize(
          "list",
          ruleFor("list"),
          authContext(context, "list"),
        );
        if (denied) return denied;
        const body = isJsonRecord(context.body) ? context.body : {};
        const parsed = parseListQuery(
          { ...(context.query ?? {}), ...body },
          options.query,
        );
        const result = await dataAdapter.list(
          options.model,
          parsed,
          adapterOpts,
        );
        return {
          ...envelope("list"),
          via: "QUERY",
          query: parsed,
          data: result.data,
          total: result.total,
        };
      },
      {
        ...maybeBody(options.validation?.query),
        detail: detailFor(options, "list"),
      },
    );

  // -- CREATE: POST / (idempotency key required by default) ------------------
  if (operations.create) {
    const idem = options.idempotency;
    const idemStore =
      idem?.enabled !== false
        ? (idem?.store ?? createMemoryIdempotencyStore())
        : undefined;
    const idemHeader = idem?.header ?? "Idempotency-Key";
    const idemRequired = idem?.required ?? true;
    const idemTtl = idem?.ttl ?? 86400;
    type CreateResult = { record: Rack.CrudIdempotencyRecord; replayed: boolean };
    const idemInflight = new Map<string, Promise<CreateResult | undefined>>();

    const buildCreatedBody = (row: RowData | null | undefined) => ({
      ...envelope("create"),
      ...(row !== undefined && row !== null ? { data: row } : {}),
      ...(options.settings?.returning !== undefined
        ? { returning: options.settings.returning }
        : {}),
    });

    const keyConflict = () => ({
      error: "Idempotency key already in use",
      operation: "create" as const,
    });

    const unavailable = () => status(503, {
      error: "Idempotency store is full",
      operation: "create" as const,
    });

    async function lookupOrCreate(
      store: Rack.CrudIdempotencyStore,
      key: string,
      replayable: boolean,
      create: () => Promise<Rack.CrudIdempotencyRecord>,
    ): Promise<CreateResult | undefined> {
      const stored = await store.get(key);
      if (stored !== undefined) return { record: stored, replayed: true };
      const release = store.tryReserve?.(key);
      if (store.tryReserve && !release) return undefined;
      try {
        const record = await create();
        // A key alone identifies a retry, but cannot identify its caller.
        const saved = replayable ? record : { status: 409, body: keyConflict() };
        await store.set(key, saved, idemTtl);
        return { record, replayed: false };
      } finally {
        release?.();
      }
    }

    const replay = (context: RackContext, record: Rack.CrudIdempotencyRecord) => {
      if (context.set) {
        context.set.headers = {
          ...context.set.headers,
          "Idempotent-Replayed": "true",
        };
      }
      return status(record.status, record.body);
    };

    app.post(
      "/",
      async (context) => {
        const denied = await authorize(
          "create",
          ruleFor("create"),
          authContext(context, "create"),
        );
        if (denied) return denied;

        const reserved = checkDeletionField("create", context.body);
        if (reserved) return reserved;

        const create = async () => {
          const row = await dataAdapter.create(options.model, jsonBodyOf(context.body), adapterOpts);
          return { status: 201, body: buildCreatedBody(row) };
        };
        const clientKey = idemStore && context.request.headers.get(idemHeader);
        if (!idemStore || !clientKey) {
          if (idemStore && idemRequired) {
            return status(400, {
              error: `${idemHeader} header is required`,
              operation: "create" as const,
            });
          }
          return status(201, (await create()).body);
        }

        const scope = await idem?.scope?.(authContext(context, "create"));
        if (idem?.scope && (typeof scope !== "string" || scope.trim().length === 0)) {
          return status(403, { error: "Forbidden", operation: "create" as const });
        }
        const scoped = "rack-v2/" + encodeURIComponent(JSON.stringify([resource, scope ?? null, clientKey]));
        const pending = idemInflight.get(scoped);
        if (pending) {
          if (scope === undefined) return status(409, keyConflict());
          const result = await pending;
          return result ? replay(context, result.record) : unavailable();
        }

        const task = lookupOrCreate(idemStore, scoped, scope !== undefined, create);
        idemInflight.set(scoped, task);
        try {
          const result = await task;
          if (!result) return unavailable();
          if (!result.replayed) return status(201, result.record.body);
          if (scope === undefined) return status(409, keyConflict());
          return replay(context, result.record);
        } finally {
          idemInflight.delete(scoped);
        }
      },
      {
        ...maybeBody(options.validation?.create),
        detail: detailFor(options, "create"),
      },
    );
  }

  // -- DETAIL: QUERY /data/:pk (single-row data via custom method) ---------
  if (operations.detail)
    app.route(
      "QUERY",
      `/data${itemPath}`,
      async (context) => {
        const denied = await authorize(
          "detail",
          ruleFor("detail"),
          authContext(context, "detail"),
        );
        if (denied) return denied;
        const id = String(context.params?.[primaryKey]);
        const row = await dataAdapter.detail(
          options.model,
          id,
          adapterOpts,
        );
        if (row == null) return notFound("detail", id);
        return {
          ...envelope("detail"),
          id,
          data: row,
        };
      },
      {
        ...maybeParams(),
        detail: detailFor(options, "detail"),
      },
    );

  // -- REPLACE: PUT /:pk (full replacement) ----------------------------------
  if (operations.replace)
    app.put(
      itemPath,
      async (context) => {
        const denied = await authorize(
          "replace",
          ruleFor("replace"),
          authContext(context, "replace"),
        );
        if (denied) return denied;
        const id = String(context.params?.[primaryKey]);
        const reserved = checkDeletionField("replace", context.body);
        if (reserved) return reserved;
        const row = await dataAdapter.replace(
          options.model,
          id,
          jsonBodyOf(context.body),
          adapterOpts,
        );
        if (row === null) return notFound("replace", id);
        return {
          ...envelope("replace"),
          id,
          ...(row !== undefined ? { data: row } : {}),
          ...(options.settings?.returning !== undefined
            ? { returning: options.settings.returning }
            : {}),
        };
      },
      {
        ...maybeBody(options.validation?.replace),
        ...maybeParams(),
        detail: detailFor(options, "replace"),
      },
    );

  // -- UPDATE: PATCH /:pk (partial update) -----------------------------------
  if (operations.update)
    app.patch(
      itemPath,
      async (context) => {
        const denied = await authorize(
          "update",
          ruleFor("update"),
          authContext(context, "update"),
        );
        if (denied) return denied;
        const id = String(context.params?.[primaryKey]);
        const reserved = checkDeletionField("update", context.body);
        if (reserved) return reserved;
        const row = await dataAdapter.update(
          options.model,
          id,
          jsonBodyOf(context.body),
          adapterOpts,
        );
        if (row === null) return notFound("update", id);
        return {
          ...envelope("update"),
          id,
          ...(row !== undefined ? { data: row } : {}),
          ...(options.settings?.returning !== undefined
            ? { returning: options.settings.returning }
            : {}),
        };
      },
      {
        ...maybeBody(options.validation?.update),
        ...maybeParams(),
        detail: detailFor(options, "update"),
      },
    );

  // -- DELETE: DELETE /:pk ---------------------------------------------------
  if (operations.delete)
    app.delete(
      itemPath,
      async (context) => {
        const denied = await authorize(
          "delete",
          ruleFor("delete"),
          authContext(context, "delete"),
        );
        if (denied) return denied;
        const id = String(context.params?.[primaryKey]);
        const row = await dataAdapter.remove(
          options.model,
          id,
          adapterOpts,
        );
        if (row === null) return notFound("delete", id);
        return {
          ...envelope("delete"),
          id,
          ...(row !== undefined ? { data: row } : {}),
          ...(options.settings?.softDelete !== undefined
            ? { softDelete: options.settings.softDelete }
            : {}),
        };
      },
      {
        ...maybeParams(),
        detail: detailFor(options, "delete"),
      },
    );

  return app;
}

/** Mount a resource from a path and its options. */
export function rack<TModel extends Rack.CrudModel>(
  path: string,
  options: Rack.RackOptions<TModel>,
): ReturnType<typeof buildRack>;
/** Mount a resource from one reusable configuration object. */
export function rack<TModel extends Rack.CrudModel>(
  config: Rack.RackOptions<TModel> & { path: string },
): ReturnType<typeof buildRack>;
export function rack<TModel extends Rack.CrudModel>(
  pathOrConfig: string | (Rack.RackOptions<TModel> & { path: string }),
  maybeOptions?: Rack.RackOptions<TModel>,
): ReturnType<typeof buildRack> {
  if (typeof pathOrConfig === "string") {
    if (!maybeOptions) throw new TypeError("rack options are required");
    return buildRack(pathOrConfig, maybeOptions);
  }
  const { path, ...options } = pathOrConfig;
  return buildRack(path, options as Rack.RackOptions<TModel>);
}
