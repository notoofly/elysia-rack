import { generate } from "./model.js";

export const databases = {
  Drizzle: ["PostgreSQL", "SQLite"],
  Prisma: ["PostgreSQL", "SQLite", "MySQL"],
};
const q = JSON.stringify;
const actionNames = {
  cascade: "Cascade",
  "set null": "SetNull",
  "set default": "SetDefault",
  restrict: "Restrict",
  "no action": "NoAction",
};
const integer = /^(int|int2|int4|integer|smallint|serial|tinyint)$/;
const date =
  /^(date|timestamp|datetime|timestamptz|timestamp with time zone|timestamp without time zone)$/;

function columnType(field, prisma, sqlite, warnings) {
  const raw = field.type.type_name;
  const type = raw.toLowerCase().split("(")[0].trim();
  const auto = field.increment || type === "serial" || type === "bigserial";
  const length = Number(field.type.args);
  const big = /^(bigint|bigserial|int8)$/.test(type);
  if (auto && !integer.test(type) && !big)
    throw Error("Use an integer type for incrementing column " + field.name);
  let result;
  if (integer.test(type))
    result = prisma ? "Int" : !sqlite && auto ? "serial" : "integer";
  else if (big)
    result = prisma
      ? "BigInt"
      : sqlite
        ? "integer"
        : auto
          ? "bigserial"
          : "bigint";
  else if (/^(bool|boolean)$/.test(type))
    result = prisma ? "Boolean" : sqlite ? "integer" : "boolean";
  else if (date.test(type))
    result = prisma
      ? "DateTime"
      : sqlite
        ? "integer"
        : type === "date"
          ? "date"
          : "timestamp";
  else if (/^(double|double precision|float|real|float4|float8)$/.test(type))
    result = prisma ? "Float" : sqlite ? "real" : "doublePrecision";
  else if (/^(decimal|numeric|money)$/.test(type))
    result = prisma ? "Decimal" : "numeric";
  else if (/^jsonb?$/.test(type))
    result = prisma ? "Json" : sqlite ? "text" : type;
  else if (type === "uuid")
    result = prisma ? "String" : sqlite ? "text" : "uuid";
  else if (
    /^(varchar|char|character varying)$/.test(type) &&
    length > 0 &&
    !sqlite
  )
    result = prisma ? "String" : "varchar";
  else {
    if (!/^(varchar|char|text|string|character varying)$/.test(type))
      warnings.add(raw + " mapped to a string. Review the original DBML.");
    result = prisma ? "String" : "text";
  }
  const precision = field.type.args?.match(/^(\d+)\s*,\s*(\d+)$/);
  let options = "";
  if (!prisma) {
    if (result === "varchar") options = ", { length: " + length + " }";
    if (big && !sqlite) options = ', { mode: "number" }';
    if (sqlite && date.test(type)) options = ', { mode: "timestamp" }';
    if (sqlite && /^(bool|boolean)$/.test(type))
      options = ', { mode: "boolean" }';
    if (sqlite && /^jsonb?$/.test(type)) options = ', { mode: "json" }';
    if (!sqlite && result === "numeric" && precision)
      options =
        ", { precision: " + precision[1] + ", scale: " + precision[2] + " }";
    if (!sqlite && (type === "timestamptz" || type.includes("with time zone")))
      options = ", { withTimezone: true }";
  }
  return { result, type, auto, options, length, precision };
}

function defaultValue(field, prisma, sqlite, warnings) {
  const d = field.dbdefault;
  if (!d || d.type === "null") return "";
  const value = String(d.value);
  if (d.type === "expression") {
    if (/^(now\(\)|current_timestamp)$/i.test(value))
      return prisma
        ? " @default(now())"
        : sqlite
          ? ".default(sql`(unixepoch())`)"
          : ".default(sql`CURRENT_TIMESTAMP`)";
    if (
      /^(gen_random_uuid|uuid_generate_v4)\(\)$/i.test(value) &&
      field.type.type_name === "uuid"
    )
      return prisma
        ? " @default(uuid())"
        : !sqlite
          ? ".defaultRandom()"
          : (warnings.add("Provide UUIDs for " + field.name + " on SQLite."),
            "");
    warnings.add(
      "Review default expression for " + field.name + " in the original DBML.",
    );
    return "";
  }
  const literal =
    d.type === "string"
      ? q(value)
      : d.type === "boolean"
        ? String(value === "true")
        : String(Number(value));
  if (prisma) return " @default(" + literal + ")";
  if (d.type === "string") return ".default(" + literal + ")";
  return ".default(sql`" + literal + "`)";
}

