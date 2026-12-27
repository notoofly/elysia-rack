import { describe, expect, it } from "bun:test";
import { Elysia } from "elysia";
import { renderToReadableStream, renderToStaticMarkup } from "react-dom/server";
import { clearRacks, dashboard, rack, type Rack } from "../src/rack/index.ts";
import { reactPlugin } from "../src/react/index.ts";
import { createRenderer } from "../src/react/render.tsx";
import { ReactRack } from "../src/react/types.ts";
import Dashboard from "../src/react/page/Dashboard.tsx";
import Panel from "../src/react/page/Panel.tsx";
import { DataTable } from "../src/react/page/components/DataTable.tsx";
import { Toolbar } from "../src/react/page/components/Toolbar.tsx";

function Hello({ name }: { name: string }) {
  return <main>{`Hello ${name}`}</main>;
}

async function streamText(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let out = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    out += decoder.decode(value);
  }
  return out;
}

describe("createRenderer", () => {
  it("renders a component registered directly", async () => {
    const render = createRenderer({ "/hello": Hello });
    const res = await render("/hello", { name: "Ada" });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("Hello Ada");
  });

  it("injects a favicon from metadata.icon into the head", async () => {
    const render = createRenderer({ "/hello": Hello });
    const res = await render("/hello", { name: "Ada", metadata: { icon: "package" } });
    const html = await res.text();
    expect(html).toContain('rel="icon"');
    expect(html).toContain("data:image/svg+xml");
  });

  it("omits the favicon for an unknown icon name", async () => {
    const render = createRenderer({ "/hello": Hello });
    const res = await render("/hello", { name: "Ada", metadata: { icon: "definitely-not-an-icon" } });
    expect(await res.text()).not.toContain('rel="icon"');
  });

  it("renders a lazy loader", async () => {
    const render = createRenderer({
      "/lazy": ReactRack.lazyPage(() => Promise.resolve({ default: Hello })),
    });
    const res = await render("/lazy", { name: "Ada" });
    expect(await res.text()).toContain("Hello Ada");
  });
});

describe("dashboard rendering", () => {
  it("renders standalone pages with empty navigation when racks are omitted", async () => {
    clearRacks();
    const model = { drizzle: { db: {}, table: {} } } as Rack.CrudModel;
    rack("/restricted", {
      model,
      metadata: { label: "RestrictedResource" },
      authorization: { default: false },
    });

    for (const component of [Dashboard, Panel]) {
      const html = renderToStaticMarkup(await component({}));
      expect(html).not.toContain("RestrictedResource");
    }
  });

  it("does not render racks denied by authorization.list", async () => {
    clearRacks();
    const model = { drizzle: { db: {}, table: {} } } as Rack.CrudModel;
    const app = new Elysia()
      .use(reactPlugin())
      .use(dashboard())
      .use(
        rack("/visible", {
          model,
          metadata: { id: "visible", label: "VisibleLabel" },
        }),
      )
      .use(
        rack("/locked", {
          model,
          metadata: { id: "locked", label: "LockedLabel" },
          authorization: { list: false },
        }),
      );
    const res = await app.handle(new Request("http://localhost/"));
    const html = await res.text();
    expect(html).toContain("VisibleLabel");
    expect(html).not.toContain("LockedLabel");
  });
});

describe("Panel pagination", () => {
  const render = async (params: Record<string, string>) =>
    renderToStaticMarkup(await Panel({
      params,
      query: { pagination: { default: 10, max: 15 } },
      softDelete: true,
      load: async () => ({ data: [], total: 55 }),
    }));

  it("uses the same limit cap and perPage alias as the list route", async () => {
    expect(await render({ page: "2", limit: "200" })).toContain("16–30 of 55 records");
    expect(await render({ page: "3", perPage: "4" })).toContain("9–12 of 55 records");
  });

  it("normalizes invalid inputs and recognizes includeDeleted=1", async () => {
    const html = await render({ page: "1.5", limit: "Infinity", includeDeleted: "1" });
    expect(html).toContain("1–1 of 55 records");
    expect(html).toContain("Hide deleted");
  });

  it("does not reverse the range on a page beyond the last record", async () => {
    expect(await render({ page: "7" })).toContain("0 of 55 records");
  });
});

