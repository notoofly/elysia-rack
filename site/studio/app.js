import { editDiagram, retainSettings, relatedRefs } from "./diagram.js";
import { project, databases } from "./project.js";
import { parse, defaults, operations, types } from "./model.js";
const $ = (s) => document.querySelector(s);
const el = (tag, text = "") =>
  Object.assign(document.createElement(tag), { textContent: text });
const paths = {
  minus: "M5 12h14",
  maximize: "M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5",
  x: "M6 6l12 12M18 6 6 18",
  download: "M12 3v12M7 10l5 5 5-5M4 21h16",
  plus: "M12 5v14M5 12h14",
  edit: "m15 5 4 4M4 16l13-13a2.83 2.83 0 0 1 4 4L8 20l-5 1Z",
  key: "M15 3a6 6 0 0 0-5.6 8L3 17.4V21h4v-3h3v-2l2-2A6 6 0 1 0 15 3ZM17 7h.01",
  code: "m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16",
  upload: "M12 15V3M7 8l5-5 5 5M4 21h16",
  settings:
    "M4 7h7m4 0h5M4 17h3m4 0h9M15 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M11 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  copy: "M9 9h12v12H9zM5 15H3V3h12v2",
};
function icon(name) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("pf-ico");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", paths[name]);
  svg.append(path);
  return svg;
}
for (const button of document.querySelectorAll("[data-icon]"))
  button.prepend(icon(button.dataset.icon));

const app = { ...defaults };
const canvas = $("#canvas"),
  form = $("#form"),
  picker = $("#picker");
let resources = [],
  links = [],
  selected,
  scale = 1,
  x = 0,
  y = 0;

for (const dialog of document.querySelectorAll("dialog")) {
  const close = el("button");
  close.append(icon("x"));
  close.className = "modal-close";
  close.setAttribute("aria-label", "Close dialog");
  dialog.prepend(close);
  close.onclick = dialog.querySelector("[data-dismiss]").onclick = () =>
    dialog.close();
  dialog.onclick = (event) => {
    if (event.target === dialog) dialog.close();
  };
}

function openImport(message = "") {
  $("#replace-warning").hidden = !resources.length;
  $("#apply").textContent = resources.length ? "Replace schema" : "Load schema";
  $("#error").textContent = message;
  $("#source").setAttribute("aria-invalid", String(!!message));
  if (!$("#input").open) $("#input").showModal();
  $("#source").focus();
}

let diagram = { tables: [], resources: [], refs: [] },
  dbml = "";
const editor = $("#diagram-edit");
function load(source) {
  let schema;
  try {
    schema = parse(source);
  } catch (error) {
    $("#source").value = source;
    openImport(error.message);
    return;
  }
  $("#input").close();
  render(schema, source, 0);
}

function render(schema, source, index, preserveView = false) {
  editor.hidden = true;
  diagram = schema ?? { tables: [], resources: [], refs: [], links: [] };
  dbml = source;
  $("#source").value = source;
  resources = diagram.resources;
  links = diagram.links;
  $("#empty").hidden = !!resources.length;
  $("#add-table").hidden = $("#load").hidden = !resources.length;
  $("#zoom").hidden = !resources.length;
  $("#code").disabled = !resources.length;
  picker.replaceChildren(
    new Option("App settings", "-1"),
    ...resources.map((r, i) => new Option(r.name, i)),
  );
  $("#nodes").replaceChildren(
    ...resources.map((r, i) => {
      const node = el("div");
      const head = el("b");
      const title = el("button", r.name);
      title.title = "Select table or drag to move";
      title.onpointerdown = (e) => dragStart(e, r);
      title.onclick = (e) => {
        if (!moved || !e.detail) inspect(r);
      };
      const edit = el("button");
      edit.append(icon("edit"));
      edit.setAttribute("aria-label", "Edit table " + r.name);
      edit.onclick = () => editItem(edit, i);
      head.append(title, edit);
      node.append(head);
      r.columns.forEach((c, j) => {
        const row = el("button");
        if (c.pk) row.prepend(icon("key"));
        row.className = "column";
        row.title = "Edit " + r.name + "." + c.name;
        row.append(el("span", c.name), el("small", c.type));
        row.onclick = () => editItem(row, i, j);
        node.append(row);
      });
      const add = el("button", "Column");
      add.prepend(icon("plus"));
      add.onclick = () => editItem(add, i, -1);
      node.append(add);
      r.node = node;
      return node;
    }),
  );
  if (resources.length) {
    if (preserveView && $("aside").hidden) {
      selected = undefined;
      draw();
    } else {
      inspect(resources[index] ?? resources.at(-1));
      if (!preserveView) fit();
    }
  } else {
    $("aside").hidden = true;
    selected = undefined;
    draw();
  }
}

