import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { build, stop } from "esbuild";
import postcss from "postcss";
import tailwind from "tailwindcss";
import { PDFDocument } from "pdf-lib";

const root = process.cwd(), quoteId = "11111111-1111-4111-8111-111111111111";
const bundle = await build({ stdin: { loader: "tsx", resolveDir: root, contents: `
import React from'react';import{createRoot}from'react-dom/client';import{CommerceOrderProduction}from'./src/components/commerce/CommerceOrderProduction';import{ArtworkProductionPanel}from'./src/components/quotes/ArtworkProductionPanel';
const quote=new URLSearchParams(location.search).get('view')==='quote';const order={id:'${quoteId}',payment_status:'paid',fulfillment_status:'production',payment_environment:'production',required_artworks:1,prepared_artworks:1,approved_artworks:1,provider:'manual'};
const items=[{id:'item',description:'Botton personalizado 35 mm',quantity:10,print_shape:'circle',print_width_mm:'35',print_height_mm:'35',artworks:[{id:'art',file_name:'Campanha.png',artwork_name:'Ground Shop',approval_status:'approved',is_active:true,production_quantity:10,prepared_data_url:'/source.png',data_url:'/source.png',target_shape:'circle',target_width_mm:'35',target_height_mm:'35'}]}];
createRoot(document.getElementById('root')).render(<main className="min-h-screen bg-zinc-950 p-4 text-zinc-100"><div className="mx-auto max-w-3xl"><header className="mb-5 border-b border-zinc-800 pb-4"><strong>Ground Shop</strong><h1 className="mt-2 text-xl font-semibold">{quote?'Orçamento':'Pedido'} #11111111</h1><p className="mt-2 text-sm text-zinc-400">Botton personalizado · 10 unidades · R$ 50,00</p></header>{quote?<ArtworkProductionPanel quoteId="${quoteId}" items={items}/>:<CommerceOrderProduction order={order} canManage={false}/>}</div></main>);` }, bundle: true, write: false, outfile: "app.js", format: "iife", jsx: "automatic", loader: { ".module.css": "local-css" }, alias: { "@": resolve(root, "src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [{ name: "next-adapters", setup(builder) {
  builder.onResolve({ filter: /^next\/(navigation|link|dynamic)$/ }, args => ({ path: args.path, namespace: "next-adapter" }));
  builder.onLoad({ filter: /.*/, namespace: "next-adapter" }, args => ({ loader: "js", resolveDir: root, contents: args.path.endsWith("navigation") ? "const router={refresh(){}};export const useRouter=()=>router;export const usePathname=()=>'/test';" : args.path.endsWith("dynamic") ? "export default()=>()=>null;" : "import React from'react';export default({href,children,...rest})=>React.createElement('a',{...rest,href},children);" }));
} }] });
stop();
const utilities = await postcss([tailwind({ content: ["./src/components/quotes/{ProductionPrintExtras,ProductionPdfActions,ArtworkProductionPanel,ArtworkPdfPreview,ArtworkCropEditor,ArtworkBackgroundControls,useArtworkExitGuard}.tsx", "./src/components/commerce/CommerceOrderProduction.tsx", { raw: "min-h-screen bg-zinc-950 p-4 text-zinc-100 mx-auto max-w-3xl mb-5 border-b border-zinc-800 pb-4 mt-2 text-xl font-semibold text-sm text-zinc-400" }] })]).process("@tailwind base;@tailwind components;@tailwind utilities;", { from: undefined });
const files = new Map(bundle.outputFiles.map(file => [`/${file.path.split("/").at(-1)}`, file.contents]));
const pdf = await PDFDocument.create(); pdf.addPage(); const pdfBytes = Buffer.from(await pdf.save());
const geometry = { shape: "circle", widthMm: 35, heightMm: 35, cornerStyle: "sharp", cornerRadiusMm: 0, rotationDegrees: 0, allowPrintRotation: true };
const products = [
  { id: "22222222-2222-4222-8222-222222222222", name: "Chaveiro de uma face · 35 mm", geometry, margins: { bleedMm: 2, safeMarginMm: 2 } },
  { id: "33333333-3333-4333-8333-333333333333", name: "Chaveiro personalizado de duas faces · 48 mm", geometry: { ...geometry, widthMm: 48, heightMm: 48 }, margins: { bleedMm: 2, safeMarginMm: 2 }, doubleSided: true },
];
const requests = [], errors = [];
const server = createServer(async (request, response) => {
  const url = new URL(request.url, "http://localhost"), path = url.pathname;
  if (files.has(path)) { response.setHeader("content-type", path.endsWith(".js") ? "text/javascript" : "text/css"); return response.end(files.get(path)); }
  if (path === "/utilities.css") { response.setHeader("content-type", "text/css"); return response.end(utilities.css); }
  if (path === "/source.png" || path === "/prepared.png" || path.startsWith("/mockups/")) {
    const target = path === "/source.png" || path === "/prepared.png" ? resolve(root, "public/brands/ground-shop.jpeg") : resolve(root, `public${path}`);
    if (!target.startsWith(`${root}/public/`)) { response.statusCode = 404; return response.end(); }
    try { response.setHeader("content-type", path === "/source.png" || path === "/prepared.png" ? "image/jpeg" : "image/png"); return response.end(await readFile(target)); } catch { response.statusCode = 404; return response.end(); }
  }
  if (path.endsWith("/production-extras") || path.endsWith("/production/extras")) {
    response.setHeader("content-type", "application/json"); return response.end(JSON.stringify({ products, sources: [{ id: path.includes("/orders/") ? "line:front" : "art", revision: "revision", label: "Botton 35 mm · Ground Shop · Frente", quantity: 10, imageUrl: "/prepared.png", preparedUrl: "/prepared.png" }] }));
  }
  if (path.endsWith("/production")) { response.setHeader("content-type", "application/json"); return response.end(JSON.stringify({ printJobs: [], profile: { drawCutLines: true } })); }
  if (path.endsWith("/files") || path.endsWith("/production/pdf")) {
    const chunks = []; for await (const chunk of request) chunks.push(chunk);
    requests.push({ url: url.href, method: request.method, extras: chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null });
    response.setHeader("content-type", "application/pdf"); response.setHeader("x-production-copies", "19"); response.setHeader("x-production-pages", "3"); return response.end(pdfBytes);
  }
  response.setHeader("content-type", "text/html; charset=utf-8"); response.end('<!doctype html><html lang="pt-BR"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/utilities.css"><link rel="stylesheet" href="/app.css"></head><body><div id="root"></div><script src="/app.js"></script></body></html>');
});
await new Promise((done, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", done); });
const base = `http://127.0.0.1:${server.address().port}`;
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || "/home/inngage/.npm/_npx/e41f203b7505f1fb/node_modules/playwright");
let browser;
try {
  browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--renderer-process-limit=1", "--js-flags=--max-old-space-size=96"] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.on("pageerror", error => errors.push(error.message));
  for (const view of ["order", "quote"]) {
    await page.goto(`${base}/?view=${view}`);
    if (view === "quote") await page.getByRole("button", { name: /Produção de artes/ }).click();
    await page.getByText("Reservas e brindes na impressão", { exact: true }).click();
    const separateSheets = page.getByRole("checkbox", { name: "Imprimir reservas e brindes em folhas separadas" });
    await separateSheets.waitFor(); assert.equal(await separateSheets.isChecked(), false);
    await page.getByRole("spinbutton", { name: /Cópias extras/ }).fill("3");
    await page.getByRole("button", { name: "Adicionar brinde" }).click();
    await page.getByRole("article", { name: "Brinde 1" }).getByRole("combobox").first().selectOption(products[1].id);
    await page.getByRole("spinbutton", { name: "Quantidade do brinde 1" }).fill("3");
    assert.deepEqual(await page.getByRole("article", { name: "Brinde 1" }).locator("svg image").evaluateAll(images => images.map(image => image.getAttribute("href"))), ["/prepared.png", "/prepared.png"]);
    await page.getByText("9 impressões extras neste PDF", { exact: true }).waitFor();
    assert.equal(await page.getByText("Compra: 10 impressões", { exact: true }).count(), 1);
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 1000 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
      const gift = page.getByRole("article", { name: "Brinde 1" }); await gift.scrollIntoViewIfNeeded();
      assert.equal(await gift.evaluate(element => element.scrollWidth > element.clientWidth + 1), false);
      await page.screenshot({ path: `/tmp/print-extras-${view}-${width}.png`, fullPage: true });
    }
    await page.getByRole("button", { name: "Ajustar imagem ao brinde" }).first().click();
    await page.getByRole("button", { name: "Aplicar ao brinde" }).waitFor();
    assert.equal(await page.locator('svg[aria-label^="Brinde "] image').getAttribute("href"), "/prepared.png");
    await page.waitForFunction(() => Array.from(document.querySelectorAll("canvas")).some(canvas => {
      if (!canvas.width || !canvas.height) return false;
      const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      const colors = new Set(); for (let i = 0; i < data.length; i += 64) if (data[i + 3] > 0) colors.add(`${data[i]},${data[i + 1]},${data[i + 2]}`); return colors.size > 10;
    }));
    const pixels = await page.locator("canvas").first().evaluate(canvas => {
      const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      const colors = new Set(); for (let i = 0; i < data.length; i += 64) if (data[i + 3] > 0) colors.add(`${data[i]},${data[i + 1]},${data[i + 2]}`); return colors.size;
    });
    assert.ok(pixels > 10, "The real product mockup must render the artwork and hardware.");
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 1000 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
      await page.screenshot({ path: `/tmp/print-extras-crop-${view}-${width}.png` });
    }
    const zoom = page.getByRole("slider", { name: /Zoom/ }); await zoom.evaluate(input => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "1.5"); input.dispatchEvent(new Event("input", { bubbles: true })); input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await page.getByRole("button", { name: "Aplicar ao brinde" }).click();
    await page.getByRole("button", { name: view === "order" ? "Baixar PDF de produção" : "Baixar PDF", exact: true }).click();
    await page.waitForTimeout(250);
    const action = requests.at(-1); assert.equal(action.method, "POST"); assert.equal(action.extras.reserves[0].quantity, 3); assert.equal(action.extras.gifts[0].quantity, 3);
    assert.equal(action.extras.separateSheets, false);
    assert.equal(action.extras.gifts[0].front.frame.scale, 1.5); assert.equal(action.extras.gifts[0].back.frame.scale, 1);
    await separateSheets.check();
    await page.getByText("9 impressões extras neste PDF", { exact: true }).waitFor();
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 1000 });
      await separateSheets.scrollIntoViewIfNeeded();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
      await page.screenshot({ path: `/tmp/print-extras-separate-${view}-${width}.png`, fullPage: true });
    }
    await page.getByRole("button", { name: view === "order" ? "Baixar PDF de produção" : "Baixar PDF", exact: true }).click();
    await page.waitForTimeout(250);
    assert.equal(requests.at(-1).extras.separateSheets, true);
    assert.deepEqual(requests.at(-1).extras.reserves, action.extras.reserves);
    assert.deepEqual(requests.at(-1).extras.gifts, action.extras.gifts);
    if (view === "quote") {
      await page.getByRole("button", { name: "Visualizar folhas", exact: true }).click(); await page.getByTitle("Pré-visualização do PDF de produção").waitFor();
      assert.equal(requests.at(-1).extras.separateSheets, true);
      await page.getByRole("dialog", { name: "Pré-visualização A4" }).getByRole("button", { name: "Baixar PDF", exact: true }).click(); await page.waitForTimeout(250);
      assert.equal(requests.at(-1).method, "POST"); assert.equal(requests.at(-1).extras.gifts[0].front.frame.scale, 1.5);
      assert.equal(requests.at(-1).extras.separateSheets, true);
      await page.getByRole("button", { name: "Fechar pré-visualização" }).click();
    } else {
      const popupEvent = page.waitForEvent("popup");
      const previewResponse = page.waitForResponse(response => response.url().includes("/files?") && response.request().method() === "POST");
      await page.getByRole("button", { name: "Visualizar folhas A4", exact: true }).click();
      const popup = await popupEvent; await previewResponse;
      assert.equal(requests.at(-1).extras.separateSheets, true); await popup.close();
    }
    await separateSheets.uncheck(); assert.equal(await separateSheets.isChecked(), false);
  }
  assert.deepEqual(errors, []);
  console.log("Orders and quotes: shared sheets by default, optional separate sheets retained in preview/download, unchanged extras and framing, and no horizontal overflow at 1440/390/320px with simulated APIs.");
} finally { await browser?.close(); await new Promise(done => server.close(done)); }
