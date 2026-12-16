import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { build, stop } from "esbuild";
import postcss from "postcss";
import tailwind from "tailwindcss";

const root = process.cwd();
const bundle = await build({
  stdin: { loader: "tsx", resolveDir: root, contents: `
import React,{useState}from'react';import{createRoot}from'react-dom/client';
import{StoreCheckout}from'./src/components/commerce/StoreCheckout';import{storeSettingsSchema}from'./src/domain/commerce/schemas';import styles from'./src/components/commerce/store.module.css';
const settings=storeSettingsSchema.parse({name:'Ground Shop',description:'',logoUrl:'',bannerUrl:'',accent:'#047857',contactEmail:'loja@example.test',contactPhone:'',pickupEnabled:true,pickupAddress:'Rua da loja, 10',deliveryEnabled:false,deliveryCents:0,deliveryDescription:'',terms:''});
const cart={pendingOrder:null,revision:1,lines:[{id:'line',productId:'product',quantity:50,artworkName:'Bandeira do Brasil',artworkId:null}],artworks:[],customer:{id:'buyer',name:'Cliente',email:'cliente@example.test'},payments:{mp_enabled:false,manual_enabled:true,manual_instructions:'Pagamento combinado com a loja'},calculation:{totalCents:10000,items:[{id:'line',productId:'product',name:'Chaveiro personalizado',artworkName:'Bandeira do Brasil',quantity:50,totalCents:10000}]}};
function App(){const[theme,setTheme]=useState('light'),[submitted,setSubmitted]=useState(null);return <main className={styles.store} data-theme={theme} style={{'--accent':'#047857','--accent-ink':'white'}}><header style={{padding:'20px',borderBottom:'1px solid var(--line)',display:'flex',justifyContent:'space-between',alignItems:'center'}}><strong>Ground Shop</strong><button className={styles.secondary} onClick={()=>setTheme(theme==='light'?'dark':'light')}>Alternar tema</button></header><div style={{maxWidth:1100,margin:'auto',padding:20}} className={styles.form}><h1 style={{fontSize:24,fontWeight:700}}>Finalizar compra</h1><StoreCheckout cart={cart} settings={settings} base="/loja/shop" api="/api/store/shop" disabled={false} onSubmit={async input=>setSubmitted(input)}/>{submitted?<output data-submitted>{JSON.stringify(submitted)}</output>:null}</div></main>};createRoot(document.getElementById('root')).render(<App/>);` },
  bundle: true, write: false, outfile: "app.js", format: "iife", jsx: "automatic", loader: { ".module.css": "local-css" }, alias: { "@": resolve(root, "src") }, define: { "process.env.NODE_ENV": '"production"' },
  plugins: [{ name: "fixture-next", setup(builder) {
    builder.onResolve({ filter: /^next\/link$/ }, args => ({ path: args.path, namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ loader: "js", resolveDir: root, contents: "import React from'react';export default function Link({href,children,...rest}){return React.createElement('a',{...rest,href},children)}" }));
  } }],
});
stop();
const utilities = await postcss([tailwind({ content: ["./src/components/commerce/StoreCheckout.tsx", "./src/components/commerce/StoreCompanyFields.tsx", "./src/components/commerce/StoreOrderSummary.tsx", "./src/components/shipping/DeliveryTimeline.tsx"] })]).process("@tailwind base;@tailwind components;@tailwind utilities;", { from: undefined });
const files = new Map(bundle.outputFiles.map(file => [`/${file.path.split("/").at(-1)}`, file.contents]));
const server = createServer((request, response) => {
  const path = new URL(request.url, "http://localhost").pathname;
  response.setHeader("content-type", path.endsWith(".js") ? "text/javascript" : path.endsWith(".css") ? "text/css" : "text/html; charset=utf-8");
  if (files.has(path)) return response.end(files.get(path));
  if (path === "/utilities.css") return response.end(utilities.css);
  response.end('<!doctype html><html lang="pt-BR"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/utilities.css"><link rel="stylesheet" href="/app.css"></head><body><div id="root"></div><script src="/app.js"></script></body></html>');
});
await new Promise((done, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", done); });
const base = `http://127.0.0.1:${server.address().port}`;
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || "/home/inngage/.npm/_npx/e41f203b7505f1fb/node_modules/playwright");
let browser;
try {
  browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--renderer-process-limit=1", "--js-flags=--max-old-space-size=96"] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errors = [];
  page.on("pageerror", error => errors.push(error.message));
  let mode = "primary", version = 0, lastDraft;
  const initial = { name: "Cliente de teste", email: "cliente@example.test", phone: "11999990000", document: "52998224725", postalCode: "01001000", street: "Rua da loja", number: "100", complement: "", district: "Centro", city: "São Paulo", state: "SP", attention: "", stateRegistration: "" };
  await page.route("**/*", async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    if (new URL(request.url()).origin !== base) return route.abort();
    if (path.endsWith("/checkout-draft")) {
      if (request.method() === "PUT") { lastDraft = request.postDataJSON().draft; version++; }
      return route.fulfill({ json: { version, draft: lastDraft || { billing: initial, address: initial, same: true, delivery: "pickup" } } });
    }
    if (path.endsWith("/company-lookup")) return route.fulfill({ json: {
      status: mode === "offline" ? "unavailable" : "found",
      company: mode === "offline" ? null : { document: request.postDataJSON().document, name: "EMPRESA DE COMÉRCIO E SERVIÇOS LTDA", state: "SP", status: "ATIVA", source: mode === "primary" ? "cnpj_ws" : "brasil_api", registrations: mode === "primary" ? [{ state: "SP", number: "110042490114" }] : [] },
    } });
    return route.continue();
  });
  await page.goto(base);
  await page.getByLabel("CPF/CNPJ para faturamento").fill("11222333000181");
  await page.getByText("Empresa localizada", { exact: true }).waitFor();
  assert.equal(await page.getByLabel("Inscrição estadual", { exact: true }).inputValue(), "110042490114");
  assert.equal(await page.getByLabel("Nome completo / Razão social").inputValue(), "EMPRESA DE COMÉRCIO E SERVIÇOS LTDA");
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const theme of ["light", "dark"]) {
      if (await page.locator("main").getAttribute("data-theme") !== theme) await page.getByRole("button", { name: "Alternar tema" }).click();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `${width}px ${theme} has no horizontal overflow`);
      const fields = await page.locator('input:not([type="checkbox"]):not([type="radio"]),select').evaluateAll(elements => elements.map(element => ({ left: element.getBoundingClientRect().left, right: element.getBoundingClientRect().right, width: element.getBoundingClientRect().width })));
      assert.ok(fields.every(field => field.left >= 0 && field.right <= width + 1 && field.width >= 80));
      await page.screenshot({ path: `/tmp/company-checkout-${width}-${theme}.png`, fullPage: true });
    }
  }
  await page.getByRole("checkbox", { name: /Li e aceito/ }).check();
  await page.getByRole("button", { name: "Confirmar pedido", exact: true }).click();
  await page.locator("[data-submitted]").waitFor();
  assert.equal(JSON.parse(await page.locator("[data-submitted]").textContent()).billing.stateRegistration, "110042490114");
  for (const scenario of ["backup", "offline"]) {
    mode = scenario; lastDraft = undefined; version = 0;
    await page.goto(base);
    await page.getByLabel("CPF/CNPJ para faturamento").fill("11222333000181");
    await page.getByText(scenario === "backup" ? "Empresa localizada" : /Consulta indisponível/, { exact: scenario === "backup" }).waitFor();
    assert.equal(await page.getByLabel("Inscrição estadual", { exact: true }).inputValue(), "");
    const exempt = page.getByRole("checkbox", { name: /ISENTO/ }); assert.equal(await exempt.isChecked(), false);
    await page.getByRole("checkbox", { name: /Li e aceito/ }).check();
    await page.getByRole("button", { name: "Confirmar pedido", exact: true }).click();
    await page.getByText("Informe a inscrição estadual ou selecione ISENTO, quando aplicável.", { exact: true }).waitFor();
    assert.equal(await page.locator("[data-submitted]").count(), 0);
    await exempt.check();
    await page.getByRole("button", { name: "Confirmar pedido", exact: true }).click();
    await page.locator("[data-submitted]").waitFor();
    assert.equal(JSON.parse(await page.locator("[data-submitted]").textContent()).billing.stateRegistration, "ISENTO");
  }
  assert.deepEqual(errors, []);
  console.log("Company checkout: autofill, manual fallback, ISENTO and submit verified; light/dark at 1440/390/320px.");
} finally { await browser?.close(); await new Promise(done => server.close(done)); }
