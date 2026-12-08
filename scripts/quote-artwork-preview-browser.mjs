import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { build, stop } from "esbuild";
import postcss from "postcss";
import tailwind from "tailwindcss";
import sharp from "sharp";

// Real quote adapter, crop editor and product canvases; no tenant or external API calls.
const root = process.cwd();
const bundle = await build({ stdin: { resolveDir: root, loader: "tsx", contents: `
  import React from 'react';import{createRoot}from'react-dom/client';
  import{QuoteArtworkGuidedStudio}from'./src/components/quotes/QuoteArtworkGuidedStudio';
  import{drawArtworkFrame}from'./src/components/quotes/artwork-frame-canvas';
  import{circularMockupPresets}from'./src/domain/commerce/mockup-presets';
  const item={id:'item',description:'Botton 2,5 cm',quantity:10,print_shape:'circle',print_width_mm:'25',print_height_mm:'25',print_safe_margin_mm:'1.5',print_bleed_mm:'2',product_mockup:circularMockupPresets[0].model};
  const artwork={id:'original',file_name:'arte-retangular.png',artwork_name:'Arte do cliente',data_url:'/original.png',crop_scale:'1',approval_status:'pending'};
  window.__mutations=[];
  window.fetch=async(url,options={})=>{
    window.__mutations.push({url,body:JSON.parse(options.body||'null')});
    if(String(url).endsWith('/prepare')){
      const image=new Image();image.src='/original.png';await image.decode();const canvas=document.createElement('canvas');canvas.width=canvas.height=600;
      const context=canvas.getContext('2d');context.fillStyle='white';context.fillRect(0,0,600,600);drawArtworkFrame(context,image,image.naturalWidth,image.naturalHeight,600,600,JSON.parse(options.body));
      return Response.json({artwork:{prepared_data_url:canvas.toDataURL()}});
    }
    return Response.json({ok:true});
  };
  createRoot(document.getElementById('root')).render(<QuoteArtworkGuidedStudio quoteId="quote" item={item} artwork={artwork} productionQuantity={10} initialStep="crop" onChanged={()=>{}} onClose={()=>{}}/>);
` }, bundle: true, write: false, outfile: "app.js", format: "iife", jsx: "automatic", alias: { "@": resolve(root, "src") }, define: { "process.env.NODE_ENV": '"production"' },
  plugins: [{ name: "isolated-next", setup(builder) {
    builder.onResolve({ filter: /^next\/dynamic$/ }, args => ({ path: args.path, namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ loader: "js", resolveDir: root,
      contents: "import React from'react';export default loader=>{const Component=React.lazy(()=>loader().then(value=>({default:value})));return props=>React.createElement(React.Suspense,{fallback:null},React.createElement(Component,props));}" }));
  } }],
});
stop();
const utilities = await postcss([tailwind({ content: ["./src/components/quotes/**/*.tsx", "./src/components/commerce/StoreProductMockup.tsx", "./src/components/ui/**/*.tsx"] })]).process("@tailwind base;@tailwind utilities;", { from: undefined });
const original = await sharp({ create: { width: 600, height: 300, channels: 4, background: "#ee3311" } }).composite([
  { input: await sharp({ create: { width: 200, height: 300, channels: 4, background: "#228844" } }).png().toBuffer(), left: 200, top: 0 },
  { input: await sharp({ create: { width: 200, height: 300, channels: 4, background: "#3344dd" } }).png().toBuffer(), left: 400, top: 0 },
]).png().toBuffer();
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  if (path === "/original.png") { res.setHeader("content-type", "image/png"); return res.end(original); }
  if (/^\/mockups\/[a-z0-9-]+\/[a-z0-9-]+\.png$/.test(path)) {
    const bytes = await readFile(resolve(root, "public" + path)).catch(() => null);
    res.statusCode = bytes ? 200 : 404; res.setHeader("content-type", "image/png"); return res.end(bytes);
  }
  if (path === "/app.js") { res.setHeader("content-type", "text/javascript"); return res.end(bundle.outputFiles[0].contents); }
  if (path === "/utilities.css") { res.setHeader("content-type", "text/css"); return res.end(utilities.css); }
  res.setHeader("content-type", "text/html; charset=utf-8");
  res.end('<!doctype html><html lang="pt-BR"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/utilities.css"></head><body style="background:#09090b"><div id="root"></div><script src="/app.js"></script></body></html>');
});
await new Promise((done, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", done); });
const base = `http://127.0.0.1:${server.address().port}`;
if (process.argv.includes("--serve")) console.log(`Quote artwork preview (simulated saves): ${base}`);
else {
  const require = createRequire(import.meta.url), { chromium } = require(process.env.COMMERCE_PLAYWRIGHT_PATH || "playwright");
  let browser;
  try {
    browser = await chromium.launch({ headless: true, executablePath: process.env.COMMERCE_BROWSER_EXECUTABLE || undefined, args: ["--no-sandbox", "--disable-dev-shm-usage", "--renderer-process-limit=1", "--js-flags=--max-old-space-size=128"] });
    const page = await browser.newPage(), errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(base, { waitUntil: "networkidle" });
      const product = page.getByRole("region", { name: "Simulação do produto final" });
      await product.waitFor();
      await page.waitForFunction(() => [...document.querySelectorAll('canvas[aria-label*="com a arte enquadrada"]')].filter(canvas => canvas.width > 250).length === 2);
      assert.equal(await product.locator('canvas').count(), 2);
      const front = product.locator('canvas').first();
      const before = await front.evaluate(canvas => canvas.toDataURL());
      await page.getByRole('slider', { name: 'Zoom' }).evaluate(input => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '0.6');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await page.waitForFunction(previous => document.querySelector('canvas')?.toDataURL() !== previous, before);
      assert.equal(await page.locator('svg[aria-label="Arte do cliente"] image').getAttribute('href'), '/original.png');
      assert.deepEqual(await page.evaluate(() => window.__mutations), []);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
      await page.screenshot({ path: `/tmp/quote-framing-preview-${width}.png`, fullPage: true });
      await page.getByRole('button', { name: 'Revisar e aprovar', exact: true }).click();
      await page.getByRole('heading', { name: 'Revisar e aprovar', exact: true }).waitFor();
      await page.waitForFunction(() => [...document.querySelectorAll('canvas')].length === 2 && [...document.querySelectorAll('canvas')].every(canvas => canvas.width > 250));
      const checkbox = page.getByRole('checkbox', { name: /Conferi os textos/ });
      await checkbox.waitFor(); assert.equal(await checkbox.isEnabled(), true);
      assert.equal((await page.evaluate(() => window.__mutations)).length, 1);
      assert.equal(await page.getByRole('img', { name: 'Arte final para aprovação' }).count(), 0);
      await page.screenshot({ path: `/tmp/quote-review-preview-${width}.png`, fullPage: true });
    }
    assert.deepEqual(errors, []);
    console.log('Quote live front/back previews verified: original rectangular image retained, zoom updates canvases, review uses prepared file, approval waits for both renders, desktop/mobile, no real mutations.');
  } finally { await browser?.close(); await new Promise(done => server.close(done)); }
}
