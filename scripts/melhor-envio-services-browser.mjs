import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { build, stop } from "esbuild";
import postcss from "postcss";
import tailwind from "tailwindcss";
const root = process.cwd();
const bundle = await build({ stdin: { loader: "tsx", resolveDir: root, contents: `import React from 'react';import{createRoot}from'react-dom/client';import{MelhorEnvioIntegrationPanel}from'./src/components/settings/MelhorEnvioIntegrationPanel';createRoot(document.getElementById('root')).render(<main className="mx-auto max-w-6xl p-4"><h1 className="mb-5 text-xl font-semibold">Configurações · Melhor Envio</h1><MelhorEnvioIntegrationPanel/></main>);` }, bundle: true, write: false, outfile: "app.js", format: "iife", jsx: "automatic", loader: { ".module.css": "local-css" }, alias: { "@": resolve(root, "src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [{ name: "next-link", setup(builder) {
  builder.onResolve({ filter: /^next\/link$/ }, args => ({ path: args.path, namespace: "stub" }));
  builder.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ loader: "js", resolveDir: root, contents: "import React from'react';export default({children,...props})=>React.createElement('a',props,children);" }));
} }] }); stop();
const utility = await postcss([tailwind({ content: ["./src/components/settings/**/*.tsx", "./src/components/shipping/**/*.tsx", { raw: "mx-auto max-w-6xl p-4 mb-5 text-xl font-semibold" }] })]).process("@tailwind base;@tailwind components;@tailwind utilities;", { from: undefined });
const assets = new Map(bundle.outputFiles.map(file => [`/${file.path.split("/").at(-1)}`, file.contents]));
const services = [{ id: "1", name: "PAC", company: "Correios" }, { id: "2", name: "SEDEX", company: "Correios" }, { id: "17", name: "Mini", company: "Correios" }, { id: "3", name: ".Package", company: "Jadlog" }];
let selected = [], writes = 0;
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  if (path === "/reset") { selected = []; return res.end("ok"); }
  if (path.startsWith("/api/")) {
    res.setHeader("content-type", "application/json");
    if (path.endsWith("/services")) {
      if (req.method === "POST") { let body = ""; for await (const chunk of req) body += chunk; selected = JSON.parse(body).services; writes++; }
      return res.end(JSON.stringify({ ok: true, services, selectedServiceIds: selected }));
    }
    if (path.endsWith("/health")) return res.end(JSON.stringify({ ok: true, health: { configured: true, canManage: true, enabled: true, state: "connected", emailAlerts: false, history: [] } }));
    return res.end(JSON.stringify({ ok: true, integration: { configured: true, authorized: true, connected: true, environment: "production", redirectUri: "https://app.test/api/melhor-envio/oauth/callback", clientIdTail: "123456" } }));
  }
  if (path === "/utilities.css") { res.setHeader("content-type", "text/css"); return res.end(utility.css); }
  if (assets.has(path)) { res.setHeader("content-type", "text/javascript"); return res.end(assets.get(path)); }
  res.setHeader("content-type", "text/html; charset=utf-8"); res.end('<!doctype html><html lang="pt-BR"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/utilities.css"><style>body{background:#09090b;color:#f4f4f5;font-family:system-ui}input:not([type=checkbox]),select{background:#18181b;color:#f4f4f5}</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>');
});
await new Promise((done, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", done); });
const base = `http://127.0.0.1:${server.address().port}`;
const require = createRequire(import.meta.url), { chromium } = require(process.env.COMMERCE_PLAYWRIGHT_PATH || "playwright");
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.COMMERCE_BROWSER_EXECUTABLE || undefined, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--renderer-process-limit=1", "--js-flags=--max-old-space-size=128"] });
  const context = await browser.newContext(); await context.route("**/*", route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  const page = await context.newPage(), errors = []; page.on("pageerror", error => errors.push(error.message));
  for (const width of [1440, 390, 320]) {
    await page.request.get(`${base}/reset`); await page.setViewportSize({ width, height: 950 }); await page.goto(base, { waitUntil: "networkidle" });
    assert.equal(await page.locator('select[name="environment"]').inputValue(), "production");
    await page.getByRole("checkbox", { name: "Correios · Mini" }).uncheck();
    await page.getByRole("checkbox", { name: "Jadlog · .Package" }).uncheck();
    await page.getByRole("button", { name: "Salvar serviços", exact: true }).click();
    await page.getByRole("status").getByText(/Serviços salvos/).waitFor();
    assert.deepEqual(selected, ["1", "2"]);
    await page.reload({ waitUntil: "networkidle" });
    assert.equal(await page.getByRole("checkbox", { name: "Correios · Mini" }).isChecked(), false);
    assert.equal(await page.getByRole("checkbox", { name: "Correios · PAC" }).isChecked(), true);
    assert.equal(await page.getByRole("checkbox", { name: "Correios · SEDEX" }).isChecked(), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await page.screenshot({ path: `/tmp/melhor-envio-services-${width}.png`, fullPage: true });
    await page.getByRole("button", { name: "Desmarcar todos", exact: true }).click();
    assert.equal(await page.getByRole("button", { name: "Salvar serviços", exact: true }).isDisabled(), true);
    console.log(`Service selection, save and reload passed at ${width}px.`);
  }
  assert.equal(writes, 3); assert.deepEqual(errors, []);
} finally { await browser?.close(); await new Promise(done => server.close(done)); }
