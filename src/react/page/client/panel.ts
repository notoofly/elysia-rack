// Browser-only bundle for the interactive panel: live QUERY, selection,
// and actions (create/edit/delete/bulk/detail/restore). Without JS, links
// and forms keep working through plain GET navigation.

import { isJsonRecord, parseJson, type Cell, type JsonValue, type RowData } from "../../../rack/json.ts";
import { href, pageRange, pageWindow } from "../components/href.ts";
import { collectFormBody, fillForm } from "../components/panelForm.ts";
import {
  coerceFieldValue,
  displayValue,
  isNumericField,
  type PanelField,
} from "../components/panelFields.ts";

interface ListQuery {
  page?: number;
  limit?: number;
  includeDeleted?: boolean;
  sort?: { field?: string; direction?: string };
}

interface ListResponse {
  data: RowData[];
  total: number;
  query?: ListQuery;
}

const FIELD_KINDS = new Set<string>([
  "text",
  "integer",
  "number",
  "boolean",
  "date",
  "enum",
  "json",
]);

/** Server-serialized `PanelField[]` from the table's data attribute. */
function isPanelFieldList(value: unknown): value is PanelField[] {
  return (
    Array.isArray(value) &&
    value.every(
      (entry): entry is PanelField =>
        isJsonRecord(entry) &&
        typeof entry["name"] === "string" &&
        typeof entry["kind"] === "string" &&
        FIELD_KINDS.has(entry["kind"]),
    )
  );
}

/** Server-serialized `CustomAction[]` from the table's data attribute. */
function isCustomActionList(value: unknown): value is CustomAction[] {
  return (
    Array.isArray(value) &&
    value.every(
      (entry): entry is CustomAction =>
        isJsonRecord(entry) &&
        typeof entry["label"] === "string" &&
        typeof entry["href"] === "string",
    )
  );
}

function isListResponse(value: unknown): value is ListResponse {
  return (
    isJsonRecord(value) &&
    Array.isArray(value["data"]) &&
    value["data"].every(isJsonRecord) &&
    typeof value["total"] === "number"
  );
}

interface CustomAction {
  label: string;
  href: string;
  method?: string;
  confirm?: string;
}

interface TableConfig {
  fields: PanelField[];
  byName: Map<string, PanelField>;
  actions: CustomAction[];
  pk: string;
  selectable: boolean;
  editable: boolean;
  deletable: boolean;
  viewable: boolean;
  softDelete: boolean;
  restorable: boolean;
  deletedAt: string;
}

function debounce<T extends (...args: never[]) => void>(
  fn: T,
  wait: number,
): (...args: Parameters<T>) => void {
  let id: ReturnType<typeof setTimeout> | undefined;
  return (...args: Parameters<T>) => {
    clearTimeout(id);
    id = setTimeout(() => fn(...args), wait);
  };
}

function esc(value: Cell): string {
  return String(value ?? "")
    .split("&")
    .join("&amp;")
    .split("<")
    .join("&lt;")
    .split(">")
    .join("&gt;")
    .split('"')
    .join("&quot;");
}

function safeHref(raw: string): string {
  const value = String(raw ?? "").trim();
  if (!value) return "#";
  try {
    const url = new URL(value, window.location.origin);
    if (url.protocol === "http:" || url.protocol === "https:") {
      return url.href;
    }
  } catch {
    return "#";
  }
  return "#";
}

function toParams(sp: URLSearchParams): Record<string, string> {
  const out: Record<string, string> = {};
  sp.forEach((v, k) => {
    out[k] = v;
  });
  return out;
}

function baseUrl(root: Element): string {
  const q: string = root.getAttribute("data-query-url") || "";
  return q.slice(-5) === "/data" ? q.slice(0, -5) : q || "?";
}

function uid(): string {
  try {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  } catch {
    // ignore, use the fallback below
  }
  return `k-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`;
}

function setErr(form: HTMLFormElement, msg: string): void {
  const el = form.querySelector("[data-form-error]");
  if (el) el.textContent = msg;
}

function setBusy(el: HTMLButtonElement | null, busy: boolean): void {
  if (!el) return;
  el.disabled = busy;
  if (busy) el.setAttribute("aria-busy", "true");
  else el.removeAttribute("aria-busy");
}

