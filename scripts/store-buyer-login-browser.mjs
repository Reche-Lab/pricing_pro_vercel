import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { build, stop } from "esbuild";
import postcss from "postcss";
import tailwind from "tailwindcss";
const root = process.cwd();
const sender = "codigos.de.verificacao@groundshop.example.com.br";
const bundle = await build({ stdin: { loader: "tsx", resolveDir: root, contents: `import React from'react';import{createRoot}from'react-dom/client';import{BuyerLogin}from'./src/components/commerce/StoreBuyerLogin';import styles from'./src/components/commerce/store.module.css';const params=new URLSearchParams(location.search);createRoot(document.getElementById('root')).render(<main className={styles.store} data-theme={params.get('theme')||'light'} style={{'--accent':'#0e6070',padding:'24px 16px'}}><BuyerLogin api="/api/store/shop" disabled={false} forQuote={params.has('quote')} onLogged={async()=>{}}/></main>);` }, bundle: true, write: false, outfile: "app.js", format: "iife", jsx: "automatic", loader: { ".module.css": "local-css" }, alias: { "@": resolve(root, "src") }, define: { "process.env.NODE_ENV": '"production"' } }); stop();
const utility = await postcss([tailwind({ content: ["./src/components/commerce/StoreBuyerLogin.tsx"] })]).process("@tailwind base;@tailwind components;@tailwind utilities;", { from: undefined });
const assets = new Map(bundle.outputFiles.map(file => [`/${file.path.split("/").at(-1)}`, file.contents]));
const server = createServer((req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  if (path === "/api/store/shop/auth") { res.setHeader("content-type", "application/json"); return res.end(JSON.stringify({ senderEmail: sender, ...(req.method === "POST" ? { challengeId: "fixture-challenge" } : {}) })); }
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
  const context = await browser.newContext(); await context.route("**/*", route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  const page = await context.newPage(), errors = []; page.on("pageerror", error => errors.push(error.message));
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 950 });
    for (const theme of ["light", "dark"]) {
      await page.goto(`${base}/?theme=${theme}${theme === "dark" ? "&quote=1" : ""}`, { waitUntil: "networkidle" });
      await page.getByText(sender, { exact: true }).waitFor({ state: "visible" });
      assert.equal(await page.getByText("Spam", { exact: true }).isVisible(), true);
      assert.equal(await page.getByText("Lixo eletrônico", { exact: true }).isVisible(), true);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
      await page.screenshot({ path: `/tmp/store-buyer-login-${theme}-${width}.png`, fullPage: true });
      await page.getByLabel("Seu nome", { exact: true }).fill("Ana Cliente");
      await page.getByLabel("E-mail", { exact: true }).fill("ana@example.com");
      await page.getByRole("button", { name: "Receber código", exact: true }).click();
      await page.getByRole("heading", { name: "Confira seu e-mail", exact: true }).waitFor();
      assert.equal(await page.getByText(sender, { exact: true }).isVisible(), true);
      assert.equal(await page.getByText("Spam", { exact: true }).isVisible(), true);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
      await page.screenshot({ path: `/tmp/store-buyer-code-${theme}-${width}.png`, fullPage: true });
    }
    console.log(`Login sender and delivery guidance passed at ${width}px in both themes.`);
  }
  assert.deepEqual(errors, []);
} finally { await browser?.close(); await new Promise(done => server.close(done)); }
