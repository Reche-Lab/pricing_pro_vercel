import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { build, stop } from "esbuild";
import postcss from "postcss";
import tailwind from "tailwindcss";

const root = process.cwd(), require = createRequire(import.meta.url);
const renderer = await build({ entryPoints: ["src/services/email/sale-alert.ts"], bundle: true, write: false, platform: "node", format: "cjs" });
const module = { exports: {} }; new Function("module", "exports", "require", renderer.outputFiles[0].text)(module, module.exports, require);
const { renderSaleAlertEmail } = module.exports;
const preview = renderSaleAlertEmail({
  brand: { name: "Ground Shop", url: "https://shop.example.test", accent: "#047857", logoUrl: "https://assets.example.test/logo.jpeg" },
  summary: { code: "2A7F93B1", date: "22/12/2026, 10:15", items: [{ name: "Botton redondo 35 mm", quantity: 50, unitCents: 300, totalCents: 15000, artworkName: "Campanha especial" }, { name: "Ímã personalizado", quantity: 30, unitCents: 600, totalCents: 18000 }], subtotalCents: 31500, shippingCents: 2400, totalCents: 33900, artworkDiscountCents: 1500 },
  customerName: "Ana Oliveira", locality: "São Paulo/SP", delivery: "delivery", serviceName: "Correios · SEDEX", orderUrl: "https://panel.example.test/commerce/orders/2a7f93b1",
  artwork: { summary: "1 face precisa de ajuste pela equipe · 1 face aprovada pelo cliente", lines: ["Botton redondo 35 mm · 50 un. · Frente: Aprovada pelo cliente", "Ímã personalizado · 30 un. · Frente: Ajuste solicitado à equipe"] },
  deadlines: [{ title: "Prazos informados na compra", lines: ["Produção: 4 dias úteis", "Transporte: 3 dias úteis", "Previsão registrada na compra: 31/12/2026"] }],
});
await writeFile("/tmp/commerce-sale-alert-email.html", preview.html);
const initial = { store: { tenant_id: "11111111-1111-4111-8111-111111111111", slug: "ground-shop", enabled: false, status: "draft", platform_id: "22222222-2222-4222-8222-222222222222", settings: { name: "Ground Shop", description: "Produtos personalizados", logoUrl: "", bannerUrl: "", contactEmail: "contact@example.test", contactPhone: "", accent: "#047857", pickupEnabled: false, pickupAddress: "", deliveryEnabled: false, deliveryCents: 0, deliveryDescription: "", terms: "" } }, products: [], variants: [], platforms: [{ id: "22222222-2222-4222-8222-222222222222", name: "Loja online" }], payments: null, orders: [], olistConfigured: false, nfcContract: null };
const bundle = await build({ stdin: { loader: "tsx", resolveDir: root, contents: `
import React from'react';import{createRoot}from'react-dom/client';import{CommerceAdmin}from'./src/components/commerce/CommerceAdmin';fetch('/fixture').then(r=>r.json()).then(initial=>createRoot(document.getElementById('root')).render(<main className="min-h-screen bg-zinc-950 p-4 text-zinc-100"><div className="mx-auto max-w-5xl"><CommerceAdmin initial={initial} tenantName="Ground Shop"/></div></main>));` }, bundle: true, write: false, outfile: "app.js", format: "iife", jsx: "automatic", loader: { ".module.css": "local-css" }, alias: { "@": resolve(root, "src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [{ name: "next-adapters", setup(builder) {
  builder.onResolve({ filter: /^next\/(navigation|link|dynamic)$/ }, args => ({ path: args.path, namespace: "next-adapter" }));
  builder.onLoad({ filter: /.*/, namespace: "next-adapter" }, args => ({ loader: "js", resolveDir: root, contents: args.path.endsWith("navigation") ? "const router={refresh(){}};export const useRouter=()=>router;export const usePathname=()=>'/commerce';" : args.path.endsWith("dynamic") ? "export default()=>()=>null;" : "import React from'react';export default({href,children,...rest})=>React.createElement('a',{...rest,href},children);" }));
} }] });
stop();
const utility = await postcss([tailwind({ content: ["./src/components/commerce/{CommerceAdmin,CommerceAdminControls,CommerceExperienceSettings,CommerceLaunchPanel,CommerceBrandingFields,CommerceImageUpload}.tsx", { raw: "min-h-screen bg-zinc-950 p-4 text-zinc-100 mx-auto max-w-5xl" }] })]).process("@tailwind base;@tailwind components;@tailwind utilities;", { from: undefined });
const files = new Map(bundle.outputFiles.map(file => [`/${file.path.split("/").at(-1)}`, file.contents]));
const saves = [];
const server = createServer(async (request, response) => {
  const path = new URL(request.url, "http://localhost").pathname;
  if (files.has(path)) { response.setHeader("content-type", path.endsWith(".js") ? "text/javascript" : "text/css"); return response.end(files.get(path)); }
  if (path === "/utilities.css") { response.setHeader("content-type", "text/css"); return response.end(utility.css); }
  if (path === "/fixture" || path === "/api/commerce/admin") {
    if (request.method === "PUT") { const chunks = []; for await (const chunk of request) chunks.push(chunk); const input = JSON.parse(Buffer.concat(chunks).toString()); saves.push(input); initial.store.settings = input.settings; }
    response.setHeader("content-type", "application/json"); return response.end(JSON.stringify(initial));
  }
  response.setHeader("content-type", "text/html; charset=utf-8");
  if (path === "/email") return response.end(preview.html);
  return response.end('<!doctype html><html lang="pt-BR"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/utilities.css"><link rel="stylesheet" href="/app.css"></head><body><div id="root"></div><script src="/app.js"></script></body></html>');
});
await new Promise((done, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", done); });
const base = `http://127.0.0.1:${server.address().port}`;
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "/home/inngage/.npm/_npx/e41f203b7505f1fb/node_modules/playwright");
let browser;
try {
  browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--renderer-process-limit=1", "--js-flags=--max-old-space-size=96"] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("https://assets.example.test/logo.jpeg", route => route.fulfill({ path: resolve(root, "public/brands/ground-shop.jpeg"), contentType: "image/jpeg" }));
  await page.goto(base);
  const input = page.getByPlaceholder("vendas@suaempresa.com.br"); await input.waitFor(); assert.equal(await input.inputValue(), "");
  await input.fill("sales@example.test");
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 }); await input.scrollIntoViewIfNeeded();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await page.screenshot({ path: `/tmp/sale-alert-settings-${width}.png` });
  }
  await page.getByRole("button", { name: "Ajuda: E-mail de alerta de vendas" }).focus(); await page.getByRole("tooltip").waitFor();
  assert.ok((await page.getByRole("tooltip").innerText()).includes("pagamento confirmado")); await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /Salvar loja e catálogo|Salvar rascunho/ }).click(); await page.getByText("Alterações salvas.", { exact: true }).waitFor();
  assert.equal(saves.at(-1).settings.saleAlertEmail, "sales@example.test");
  await page.reload(); assert.equal(await page.getByPlaceholder("vendas@suaempresa.com.br").inputValue(), "sales@example.test");
  await page.getByPlaceholder("vendas@suaempresa.com.br").fill(""); await page.getByRole("button", { name: /Salvar loja e catálogo|Salvar rascunho/ }).click(); await page.getByText("Alterações salvas.", { exact: true }).waitFor();
  assert.equal(saves.at(-1).settings.saleAlertEmail, "");
  await page.goto(`${base}/email`);
  await page.getByRole("heading", { name: "Mais uma venda para celebrar!" }).waitFor();
  assert.equal(await page.getByRole("link", { name: "Abrir venda no painel" }).getAttribute("href"), "https://panel.example.test/commerce/orders/2a7f93b1");
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    assert.ok((await page.locator("body").innerText()).includes("R$ 339,00")); assert.ok((await page.locator("body").innerText()).includes("80 unidades"));
    await page.screenshot({ path: `/tmp/sale-alert-email-${width}.png`, fullPage: true });
  }
  assert.deepEqual(errors, []);
  console.log("Sale alert: actual admin field save/disable/tooltip and styled HTML email verified at 1440/390/320px, simulated admin API, no real email sent.");
} finally { await browser?.close(); await new Promise(done => server.close(done)); }
