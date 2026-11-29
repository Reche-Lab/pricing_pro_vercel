import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { build, stop } from "esbuild";
import postcss from "postcss";
import tailwind from "tailwindcss";
const root = process.cwd();
const bundle = await build({ stdin: { loader: "tsx", resolveDir: root, contents: `import React from 'react';import {createRoot} from 'react-dom/client';import {MelhorEnvioHealthBanner,MelhorEnvioHealthPreferences} from './src/components/shipping/MelhorEnvioHealthBanner';import {MelhorEnvioReconnectBoundary} from './src/components/shipping/MelhorEnvioReconnectBoundary';createRoot(document.getElementById('root')).render(<main className="mx-auto max-w-6xl p-4"><h1 className="mb-5 text-xl font-semibold">Painel da equipe</h1><MelhorEnvioHealthBanner/><MelhorEnvioReconnectBoundary><label className="grid gap-2 text-sm">Pedido em preparação<input aria-label="Pedido em preparação" defaultValue="Arte da campanha" className="min-h-10 rounded-md border border-zinc-700 bg-zinc-900 px-3"/></label></MelhorEnvioReconnectBoundary><MelhorEnvioHealthPreferences/></main>);` }, bundle: true, write: false, outfile: "app.js", format: "iife", jsx: "automatic", loader: { ".module.css": "local-css" }, alias: { "@": resolve(root, "src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [{ name: "next-link", setup(builder) {
  builder.onResolve({ filter: /^next\/link$/ }, args => ({ path: args.path, namespace: "stub" }));
  builder.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ loader: "js", resolveDir: root, contents: "import React from 'react';export default({children,...props})=>React.createElement('a',props,children);" }));
} }] }); stop();
const utility = await postcss([tailwind({ content: ["./src/components/shipping/**/*.tsx", "./src/components/integrations/**/*.tsx", { raw: "mx-auto max-w-6xl p-4 mb-5 text-xl font-semibold grid gap-2 text-sm min-h-10 rounded-md border border-zinc-700 bg-zinc-900 px-3" }] })]).process("@tailwind base;@tailwind components;@tailwind utilities;", { from: undefined });
const assets = new Map(bundle.outputFiles.map(file => [`/${file.path.split("/").at(-1)}`, file.contents]));
let state = "reconnect_required", canManage = true, enabled = true, configured = true, attempt = null, calls = [];
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/scenario") { state = url.searchParams.get("state") || "reconnect_required"; canManage = url.searchParams.get("manage") !== "0"; configured = url.searchParams.get("configured") !== "0"; enabled = url.searchParams.get("enabled") !== "0"; return res.end("ok"); }
  if (url.pathname === "/api/integrations/melhor-envio/health") {
    if (req.method === "POST") { let body = ""; for await (const part of req) body += part; calls.push(JSON.parse(body)); }
    res.setHeader("content-type", "application/json"); return res.end(JSON.stringify({ ok: true, health: { configured, enabled, state, canManage, checkedAt: new Date().toISOString(), lastSuccessAt: "2026-11-29T12:00:00Z", accessExpiresAt: null, emailAlerts: false, history: [{ state: "reconnect_required", at: new Date().toISOString() }] } }));
  }
  if (url.pathname === "/api/melhor-envio/auth-url") { attempt = new URL(url.searchParams.get("redirectPath"), "http://localhost").searchParams.get("attempt"); res.setHeader("content-type", "application/json"); return res.end(JSON.stringify({ ok: true, authUrl: "https://melhorenvio.example.test/authorize" })); }
  if (url.pathname === "/utilities.css") { res.setHeader("content-type", "text/css"); return res.end(utility.css); }
  if (assets.has(url.pathname)) { res.setHeader("content-type", url.pathname.endsWith(".js") ? "text/javascript" : "text/css"); return res.end(assets.get(url.pathname)); }
  res.setHeader("content-type", "text/html; charset=utf-8"); res.end('<!doctype html><html lang="pt-BR"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/utilities.css"><link rel="stylesheet" href="/app.css"><style>body{background:#09090b;color:#f4f4f5;font-family:system-ui}</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>');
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
    await page.setViewportSize({ width, height: 900 }); await page.request.get(`${base}/scenario`); await page.goto(base, { waitUntil: "networkidle" });
    await page.getByRole("alert").waitFor(); await page.screenshot({ path: `/tmp/melhor-envio-health-${width}.png` });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await page.getByRole("button", { name: "Reconectar Melhor Envio", exact: true }).click();
    assert.equal(await page.getByRole("dialog").count(), 1);
    const popupPromise = context.waitForEvent("page"); await page.getByRole("dialog").getByRole("button", { name: "Reconectar Melhor Envio", exact: true }).click();
    await popupPromise; await page.waitForFunction(() => document.querySelector('[role="dialog"]')?.textContent.includes("Aguardando autenticação"));
    assert.ok(attempt); await page.request.get(`${base}/scenario?state=connected`);
    await page.evaluate(id => { const channel = new BroadcastChannel(`melhor-envio-oauth:${id}`); channel.postMessage("connected"); setTimeout(() => channel.close(), 50); }, attempt);
    await page.getByRole("dialog").getByText("Melhor Envio conectado", { exact: true }).waitFor();
    await page.getByRole("dialog").getByRole("button", { name: "Voltar ao orçamento", exact: true }).click();
    await page.getByText("Melhor Envio conectado", { exact: true }).waitFor(); assert.equal(await page.getByLabel("Pedido em preparação", { exact: true }).inputValue(), "Arte da campanha");
    await page.request.get(`${base}/scenario?state=temporarily_unavailable`); await page.reload({ waitUntil: "networkidle" });
    assert.equal(await page.getByRole("button", { name: "Reconectar Melhor Envio", exact: true }).count(), 0);
    await page.getByText("Não foi possível verificar o Melhor Envio agora", { exact: true }).waitFor();
    await page.request.get(`${base}/scenario?manage=0`); await page.reload({ waitUntil: "networkidle" }); await page.getByRole("alert").waitFor();
    assert.equal(await page.getByRole("button", { name: "Reconectar Melhor Envio", exact: true }).count(), 0);
  }
  assert.equal(errors.length, 0, errors.join("\n")); assert.ok(calls.some(call => call.action === "check")); assert.ok(calls.every(call => ["check", "preferences"].includes(call.action)));
  process.stdout.write("Carrier health browser passed: desktop/mobile alert, one OAuth popup, role restrictions and preserved form; no shipping operations replayed.\n");
} finally { await browser?.close(); await new Promise(resolve => server.close(resolve)); }
