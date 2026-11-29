import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { build, stop } from "esbuild";
import postcss from "postcss";
import tailwind from "tailwindcss";
import sharp from "sharp";
const root = process.cwd(), orderId = "10000000-0000-4000-8000-000000000001";
const bundle = await build({ stdin: { loader: "tsx", resolveDir: root, contents: `
  import React from 'react';import {createRoot} from 'react-dom/client';
  import {CommerceOrderArtworks} from './src/components/commerce/CommerceOrderArtworks';
  import {CommerceAdditionalDelivery} from './src/components/commerce/CommerceAdditionalDelivery';
  import {CommerceOrderProduction} from './src/components/commerce/CommerceOrderProduction';
  const order={id:'${orderId}',payment_status:'paid',payment_environment:'production',fulfillment_status:'production',required_artworks:2,prepared_artworks:2,approved_artworks:2,provider:'manual',total_cents:3000,customer_name:'Cliente teste',created_at:'2026-11-29T12:00:00Z',activity_at:'2026-11-29T12:00:00Z',unread:false,item_count:1};
  createRoot(document.getElementById('root')).render(<main className="mx-auto max-w-4xl p-4 sm:p-6"><h1 className="text-xl font-semibold">Preparação do pedido</h1><CommerceOrderArtworks endpoint="/admin/proofs" admin/><CommerceOrderProduction order={order} canManage={false}/><CommerceAdditionalDelivery orderId="${orderId}" canManage/></main>);
` }, bundle: true, write: false, outfile: "app.js", format: "iife", jsx: "automatic", loader: { ".module.css": "local-css" }, alias: { "@": resolve(root, "src") }, define: { "process.env.NODE_ENV": '"production"' },
  plugins: [{ name: "fixture-next", setup(builder) {
    builder.onResolve({ filter: /^next\/(dynamic|navigation|link)$/ }, args => ({ path: args.path, namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ loader: "js", resolveDir: root, contents: args.path === "next/dynamic" ? "import React from 'react';export default loader=>{const Component=React.lazy(()=>loader().then(value=>({default:value})));return props=>React.createElement(React.Suspense,{fallback:null},React.createElement(Component,props));}" : args.path === "next/link" ? "import React from 'react';export default({children,...p})=>React.createElement('a',p,children)" : "export const useRouter=()=>({refresh(){}});" }));
  } }],
}); stop();
const utility = await postcss([tailwind({ content: ["./src/components/commerce/**/*.tsx", "./src/components/shipping/**/*.tsx", { raw: "mx-auto max-w-4xl p-4 sm:p-6 text-xl font-semibold" }] })]).process("@tailwind base;@tailwind components;@tailwind utilities;", { from: undefined });
const assets = new Map(bundle.outputFiles.map(file => [`/${file.path.split("/").at(-1)}`, file.contents]));
const product = { id: "20000000-0000-4000-8000-000000000002", name: "Chaveiro", geometry: { shape: "circle", widthMm: 35, heightMm: 35, cornerStyle: "sharp", cornerRadiusMm: 0, rotationDegrees: 0, allowPrintRotation: true }, margins: { bleedMm: 2, safeMarginMm: 2 }, artworkOptions: { doubleSided: true } };
const images = []; for (const background of ["#087f8c", "#f6a622"]) images.push(await sharp({ create: { width: 300, height: 300, channels: 4, background } }).png().toBuffer());
const address = { name: "Cliente teste", document: "52998224725", phone: "11999990000", postalCode: "01001000", street: "Praça da Sé", number: "100", complement: "", district: "Sé", city: "São Paulo", state: "SP", attention: "Recepção" };
let released = false, published = false, adjustment = null, calls = [], editorMessage = null;
const deliveryState = () => ({ available: !adjustment, blockedReason: null, address, adjustment });
const options = [{ id: "melhor_envio:2", name: "Correios - SEDEX", priceCents: 2200, transitDays: 2 }, { id: "melhor_envio:1", name: "Correios - PAC", priceCents: 1500, transitDays: 6 }];
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/reset") { released = published = false; adjustment = null; calls = []; editorMessage = null; return res.end("ok"); }
  if (url.pathname.startsWith("/admin/proofs")) {
    if (url.searchParams.has("asset")) { res.setHeader("content-type", "image/png"); return res.end(images[url.searchParams.get("side") === "back" ? 1 : 0]); }
    res.setHeader("content-type", "application/json");
    if (req.method === "POST") {
      let raw = ""; for await (const part of req) raw += part; const input = JSON.parse(raw); calls.push(input);
      if (input.action === "authorize_production") { assert.ok(input.note.length >= 10); released = published = true; }
      else { assert.equal(input.action, "share_review"); published = true; editorMessage = input.editorMessage ?? null; }
      return res.end(JSON.stringify({ ok: true }));
    }
    const preview = url.pathname.endsWith("customer-preview");
    return res.end(JSON.stringify({ editable: !preview && !released, canRelease: !preview && !released, editorMessage,
      proofs: ["front", "back"].map(side => ({ lineId: orderId, side, product, revision: 1, artworkName: "Campanha", quantity: 3, prepared: !preview || published, reviewedAt: new Date().toISOString(), approvedAt: null, productionAuthorizedAt: released ? new Date().toISOString() : null, crop: null })),
      ...(!preview ? { review: { total: 2, reviewed: 2, approved: 0, released: released ? 2 : 0, ready: !released, reviewUrl: `${base}/pedidos/${orderId}?artes=aprovar#artes-do-pedido` } } : {}) }));
  }
  if (url.pathname === `/api/commerce/admin/orders/${orderId}/delivery`) {
    res.setHeader("content-type", "application/json");
    if (req.method === "POST") {
      let raw = ""; for await (const part of req) raw += part; const input = JSON.parse(raw); calls.push(input);
      if (input.action === "quote") return res.end(JSON.stringify({ ...deliveryState(), quoteId: orderId, options }));
      if (input.action === "apply") { assert.equal(adjustment, null); adjustment = { version: 1, payer: input.payer, amount_cents: input.amountCents, payment_status: input.payer === "store" ? "not_required" : "pending", payment_instructions: input.instructions, shipping_option: options[0] }; }
      if (input.action === "confirm_received") { assert.equal(input.confirmed, true); adjustment.payment_status = "paid"; adjustment.version++; }
    }
    return res.end(JSON.stringify(deliveryState()));
  }
  if (url.pathname === "/utilities.css") { res.setHeader("content-type", "text/css"); return res.end(utility.css); }
  if (assets.has(url.pathname)) { res.setHeader("content-type", url.pathname.endsWith(".js") ? "text/javascript" : "text/css"); return res.end(assets.get(url.pathname)); }
  res.setHeader("content-type", "text/html; charset=utf-8"); res.end('<!doctype html><html lang="pt-BR"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/utilities.css"><link rel="stylesheet" href="/app.css"><style>body{background:#09090b;color:#f4f4f5;font-family:system-ui}input,textarea,select{color-scheme:dark}</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>');
});
await new Promise((done, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", done); });
const base = `http://127.0.0.1:${server.address().port}`;
const require = createRequire(import.meta.url), { chromium } = require(process.env.COMMERCE_PLAYWRIGHT_PATH || "playwright");
let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.COMMERCE_BROWSER_EXECUTABLE || undefined, args: ["--no-sandbox", "--disable-dev-shm-usage", "--renderer-process-limit=1", "--js-flags=--max-old-space-size=128"] });
  const page = await browser.newPage(), errors = []; page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  for (const width of process.env.COMMERCE_BROWSER_WIDTH ? [Number(process.env.COMMERCE_BROWSER_WIDTH)] : [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 }); await page.request.get(`${base}/reset`); await page.goto(base, { waitUntil: "networkidle" });
    const production = page.getByRole("region", { name: "Produção e impressão", exact: true });
    assert.equal(await production.getByLabel("Incluir ficha do pedido antes das artes", { exact: true }).isChecked(), false);
    await production.getByLabel("Incluir ficha do pedido antes das artes", { exact: true }).check();
    assert.equal(await production.getByLabel("Incluir endereço de entrega e contato", { exact: true }).isChecked(), true);
    assert.equal(await production.getByLabel("Incluir valores da compra", { exact: true }).isChecked(), false);
    await production.screenshot({ path: `/tmp/commerce-production-options-${width}.png` });
    await production.getByLabel("Incluir endereço de entrega e contato", { exact: true }).uncheck();
    await production.getByLabel("Incluir valores da compra", { exact: true }).check();
    for (const name of ["Visualizar folhas A4", "Baixar PDF de produção"]) {
      const params = new URL(await production.getByRole("link", { name, exact: true }).getAttribute("href"), base).searchParams;
      assert.equal(params.get("orderSheet"), "1"); assert.equal(params.get("includeContact"), "0"); assert.equal(params.get("includeValues"), "1");
    }
    await page.getByRole("button", { name: "Copiar link de aprovação", exact: true }).click();
    await page.getByRole("status").filter({ hasText: /Link copiado|link está no campo/ }).waitFor();
    assert.equal(calls[0].action, "share_review"); assert.ok(!calls.some(input => input.action === "request_review"));
    await page.getByRole("button", { name: "Solicitar aprovação de todas as artes", exact: true }).click();
    const invitation = page.getByRole("dialog", { name: "Solicitar aprovação das artes" });
    const publicMessage = "Centralizamos a marca e completamos o fundo.\nConfira as duas faces antes de aprovar.";
    await invitation.getByLabel(/Mensagem do editor para o cliente/).fill(publicMessage);
    assert.equal(await invitation.getByLabel(/Mensagem do editor para o cliente/).getAttribute("maxlength"), "1500");
    assert.equal(await invitation.evaluate(el => el.scrollWidth > el.clientWidth + 1), false);
    await page.screenshot({ path: `/tmp/commerce-editor-message-${width}.png` });
    await invitation.getByRole("button", { name: "Salvar mensagem e copiar link sem e-mail", exact: true }).click();
    await invitation.waitFor({ state: "detached" });
    assert.equal(editorMessage, publicMessage); assert.ok(!calls.some(input => input.action === "request_review"));
    await page.getByRole("button", { name: "Ver como o cliente", exact: true }).click();
    const preview = page.getByRole("dialog", { name: "Visão de aprovação do cliente" }); await preview.waitFor();
    await preview.getByRole("complementary", { name: "Mensagem da equipe sobre as artes", exact: true }).waitFor();
    assert.ok((await preview.textContent()).includes(publicMessage));
    await preview.getByRole("button", { name: "Visualizar prova", exact: true }).first().click();
    await page.waitForFunction(() => [...document.querySelectorAll('[role="dialog"] canvas')].length === 2 && [...document.querySelectorAll('[role="dialog"] canvas')].every(c => c.getContext("2d").getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 0)));
    assert.equal(await preview.getByRole("button", { name: "Revisar e aprovar esta versão", exact: true }).count(), 0);
    await preview.getByRole("button", { name: "Ampliar frente do produto", exact: true }).click(); await page.getByRole("button", { name: "Fechar ampliação", exact: true }).click();
    await page.screenshot({ path: `/tmp/commerce-customer-approval-preview-${width}.png` });
    await page.getByRole("button", { name: "Fechar prévia do cliente", exact: true }).click();
    await page.getByRole("button", { name: "Produzir sem aguardar o cliente", exact: true }).click();
    let modal = page.getByRole("dialog"); await modal.waitFor();
    assert.equal(await modal.getByRole("button", { name: "Autorizar e iniciar produção", exact: true }).isDisabled(), true);
    await modal.getByLabel("Motivo da liberação", { exact: true }).fill("Equipe conferiu as artes e combinou a liberação por WhatsApp."); await modal.getByRole("checkbox").check();
    await page.screenshot({ path: `/tmp/commerce-internal-artwork-release-${width}.png` });
    await modal.getByRole("button", { name: "Autorizar e iniciar produção", exact: true }).click();
    await page.getByText(/Produção iniciada por autorização interna/).waitFor(); assert.equal(await page.getByRole("button", { name: "Produzir sem aguardar o cliente", exact: true }).count(), 0);
    await page.getByRole("button", { name: "Incluir frete no pedido", exact: true }).click();
    await page.getByRole("button", { name: "Calcular frete do pedido", exact: true }).click();
    await page.getByLabel("Repassar o valor ao cliente", { exact: true }).check();
    await page.getByLabel("Como o cliente deve pagar", { exact: true }).fill("Pague por Pix conforme combinado com a equipe pelo WhatsApp.");
    await page.getByLabel("Motivo / observação interna", { exact: true }).fill("Cliente pediu entrega após finalizar a compra sem frete."); await page.getByRole("dialog").getByRole("checkbox").check();
    modal = page.getByRole("dialog"); const bounds = await modal.boundingBox();
    await page.screenshot({ path: `/tmp/commerce-additional-delivery-${width}.png` });
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width + 1 && bounds.y >= 0 && bounds.y + bounds.height <= 901, JSON.stringify({ width, bounds, computed: await modal.evaluate(el => { const s = getComputedStyle(el); return { top: s.top, bottom: s.bottom, margin: s.margin, position: s.position, transform: s.transform, scrollY, animation: s.animationName }; }) }));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await page.screenshot({ path: `/tmp/commerce-additional-delivery-${width}.png` });
    await page.getByRole("button", { name: "Confirmar entrega adicional", exact: true }).click();
    await page.getByText(/aguardando recebimento/).waitFor(); assert.equal(adjustment.amount_cents, 2200);
    await page.getByRole("button", { name: "Confirmar recebimento do frete", exact: true }).click();
    await page.getByLabel(/Registro do recebimento/).fill("Pix recebido e conferido no banco da empresa."); await page.getByRole("dialog").getByRole("checkbox").check();
    await page.getByRole("button", { name: "Registrar recebimento", exact: true }).click(); await page.getByText(/recebimento confirmado/).waitFor();
    assert.equal(adjustment.payment_status, "paid");
    assert.equal(calls.filter(input => input.action === "authorize_production").length, 1);
  }
  assert.deepEqual(errors, []); console.log("Order release/delivery browser passed: customer preview and enlargement, attributed release, share link without email, supplemental charge and receipt at 1440/390/320px.");
} finally { await browser?.close(); await new Promise(done => server.close(done)); }
