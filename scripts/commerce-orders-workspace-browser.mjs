import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { build, stop } from "esbuild";
import postcss from "postcss";
import tailwind from "tailwindcss";

const root = process.cwd(), output = "/tmp/commerce-orders-workspace-browser";
await mkdir(output, { recursive: true });
const id = "11111111-1111-4111-8111-111111111111";
const order = { id, customer_name: "Equipe de eventos · Empresa de demonstração", payment_status: "paid", payment_environment: "production", fulfillment_status: "received", required_artworks: 2, prepared_artworks: 2, approved_artworks: 1,
  total_cents: 25700, provider: "manual", item_count: 2, unread: true, created_at: "2026-12-01T14:00:00Z", activity_at: "2026-12-06T12:00:00Z",
  customer_phone: "(11) 99999-0000", customer_email: "compras.eventos.corporativos@example.test", approval_waiting_since: "2026-12-06T12:00:00Z", approval_waiting_days: 4, approval_overdue: true,
  shipping: { status: "posted", serviceName: "Correios SEDEX", updatedAt: "2026-12-22T14:00:00Z", checkedAt: "2026-12-22T15:00:00Z", syncError: false } };
const data = { orders: [order, { ...order, id: "22222222-2222-4222-8222-222222222222", approved_artworks: 2, approval_overdue: false, customer_name: "Empresa cliente · Pedido liberado" }], total: 25, page: 1, pageSize: 20,
  summary: { total: 25, unread: 4, payment: 2, preparation: 3, approval: 5, ready: 5, production: 2, shipped: 3, completed: 5, test: 1, cancelled: 2, approvalOverdue: 2 } };
const bundle = await build({ stdin: { resolveDir: root, loader: "tsx", contents: `
  import React from 'react';import{createRoot}from'react-dom/client';import{CommerceOrdersWorkspace}from'./src/components/commerce/CommerceOrdersWorkspace';
  import{COMMERCE_ORDER_SUMMARY_EVENT}from'./src/components/commerce/order-workspace-events';
  const root=createRoot(document.getElementById('root'));let workspace=${JSON.stringify(data)};
  const show=()=>root.render(<main><header><small>LOJA ONLINE</small><h1>Pedidos da loja</h1><p>Compras, aprovação das artes e produção.</p></header><CommerceOrdersWorkspace data={workspace} filter="all"/></main>);
  window.__workspaceRefreshes=0;window.__refreshOrders=()=>{window.__workspaceRefreshes++;show()};
  window.__publishOrderSummary=patch=>{workspace={...workspace,summary:{...workspace.summary,...patch}};window.dispatchEvent(new CustomEvent(COMMERCE_ORDER_SUMMARY_EVENT,{detail:workspace.summary}))};
  show();
` }, bundle: true, write: false, outfile: "app.js", format: "iife", jsx: "automatic", alias: { "@": resolve(root, "src") }, loader: { ".module.css": "local-css" }, define: { "process.env.NODE_ENV": '"production"' },
  plugins: [{ name: "isolated-next", setup(builder) {
    builder.onResolve({ filter: /^next\/(link|navigation)$/ }, args => ({ path: args.path, namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ resolveDir: root, loader: "js", contents: args.path === "next/link"
      ? "import React from'react';export default function Link({children,prefetch,...props}){return React.createElement('a',props,children)}"
      : "export const useRouter=()=>({refresh:()=>window.__refreshOrders?.()})" }));
  } }] });
