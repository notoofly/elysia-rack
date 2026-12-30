import { test } from "node:test";
import assert from "node:assert/strict";
import { parse, generate, defaults } from "../site/studio/model.js";

const dbml = `Table users {
  uid int [pk]
  name varchar(255)
}
Table posts {
  id int [pk]
  author int [ref: > users.uid]
}`;
test("imports keys and references and emits explicit query restrictions", () => {
  const { resources, links } = parse(dbml);
  assert.equal(resources[0].config.settings.primaryKey, "uid");
  assert.equal(links.length, 1);
  assert.deepEqual(links[0].map((e) => e.field).sort(), ["author", "uid"]);
  resources[0].config.query.sortable = [];
  resources[0].config.operations.delete = false;
  const code = generate(resources, defaults);
  assert.equal(code.match(/\.use\(rack\(/g).length, 2);
  assert.match(code, /sortable: \[\]/);
  assert.match(code, /filterable: \[\]/);
  assert.match(code, /delete: false/);
  assert.match(code, /schema\["posts"\]/);
});
test("uses Prisma bindings, escapes labels and generates static validation", () => {
  const { resources } = parse(dbml);
  const [r, other] = resources;
  other.include = false;
  r.binding = "user";
  r.config.metadata.label = 'A "quote"';
  r.validation.params = { key: { type: "Numeric" } };
  const code = generate(resources, {
    ...defaults,
    provider: "Prisma",
    panel: false,
  });
  assert.ok(code.includes(JSON.stringify(r.config.metadata.label)));
  assert.match(code, /prisma\["user"\]/);
  assert.match(code, /\["uid"\]: t.Numeric\(\)/);
  assert.doesNotMatch(code, /posts|reactPlugin/);
});
test("rejects malformed schemas and incomplete configurations", () => {
  assert.throws(() => parse("Table {"));
  assert.throws(() => parse(""));
  const { resources } = parse(dbml);
  resources[1].path = resources[0].path;
  assert.throws(() => generate(resources, defaults), /unique route/);
  resources[1].include = false;
  resources[0].config.settings.softDelete = true;
  assert.throws(() => generate(resources, defaults), /timestamp/);
});

import {
  editDiagram,
  retainSettings,
  relatedRefs,
} from "../site/studio/diagram.js";

test("diagram edits retain rack overrides and update inline references", () => {
  const original = parse(dbml);
  const r = original.resources[0];
  r.x = 504;
  r.path = "/members";
  r.config.operations.create = false;
  r.config.metadata.fields.uid = { label: "User key" };
  r.validation.update = { uid: { type: "Integer" } };
  const table = original.tables[0];
  const edit = {
    table,
    column: table.fields[0],
    type: "bigint",
    name: "user_id",
  };
  const { schema, source } = editDiagram(original, dbml, edit);
  retainSettings(schema, original, edit);
  assert.ok(source.includes('users."user_id"'));
  const updated = schema.resources[0];
  assert.equal(updated.x, 504);
  assert.equal(updated.path, "/members");
  assert.equal(updated.config.settings.primaryKey, "user_id");
  assert.equal(updated.config.operations.create, false);
  assert.equal(updated.config.metadata.fields.user_id.label, "User key");
  assert.equal(updated.validation.update.user_id.type, "Integer");
  assert.ok(!generate(schema.resources, defaults).includes('"uid"'));
});

test("remove an inline relation without losing other column attributes", () => {
  const source = dbml.replace("[ref:", "[not null, ref:");
  const original = parse(source);
  const table = original.tables[1],
    column = table.fields[1];
  const edit = {
    table,
    column,
    name: column.name,
    type: "int",
    unlink: relatedRefs(original, table, column),
  };
  const result = editDiagram(original, source, edit);
  assert.equal(result.schema.links.length, 0);
  assert.ok(result.source.includes("[not null]"));
});

test("create tables and columns, add a reference, and reject unsafe deletion", () => {
  const first = editDiagram({}, "", { name: "teams" });
  const table = first.schema.tables[0];
  const result = editDiagram(first.schema, first.source, {
    table,
    name: "parent",
    type: "integer",
    target: { table, column: table.fields[0] },
  });
  assert.equal(result.schema.links.length, 1);
  const updated = result.schema.tables[0];
  assert.throws(
    () =>
      editDiagram(result.schema, result.source, {
        table: updated,
        column: updated.fields[0],
        remove: true,
      }),
    /referenced/,
  );
});

import { project, databases } from "../site/studio/project.js";

for (const [provider, choices] of Object.entries(databases)) {
  for (const database of choices)
    test(
      provider + " exports a matching schema and index for " + database,
      () => {
        const diagram = parse(dbml);
        diagram.resources[0].include = false;
        const { schema, index, schemaName } = project(diagram, {
          ...defaults,
          provider,
          database,
        });
        assert.ok(index.includes('rack("/posts"'));
        assert.ok(!index.includes('rack("/users"'));
        assert.ok(!index.includes('from "./db"'));
        assert.ok(schema.includes("users"));
        if (provider === "Prisma") {
          assert.equal(schemaName, "schema.prisma");
          assert.ok(
            schema.includes('provider = "' + database.toLowerCase() + '"'),
          );
          assert.ok(schema.includes("fields: [author], references: [uid]"));
          assert.ok(index.includes("new PrismaClient()"));
        } else {
          assert.equal(schemaName, "schema.ts");
          assert.ok(
            schema.includes(database === "SQLite" ? "sqliteTable" : "pgTable"),
          );
          assert.ok(schema.includes("foreignKey("));
          assert.ok(
            index.includes(
              database === "SQLite" ? "bun:sqlite" : "postgres-js",
            ),
          );
          assert.ok(index.includes('from "./schema"'));
        }
      },
    );
}
test("exports updated constraints and defaults with the diagram", () => {
  const diagram = parse(
    "Table notes {\n id integer [pk, increment]\n title varchar(50) [not null, unique, default: 'new']\n}",
  );
  const { schema } = project(diagram, defaults);
  assert.match(schema, /serial\("id"\).primaryKey/);
  assert.ok(schema.includes("length: 50"));
  assert.ok(schema.includes('.notNull().unique().default("new")'));
  assert.throws(
    () => project(diagram, { ...defaults, database: "MySQL" }),
    /compatible database/,
  );
});