function toast(root: Element, message: string, error = false): void {
  const box = root.querySelector("[data-rack-toasts]");
  if (!box) return;
  const el = document.createElement("div");
  el.className = error
    ? "bg-destructive text-destructive-foreground pointer-events-auto rounded-md px-3.5 py-2 text-sm shadow-lg"
    : "bg-card text-card-foreground border-border pointer-events-auto rounded-md border px-3.5 py-2 text-sm shadow-lg";
  el.textContent = message;
  box.appendChild(el);
  window.setTimeout(() => el.remove(), 4000);
}

function cleanErrorText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function formatValidationError(value: unknown, depth = 0): string | undefined {
  if (depth > 3 || !isJsonRecord(value)) return undefined;
  if (value["type"] === "validation") {
    const propRaw = typeof value["property"] === "string" ? value["property"] : "";
    const prop = propRaw.replace(/^\//, "").replace(/\//g, ".").trim();
    const msg =
      messageFromUnknown(value["summary"], depth + 1) ??
      messageFromUnknown(value["message"], depth + 1) ??
      messageFromUnknown(value["error"], depth + 1);
    if (msg) return prop ? `${prop}: ${msg}` : msg;
  }
  if (Array.isArray(value["errors"])) {
    for (const item of value["errors"] as unknown[]) {
      const msg = formatValidationError(item, depth + 1);
      if (msg) return msg;
    }
  }
  return undefined;
}

function messageFromUnknown(value: unknown, depth = 0): string | undefined {
  if (depth > 3 || value == null) return undefined;
  if (typeof value === "string") {
    const text = cleanErrorText(value);
    return text || undefined;
  }
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    for (const item of value) {
      const msg = messageFromUnknown(item, depth + 1);
      if (msg) return msg;
    }
    return undefined;
  }
  if (isJsonRecord(value)) {
    const validation = formatValidationError(value, depth + 1);
    if (validation) return validation;
    for (const key of ["message", "error", "detail", "description", "msg", "reason", "summary"]) {
      const msg = messageFromUnknown(value[key], depth + 1);
      if (msg) return msg;
    }
    return messageFromUnknown(value["errors"], depth + 1);
  }
  return undefined;
}

async function readErrorMessage(res: Response): Promise<string> {
  const fallback = `Request failed (${res.status})`;
  let text = "";
  try {
    text = await res.text();
  } catch {
    return fallback;
  }
  const trimmed = text.trim();
  if (!trimmed) return fallback;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    const msg = messageFromUnknown(parsed);
    if (msg) return msg.slice(0, 200);
  } catch {
    // not JSON
  }
  const firstLine = trimmed.split(/\r?\n/).map((line) => line.trim()).find(Boolean) ?? fallback;
  if (firstLine.startsWith("{") || firstLine.startsWith("[")) return fallback;
  return cleanErrorText(firstLine).slice(0, 200) || fallback;
}

function refresh(root: Element): void {
  void run(root, new URLSearchParams(window.location.search));
}

function tableOf(root: Element): HTMLTableElement | null {
  return root.querySelector("table");
}

function tableConfig(root: Element): TableConfig {
  const tbl = tableOf(root);
  const rawFields = parseJson(tbl?.getAttribute("data-rack-fields"));
  const fields = rawFields !== undefined && isPanelFieldList(rawFields) ? rawFields : [];
  const rawActions = parseJson(tbl?.getAttribute("data-rack-actions"));
  const actions = rawActions !== undefined && isCustomActionList(rawActions) ? rawActions : [];
  return {
    fields,
    byName: new Map(fields.map((f) => [f.name, f])),
    actions,
    pk: tbl?.getAttribute("data-pk") || "id",
    selectable: !!tbl?.hasAttribute("data-selectable"),
    editable: !!tbl?.hasAttribute("data-editable"),
    deletable: !!tbl?.hasAttribute("data-deletable"),
    viewable: !!tbl?.hasAttribute("data-viewable"),
    softDelete: !!tbl?.hasAttribute("data-soft-delete"),
    restorable: !!tbl?.hasAttribute("data-restorable"),
    deletedAt: tbl?.getAttribute("data-deleted-at") || "deletedAt",
  };
}

function badgeClass(value: Cell): string {
  if (typeof value !== "string")
    return "bg-badge-background text-badge-foreground";
  const text = value.toLowerCase();
  if (text === "active") return "bg-success-muted text-success-muted-foreground";
  if (text === "archived") return "bg-warning-muted text-warning-muted-foreground";
  return "bg-badge-background text-badge-foreground";
}

