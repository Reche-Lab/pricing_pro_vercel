import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import postcss from "postcss";
import tailwind from "tailwindcss";
import QRCode from "qrcode";
const require = createRequire(import.meta.url), { chromium } = require(process.env.COMMERCE_PLAYWRIGHT_PATH || "playwright");
const root = fileURLToPath(new URL("../", import.meta.url)), output = "/tmp/commerce-nfc-browser";
const contractOnly = process.env.NFC_BROWSER_CONTRACT_ONLY === "true";
await mkdir(output, { recursive: true });
const bundle = await build({ stdin: { contents: `
 import React,{useState,useEffect}from'react';import{createRoot}from'react-dom/client';
 import{NfcGuide}from'./src/components/commerce/NfcGuide';import{NfcManager}from'./src/components/commerce/NfcManager';import{NfcChoicePanel}from'./src/components/commerce/NfcChoicePanel';import{NfcOrderPanel}from'./src/components/commerce/NfcOrderPanel';import{NfcPageView}from'./src/components/commerce/NfcPageView';
 import{CommerceNfcSettings}from'./src/components/commerce/CommerceNfcSettings';
 import{CommerceNfcControls}from'./src/components/commerce/CommerceNfcControls';
 import{NfcAddonPanel}from'./src/components/billing/NfcAddonPanel';import{NfcTenantPolicy}from'./src/components/superadmin/NfcTenantPolicy';import{DEFAULT_NFC_POLICY}from'./src/domain/commerce/nfc-policy';
 const api='/api/store/shop',base='';
 function App(){const[choice,setChoice]=useState({mode:'home'});const[pending,setPending]=useState(false);const[page,setPage]=useState(null);const[nfcSettings,setNfcSettings]=useState({nfcEnabled:location.pathname!=='/liberacao',nfcTestMode:false});const[signIn,setSignIn]=useState(false);const dark=new URLSearchParams(location.search).get('theme')==='dark';useEffect(()=>{if(location.pathname.startsWith('/n/'))fetch(api+'/nfc').then(r=>r.json()).then(d=>setPage(d.projects.find(p=>p.code===location.pathname.split('/').pop())))},[]);
 return <main data-theme={dark?'dark':'light'} style={{minHeight:'100vh',padding:'24px 16px',background:dark?'#101819':'#f3f7f6',color:dark?'#edf6f5':'#172123','--ink':dark?'#edf6f5':'#172123','--muted':dark?'#aebfbe':'#5c6c6b','--surface':dark?'#182425':'#ffffff','--soft':dark?'#213436':'#e8f3f1','--line':dark?'#435555':'#cedbd7','--highlight':dark?'#70ddcf':'#087b83','--on-highlight':dark?'#092322':'#ffffff'}}><div style={{maxWidth:1120,margin:'auto'}}>
 <nav style={{display:'flex',gap:14,marginBottom:24,flexWrap:'wrap'}}><a href='/nfc'>Meu NFC</a><a href='/nfc/meus'>Minhas páginas</a><a href='/produto'>Produto NFC</a><a href='/producao'>Produção</a></nav>
 {location.pathname==='/contrato'?<div style={{background:'#09090b',color:'#f4f4f5',padding:20}}><NfcAddonPanel initial={{tenant_id:'shop',status:'disabled',amount_cents:15000,valid_until:null,revision:1,policy:DEFAULT_NFC_POLICY,entitled:false}}/><NfcTenantPolicy tenantId='shop'/></div>:null}
 {location.pathname==='/liberacao'?<div style={{background:'#09090b',color:'#f4f4f5',padding:20}}><CommerceNfcControls initial={{tenant_id:'shop',status:'disabled',amount_cents:15000,valid_until:null,revision:1,policy:DEFAULT_NFC_POLICY,entitled:false}} value={nfcSettings} onChange={patch=>setNfcSettings(current=>({...current,...patch}))}/></div>:null}
 {location.pathname==='/config'?<div style={{background:'#09090b',color:'#f4f4f5',padding:20}}><CommerceNfcSettings value={nfcSettings} onChange={patch=>setNfcSettings(current=>({...current,...patch}))}/><output data-settings>{JSON.stringify(nfcSettings)}</output></div>:location.pathname==='/demo'?<><NfcManager api={api} demo onSignIn={()=>setSignIn(true)}/>{signIn?<p role='status'>Login solicitado</p>:null}</>:location.pathname==='/nfc/meus'?<NfcManager api={api}/>:location.pathname==='/produto'?<><h1>Botton NFC</h1><NfcChoicePanel api={api} base={base} value={choice} onChange={setChoice} onPendingChange={setPending}/><output data-choice>{JSON.stringify(choice)}</output><button disabled={pending}>Adicionar ao carrinho</button></>:location.pathname==='/producao'?<NfcOrderPanel admin orderId='11111111-1111-4111-8111-111111111111' canCheck lines={[{id:'a',name:'Botton NFC · Grupo A',quantity:3,nfc:{mode:'team',source:'external',url:'https://example.com/equipe-a'}},{id:'b',name:'Botton NFC · Grupo B',quantity:2,nfc:{mode:'team',source:'external',url:'https://example.com/equipe-b'}}]}/>:location.pathname.startsWith('/n/')?page?.published?<NfcPageView document={page.published} imageUrl={page.published.imageId?api+'/nfc/public/'+page.code+'/image':undefined} contactUrl={api+'/nfc/public/'+page.code+'/contact'}/>:<p>Página indisponível</p>:<NfcGuide api={api} base={base} imageUrl='/product.jpeg'/>}
 </div></main>;}createRoot(document.getElementById('root')).render(<App/>);`, loader: "tsx", sourcefile: "nfc-fixture.tsx", resolveDir: root }, bundle: true, write: false, outfile: "app.js", format: "iife", jsx: "automatic", loader: { ".module.css": "local-css" }, alias: { "@": resolve(root, "src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [{ name: "next-fixture", setup(builder) {
  builder.onResolve({ filter: /^next\/(link|navigation)$/ }, args => ({ path: args.path, namespace: "fixture" }));
  builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ loader: "js", resolveDir: root, contents: args.path.endsWith("link") ? "import React from'react';export default function Link({children,prefetch,...props}){return React.createElement('a',props,children)}" : "export const useRouter=()=>({refresh(){}});" }));
} }] });
const assets = new Map(bundle.outputFiles.map(file => [`/${file.path.split("/").at(-1)}`, file.contents]));
assets.set("/product.jpeg", await readFile(resolve(root, "public/brands/ground-shop.jpeg")));
const css = await postcss([tailwind({ content: [resolve(root, "src/components/commerce/Nfc*.tsx"), resolve(root, "src/components/commerce/CommerceNfc*.tsx"), resolve(root, "src/components/billing/NfcAddonPanel.tsx"), resolve(root, "src/components/superadmin/NfcTenantPolicy.tsx")] })]).process("@tailwind base;@tailwind components;@tailwind utilities;", { from: undefined }); assets.set("/tailwind.css", css.css);
const html = '<!doctype html><html lang="pt-BR"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/tailwind.css"><link rel="stylesheet" href="/app.css"><style>body{margin:0;font-family:system-ui,sans-serif}button,input,select,textarea{font:inherit}nav a{min-height:44px;display:flex;align-items:center}output{display:block;overflow-wrap:anywhere}</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>';
const projects = [], mutations = []; let checks = 0, scenario = "legacy";
let contract = { tenant_id: "shop", status: "disabled", amount_cents: 15000, valid_until: null, revision: 1, entitled: false, policy: { inactiveDays: 90, recoveryDays: 30, testDays: 7, hostingMonths: 24, freeProjects: 3, accountPages: 20, tenantPages: 5000, draftWarnings: [30,7], hostingWarnings: [60,30,7], renewal: "contact", closureNoticeDays: 90 } };
const server = createServer(async (request, response) => {
  try {
    const path = new URL(request.url, "http://127.0.0.1").pathname;
    const send = (value, status = 200) => { response.writeHead(status, { "content-type": "application/json" }); response.end(JSON.stringify(value)); };
    if (path === "/__grant-trial") { contract = { ...contract, status: "trial", entitled: true, revision: contract.revision+1, valid_until: new Date(Date.now()+180*86400000).toISOString() }; send({ contract }); return; }
    if (path === "/__revoke-trial") { contract = { ...contract, status: "disabled", entitled: false, valid_until: null }; send({ contract }); return; }
    if (path === "/api/billing/nfc" || path === "/api/superadmin/tenants/shop/nfc") {
      if (request.method !== "GET") { const chunks = []; for await (const part of request) chunks.push(part); const body = JSON.parse(Buffer.concat(chunks).toString()); mutations.push(body);
        if (body.action === "subscribe") contract.status = "pending";
        if (body.policy) contract = { ...contract, amount_cents: body.amountCents, policy: body.policy, revision: contract.revision+1 };
      }
      send({ contract }); return;
    }
    if (path === "/__scenario") { scenario = new URL(request.url, "http://127.0.0.1").searchParams.get("mode"); if (scenario === "paid") for (const project of projects) project.activation = { status: "active", testExpiresAt: null }; send({ ok: true }); return; }
    if (path.startsWith("/api/commerce/")) { checks++; send({ ok: true }); return; }
    if (path.startsWith("/api/store/shop/nfc")) {
      if (request.method === "GET" && (path.endsWith("/image") || path.includes("/images/"))) { response.setHeader("content-type", "image/jpeg"); response.end(assets.get("/product.jpeg")); return; }
      const parts = path.slice("/api/store/shop/nfc".length).split("/").filter(Boolean);
      if (request.method === "GET") {
        if (parts.at(-1) === "qr") { const page = projects.find(p => p.id === parts[0]), preview = new URL(request.url, "http://127.0.0.1").searchParams.get("preview") === "1"; if (!preview && page.activation?.status === "pending_purchase") { send({ error: "Aguarde o pagamento." }, 409); return; } const bytes = await QRCode.toBuffer(preview ? `https://groundshop.example.com/nfc/meus?projeto=${page.id}` : page.url); response.writeHead(200, { "content-type": "image/png", "content-disposition": `attachment; filename="${preview ? "nfc-previa-privada.png" : "meu-nfc.png"}"`, "content-length": bytes.length }); response.end(bytes); return; }
        send({ projects, testMode: scenario === "test" }); return;
      }
      const chunks = []; for await (const part of request) chunks.push(part); const body = JSON.parse(Buffer.concat(chunks).toString());
      if (request.method === "POST" && !parts.length) {
        const title = { card: "Meu cartão de visita", links: "Meus links", message: "Uma mensagem especial" }[body.template];
        const page = { id: crypto.randomUUID(), code: crypto.randomUUID().replaceAll("-", "").slice(0, 16), version: 1, published: null, publishedAt: null, hasChanges: true, updatedAt: new Date().toISOString(), ...(scenario !== "legacy" ? { activation: { status: "pending_purchase", testExpiresAt: null } } : {}), draft: { template: body.template, title, description: "", message: "", company: "", role: "", email: "", phone: "", links: [], imageId: null, accent: "cyan" } }; page.url = `https://groundshop.example.com/n/${page.code}`; projects.push(page); send({ project: page }); return;
      }
      const page = projects.find(p => p.id === parts[0]);
      if (!page || page.version !== body.version) { send({ error: "Versão alterada." }, 409); return; }
      mutations.push(body.action ?? "image");
      if (parts[1] === "image") page.draft.imageId = crypto.randomUUID();
      else if (body.action === "save") page.draft = body.draft;
      else if (body.action === "publish") { page.published = structuredClone(page.draft); page.publishedAt = new Date().toISOString(); if (scenario === "test") page.activation = { status: "test", testExpiresAt: new Date(Date.now() + 7*86400000).toISOString() }; }
      else if (body.action === "unpublish") page.published = null;
      page.version++; page.hasChanges = JSON.stringify(page.draft) !== JSON.stringify(page.published); send({ project: page }); return;
    }
    response.setHeader("content-type", path.endsWith(".css") ? "text/css" : path.endsWith(".js") ? "text/javascript" : path.endsWith(".jpeg") ? "image/jpeg" : "text/html; charset=utf-8"); response.end(assets.get(path) ?? html);
  } catch (error) { response.writeHead(500); response.end(String(error)); }
});
await new Promise(done => server.listen(0, "127.0.0.1", done));
const origin = `http://127.0.0.1:${server.address().port}`; let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.COMMERCE_BROWSER_EXECUTABLE || undefined, args: ["--no-sandbox", "--disable-dev-shm-usage", "--renderer-process-limit=1", "--js-flags=--max-old-space-size=128"] });
  const context = await browser.newContext({ reducedMotion: "reduce", permissions: ["clipboard-read", "clipboard-write"] });
  await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const page = await context.newPage(), errors = []; page.on("pageerror", error => errors.push(error.message));
  page.on("requestfailed", request => console.log("NFC fixture request failed.", { url: request.url(), failure: request.failure()?.errorText }));
  const fits = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, "No horizontal overflow");
  for (const width of contractOnly ? [] : [1440, 390, 320]) for (const theme of ["light", "dark"]) {
    projects.length = 0; mutations.length = 0; await page.setViewportSize({ width, height: 1000 });
    await page.goto(`${origin}/nfc?theme=${theme}`, { waitUntil: "networkidle" }); await page.getByLabel("Endereço completo").fill("https://example.com/meu-link"); await page.getByRole("button", { name: "Copiar link", exact: true }).click(); await page.getByText("Link copiado. Agora cole no NFC Tools.").waitFor();
    await fits(); await page.screenshot({ path: `${output}/guide-${theme}-${width}.png`, fullPage: true });
    assert.equal(await page.locator("img").evaluateAll(images => images.every(image => image.complete && image.naturalWidth > 0)), true);
    await page.goto(`${origin}/nfc/meus?theme=${theme}`); await page.getByRole("button", { name: "Cartão de visita", exact: true }).click();
    await page.getByLabel("Título ou nome").fill("José da Ground Shop"); await page.getByLabel("Apresentação curta").fill("Uma conversa começa com uma aproximação."); await page.getByLabel("E-mail público").fill("contato@example.com"); await page.getByLabel("WhatsApp público").fill("+5511999999999");
    await page.getByRole("button", { name: "Adicionar botão", exact: true }).click(); await page.getByLabel("Nome do botão 1", { exact: true }).fill("Meu portfólio"); await page.getByLabel("Endereço HTTPS do botão 1", { exact: true }).fill("https://example.com/portfolio");
    await page.getByRole("button", { name: "Adicionar botão", exact: true }).click(); await page.getByLabel("Nome do botão 2", { exact: true }).fill("Meu site"); await page.getByLabel("Endereço HTTPS do botão 2", { exact: true }).fill("https://example.com/site"); await page.getByRole("button", { name: "Mover botão 2 para cima", exact: true }).click();
    assert.equal(await page.getByLabel("Nome do botão 1", { exact: true }).inputValue(), "Meu site");
    await page.locator('input[type=file]').setInputFiles(resolve(root, "public/brands/ground-shop.jpeg")); await page.getByText("Imagem salva no rascunho. Publique para atualizar a página pública.").waitFor();
    if (width < 801) await page.getByRole("button", { name: "Prévia", exact: true }).click();
    await page.getByRole("article", { name: "Prévia da página NFC" }).waitFor(); await fits(); await page.screenshot({ path: `${output}/editor-${theme}-${width}.png`, fullPage: true });
    assert.equal(projects[0].published, null, "Private until confirmed");
    await page.getByRole("button", { name: "Publicar página", exact: true }).click(); await page.getByRole("dialog").waitFor(); await fits();
    await page.getByRole("button", { name: "Confirmar", exact: true }).click(); await page.getByRole("button", { name: "Copiar link", exact: true }).waitFor();
    const stableUrl = projects[0].url; const download = page.waitForEvent("download", { timeout: 10000 }).catch(() => null);
    const qrLink = page.getByRole("link", { name: "Baixar QR Code", exact: true });
    console.log("NFC QR link.", await qrLink.getAttribute("href"));
    await page.screenshot({ path: `${output}/before-qr-${width}.png`, fullPage: true });
    await qrLink.click({ timeout: 5000 }); const downloaded = await download; assert.ok(downloaded, "QR download must be available"); assert.equal(downloaded.suggestedFilename(), "meu-nfc.png");
    await page.getByRole("button", { name: "Despublicar", exact: true }).click(); await page.getByRole("button", { name: "Confirmar", exact: true }).click(); await page.getByText("Página despublicada. O endereço foi preservado.").waitFor();
    await page.getByRole("button", { name: "Publicar página", exact: true }).click(); await page.getByRole("button", { name: "Confirmar", exact: true }).click(); await page.getByRole("button", { name: "Copiar link", exact: true }).waitFor(); assert.equal(projects[0].url, stableUrl);
    await page.goto(`${origin}/n/${projects[0].code}?theme=${theme}`); await page.getByRole("heading", { name: "José da Ground Shop" }).waitFor(); await fits(); await page.screenshot({ path: `${output}/published-${theme}-${width}.png`, fullPage: true });
    await page.goto(`${origin}/produto?theme=${theme}`); await page.getByRole("radio", { name: /Quero receber já gravado/ }).check(); await page.getByLabel("Link HTTPS para gravar").fill("https://example.com/equipe"); assert.equal(await page.getByRole("button", { name: "Adicionar ao carrinho" }).isDisabled(), true); await page.getByRole("checkbox").check(); await page.getByRole("button", { name: "Aplicar opção NFC" }).click(); assert.equal(await page.getByRole("button", { name: "Adicionar ao carrinho" }).isDisabled(), false); await fits(); await page.screenshot({ path: `${output}/choice-${theme}-${width}.png`, fullPage: true });
    await page.goto(`${origin}/producao?theme=${theme}`); assert.equal(await page.getByRole("button", { name: "Copiar link", exact: true }).count(), 2); await page.getByText("Registrar conferência da gravação", { exact: true }).click(); await page.getByRole("checkbox").check(); await page.getByLabel("Observação da conferência").fill("Tags gravadas e testadas fisicamente pela equipe de teste."); await page.getByRole("button", { name: "Confirmar conferência", exact: true }).click(); await page.getByText("Conferência registrada pela equipe. O site não realizou a escrita da tag.").waitFor(); await fits();
    console.log(`NFC: guide, editor, upload, reorder, preview, publish, stable QR, unpublish/republish, choice and staff confirmation passed at ${width}px (${theme}).`);
  }
  if (!contractOnly) assert.equal(checks, 6);
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(`${origin}/config`); await page.getByRole("checkbox", { name: /Modo de teste restrito/ }).check();
    await page.getByRole("textbox", { name: /E-mails autorizados/ }).fill("beta@example.com; equipe@example.com"); await fits(); await page.screenshot({ path: `${output}/settings-${width}.png`, fullPage: true });
    await page.goto(`${origin}/demo`); const before = mutations.length;
    await page.getByRole("button", { name: "Cartão de visita", exact: true }).click(); await page.getByLabel("Título ou nome").fill("Prévia sem entrar na conta");
    await page.getByRole("button", { name: "Entrar para continuar", exact: true }).click(); await page.getByText("Login solicitado", { exact: true }).waitFor(); assert.equal(mutations.length, before);
    assert.equal(await page.evaluate(() => JSON.parse(sessionStorage.getItem('commerce-nfc-preview:/api/store/shop')).draft.title), "Prévia sem entrar na conta");
    await page.evaluate(() => sessionStorage.clear()); await fits(); await page.screenshot({ path: `${output}/guest-${width}.png`, fullPage: true });
    projects.length = 0; await context.request.get(`${origin}/__scenario?mode=unpaid`); await page.goto(`${origin}/nfc/meus`);
    await page.getByRole("button", { name: "Cartão de visita", exact: true }).click(); await page.getByRole("button", { name: "Preparar / ativar com minha compra", exact: true }).click(); await page.getByRole("button", { name: "Confirmar", exact: true }).click();
    await page.getByText("Página preparada e privada.", { exact: false }).waitFor(); assert.equal(await page.getByRole("link", { name: "Baixar QR Code", exact: true }).count(), 0);
    const privateDownload = page.waitForEvent("download"); await page.getByRole("link", { name: "QR da prévia privada", exact: true }).click(); assert.equal((await privateDownload).suggestedFilename(), "nfc-previa-privada.png");
    const reserved = projects[0].url; await fits(); await page.screenshot({ path: `${output}/unpaid-${width}.png`, fullPage: true });
    await context.request.get(`${origin}/__scenario?mode=paid`); await page.reload(); await page.getByRole("button", { name: "Editar", exact: true }).click(); await page.getByRole("link", { name: "Baixar QR Code", exact: true }).waitFor(); assert.equal(projects[0].url, reserved);
    projects.length = 0; await context.request.get(`${origin}/__scenario?mode=test`); await page.goto(`${origin}/nfc/meus`); await page.getByRole("button", { name: "Cartão de visita", exact: true }).click(); await page.getByRole("button", { name: "Publicar teste", exact: true }).click(); await page.getByRole("button", { name: "Confirmar", exact: true }).click(); await page.getByText("Teste publicado por até 7 dias.", { exact: false }).waitFor(); await fits(); await page.screenshot({ path: `${output}/beta-${width}.png`, fullPage: true });
    console.log(`NFC access: tenant controls, guest demo without API writes, preview carry-over, unpaid gating, private QR, paid activation and temporary test passed at ${width}px.`);
    await page.goto(`${origin}/contrato`); await page.getByRole("button", { name: "Contratar módulo", exact: true }).click(); await page.getByRole("dialog").waitFor(); await fits();
    const modal = await page.getByRole("dialog").boundingBox();
    assert.ok(Math.abs(modal.y + modal.height/2 - 500) < 2, "Contract confirmation is centered in the viewport");
    assert.match(await page.getByRole("dialog").textContent(), /150,00/); await page.screenshot({ path: `${output}/contract-${width}.png`, fullPage: true });
    await page.getByRole("button", { name: "Confirmar", exact: true }).click(); await page.getByText("Aguardando pagamento da assinatura", { exact: false }).waitFor();
    await page.getByText("Meu NFC · adicional e hospedagem", { exact: true }).click(); await page.getByLabel("Adicional mensal (R$)", { exact: false }).fill("180");
    await page.getByLabel("Inatividade antes de arquivar (dias)", { exact: false }).fill("120"); await page.getByRole("button", { name: "Salvar política e preço" }).click();
    await page.getByText("Política salva.", { exact: false }).waitFor(); assert.equal(contract.amount_cents, 18000); assert.equal(contract.policy.inactiveDays, 120); await fits(); await page.screenshot({ path: `${output}/policy-${width}.png`, fullPage: true });
    console.log(`NFC billing/policy: confirmed add-on subscription and editable superadmin limits passed at ${width}px.`);
    await context.request.get(`${origin}/__revoke-trial`); await page.goto(`${origin}/liberacao`); await page.getByRole("button", { name: "Atualizar acesso NFC", exact: true }).waitFor();
    assert.equal(await page.getByRole("checkbox", { name: /Modo de teste restrito/ }).isDisabled(), true);
    await context.request.get(`${origin}/__grant-trial`); await page.getByRole("button", { name: "Atualizar acesso NFC", exact: true }).click();
    await page.getByText(/Trial do módulo liberado/).waitFor();
    await page.getByRole("checkbox", { name: /Modo de teste restrito/ }).check(); assert.equal(await page.getByRole("checkbox", { name: /Habilitar Meu NFC/ }).isChecked(), true);
    await page.getByRole("textbox", { name: /E-mails autorizados/ }).fill("groundshop@example.com"); await page.getByText(/Trial do módulo liberado/).waitFor(); assert.equal(await page.getByRole("checkbox", { name: /Modo de teste restrito/ }).isEnabled(), true); await fits(); await page.screenshot({ path: `${output}/trial-180-${width}.png`, fullPage: true });
    console.log(`NFC 180-day trial: refreshed stale access and enabled restricted store testing at ${width}px.`);
  }
  assert.deepEqual(errors, []);
} finally { await browser?.close(); await new Promise(done => server.close(done)); }
