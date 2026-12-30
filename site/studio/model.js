import {
  Compiler,
  DEFAULT_ENTRY as key,
  MemoryProjectLayout,
} from "@dbml/parse";

export const operations = [
  "list",
  "detail",
  "create",
  "replace",
  "update",
  "delete",
];
export const defaults = {
  provider: "Drizzle",
  database: "PostgreSQL",
  port: 3000,
  panel: true,
};
const qualified = (t) =>
  [t.schemaName, t.tableName ?? t.name].filter(Boolean).join(".");

export function parse(source) {
  const layout = new MemoryProjectLayout();
  layout.setSource(key, source);
  const parser = new Compiler(layout).parse;
  const [error] = parser.errors(key);
  if (error) throw error;
  const { tables, refs } = parser.rawDb(key);
  if (!tables.length) throw Error("Add at least one Table to the DBML.");
  const resources = tables.map((table, i) => {
    const name = qualified(table);
    const keys =
      table.indexes.find((index) => index.pk)?.columns.map((c) => c.value) ??
      [];
    const columns = table.fields.map((f) => ({
      name: f.name,
      type: f.type.type_name,
      pk: f.pk || keys.includes(f.name),
    }));
    if (!columns.length) throw Error(name + " needs at least one column.");
    const primaryKey =
      columns.filter((c) => c.pk).length > 1
        ? undefined
        : (columns.find((f) => f.pk)?.name ??
          columns.find((f) => f.name === "id")?.name);
    return {
      name,
      columns,
      validation: Object.create(null),
      include: true,
      binding: table.name,
      path: "/" + name.replace(/[^\w.-]/g, "-"),
      x: 48 + (i % 3) * 300,
      y:
        60 +
        Math.floor(i / 3) *
          (120 + 32 * Math.max(...tables.map((t) => t.fields.length))),
      config: {
        settings: { primaryKey, returning: true },
        metadata: {
          id: name,
          label: table.name,
          fields: Object.create(null),
          hiddenFields: [],
        },
        operations: Object.fromEntries(operations.map((op) => [op, true])),
        query: {
          searchable: columns
            .filter((c) => /char|text|string/i.test(c.type))
            .map((c) => c.name),
          sortable: columns.map((c) => c.name),
          filterable: [],
          pagination: { default: 20, max: 100 },
          defaultSort: {},
        },
        authorization: {},
        page: { enabled: true },
        actions: [],
        idempotency: { enabled: true, required: true },
        openapi: { operations: {} },
      },
    };
  });
  return {
    resources,
    tables,
    refs,
    links: refs.map((ref) =>
      ref.endpoints.map((e) => ({
        table: qualified(e),
        field: e.fieldNames[0],
      })),
    ),
  };
}

function clean(value) {
  if (Array.isArray(value)) return value.length ? value : undefined;
  if (value && typeof value === "object") {
    const entries = Object.entries(value)
      .map(([k, v]) => [k, clean(v)])
      .filter(([, v]) => v !== undefined);
    return entries.length ? Object.fromEntries(entries) : undefined;
  }
  return value;
}