function actionButton(action: CustomAction, id: string): HTMLElement {
  const rawTarget = action.href.replaceAll(":id", encodeURIComponent(id));
  const target = safeHref(rawTarget);
  const cls =
    "text-link hover:text-link-hover ml-3 px-1 text-sm font-medium hover:underline";
  if (action.method) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.dataset.rackHref = target;
    btn.dataset.rackMethod = action.method;
    btn.className = cls;
    if (action.confirm) {
      btn.dataset.rackConfirm = action.confirm;
    }
    btn.textContent = action.label;
    return btn;
  }
  const a = document.createElement("a");
  a.href = target;
  a.className = cls;
  a.textContent = action.label;
  return a;
}

function actionCell(
  id: string,
  cfg: TableConfig,
  deleted: boolean,
): HTMLTableCellElement {
  const td = document.createElement("td");
  td.className =
    "border-table-border border-t px-3 py-2.5 whitespace-nowrap text-right";
  const cls =
    "text-link hover:text-link-hover px-1 text-sm font-medium hover:underline";
  if (deleted) {
    if (cfg.restorable) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.dataset.restoreId = id;
      btn.className = cls;
      btn.textContent = "Restore";
      td.appendChild(btn);
    }
  } else {
    if (cfg.viewable) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.dataset.viewId = id;
      btn.className = cls;
      btn.textContent = "View";
      td.appendChild(btn);
    }
    if (cfg.editable) {
      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.dataset.editId = id;
      editBtn.className = `text-link hover:text-link-hover${cfg.viewable ? " ml-3" : ""} px-1 text-sm font-medium hover:underline`;
      editBtn.textContent = "Edit";
      td.appendChild(editBtn);
    }
    if (cfg.deletable) {
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.dataset.deleteId = id;
      delBtn.className =
        "text-destructive ml-3 px-1 text-sm font-medium hover:underline";
      delBtn.textContent = "Delete";
      td.appendChild(delBtn);
    }
    for (const action of cfg.actions) {
      td.appendChild(actionButton(action, id));
    }
  }
  return td;
}

function numericCols(rows: RowData[], cols: string[]): Set<string> {
  const out = new Set<string>();
  if (!rows.length) return out;
  for (const col of cols) {
    if (rows.every((r) => typeof r[col] === "number" || r[col] == null)) out.add(col);
  }
  return out;
}

function paintRows(
  tbody: HTMLElement,
  cols: string[],
  rows: RowData[],
  cfg: TableConfig,
): void {
  const showActions =
    cfg.editable || cfg.deletable || cfg.viewable ||
    (cfg.softDelete && cfg.restorable) || cfg.actions.length > 0;
  const span = cols.length + (cfg.selectable ? 1 : 0) + (showActions ? 1 : 0);
  const numeric = numericCols(rows, cols);

  if (!rows.length) {
    tbody.replaceChildren();
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = span || 1;
    td.className = "text-text-muted px-4 py-10 text-center";
    td.textContent = "No records found.";
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }

  tbody.replaceChildren();
  for (const row of rows) {
    const id = row[cfg.pk] == null ? "" : String(row[cfg.pk]);
    const deleted = cfg.softDelete && row[cfg.deletedAt] != null;
    const tr = document.createElement("tr");
    tr.className = "hover:bg-table-row-hover";

    if (cfg.selectable) {
      const td = document.createElement("td");
      td.className = "border-table-border border-t px-3 py-2.5";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.dataset.selectRow = "";
      input.value = id;
      input.setAttribute("aria-label", `Select row ${id}`);
      input.className = "accent-primary size-4";
      td.appendChild(input);
      tr.appendChild(td);
    }

    for (const col of cols) {
      const field = cfg.byName.get(col);
      const align = numeric.has(col) || (field && isNumericField(field))
        ? " text-right tabular-nums"
        : "";
      const td = document.createElement("td");
      td.className = `border-table-border border-t px-3 py-2.5${align}`;
      const value = row[col];
      const badge = field?.format === "badge" || field?.name === "status";
      if (value === null || value === undefined) {
        td.textContent = "";
      } else if (badge) {
        const span = document.createElement("span");
        span.className = `rounded-sm px-1.5 py-0.5 text-xs font-medium ${badgeClass(value)}`;
        span.textContent = displayValue(field, value);
        td.appendChild(span);
      } else {
        td.textContent = displayValue(field, value);
      }
      tr.appendChild(td);
    }

    if (showActions) {
      tr.appendChild(actionCell(id, cfg, Boolean(deleted)));
    }

    tbody.appendChild(tr);
  }
}

