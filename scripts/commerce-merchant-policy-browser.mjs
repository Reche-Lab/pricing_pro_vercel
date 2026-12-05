import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import postcss from "postcss";
import tailwind from "tailwindcss";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.COMMERCE_PLAYWRIGHT_PATH || "playwright");
const root = fileURLToPath(new URL("../", import.meta.url));
const output = "/tmp/commerce-merchant-policy";
await mkdir(output, { recursive: true });
const settings = { name: "Ground Shop", description: "Personalizados", logoUrl: "", bannerUrl: "", accent: "#047857", contactEmail: "loja@example.test", contactPhone: "", pickupEnabled: true, pickupAddress: "Endereço de teste", deliveryEnabled: false, carrierEnabled: true, deliveryCents: 0, deliveryDescription: "", terms: "Condições de teste", production: { minimumDays: 3, unitsPerDay: 100, holidays: [] } };
const text = "Entre em contato com a equipe por e-mail, informando o número do pedido, para solicitar a devolução e receber as instruções de postagem.";
const bundle = await build({ stdin: { contents: `
  import React,{useState}from'react';import{createRoot}from'react-dom/client';
  import{CommerceSearchSettings}from'./src/components/commerce/CommerceSearchSettings';
  import{StoreInstitutionalPage}from'./src/components/commerce/StoreInstitutionalPage';
  import{purchaseConditionsPage}from'./src/domain/commerce/purchase-conditions';
  import{defaultCommerceReturnPolicy}from'./src/domain/commerce/return-policy';
  import adminStyles from'./src/components/commerce/commerce-admin.module.css';
  function App(){const [settings,setSettings]=useState(()=>({...${JSON.stringify(settings)},returnPolicy:location.pathname==='/condicoes'?{...defaultCommerceReturnPolicy(),enabled:true,confirmed:true,mode:'details',days:30,text:${JSON.stringify(text)}}:undefined}));const[saved,setSaved]=useState(settings);const[busy,setBusy]=useState(false);const[saves,setSaves]=useState(0);
    if(location.pathname==='/condicoes')return <main style={{background:'#fafafa',padding:'16px',color:'#18181b'}}><StoreInstitutionalPage slug='test' page={purchaseConditionsPage('test',settings)} settings={settings} basePath=''/></main>;
    return <main className={adminStyles.root} style={{background:'#09090b',color:'#f4f4f5',minHeight:'100vh',padding:'16px'}}><div style={{maxWidth:1100,margin:'auto'}}><CommerceSearchSettings publicUrl={location.origin} published selectedProducts={10} settings={settings} savedSettings={saved} onCatalog={()=>{}} onReturnPolicyChange={returnPolicy=>setSettings(current=>({...current,returnPolicy}))} onSave={event=>{event.preventDefault();setBusy(true);setTimeout(()=>{setSaved(settings);setSaves(count=>count+1);setBusy(false)},100)}} busy={busy}/><output data-saves>{saves}</output></div></main>;
  }createRoot(document.getElementById('root')).render(<App/>);`, loader: "tsx", sourcefile: "merchant-policy-fixture.tsx", resolveDir: root },
  bundle: true, write: false, outfile: "app.js", format: "iife", jsx: "automatic", loader: { ".module.css": "local-css" }, alias: { "@": resolve(root, "src") }, define: { "process.env.NODE_ENV": '"production"' },
  plugins: [{ name: "mock-next-link", setup(builder) {
    builder.onResolve({ filter: /^next\/link$/ }, args => ({ path: args.path, namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ loader: "js", resolveDir: root, contents: "import React from'react';export default function Link({children,prefetch,...props}){return React.createElement('a',props,children)}" }));
  } }],
});
const assets = new Map(bundle.outputFiles.map(file => [`/${file.path.split("/").at(-1)}`, file.contents]));
const utilities = await postcss([tailwind({ content: [resolve(root, "src/components/commerce/Commerce*Settings.tsx")] })]).process("@tailwind base;@tailwind components;@tailwind utilities;", { from: undefined });
assets.set("/tailwind.css", utilities.css);
const html = '<!doctype html><html lang="pt-BR"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/tailwind.css"><link rel="stylesheet" href="/app.css"><style>body{margin:0;font-family:ui-sans-serif,system-ui,sans-serif}</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>';
const server = createServer((request, response) => {
  const path = new URL(request.url, "http://127.0.0.1").pathname;
  if (request.method !== "GET" || path.startsWith("/api/")) { response.writeHead(403); response.end(); return; }
  response.setHeader("content-type", path.endsWith(".css") ? "text/css" : path.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8");
  response.end(assets.get(path) ?? html);
});
await new Promise(done => server.listen(0, "127.0.0.1", done));
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.COMMERCE_BROWSER_EXECUTABLE || undefined, args: ["--no-sandbox", "--disable-dev-shm-usage", "--renderer-process-limit=1", "--js-flags=--max-old-space-size=128"] });
  const context = await browser.newContext({ reducedMotion: "reduce" });
  await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const page = await context.newPage(), errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const fits = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, "No horizontal overflow");
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(origin, { waitUntil: "networkidle" });
    await page.getByLabel("Divulgar a política desta loja").check();
    await page.getByLabel("Informações para o Google", { exact: true }).selectOption("details");
    const days = page.getByLabel("Prazo após o recebimento (dias corridos)", { exact: true });
    await days.fill("30"); await days.fill(""); assert.equal(await days.inputValue(), ""); await days.fill("30");
    await page.getByLabel("Custo do envio de devolução", { exact: true }).selectOption("fixed");
    await page.getByLabel("Valor cobrado pela loja (R$)", { exact: true }).fill("12.90");
    await page.getByLabel("Política que o cliente vai ler", { exact: true }).fill(text);
    const save = page.getByRole("button", { name: "Salvar loja e política", exact: true });
    assert.equal(await save.isDisabled(), true);
    await page.getByText("Conferir texto que será publicado", { exact: true }).click();
    await page.getByLabel(/Revisei o texto/).check();
    await fits();
    await page.screenshot({ path: `${output}/admin-${width}.png`, fullPage: true });
    await save.click(); await page.getByText("Política salva", { exact: true }).waitFor();
    assert.equal(await page.locator("[data-saves]").textContent(), "1");
    await page.getByLabel("Política que o cliente vai ler", { exact: true }).fill(`${text} Texto revisado.`);
    assert.equal(await page.getByLabel(/Revisei o texto/).isChecked(), false);
    assert.equal(await save.isDisabled(), true);
    await page.getByLabel("Divulgar a política desta loja").uncheck(); await save.click();
    await page.getByText("Não divulgada", { exact: true }).waitFor();
    await page.getByText("Configurar custos e prazos sem divergências", { exact: true }).click(); await fits();
    await page.screenshot({ path: `${output}/shipping-${width}.png`, fullPage: true });
    await page.goto(`${origin}/condicoes`, { waitUntil: "networkidle" });
    await page.locator("#trocas-e-devolucoes").waitFor();
    assert.ok(await page.locator("#trocas-e-devolucoes").textContent().then(value => value.includes("30 dias corridos")));
    const mapsNotice = page.getByRole("region", { name: "Serviços do Google Maps", exact: true });
    const content = mapsNotice.locator(":scope > div");
    assert.ok((await content.boundingBox()).width > 200, "Maps notice belongs in the flexible content column, not the icon gutter");
    assert.ok((await mapsNotice.getByRole("heading").boundingBox()).width > 200, "Maps title remains readable");
    await mapsNotice.screenshot({ path: `${output}/maps-notice-${width}.png` });
    await page.emulateMedia({ media: "print" });
    assert.ok((await content.boundingBox()).width > 200, "Maps content remains readable when printing");
    assert.equal(await mapsNotice.locator(":scope > span").isVisible(), false, "Decorative icon stays hidden in print");
    await page.emulateMedia({ media: "screen" });
    await fits(); await page.locator("#trocas-e-devolucoes").screenshot({ path: `${output}/public-policy-${width}.png` });
    console.log(`Merchant policy: opt-in, validation, save, re-review, disable, guidance and public policy passed at ${width}px.`);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await new Promise(done => server.close(done));
}
