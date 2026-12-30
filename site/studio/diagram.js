import { parse } from "./model.js";

const id = (value) => '"' + value + '"';
const tablePath = (table) =>
  [table.schemaName, table.name].filter(Boolean).map(id).join(".");
const belongs = (endpoint, table) =>
  endpoint.tableName === table.name && endpoint.schemaName === table.schemaName;
const identifier = /^(?:"[^"]+"|[\w$]+)/;
const slice = (source, item) =>
  source.slice(item.token.start.offset, item.token.end.offset);

// Keep adjacent settings intact when dropping an inline DBML attribute.
function removeAttribute(source, start, end) {
  let left = start - 1,
    right = end;
  while (left >= 0 && /\s/.test(source[left])) left--;
  while (right < source.length && /\s/.test(source[right])) right++;
  if (source[left] === "[" && source[right] === "]")
    return [left, right + 1, ""];
  if (source[left] === ",") return [left, end, ""];
  if (source[right] === ",") return [start, right + 1, ""];
  throw Error("Edit this attribute in the DBML import.");
}

export function relatedRefs(schema, table, column) {
  if (!column) return [];
  return schema.refs.filter((ref) =>
    ref.endpoints.some(
      (e) => belongs(e, table) && e.fieldNames.includes(column.name),
    ),
  );
}

