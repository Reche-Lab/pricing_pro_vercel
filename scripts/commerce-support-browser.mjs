import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { build, stop } from "esbuild";
import postcss from "postcss";
import tailwind from "tailwindcss";

// Isolated UI fixture. No real customer, LLM, SMTP or database calls.
const root = process.cwd();
const bundle = await build({ stdin: { loader: "tsx", resolveDir: root, contents: `
  import React,{useEffect,useState} from 'react';import {createRoot} from 'react-dom/client';
  import {StoreAssistantLauncher} from './src/components/commerce/StoreAssistantLauncher';
  import {StoreSupportButton} from './src/components/commerce/StoreSupportButton';
  import {CommerceSupportInbox} from './src/components/commerce/CommerceSupportInbox';
  import {SidebarNav} from './src/components/layout/SidebarNav';
  const admin=new URLSearchParams(location.search).has('admin'),settings={name:'Ground Shop',contactPhone:'11999990000',contactEmail:'loja@example.test'};
  function App(){const[data,setData]=useState(null);useEffect(()=>{if(admin)fetch('/api/commerce/admin/support?status=new').then(r=>r.json()).then(setData)},[]);
    if(admin)return <div className="min-h-screen bg-zinc-950 text-zinc-100 lg:grid lg:grid-cols-[260px_minmax(0,1fr)]"><aside className="min-w-0 border-r border-zinc-800 p-3"><SidebarNav/></aside><main className="min-w-0 p-4 sm:p-6"><h1 className="mb-5 text-xl font-semibold">Atendimento da loja</h1>{data?<CommerceSupportInbox initial={data} userId="20000000-0000-4000-8000-000000000002" storeName="Ground Shop"/>:null}</main></div>;
    return <main className="mx-auto max-w-3xl p-4 sm:p-6"><h1 className="text-xl font-semibold">Finalizar minha compra</h1><p className="my-4">Carrinho: 5 bottons personalizados</p><StoreSupportButton api="/api/store/shop" context={{location:'checkout'}}/><StoreAssistantLauncher api="/api/store/shop" base="/loja/shop" settings={settings} onCartChanged={async()=>{throw new Error('Support must not change the cart')}}/></main>;
  }createRoot(document.getElementById('root')).render(<App/>);
` }, bundle: true, write: false, outfile: "app.js", format: "iife", jsx: "automatic", alias: { "@": resolve(root, "src") }, define: { "process.env.NODE_ENV": '"production"' },
  plugins: [{ name: "isolated-next", setup(builder) {
    builder.onResolve({ filter: /^next\/(dynamic|navigation|link)$/ }, args => ({ path: args.path, namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ loader: "js", resolveDir: root, contents: args.path === "next/dynamic"
      ? "import React from 'react';export default loader=>{const Component=React.lazy(()=>loader().then(value=>({default:value})));return props=>React.createElement(React.Suspense,{fallback:null},React.createElement(Component,props));}"
      : args.path === "next/link" ? "import React from 'react';export default ({children,prefetch,...props})=>React.createElement('a',props,children);"
      : "export const usePathname=()=>'/commerce/support';export const useSearchParams=()=>new URLSearchParams();export const useRouter=()=>({refresh(){},push(){}});" }));
  } }],
});
stop();
const utilities = await postcss([tailwind({ content: ["./src/components/commerce/CommerceSupportInbox.tsx", "./src/components/layout/SidebarNav.tsx", { raw: "min-h-screen bg-zinc-950 text-zinc-100 lg:grid lg:grid-cols-[260px_minmax(0,1fr)] min-w-0 border-r border-zinc-800 p-3 p-4 sm:p-6 mb-5 text-xl font-semibold mx-auto max-w-3xl my-4" }] })]).process("@tailwind base;@tailwind components;@tailwind utilities;", { from: undefined });
const assets = new Map(bundle.outputFiles.map(file => [`/${file.path.split('/').at(-1)}`, file.contents]));
const actor = "20000000-0000-4000-8000-000000000002";
let ticket = null, events = [], requestId = "", submissions = 0, loseAcknowledgment = false;
const workspace = status => ({ tickets: ticket && (status === "all" || status === ticket.status) ? [ticket] : [], total: ticket && (status === "all" || status === ticket.status) ? 1 : 0, page: 1,
  summary: { new: Number(ticket?.status === "new"), in_progress: Number(ticket?.status === "in_progress"), resolved: Number(ticket?.status === "resolved") }, members: [{ id: actor, name: "Equipe da loja" }] });
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/fixture/reset") { ticket = null; events = []; requestId = ""; submissions = 0; loseAcknowledgment = url.searchParams.has("lose"); return res.end("ok"); }
  if (url.pathname === "/api/store/shop/assistant") { res.statusCode = 503; res.setHeader("content-type", "application/json"); return res.end(JSON.stringify({ error: "Assistente indisponível" })); }
  if (url.pathname === "/api/me") { res.setHeader("content-type", "application/json"); return res.end(JSON.stringify({ profile: { role: "admin" }, commerce: { support: true, configure: true, read: false } })); }
  if (url.pathname === "/api/store/shop/support") {
    res.setHeader("content-type", "application/json");
    if (req.method !== "POST") return res.end(JSON.stringify({ contact: { name: "", email: "", whatsapp: "" } }));
    let text = ""; for await (const chunk of req) text += chunk; const body = JSON.parse(text);
    submissions++; if (requestId) assert.equal(body.requestId, requestId, "Retries must reuse their original idempotency key"); else requestId = body.requestId;
    ticket ??= { ...body, id: "10000000-0000-4000-8000-000000000001", reference: "AT-123456ABCDEF", status: "new", version: 1, assigneeId: null, assigneeName: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), orderId: null, context: { location: "checkout", cart: [{ productId: "product", name: "Botton personalizado", quantity: 5 }] } };
    if (loseAcknowledgment && submissions === 1) { res.statusCode = 503; return res.end(JSON.stringify({ error: "A conexão foi interrompida. Tente enviar novamente." })); }
    return res.end(JSON.stringify({ ok: true, reference: ticket.reference, alreadyCreated: submissions > 1 }));
  }
  if (url.pathname === "/api/commerce/admin/support") {
    res.setHeader("content-type", "application/json");
    if (req.method === "POST") {
      let text = ""; for await (const chunk of req) text += chunk; const body = JSON.parse(text);
      assert.equal(body.version, ticket.version); ticket = { ...ticket, status: body.status, assigneeId: body.assigneeId, assigneeName: body.assigneeId ? "Equipe da loja" : null, version: ticket.version + 1 };
      events.unshift({ id: String(ticket.version), actor: "Equipe da loja", status: ticket.status, assignee: ticket.assigneeName, createdAt: new Date().toISOString(), note: body.note });
      return res.end(JSON.stringify({ ticket, events }));
    }
    if (url.searchParams.has("id")) return res.end(JSON.stringify({ ticket, events }));
    return res.end(JSON.stringify(workspace(url.searchParams.get("status") ?? "new")));
  }
  if (url.pathname === "/utilities.css") { res.setHeader("content-type", "text/css"); return res.end(utilities.css); }
  if (assets.has(url.pathname)) { res.setHeader("content-type", url.pathname.endsWith(".js") ? "text/javascript" : "text/css"); return res.end(assets.get(url.pathname)); }
  res.setHeader("content-type", "text/html; charset=utf-8");
  res.end('<!doctype html><html lang="pt-BR" data-theme="dark"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/utilities.css"><link rel="stylesheet" href="/app.css"><style>body{--surface:#13191c;--ink:#edf4f3;--muted:#a3b3b2;--line:#354344;--soft:#203035;--accent:#64dcc3;--accent-ink:#062a22;background:#0c1316;color:#edf4f3;font-family:system-ui}body:has([data-theme=light]){--surface:#fff;--ink:#182d2b;--muted:#536864;--line:#bdceca;--soft:#edf7f2;--accent:#16745c;--accent-ink:#fff;background:#f5faf7;color:#182d2b}dialog{color-scheme:dark}</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>');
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
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 }); await page.request.get(`${base}/fixture/reset${width === 1440 ? "?lose=1" : ""}`);
    await page.goto(base, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Pedir ajuda à loja", exact: true }).first().click();
    const form = page.getByRole("dialog"); await form.waitFor();
    await form.getByRole("textbox", { name: "Seu nome" }).fill("Cliente navegador");
    if (width === 390) { await form.getByRole("radio", { name: "E-mail", exact: true }).check(); await form.getByRole("textbox", { name: /^E-mail/ }).fill("cliente@example.test"); }
    else await form.getByRole("textbox", { name: /^WhatsApp/ }).fill("11999990000");
    await form.getByRole("textbox", { name: /^O que aconteceu/ }).fill("Não consegui continuar o pagamento da minha compra.");
    await form.getByRole("checkbox").check();
    const bounds = await form.boundingBox(); assert.ok(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= width && bounds.y + bounds.height <= 900);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await page.screenshot({ path: `/tmp/commerce-support-form-${width}.png` });
    await form.getByRole("button", { name: "Enviar solicitação à loja", exact: true }).click();
    if (width === 1440) { await form.getByText("A conexão foi interrompida. Tente enviar novamente.").waitFor(); assert.equal(await form.getByRole("textbox", { name: /^O que aconteceu/ }).inputValue(), "Não consegui continuar o pagamento da minha compra."); await form.getByRole("button", { name: "Enviar solicitação à loja", exact: true }).click(); }
    await form.getByText("AT-123456ABCDEF", { exact: true }).waitFor();
    await page.screenshot({ path: `/tmp/commerce-support-received-${width}.png` });
    await form.getByRole("button", { name: "Voltar à loja", exact: true }).click(); await form.waitFor({ state: "hidden" });
    await page.goto(`${base}/?admin=1`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /Cliente navegador/ }).click();
    const detail = page.getByRole("dialog"); await detail.getByText("5 × Botton personalizado", { exact: true }).waitFor();
    await detail.getByRole("textbox", { name: "Observação interna" }).fill("Cliente contatado; compra será retomada.");
    await detail.getByRole("button", { name: "Assumir atendimento", exact: true }).click();
    await detail.getByText("Atendimento atualizado. As observações são internas e não foram enviadas ao cliente.", { exact: true }).waitFor();
    assert.equal(await detail.getByRole("combobox", { name: "Situação" }).inputValue(), "in_progress");
    await detail.getByRole("combobox", { name: "Situação" }).selectOption("resolved");
    await detail.getByRole("button", { name: "Salvar atendimento", exact: true }).click();
    await page.waitForFunction(() => [...document.querySelectorAll('[role="dialog"] p')].filter(element => element.textContent === "Resolvido · Equipe da loja").length > 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await page.screenshot({ path: `/tmp/commerce-support-inbox-${width}.png` });
    await detail.getByRole("button", { name: "Fechar atendimento", exact: true }).click();
  }
  assert.deepEqual(errors, []);
  console.log("Support browser passed: guest WhatsApp/email requests without AI, network retry, protocol, inbox, assignment and private notes at 1440/390/320px.");
} finally { await browser?.close(); await new Promise(done => server.close(done)); }