function paintPages(
  box: HTMLElement,
  params: Record<string, string>,
  page: number,
  totalPages: number,
): void {
  const linkCls =
    "border-border rounded-md border px-2.5 py-1 text-xs hover:bg-navigation-hover";
  const offCls =
    "border-border text-text-disabled rounded-md border px-2.5 py-1 text-xs";
  let html =
    page > 1
      ? `<a class="${linkCls}" data-qlink href="${esc(href(params, { page: page - 1 }))}">Previous</a>`
      : `<span class="${offCls}">Previous</span>`;
  for (const p of pageWindow(page, totalPages)) {
    if (p === "…") html += `<span class="text-text-muted px-1">…</span>`;
    else if (p === page)
      html += `<span class="bg-primary text-primary-foreground rounded-md px-2.5 py-1 text-xs font-medium">${p}</span>`;
    else
      html += `<a class="${linkCls}" data-qlink href="${esc(href(params, { page: p }))}">${p}</a>`;
  }
  html +=
    page < totalPages
      ? `<a class="${linkCls}" data-qlink href="${esc(href(params, { page: page + 1 }))}">Next</a>`
      : `<span class="${offCls}">Next</span>`;
  box.innerHTML = html;
}

function paint(root: Element, json: ListResponse, sp: URLSearchParams): void {
  const params = toParams(sp);
  // With no initial rows or schema, let the server infer the visible fields
  // and apply its field configuration once records become available.
  if (json.data.length && tableOf(root)?.hasAttribute("data-needs-fields")) {
    window.location.assign(href(params));
    return;
  }
  const cols: string[] = [];
  root.querySelectorAll("thead th[data-col]").forEach((th) => {
    cols.push(th.getAttribute("data-col") ?? "");
  });
  const q = json.query ?? {};
  const page = q.page ?? 1;
  const limit = q.limit ?? 20;
  const total = json.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const cfg = tableConfig(root);
  const tbody = root.querySelector<HTMLElement>("[data-panel-rows]");
  if (tbody) paintRows(tbody, cols, json.data ?? [], cfg);
  const count = root.querySelector("[data-panel-count]");
  if (count) count.textContent = pageRange(page, limit, total);
  const totalEl = root.querySelector("[data-panel-total]");
  if (totalEl) totalEl.textContent = `${total} record${total === 1 ? "" : "s"}`;
  const box = root.querySelector<HTMLElement>("[data-panel-pages]");
  if (box) paintPages(box, params, page, totalPages);

  const showDeleted = q.includeDeleted ?? (params.includeDeleted === "true" || params.includeDeleted === "1");
  root.querySelectorAll<HTMLAnchorElement>("a[data-deleted-toggle]").forEach((a) => {
    a.textContent = showDeleted ? "Hide deleted" : "Show deleted";
    a.setAttribute(
      "href",
      href(params, {
        includeDeleted: showDeleted ? undefined : "true",
        page: 1,
      }),
    );
    const form = a.closest("form");
    if (!form) return;
    const hidden = form.querySelector<HTMLInputElement>("input[name='includeDeleted']");
    if (showDeleted && !hidden) {
      const input = document.createElement("input");
      input.type = "hidden";
      input.name = "includeDeleted";
      input.value = "true";
      form.append(input);
    } else if (!showDeleted && hidden) {
      hidden.remove();
    }
  });

  const sort = q.sort ?? {};
  root.querySelectorAll("a[data-sort-link]").forEach((a) => {
    const col = a.getAttribute("data-sort-link");
    const active = sort.field === col;
    const order = active && sort.direction === "asc" ? "desc" : "asc";
    a.setAttribute("href", href(params, { sort: col ?? "", order }));
    const ind = a.querySelector("[data-sort-ind]");
    if (ind) ind.textContent = active ? (sort.direction === "asc" ? " ▲" : " ▼") : "";
  });
  try {
    window.history.replaceState(null, "", href(params, {}));
  } catch {
    // ignore
  }
  syncBulk(root);
}

async function run(root: Element, sp: URLSearchParams): Promise<void> {
  const base = root.getAttribute("data-query-url") || "";
  const search = sp.toString();
  const res = await fetch(base + (search ? `?${search}` : ""), {
    method: "QUERY",
    headers: { Accept: "application/json" },
  });
  if (!res.ok) return;
  const json: JsonValue = await res.json();
  if (!isListResponse(json)) return;
  paint(root, json, sp);
}