function editItem(anchor, index, fieldIndex) {
  const table = diagram.tables[index];
  const field = fieldIndex !== undefined;
  const column = table?.fields[fieldIndex];
  const existing = field ? column : table;
  const name = $("#edit-name"),
    type = $("#edit-type"),
    ref = $("#edit-ref"),
    remove = $("#remove-item");
  $("#edit-title").textContent =
    (existing ? "Edit " : "Add ") + (field ? "column" : "table");
  $("#edit-error").textContent = "";
  $("#edit-help").textContent = field
    ? "Changes update the diagram and rack settings."
    : table
      ? "Renaming also updates references."
      : "New tables start with an integer id primary key.";
  name.value = existing?.name ?? "";
  type.value = column?.type.type_name ?? "integer";
  $("#type-row").hidden = $("#ref-row").hidden = !field;
  $("#pk-row").hidden =
    !field ||
    table.indexes.some((idx) => idx.pk) ||
    table.fields.some((c) => c !== column && c.pk);
  $("#edit-pk").checked = !!column?.pk;
  const unlink = $("#unlink");
  unlink.replaceChildren();
  const refs = relatedRefs(diagram, table, column);
  const checks = refs.map((link) => {
    const label = el(
      "label",
      "Remove " +
        link.endpoints
          .map((e) => e.tableName + "." + e.fieldNames.join(","))
          .join(" ↔ "),
    );
    const box = el("input");
    box.type = "checkbox";
    label.append(box);
    unlink.append(label);
    return box;
  });
  const targets = field
    ? diagram.tables.flatMap((t) =>
        t.fields
          .filter((c) => c !== column)
          .map((c) => ({ table: t, column: c })),
      )
    : [];
  ref.replaceChildren(
    new Option("None", ""),
    ...targets.map(
      (t, i) =>
        new Option(
          [t.table.schemaName, t.table.name, t.column.name]
            .filter(Boolean)
            .join("."),
          i,
        ),
    ),
  );
  remove.hidden = !existing;
  remove.textContent = "Delete";
  editor.oninput = () => {
    remove.textContent = "Delete";
    $("#edit-error").textContent = "";
  };
  const cancel = () => {
    editor.hidden = true;
    anchor.focus();
  };
  $("#cancel-edit").onclick = cancel;
  editor.onkeydown = (e) => {
    if (e.key === "Escape") cancel();
  };
  function save(deleting) {
    try {
      const edit = {
        table,
        column,
        name: name.value.trim(),
        type: field ? type.value.trim() : undefined,
        pk: $("#pk-row").hidden ? undefined : $("#edit-pk").checked,
        unlink: deleting ? [] : refs.filter((_, i) => checks[i].checked),
        target: targets[ref.value],
        remove: deleting,
      };
      const result = editDiagram(diagram, dbml, edit);
      if (result.schema) retainSettings(result.schema, diagram, edit);
      render(
        result.schema,
        result.source,
        index ?? resources.length,
        !!table && (field || !deleting),
      );
    } catch (error) {
      $("#edit-error").textContent = error.message;
      remove.textContent = "Delete";
    }
  }
  remove.onclick = () => {
    if (remove.textContent === "Confirm delete") save(true);
    else {
      remove.textContent = "Confirm delete";
      $("#edit-help").textContent =
        "This removes " + existing.name + " and its settings from the diagram.";
    }
  };
  editor.onsubmit = (e) => {
    e.preventDefault();
    save(false);
  };
  editor.hidden = false;
  const rect = anchor.getBoundingClientRect();
  editor.style.left =
    Math.max(8, Math.min(rect.right + 6, innerWidth - editor.offsetWidth - 8)) +
    "px";
  editor.style.top =
    Math.max(8, Math.min(rect.top, innerHeight - editor.offsetHeight - 8)) +
    "px";
  name.focus();
  name.select();
}
$("#add-table").onclick = $("#create").onclick = (e) =>
  editItem(e.currentTarget);
