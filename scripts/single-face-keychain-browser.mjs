import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { build, stop } from "esbuild";
import postcss from "postcss";
import tailwind from "tailwindcss";

const root = process.cwd();
const model = JSON.parse(await readFile("public/mockups/chaveiro-uma-face-v1/modelo.json", "utf8"));
const geometry = { shape: "circle", widthMm: 35, heightMm: 35, cornerStyle: "sharp", cornerRadiusMm: 0, rotationDegrees: 0, allowPrintRotation: true };
const bundle = await build({ stdin: { loader: "tsx", resolveDir: root, contents: `
  import React,{useState}from'react';import{createRoot}from'react-dom/client';import{StoreProductMockup}from'./src/components/commerce/StoreProductMockup';
  window.ready=0;document.documentElement.dataset.theme=new URLSearchParams(location.search).get('theme')||'light';
  function App(){const[scale,setScale]=useState(1),[offsetX,setOffsetX]=useState(0);return <main><h1>Chaveiro de uma face</h1><div className="controls"><label>Zoom da arte<input type="range" min="0.3" max="2" step="0.1" value={scale} onChange={event=>setScale(Number(event.target.value))}/></label><label>Deslocamento horizontal<input type="range" min="-1" max="1" step="0.1" value={offsetX} onChange={event=>setOffsetX(Number(event.target.value))}/></label></div><div className="previews">{['front','back'].map(side=><StoreProductMockup key={side} name="Chaveiro de uma face" sourceUrl="/sample.png" geometry={${JSON.stringify(geometry)}} margins={{safeMarginMm:2,bleedMm:3}} model={${JSON.stringify(model)}} fixedSide={side} frame={{scale,offsetX,offsetY:0,rotationDegrees:0}} onRenderReady={()=>window.ready++}/>)}</div></main>}
  createRoot(document.getElementById('root')).render(<App/>);
` }, bundle: true, write: false, outfile: "app.js", format: "iife", jsx: "automatic", alias: { "@": resolve(root, "src") }, define: { "process.env.NODE_ENV": '"production"' } }); stop();
const utility = await postcss([tailwind({ content: ["./src/components/commerce/StoreProductMockup.tsx"] })]).process("@tailwind base;@tailwind components;@tailwind utilities;", { from: undefined });
const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, "http://localhost").pathname;
    if (path === "/app.js") { res.setHeader("content-type", "application/javascript"); res.end(bundle.outputFiles[0].contents); return; }
    if (path.startsWith("/mockups/chaveiro-uma-face-v1/") && /^\/mockups\/chaveiro-uma-face-v1\/[a-z-]+\.png$/.test(path)) { res.setHeader("content-type", "image/png"); res.end(await readFile(resolve(root, `public${path}`))); return; }
    if (path === "/sample.png") { res.setHeader("content-type", "image/png"); res.end(await readFile(resolve(root, "assets/commerce/ground-shop-world-flags/bandeira-brasil.png"))); return; }
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end(`<!doctype html><html lang="pt-BR"><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>${utility.css}
      html{background:#f2f5f3;color:#1c3027;font:14px Arial,sans-serif}html[data-theme=dark]{background:#111714;color:#edf8f1}main{max-width:980px;margin:auto;padding:24px}h1{font-size:24px;margin-bottom:20px}.previews{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px}.controls{display:flex;gap:24px;flex-wrap:wrap;margin-bottom:24px}.controls label{display:grid;gap:10px}input{max-width:100%}@media(max-width:640px){main{padding:16px}.previews{grid-template-columns:minmax(0,1fr)}}
    </style></head><body><div id="root"></div><script src="/app.js"></script></body></html>`);
  } catch { res.statusCode = 500; res.end("Fixture unavailable"); }
});
await new Promise(done => server.listen(0, "127.0.0.1", done));
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || "/home/inngage/.npm/_npx/e41f203b7505f1fb/node_modules/playwright");
let browser, page;
try {
  browser = await chromium.launch({ headless: true, args: ["--renderer-process-limit=1", "--js-flags=--max-old-space-size=96"] });
  page = await browser.newPage(); const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  for (const width of [1280, 390, 320]) for (const theme of ["light", "dark"]) {
    await page.setViewportSize({ width, height: 1000 }); await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`);
    await page.waitForFunction(() => window.ready >= 2);
    const canvases = page.locator("canvas"); assert.equal(await canvases.count(), 2);
    const pixels = async index => canvases.nth(index).evaluate(canvas => {
      const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      let alpha = 0, hardware = 0, hash = 2166136261;
      for (let i = 0; i < data.length; i++) { hash = Math.imul(hash ^ data[i], 16777619) >>> 0; if (i % 4 === 3 && data[i] > 100) { alpha++; if (i / 4 / canvas.width < canvas.height * .45) hardware++; } }
      return { alpha, hardware, hash, corner: data[3] };
    });
    const front = await pixels(0), back = await pixels(1);
    assert.ok(front.alpha > 5000 && front.hardware > 500); assert.ok(back.alpha > 5000 && back.hardware > 500);
    assert.equal(front.corner, 0); assert.equal(back.corner, 0); assert.notEqual(front.hash, back.hash);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await page.screenshot({ path: `/tmp/keychain-single-face-${theme}-${width}.png`, fullPage: true });
    await page.getByLabel("Zoom da arte").fill("0.6"); await page.getByLabel("Deslocamento horizontal").fill("0.2");
    await page.waitForFunction(() => window.ready >= 4);
    assert.notEqual((await pixels(0)).hash, front.hash); assert.equal((await pixels(1)).hash, back.hash, "The metal rear cannot change with the customer's artwork framing.");
    assert.equal(await page.getByRole("alert").count(), 0);
    if (width === 1280) {
      await page.getByRole("button", { name: "Ampliar produto", exact: true }).first().click();
      await page.getByRole("button", { name: "Fechar ampliação" }).waitFor();
      await page.waitForFunction(() => document.querySelector('[role="dialog"] canvas')?.width === 640);
      await page.keyboard.press("Escape");
    }
    console.log(`Keychain front/back verified at ${width}px (${theme}): loaded alpha photos, visible ring/chain, framing changes only the front.`);
  }
  assert.deepEqual(errors, []);
} catch (error) { await page?.screenshot({ path: "/tmp/keychain-single-face-failure.png", fullPage: true }).catch(() => {}); throw error; }
finally { await browser?.close(); await new Promise(done => server.close(done)); }