const quote = JSON.stringify;
export const types = [
  "String",
  "Number",
  "Integer",
  "Boolean",
  "Numeric",
  "Any",
];
function validationCode(r) {
  const schemas = [];
  for (const op of ["create", "replace", "update", "params", "query"]) {
    const fields = [];
    for (const [name, rule] of Object.entries(r.validation[op] ?? {})) {
      if (!rule.type) continue;
      if (!types.includes(rule.type)) throw Error("Unknown validation type");
      let type = "t." + rule.type + "()";
      if (rule.nullable) type = "t.Nullable(" + type + ")";
      if (rule.optional) type = "t.Optional(" + type + ")";
      fields.push(
        "        [" +
          quote(op === "params" ? r.config.settings.primaryKey : name) +
          "]: " +
          type +
          ",",
      );
    }
    if (fields.length)
      schemas.push(
        "      " + op + ": t.Object({\n" + fields.join("\n") + "\n      }),",
      );
  }
  return schemas.length
    ? "    validation: {\n" + schemas.join("\n") + "\n    },\n"
    : "";
}
export function generate(resources, app) {
  const active = resources.filter((r) => r.include);
  if (!active.length) throw Error("Include at least one resource.");
  if (
    !app.port ||
    app.port < 1 ||
    app.port > 65535 ||
    !Number.isInteger(app.port)
  )
    throw Error("Choose a port between 1 and 65535.");
  const drizzle = app.provider === "Drizzle";
  const imports = [
    'import { Elysia } from "elysia";',
    'import { rack } from "elysia-rack";',
  ];
  if (app.panel)
    imports.push('import { reactPlugin } from "elysia-rack/react";');
  if (drizzle) {
    const sqlite = app.database === "SQLite";
    imports.push(
      'import * as schema from "./schema";',
      sqlite
        ? 'import { Database } from "bun:sqlite";'
        : 'import postgres from "postgres";',
      sqlite
        ? 'import { drizzle } from "drizzle-orm/bun-sqlite";'
        : 'import { drizzle } from "drizzle-orm/postgres-js";',
      "",
      sqlite
        ? "// DATABASE_URL=./studio.db"
        : "// Set DATABASE_URL to a PostgreSQL connection URL.",
      "const url = process.env.DATABASE_URL;",
      'if (!url) throw new Error("Set DATABASE_URL in .env");',
      ...(sqlite
        ? [
            "const client = new Database(url);",
            'client.exec("PRAGMA foreign_keys = ON");',
          ]
        : ["const client = postgres(url);"]),
      "export const db = drizzle(client);",
    );
  } else {
    imports.push(
      'import { PrismaClient } from "@prisma/client";',
      "",
      "// Set DATABASE_URL for " +
        app.database +
        " and run bunx prisma generate with Prisma 6.",
      "export const prisma = new PrismaClient();",
    );
  }
  const paths = new Set();
  const calls = active.map((r) => {
    const { settings, query, actions } = r.config;
    if (!r.path?.startsWith("/") || paths.has(r.path))
      throw Error(r.name + " needs a unique route starting with /.");
    paths.add(r.path);
    if (!r.binding || !settings.primaryKey)
      throw Error(r.name + " needs a model and a single primary key.");
    if (settings.softDelete && !settings.deletedAtField)
      throw Error("Choose a deletion timestamp for " + r.name);
    if (query.pagination.default > query.pagination.max)
      throw Error("Page size exceeds maximum for " + r.name);
    if (
      query.defaultSort.field &&
      !query.sortable.includes(query.defaultSort.field)
    )
      throw Error("Enable sorting for " + query.defaultSort.field);
    if (actions.some((a) => !a.label || !a.href))
      throw Error("Complete action label and URL for " + r.name);
    for (const field of Object.values(r.config.metadata.fields)) {
      if (field.relation?.options.some((o) => !o.label || !o.value))
        throw Error("Complete each option for " + r.name);
    }
    for (const n of [
      query.pagination.default,
      query.pagination.max,
      r.config.idempotency.ttl,
    ]) {
      if (n !== undefined && (!Number.isInteger(n) || n < 1))
        throw Error("Use positive integers for pagination and TTL.");
    }
    const validation = validationCode(r);
    if (validation) imports[0] = 'import { Elysia, t } from "elysia";';
    const options = clean({
      ...r.config,
      query: {
        ...query,
        defaultSort: query.defaultSort.field ? query.defaultSort : undefined,
      },
      page: app.panel ? r.config.page : { enabled: false },
    });
    // Omitting a query allowlist permits all fields in rack().
    options.query ??= {};
    for (const key of ["filterable", "searchable", "sortable"])
      options.query[key] = query[key];
    const model = drizzle
      ? "drizzle: { db, table: schema[" + quote(r.binding) + "] }"
      : "prisma: { client: prisma, model: prisma[" + quote(r.binding) + "] }";
    const body = quote(options, null, 2)
      .slice(2, -2)
      .replace(/^(\s*)"([a-zA-Z_$][\w$]*)":/gm, "$1$2:")
      .replace(/"__proto__":/g, '["__proto__"]:')
      .replace(/^/gm, "  ");
    return (
      "  .use(rack(" +
      quote(r.path) +
      ", {\n    model: { " +
      model +
      " },\n" +
      validation +
      body +
      "\n  }))"
    );
  });
  return [
    ...imports,
    "",
    "// Configure authentication and permissions before exposing these routes.",
    "export const app = new Elysia()",
    ...(app.panel ? ["  .use(reactPlugin())"] : []),
    ...calls,
    "  .listen(" + app.port + ");",
    "",
  ].join("\n");
}
