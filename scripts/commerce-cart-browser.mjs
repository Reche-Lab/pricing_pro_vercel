import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { readFile } from "node:fs/promises";
import { build, stop } from "esbuild";
import postcss from "postcss";
import tailwind from "tailwindcss";
import sharp from "sharp";

// Exercise the real cart, face picker and guided editors without starting Next.js.
const root = process.cwd();
const bundle = await build({ stdin: { loader: "tsx", resolveDir: root, contents: `
  import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
  import {StoreCartItems} from './src/components/commerce/StoreCartItems';
  import {StoreArtworkTools} from './src/components/commerce/StoreArtworkTools';
  import {withBackArtwork} from './src/domain/commerce/artwork-faces';
  import styles from './src/components/commerce/store.module.css';
  const crop={scale:1,offsetX:0,offsetY:0,rotationDegrees:0};
  const geometry={shape:'circle',widthMm:35,heightMm:35,cornerStyle:'sharp',cornerRadiusMm:0,rotationDegrees:0,allowPrintRotation:true};
  const products=['Botton personalizado · 3,5 cm','Chaveiro dupla face · 3,5 cm','Ímã personalizado · 5,5 cm'].map((name,i)=>({id:'product-'+i,name,description:'',personalized:true,imageUrl:'/product.png',geometry,margins:{bleedMm:2,safeMarginMm:2},minQuantity:1,maxQuantity:1000,maxArtworks:10,pricingRule:'per_art',offer:{originalUnitCents:500},artworkOptions:{allowTeamPreparation:true,doubleSided:i===1,discountFixedCents:100,maxDiscountPercent:10}}));
  const artworks=[{id:'front',product_id:'product-1',file_name:'Frente.png',crop,approved_at:null},{id:'team',product_id:'product-2',file_name:'Logo.png',crop:null,approved_at:null}];
  function App(){const[theme,setTheme]=useState('light'),[lines,setLines]=useState(products.map((product,i)=>({id:'line-'+i,productId:product.id,quantity:20,artworkName:['Equipe comercial','Evento de lançamento','Logo da empresa'][i],artworkId:i===1?'front':i===2?'team':null,preparation:i===2?'team':'customer'})));
    const cart={revision:1,lines,artworks,calculation:{totalCents:18000,items:lines.map(line=>({...line,unitCents:300,totalCents:300*line.quantity}))}};
    const update=async next=>{setLines(next);return true;};
    return <main className={styles.store} data-theme={theme} style={{'--accent':'#0e6070'}}><div style={{maxWidth:1160,margin:'auto',padding:'24px 16px 64px'}}>
      <button type="button" onClick={()=>setTheme(theme==='light'?'dark':'light')}>Alternar tema</button><h1 style={{fontSize:28,fontWeight:700,margin:'20px 0'}}>Seu carrinho</h1>
      <div className={styles.columns}><StoreCartItems cart={cart} products={products} api="/api/store/shop" disabled={false} onUpdate={update} renderArtwork={(line,product)=><StoreArtworkTools compact slug="shop" storeName="Ground Shop" product={product} artwork={artworks.find(a=>a.id===line.artworkId)} backArtwork={artworks.find(a=>a.id===line.backArtworkId)} artworks={artworks.filter(a=>a.product_id===product.id)} onSelect={async id=>update(lines.map(l=>l.id===line.id?{...l,artworkId:id}:l))} onBackSelect={async id=>update(lines.map(l=>l.id===line.id?withBackArtwork(l,id):l))} onRefresh={async()=>{}} onPreparationChange={async preparation=>update(lines.map(l=>l.id===line.id?{...l,preparation}:l))} preparation={line.preparation} productionNotes={line.productionNotes} onProductionNotesChange={async productionNotes=>update(lines.map(l=>l.id===line.id?{...l,productionNotes}:l))} libraryEnabled/>}/>
      <aside className={styles.summary}><h2 style={{fontSize:22}}>Resumo</h2><p>Produtos · R$ 180,00</p><a className={styles.primary} href="#entrega">Continuar para entrega</a></aside></div>
      <output hidden aria-label="Carrinho salvo">{JSON.stringify(lines)}</output>
    </div></main>;
  }createRoot(document.getElementById('root')).render(<App/>);
` }, bundle: true, write: false, outfile: "app.js", format: "iife", jsx: "automatic", loader: { ".module.css": "local-css" }, alias: { "@": resolve(root, "src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [{ name: "isolated-next", setup(builder) {
  builder.onResolve({ filter: /^next\/(dynamic|navigation|link)$/ }, args => ({ path: args.path, namespace: "fixture" }));
  builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ loader: "js", resolveDir: root, contents: args.path === "next/dynamic"
    ? "import React from 'react';export default loader=>{const Component=React.lazy(()=>loader().then(defaultExport=>({default:defaultExport})));return props=>React.createElement(React.Suspense,{fallback:null},React.createElement(Component,props));}"
    : args.path === "next/link" ? "import React from 'react';export default ({children,prefetch,...props})=>React.createElement('a',props,children);"
    : "export const useRouter=()=>({push(){},refresh(){}});export const useSearchParams=()=>new URLSearchParams();export const usePathname=()=>'/';" }));
} }] });
stop();
const utility = await postcss([tailwind({ content: ["./src/components/commerce/**/*.tsx", "./src/components/quotes/**/*.tsx", "./src/components/ui/**/*.tsx"] })]).process("@tailwind base;@tailwind components;@tailwind utilities;", { from: undefined });
const assets = new Map(bundle.outputFiles.map(file => [`/${file.path.split("/").at(-1)}`, file.contents]));
const image = await sharp({ create: { width: 400, height: 300, channels: 4, background: "#176678" } }).png().toBuffer();
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://127.0.0.1").pathname;
  if (path.startsWith("/api/store/shop/artworks/") || path === "/product.png") { res.setHeader("content-type", "image/png"); return res.end(image); }
  if (path.startsWith("/product-mockups/")) {
    try { res.setHeader("content-type", "image/png"); return res.end(await readFile(resolve(root, "public", path.slice(1)))); } catch { res.statusCode = 404; return res.end(); }
  }
  if (path === "/utilities.css") { res.setHeader("content-type", "text/css"); return res.end(utility.css); }
  if (assets.has(path)) { res.setHeader("content-type", path.endsWith(".js") ? "text/javascript" : "text/css"); return res.end(assets.get(path)); }
  res.setHeader("content-type", "text/html; charset=utf-8"); res.end('<!doctype html><html lang="pt-BR"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/utilities.css"><link rel="stylesheet" href="/app.css"><style>body{margin:0;font-family:system-ui}</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>');
});
await new Promise(done => server.listen(0, "127.0.0.1", done));
const base = `http://127.0.0.1:${server.address().port}`;
const require = createRequire(import.meta.url), { chromium } = require(process.env.COMMERCE_PLAYWRIGHT_PATH || "playwright");
let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.COMMERCE_BROWSER_EXECUTABLE || undefined, args: ["--no-sandbox", "--disable-dev-shm-usage", "--renderer-process-limit=1", "--js-flags=--max-old-space-size=128"] });
  const page = await browser.newPage(), errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 950 }); await page.goto(base, { waitUntil: "networkidle" });
    assert.equal(await page.getByRole("article").count(), 3);
    const double = page.getByRole("article", { name: /Chaveiro dupla face/ });
    const first = page.getByRole("article", { name: /Botton personalizado/ });
    assert.equal(await first.locator('details[open]').count(), 0);
    await first.getByText("Falta enviar a arte", { exact: true }).waitFor({ state: "visible" });
    await double.getByRole("button", { name: "Verso · Enviar arte" }).waitFor({ state: "visible" });
    const faceBounds = await double.getByRole("group").getByRole("button").evaluateAll(buttons => buttons.map(button => { const { x, y, width, height } = button.getBoundingClientRect(); return { x, y, width, height }; }));
    assert.ok(Math.abs(faceBounds[0].y - faceBounds[1].y) < 1 && faceBounds[0].x + faceBounds[0].width < faceBounds[1].x, "Face thumbnails must remain side by side");
    assert.equal(await page.getByRole("button", { name: "Escolher arte pronta" }).count(), 0);
    for (const theme of ["light", "dark"]) {
      if (theme === "dark") await page.getByRole("button", { name: "Alternar tema" }).click();
      await page.waitForTimeout(220);
      const faceColor = await double.getByRole("group").getByRole("button").first().evaluate(button => getComputedStyle(button).backgroundColor);
      assert.equal(faceColor, theme === "dark" ? "rgb(21, 27, 35)" : "rgb(255, 255, 255)", "Selected face must match the active theme");
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `${theme} ${width}: horizontal overflow`);
      await page.screenshot({ path: `/tmp/commerce-cart-${theme}-${width}.png`, fullPage: true });
    }
    await double.getByRole("button", { name: "Verso · Enviar arte" }).click();
    await double.getByText("Enviar arte do verso", { exact: true }).waitFor({ state: "visible" });
    await double.getByRole("button", { name: "Usar a arte da frente" }).click();
    await double.getByText("Mesma arte da frente", { exact: true }).waitFor();
    assert.match(await page.getByLabel("Carrinho salvo").textContent(), /"backArtworkId":"front"/);
    await double.getByRole("button", { name: "Frente · Editar arte" }).click();
    await double.getByRole("button", { name: "Enquadrar", exact: true }).click();
    await page.getByRole("dialog").waitFor();
    const bounds = await page.getByRole("dialog").boundingBox();
    assert.ok(bounds && bounds.x >= -1 && bounds.y >= -1 && bounds.x + bounds.width <= width + 1 && bounds.y + bounds.height <= 951);
    await page.getByRole("button", { name: "Fechar enquadramento", exact: true }).click();
    console.log(`Cart cards, both themes, face selection and framing passed at ${width}px.`);
  }
  assert.deepEqual(errors, []);
} finally { await browser?.close(); await new Promise(done => server.close(done)); }