function formQuery(form: HTMLFormElement): URLSearchParams {
  const clean = new URLSearchParams();
  for (const el of formElements(form)) {
    if (!el.name || el.disabled) continue;
    if (
      el instanceof HTMLInputElement &&
      (el.type === "checkbox" || el.type === "radio") &&
      !el.checked
    )
      continue;
    if (el.value === "") continue;
    clean.append(el.name, el.value);
  }
  return clean;
}

type FormControlLike =
  | HTMLInputElement
  | HTMLSelectElement
  | HTMLTextAreaElement;

function formElements(form: HTMLFormElement): FormControlLike[] {
  return Array.from(form.elements).filter(
    (el): el is FormControlLike =>
      el instanceof HTMLInputElement ||
      el instanceof HTMLSelectElement ||
      el instanceof HTMLTextAreaElement,
  );
}

function selectedIds(root: Element): string[] {
  const ids: string[] = [];
  root.querySelectorAll<HTMLInputElement>("[data-select-row]:checked").forEach(
    (c) => {
      ids.push(c.value);
    },
  );
  return ids;
}

function syncBulk(root: Element): void {
  const ids = selectedIds(root);
  const bar = root.querySelector<HTMLElement>("[data-bulk-bar]");
  if (bar) bar.style.display = ids.length ? "" : "none";
  const count = root.querySelector("[data-bulk-count]");
  if (count) count.textContent = `${ids.length} selected`;
  const boxes = root.querySelectorAll("[data-select-row]");
  const all = root.querySelector<HTMLInputElement>("[data-select-all]");
  if (all) all.checked = boxes.length > 0 && ids.length === boxes.length;
}

