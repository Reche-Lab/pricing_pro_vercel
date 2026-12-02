import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { resolve, extname } from "node:path";
import { build, stop } from "esbuild";
import postcss from "postcss";
import tailwind from "tailwindcss";

const root = process.cwd();
const products = ["Botton", "Espelho", "Chaveiro"].map((category, index) => ({
  id: `00000000-0000-4000-8000-00000000000${index + 1}`, slug: `produto-${index}`, category, name: `${category} - 3,5 cm`, description: "Produto personalizado.",
  imageUrl: `/mockups/${["botton-25mm-v1", "espelho-redondo-v1", "botton-25mm-v1"][index]}/base-verso.png`, personalized: true, unitCents: 500, minQuantity: 1, maxQuantity: 1000, maxArtworks: 10, geometry: null, margins: { bleedMm: 2, safeMarginMm: 2 },
  offer: { originalUnitCents: 500, minimumUnitCents: 300, maxDiscountPercent: 40, discountQuantity: 100 },
}));
const settings = { name: "Ground Shop", description: "Personalizados", logoUrl: "", bannerUrl: "", accent: "#047857", experience: { style: "studio", motion: false }, contactEmail: "loja@example.test", contactPhone: "", pickupEnabled: false, deliveryEnabled: false, deliveryCents: 0, terms: "" };
const bundle = await build({ stdin: { loader: "tsx", resolveDir: root, contents: `import React from'react';import{createRoot}from'react-dom/client';import{Storefront}from'./src/components/commerce/Storefront';const query=new URLSearchParams(location.search);localStorage.setItem('commerce-theme:ground-shop',query.get('theme')||'light');createRoot(document.getElementById('root')).render(<Storefront slug="ground-shop" basePath="" products={${JSON.stringify(products)}} settings={${JSON.stringify(settings)}} path={query.has('category')?['categoria','Botton']:[]} paused={false}/>);` },
  bundle: true, write: false, outfile: "app.js", format: "iife", jsx: "automatic", loader: { ".module.css": "local-css" }, alias: { "@": resolve(root, "src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [{ name: "isolated-next", setup(builder) {
    builder.onResolve({ filter: /^next\/(link|navigation|dynamic)$/ }, args => ({ path: args.path, namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ loader: "js", resolveDir: root, contents: args.path === "next/link"
      ? "import React from'react';export default({children,prefetch,...props})=>React.createElement('a',props,children);"
      : args.path === "next/navigation" ? "const params=new URLSearchParams(location.search);export const useSearchParams=()=>params;export const useRouter=()=>({push(){}});"
      : "import React from'react';export default(load,options)=>{const C=React.lazy(()=>load().then(value=>({default:value})));return props=>React.createElement(React.Suspense,{fallback:null},React.createElement(C,props));};" }));
  } }] });
stop();
const utility = await postcss([tailwind({ content: ["./src/components/commerce/**/*.tsx"] })]).process("@tailwind base;@tailwind components;@tailwind utilities;", { from: undefined });
const assets = new Map(bundle.outputFiles.map(file => [`/${file.path.split("/").at(-1)}`, file.contents]));
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  if (path.startsWith("/api/")) { res.setHeader("content-type", "application/json"); if (path.endsWith("/cart")) { res.statusCode = 503; return res.end(JSON.stringify({ error: "Failed to fetch" })); } return res.end(JSON.stringify({ enabled: false })); }
  if (path === "/utilities.css") { res.setHeader("content-type", "text/css"); return res.end(utility.css); }
  if (assets.has(path)) { res.setHeader("content-type", path.endsWith(".js") ? "text/javascript" : "text/css"); return res.end(assets.get(path)); }
  if (path.startsWith("/mockups/") || path.startsWith("/studio/")) {
    try { res.setHeader("content-type", extname(path) === ".png" ? "image/png" : "image/webp"); return res.end(await readFile(resolve(root, "public", path.slice(1)))); } catch { res.statusCode = 404; return res.end(); }
  }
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
  for (const width of [1440, 390, 320]) for (const theme of ["light", "dark"]) for (const category of [false, true]) {
    await page.setViewportSize({ width, height: 950 }); await page.goto(`${base}/?theme=${theme}${category ? "&category=1" : ""}`, { waitUntil: "networkidle" });
    assert.match(await page.getByRole("heading", { level: 1 }).textContent(), category ? /Bottons personalizados/ : /Ground Shop.*Bottons e brindes personalizados/);
    assert.equal(await page.getByRole("alert").count(), 0);
    assert.equal(await page.getByText("Failed to fetch", { exact: true }).count(), 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `${theme} ${width}: overflow`);
    assert.ok(await page.locator('a[href="/categoria/Botton"]').count() > 0);
    if (category) assert.equal(await page.locator("[data-product-card]").count(), 1);
    else assert.equal(await page.getByRole("region", { name: "Estúdio Ground Shop" }).locator("img").evaluateAll(images => images.filter(image => image.alt).every(image => image.complete && image.naturalWidth > 0)), true);
    await page.screenshot({ path: `/tmp/commerce-seo-${category ? "category" : "home"}-${theme}-${width}.png`, fullPage: true });
    console.log(`${category ? "Category" : "Home"}: visible commercial heading, public content despite cart failure, category links and no overflow at ${width}px (${theme}).`);
  }
  assert.deepEqual(errors, []);
} finally { await browser?.close(); await new Promise(done => server.close(done)); }
