import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { build, stop } from "esbuild";
import postcss from "postcss";
import tailwind from "tailwindcss";
import sharp from "sharp";

// Isolated real UI/canvas fixture; no tenant data, SMTP or external providers.
const root = process.cwd();
const bundle = await build({ stdin: { loader: "tsx", resolveDir: root, contents: `
  import React from 'react';import {createRoot} from 'react-dom/client';
  import {CommerceOrderArtworks} from './src/components/commerce/CommerceOrderArtworks';
  const buyer=new URLSearchParams(location.search).has('buyer');
  createRoot(document.getElementById('root')).render(<main className="mx-auto max-w-3xl p-4 sm:p-6"><h1 className="text-xl font-semibold">{buyer?'Seu pedido':'Preparação do pedido'}</h1><CommerceOrderArtworks endpoint={buyer?'/buyer/proofs':'/admin/proofs'} admin={!buyer}/></main>);
` }, bundle: true, write: false, outfile: "app.js", format: "iife", jsx: "automatic", alias: { "@": resolve(root, "src") }, define: { "process.env.NODE_ENV": '"production"' },
  plugins: [{ name: "isolated-next", setup(builder) {
    builder.onResolve({ filter: /^next\/dynamic$/ }, args => ({ path: args.path, namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ loader: "js", resolveDir: root, contents: "import React from 'react';export default loader=>{const Component=React.lazy(()=>loader().then(value=>({default:value})));return props=>React.createElement(React.Suspense,{fallback:null},React.createElement(Component,props));}" }));
  } }],
});
stop();
const utilities = await postcss([tailwind({ content: ["./src/components/commerce/CommerceOrderArtworks.tsx", "./src/components/commerce/CommerceArtworkChangeDialog.tsx", "./src/components/quotes/ArtworkGuidedStudio.tsx", "./src/components/quotes/ArtworkCropEditor.tsx", "./src/components/commerce/StoreProductMockup.tsx", { raw: "mx-auto max-w-3xl p-4 sm:p-6 text-xl font-semibold" }] })]).process("@tailwind base;@tailwind components;@tailwind utilities;", { from: undefined });
const product = { id: "20000000-0000-4000-8000-000000000002", name: "Chaveiro dupla face", personalized: true,
  geometry: { shape: "circle", widthMm: 35, heightMm: 35, cornerStyle: "sharp", cornerRadiusMm: 0, rotationDegrees: 0, allowPrintRotation: true }, margins: { bleedMm: 2, safeMarginMm: 2 }, artworkOptions: { doubleSided: true, rimColor: "black" } };