describe("Panel operation controls", () => {
  const render = async (operations: Rack.CrudOperationsOptions) =>
    renderToStaticMarkup(await Panel({
      operations,
      softDelete: true,
      load: async () => ({
        data: [{ id: 1, name: "Alice", deletedAt: null }, { id: 2, name: "Bob", deletedAt: "2026-01-01" }],
        total: 2,
      }),
    }));

  it("keeps update and restore independent of delete", async () => {
    const html = await render({ delete: false });
    expect(html).toContain('data-edit-id="1"');
    expect(html).toContain('data-restore-id="2"');
    expect(html).toContain("data-bulk-apply");
    expect(html).not.toContain("data-deletable");
    expect(html).not.toContain("data-delete-id");
    expect(html).not.toContain("data-bulk-delete");
  });

  it("keeps delete without offering PATCH when only PUT is enabled for edits", async () => {
    const html = await render({ update: false, replace: true });
    expect(html).toContain("data-deletable");
    expect(html).toContain('data-delete-id="1"');
    expect(html).toContain("data-bulk-delete");
    expect(html).not.toContain("data-editable");
    expect(html).not.toContain("data-edit-id=");
    expect(html).not.toContain("data-restore-id");
    expect(html).not.toContain("data-bulk-apply");
  });

  it("only offers edits that do not require the disabled detail route", async () => {
    const html = await render({ detail: false, delete: false });
    expect(html).not.toContain("data-edit-id=");
    expect(html).not.toContain("data-view-id=");
    expect(html).toContain("data-bulk-apply");
    expect(html).toContain('data-restore-id="2"');
  });
});

describe("DataTable custom actions", () => {
  it("renders row actions with the resolved primary key", () => {
    const html = renderToStaticMarkup(
      <DataTable
        fields={[
          {
            name: "id",
            label: "id",
            kind: "integer",
            format: "number",
            nullable: false,
            primary: true,
            autoIncrement: true,
            readOnly: false,
            hideInTable: false,
            hideInForm: true,
            order: 0,
          },
        ]}
        rows={[{ id: 7 }]}
        params={{}}
        editable={false}
        actions={[
          { label: "Duplicate", href: "/items/:id/copy" },
          { label: "Archive", href: "/items/:id", method: "POST", confirm: "Archive it?" },
        ]}
      />,
    );
    expect(html).toContain('href="/items/7/copy"');
    expect(html).toContain('data-rack-href="/items/7"');
    expect(html).toContain('data-rack-method="POST"');
    expect(html).toContain("data-rack-actions=");
  });
});

describe("DataTable detail and restore", () => {
  const fields = [
    {
      name: "id",
      label: "ID",
      kind: "integer" as const,
      format: "number" as const,
      nullable: false,
      primary: true,
      autoIncrement: true,
      readOnly: false,
      hideInTable: false,
      hideInForm: true,
      order: 0,
    },
  ];

  it("keeps known columns on an empty table and defers unknown columns to the server", () => {
    const empty = renderToStaticMarkup(
      <DataTable fields={fields} rows={[]} params={{}} sortable={["id"]} />,
    );
    expect(empty).toContain("No records found.");
    expect(empty).toContain('data-col="id"');
    expect(empty).toContain('data-sort-link="id"');
    expect(empty).not.toContain("data-needs-fields");
    const unknown = renderToStaticMarkup(<DataTable fields={[]} rows={[]} params={{}} />);
    expect(unknown).toContain("data-needs-fields");
  });

  it("renders View for rows and Restore for soft-deleted rows", () => {
    const html = renderToStaticMarkup(
      <DataTable
        fields={fields}
        rows={[{ id: 1 }, { id: 2, deletedAt: "2026-01-01" }]}
        params={{}}
        viewable
        editable
        softDelete
        restorable
        deletedAtField="deletedAt"
        primaryKey="id"
      />,
    );
    expect(html).toContain('data-view-id="1"');
    expect(html).toContain('data-restore-id="2"');
    expect(html).not.toContain('data-edit-id="2"');
  });
});

