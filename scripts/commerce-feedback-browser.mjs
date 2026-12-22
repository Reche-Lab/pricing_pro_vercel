import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { mkdir, readFile } from "node:fs/promises";
import { resolve, extname } from "node:path";
import { build, stop } from "esbuild";
import postcss from "postcss";
import tailwind from "tailwindcss";
const root = process.cwd(), output = "/tmp/commerce-feedback-browser";
await mkdir(output, { recursive: true });
const fixtures = await build({ stdin: { contents: "export * from './src/tests/fixtures/commerce-feedback';", resolveDir: root, loader: "ts" }, bundle: true, write: false, platform: "node", format: "esm" });
const { feedbackEntry, feedbackWorkspace, feedbackOrderId, feedbackQuoteId } = await import(`data:text/javascript;base64,${Buffer.from(fixtures.outputFiles[0].contents).toString("base64")}`);
const bundle = await build({ stdin: { resolveDir: root, loader: "tsx", contents: `
  import React from'react';import{createRoot}from'react-dom/client';
  import{StoreFeedbackPrompt}from'./src/components/commerce/StoreFeedback';
  import{StoreAssistantLauncher}from'./src/components/commerce/StoreAssistantLauncher';
  import{CommerceFeedback}from'./src/components/commerce/CommerceFeedback';
  const dark=new URLSearchParams(location.search).get('theme')==='dark';
  const settings={name:'Ground Shop',contactPhone:'11999990000',contactEmail:'loja@example.test'};
  createRoot(document.getElementById('root')).render(location.pathname==='/admin'?<main className="admin"><CommerceFeedback/></main>:<main data-theme={dark?'dark':'light'} className="shop"><header><strong>Ground Shop</strong><span>Sua ideia ganha forma</span></header><h1>Seu pedido está confirmado</h1><section className="product"><img src="/mockups/botton-25mm-v1/base-verso.png" alt="Botton personalizado"/><div><strong>Botton personalizado</strong><span>50 unidades</span><span>Pagamento confirmado</span></div></section><StoreFeedbackPrompt api="/api/store/shop" context={{journey:'order',page:'order',orderId:'${feedbackOrderId}'}}/><h2>Seu orçamento também está salvo</h2><a href="#pdf" className="pdf">Baixar orçamento PDF</a><StoreFeedbackPrompt api="/api/store/shop" context={{journey:'quote',page:'quote',quoteId:'${feedbackQuoteId}'}}/><StoreAssistantLauncher api="/api/store/shop" base="/loja/shop" settings={settings} page="produto" context={{location:'product'}} onCartChanged={async()=>{throw new Error('Feedback must not change the cart')}}/></main>);
` }, bundle: true, write: false, outfile: "app.js", format: "iife", jsx: "automatic", alias: { "@": resolve(root, "src") }, loader: { ".module.css": "local-css" }, define: { "process.env.NODE_ENV": '"production"' },
  plugins: [{ name: "isolated-next", setup(builder) {
    builder.onResolve({ filter: /^next\/(link|navigation|dynamic)$/ }, args => ({ path: args.path, namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ loader: "js", resolveDir: root, contents: args.path.endsWith("link")
      ? "import React from'react';export default function Link({children,prefetch,...props}){return React.createElement('a',props,children)}"
      : args.path.endsWith("dynamic") ? "import React,{lazy,Suspense}from'react';export default function dynamic(load){const C=lazy(()=>load().then(value=>({default:value})));return props=>React.createElement(Suspense,{fallback:null},React.createElement(C,props))}"
        : "export const useRouter=()=>({push:()=>{}});export const useSearchParams=()=>new URLSearchParams(location.search);export const usePathname=()=>location.pathname;" }));
  } }] });