document.addEventListener("pointerdown", (e) => {
  if (!editor.contains(e.target)) editor.hidden = true;
});
function transformView() {
  $("#scale").value = Math.round(scale * 100) + "%";
  $("#world").style.transform =
    "translate(" + x + "px," + y + "px) scale(" + scale + ")";
}
function draw() {
  transformView();
  $("#count").textContent = resources.length
    ? resources.filter((r) => r.include).length +
      " / " +
      resources.length +
      " racks"
    : "";
  for (const r of resources) {
    r.node.className =
      "node" +
      (selected === r ? " selected" : "") +
      (r.include ? "" : " excluded");
    r.node.style.left = r.x + "px";
    r.node.style.top = r.y + "px";
  }
  const byName = new Map(resources.map((r) => [r.name, r]));
  $("#links").replaceChildren();
  for (const endpoints of links) {
    const [a, b] = endpoints.map((e) => {
      const r = byName.get(e.table);
      return (
        r && {
          x: r.x,
          y: r.y + 61 + 32 * r.columns.findIndex((c) => c.name === e.field),
        }
      );
    });
    if (!a || !b) continue;
    const side = a.x <= b.x ? 1 : -1;
    const start = a.x + (side === 1 ? 238 : 0),
      end = b.x + (side === 1 ? 0 : 238);
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute(
      "d",
      `M${start} ${a.y} C${start + side * 60} ${a.y} ${end - side * 60} ${b.y} ${end} ${b.y}`,
    );
    $("#links").append(path);
  }
}
function fit() {
  if (!resources.length) return;
  const left = Math.min(...resources.map((r) => r.x)),
    top = Math.min(...resources.map((r) => r.y));
  const width = Math.max(...resources.map((r) => r.x + 238)) - left,
    height = Math.max(...resources.map((r) => r.y + r.node.offsetHeight)) - top;
  const availableHeight = Math.max(80, canvas.clientHeight - 68);
  scale = Math.min(
    1,
    (canvas.clientWidth - 40) / width,
    (availableHeight - 24) / height,
  );
  x = (canvas.clientWidth - width * scale) / 2 - left * scale;
  y = (availableHeight - height * scale) / 2 - top * scale;
  transformView();
}
function zoom(
  factor,
  cx = canvas.clientWidth / 2,
  cy = canvas.clientHeight / 2,
) {
  const next = Math.max(0.05, Math.min(2, scale * factor));
  x = cx + ((x - cx) * next) / scale;
  y = cy + ((y - cy) * next) / scale;
  scale = next;
  transformView();
}
$("#fit").onclick = fit;
$("#minus").onclick = () => zoom(0.8);
$("#plus").onclick = () => zoom(1.25);
canvas.onwheel = (e) => {
  if (!resources.length) return;
  e.preventDefault();
  zoom(
    e.deltaY > 0 ? 0.9 : 1.1,
    e.clientX,
    e.clientY - canvas.getBoundingClientRect().top,
  );
};
let moved = false;
function dragStart(e, r) {
  const target = e.currentTarget;
  target.setPointerCapture(e.pointerId);
  moved = false;
  const ox = r ? r.x : x,
    oy = r ? r.y : y;
  target.onpointermove = (event) => {
    const dx = event.clientX - e.clientX,
      dy = event.clientY - e.clientY;
    if (!moved && Math.hypot(dx, dy) < 4) return;
    moved = true;
    if (r) {
      r.x = ox + dx / scale;
      r.y = oy + dy / scale;
      draw();
    } else {
      x = ox + dx;
      y = oy + dy;
      transformView();
    }
  };
  target.onlostpointercapture = () => (target.onpointermove = null);
}
canvas.onpointerdown = (e) => {
  if (resources.length && !e.target.closest("button, #zoom")) dragStart(e);
};
window.onresize = fit;

