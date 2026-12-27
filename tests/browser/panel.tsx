// Optional integration check. Run with a local Firefox and Bun.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import Panel from "../../src/react/page/Panel.tsx";

const bundle = await Bun.build({
  entrypoints: ["src/react/page/client/panel.ts", "tests/browser/checks.ts"],
  target: "browser",
});
if (!bundle.success) throw new AggregateError(bundle.logs, "Panel bundle failed");
const scripts = new Map(bundle.outputs.map((file) => [file.path.split("/").pop(), file]));
const page = renderToStaticMarkup(await Panel({
  operations: { delete: false },
  fields: [
    { name: "id", kind: "text", primary: true, nullable: false, autoIncrement: false },
    { name: "name", kind: "text", primary: false, nullable: false, autoIncrement: false },
  ],
  query: { searchable: ["name"] },
  actions: [{ label: "Copy & edit", href: "/copy/:id", method: "POST", confirm: "Copy & edit?" }],
  queryUrl: "/records/data",
  softDelete: true,
}));
const row = { id: 'A&B<"42">', name: "Research & Development <R&D>" };
const result = Promise.withResolvers<string>();
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(req) {
    const { pathname } = new URL(req.url);
    if (pathname === "/") {
      return new Response(`<!doctype html><meta charset="utf-8">${page}<script type="module" src="/checks.js"></script>`, {
        headers: { "Content-Type": "text/html" },
      });
    }
    if (pathname === "/__rack/panel-app.js" || pathname === "/checks.js") {
      return new Response(scripts.get(pathname === "/checks.js" ? "checks.js" : "panel.js"), {
        headers: { "Content-Type": "text/javascript" },
      });
    }
    if (req.method === "QUERY" && pathname === "/records/data") {
      return Response.json({ data: [row], total: 1, query: { page: 1, limit: 20 } });
    }
    if (req.method === "QUERY" && pathname === "/records/data/" + encodeURIComponent(row.id)) {
      return Response.json({ data: row });
    }
    if (req.method === "POST" && pathname === "/result") {
      result.resolve(await req.text());
      return new Response(null, { status: 204 });
    }
    return new Response(null, { status: 404 });
  },
});

const profile = await mkdtemp(join(tmpdir(), "rack-firefox-"));
try {
  const browser = Bun.spawn([
    process.env.FIREFOX_BIN ?? "firefox", "--headless", "--no-remote",
    "--profile", profile, server.url.href,
  ], { stderr: "inherit" });
  const timeout = setTimeout(() => result.resolve("Firefox timed out"), 20000);
  try {
    const message = await Promise.race([
      result.promise,
      browser.exited.then((code) => "Firefox exited with code " + code),
    ]);
    if (message !== "OK") throw new Error(message);
    console.log("Firefox panel check passed");
  } finally {
    clearTimeout(timeout);
    browser.kill();
    await browser.exited;
  }
} finally {
  server.stop(true);
  await rm(profile, { recursive: true, force: true });
}