async function createRecord(root: Element, form: HTMLFormElement): Promise<void> {
  setErr(form, "");
  const submit = form.querySelector<HTMLButtonElement>('[type="submit"]');
  setBusy(submit, true);
  try {
    const raw = form.querySelector<HTMLTextAreaElement>("[data-create-json]");
    let body: JsonValue | Record<string, JsonValue>;
    if (raw) {
      try {
        body = JSON.parse(raw.value);
      } catch {
        setErr(form, "Invalid JSON body");
        return;
      }
    } else {
      const collected = collectFormBody(form);
      if (collected.error) {
        setErr(form, collected.error);
        return;
      }
      body = collected.body ?? {};
    }
    const res = await fetch(baseUrl(root), {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": uid() },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const message = await readErrorMessage(res);
      setErr(form, message);
      toast(root, message, true);
      return;
    }
    const dlg = form.closest("dialog");
    form.reset();
    if (dlg) dlg.close();
    toast(root, "Record created");
    refresh(root);
  } finally {
    setBusy(submit, false);
  }
}

async function updateRecord(root: Element, form: HTMLFormElement): Promise<void> {
  setErr(form, "");
  const id = form.dataset?.id || "";
  if (!id) {
    setErr(form, "Missing record id");
    return;
  }
  const submit = form.querySelector<HTMLButtonElement>('[type="submit"]');
  setBusy(submit, true);
  try {
    const collected = collectFormBody(form);
    if (collected.error) {
      setErr(form, collected.error);
      return;
    }
    const res = await fetch(`${baseUrl(root)}/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(collected.body),
    });
    if (!res.ok) {
      const message = await readErrorMessage(res);
      setErr(form, message);
      toast(root, message, true);
      return;
    }
    const dlg = form.closest("dialog");
    if (dlg) dlg.close();
    toast(root, "Record saved");
    refresh(root);
  } finally {
    setBusy(submit, false);
  }
}

async function openEdit(root: Element, id: string): Promise<void> {
  const res = await fetch(`${baseUrl(root)}/data/${encodeURIComponent(id)}`, {
    method: "QUERY",
    headers: { Accept: "application/json" },
  });
  if (!res.ok) {
    toast(root, `Could not load record ${id}`, true);
    return;
  }
  const json: JsonValue = await res.json();
  const row: RowData = isJsonRecord(json) && isJsonRecord(json["data"]) ? json["data"] : {};
  const dlg = document.getElementById("rack-edit");
  if (!(dlg instanceof HTMLDialogElement)) return;
  const form = dlg.querySelector<HTMLFormElement>("[data-edit-form]");
  if (!form) return;
  form.dataset.id = id;
  const label = dlg.querySelector("[data-edit-id-label]");
  if (label) label.textContent = `#${id}`;
  fillForm(form, row);
  setErr(form, "");
  dlg.showModal?.();
}

async function openDetail(root: Element, id: string): Promise<void> {
  const res = await fetch(`${baseUrl(root)}/data/${encodeURIComponent(id)}`, {
    method: "QUERY",
    headers: { Accept: "application/json" },
  });
  if (!res.ok) {
    toast(root, `Could not load record ${id}`, true);
    return;
  }
  const json: JsonValue = await res.json();
  const row: RowData = isJsonRecord(json) && isJsonRecord(json["data"]) ? json["data"] : {};
  const dlg = document.getElementById("rack-detail");
  if (!(dlg instanceof HTMLDialogElement)) return;
  const label = dlg.querySelector("[data-detail-id-label]");
  if (label) label.textContent = `#${id}`;
  const body = dlg.querySelector("[data-detail-body]");
  if (body) {
    body.replaceChildren(renderDetail(root, row));
  }
  dlg.showModal?.();
}

function renderDetail(root: Element, row: RowData): DocumentFragment {
  const cfg = tableConfig(root);
  const frag = document.createDocumentFragment();
  const visibleFields = cfg.fields.filter(
    (field) => row[field.name] !== undefined && !field.hideInTable,
  );

  if (!visibleFields.length) {
    const p = document.createElement("p");
    p.className = "text-text-muted text-sm";
    p.textContent = "No fields";
    frag.appendChild(p);
    return frag;
  }

  for (const field of visibleFields) {
    const wrapper = document.createElement("div");
    wrapper.className = "flex flex-col gap-0.5";

    const dt = document.createElement("dt");
    dt.className = "text-text-muted text-xs font-medium";
    dt.textContent = String(field.label ?? "");

    const dd = document.createElement("dd");
    dd.className = "text-foreground text-sm";
    dd.textContent = displayValue(field, row[field.name]) || "—";

    wrapper.appendChild(dt);
    wrapper.appendChild(dd);
    frag.appendChild(wrapper);
  }

  return frag;
}

async function deleteOne(root: Element, id: string): Promise<void> {
  if (!window.confirm(`Delete record ${id}?`)) return;
  const res = await fetch(`${baseUrl(root)}/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  if (res.ok) {
    toast(root, "Record deleted");
    refresh(root);
    return;
  }
  toast(root, await readErrorMessage(res), true);
}

async function restoreOne(root: Element, id: string): Promise<void> {
  const cfg = tableConfig(root);
  const res = await fetch(`${baseUrl(root)}/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ [cfg.deletedAt]: null }),
  });
  if (res.ok) {
    toast(root, "Record restored");
    refresh(root);
    return;
  }
  toast(root, await readErrorMessage(res), true);
}

async function bulkDelete(root: Element): Promise<void> {
  const ids = selectedIds(root);
  if (!ids.length) return;
  if (!window.confirm(`Delete ${ids.length} records?`)) return;
  const base = baseUrl(root);
  let failed = 0;
  for (const id of ids) {
    const res = await fetch(`${base}/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!res.ok) failed++;
  }
  if (failed > 0) toast(root, `${failed} of ${ids.length} deletes failed`, true);
  else toast(root, `${ids.length} record${ids.length === 1 ? "" : "s"} deleted`);
  refresh(root);
}

async function bulkApply(root: Element): Promise<void> {
  const field = root.querySelector<HTMLSelectElement>("[data-bulk-field]");
  const input = root.querySelector<HTMLInputElement>("[data-bulk-value]");
  const ids = selectedIds(root);
  if (!field?.value || !input || !ids.length) return;
  const cfg = tableConfig(root);
  const meta = cfg.byName.get(field.value);
  const coerced = coerceFieldValue(meta, input.value);
  if (coerced.error) {
    toast(root, coerced.error, true);
    return;
  }
  const base = baseUrl(root);
  const payload = JSON.stringify({ [field.value]: coerced.value });
  let failed = 0;
  for (const id of ids) {
    const res = await fetch(`${base}/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: payload,
    });
    if (!res.ok) failed++;
  }
  input.value = "";
  if (failed > 0) toast(root, `${failed} of ${ids.length} updates failed`, true);
  else toast(root, `${ids.length} record${ids.length === 1 ? "" : "s"} updated`);
  refresh(root);
}