function section(title, parent = form, open = false) {
  const group = el("details");
  group.open = open;
  group.append(el("summary", title));
  parent.append(group);
  return group;
}
function control(parent, title, value, type, set) {
  const label = el("label", title);
  const input = el(Array.isArray(type) ? "select" : "input");
  if (Array.isArray(type)) {
    for (const item of type) input.add(new Option(item || "—", item));
  } else input.type = type;
  if (type === "checkbox") input.checked = !!value;
  else input.value = value ?? "";
  input.oninput = () =>
    set(
      type === "checkbox"
        ? input.checked
        : input.value === ""
          ? undefined
          : type === "number"
            ? input.valueAsNumber
            : input.value,
    );
  label.append(input);
  parent.append(label);
  return input;
}
function fields(parent, obj, defs) {
  for (const [key, type] of Object.entries(defs)) {
    const title = key
      .replace(/[A-Z]/g, (c) => " " + c.toLowerCase())
      .replace(/^./, (c) => c.toUpperCase());
    control(
      parent,
      title,
      type === "tags" ? obj[key]?.join(", ") : obj[key],
      type === "tags" ? "text" : type,
      (v) => {
        obj[key] =
          type === "tags"
            ? v
                ?.split(",")
                .map((t) => t.trim())
                .filter(Boolean)
            : v;
        if (key === "include") draw();
      },
    );
  }
}
function repeat(parent, list, title, defs) {
  function row(item) {
    const box = section(title, parent, true);
    fields(box, item, defs);
    const remove = el("button", "Remove");
    remove.onclick = () => {
      list.splice(list.indexOf(item), 1);
      box.remove();
    };
    box.append(remove);
  }
  const add = el("button", "Add " + title.toLowerCase());
  add.onclick = () => {
    const item = {};
    list.push(item);
    row(item);
  };
  parent.append(add);
  list.forEach(row);
}
function inspect(r) {
  const opening = $("aside").hidden;
  selected = r;
  $("aside").hidden = false;
  if (opening) fit();
  picker.value = resources.indexOf(r);
  form.replaceChildren();
  $("aside").scrollTop = 0;
  draw();
  const text = "text",
    bool = "checkbox",
    num = "number";
  if (!r) {
    const group = section("Elysia", form, true);
    control(group, "Provider", app.provider, Object.keys(databases), (v) => {
      app.provider = v;
      if (!databases[v].includes(app.database)) app.database = databases[v][0];
      inspect();
      $("#form select").focus();
    });
    fields(group, app, {
      database: databases[app.provider],
      port: num,
      panel: bool,
    });
    group.append(
      el(
        "p",
        app.provider === "Drizzle"
          ? "Exports schema.ts with Drizzle tables and a database client."
          : "Exports schema.prisma and index.ts for Prisma 6. Run prisma generate before starting the app.",
      ),
    );
    return;
  }
  const {
    settings,
    metadata,
    query,
    authorization,
    page,
    actions,
    idempotency,
    openapi,
  } = r.config;
  const names = ["", ...r.columns.map((c) => c.name)];
  const group = section("Resource", form, true);
  fields(group, r, { include: bool, path: text, binding: text });
  fields(group, settings, {
    primaryKey: names,
    returning: bool,
  });
  const toggle = control(
    group,
    "Soft delete",
    settings.softDelete,
    bool,
    (value) => (settings.softDelete = value),
  );
  const deletedField = control(
    group,
    "Deleted at field",
    settings.deletedAtField,
    names,
    (value) => (settings.deletedAtField = value),
  );
  const syncDeletion = () => {
    deletedField.parentElement.hidden = !settings.softDelete;
  };
  toggle.addEventListener("input", syncDeletion);
  syncDeletion();
  fields(
    section("Operations"),
    r.config.operations,
    Object.fromEntries(operations.map((k) => [k, bool])),
  );
  fields(section("Navigation"), metadata, {
    id: text,
    label: text,
    pluralLabel: text,
    group: text,
    parent: text,
    icon: text,
    order: num,
    hidden: bool,
  });
  const columns = section("Fields & query");
  for (const c of r.columns) {
    const box = section(c.name, columns);
    for (const [title, list] of Object.entries({
      Searchable: query.searchable,
      Filterable: query.filterable,
      Sortable: query.sortable,
      Hidden: metadata.hiddenFields,
    })) {
      control(box, title, list.includes(c.name), bool, (on) =>
        on ? list.push(c.name) : list.splice(list.indexOf(c.name), 1),
      );
    }
    const field = (metadata.fields[c.name] ??= { relation: { options: [] } });
    fields(box, field, {
      label: text,
      format: [
        "",
        "text",
        "number",
        "currency",
        "date",
        "datetime",
        "boolean",
        "badge",
        "json",
      ],
      currency: text,
      order: num,
      readOnly: bool,
      hideInTable: bool,
      hideInForm: bool,
    });
    repeat(box, field.relation.options, "Option", { label: text, value: text });
  }
  const validation = section("Validation");
  validation.append(
    el("p", "Select types to generate TypeBox schemas. Leave blank to skip."),
  );
  for (const op of ["create", "replace", "update", "params", "query"]) {
    const group = section(op, validation);
    const rules = (r.validation[op] ??= Object.create(null));
    for (const name of op === "params"
      ? ["Route key"]
      : op === "query"
        ? new Set([
            "search",
            "page",
            "limit",
            "sort",
            "order",
            "direction",
            "perPage",
            "includeDeleted",
            ...names.slice(1),
          ])
        : names.slice(1)) {
      const rule = (rules[name] ??= {
        optional: op === "update" || op === "query",
      });
      const box = section(name, group);
      fields(box, rule, {
        type: ["", ...types],
        optional: bool,
        nullable: bool,
      });
    }
  }
  const sorting = section("Pagination & default sort");
  fields(sorting, query.pagination, { default: num, max: num });
  fields(sorting, query.defaultSort, {
    field: names,
    direction: ["", "asc", "desc"],
  });
  const auth = section("Authorization");
  auth.append(
    el("p", "Blank allows access. Enter true, false or a permission name."),
  );
  for (const op of operations)
    control(
      auth,
      op,
      authorization[op],
      text,
      (v) =>
        (authorization[op] = v === "true" ? true : v === "false" ? false : v),
    );
  fields(section("Panel"), page, {
    enabled: bool,
    path: text,
    component: text,
  });
  fields(section("Idempotency"), idempotency, {
    enabled: bool,
    required: bool,
    header: text,
    ttl: num,
  });
  repeat(section("Actions"), actions, "Action", {
    label: text,
    href: text,
    icon: text,
    scope: ["", "row", "toolbar"],
    method: text,
    confirm: text,
  });
  const api = section("OpenAPI");
  fields(api, openapi, { tags: "tags", description: text });
  for (const op of operations)
    fields(section(op, api), (openapi.operations[op] ??= {}), {
      summary: text,
      description: text,
      deprecated: bool,
      tags: "tags",
      operationId: text,
    });
}