// Patch only the affected DBML tokens so comments, indexes and defaults survive edits.
export function editDiagram(schema, source, edit) {
  const { table, column, name, type, remove, target, pk } = edit;
  const changes = [];
  function replace(item, text) {
    changes.push([item.token.start.offset, item.token.end.offset, text]);
  }
  if (
    !remove &&
    name !== (column ?? table)?.name &&
    !/^[A-Za-z_][\w$]*$/.test(name)
  )
    throw Error(
      "Use letters, digits and underscores. Start with a letter or underscore.",
    );
  if (!table) {
    const text =
      source + "\nTable " + id(name) + " {\n  id integer [pk, increment]\n}\n";
    return { source: text, schema: parse(text) };
  }
  for (const ref of edit.unlink ?? []) {
    const { start, end } = ref.token;
    if (
      schema.tables.some(
        (t) =>
          t.token.start.offset < start.offset &&
          t.token.end.offset > end.offset,
      )
    ) {
      changes.push(removeAttribute(source, start.offset, end.offset));
    } else replace(ref, "");
  }
  const isField = !!column || type !== undefined;
  const original = column ?? (!isField ? table : null);
  if (original && (remove || name !== original.name)) {
    for (const ref of schema.refs) {
      if (edit.unlink?.includes(ref)) continue;
      for (const endpoint of ref.endpoints) {
        if (
          !belongs(endpoint, table) ||
          (column && !endpoint.fieldNames.includes(column.name))
        )
          continue;
        const raw = slice(source, endpoint);
        // An inline reference's local endpoint is the entire column declaration.
        if (
          table.fields.some(
            (f) => f.token.start.offset === endpoint.token.start.offset,
          )
        )
          continue;
        if (remove)
          throw Error(
            "This item is referenced. Remove the relationship first.",
          );
        const match = raw.match(
          /((?:"[^"]+"|[\w$]+))\s*\.\s*("[^"]+"|[\w$]+)$/,
        );
        if (!match || endpoint.fieldNames.length !== 1)
          throw Error("Edit this composite reference in the DBML import.");
        replace(
          endpoint,
          raw.slice(0, match.index) +
            (column ? match[1] + "." + id(name) : id(name) + "." + match[2]),
        );
      }
    }
  }
  if (remove) {
    replace(original, "");
  } else if (!isField) {
    const raw = slice(source, table);
    const header = raw.match(
      /^(Table\s+(?:(?:"[^"]+"|[\w$]+)\s*\.\s*)?)("[^"]+"|[\w$]+)/i,
    );
    if (!header) throw Error("Edit this table header in the DBML import.");
    changes.push([
      table.token.start.offset + header[1].length,
      table.token.start.offset + header[0].length,
      id(name),
    ]);
  } else {
    if (!type || /[\r\n{}\[\]]/.test(type))
      throw Error("Enter a column type such as integer or varchar(255).");
    if (column) {
      const raw = slice(source, column);
      const token = raw.match(identifier)?.[0];
      const oldType = column.type.type_name;
      const start = raw.indexOf(oldType, token?.length);
      if (!token || start < 0 || column.type.schemaName)
        throw Error("Edit this custom type in the DBML import.");
      const offset = column.token.start.offset;
      const typeEnd = offset + start + oldType.length;
      changes.push([offset, typeEnd, id(name) + " " + type]);
      if (pk !== undefined && pk !== column.pk) {
        const tail = source.slice(typeEnd, column.token.end.offset);
        if (pk) {
          const bracket = tail.indexOf("[");
          if (bracket < 0) changes.push([typeEnd, typeEnd, " [pk]"]);
          else
            changes.push([
              typeEnd + bracket + 1,
              typeEnd + bracket + 1,
              "pk, ",
            ]);
        } else {
          const key = tail.match(/(?:^|\[|,)\s*(pk|primary key)\s*(?=,|\])/i);
          if (!key) throw Error("Edit this primary key in the DBML import.");
          const pos = typeEnd + key.index + key[0].indexOf(key[1]);
          changes.push(removeAttribute(source, pos, pos + key[1].length));
        }
      }
    } else {
      const end = table.fields.at(-1).token.end.offset;
      const lineEnd = source.indexOf("\n", end);
      const pos =
        lineEnd < 0 || lineEnd >= table.token.end.offset ? end : lineEnd;
      changes.push([
        pos,
        pos,
        "\n  " + id(name) + " " + type + (pk ? " [pk]" : ""),
      ]);
    }
    if (target) {
      const ref =
        "\nRef: " +
        tablePath(table) +
        "." +
        id(name) +
        " > " +
        tablePath(target.table) +
        "." +
        id(target.column.name) +
        "\n";
      changes.push([source.length, source.length, ref]);
    }
  }
  let text = source;
  for (const [start, end, value] of changes.sort((a, b) => b[0] - a[0]))
    text = text.slice(0, start) + value + text.slice(end);
  if (remove && !isField && schema.tables.length === 1)
    return { source: text, schema: null };
  return { source: text, schema: parse(text) };
}

export function retainSettings(next, previous, edit) {
  const { table, column, name, remove } = edit;
  const remaining = previous.resources.filter(
    (_, i) => !(remove && !column && previous.tables[i] === table),
  );
  next.resources.forEach((r, i) => {
    const old = remaining[i];
    if (!old) {
      if (remaining.length) r.x = Math.max(...remaining.map((t) => t.x)) + 300;
      return;
    }
    const original = previous.tables[previous.resources.indexOf(old)];
    const rename = column && original === table;
    const map = (k) =>
      rename && k === column.name ? (remove ? undefined : name) : k;
    const fields = new Set(r.columns.map((c) => c.name));
    const available = (k) => fields.has(k);
    const added = (k) => !old.columns.some((c) => map(c.name) === k);
    const config = structuredClone(old.config);
    const { metadata, query, settings } = config;
    if (metadata.id === old.name) metadata.id = r.name;
    if (metadata.label === original.name) metadata.label = next.tables[i].name;
    if (
      metadata.parent ===
        previous.resources[previous.tables.indexOf(table)]?.name &&
      table &&
      !column &&
      edit.type === undefined
    )
      metadata.parent = remove
        ? undefined
        : next.resources[previous.tables.indexOf(table)].name;
    metadata.hiddenFields = metadata.hiddenFields.map(map).filter(available);
    function remap(record) {
      const result = Object.create(null);
      for (const [k, v] of Object.entries(record))
        if (available(map(k))) result[map(k)] = v;
      return result;
    }
    metadata.fields = remap(metadata.fields);
    for (const key of ["filterable", "searchable", "sortable"]) {
      query[key] = query[key]
        .map(map)
        .filter(available)
        .concat(r.config.query[key].filter(added));
    }
    query.defaultSort.field = map(query.defaultSort.field);
    settings.primaryKey =
      original === table && (edit.pk || (column?.pk && edit.pk === false))
        ? r.config.settings.primaryKey
        : (map(settings.primaryKey) ?? r.config.settings.primaryKey);
    settings.deletedAtField = map(settings.deletedAtField);
    if (rename && remove && !settings.deletedAtField)
      settings.softDelete = false;
    const validation = structuredClone(old.validation);
    if (validation.query) Object.setPrototypeOf(validation.query, null);
    for (const op of ["create", "replace", "update"])
      if (validation[op]) validation[op] = remap(validation[op]);
    if (
      validation.query &&
      rename &&
      Object.hasOwn(validation.query, column.name)
    ) {
      const rule = validation.query[column.name];
      delete validation.query[column.name];
      if (!remove) validation.query[name] = rule;
    }
    if (old.binding !== original.name) r.binding = old.binding;
    if (old.path !== "/" + old.name.replace(/[^\w.-]/g, "-")) r.path = old.path;
    Object.assign(r, {
      config,
      validation,
      x: old.x,
      y: old.y,
      include: old.include,
    });
  });
}