function schemaCode(diagram, app, warnings) {
  const prisma = app.provider === "Prisma",
    sqlite = app.database === "SQLite";
  const { tables, resources, refs } = diagram;
  const names = resources.map((r) => r.binding);
  if (
    new Set(names).size !== names.length ||
    names.some(
      (n) => !n || !/^[a-zA-Z][a-zA-Z0-9_]*$/.test(n) || n === "__proto__",
    )
  )
    throw Error("Give each table a unique binding starting with a letter.");
  const models = names.map((n) => n[0].toUpperCase() + n.slice(1));
  if (prisma && names.some((n) => /^[A-Z]/.test(n)))
    throw Error(
      "Use a lowercase first letter for each Prisma delegate binding.",
    );
  const extras = tables.map(() => []);
  const relations = tables.map(() => []);
  const keys = tables.map((t, i) =>
    resources[i].columns.filter((c) => c.pk).map((c) => c.name),
  );
  const unique = tables.map(
    (t) => new Set(t.fields.filter((f) => f.unique).map((f) => f.name)),
  );
  const actions = ["onDelete", "onUpdate"];
  refs.forEach((ref, i) => {
    const [a, b] = ref.endpoints;
    if (a.relation === "*" && b.relation === "*")
      throw Error("Use an explicit join table for many-to-many relationships.");
    const [from, to] =
      a.relation === "*" || (b.relation === "1" && a.relation !== "1")
        ? [a, b]
        : [b, a];
    const find = (e) =>
      tables.findIndex(
        (t) => t.name === e.tableName && t.schemaName === e.schemaName,
      );
    const src = find(from),
      dst = find(to);
    if (src < 0 || dst < 0)
      throw Error("Check referenced table names in your DBML.");
    const local = from.fieldNames,
      remote = to.fieldNames;
    if (a.relation === b.relation && local.length === 1)
      unique[src].add(local[0]);
    const single =
      local.length === 1 &&
      (unique[src].has(local[0]) ||
        (keys[src].length === 1 && keys[src][0] === local[0]));
    if (prisma) {
      const optional = local.some(
        (n) =>
          !tables[src].fields.find((f) => f.name === n).not_null &&
          !keys[src].includes(n),
      );
      const options = actions
        .filter((k) => ref[k])
        .map((k) => ", " + k + ": " + actionNames[ref[k]])
        .join("");
      const id = q("rackRef" + i);
      relations[src].push(
        "  rackParent" +
          i +
          " " +
          models[dst] +
          (optional ? "?" : "") +
          " @relation(" +
          id +
          ", fields: [" +
          local.join(", ") +
          "], references: [" +
          remote.join(", ") +
          "]" +
          options +
          ")",
      );
      relations[dst].push(
        "  rackChildren" +
          i +
          " " +
          models[src] +
          (single ? "?" : "[]") +
          " @relation(" +
          id +
          ")",
      );
    } else {
      const options = actions
        .filter((k) => ref[k])
        .map((k) => "." + k + "(" + q(ref[k]) + ")")
        .join("");
      const target = src === dst ? "t" : "table" + dst;
      const cols = local.map((n) => "t[" + q(n) + "]");
      const foreign = remote.map((n) => target + "[" + q(n) + "]");
      extras[src].push(
        "d.foreignKey({ columns: [" +
          cols.join(", ") +
          "], foreignColumns: [" +
          foreign.join(", ") +
          "] })" +
          options,
      );
    }
  });
  const lines = prisma
    ? [
        "generator client {",
        '  provider = "prisma-client-js"',
        "}",
        "",
        "datasource db {",
        "  provider = " + q(app.database.toLowerCase()),
        '  url = env("DATABASE_URL")',
        "}",
      ]
    : [
        'import * as d from "drizzle-orm/' +
          (sqlite ? "sqlite" : "pg") +
          '-core";',
        'import { sql } from "drizzle-orm";',
      ];
  tables.forEach((table, i) => {
    const pk = keys[i];
    if (table.schemaName && table.schemaName !== "public")
      throw Error("Use unqualified table names for schema export.");
    if (table.checks.length || table.fields.some((f) => f.checks.length))
      warnings.add("Reapply check constraints from the original DBML.");
    if (prisma && !pk.length && !unique[i].size)
      throw Error("Prisma needs a primary or unique key on " + table.name);
    const fields = table.fields.map((f) => {
      const { result, type, auto, options, length, precision } = columnType(
        f,
        prisma,
        sqlite,
        warnings,
      );
      const primary = pk.length === 1 && pk[0] === f.name;
      const required = f.not_null || pk.includes(f.name) || auto;
      const def = auto ? "" : defaultValue(f, prisma, sqlite, warnings);
      if (sqlite && auto && !primary)
        throw Error(
          "SQLite autoincrement needs a single integer primary key on " +
            table.name,
        );
      if (prisma) {
        if (!/^[a-zA-Z]\w*$/.test(f.name))
          throw Error("Rename " + f.name + " to a valid Prisma field name.");
        let native = "";
        if (!sqlite && result === "String" && length > 0)
          native = " @db.VarChar(" + length + ")";
        if (!sqlite && result === "Decimal" && precision)
          native = " @db.Decimal(" + precision[1] + ", " + precision[2] + ")";
        if (app.database === "PostgreSQL" && type === "uuid")
          native = " @db.Uuid";
        if (!sqlite && type === "date") native = " @db.Date";
        return (
          "  " +
          f.name +
          " " +
          result +
          (required ? "" : "?") +
          (primary ? " @id" : unique[i].has(f.name) ? " @unique" : "") +
          (auto ? " @default(autoincrement())" : def) +
          native
        );
      }
      return (
        "  [" +
        q(f.name) +
        "]: d." +
        result +
        "(" +
        q(f.name) +
        options +
        ")" +
        (primary
          ? sqlite && auto
            ? ".primaryKey({ autoIncrement: true })"
            : ".primaryKey()"
          : required
            ? ".notNull()"
            : "") +
        (!primary && unique[i].has(f.name) ? ".unique()" : "") +
        def +
        ","
      );
    });
    if (pk.length > 1)
      extras[i].push(
        prisma
          ? "  @@id([" + pk.join(", ") + "])"
          : "d.primaryKey({ columns: [" +
              pk.map((n) => "t[" + q(n) + "]").join(", ") +
              "] })",
      );
    for (const [j, index] of table.indexes.entries()) {
      if (index.pk) continue;
      if (index.columns.some((c) => c.type !== "column")) {
        warnings.add("Recreate expression indexes from the original DBML.");
        continue;
      }
      const cols = index.columns.map((c) => c.value);
      const indexName = q(index.name || table.name + "_idx_" + j);
      extras[i].push(
        prisma
          ? "  @@" +
              (index.unique ? "unique" : "index") +
              "([" +
              cols.join(", ") +
              "], map: " +
              indexName +
              ")"
          : "d." +
              (index.unique ? "uniqueIndex" : "index") +
              "(" +
              indexName +
              ").on(" +
              cols.map((n) => "t[" + q(n) + "]").join(", ") +
              ")",
      );
    }
    if (prisma)
      lines.push(
        "",
        "model " + models[i] + " {",
        ...fields,
        ...relations[i],
        ...extras[i],
        "  @@map(" + q(table.name) + ")",
        "}",
      );
    else
      lines.push(
        "",
        "const table" +
          i +
          " = d." +
          (sqlite ? "sqliteTable" : "pgTable") +
          "(" +
          q(table.name) +
          ", {",
        ...fields,
        "}" +
          (extras[i].length
            ? ", (t) => [\n  " + extras[i].join(",\n  ") + "\n]"
            : "") +
          ");",
        "export { table" + i + " as " + names[i] + " };",
      );
  });
  return lines.join("\n") + "\n";
}

export function project(diagram, app) {
  if (!databases[app.provider]?.includes(app.database))
    throw Error("Choose a compatible database in App settings.");
  const warnings = new Set();
  const prisma = app.provider === "Prisma";
  const resources = diagram.resources.map((r) =>
    prisma && r.binding
      ? { ...r, binding: r.binding[0].toLowerCase() + r.binding.slice(1) }
      : r,
  );
  const index = generate(resources, app);
  const schema = schemaCode({ ...diagram, resources }, app, warnings);
  return {
    schema,
    index,
    schemaName: prisma ? "schema.prisma" : "schema.ts",
    warnings: [...warnings],
  };
}