picker.onchange = () => inspect(resources[picker.value]);
$("#settings").onclick = () => inspect();
$("#close").onclick = () => {
  $("aside").hidden = true;
  fit();
};
$("#load").onclick = $("#start").onclick = () => {
  $("#source").value = dbml;
  openImport();
};
$("#apply").onclick = () => load($("#source").value);
$("#browse").onclick = () => $("#file").click();
$("#source").oninput = () => {
  $("#error").textContent = "";
  $("#source").removeAttribute("aria-invalid");
};

async function readFile(file, dropped = false) {
  if (!file) return;
  try {
    $("#source").value = await file.text();
  } catch {
    openImport(
      "Couldn’t read this file. Choose another file or paste the DBML.",
    );
    return;
  }
  if (dropped && !resources.length) load($("#source").value);
  else openImport();
}

$("#file").onchange = (e) => {
  readFile(e.target.files[0]);
  e.target.value = "";
};
canvas.ondragover = (e) => e.preventDefault();
canvas.ondrop = (e) => {
  e.preventDefault();
  readFile(e.dataTransfer.files[0], true);
};
$("#sample").onclick = () =>
  load(
    ($("#source").value = `Table authors {
  id integer [pk, increment]
  name varchar(120)
  email varchar(255)
}

Table posts {
  id integer [pk, increment]
  author_id integer [ref: > authors.id]
  title varchar(255)
  published boolean
  created_at timestamp
}`),
  );
const preview = $("pre");
const tabs = [$("#schema-tab"), $("#index-tab")];
let result;
function showFile(tab) {
  for (const button of tabs) {
    button.setAttribute("aria-selected", String(button === tab));
    button.tabIndex = button === tab ? 0 : -1;
  }
  preview.setAttribute("aria-labelledby", tab.id);
  preview.textContent = tab === tabs[0] ? result.schema : result.index;
  preview.scrollTop = preview.scrollLeft = 0;
  $("#copy").classList.remove("copied");
  $("#copy-label").textContent = "Copy code";
  const filename = tab.textContent.trim();
  $("#download-label").textContent = "Download " + filename;
  $("#download").onclick = () => download(filename, preview.textContent);
}
for (const tab of tabs) {
  tab.onclick = () => showFile(tab);
  tab.onkeydown = (e) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const next =
      e.key === "Home"
        ? tabs[0]
        : e.key === "End"
          ? tabs[1]
          : tabs.find((t) => t !== tab);
    showFile(next);
    next.focus();
  };
}
$("#code").onclick = () => {
  try {
    result = project(diagram, app);
    tabs[0].textContent = result.schemaName;
    $("#export-title").textContent = app.provider + " · " + app.database;
    $("#export-warning").textContent = result.warnings.join(" ");
    showFile(tabs[1]);
    $("#output").showModal();
    tabs[1].focus();
  } catch (error) {
    $("#reason").textContent = error.message;
    $("#issue").showModal();
  }
};
$("#copy").onclick = async () => {
  const content = preview.textContent;
  try {
    await navigator.clipboard.writeText(content);
    if (preview.textContent !== content) return;
    $("#copy").classList.add("copied");
    $("#copy-label").textContent = "Copied";
  } catch {
    $("#copy").classList.add("copied");
    window.getSelection().selectAllChildren(preview);
    $("#copy-label").textContent = "Press Ctrl/Cmd+C";
  }
};
$("#dbml-download").onclick = () => download("schema.dbml", dbml);
function download(filename, content, type = "text/plain") {
  const a = el("a");
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
