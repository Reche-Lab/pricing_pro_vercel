import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { build, stop } from "esbuild";
import postcss from "postcss";
import tailwind from "tailwindcss";

// Exercise the actual proposal and e-mail login UI without a memory-heavy Next build.
const root = process.cwd(), token = "fixture-token-".repeat(4);
const quote = { id: "source", customerName: "Ana Cliente", customerEmail: "an***@example.test", expiresAt: "2027-01-01T12:00:00Z", notes: "Condições combinadas com a equipe.", subtotalCents: 4500, discountCents: 500, shippingCents: 1200, totalCents: 5200,
  items: [{ id: "line", name: "Botton personalizado · 3,5 cm", artworkName: "Evento corporativo", quantity: 20, unitCents: 225, totalCents: 4500, personalized: true, hasArtwork: false }] };
const bundle = await build({ stdin: { loader: "tsx", resolveDir: root, contents: `
  import React,{useState} from'react';import{createRoot}from'react-dom/client';
  import{StorePricingQuote}from'./src/components/commerce/StorePricingQuote';import styles from'./src/components/commerce/store.module.css';
  const params=new URLSearchParams(location.search);
  function App(){const[cart,setCart]=useState({customer:null,lines:[{id:'existing'}],revision:7});return <main className={styles.store} data-theme={params.get('theme')||'light'} style={{'--accent':'#0e6070',minHeight:'100vh'}}><div style={{maxWidth:1120,margin:'auto',padding:'24px 16px'}}><StorePricingQuote api="/api/store/shop" base="/loja/shop" token="${token}" cart={cart} onSaved={async()=>setCart(await(await fetch('/api/store/shop/cart')).json())}/></div></main>;}createRoot(document.getElementById('root')).render(<App/>);
` }, bundle: true, write: false, outfile: "app.js", format: "iife", jsx: "automatic", loader: { ".module.css": "local-css" }, alias: { "@": resolve(root, "src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [{ name: "isolated-next", setup(builder) {
  builder.onResolve({ filter: /^next\/(navigation|link)$/ }, args => ({ path: args.path, namespace: "fixture" }));
  builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ loader: "js", resolveDir: root, contents: args.path === "next/link"
    ? "import React from'react';export default({children,prefetch,...props})=>React.createElement('a',props,children);"
    : "export const useRouter=()=>({push(path){document.body.dataset.destination=path;}});" }));
} }] });
stop();
const utility = await postcss([tailwind({ content: ["./src/components/commerce/StorePricingQuote.tsx", "./src/components/commerce/StoreOrderSummary.tsx", "./src/components/commerce/StoreBuyerLogin.tsx"] })]).process("@tailwind base;@tailwind components;@tailwind utilities;", { from: undefined });
const assets = new Map(bundle.outputFiles.map(file => [`/${file.path.split("/").at(-1)}`, file.contents]));
let authenticated = false;
const writes = [];
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  const json = data => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(data)); };
  if (path === "/api/store/shop/auth") {
    if (req.method === "POST") { let raw = ""; for await (const chunk of req) raw += chunk; if (JSON.parse(raw).action === "verify") authenticated = true; }
    return json({ senderEmail: "loja@example.test", challengeId: "challenge" });
  }
  if (path === "/api/store/shop/cart") return json({ customer: authenticated ? { id: "buyer" } : null, lines: [{ id: "existing" }], revision: 7 });
  if (path === `/api/store/shop/pricing-quotes/${token}`) {
    if (req.method === "POST") { let raw = ""; for await (const chunk of req) raw += chunk; assert.ok(authenticated); writes.push(JSON.parse(raw)); return json({ quoteId: "saved" }); }
    return json({ quote });
  }
  if (path === "/utilities.css") { res.setHeader("content-type", "text/css"); return res.end(utility.css); }
  if (assets.has(path)) { res.setHeader("content-type", path.endsWith(".js") ? "text/javascript" : "text/css"); return res.end(assets.get(path)); }
  res.setHeader("content-type", "text/html; charset=utf-8"); res.end('<!doctype html><html lang="pt-BR"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/utilities.css"><link rel="stylesheet" href="/app.css"><style>body{margin:0;font-family:system-ui}</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>');
});
await new Promise((done, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", done); });
const base = `http://127.0.0.1:${server.address().port}`;
const require = createRequire(import.meta.url), { chromium } = require(process.env.COMMERCE_PLAYWRIGHT_PATH || "playwright");
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.COMMERCE_BROWSER_EXECUTABLE || undefined, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--renderer-process-limit=1", "--js-flags=--max-old-space-size=128"] });
  const page = await browser.newPage(), errors = []; page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  for (const width of [1440, 390, 320]) for (const theme of ["light", "dark"]) {
    authenticated = false; writes.length = 0;
    await page.setViewportSize({ width, height: 950 }); await page.goto(`${base}/?theme=${theme}`, { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "Seu orçamento", exact: true }).waitFor();
    assert.equal(await page.getByRole("link", { name: "Baixar orçamento PDF" }).getAttribute("href"), `/api/store/shop/pricing-quotes/${token}/pdf`);
    await page.getByText("Desconto do orçamento", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Entrar e salvar orçamento" }).click();
    await page.getByLabel("Seu nome", { exact: true }).fill("Ana Cliente"); await page.getByLabel("E-mail", { exact: true }).fill("ana@example.test");
    await page.getByRole("button", { name: "Receber código", exact: true }).click(); await page.getByLabel("Código de acesso").fill("123456");
    await page.getByRole("button", { name: "Confirmar acesso", exact: true }).click();
    await page.getByRole("link", { name: "Abrir em Meus orçamentos" }).waitFor();
    assert.equal(writes.length, 1); assert.equal(writes[0].activateCart, false);
    assert.equal(await page.getByRole("button", { name: "Continuar compra" }).isDisabled(), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `${theme} ${width}: horizontal overflow`);
    await page.screenshot({ path: `/tmp/commerce-pricing-quote-${theme}-${width}.png`, fullPage: true });
    await page.getByRole("checkbox").check(); await page.getByRole("button", { name: "Continuar compra" }).click();
    await page.waitForFunction(() => document.body.dataset.destination === "/loja/shop/checkout");
    assert.equal(writes.length, 2); assert.equal(writes[1].activateCart, true); assert.equal(writes[1].confirmReplace, true);
    console.log(`Proposal PDF, negotiated totals, login, account persistence and explicit cart replacement passed at ${width}px in ${theme} mode.`);
  }
  assert.deepEqual(errors, []);
} finally { await browser?.close(); await new Promise(done => server.close(done)); }