const lineId = "10000000-0000-4000-8000-000000000001";
const images = [];
for (const background of ["#087f8c", "#f6a622"]) images.push(await sharp({ create: { width: 500, height: 500, channels: 4, background } }).png().toBuffer());
let reviewed = 1, requested = false, requests = 0, approved = new Set();
let revisions = { front: 3, back: 3 }, changes = [], mutations = [];
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/fixture/reset") { reviewed = 1; requested = false; requests = 0; approved = new Set(); revisions = { front: 3, back: 3 }; changes = []; mutations = []; return res.end("ok"); }
  if (url.pathname === "/fixture/ready") { reviewed = 2; return res.end("ok"); }
  if (url.pathname.endsWith("/proofs")) {
    if (url.searchParams.has("asset")) { res.setHeader("content-type", "image/png"); return res.end(images[url.searchParams.get("side") === "back" ? 1 : 0]); }
    res.setHeader("content-type", "application/json");
    if (req.method === "POST") {
      let body = ""; for await (const chunk of req) body += chunk;
      const data = JSON.parse(body);
      if (['reopen', 'source'].includes(data.action)) {
        assert.equal(data.revision, revisions[data.side]); assert.ok(data.note.length >= 10);
        if (approved.has(data.side)) assert.equal(data.confirmApprovedChange, true);
        if (data.action === 'source') assert.ok(data.dataUrl.startsWith('data:image/png;base64,'));
        approved.delete(data.side); revisions[data.side]++; reviewed = 1; mutations.push(data);
        changes.push({ action: data.action, revision: revisions[data.side], actorId: 'internal-user', actorName: 'Maria da produção', note: data.note, changedAt: new Date().toISOString(), previouslyApproved: true });
        return res.end(JSON.stringify({ revision: revisions[data.side] }));
      }
      if (data.action === "request_review") { assert.equal(data.proofs.length, 2); assert.equal(reviewed, 2); assert.equal(requested, false); requested = true; requests++; return res.end(JSON.stringify({ ok: true, status: "pending" })); }
      assert.equal(data.action, "approve"); approved.add(data.side); return res.end(JSON.stringify({ revision: 3 }));
    }
    const admin = url.pathname.startsWith("/admin");
    return res.end(JSON.stringify({ editable: true, ...(admin ? { canOverrideApproval: true } : {}), proofs: ["front", "back"].map((side, index) => ({ lineId, side, product, revision: revisions[side], artworkName: "Campanha", quantity: 3, prepared: admin || requested, reviewedAt: index < reviewed ? new Date().toISOString() : null, approvedAt: approved.has(side) ? new Date().toISOString() : null, crop: null, ...(admin ? { changes } : {}) })),
      ...(admin ? { review: { total: 2, reviewed, approved: approved.size, ready: reviewed === 2, recipientEmail: "cliente@example.test", blockedReason: null, notification: requested ? { status: "pending", sentAt: null, requestedAt: new Date().toISOString() } : null } } : {}) }));
  }
  if (url.pathname === "/fixture/count") return res.end(String(requests));
  if (url.pathname === "/app.js") { res.setHeader("content-type", "text/javascript"); return res.end(bundle.outputFiles[0].contents); }
  if (url.pathname === "/app.css") { res.setHeader("content-type", "text/css"); return res.end(bundle.outputFiles.find(file => file.path.endsWith('.css'))?.contents ?? ''); }
  if (url.pathname === "/utilities.css") { res.setHeader("content-type", "text/css"); return res.end(utilities.css); }
  res.setHeader("content-type", "text/html; charset=utf-8"); res.end('<!doctype html><html lang="pt-BR"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/utilities.css"><link rel="stylesheet" href="/app.css"><style>body{background:#0b0b0d;color:#e4e4e7;font-family:system-ui;--surface:#18181b;--ink:#fafafa;--muted:#a1a1aa;--line:#3f3f46;--highlight:#6ee7b7}input{color-scheme:dark}</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>');
});
await new Promise((done, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", done); });
const require = createRequire(import.meta.url), { chromium } = require(process.env.COMMERCE_PLAYWRIGHT_PATH || "playwright");
const base = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.COMMERCE_BROWSER_EXECUTABLE || undefined, args: ["--no-sandbox", "--disable-dev-shm-usage", "--renderer-process-limit=1", "--js-flags=--max-old-space-size=128"] });
  const page = await browser.newPage(), errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 }); await page.request.get(`${base}/fixture/reset`);
    await page.goto(base, { waitUntil: "networkidle" });
    const request = page.getByRole("button", { name: "Solicitar aprovação de todas as artes", exact: true });
    await request.waitFor(); assert.equal(await request.isDisabled(), true);
    await page.request.get(`${base}/fixture/ready`); await page.getByRole("button", { name: "Atualizar provas", exact: true }).click();
    await request.click();
    const modal = page.getByRole("dialog"); await modal.waitFor();
    assert.match(await modal.textContent(), /um único e-mail/); assert.match(await modal.textContent(), /cliente@example.test/);
    const bounds = await modal.boundingBox(); assert.ok(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= width && bounds.y + bounds.height <= 900);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await page.screenshot({ path: `/tmp/commerce-artwork-invite-${width}.png` });
    await modal.getByRole("button", { name: "Enviar convite ao cliente", exact: true }).click();
    await page.getByRole("button", { name: "Envio solicitado", exact: true }).waitFor();
    await page.reload({ waitUntil: "networkidle" }); assert.equal(await page.getByRole("button", { name: "Envio solicitado", exact: true }).isDisabled(), true);
    assert.equal(await (await page.request.get(`${base}/fixture/count`)).text(), "1");
    await page.goto(`${base}/?buyer=1&artes=aprovar#artes-do-pedido`, { waitUntil: "networkidle" });
    for (let index = 0; index < 2; index++) {
      await page.getByRole("button", { name: "Visualizar prova", exact: true }).first().click();
      await page.getByRole("button", { name: "Revisar e aprovar esta versão", exact: true }).click();
      const review = page.getByRole("dialog"); await review.waitFor();
      await page.waitForFunction(() => { const button = [...document.querySelectorAll('[role="dialog"] button')].find(button => button.textContent.includes("Confirmar aprovação")); return button && !button.disabled; });
      const colors = await review.locator("canvas").evaluateAll(canvases => canvases.map(canvas => Array.from(canvas.getContext("2d").getImageData(Math.round(canvas.width * .5), Math.round(canvas.height * .67), 1, 1).data)));
      assert.equal(colors.length, 2); assert.ok(colors[0][1] > colors[0][0] && colors[1][0] > colors[1][1], "Both product faces must show their independently selected artworks");
      if (!index) await page.screenshot({ path: `/tmp/commerce-artwork-buyer-review-${width}.png` });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
      await review.getByRole("button", { name: "Confirmar aprovação", exact: true }).click(); await review.waitFor({ state: "hidden" });
    }
    assert.equal(await (await page.request.get(`${base}/fixture/count`)).text(), "1", "Customer approvals must not send new invitations");
    await page.goto(base, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Alterar arte aprovada', exact: true }).first().click();
    const reopen = page.getByRole('dialog');
    const save = reopen.getByRole('button', { name: 'Reabrir e editar arte', exact: true });
    assert.equal(await save.isDisabled(), true);
    await reopen.getByLabel('Motivo da alteração').fill('Cliente pediu correção da marca por WhatsApp.');
    await reopen.getByRole('checkbox').check();
    assert.equal(await reopen.evaluate(element => element.scrollWidth > element.clientWidth + 1), false);
    await page.screenshot({ path: `/tmp/commerce-approved-artwork-reopen-${width}.png` });
    await save.click();
    await page.getByRole('button', { name: 'Fechar enquadramento', exact: true }).click();
    await page.getByText('Última alteração: Maria da produção').first().waitFor();
    await page.getByRole('button', { name: 'Substituir imagem', exact: true }).last().click();
    const replace = page.getByRole('dialog');
    await replace.getByLabel(/Nova imagem/).setInputFiles({ name: 'nova-marca.png', mimeType: 'image/png', buffer: images[0] });
    await replace.getByLabel('Motivo da alteração').fill('Cliente enviou um arquivo novo para o verso.');
    await replace.getByRole('checkbox').check();
    await page.screenshot({ path: `/tmp/commerce-approved-artwork-replace-${width}.png` });
    await replace.getByRole('button', { name: 'Salvar nova arte', exact: true }).click();
    await page.getByRole('button', { name: 'Fechar enquadramento', exact: true }).click();
    assert.deepEqual(mutations.map(item => [item.action, item.side]), [['reopen', 'front'], ['source', 'back']]);
    assert.equal(approved.size, 0);
    assert.equal(requests, 1, 'Staff changes must not send review invitations automatically');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
  }
  assert.deepEqual(errors, []);
  console.log("Artwork batch review browser passed: explicit single invitation, confirmation, persistent duplicate protection, buyer deep link and front/back approval at 1440/390/320px.");
} finally { await browser?.close(); await new Promise(done => server.close(done)); }
