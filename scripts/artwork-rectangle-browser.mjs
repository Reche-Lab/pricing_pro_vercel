import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { build, stop } from "esbuild";
import postcss from "postcss";
import tailwind from "tailwindcss";
import sharp from "sharp";

// Exercise the shared editors without starting Next or connecting to real tenants.
const root = process.cwd();
const bundle = await build({ stdin: { loader: "tsx", resolveDir: root, contents: `
  import React from 'react';import {createRoot} from 'react-dom/client';
  import {ArtworkGuidedStudio} from './src/components/quotes/ArtworkGuidedStudio';
  import {drawArtworkFrame} from './src/components/quotes/artwork-frame-canvas';
  const query=new URLSearchParams(location.search),portrait=query.has('portrait'),rotated=query.has('rotated');
  const asset={id:'original',name:'Retangular',fileName:'original.png',sourceUrl:portrait?'/portrait.png':'/landscape.png',
    geometry:{shape:'circle',widthMm:50,heightMm:50,cornerStyle:'sharp',cornerRadiusMm:0,rotationDegrees:0,allowPrintRotation:true},
    margins:{bleedMm:2,safeMarginMm:2},crop:{scale:1,offsetX:rotated ? .3 : 0,offsetY:rotated ? -.2 : 0,rotationDegrees:rotated ? 25 : 0},approved:false};
  window.saved=null;
  createRoot(document.getElementById('root')).render(<ArtworkGuidedStudio initialAsset={asset} initialStep="retouch" onClose={()=>{}}
    onRetouch={async(art,file)=>{window.saved=file;return {...art,id:'retouched',sourceUrl:file.dataUrl};}}
    onPrepare={async(art,crop)=>{const image=new Image();image.src=art.sourceUrl;await image.decode();const canvas=document.createElement('canvas');canvas.width=canvas.height=500;
      const context=canvas.getContext('2d');context.beginPath();context.arc(250,250,250,0,Math.PI*2);context.clip();drawArtworkFrame(context,image,image.naturalWidth,image.naturalHeight,500,500,crop);
      window.prepared={crop,dataUrl:canvas.toDataURL()};return {...art,crop,preparedUrl:canvas.toDataURL()};}}
    onApprove={async()=>{}}/>);
` }, bundle: true, write: false, outfile: "app.js", format: "iife", jsx: "automatic", alias: { "@": resolve(root, "src") }, define: { "process.env.NODE_ENV": '"production"' },
  plugins: [{ name: "isolated-next", setup(builder) {
    builder.onResolve({ filter: /^next\/dynamic$/ }, args => ({ path: args.path, namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ loader: "js", resolveDir: root,
      contents: "import React from 'react';export default loader=>{const Component=React.lazy(()=>loader().then(value=>({default:value})));return props=>React.createElement(React.Suspense,{fallback:null},React.createElement(Component,props));}" }));
  } }],
});
stop();
const utilities = await postcss([tailwind({ content: ["./src/components/quotes/**/*.tsx", "./src/components/ui/**/*.tsx"] })]).process("@tailwind base;@tailwind components;@tailwind utilities;", { from: undefined });
const images = new Map();
for (const portrait of [false, true]) {
  const width = portrait ? 300 : 600, height = portrait ? 600 : 300;
  const stripe = { width: portrait ? width : 200, height: portrait ? 200 : height };
  const bands = [];
  for (const [index, background] of ["#ff0000", "#00aa00", "#0000ff"].entries()) {
    bands.push({ input: await sharp({ create: { ...stripe, channels: 4, background } }).png().toBuffer(), left: portrait ? 0 : index * 200, top: portrait ? index * 200 : 0 });
  }
  images.set(portrait ? "/portrait.png" : "/landscape.png", await sharp({ create: { width, height, channels: 4, background: "white" } }).composite(bands).png().toBuffer());
}
const server = createServer((req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  if (images.has(path)) { res.setHeader("content-type", "image/png"); return res.end(images.get(path)); }
  if (path === "/app.js") { res.setHeader("content-type", "text/javascript"); return res.end(bundle.outputFiles[0].contents); }
  if (path === "/utilities.css") { res.setHeader("content-type", "text/css"); return res.end(utilities.css); }
  res.setHeader("content-type", "text/html; charset=utf-8");
  res.end('<!doctype html><html lang="pt-BR"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/utilities.css"></head><body><div id="root"></div><script src="/app.js"></script></body></html>');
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
  for (const width of [1440, 390, 320]) for (const portrait of [false, true]) {
    const height = width === 320 ? 640 : 900;
    await page.setViewportSize({ width, height });
    await page.goto(`${base}/?${portrait ? "portrait=1" : ""}`, { waitUntil: "networkidle" });
    const canvas = page.getByLabel("Editor da arte Retangular"); await canvas.waitFor();
    await page.getByText("Carregando imagem...").waitFor({ state: "hidden" });
    const original = await canvas.evaluate(canvas => {
      const context = canvas.getContext("2d"), colors = { red: 0, blue: 0 };
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
      for (let i = 0; i < data.length; i += 4) { if (data[i] > 230 && data[i + 2] < 20) colors.red++; if (data[i + 2] > 230 && data[i] < 20) colors.blue++; }
      return { width: canvas.width, height: canvas.height, ...colors };
    });
    assert.equal(original.width, portrait ? 300 : 600); assert.equal(original.height, portrait ? 600 : 300);
    assert.ok(original.red > 50_000 && original.blue > 50_000, "Both ends of the original must remain available");
    const bounds = await canvas.boundingBox(); assert.ok(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= width && bounds.y + bounds.height <= height);
    if (!portrait) {
      await page.getByLabel("Selecionar cor", { exact: true }).fill("#aa33cc");
      await page.getByRole("button", { name: /^Preencher: Preencher uma área/ }).click();
      await canvas.click();
      const apply = page.getByRole("button", { name: "Aplicar preenchimento", exact: true });
      await apply.waitFor();
      await page.waitForFunction(() => getComputedStyle(document.querySelector('button[aria-label="Aplicar preenchimento"]')).backgroundColor === "rgb(252, 211, 77)");
      await page.locator("aside").evaluate(aside => { aside.scrollTop = aside.scrollHeight; });
      const applyBounds = await apply.boundingBox();
      assert.ok(applyBounds && applyBounds.y >= 0 && applyBounds.y + applyBounds.height <= height && applyBounds.x >= 0 && applyBounds.x + applyBounds.width <= width, "Fill confirmation must stay visible without scrolling the tools");
      assert.equal(await apply.evaluate(button => Boolean(button.closest("footer")) && !button.closest("aside")), true);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
      await page.screenshot({ path: `/tmp/artwork-fill-confirmation-${width}.png` });
      await apply.click();
      await page.getByRole("button", { name: "Salvar e enquadrar", exact: true }).waitFor();
      const purple = await canvas.evaluate(canvas => {
        const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
        let count = 0; for (let i = 0; i < data.length; i += 4) if (data[i] === 170 && data[i + 1] === 51 && data[i + 2] === 204) count++; return count;
      });
      assert.ok(purple > 1000, "Applying the preview must keep the chosen fill color");
      const incorporate = page.getByRole("button", { name: /^Incorporar tudo:/ });
      assert.equal(await incorporate.isEnabled(), true);
      await page.waitForFunction(() => getComputedStyle(document.querySelector('button[aria-label^="Incorporar tudo:"]')).backgroundColor === "rgb(252, 211, 77)");
      assert.equal(await incorporate.evaluate(button => getComputedStyle(button).backgroundColor), "rgb(252, 211, 77)");
      await incorporate.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `/tmp/artwork-incorporate-highlight-${width}.png` });
      await page.getByRole("button", { name: /^Desfazer última alteração/ }).click();
      await page.getByRole("button", { name: /^Preencher: Preencher uma área/ }).click();
      await canvas.click();
      await page.getByRole("button", { name: "Cancelar preenchimento", exact: true }).click();
      assert.equal(await incorporate.isEnabled(), false, "Cancel must not apply the preview");
      await page.getByRole("button", { name: /^Pincel: Pintar/ }).click();
    }
    await page.getByRole("button", { name: "Expandir editor", exact: true }).click();
    await page.getByRole("button", { name: "Restaurar tamanho do editor", exact: true }).click();
    await page.screenshot({ path: `/tmp/artwork-rectangle-retouch-${width}-${portrait ? "portrait" : "landscape"}.png` });
    await page.getByRole("button", { name: "Completar bordas", exact: true }).click();
    await page.getByLabel("Cor do fundo").fill("#eeeeee");
    await page.getByRole("button", { name: "Salvar e enquadrar", exact: true }).click();
    const svg = page.getByLabel("Retangular", { exact: true }); await svg.waitFor();
    await page.waitForFunction(() => document.querySelector('svg[aria-label="Retangular"] image') !== null);
    assert.equal(await svg.getAttribute("viewBox"), portrait ? "0 -500 1000 2000" : "-500 0 2000 1000");
    assert.equal(await page.evaluate(() => "framing" in window.saved), false, "Uploads must not receive UI-only framing metadata");
    const saved = await page.evaluate(async () => { const image = new Image(); image.src = window.saved.dataUrl; await image.decode(); return { width: image.naturalWidth, height: image.naturalHeight }; });
    assert.equal(saved.width, original.width); assert.equal(saved.height, original.height);
    await page.getByRole("slider", { name: portrait ? /Posição vertical/ : /Posição horizontal/ }).fill("1");
    await page.screenshot({ path: `/tmp/artwork-rectangle-crop-${width}-${portrait ? "portrait" : "landscape"}.png` });
    await page.getByRole("button", { name: "Revisar e aprovar", exact: true }).click();
    await page.getByAltText("Arte final para aprovação").waitFor();
    const prepared = await page.evaluate(async portrait => {
      const image = new Image(); image.src = window.prepared.dataUrl; await image.decode(); const canvas = document.createElement("canvas"); canvas.width = canvas.height = 500;
      const context = canvas.getContext("2d"); context.drawImage(image, 0, 0);
      return Array.from(context.getImageData(portrait ? 250 : 100, portrait ? 100 : 250, 1, 1).data);
    }, portrait);
    assert.ok(prepared[0] > 220 && prepared[1] < 30 && prepared[2] < 30, "Final cut must reveal the end of the original after displacement");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
  }
  await page.goto(`${base}/?rotated=1`, { waitUntil: "networkidle" });
  await page.getByText("Carregando imagem...").waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Completar bordas", exact: true }).click(); await page.getByLabel("Cor do fundo").fill("#eeeeee");
  await page.getByRole("button", { name: "Salvar e enquadrar", exact: true }).click();
  await page.getByLabel("Retangular", { exact: true }).waitFor();
  assert.ok(Number(await page.getByRole("slider", { name: /^Zoom/ }).inputValue()) > 1, "Saving a rotated workspace must preserve its reference cut window");
  assert.deepEqual(errors, []);
  console.log("Rectangular artwork browser passed: full originals, saved retouches, final cuts, rotation, fitted viewports and fullscreen at 1440/390/320px.");
} finally { await browser?.close(); await new Promise(done => server.close(done)); }