stop();
const css = await postcss([tailwind({ content: ["CommerceOrdersWorkspace", "CommerceOrderApprovalContact", "LibraryUI"].map(name => resolve(root, `src/components/commerce/${name}.tsx`)) })]).process("@tailwind base;@tailwind components;@tailwind utilities;", { from: undefined });
const assets = new Map(bundle.outputFiles.map(file => [`/${file.path.split("/").at(-1)}`, file.contents]));
assets.set("/utilities.css", css.css);
const html = '<!doctype html><html lang="pt-BR"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/utilities.css"><link rel="stylesheet" href="/app.css"><style>body{margin:0;background:#09090b;color:#f4f4f5;font-family:system-ui,sans-serif}main{max-width:1280px;margin:auto;padding:24px}header{margin-bottom:24px}h1{font-size:24px;font-weight:650;margin:8px 0}header p,header small{color:#a1a1aa}header p{font-size:14px}button{cursor:pointer}@media(max-width:600px){main{padding:16px}h1{font-size:22px}}</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>';
const server = createServer((request, response) => {
  const path = new URL(request.url, "http://127.0.0.1").pathname;
  response.setHeader("content-type", path.endsWith(".css") ? "text/css" : path.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8");
  response.end(assets.get(path) ?? html);
});
let browser;
try {
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${server.address().port}`;
  const require = createRequire(import.meta.url), { chromium } = require(process.env.COMMERCE_PLAYWRIGHT_PATH || "playwright");
  browser = await chromium.launch({ headless: true, executablePath: process.env.COMMERCE_BROWSER_EXECUTABLE || undefined, args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--renderer-process-limit=1", "--js-flags=--max-old-space-size=64"] });
  const context = await browser.newContext({ reducedMotion: "reduce" });
  await context.route("**/*", route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  const page = await context.newPage(), errors = [];
  page.on("pageerror", error => errors.push(error.message));
  for (const width of [1440, 900, 680, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(base);
    const nav = page.getByRole("navigation", { name: "Filtrar pedidos" });
    await nav.getByRole("link", { name: "Todos: 25 pedidos" }).waitFor();
    assert.equal(await nav.getByRole("link").count(), 11);
    assert.equal(await nav.getByRole("link", { name: "Não vistos: 4 pedidos" }).getAttribute("data-attention"), "action");
    assert.equal(await nav.getByRole("link", { name: "Concluídos: 5 pedidos" }).getAttribute("data-attention"), null);
    assert.equal(await nav.locator('[data-filter-count]').evaluateAll(elements => elements.flatMap(element => element.getAnimations()).length), 0, "Reduced motion must disable attention animations");
    const filterGeometry = await nav.getByRole("link").evaluateAll(links => links.map(link => {
      const badge = link.querySelector('[data-filter-count]');
      const before = link.getBoundingClientRect();
      const badgeBox = badge.getBoundingClientRect(), badgeStyle = getComputedStyle(badge);
      badge.style.display = "none";
      const withoutBadge = link.getBoundingClientRect();
      badge.style.display = "";
      return { label: link.getAttribute('aria-label'), position: badgeStyle.position, radius: badgeStyle.borderRadius,
        circle: Math.abs(badgeBox.width - badgeBox.height) < 1, floatsAbove: badgeBox.y < before.y,
        overlapsNeighbor: links.some(other => { if (other === link) return false; const box = other.getBoundingClientRect(); return badgeBox.left < box.right && badgeBox.right > box.left && badgeBox.top < box.bottom && badgeBox.bottom > box.top; }),
        fixedButton: Math.abs(before.width - withoutBadge.width) < 1 && Math.abs(before.height - withoutBadge.height) < 1 };
    }));
    for (const item of filterGeometry) {
      assert.equal(item.position, "absolute", `${item.label} counter must float outside layout`);
      assert.equal(item.radius, "50%");
      assert(item.circle && item.floatsAbove && item.fixedButton, `Filter badge changes geometry: ${JSON.stringify(item)}`);
      assert.equal(item.overlapsNeighbor, false, `${item.label} counter overlaps another filter`);
    }
    const cards = page.getByRole("article");
    assert.equal(await cards.count(), 2);
    await cards.first().getByText("Melhor Envio · Pedido postado", { exact: true }).waitFor();
    await cards.first().getByText("Melhor Envio · Pedido postado", { exact: true }).evaluate(element => element.parentElement.focus());
    const tooltip = cards.first().getByRole("tooltip"); await tooltip.waitFor();
    const tooltipBox = await tooltip.boundingBox();
    assert(tooltipBox && tooltipBox.x >= 0 && tooltipBox.x + tooltipBox.width <= width + 1, `Shipping tooltip overflow at ${width}px`);
    await page.locator("h1").click();
    const cardGeometry = await cards.evaluateAll(elements => elements.map(element => ({ rect: element.getBoundingClientRect().toJSON(), background: getComputedStyle(element).backgroundColor, radius: getComputedStyle(element).borderRadius })));
    assert(cardGeometry[1].rect.y >= cardGeometry[0].rect.bottom + 12, "Order cards need visible separation");
    for (const card of cardGeometry) {
      assert.equal(card.radius, "8px"); assert.notEqual(card.background, "rgba(0, 0, 0, 0)");
      const maximumHeight = width >= 1000 ? 140 : width >= 680 ? 220 : width >= 390 ? 310 : 360;
      assert(card.rect.height <= maximumHeight, `Order card is not compact at ${width}px: ${card.rect.height}px`);
    }
    await cards.first().hover();
    assert.notEqual(await cards.first().evaluate(element => getComputedStyle(element).backgroundColor), cardGeometry[0].background, "Hover should visibly distinguish the order card");
    await page.mouse.move(0, 0);
    const progress = cards.first().getByRole("progressbar");
    assert.equal(await progress.getAttribute("aria-valuenow"), "1");
    assert.equal(await progress.getAttribute("aria-valuemax"), "2");
    assert(!await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), `Workspace overflow at ${width}px`);
    await page.screenshot({ path: `${output}/workspace-${width}.png`, fullPage: true });
    await page.getByRole("button", { name: `Contatar cliente do pedido #${id.slice(0, 8)}` }).click();
    const dialog = page.getByRole("dialog", { name: "Retomar aprovação · #11111111" });
    await dialog.waitFor();
    assert.equal(await dialog.getByRole("link", { name: "Ligar para o cliente" }).getAttribute("href"), "tel:+5511999990000");
    assert((await dialog.getByRole("link", { name: "Abrir WhatsApp" }).getAttribute("href")).startsWith("https://wa.me/5511999990000?text="));
    const bounds = await dialog.boundingBox();
    assert(bounds && bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= width + 1 && bounds.y + bounds.height <= 901, `Contact dialog outside ${width}px viewport`);
    assert(!await dialog.evaluate(element => element.scrollWidth > element.clientWidth + 1), `Contact dialog overflow at ${width}px`);
    await page.screenshot({ path: `${output}/contact-${width}.png` });
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    assert.equal(await page.evaluate(() => document.body.style.overflow), "");
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(base);
  const nav = page.getByRole("navigation", { name: "Filtrar pedidos" });
  await nav.getByRole("link", { name: "Não vistos: 4 pedidos" }).waitFor();
  const initialPulses = await nav.locator('[data-filter-count][data-pulse]').evaluateAll(elements => elements.map(element => ({ iterations: getComputedStyle(element).animationIterationCount, duration: getComputedStyle(element).animationDuration, animations: element.getAnimations().length })));
  assert.equal(initialPulses.length, 4);
  for (const pulse of initialPulses) { assert.equal(pulse.iterations, "3"); assert.equal(pulse.duration, "1.5s"); assert.equal(pulse.animations, 1); }
  assert.equal(await nav.getByRole("link", { name: "Pagamento pendente: 2 pedidos" }).locator('[data-filter-count]').evaluate(element => element.getAnimations().length), 0);
  await page.screenshot({ path: `${output}/attention-desktop.png`, fullPage: true });
  await page.waitForFunction(() => document.querySelectorAll('[data-filter-count][data-pulse]').length === 0);
  const unread = nav.getByRole("link", { name: "Não vistos: 4 pedidos" });
  const unreadElement = await unread.elementHandle();
  await unread.focus();
  await page.evaluate(() => window.__publishOrderSummary({ total: 26, unread: 5 }));
  const updatedUnread = nav.getByRole("link", { name: "Não vistos: 5 pedidos" });
  await page.waitForFunction(() => document.querySelector('a[href*="filter=unread"] [data-filter-count]')?.dataset.pulse === "2");
  assert.equal(await page.evaluate(element => document.activeElement === element, unreadElement), true, "Pulsing must not replace the focused filter link");
  assert.equal(await nav.locator('[data-filter-count][data-pulse]').count(), 1, "Only the increasing queue should pulse again");
  const refreshes = await page.evaluate(() => window.__workspaceRefreshes);
  await page.evaluate(() => window.__publishOrderSummary({ total: 26, unread: 5 }));
  assert.equal(await page.evaluate(() => window.__workspaceRefreshes), refreshes, "Unchanged alerts must not refresh the workspace again");
  await updatedUnread.locator('[data-filter-count]').evaluate(element => element.getAnimations().forEach(animation => animation.finish()));
  await page.waitForFunction(() => document.querySelectorAll('[data-filter-count][data-pulse]').length === 0);
  await page.evaluate(() => window.__publishOrderSummary({ unread: 0 }));
  await nav.getByRole("link", { name: "Não vistos: 0 pedidos" }).waitFor();
  assert.equal(await nav.locator('[data-filter-count][data-pulse]').count(), 0);
  await page.evaluate(() => window.__publishOrderSummary({ approvalOverdue: 3 }));
  await page.waitForFunction(() => Boolean(document.querySelector('a[href*="filter=approval"] [data-filter-count][data-pulse]')));
  assert.equal(await nav.locator('[data-filter-count][data-pulse]').count(), 1);
  assert.deepEqual(errors, []);
  console.log("Compact layouts passed at 1440/900/680/390/320px. Three finite attention pulses, reduced motion, changed-summary refresh, isolated replay and focus retention passed. External requests blocked.");
} finally {
  if (browser) await browser.close();
  if (server.listening) await new Promise(done => server.close(done));
}