describe("Toolbar filters", () => {
  const fields = [
    {
      name: "status",
      label: "Status",
      kind: "enum" as const,
      format: "text" as const,
      nullable: true,
      primary: false,
      autoIncrement: false,
      readOnly: false,
      hideInTable: false,
      hideInForm: false,
      enumValues: ["active", "archived"],
      order: 0,
    },
  ];

  it("renders an enum select and the show-deleted toggle", () => {
    const html = renderToStaticMarkup(
      <Toolbar fields={fields} filterable={["status"]} params={{}} softDelete />,
    );
    expect(html).toContain('<select name="status"');
    expect(html).toContain("Show deleted");
    expect(html).toContain("data-deleted-toggle");
    expect(html).not.toContain('name="includeDeleted"');
  });

  it("keeps includeDeleted as a hidden field and offers hide-deleted", () => {
    const html = renderToStaticMarkup(
      <Toolbar
        fields={fields}
        filterable={["status"]}
        params={{ includeDeleted: "true" }}
        softDelete
        includeDeleted
      />,
    );
    expect(html).toContain('name="includeDeleted"');
    expect(html).toContain("Hide deleted");
  });
});

describe("Panel field config and relations", () => {
  it("renders configured labels, relation selects, and format options", async () => {
    const stream = await renderToReadableStream(
      <Panel
        resource="items"
        metadata={{
          label: "Item",
          fields: {
            name: { label: "Product name" },
            categoryId: {
              label: "Category",
              relation: { options: [{ value: 1, label: "Shoes" }] },
            },
          },
        }}
        fields={[
          { name: "id", kind: "integer", primary: true, autoIncrement: true, nullable: false },
          { name: "name", kind: "text", primary: false, autoIncrement: false, nullable: false },
          { name: "categoryId", kind: "integer", primary: false, autoIncrement: false, nullable: true },
        ]}
        load={async () => ({ data: [{ id: 1, name: "shirt", categoryId: 1 }], total: 1 })}
      />,
    );
    const html = await streamText(stream);
    expect(html).toContain("Product name");
    expect(html).toContain('<select name="categoryId"');
    expect(html).toContain("Shoes");
    expect(html).toContain('data-rack-fields=');
  });
});

describe("Panel field visibility", () => {
  it("skips hidden relations and still populates explicit filter options", async () => {
    let loads = 0;
    const props = {
      metadata: {
        hiddenFields: ["owner"],
        fields: {
          owner: { relation: { load: async () => {
            loads++;
            return [{ value: 1, label: "Owner option" }];
          } } },
          code: {
            hideInTable: true,
            hideInForm: true,
            relation: { options: [{ value: 2, label: "Private code" }] },
          },
        },
      },
      load: async () => ({ data: [{ id: 3, owner: 1, code: 2 }], total: 1 }),
    };
    const hidden = renderToStaticMarkup(await Panel(props));
    expect(loads).toBe(0);
    expect(hidden).not.toContain("Owner option");
    expect(hidden).not.toContain("Private code");
    const filtered = renderToStaticMarkup(await Panel({ ...props, query: { filterable: ["owner"] } }));
    expect(loads).toBe(1);
    expect(filtered).toContain('<select name="owner"');
    expect(filtered).toContain("Owner option");
    expect(filtered).not.toContain("Private code");
  });

  it("hides metadata.hiddenFields from columns and forms", async () => {
    const stream = await renderToReadableStream(
      <Panel
        resource="items"
        metadata={{ label: "Item", hiddenFields: ["secret"] }}
        fields={[
          { name: "id", kind: "integer", primary: true, autoIncrement: false, nullable: false },
          { name: "name", kind: "text", primary: false, autoIncrement: false, nullable: true },
          { name: "secret", kind: "text", primary: false, autoIncrement: false, nullable: true },
        ]}
        load={async () => ({
          data: [{ id: 1, name: "shirt", secret: "hidden-value" }],
          total: 1,
        })}
      />,
    );
    const html = await streamText(stream);
    expect(html).toContain(">name<");
    expect(html).not.toContain('data-col="secret"');
    expect(html).not.toContain('name="secret"');
  });
});

describe("reactPlugin views", () => {
  it("auto-mounts a view at its path", async () => {
    const app = new Elysia().use(
      reactPlugin({
        views: [{ path: "/hello", component: Hello, props: { name: "Ada" } }],
      }),
    );
    const res = await app.handle(new Request("http://localhost/hello"));
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("Hello Ada");
  });
});
