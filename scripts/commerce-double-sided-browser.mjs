import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { build, stop } from "esbuild";
import postcss from "postcss";
import tailwind from "tailwindcss";
import sharp from "sharp";

// Real components and canvas renderer, isolated from authentication and providers.
const root = process.cwd();
const bundle = await build({ stdin: { loader: "tsx", resolveDir: root, contents: `
  import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
  import {StoreArtworkTools} from './src/components/commerce/StoreArtworkTools';
  import {StoreProductMockup} from './src/components/commerce/StoreProductMockup';
  import {CommerceArtworkOptions} from './src/components/commerce/CommerceArtworkOptions';
  const geometry={shape:'circle',widthMm:35,heightMm:35,cornerStyle:'sharp',cornerRadiusMm:0,rotationDegrees:0,allowPrintRotation:true};
  const margins={bleedMm:2,safeMarginMm:2},crop={scale:1,offsetX:0,offsetY:0,rotationDegrees:0};
  const initialArts=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'].map((id,i)=>({id,product_id:'33333333-3333-4333-8333-333333333333',file_name:i?'verso.png':'frente.png',crop,approved_at:null}));
  function App(){const[arts,setArts]=useState(initialArts),[front,setFront]=useState(initialArts[0].id),[back,setBack]=useState(null),[notes,setNotes]=useState(''),[options,setOptions]=useState({allowTeamPreparation:false,discountFixedCents:0,maxDiscountPercent:10,doubleSided:true,rimColor:'black'});
    const product={id:arts[0].product_id,name:'Chaveiro dupla face',geometry,margins,artworkOptions:options};
    return <main className="mx-auto max-w-5xl space-y-6 p-4 sm:p-8"><h1 className="text-xl font-semibold">Chaveiro dupla face</h1>
      <div className="grid min-w-0 gap-4 sm:grid-cols-2">{['front','back'].map(side=><StoreProductMockup key={side} name={product.name} sourceUrl={'/api/store/shop/artworks/'+arts[0].id} backSourceUrl={back?'/api/store/shop/artworks/'+back:undefined} doubleSided rimColor={options.rimColor} geometry={geometry} margins={margins} fixedSide={side} compact expandable/>)}</div>
      <StoreArtworkTools slug="shop" storeName="Ground Shop" product={product} artwork={arts.find(a=>a.id===front)} backArtwork={arts.find(a=>a.id===back)} artworks={arts} onSelect={async id=>setFront(id)} onBackSelect={async id=>setBack(id)} onRefresh={async()=>setArts(await fetch('/fixture-artworks').then(r=>r.json()))} productionNotes={notes} onProductionNotesChange={setNotes}/>
      <output aria-label="Dados salvos">{JSON.stringify({front,back,notes})}</output>
      <section className="rounded-lg bg-zinc-950 p-4 text-white"><CommerceArtworkOptions value={options} onChange={setOptions} onBusyChange={()=>{}} geometry={geometry} margins={margins}/></section>
    </main>;
  }createRoot(document.getElementById('root')).render(<App/>);
` }, bundle: true, write: false, outfile: "app.js", format: "iife", jsx: "automatic", loader: { ".module.css": "local-css" }, alias: { "@": resolve(root, "src") }, define: { "process.env.NODE_ENV": '"production"' },
  plugins: [{ name: "isolated-next", setup(builder) {
    builder.onResolve({ filter: /^next\/(dynamic|navigation|link)$/ }, args => ({ path: args.path, namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ loader: "js", resolveDir: root, contents: args.path === "next/dynamic"
      ? "import React from 'react';export default loader=>{const Component=React.lazy(()=>loader().then(defaultExport=>({default:defaultExport})));return props=>React.createElement(React.Suspense,{fallback:React.createElement('p',null,'Carregando editor…')},React.createElement(Component,props));}"
      : args.path === "next/link" ? "import React from 'react';export default ({children,prefetch,...props})=>React.createElement('a',props,children);"
      : "export const useRouter=()=>({push(){},refresh(){}});export const useSearchParams=()=>new URLSearchParams();export const usePathname=()=>'/';" }));
  } }],
});
stop();
const utility = await postcss([tailwind({ content: ["./src/components/commerce/**/*.tsx", "./src/components/quotes/**/*.tsx", "./src/components/ui/**/*.tsx", { raw: "max-w-5xl space-y-6 p-4 sm:p-8 text-xl font-semibold grid min-w-0 gap-4 sm:grid-cols-2 bg-zinc-950 text-white rounded-lg" }] })]).process("@tailwind base;@tailwind components;@tailwind utilities;", { from: undefined });
const assets = new Map(bundle.outputFiles.map(file => [`/${file.path.split("/").at(-1)}`, file.contents]));
const images = await Promise.all(["#087f8c", "#e9a11b"].map(background => sharp({ create: { width: 600, height: 600, channels: 4, background } }).png().toBuffer()));
const initialArtworks = () => ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"].map((id, i) => ({ id, product_id: "33333333-3333-4333-8333-333333333333", file_name: i ? "verso.png" : "frente.png", crop: { scale: 1, offsetX: 0, offsetY: 0, rotationDegrees: 0 }, approved_at: null }));
let savedArtworks = initialArtworks();
const uploads = new Map();
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://127.0.0.1").pathname;
  if (path === "/fixture-reset") { savedArtworks = initialArtworks(); uploads.clear(); return res.end("ok"); }
  if (path === "/fixture-artworks") { res.setHeader("content-type", "application/json"); return res.end(JSON.stringify(savedArtworks)); }
  if (path.startsWith("/api/store/shop/artworks") && req.method === "POST") {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const input = JSON.parse(Buffer.concat(chunks).toString()); res.setHeader("content-type", "application/json");
    if (path === "/api/store/shop/artworks") {
      const id = "44444444-4444-4444-8444-444444444444";
      savedArtworks.push({ id, product_id: input.productId, file_name: input.fileName, crop: null, approved_at: null });
      uploads.set(id, Buffer.from(input.dataUrl.split(",")[1], "base64")); return res.end(JSON.stringify({ artwork: { id } }));
    }
    const art = savedArtworks.find(art => path.endsWith(art.id)); assert.ok(art);
    if (input.action === "prepare") { const { action, ...crop } = input; art.crop = crop; }
    if (input.action === "approve") art.approved_at = new Date().toISOString();
    return res.end(JSON.stringify({ ok: true }));
  }
  if (path.includes("44444444") && uploads.has("44444444-4444-4444-8444-444444444444")) { res.setHeader("content-type", "image/webp"); return res.end(uploads.get("44444444-4444-4444-8444-444444444444")); }
  if (path.startsWith("/api/store/shop/artworks/")) { res.setHeader("content-type", "image/png"); return res.end(images[path.includes("22222222") ? 1 : 0]); }
  if (path === "/utilities.css") { res.setHeader("content-type", "text/css"); return res.end(utility.css); }
  if (assets.has(path)) { res.setHeader("content-type", path.endsWith(".js") ? "text/javascript" : "text/css"); return res.end(assets.get(path)); }
  res.setHeader("content-type", "text/html; charset=utf-8"); res.end('<!doctype html><html lang="pt-BR"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/utilities.css"><link rel="stylesheet" href="/app.css"><style>body{background:#f1f5f4;color:#172823;font-family:system-ui}input[type=checkbox],input[type=radio]{width:16px;height:16px}output{display:block;overflow-wrap:anywhere;font-size:12px}canvas{display:block}</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>');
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
    await page.request.get(`${base}/fixture-reset`);
    await page.setViewportSize({ width, height: 900 }); await page.goto(base, { waitUntil: "networkidle" });
    await page.waitForFunction(() => [...document.querySelectorAll("canvas")].length >= 2 && [...document.querySelectorAll("canvas")].every(canvas => canvas.width > 0));
    await page.getByRole("button", { name: "Verso · Enviar arte" }).click();
    await page.getByRole("combobox", { name: "Versão da arte" }).selectOption("22222222-2222-4222-8222-222222222222");
    await page.getByText("Adicionar instruções para a produção", { exact: true }).click();
    await page.getByLabel(/Instruções para a produção/).fill("Manter a mesma orientação nas duas faces."); await page.getByRole("button", { name: /^Frente/, exact: false }).first().click();
    assert.match(await page.getByLabel("Dados salvos").textContent(), /22222222/);
    assert.match(await page.getByLabel("Dados salvos").textContent(), /mesma orientação/);
    await page.waitForTimeout(300);
    const pixels = await page.locator("canvas").first().evaluate(canvas => {
      const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      let visible = 0; for (let i = 3; i < data.length; i += 4) if (data[i]) visible++; return visible;
    });
    assert.ok(pixels > 1000, "Product canvas must not be blank");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await page.screenshot({ path: `/tmp/commerce-double-sided-${width}.png`, fullPage: true });
    await page.getByText("Preparação da arte, benefício e modelo do produto", { exact: true }).click();
    await page.getByLabel("Branco", { exact: true }).check();
    await page.waitForFunction(() => {
      const canvas = document.querySelector("canvas"), pixel = canvas.getContext("2d").getImageData(Math.round(canvas.width * .20), Math.round(canvas.height * .67), 1, 1).data;
      return pixel[0] > 230 && pixel[1] > 230 && pixel[2] > 230 && pixel[3] > 230;
    });
    await page.getByLabel("Preto", { exact: true }).check();
    await page.getByRole("button", { name: "Enquadrar", exact: true }).click();
    await page.getByRole("dialog").waitFor();
    const bounds = await page.getByRole("dialog").boundingBox();
    assert.ok(bounds && bounds.x >= -1 && bounds.y >= -1 && bounds.x + bounds.width <= width + 1 && bounds.y + bounds.height <= 901, "Framing dialog must fit the viewport");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await page.screenshot({ path: `/tmp/commerce-double-sided-crop-${width}.png`, fullPage: true });
    await page.getByRole("slider", { name: /Posição horizontal/ }).fill("0.25");
    await page.getByRole("button", { name: "Editar arte do verso", exact: true }).click();
    await page.getByRole("alertdialog").waitFor();
    await page.getByRole("button", { name: "Continuar editando", exact: true }).click();
    assert.equal(await page.getByRole("slider", { name: /Posição horizontal/ }).inputValue(), "0.25");
    await page.getByRole("button", { name: "Editar arte do verso", exact: true }).click();
    await page.getByRole("button", { name: "Salvar e continuar", exact: true }).click();
    await page.getByRole("button", { name: "Verso · em edição", exact: true }).waitFor();
    assert.equal(savedArtworks[0].crop.offsetX, 0.25);
    assert.equal(await page.getByRole("slider", { name: /Posição horizontal/ }).inputValue(), "0");
    await page.getByRole("slider", { name: /^Zoom/ }).fill("1.2");
    await page.getByRole("button", { name: "Editar arte da frente", exact: true }).click();
    await page.getByRole("button", { name: "Salvar e continuar", exact: true }).click();
    await page.getByRole("button", { name: "Frente · em edição", exact: true }).waitFor();
    assert.equal(await page.getByRole("slider", { name: /Posição horizontal/ }).inputValue(), "0.25");
    assert.equal(savedArtworks[1].crop.scale, 1.2);
    await page.getByRole("button", { name: "Retocar arte", exact: true }).click();
    await page.getByRole("button", { name: "Verso", exact: true }).click();
    await page.getByRole("button", { name: "Verso · em edição", exact: true }).waitFor();
    await page.getByRole("button", { name: "Ir para enquadramento", exact: true }).click();
    assert.equal(await page.getByRole("slider", { name: /^Zoom/ }).inputValue(), "1.2");
    await page.getByRole("button", { name: "Editar arte da frente", exact: true }).click();
    await page.waitForFunction(() => {
      const canvases = [...document.querySelectorAll('[role="dialog"] canvas')];
      return canvases.length === 2 && canvases.every(canvas => canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data.some((value, index) => index % 4 === 3 && value > 0));
    });
    await page.getByRole("button", { name: "Editar arte do verso", exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `/tmp/commerce-double-sided-navigation-${width}.png` });
    await page.getByRole("button", { name: "Fechar enquadramento", exact: true }).click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "Aprovar arte", exact: true }).click();
    const review = page.getByRole("dialog"); await review.waitFor();
    await review.getByRole("button", { name: "Ampliar frente do produto" }).waitFor();
    await review.getByRole("button", { name: "Ampliar verso do produto" }).waitFor();
    await page.waitForTimeout(300);
    assert.equal(await review.locator("canvas").count(), 2, "Review must display both artwork faces");
    const colors = await review.locator("canvas").evaluateAll(canvases => canvases.map(canvas => Array.from(canvas.getContext("2d").getImageData(Math.round(canvas.width * .5), Math.round(canvas.height * .67), 1, 1).data)));
    assert.ok(colors[0][1] > colors[0][0] && colors[1][0] > colors[1][1], "Front and back must show their independently selected images");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await page.screenshot({ path: `/tmp/commerce-double-sided-review-${width}.png`, fullPage: true });
    await page.getByRole("button", { name: "Fechar estúdio", exact: true }).click();
    await page.getByRole("button", { name: "Retocar", exact: true }).click();
    await page.getByRole("button", { name: /^Expandir: Redimensionar/ }).click();
    await page.getByRole("slider", { name: "Tamanho da arte principal" }).fill("115");
    await page.getByRole("button", { name: "Verso", exact: true }).click();
    await page.getByRole("alertdialog").waitFor();
    await page.getByRole("button", { name: "Continuar editando", exact: true }).click();
    assert.equal(await page.getByRole("slider", { name: "Tamanho da arte principal" }).inputValue(), "115");
    await page.getByRole("button", { name: "Verso", exact: true }).click();
    await page.getByRole("button", { name: "Salvar e continuar", exact: true }).click();
    await page.getByRole("button", { name: "Verso · em edição", exact: true }).waitFor();
    const linked = JSON.parse(await page.getByLabel("Dados salvos").textContent());
    assert.equal(linked.front, "44444444-4444-4444-8444-444444444444", "Retouch must replace only the edited front");
    assert.equal(linked.back, "22222222-2222-4222-8222-222222222222");
    assert.equal(savedArtworks.length, 3, "The original must remain available");
    await page.getByRole("button", { name: "Frente", exact: true }).click();
    await page.getByRole("button", { name: "Frente · em edição", exact: true }).waitFor();
    assert.ok(await page.getByRole("button", { name: "Ir para enquadramento", exact: true }).count(), "Face switching must stay in retouch");
    await page.getByRole("button", { name: "Fechar editor", exact: true }).click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
  }
  assert.deepEqual(errors, []); console.log("Double-sided browser passed: 1440/390/320px, in-studio face navigation, guarded independent crops, retouch navigation, notes, black/white rims and both images in approval.");
} finally { await browser?.close(); await new Promise(done => server.close(done)); }