stop();
const css = await postcss([tailwind({ content: [resolve(root, "src/components/commerce/StoreFeedback.tsx"), resolve(root, "src/components/commerce/CommerceFeedback.tsx")] })]).process("@tailwind base;@tailwind components;@tailwind utilities;", { from: undefined });
const assets = new Map(bundle.outputFiles.map(file => [`/${file.path.split("/").at(-1)}`, file.contents])); assets.set("/utilities.css", css.css);
const html = `<!doctype html><html lang="pt-BR"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/utilities.css"><link rel="stylesheet" href="/app.css"><style>body{margin:0;font-family:system-ui,sans-serif;background:#09090b;color:#fafafa}button{cursor:pointer}.admin{max-width:1200px;margin:auto;padding:24px}.shop{--surface:#fff;--soft:#f1f5f4;--line:#cbd5d1;--ink:#18251f;--muted:#52645b;--accent:#047857;--accent-ink:#fff;background:#fff;color:var(--ink);max-width:860px;min-height:100vh;padding:24px 24px 120px;margin:auto;box-sizing:border-box}.shop[data-theme=dark]{--surface:#18181b;--soft:#27272a;--line:#52525b;--ink:#f4f4f5;--muted:#b4b4bc;--accent:#6ee7b7;--accent-ink:#052e16;background:#101212}.shop>header{display:flex;justify-content:space-between;gap:16px;align-items:center;border-bottom:1px solid var(--line);padding:0 0 20px;margin-bottom:24px}.shop>header>strong{font-size:24px}.shop>header>span{font-size:12px;color:var(--muted)}h1{font-size:22px;line-height:1.5;font-weight:650}h2{font-size:18px;font-weight:600;line-height:1.6}.product{display:flex;align-items:center;gap:18px;padding:22px 0}.product img{object-fit:contain;width:94px;height:94px;background:#f4f4f5;border-radius:6px}.product>div{display:grid;gap:8px;font-size:14px}.product span{font-size:13px;color:var(--muted)}.pdf{display:inline-flex;padding:10px 0;min-height:44px;text-decoration:underline;font-size:13px}@media(max-width:600px){.admin,.shop{padding:16px 16px 120px}.shop>header{align-items:start;flex-direction:column;gap:4px}h1{font-size:20px}}</style><body><div id="root"></div><script src="/app.js"></script></body></html>`;
let knownSource = null, answered = new Set(), submissions = [], failNext = false;
let workspace = structuredClone(feedbackWorkspace), events = [];
const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, "http://127.0.0.1"), path = url.pathname;
    const json = (value, status = 200) => { response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }); response.end(JSON.stringify(value)); };
    if (path.startsWith("/api/")) {
      let raw = ""; for await (const chunk of request) raw += chunk; const body = raw ? JSON.parse(raw) : null;
      if (path === "/api/store/shop/assistant") return json({ enabled: false });
      if (path === "/api/store/shop/support") return json({ contact: { name: "", email: "", whatsapp: "" } });
      if (path === "/api/store/shop/feedback") {
        if (request.method === "GET") return json({ source: knownSource, answered: answered.has(url.searchParams.get("orderId") || url.searchParams.get("quoteId")) });
        submissions.push(body);
        if (failNext) { failNext = false; return json({ error: "Não foi possível enviar. Tente novamente." }, 503); }
        knownSource ||= body.source; answered.add(body.context.orderId || body.context.quoteId);
        return json({ ok: true, id: feedbackEntry.id }, 201);
      }
      if (path === "/api/commerce/admin/feedback") {
        if (request.method === "POST") {
          const entry = workspace.entries.find(entry => entry.id === body.id); assert.equal(body.version, entry.version);
          entry.status = body.status; entry.version++; entry.assigneeId = body.assigneeId; entry.assigneeName = workspace.members.find(member => member.id === body.assigneeId)?.name || null;
          events.unshift({ id: crypto.randomUUID(), actor: "Equipe Ground Shop", status: body.status, assignee: entry.assigneeName, note: body.note, createdAt: new Date().toISOString() });
          return json({ entry, events });
        }
        if (url.searchParams.has("id")) return json({ entry: workspace.entries.find(entry => entry.id === url.searchParams.get("id")), events });
        const entries = workspace.entries.filter(entry => ["status", "experience"].every(key => !url.searchParams.get(key) || url.searchParams.get(key) === "all" || entry[key] === url.searchParams.get(key)));
        return json({ ...workspace, entries, total: entries.length });
      }
      throw new Error(`Unexpected API: ${path}`);
    }
    if (assets.has(path)) { response.setHeader("content-type", path.endsWith(".css") ? "text/css" : "text/javascript"); return response.end(assets.get(path)); }
    if (path.startsWith("/mockups/")) { const file = resolve(root, "public", `.${path}`); assert(file.startsWith(resolve(root, "public") + "/")); response.setHeader("content-type", extname(path) === ".png" ? "image/png" : "application/octet-stream"); return response.end(await readFile(file)); }
    response.setHeader("content-type", "text/html; charset=utf-8"); response.end(html);
  } catch (error) { response.writeHead(500); response.end(JSON.stringify({ error: error.message })); }
});
let browser;
try {
  await new Promise(done => server.listen(0, "127.0.0.1", done)); const origin = `http://127.0.0.1:${server.address().port}`;
  const require = createRequire(import.meta.url), { chromium } = require(process.env.COMMERCE_PLAYWRIGHT_PATH || "playwright");
  browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--renderer-process-limit=1", "--js-flags=--max-old-space-size=64"] });
  const context = await browser.newContext({ reducedMotion: "reduce" });
  await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const page = await context.newPage(), errors = []; page.on("pageerror", error => errors.push(error.message));
  const fits = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, "No viewport overflow");
  for (const width of [1440, 390, 320]) {
    workspace = structuredClone(feedbackWorkspace); events = [];
    await page.setViewportSize({ width, height: 900 }); await page.goto(`${origin}/admin`); await page.getByText("Avaliações recebidas", { exact: true }).waitFor(); await fits();
    await page.screenshot({ path: `${output}/admin-${width}.png`, fullPage: true });
    await page.getByRole("button", { name: "Analisar", exact: true }).first().click();
    const dialog = page.getByRole("dialog"); await dialog.getByRole("button", { name: "Salvar tratamento" }).waitFor();
    await dialog.getByLabel("Situação da avaliação", { exact: true }).selectOption("in_progress");
    await dialog.getByLabel("Responsável", { exact: true }).selectOption(workspace.members[0].id);
    await dialog.getByLabel("Observação interna", { exact: true }).fill("Revisar o ajuste da arte no celular.");
    await dialog.getByRole("button", { name: "Salvar tratamento" }).click(); await dialog.getByText("Tratamento registrado no histórico.", { exact: true }).waitFor();
    assert.equal(await dialog.getByText("Revisar o ajuste da arte no celular.", { exact: true }).count(), 1); await fits();
    await page.screenshot({ path: `${output}/treatment-${width}.png` }); await dialog.getByRole("button", { name: "Voltar", exact: true }).click();
    for (const theme of ["light", "dark"]) {
      knownSource = null; answered = new Set(); submissions = []; await page.goto(`${origin}/shop?theme=${theme}`);
      const prompt = page.getByRole("region", { name: "Avaliação da experiência" }).first();
      // A named section has region semantics; the prompt never opens a modal by itself.
      await prompt.getByRole("button", { name: "Tive dificuldade" }).waitFor();
      assert.equal(await page.getByRole("dialog").count(), 0); await fits();
      await page.screenshot({ path: `${output}/invitation-${theme}-${width}.png`, fullPage: true });
      await prompt.getByRole("button", { name: "Tive dificuldade" }).click();
      const form = page.getByRole("dialog"); await form.getByRole("radio", { name: "Busca no Google" }).waitFor();
      await form.getByRole("checkbox", { name: "Enviar ou ajustar a arte" }).check();
      await form.getByRole("radio", { name: "Busca no Google" }).check();
      await form.getByLabel("O que podemos melhorar?", { exact: false }).fill("Gostaria de ajustar a arte com mais facilidade no celular.");
      const geometry = await form.boundingBox(); assert(geometry.x >= 0 && geometry.x + geometry.width <= width + 1);
      const sendButton = await form.getByRole("button", { name: "Enviar avaliação" }).boundingBox();
      assert(sendButton && sendButton.y >= 0 && sendButton.y + sendButton.height <= 901, `Send action must stay visible without scrolling optional fields: ${JSON.stringify({ width, theme, sendButton, geometry })}`);
      assert.equal(await form.evaluate(element => element.scrollWidth > element.clientWidth + 1), false);
      await page.screenshot({ path: `${output}/survey-${theme}-${width}.png` });
      failNext = true; await form.getByRole("button", { name: "Enviar avaliação" }).click(); await form.getByRole("alert").waitFor();
      const firstId = submissions[0].requestId; await form.getByRole("button", { name: "Enviar avaliação" }).click();
      await form.getByText("Sua opinião chegou à equipe", { exact: true }).waitFor(); assert.equal(submissions[1].requestId, firstId);
      await form.getByRole("button", { name: "Continuar na loja" }).click();
      assert.equal(await page.getByRole("region", { name: "Avaliação da experiência" }).count(), 1);
      await page.getByRole("region", { name: "Avaliação da experiência" }).getByRole("button", { name: "Foi fácil" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Enviar avaliação" }).click({ trial: true });
      assert.equal(await page.getByRole("dialog").getByRole("radio", { name: "Busca no Google" }).count(), 0, "Origin must not be asked twice");
      await page.getByRole("dialog").getByRole("button", { name: "Agora não", exact: true }).click();
      await page.getByRole("button", { name: "Ajuda e sugestões", exact: true }).click();
      await page.getByRole("dialog").getByRole("button", { name: /Preciso de ajuda agora/ }).click();
      await page.getByRole("dialog", { name: "Preciso de ajuda com minha compra" }).waitFor();
      assert.equal(submissions.length, 2, "Human help must not create a survey");
      await page.keyboard.press("Escape"); await fits();
      assert.equal(await page.evaluate(() => document.body.style.overflow), "");
    }
  }
  assert.deepEqual(errors, []); console.log(`Feedback surveys, origin memory, retry, human help and admin treatment passed at 1440/390/320px in light/dark. Screenshots: ${output}`);
} finally { if (browser) await browser.close(); if (server.listening) await new Promise(done => server.close(done)); }