async function runCustomAction(root: Element, el: Element): Promise<void> {
  const target = el.getAttribute("data-rack-href");
  if (!target) return;
  const confirmMsg = el.getAttribute("data-rack-confirm");
  if (confirmMsg && !window.confirm(confirmMsg)) return;
  const res = await fetch(target, {
    method: el.getAttribute("data-rack-method") || "GET",
  });
  if (res.ok) refresh(root);
  else toast(root, await readErrorMessage(res), true);
}

document.addEventListener("click", (e: MouseEvent) => {
  const t = e.target instanceof Element ? e.target : null;
  const root = t?.closest("[data-query-url]");
  if (!t || !root) return;
  if (!root) return;
  const closer = t.closest("[data-close]");
  if (closer) {
    closer.closest("dialog")?.close();
    return;
  }
  const custom = t.closest("[data-rack-href]");
  if (custom) {
    e.preventDefault();
    void runCustomAction(root, custom);
    return;
  }
  if (t.closest("[data-open-create]")) {
    const dlg = document.getElementById("rack-create");
    if (dlg instanceof HTMLDialogElement) {
      const cf = dlg.querySelector<HTMLFormElement>("[data-create-form]");
      if (cf) {
        cf.reset();
        setErr(cf, "");
      }
      dlg.showModal?.();
    }
    return;
  }
  const view = t.closest("[data-view-id]");
  if (view) {
    void openDetail(root, view.getAttribute("data-view-id") ?? "");
    return;
  }
  const restore = t.closest("[data-restore-id]");
  if (restore) {
    void restoreOne(root, restore.getAttribute("data-restore-id") ?? "");
    return;
  }
  const eb = t.closest("[data-edit-id]");
  if (eb) {
    void openEdit(root, eb.getAttribute("data-edit-id") ?? "");
    return;
  }
  const dbtn = t.closest("[data-delete-id]");
  if (dbtn) {
    void deleteOne(root, dbtn.getAttribute("data-delete-id") ?? "");
    return;
  }
  if (t.closest("[data-bulk-delete]")) {
    void bulkDelete(root);
    return;
  }
  if (t.closest("[data-bulk-apply]")) {
    void bulkApply(root);
    return;
  }
  if (t.closest("[data-bulk-clear]")) {
    root
      .querySelectorAll<HTMLInputElement>("[data-select-row],[data-select-all]")
      .forEach((c) => {
        c.checked = false;
      });
    syncBulk(root);
    return;
  }
  const a = t.closest("a[data-qlink]");
  if (!a) return;
  e.preventDefault();
  void run(root, new URLSearchParams((a.getAttribute("href") ?? "").replace(/^\?/, "")));
});

document.addEventListener("submit", (e: SubmitEvent) => {
  const f = e.target instanceof HTMLFormElement ? e.target : null;
  if (!f) return;
  const root = f.closest("[data-query-url]");
  if (!root) return;
  if (f.hasAttribute("data-create-form")) {
    e.preventDefault();
    void createRecord(root, f);
    return;
  }
  if (f.hasAttribute("data-edit-form")) {
    e.preventDefault();
    void updateRecord(root, f);
    return;
  }
  e.preventDefault();
  void run(root, formQuery(f));
});

// Debounce search: LIKE '%query%' without waiting for Enter
const debouncedRunForSearch = debounce((form: HTMLFormElement, root: Element) => {
  void run(root, formQuery(form));
}, 350);

document.addEventListener("input", (e: Event) => {
  const t = e.target instanceof Element ? e.target : null;
  if (!t) return;
  const isSearch =
    t.getAttribute("data-search-input") !== null ||
    t.getAttribute("name") === "search";
  if (!isSearch) return;
  const form = t.closest("form");
  const root = t.closest("[data-query-url]") ?? form?.closest("[data-query-url]");
  if (!form || !root) return;
  debouncedRunForSearch(form, root);
});

document.addEventListener("change", (e: Event) => {
  const t = e.target instanceof HTMLInputElement ? e.target : null;
  const root = t?.closest("[data-query-url]");
  if (!t || !root) return;
  if (!root) return;
  const all = t.hasAttribute("data-select-all");
  if (!all && !t.hasAttribute("data-select-row")) return;
  if (all) {
    root
      .querySelectorAll<HTMLInputElement>("[data-select-row]")
      .forEach((c) => {
        c.checked = t.checked;
      });
  }
  syncBulk(root);
});
