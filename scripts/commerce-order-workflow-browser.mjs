import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { readFile } from "node:fs/promises";
import { build, stop } from "esbuild";
import postcss from "postcss";
import tailwind from "tailwindcss";

const root = fileURLToPath(new URL("../", import.meta.url));
const bundle = await build({
  stdin: { resolveDir: root, loader: "tsx", sourcefile: "order-progress-fixture.tsx", contents: `
    import React,{useState} from 'react';import{createRoot}from'react-dom/client';
    import{CommerceOrderWorkflow}from'./src/components/commerce/CommerceOrderWorkflow';
    import{CommerceOrderArtworks}from'./src/components/commerce/CommerceOrderArtworks';
    import s from './src/components/commerce/order-progress.module.css';
    const scenario=new URLSearchParams(location.search).get('stage')||'production';
    const order={id:'00000000-0000-4000-8000-000000000001',customer_name:'Empresa cliente · Campanha de fim de ano',payment_status:'paid',payment_environment:scenario==='test'?'test':'production',fulfillment_status:scenario==='ready'?'received':'production',provider:'manual',required_artworks:2,prepared_artworks:2,approved_artworks:scenario==='artworks'?1:2,total_cents:17500,item_count:2};
    const proofs=[0,1].map(index=>({lineId:'line-'+index,side:'front',product:{id:'product-'+index,name:index?'Espelho personalizado 5,5 cm':'Botton personalizado 3,5 cm',geometry:null,margins:{}},revision:3,prepared:true,approvedAt:scenario==='artworks'&&index?null:'2026-12-01T12:00:00Z',reviewedAt:'2026-12-01T12:00:00Z',quantity:index?20:50,artworkName:index?'Arte do evento':'Marca da empresa',productionNotes:index?'':'Conferir a centralização da marca antes da impressão.'}));
    let olist={configured:!['manual','pickup'].includes(scenario),enabled:true,autoInvoice:true,autoDispatch:true,job:{status:'waiting',customer_id:'11',sales_order_id:'22',production_completed_at:null,invoice_status:null}};
    if(['invoice','shipping','label','cart','generating'].includes(scenario))olist.job={...olist.job,production_completed_at:'now',status:scenario==='invoice'?'pending':'done',invoice_id:'33',invoice_status:scenario==='invoice'?4:6,invoice_number:'78',invoice_link:scenario==='invoice'?null:'https://erp.tiny.com.br/nota-test',expedition_id:scenario==='invoice'?null:'44'};
    if(scenario==='error')olist.job={...olist.job,status:'blocked',error_code:'olist_oauth_invalid',last_error:'Reconecte o Olist para continuar. As etapas concluídas foram preservadas.',debug_id:'reference-test'};
    let shipping={shipping:scenario==='label'?{id:'s',status:'label_ready',label_url:'https://www.melhorenvio.com.br/print/test',tracking_code:'AA123456789BR',tracking_url:'https://www.melhorrastreio.com.br/test',parcels:[]}:scenario==='cart'||scenario==='generating'?{id:'s',status:scenario==='cart'?'cart':'generating',purchase_cents:2500,parcels:[]}:null,readiness:{eligible:true,reason:null},contracted:{name:'Correios · SEDEX',priceCents:2500},fiscal:{productionReady:true,productionSource:'olist',invoiceKey:'1'.repeat(44),senderStateRegister:'ISENTO'},notifications:{pending:0,failed:0}};
    let invoiceEmail={storeName:'Ground Shop',senderEmail:'loja@example.test',recipientEmail:'faturamento@example.test',invoiceNumber:'78',invoiceSeries:'4',olistEmailRequestedAt:'2026-12-09T12:00:00Z',canSend:true,disabledReason:null,reviewToken:'a'.repeat(64),notification:null};
    window.__mutations=[];const originalFetch=window.fetch;
    window.fetch=async(input,options={})=>{
      const path=String(input);if(!path.startsWith('/api/commerce/admin/orders/'))return originalFetch(input,options);
      if(path.endsWith('/invoice-email')){if(options.method==='POST'){window.__mutations.push({path,body:JSON.parse(options.body)});invoiceEmail={...invoiceEmail,canSend:false,notification:{status:'pending',sentAt:null}};return Response.json({queued:true,context:invoiceEmail});}return Response.json(invoiceEmail);}
      if(path.endsWith('/artworks')){if(options.method==='POST')window.__mutations.push({path,body:JSON.parse(options.body)});return Response.json({proofs,editable:scenario==='artworks',canRelease:false,review:{total:2,reviewed:2,approved:order.approved_artworks,ready:true,reviewUrl:location.origin+'/cliente-aprovacao',notification:null}});}
      if(options.method==='POST'){
        const body=JSON.parse(options.body);window.__mutations.push({path,body});
        if(path.endsWith('/olist')){olist={...olist,job:{...olist.job,...(body.action==='invoice_early'?{early_invoice_requested_at:'now'}:{production_completed_at:'now'}),status:'pending'}};return Response.json(olist)}
        if(path.endsWith('/shipping'))return Response.json({...shipping,ok:true});
        return Response.json({ok:true});
      }
      return Response.json(path.endsWith('/olist')?olist:shipping);
    };
    function App(){return <div className="fixture"><header className="fixtureHeader">Pedido #GS001 · Ground Shop</header><CommerceOrderWorkflow order={order} canManage={scenario!=='readonly'} initialOlist={olist} pickup={scenario==='pickup'} melhorEnvio={['shipping','label','cart','generating'].includes(scenario)} deliveryDate="2026-12-10" shippingBlockedReason={null}
      history={<details className={s.history}><summary className={s.disclosure}><span className={s.disclosureText}><strong>Histórico do pedido</strong><small>Atualizações mais recentes</small></span></summary><ol className={s.timeline}>{['Artes revisadas pela equipe','Pagamento confirmado','Compra recebida'].map(text=><li key={text}><strong>{text}</strong><time>01/12/2026 · 09:00</time></li>)}</ol></details>}
      summary={<><h2 className={s.summaryHeading}>Resumo da compra</h2><dl className={s.priceLines}><div><dt>Produtos</dt><dd>R$ 150,00</dd></div><div><dt>Frete</dt><dd>R$ 25,00</dd></div></dl><p className={s.priceTotal}><span>Total da compra</span><strong>R$ 175,00</strong></p><details className={s.customerDetails}><summary>Cliente, faturamento e entrega</summary><p className="text-sm text-zinc-400">São Paulo · SP</p></details></>}>
      <section className={s.itemsSection}><header className={s.sectionHeading}><h2>Itens da compra</h2><span className={s.statusBadge} data-neutral="true">2 itens</span></header><div className={s.itemList}>{proofs.map((proof,index)=><article className={s.item} key={proof.lineId}><span className={s.itemIndex}>0{index+1}</span><div className={s.itemBody}><h3>{proof.product.name}</h3><p>{proof.quantity} unidades · {proof.artworkName}</p></div><strong>R$ 75,00</strong></article>)}</div></section>
      <CommerceOrderArtworks endpoint={'/api/commerce/admin/orders/'+order.id+'/artworks'} admin/>
    </CommerceOrderWorkflow></div>};
    createRoot(document.getElementById('root')).render(<App/>);
  ` }, bundle: true, write: false, outfile: "app.js", format: "iife", jsx: "automatic",
  alias: { "@": resolve(root, "src") }, loader: { ".module.css": "local-css" }, define: { "process.env.NODE_ENV": '"production"' },
  plugins: [{ name: "isolated-order", setup(builder) {
    builder.onResolve({ filter: /^next\/(link|navigation|dynamic)$/ }, args => ({ path: args.path, namespace: "fixture" }));
    builder.onResolve({ filter: /\/ArtworkGuidedStudio$/ }, args => ({ path: args.path, namespace: "fixture" }));
    builder.onResolve({ filter: /\/(OlistReconnectBoundary|MelhorEnvioReconnectBoundary)$/ }, args => ({ path: args.path, namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ resolveDir: root, loader: "js", contents: args.path === "next/link"
      ? "import React from'react';export default function Link({children,prefetch,...props}){return React.createElement('a',props,children)}"
      : args.path === "next/navigation" ? "export const useRouter=()=>({refresh:()=>{}})"
      : args.path === "next/dynamic" ? "export default ()=>()=>null"
      : args.path.endsWith("ArtworkGuidedStudio") ? "export const ArtworkGuidedStudio=()=>null"
      : "export function OlistReconnectBoundary({children}){return children}export function MelhorEnvioReconnectBoundary({children}){return children}" }));
  } }],
});
stop();
const utilities = await postcss([tailwind({ content: ["CommerceOrderWorkflow", "CommerceOrderProduction", "CommerceOrderOlist", "CommerceOrderShipping", "CommerceOrderArtworks", "CommerceInvoiceEmailAction", "LibraryUI"].map(name => resolve(root, `src/components/commerce/${name}.tsx`)) })]).process("@tailwind base;@tailwind utilities;", { from: undefined });
const assets = new Map(bundle.outputFiles.map(file => [`/${file.path.split("/").at(-1)}`, file.contents]));
assets.set("/utilities.css", utilities.css);
const html = '<!doctype html><html lang="pt-BR"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/utilities.css"><link rel="stylesheet" href="/app.css"><style>body{margin:0;background:#09090b;color:#f4f4f5;font-family:Inter,system-ui,sans-serif}.fixture{max-width:1240px;margin:auto;padding:24px}.fixtureHeader{font-weight:650;font-size:22px;margin-bottom:20px}button,summary{cursor:pointer}input,textarea{font-size:16px}.space-y-4>*+*{margin-top:16px}@media(max-width:600px){.fixture{padding:16px}.fixtureHeader{font-size:18px}}</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>';
const artworkImage = await readFile(resolve(root,"public/mockups/botton-25mm-v1/base-frente.png"));
const server = createServer((request, response) => {
  const path = new URL(request.url, "http://127.0.0.1").pathname;
  if(path.endsWith('/artworks')&&new URL(request.url,'http://127.0.0.1').searchParams.has('asset')){response.setHeader('content-type','image/png');return response.end(artworkImage);}
  response.setHeader("content-type", path.endsWith(".css") ? "text/css" : path.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8");
  response.end(assets.get(path) ?? html);
});
await new Promise(done => server.listen(0, "127.0.0.1", done));
const base = `http://127.0.0.1:${server.address().port}`;
if (process.argv.includes("--serve")) console.log(`Order workflow preview (isolated, simulated operations): ${base}`);
else {
  const productionFocusOnly = process.argv.includes("--production-focus");
  const invoiceEmailOnly = process.argv.includes("--invoice-email");
  const require = createRequire(import.meta.url);
  const { chromium } = require(process.env.COMMERCE_PLAYWRIGHT_PATH || "playwright");
  let browser;
  try {
    browser = await chromium.launch({ headless: true, executablePath: process.env.COMMERCE_BROWSER_EXECUTABLE || undefined, args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--renderer-process-limit=1", `--js-flags=--max-old-space-size=${productionFocusOnly ? 64 : 128}`] });
    const context = await browser.newContext({ reducedMotion: "reduce" });
    await context.route("**/*", route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
    const page = await context.newPage(), errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.setDefaultTimeout(10000);
    const viewports = productionFocusOnly || invoiceEmailOnly ? [[1280, 900], [390, 844]] : [[1440, 1000], [390, 844], [320, 740], [844, 390]];
    const stages = invoiceEmailOnly ? ["shipping"] : productionFocusOnly ? ["ready"] : ["artworks", "ready", "production", "invoice", "shipping", "label", "cart", "generating"];
    for (const [width, height] of viewports) for (const stage of stages) {
      await page.setViewportSize({ width, height });
      await page.goto(`${base}/?stage=${stage}`, { waitUntil: "networkidle" });
      const band = page.getByRole("region", { name: "Andamento e próxima ação do pedido" });
      await band.waitFor();
      if(stage==='artworks')await band.getByRole('link',{name:'Conferir artes'}).waitFor();
      if(stage==='generating') {
        await band.getByRole('button',{name:'Conferir geração da etiqueta'}).waitFor();
        assert.equal(await page.getByRole('button',{name:'Gerar etiqueta',exact:true}).count(),0);
        assert.equal(await page.getByRole('button',{name:'Comprar etiqueta de envio',exact:true}).count(),0);
      }
      if (stage === "production") await band.getByRole("button", { name: "Concluir produção e liberar NF-e" }).waitFor();
      if (stage === "shipping") await band.getByRole("button", { name: "Revisar envio" }).waitFor();
      if (stage === "cart") await band.getByRole("button", { name: "Comprar etiqueta de envio" }).waitFor();
      if (stage === "label") {
        await band.getByRole("button", { name: "Confirmar postagem" }).waitFor();
        await band.getByRole("link", { name: "Imprimir etiqueta" }).waitFor();
        assert.equal(await band.getByRole("button", { name: "AA123456789BR" }).count(), 1);
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
      assert.deepEqual(await page.evaluate(() => window.__mutations), []);
      assert.equal(await page.getByRole('navigation',{name:'Áreas do pedido'}).count(),1);
      assert.equal(await page.getByRole('progressbar',{name:'Progresso do pedido'}).count(),1);
      assert.ok(await page.locator('#pedido-artes').evaluate(element=>Boolean(element.compareDocumentPosition(document.getElementById('pedido-producao'))&Node.DOCUMENT_POSITION_FOLLOWING)));
      await page.getByRole('button',{name:'Preparação e aprovação das artes',exact:true}).waitFor();
      await page.waitForFunction(()=>document.querySelectorAll('img[alt^="Arte de"]').length===2);
      for(const image of await page.locator('img[alt^="Arte de"]').all()){await image.scrollIntoViewIfNeeded();await image.evaluate(element=>element.decode());}
      assert.ok(await page.locator('img[alt^="Arte de"]').evaluateAll(images=>images.every(image=>image.complete&&image.naturalWidth>0)),'Artwork thumbnails must render');
      await page.evaluate(()=>window.scrollTo(0,0));
      await page.screenshot({ path: `/tmp/order-workflow-${stage}-${width}.png`, fullPage: true });
      if (invoiceEmailOnly) {
        await band.getByRole('button',{name:'Enviar nota por e-mail',exact:true}).click();
        const modal=page.getByRole('dialog',{name:'Enviar nota fiscal por e-mail',exact:true});
        await modal.getByText('loja@example.test',{exact:true}).waitFor();
        await modal.getByText('faturamento@example.test',{exact:true}).waitFor();
        assert.ok(await modal.getByText(/O envio desta nota fiscal já foi solicitado ao Olist/).isVisible());
        assert.deepEqual(await page.evaluate(()=>window.__mutations),[]);
        const bounds=await modal.boundingBox();
        assert.ok(bounds.x>=0&&bounds.x+bounds.width<=width+1&&bounds.y>=0&&bounds.y+bounds.height<=height+1);
        assert.equal(await modal.evaluate(element=>element.scrollWidth>element.clientWidth+1),false);
        await modal.screenshot({path:'/tmp/order-invoice-email-'+width+'.png'});
        await modal.getByRole('button',{name:'Enviar pelo e-mail da Ground Shop',exact:true}).click();
        await modal.getByText('Envio da nota pela loja na fila ou em andamento.',{exact:true}).waitFor();
        assert.deepEqual((await page.evaluate(()=>window.__mutations)).map(call=>call.body),[{confirm:true,reviewToken:'a'.repeat(64)}]);
        assert.equal(await band.getByRole('button',{name:'Envio da nota em andamento',exact:true}).isDisabled(),true);
        await modal.getByRole('button',{name:'Fechar',exact:true}).click();
      }
      if (stage === "ready") {
        await band.getByRole("button", { name: "Iniciar produção", exact: true }).click();
        const modal = page.getByRole("dialog", { name: "Iniciar produção", exact: true });
        await modal.getByRole("textbox", { name: "Observação" }).fill("Artes aprovadas e materiais conferidos");
        assert.deepEqual(await page.evaluate(() => window.__mutations), []);
        await modal.getByRole("button", { name: "Confirmar", exact: true }).click();
        await modal.waitFor({ state: "hidden" });
        const panel = page.getByRole("region", { name: "Produção e impressão", exact: true });
        const preview = panel.getByRole("link", { name: "Visualizar folhas A4" });
        await panel.getByText("Produção iniciada. Visualize ou baixe as folhas A4 para imprimir as artes.").waitFor();
        assert.equal(await preview.evaluate(element => document.activeElement === element), true);
        const bounds = await preview.boundingBox();
        assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= height + 1, "Print action must be visible after production starts");
        assert.equal(context.pages().length, 1, "Do not open the PDF automatically");
        assert.deepEqual((await page.evaluate(() => window.__mutations)).map(call => call.body), [{ action: "production", note: "Artes aprovadas e materiais conferidos" }]);
        await panel.screenshot({ path: `/tmp/order-workflow-print-guidance-${width}.png` });
      }
      if (stage === "artworks") {
        const invoiceButton = band.getByRole('button', { name: 'Emitir NF-e antecipada' });
        assert.ok(await invoiceButton.isVisible());
        await invoiceButton.click();
        const modal = page.getByRole('dialog', { name: 'Antecipar emissão da nota fiscal' });
        const confirm = modal.getByRole('button', { name: 'Confirmar emissão antecipada' });
        assert.equal(await confirm.isDisabled(), true);
        assert.deepEqual(await page.evaluate(() => window.__mutations), []);
        await modal.getByRole('textbox', { name: 'Motivo da antecipação' }).fill('Cliente solicitou nota antes da produção');
        assert.equal(await confirm.isDisabled(), true);
        await modal.getByRole('checkbox').check();
        assert.equal(await confirm.isEnabled(), true);
        const bounds = await modal.boundingBox();
        assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width + 1 && bounds.y >= 0 && bounds.y + bounds.height <= height + 1);
        assert.equal(await modal.evaluate(element => element.scrollWidth > element.clientWidth + 1), false);
        await modal.screenshot({ path: `/tmp/order-workflow-early-invoice-${width}.png` });
        await confirm.click();
        await modal.waitFor({ state: 'hidden' });
        await band.getByRole('button', { name: 'Ver situação da NF-e' }).waitFor();
        await band.getByRole('link', { name: 'Conferir artes' }).waitFor();
        assert.equal(await page.getByText('Produção conferida para faturamento', { exact: true }).count(), 0);
        assert.deepEqual((await page.evaluate(() => window.__mutations)).map(call => call.body), [{ action: 'invoice_early', note: 'Cliente solicitou nota antes da produção', confirmEarlyInvoice: true }]);
      }
      if (stage === "cart") {
        await band.getByRole("button", { name: "Comprar etiqueta de envio" }).click();
        const modal = page.getByRole("dialog", { name: "Confirmar cobrança da etiqueta" });
        await modal.waitFor();
        assert.deepEqual(await page.evaluate(() => window.__mutations), []);
        const bounds = await modal.boundingBox();
        assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width + 1 && bounds.y >= 0 && bounds.y + bounds.height <= height + 1);
        assert.equal(await modal.evaluate(element => element.scrollWidth > element.clientWidth + 1), false);
        await modal.screenshot({ path: `/tmp/order-workflow-label-purchase-${width}.png` });
        await modal.getByRole("button", { name: "Fechar janela" }).click();
      }
      if (stage === "production") {
        await band.getByRole("button", { name: "Concluir produção e liberar NF-e" }).click();
        const modal = page.getByRole("dialog", { name: "Concluir produção e liberar faturamento" });
        assert.equal(await modal.getByRole("button", { name: "Confirmar", exact: true }).isDisabled(), true);
        await modal.getByRole("textbox", { name: "Observação" }).fill("Produção e embalagem conferidas");
        const bounds = await modal.boundingBox();
        assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width + 1 && bounds.y >= 0 && bounds.y + bounds.height <= height + 1);
        assert.equal(await modal.evaluate(element => element.scrollWidth > element.clientWidth + 1), false);
        await modal.screenshot({ path: `/tmp/order-workflow-confirm-${width}.png` });
        await modal.getByRole("button", { name: "Confirmar", exact: true }).click();
        await modal.waitFor({ state: "hidden" });
        assert.equal((await page.evaluate(() => window.__mutations)).length, 1);
      }
    }
    if (!productionFocusOnly && !invoiceEmailOnly) {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(`${base}/?stage=production`, { waitUntil: "networkidle" });
    await page.locator('.fixture').evaluate(element => { element.style.maxWidth = '840px'; });
    const summary = await page.getByRole('complementary', { name: 'Resumo financeiro e dados do cliente' }).boundingBox();
    const items = await page.locator('#pedido-artes').boundingBox();
    assert.ok(summary.y < items.y && Math.abs(summary.x - items.x) < 2, 'Narrow desktop workspaces must stack without overlapping the sidebar');
    const shortcuts = page.getByRole('navigation', { name: 'Áreas do pedido' });
    await shortcuts.getByRole('link', { name: 'Olist e fiscal' }).click();
    assert.equal(await page.locator('#pedido-integracoes details').first().getAttribute('open'), '');
    await shortcuts.getByRole('link', { name: 'Histórico' }).click();
    assert.equal(await page.locator('#pedido-historico details').getAttribute('open'), '');
    assert.deepEqual(await page.evaluate(() => window.__mutations), []);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await page.screenshot({ path: '/tmp/order-workflow-narrow-desktop.png', fullPage: true });
    for (const stage of ["error", "pickup", "manual", "test", "readonly"]) {
      await page.goto(`${base}/?stage=${stage}`, { waitUntil: "networkidle" });
      const band = page.getByRole("region", { name: "Andamento e próxima ação do pedido" });
      if (stage === "pickup") await band.getByRole("button", { name: "Confirmar retirada" }).waitFor();
      if (stage === "error") await band.getByRole("button", { name: "Reconectar Olist" }).waitFor();
      if (["test", "readonly"].includes(stage)) assert.equal(await band.getByRole("button").count(), 0);
      assert.deepEqual(await page.evaluate(() => window.__mutations), []);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    }
    }
    assert.deepEqual(errors, []);
    console.log(invoiceEmailOnly ? "Invoice email confirmation verified on desktop/mobile: Olist notice, sender and billing recipient, explicit confirmation, pending status, no overflow or actual sending." : productionFocusOnly ? "Production print navigation verified on desktop/mobile: confirmation, scroll, keyboard focus, visible print actions, no automatic PDF opening or real mutations." : "Order workflow verified: guided production/fiscal/shipping stages, one next action, real confirmation modals, safe links, tracking, pickup/no ERP, read-only/test guards, desktop/mobile/landscape, no overflow or real external mutations.");
  } finally { await browser?.close(); await new Promise(done => server.close(done)); }
}
