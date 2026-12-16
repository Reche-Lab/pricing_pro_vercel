import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { build, stop } from "esbuild";
import postcss from "postcss";
import tailwind from "tailwindcss";

const root = process.cwd();
const bundle = await build({ stdin: { loader: "tsx", resolveDir: root, contents: `
import React from'react';import{createRoot}from'react-dom/client';import{CommerceOrderOlist}from'./src/components/commerce/CommerceOrderOlist';import{StoreBuyerOrders}from'./src/components/commerce/StoreBuyerOrders';import store from'./src/components/commerce/store.module.css';
const buyer=new URLSearchParams(location.search).get('view')==='buyer';createRoot(document.getElementById('root')).render(buyer?<main data-theme="light" className={store.store} style={{'--accent':'#047857','--accent-ink':'white',padding:20}}><StoreBuyerOrders api="/api/store/shop" base="/loja/shop" buyerId="buyer" orderId="11111111-1111-4111-8111-111111111111" instructions="" products={[]}/></main>:<main className="min-h-screen bg-zinc-950 p-5 text-zinc-100"><header className="border-b border-zinc-800 pb-5 font-semibold">Ground Shop · Pedidos</header><section className="mx-auto max-w-2xl space-y-4 py-6"><h1 className="text-xl font-semibold">Pedido #11111111</h1><CommerceOrderOlist orderId="11111111-1111-4111-8111-111111111111" canManage paid production/></section></main>);` }, bundle: true, write: false, outfile: "app.js", format: "iife", jsx: "automatic", loader: { ".module.css": "local-css" }, alias: { "@": resolve(root, "src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [{ name: "fixture-edges", setup(builder) {
  builder.onResolve({ filter: /^next\/(link|navigation|dynamic)$/ }, args => ({ path: args.path, namespace: "fixture" }));
  builder.onResolve({ filter: /(?:CommerceOrderArtworks|OlistReconnectBoundary)$/ }, args => ({ path: args.path, namespace: "fixture" }));
  builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ loader: "js", resolveDir: root, contents: args.path.endsWith("navigation") ? "const router={refresh(){}};export const useRouter=()=>router;export const usePathname=()=>'/test';" : args.path.endsWith("dynamic") ? "export default()=>()=>null;" : args.path.endsWith("CommerceOrderArtworks") ? "import React from'react';export const CommerceOrderArtworks=()=>React.createElement('section',null,'Arte aprovada');" : args.path.endsWith("OlistReconnectBoundary") ? "export const OlistReconnectBoundary=({children})=>children;" : "import React from'react';export default({href,children,...rest})=>React.createElement('a',{...rest,href},children);" }));
} }] });
stop();
const utility = await postcss([tailwind({ content: ["./src/components/commerce/CommerceOrderOlist.tsx", "./src/components/commerce/CommerceOrderInvoiceSync.tsx", "./src/components/commerce/StoreBuyerOrderDetail.tsx", { raw: "min-h-screen bg-zinc-950 p-5 text-zinc-100 border-b border-zinc-800 pb-5 font-semibold mx-auto max-w-2xl space-y-4 py-6 text-xl" }] })]).process("@tailwind base;@tailwind components;@tailwind utilities;", { from: undefined });
const files = new Map(bundle.outputFiles.map(file => [`/${file.path.split("/").at(-1)}`, file.contents]));
const server = createServer((request, response) => {
  const path = new URL(request.url, "http://localhost").pathname;
  if (files.has(path)) { response.setHeader("content-type", path.endsWith(".js") ? "text/javascript" : "text/css"); return response.end(files.get(path)); }
  if (path === "/utilities.css") { response.setHeader("content-type", "text/css"); return response.end(utility.css); }
  response.setHeader("content-type", "text/html; charset=utf-8"); response.end('<!doctype html><html lang="pt-BR"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/utilities.css"><link rel="stylesheet" href="/app.css"></head><body><div id="root"></div><script src="/app.js"></script></body></html>');
});
await new Promise((done, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", done); });
const base = `http://127.0.0.1:${server.address().port}`;
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || "/home/inngage/.npm/_npx/e41f203b7505f1fb/node_modules/playwright");
let browser;
try {
  browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--renderer-process-limit=1", "--js-flags=--max-old-space-size=96"] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errors = [], actions = [];
  page.on("pageerror", error => errors.push(error.message));
  const id = "11111111-1111-4111-8111-111111111111", key = "3".repeat(44);
  const oldBilling = { name: "Razão anterior LTDA", stateRegistration: "", state: "SP" }, newBilling = { name: "Razão corrigida no Olist LTDA", stateRegistration: "110042490114", state: "SP" };
  let local = { status: 5, number: "224", series: "1", key: null, link: null }, billing = oldBilling;
  const remote = { status: 6, number: "224", series: "2", key, link: "https://erp.example.test/224" };
  const state = () => ({ configured: true, enabled: true, autoInvoice: true, autoDispatch: false, fiscalCompany: true, job: { customer_id: "11", sales_order_id: "22", invoice_id: "33", invoice_status: local.status, invoice_number: local.number, invoice_key: local.key, invoice_link: local.link, status: local.status === 5 ? "review" : "waiting", production_completed_at: "now", last_error: local.status === 5 ? "Nota rejeitada" : null } });
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== base) return route.abort();
    if (url.pathname.endsWith("/olist")) return route.fulfill({ json: state() });
    if (url.pathname.endsWith("/invoice-sync")) {
      const action = request.postDataJSON(); actions.push(action);
      if (action.action === "preview") return route.fulfill({ json: { invoiceReview: { invoiceId: "33", document: "11222333000181", totalCents: 1000, checkedAt: "2026-12-15T14:00:00.000Z", local, olist: remote, billing, olistBilling: newBilling, canImportBilling: true, billingDifferences: ["name", "stateRegistration"], warnings: [], reviewToken: "a".repeat(64) } } });
      assert.equal(action.action, "apply"); assert.equal(action.confirmed, true); assert.ok(action.note.length >= 5); local = remote; if (action.importBilling) billing = newBilling;
      return route.fulfill({ json: { updated: true, emitted: false, resumed: false } });
    }
    if (url.pathname === "/api/store/shop/orders") return route.fulfill({ json: { orders: [{ id, total_cents: 1000, shipping_cents: 0, subtotal_cents: 1000, payment_status: "paid", fulfillment_status: "production", provider: "manual", created_at: "2026-12-15", items: [{ id: "line", productId: "product", name: "Chaveiro", quantity: 10, unitCents: 100, totalCents: 1000 }], payment_environment: "production", address: null, billing: { ...billing, document: "11222333000181", personType: "J", email: "cliente@example.test", phone: "11999990000", postalCode: "01001000", street: "Rua da loja", number: "100", complement: "", district: "Centro", city: "São Paulo" }, delivery: "pickup", invoice: { ...local, label: "Autorizada" }, hasTerms: false }] } });
    return route.continue();
  });
  await page.goto(base); await page.getByRole("button", { name: "Atualizar conforme a nota no Olist" }).click();
  await page.getByText("Situação atual no Olist", { exact: true }).waitFor();
  assert.equal(await page.getByRole("checkbox", { name: /Também atualizar/ }).isChecked(), false);
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 }); const modal = page.getByRole("dialog", { name: "Atualizar conforme a nota no Olist" });
    const bounds = await modal.boundingBox(); assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width + 1 && bounds.height <= 925);
    assert.equal(await modal.evaluate(element => element.scrollWidth > element.clientWidth + 1), false);
    await modal.evaluate(element => { element.scrollTop = 0; }); await page.screenshot({ path: `/tmp/invoice-sync-${width}.png` });
    await modal.evaluate(element => { element.scrollTop = element.scrollHeight; }); await page.screenshot({ path: `/tmp/invoice-sync-footer-${width}.png` });
  }
  await page.getByLabel("Motivo da atualização").fill("Nota corrigida e autorizada no Olist."); await page.getByRole("checkbox", { name: /Confirmo que esta ação apenas/ }).check(); await page.getByRole("button", { name: "Confirmar atualização a partir do Olist" }).click();
  await page.getByText(/Pedido atualizado conforme a situação da nota no Olist/).waitFor(); assert.equal(billing, oldBilling);
  await page.getByRole("button", { name: "Atualizar conforme a nota no Olist" }).click(); await page.getByRole("checkbox", { name: /Também atualizar/ }).check(); await page.getByLabel("Motivo da atualização").fill("Importar os dados fiscais conferidos na mesma nota."); await page.getByRole("checkbox", { name: /Confirmo que esta ação apenas/ }).check(); await page.getByRole("button", { name: "Confirmar atualização a partir do Olist" }).click(); await page.getByText(/Pedido atualizado conforme a situação da nota no Olist/).waitFor();
  assert.deepEqual(actions.map(action => action.action), ["preview", "apply", "preview", "apply"]); assert.equal(actions[1].importBilling, false); assert.equal(actions[3].importBilling, true);
  await page.goto(`${base}/?view=buyer`); await page.getByRole("region", { name: "Nota fiscal do pedido" }).waitFor();
  assert.equal(await page.getByRole("link", { name: "Abrir nota fiscal", exact: true }).getAttribute("href"), remote.link);
  await page.getByText("Dados de faturamento e recebimento", { exact: true }).click(); await page.getByText(newBilling.name, { exact: true }).waitFor();
  assert.ok(await page.getByText(`Inscrição estadual: ${newBilling.stateRegistration}`, { exact: true }).count()); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
  await page.screenshot({ path: "/tmp/invoice-sync-buyer-320.png", fullPage: true }); assert.deepEqual(errors, []);
  console.log("Olist-to-order update: explicit source labels, comparison, separate fiscal import, no emission, and buyer invoice reflection verified at 1440/390/320px with simulated APIs.");
} finally { await browser?.close(); await new Promise(done => server.close(done)); }
