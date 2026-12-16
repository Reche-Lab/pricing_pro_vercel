import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { build, stop } from "esbuild";
import postcss from "postcss";
import tailwind from "tailwindcss";

const root = process.cwd();
const bundle = await build({ stdin: { loader: "tsx", resolveDir: root, contents: `
import React,{useState}from'react';import{createRoot}from'react-dom/client';import{CommerceOrderFiscalReview}from'./src/components/commerce/CommerceOrderFiscalReview';
function App(){const[open,setOpen]=useState(false),[resumed,setResumed]=useState(false);return <main className="min-h-screen bg-zinc-950 p-5 text-zinc-100"><header className="border-b border-zinc-800 pb-5 font-semibold">Ground Shop · Pedidos</header><section className="mx-auto max-w-4xl space-y-4 py-6"><h1 className="text-xl font-semibold">Pedido #9037920a</h1><p className="text-sm text-amber-200">Nota fiscal rejeitada · Confira os dados fiscais.</p><button className="min-h-11 rounded-md border border-cyan-800 px-4 text-sm text-cyan-100" onClick={()=>setOpen(true)}>Consultar e corrigir dados fiscais</button>{resumed?<p role="status">Retomada solicitada</p>:null}</section>{open?<CommerceOrderFiscalReview endpoint="/api/test/fiscal" onClose={()=>setOpen(false)} onChecked={done=>{if(done){setOpen(false);setResumed(true)}}}/>:null}</main>};createRoot(document.getElementById('root')).render(<App/>);` }, bundle: true, write: false, outfile: "app.js", format: "iife", jsx: "automatic", alias: { "@": resolve(root, "src") }, define: { "process.env.NODE_ENV": '"production"' } });
stop();
const utility = await postcss([tailwind({ content: ["./src/components/commerce/CommerceOrderFiscalReview.tsx", { raw: 'min-h-screen bg-zinc-950 p-5 text-zinc-100 border-b border-zinc-800 pb-5 font-semibold mx-auto max-w-4xl space-y-4 py-6 text-xl text-sm text-amber-200 min-h-11 rounded-md border border-cyan-800 px-4 text-cyan-100' }] })]).process("@tailwind base;@tailwind components;@tailwind utilities;", { from: undefined });
const js = bundle.outputFiles.find(file => file.path.endsWith(".js")).contents;
const server = createServer((request, response) => {
  if (request.url === "/app.js") { response.setHeader("content-type", "text/javascript"); return response.end(js); }
  if (request.url === "/style.css") { response.setHeader("content-type", "text/css"); return response.end(utility.css); }
  response.setHeader("content-type", "text/html; charset=utf-8"); response.end('<!doctype html><html lang="pt-BR"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"></head><body><div id="root"></div><script src="/app.js"></script></body></html>');
});
await new Promise((done, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", done); });
const base = `http://127.0.0.1:${server.address().port}`;
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || "/home/inngage/.npm/_npx/e41f203b7505f1fb/node_modules/playwright");
let browser;
try {
  browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--renderer-process-limit=1", "--js-flags=--max-old-space-size=96"] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errors = [], actions = [];
  page.on("pageerror", error => errors.push(error.message));
  const party = { name: "GROUND COMÉRCIO E SERVIÇOS LTDA", stateRegistration: "", state: "SP" };
  let review = { document: "11222333000181", billing: party, contact: party, customerId: "11", invoice: { id: "33", number: "224", status: 5, party }, editable: true, blockedReason: "", canResume: false, reviewToken: "a".repeat(64) };
  await page.route("**/*", async route => {
    const request = route.request();
    if (new URL(request.url()).origin !== base) return route.abort();
    if (new URL(request.url()).pathname === "/api/test/fiscal") {
      if (request.method() === "GET") return route.fulfill({ json: { fiscalReview: review } });
      const body = request.postDataJSON(); actions.push(body);
      if (body.action === "lookup") return route.fulfill({ json: { status: "found", company: { document: review.document, name: party.name, state: "SP", status: "ATIVA", source: "cnpj_ws", registrations: [{ state: "SP", number: "110042490114" }] } } });
      if (body.action === "update") {
        assert.equal(body.confirmed, true); assert.ok(body.note.length >= 5); assert.equal(body.fields.stateRegistration, "110042490114");
        review = { ...review, billing: { ...party, ...body.fields }, contact: { ...party, ...body.fields }, reviewToken: "b".repeat(64) };
        return route.fulfill({ json: { fiscalReview: review, resumed: false } });
      }
      assert.equal(body.action, "resume"); assert.equal(body.confirmed, true);
      return route.fulfill({ json: { fiscalReview: review, resumed: true } });
    }
    return route.continue();
  });
  await page.goto(base); await page.getByRole("button", { name: "Consultar e corrigir dados fiscais" }).click();
  await page.getByRole("button", { name: "Consultar CNPJ e IE" }).click(); await page.getByRole("button", { name: "Usar dados consultados" }).click();
  assert.equal(await page.getByLabel("Inscrição estadual", { exact: true }).inputValue(), "110042490114");
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 });
    const modal = page.getByRole("dialog", { name: "Dados fiscais do pedido" }), bounds = await modal.boundingBox();
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width + 1 && bounds.height <= 925);
    assert.equal(await modal.evaluate(element => element.scrollWidth > element.clientWidth + 1), false, `${width}px modal must not overflow horizontally`);
    await modal.evaluate(element => { element.scrollTop = 0; });
    await page.screenshot({ path: `/tmp/order-fiscal-${width}.png` });
    await modal.evaluate(element => { element.scrollTop = element.scrollHeight; });
    await page.screenshot({ path: `/tmp/order-fiscal-footer-${width}.png` });
  }
  await page.getByLabel("Motivo da correção ou retomada").fill("Cliente confirmou a inscrição estadual para faturamento.");
  await page.getByRole("checkbox", { name: /Confirmo os dados/ }).check(); await page.getByRole("button", { name: "Salvar e conferir cadastro" }).click();
  await page.getByText(/Nenhuma nota foi recriada ou emitida por esta atualização/).waitFor();
  assert.equal(actions.filter(action => action.action === "resume").length, 0);
  assert.equal(await page.getByRole("button", { name: "Retomar integração" }).count(), 0);
  review = { ...review, invoice: { ...review.invoice, status: 1, party: review.billing }, canResume: true, reviewToken: "c".repeat(64) };
  await page.getByRole("button", { name: "Consultar novamente" }).click();
  await page.getByRole("checkbox", { name: /Conferi os dados no Olist/ }).check(); await page.getByRole("button", { name: "Retomar integração" }).click();
  await page.getByText("Retomada solicitada", { exact: true }).waitFor();
  assert.deepEqual(actions.map(action => action.action), ["lookup", "update", "resume"]); assert.ok(actions.every(action => !action.document && !action.invoiceId && !action.tenantId)); assert.deepEqual(errors, []);
  console.log("Fiscal correction: desktop/mobile dialog, consultation, explicit save, rejected-note preservation and separate resume verified with simulated APIs.");
} finally { await browser?.close(); await new Promise(done => server.close(done)); }
