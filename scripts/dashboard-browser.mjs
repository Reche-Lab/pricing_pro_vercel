import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import postcss from "postcss";
import tailwind from "tailwindcss";
const require = createRequire(import.meta.url), { chromium } = require(process.env.COMMERCE_PLAYWRIGHT_PATH || "playwright");
const root = fileURLToPath(new URL("../", import.meta.url)), output = "/tmp/dashboard-browser";
await mkdir(output, { recursive: true });
const fixtureBundle = await build({ stdin: { contents: "export * from './src/tests/fixtures/dashboard'; export * from './src/tests/fixtures/commerce-analytics';", resolveDir: root, loader: "ts" }, bundle: true, write: false, platform: "node", format: "esm", alias: { "@": resolve(root, "src") } });
const { dashboardFixture, dashboardStore, analyticsFixtureReport, analyticsFixtureSettings } = await import(`data:text/javascript;base64,${Buffer.from(fixtureBundle.outputFiles[0].contents).toString("base64")}`);
const days = Array.from({ length: 90 }, (_, index) => ({ day: new Date(Date.UTC(2026, 8, 6 + index)).toISOString().slice(0,10), orders: index % 4 + 1, quotes: index % 3 + 1, paidCents: (index % 7 + 2) * 1200 }));
const settings = { ...analyticsFixtureSettings, enabled: true, internalEnabled: true, privacyReviewed: true, measurementId: "G-ABC1234567" };
function reportFor(query) {
  const count = Number(query.get("days") || 30), environment = query.get("environment") || "production";
  const daily = days.slice(-count).map(day => environment === "test" ? { ...day, orders: 0, quotes: 0, paidCents: 0 } : day);
  const report = { ...analyticsFixtureReport, days: count, environment, daily, summary: { ...analyticsFixtureReport.summary, orders: daily.reduce((sum, day) => sum + day.orders,0), paidCents: daily.reduce((sum, day) => sum + day.paidCents,0), quotes: daily.reduce((sum, day) => sum + day.quotes,0) } };
  report.engagement = { available: true, since: "2026-09-06", summary: { pageViews: 210, productViews: 118, studioOpens: 35, studioInteractions: 52, studioUsed: 14, priceSimulations: 67, shippingRequests: 32, shippingSuccess: 28, shippingEmpty: 1, shippingFailed: 3 }, daily: daily.map((day, index) => ({ day: day.day, productViews: index % 8 * 4, studioOpens: index % 3 * 2, priceSimulations: index % 5 * 3, shippingRequests: index % 4 })), products: [{ id: "00000000-0000-4000-8000-000000000001", name: "Botton personalizado 3,5 cm para eventos e empresas", views: 118, simulations: 67, shippingRequests: 22 }], quantities: [{ quantity: 50, simulations: 25 }, { quantity: 100, simulations: 18 }], studio: [{ interaction: "background", count: 30 }, { interaction: "text", count: 22 }], shipping: [{ source: "product", requests: 22, success: 20, empty: 0, failed: 2 }, { source: "quote", requests: 10, success: 8, empty: 1, failed: 1 }] };
  return report;
}
const bundle = await build({ stdin: { contents: `import React from'react';import{createRoot}from'react-dom/client';import{DashboardOverview}from'./src/components/dashboard/DashboardOverview';
const store=location.pathname.endsWith('/no-store')?null:{...${JSON.stringify(dashboardStore)},status:location.pathname.endsWith('/paused')?'paused':'published'};
createRoot(document.getElementById('root')).render(<main className="min-h-screen bg-zinc-950 text-zinc-100 lg:grid lg:grid-cols-[280px_1fr]"><aside className="sticky top-0 z-40 border-b border-zinc-800 bg-zinc-950 p-4 lg:h-screen lg:border-r"><div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-md border border-emerald-900 text-emerald-300">G</span><div><strong className="text-sm">Ground Shop</strong><p className="text-xs text-zinc-500">Pricing Pro</p></div></div><nav className="mt-8 hidden space-y-4 text-sm text-zinc-400 lg:block"><a href="/dashboard" className="block text-emerald-300">Dashboard</a><span className="block">Precificador</span><span className="block">Orçamentos</span><span className="block">Loja online</span></nav></aside><section className="min-w-0"><header className="border-b border-zinc-800 px-4 py-5 lg:px-8"><h1 className="text-2xl font-semibold">Dashboard</h1><p className="mt-1 text-sm text-zinc-400">Atendimento, vendas online e interesse nos produtos, em um só lugar.</p></header><div className="mx-auto max-w-7xl px-3 py-5 sm:px-4 lg:px-8"><DashboardOverview data={${JSON.stringify(dashboardFixture)}} billing={null} store={store}/></div></section></main>);`, resolveDir: root, loader: "tsx" },
  bundle: true, write: false, outfile: "app.js", format: "iife", jsx: "automatic", loader: { ".module.css": "local-css" }, alias: { "@": resolve(root,"src") }, define: { "process.env.NODE_ENV": '"production"' },
  plugins: [{ name: "fixture", setup(builder) { builder.onResolve({ filter: /^next\/(link|dynamic)$/ }, args => ({ path: args.path, namespace: "fixture" })); builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ loader: "js", resolveDir: root, contents: args.path.endsWith("link") ? "import React from'react';export default function Link({children,prefetch,...props}){return React.createElement('a',props,children)}" : "import React,{lazy,Suspense}from'react';export default function dynamic(load,options={}){const C=lazy(()=>load().then(value=>({default:value.default??value})));return props=>React.createElement(Suspense,{fallback:options.loading?React.createElement(options.loading):null},React.createElement(C,props))}" })); } }],
});
const assets = new Map(bundle.outputFiles.map(file => [`/${file.path.split("/").at(-1)}`, file.contents]));
const css = await postcss([tailwind({ content: [resolve(root,"src/components/dashboard/*.tsx"),resolve(root,"src/components/commerce/Commerce*.tsx"), { raw: 'lg:grid-cols-[280px_1fr] min-h-screen bg-zinc-950 text-zinc-100 lg:h-screen lg:border-r sticky top-0 z-40 border-b border-zinc-800 p-4 lg:grid flex items-center gap-3 grid h-10 w-10 place-items-center rounded-md border border-emerald-900 text-emerald-300 text-sm text-xs text-zinc-500 mt-8 hidden space-y-4 text-zinc-400 lg:block block min-w-0 px-4 py-5 lg:px-8 text-2xl font-semibold mt-1 mx-auto max-w-7xl px-3 sm:px-4 lg:px-8', extension:"html" }] })]).process("@tailwind base;@tailwind components;@tailwind utilities;body{margin:0;font-family:system-ui,sans-serif}", { from: undefined });
assets.set("/tailwind.css",css.css);
let failing = false; const requests = [];
const server = createServer((request,response) => {
  const url = new URL(request.url,"http://127.0.0.1"); response.setHeader("cache-control","no-store");
  if (url.pathname === "/api/commerce/admin/analytics") { requests.push(url.search); response.setHeader("content-type","application/json"); if (failing) { response.writeHead(503); return response.end(JSON.stringify({ error:"Indicadores temporariamente indisponíveis" })); } return response.end(JSON.stringify({ settings, report:reportFor(url.searchParams) })); }
  if (url.pathname.startsWith("/dashboard")) { failing = url.pathname.endsWith("/failure"); response.setHeader("content-type","text/html; charset=utf-8"); return response.end('<!doctype html><html lang="pt-BR"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/tailwind.css"><link rel="stylesheet" href="/app.css"><body><div id="root"></div><script src="/app.js"></script></body></html>'); }
  if (assets.has(url.pathname)) { response.setHeader("content-type",url.pathname.endsWith(".css")?"text/css":"text/javascript"); return response.end(assets.get(url.pathname)); }
  response.writeHead(404); response.end();
});
await new Promise(done=>server.listen(0,"127.0.0.1",done)); const origin=`http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless:true,executablePath:process.env.COMMERCE_BROWSER_EXECUTABLE || undefined,args:["--no-sandbox","--disable-dev-shm-usage"] });
try {
  const context=await browser.newContext({ reducedMotion:"reduce" }); await context.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  const page=await context.newPage(),errors=[]; page.on("pageerror",error=>errors.push(error.message));
  const fits=async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,"Dashboard must fit the viewport");
  for (const [width,height] of [[1440,1080],[390,844],[320,740]]) {
    await page.setViewportSize({width,height}); await page.goto(`${origin}/dashboard`); await page.getByText("Recebido em pedidos",{exact:true}).waitFor(); await fits();
    assert.equal(await page.getByLabel("Atividade da loja").count(),1);
    await page.evaluate(()=>window.scrollTo(0,0)); await page.screenshot({path:`${output}/overview-${width}.png`,fullPage:true});
    const periodLoaded=page.waitForResponse(response=>response.url().includes("/analytics?days=7&environment=production"));
    await page.getByRole("button",{name:"7 dias",exact:true}).click(); await periodLoaded; await page.getByText("Recebido em pedidos",{exact:true}).waitFor(); assert.match(requests.at(-1),/days=7&environment=production/);
    await page.getByRole("button",{name:"Interesse na loja",exact:true}).click(); await page.getByLabel("Métrica de interesse no gráfico").selectOption("shippingRequests");
    await page.getByText("Criações no estúdio e quantidades consultadas",{exact:true}).click(); await page.getByText("Onde os fretes são consultados",{exact:true}).click(); await fits();
    await page.evaluate(()=>window.scrollTo(0,0)); await page.screenshot({path:`${output}/interest-${width}.png`,fullPage:true});
    await page.locator("#saude-operacao>summary").click(); assert.equal(await page.getByRole("heading",{name:"Checklist do tenant",exact:true}).isVisible(),true); await fits();
    assert.equal(await page.getByRole("link",{name:"Configurar métricas da loja"}).getAttribute("href"),"/commerce?tab=analytics");
    const testLoaded=page.waitForResponse(response=>response.url().includes("/analytics?days=7&environment=test"));
    await page.getByLabel("Ambiente").selectOption("test"); await testLoaded; await page.getByLabel("Métrica de interesse no gráfico").waitFor(); assert.match(requests.at(-1),/days=7&environment=test/);
    const before=requests.length; await page.goto(`${origin}/dashboard/no-store`); await page.getByRole("heading",{name:"Orçamentos e atendimento"}).waitFor(); await page.waitForTimeout(700);
    assert.equal(requests.length,before,"No analytics API request for a tenant with no store"); assert.equal(await page.getByRole("link",{name:"Loja online",exact:true}).count(),0); await fits();
  }
  await page.goto(`${origin}/dashboard/paused`); await page.getByText("Recebido em pedidos",{exact:true}).waitFor(); assert.equal(await page.getByText(/A loja está pausada/).count(),1); assert.equal(await page.getByRole("link",{name:"Abrir loja publicada"}).count(),0);
  await page.goto(`${origin}/dashboard/failure`); await page.getByRole("alert").filter({hasText:"Indicadores temporariamente indisponíveis"}).waitFor();
  assert.equal(await page.getByRole("heading",{name:"Orçamentos e atendimento"}).count(),1); assert.equal(await page.getByText("Recebido em pedidos",{exact:true}).count(),0);
  failing=false; await page.getByRole("button",{name:"Atualizar",exact:true}).click(); await page.getByText("Recebido em pedidos",{exact:true}).waitFor();
  assert.deepEqual(errors,[]); console.log(`Dashboard checks passed at 1440/390/320px: conditional UI, period/environment, business/activity charts, optional store, paused state and retry. Screenshots: ${output}`);
} finally { await browser.close(); await new Promise(done=>server.close(done)); }
