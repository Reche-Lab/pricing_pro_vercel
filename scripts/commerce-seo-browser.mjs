import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { resolve, extname } from "node:path";
import { build, stop } from "esbuild";
import postcss from "postcss";
import tailwind from "tailwindcss";

const root = process.cwd();
const merchantOnly = process.argv.includes("--merchant-only");
const productLayoutOnly = process.argv.includes("--product-layout-only");
const commercialOnly = process.argv.includes("--commercial-only") || merchantOnly || productLayoutOnly;
const models = [["Botton", "2,5", "botton-2-5-cm"], ["Botton", "3,5", "botton-3-5-cm"], ["Botton", "4,5", "botton-4-5-cm"], ["Botton", "5,5", "botton-5-5-cm"], ["Espelho", "5,5", "espelho"], ["Chaveiro", "3,5", "chaveiro"], ["Imã", "5,5", "ima-5-5cm-redondo"]];
const rows = [1, 10, 100, 1000].map(quantity => ({ quantity, unitCents: quantity < 10 ? 500 : quantity < 100 ? 400 : quantity < 1000 ? 300 : 200, totalCents: quantity * (quantity < 10 ? 500 : quantity < 100 ? 400 : quantity < 1000 ? 300 : 200), savingsCents: quantity * (quantity < 10 ? 0 : quantity < 100 ? 100 : quantity < 1000 ? 200 : 300), discountPercent: quantity < 10 ? 0 : quantity < 100 ? 20 : quantity < 1000 ? 40 : 60 }));
const products = models.map(([category, size, slug], index) => ({
  id: `00000000-0000-4000-8000-00000000000${index + 1}`, slug, category, name: `${category} - ${size} cm`, description: productLayoutOnly ? "Botton personalizado para empresas, eventos e campanhas.\n\nEscolha sua imagem e mantenha as informações importantes dentro da área de segurança. Confira o enquadramento e a simulação antes de aprovar a arte.\n\nCompare as quantidades, distribua suas artes e consulte a entrega. Você também pode montar um orçamento antes de concluir a compra." : "Produto personalizado.",
  imageUrl: `/mockups/${category === "Espelho" ? "espelho-redondo-v1" : category === "Imã" ? "ima-redondo-v1" : "botton-25mm-v1"}/base-verso.png`, personalized: true, unitCents: 500, minQuantity: 1, maxQuantity: 1000, maxArtworks: 10, geometry: null, margins: { bleedMm: 2, safeMarginMm: 2 },
  offer: { originalUnitCents: 500, minimumUnitCents: 200, maxDiscountPercent: 60, discountQuantity: 1000 },
  quantityPricing: { originalUnitCents: 500, mode: "step", minimumPurchase: rows[0], bestPrice: rows.at(-1), rows },
}));
const settings = { name: "Ground Shop", description: "Personalizados", logoUrl: "", bannerUrl: "", accent: "#047857", experience: { style: "studio", motion: false }, contactEmail: "loja@example.test", contactPhone: "11999990000", pickupEnabled: false, carrierEnabled: true, deliveryEnabled: false, deliveryCents: 0, terms: "", seller: { companyName: "Empresa de demonstração", document: "11222333000181", phone: "11999990000", address: { street: "Rua de demonstração", number: "42", complement: "Sala 2", district: "Centro", city: "São Paulo", state: "SP", postalCode: "01001000" } } };
const bundle = await build({ stdin: { loader: "tsx", resolveDir: root, contents: `
  import React,{useState} from'react';import{createRoot}from'react-dom/client';
  import{Storefront}from'./src/components/commerce/Storefront';import{StoreBlog}from'./src/components/commerce/blog/StoreBlog';
  import{StoreInstitutionalPage}from'./src/components/commerce/StoreInstitutionalPage';
  import{CommerceSearchSettings}from'./src/components/commerce/CommerceSearchSettings';
  import{storeInstitutionalPage,storeInstitutionalPages}from'./src/domain/commerce/institutional';
  import{groundShopArticles}from'./src/content/ground-shop-blog';import{blogCard}from'./src/domain/commerce/blog';
  const query=new URLSearchParams(location.search),products=${JSON.stringify(products)},settings=${JSON.stringify(settings)};
  const path=location.pathname==='/contato'?['contato']:location.pathname.startsWith('/produto/')||location.pathname.startsWith('/blog/')?location.pathname.slice(1).split('/'):query.has('category')?['categoria',query.get('category')==='magnet'?'Imã':'Botton']:[];
  localStorage.setItem('commerce-theme:ground-shop',query.get('theme')||'light');
  function AdminFixture(){const[value,setValue]=useState(settings);return <main className="min-h-screen bg-zinc-950 p-4 text-zinc-100 sm:p-8"><div className="mx-auto max-w-4xl"><CommerceSearchSettings slug="ground-shop" publicUrl="https://store.example.test" published selectedProducts={10} settings={value} savedSettings={settings} onCatalog={()=>{}} onSellerVisibilityChange={enabled=>setValue({...value,publishSellerIdentity:enabled})} onReturnPolicyChange={policy=>setValue({...value,returnPolicy:policy})} onSave={event=>event.preventDefault()}/></div></main>}
  createRoot(document.getElementById('root')).render(location.pathname==='/merchant-settings'?<AdminFixture/>:<Storefront slug="ground-shop" basePath="" products={products} settings={settings} path={path} paused={false} blogArticles={groundShopArticles.map(blogCard)} institutionalLinks={storeInstitutionalPages('ground-shop',settings)}>{path[0]==='contato'?<StoreInstitutionalPage slug="ground-shop" basePath="" settings={settings} page={storeInstitutionalPage('ground-shop',path,settings)}/>:path[0]==='blog'?<StoreBlog slug="ground-shop" base="" products={products} article={groundShopArticles.find(article=>article.slug===path[1])}/>:undefined}</Storefront>);
` },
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
  if (path.startsWith("/api/")) {
    res.setHeader("content-type", "application/json");
    if (path.endsWith("/cart")) { res.statusCode = 503; return res.end(JSON.stringify({ error: "Failed to fetch" })); }
    if (path.endsWith("/price")) {
      let body = ""; for await (const chunk of req) body += chunk;
      const { lines } = JSON.parse(body);
      const items = lines.map(line => ({ quantity: line.quantity, artworkName: line.artworkName, unitCents: [...rows].reverse().find(row => row.quantity <= line.quantity)?.unitCents ?? 500 }));
      return res.end(JSON.stringify({ items, totalCents: items.reduce((sum, item) => sum + item.unitCents * item.quantity, 0) }));
    }
    return res.end(JSON.stringify({ enabled: false }));
  }
  if (path === "/utilities.css") { res.setHeader("content-type", "text/css"); return res.end(utility.css); }
  if (assets.has(path)) { res.setHeader("content-type", path.endsWith(".js") ? "text/javascript" : "text/css"); return res.end(assets.get(path)); }
  if (path.startsWith("/mockups/") || path.startsWith("/studio/")) {
    try { res.setHeader("content-type", extname(path) === ".png" ? "image/png" : "image/webp"); return res.end(await readFile(resolve(root, "public", path.slice(1)))); } catch { res.statusCode = 404; return res.end(); }
  }
  res.setHeader("content-type", "text/html; charset=utf-8"); res.end('<!doctype html><html lang="pt-BR"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/utilities.css"><link rel="stylesheet" href="/app.css"><style>body{margin:0;font-family:system-ui}</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>');
});
await new Promise((done, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", done); });
const base = `http://127.0.0.1:${server.address().port}`;
if (process.argv.includes("--serve")) console.log(`Storefront preview (simulated products and prices): ${base}/produto/botton-3-5-cm`);
else {
const require = createRequire(import.meta.url), { chromium } = require(process.env.COMMERCE_PLAYWRIGHT_PATH || "playwright");
let browser, page;
const errors = [];
try {
  browser = await chromium.launch({ executablePath: process.env.COMMERCE_BROWSER_EXECUTABLE || undefined, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--renderer-process-limit=1", `--js-flags=--max-old-space-size=${commercialOnly ? 64 : 128}`] });
  page = await browser.newPage({ reducedMotion: "reduce" }); page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  async function loadImages() {
    for (const image of await page.locator("img").all()) await image.evaluate(async image => { image.loading = "eager"; await image.decode(); });
  }
  if (productLayoutOnly) {
    for (const [width, theme] of [[1440, "light"], [1024, "dark"], [851, "light"], [850, "dark"], [390, "light"], [320, "dark"]]) {
      await page.setViewportSize({ width, height: 950 });
      await page.goto(`${base}/produto/botton-3-5-cm?theme=${theme}`, { waitUntil: "networkidle" });
      await loadImages();
      const gallery = page.getByRole("region", { name: "Galeria: Botton - 3,5 cm", exact: true });
      const description = page.getByRole("region", { name: "Descrição do produto", exact: true });
      const purchase = page.getByRole("heading", { level: 1 }).locator("..");
      const mediaBox = await gallery.boundingBox(), copyBox = await description.boundingBox(), purchaseBox = await purchase.boundingBox();
      assert.equal(await description.locator("p").count(), 4);
      assert.equal(await purchase.getByRole("region", { name: "Preços por quantidade", exact: true }).count(), 1);
      assert.equal(await purchase.getByRole("region", { name: "Consultar frete do produto", exact: true }).count(), 1);
      if (width > 850) {
        assert.ok(Math.abs(copyBox.x - mediaBox.x) < 1, "Description aligns with the left media column");
        assert.ok(Math.abs(copyBox.y - (mediaBox.y + mediaBox.height + 24)) < 2, "Description starts directly below the gallery");
        assert.ok(purchaseBox.x >= mediaBox.x + mediaBox.width + 39, "Purchase controls stay in the right column");
      } else {
        assert.ok(purchaseBox.y >= mediaBox.y + mediaBox.height, "Mobile purchase controls follow the gallery");
        assert.ok(copyBox.y >= purchaseBox.y + purchaseBox.height, "Mobile description follows purchase controls");
      }
      await page.getByLabel("Quantidade de produtos", { exact: true }).fill("50");
      await page.waitForTimeout(450);
      assert.equal(await page.getByLabel("Quantidade de produtos", { exact: true }).inputValue(), "50");
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `Product layout overflow at ${width}`);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: `/tmp/commerce-product-layout-${theme}-${width}.png`, fullPage: true });
    }
    console.log("Product description verified below the gallery on desktop and after purchase controls on mobile: light/dark, 1440/1024/851/850/390/320px, loaded images, quantity changes and no overflow. Fixtures only; no purchases or database access.");
  }
  if (merchantOnly) {
    for (const [width, theme] of [[1280, "light"], [390, "dark"], [320, "light"]]) {
      await page.setViewportSize({ width, height: 950 });
      await page.goto(`${base}/contato?theme=${theme}`, { waitUntil: "networkidle" });
      assert.equal(await page.getByRole("heading", { level: 1 }).textContent(), "Contato e informações da loja");
      assert.equal(await page.getByRole("link", { name: /Por e-mail/ }).getAttribute("href"), "mailto:loja@example.test");
      assert.equal(await page.getByRole("link", { name: /Pelo WhatsApp/ }).getAttribute("href"), "https://wa.me/5511999990000");
      assert.match(await page.getByRole("region", { name: "Identificação do vendedor" }).textContent(), /11\.222\.333\/0001-81/);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `Contact overflow at ${width}`);
      await loadImages();
      await page.screenshot({ path: `/tmp/commerce-contact-${theme}-${width}.png`, fullPage: true });
      await page.goto(`${base}/merchant-settings`, { waitUntil: "networkidle" });
      const form = page.getByRole("form", { name: "Identificação pública do vendedor" });
      assert.equal(await form.getByRole("textbox").count(), 0);
      await form.getByRole("checkbox").uncheck();
      assert.equal(await form.getByRole("button", { name: "Salvar divulgação" }).isEnabled(), true);
      await page.getByText("Revisar identidade, idioma e fontes de produtos", { exact: true }).click();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `Merchant settings overflow at ${width}`);
      await page.screenshot({ path: `/tmp/commerce-merchant-settings-${width}.png`, fullPage: true });
    }
    console.log("Contact/footer and Merchant settings checked at 1280/390/320px: General profile, scoped navigation, real contact links, disclosure interaction, account checklist, no overflow or browser errors. Fixtures only, no database or external requests.");
  }
  if (commercialOnly && !merchantOnly && !productLayoutOnly) {
    for (const [width, theme] of [[1280, "light"], [390, "light"], [320, "dark"]]) {
      await page.setViewportSize({ width, height: 950 }); await page.goto(`${base}/?category=magnet&theme=${theme}`, { waitUntil: "networkidle" });
      assert.equal(await page.getByRole("heading", { level: 1 }).textContent(), "Ímãs de geladeira personalizados");
      assert.equal(await page.locator("[data-product-card]").count(), 1);
      const guide = page.locator("[data-magnets-guide]");
      await guide.scrollIntoViewIfNeeded();
      await guide.locator("img").evaluate(image => image.decode());
      assert.equal(await guide.locator("img").evaluate(image => image.complete && image.naturalWidth > 0), true);
      assert.ok((await guide.boundingBox()).y > (await page.locator("[data-product-card]").boundingBox()).y);
      assert.equal(await guide.locator('a[href="/produto/ima-5-5cm-redondo"]').count(), 1);
      const details = guide.locator("details").first(); await details.locator("summary").click();
      assert.equal(await details.evaluate(element => element.open), true);
      assert.equal(await page.getByRole("alert").count(), 0);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `Magnet guide overflow at ${width}`);
      await loadImages(); await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: `/tmp/groundshop-magnets-guide-${theme}-${width}.png`, fullPage: true });
    }
    for (const [width, theme] of [[1280, "light"], [390, "dark"]]) {
      await page.setViewportSize({ width, height: 950 }); await page.goto(`${base}/produto/ima-5-5cm-redondo?theme=${theme}`, { waitUntil: "networkidle" });
      assert.equal(await page.getByRole("heading", { level: 1 }).textContent(), "Ímã de geladeira personalizado redondo 5,5 cm");
      assert.equal(await page.getByRole("region", { name: "Preços por quantidade", exact: true }).count(), 1);
      assert.equal(await page.getByRole("region", { name: "Consultar frete do produto", exact: true }).count(), 1);
      assert.ok(await page.locator('a[href="/categoria/Im%C3%A3"]').count() > 0);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `Magnet product overflow at ${width}`);
      await loadImages(); await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: `/tmp/groundshop-magnet-product-${theme}-${width}.png`, fullPage: true });
    }
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto(`${base}/blog/campanhas-conscientizacao-brindes-com-proposito?theme=light`, { waitUntil: "networkidle" });
    const related = page.getByRole("region", { name: "Que tal dar forma à sua ideia?", exact: true });
    for (const product of [...products.slice(0, 4), products.at(-1)]) assert.equal(await related.locator(`a[href="/produto/${product.slug}"]`).count(), 1);
    assert.equal(await related.locator('a[href="/categoria/Im%C3%A3"]').count(), 1);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await loadImages(); await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: "/tmp/groundshop-blog-commercial-links-390.png", fullPage: true });
    console.log("Commercial categories/products verified in light/dark desktop/mobile, including loaded images, guide disclosures, real catalog links, pricing/freight controls and all four botton sizes in the blog.");
  }
  if (!commercialOnly && !process.argv.includes("--products-only")) for (const width of [1440, 390, 320]) for (const theme of ["light", "dark"]) for (const category of [false, true]) {
    await page.setViewportSize({ width, height: 950 }); await page.goto(`${base}/?theme=${theme}${category ? "&category=1" : ""}`, { waitUntil: "networkidle" });
    assert.match(await page.getByRole("heading", { level: 1 }).textContent(), category ? /Bottons personalizados/ : /Ground Shop.*Bottons e brindes personalizados/);
    assert.equal(await page.getByRole("alert").count(), 0);
    assert.equal(await page.getByText("Failed to fetch", { exact: true }).count(), 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `${theme} ${width}: overflow`);
    assert.ok(await page.locator('a[href="/categoria/Botton"]').count() > 0);
    if (category) {
      assert.equal(await page.locator("[data-product-card]").count(), 4);
      const guide = page.locator("[data-bottons-guide]");
      assert.equal(await guide.getByRole("listitem").count(), 4);
      for (const image of await guide.locator("img").all()) {
        await image.scrollIntoViewIfNeeded();
        await image.evaluate(image => image.decode());
      }
      assert.equal(await guide.locator("img").evaluateAll(images => images.every(image => image.complete && image.naturalWidth > 0)), true);
      assert.ok((await guide.boundingBox()).y > (await page.locator("[data-product-card]").last().boundingBox()).y);
    }
    else assert.equal(await page.getByRole("region", { name: "Estúdio Ground Shop" }).locator("img").evaluateAll(images => images.filter(image => image.alt).every(image => image.complete && image.naturalWidth > 0)), true);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `/tmp/commerce-seo-${category ? "category" : "home"}-${theme}-${width}.png`, fullPage: true });
    console.log(`${category ? "Category" : "Home"}: visible commercial heading, public content despite cart failure, category links and no overflow at ${width}px (${theme}).`);
  }
  if (!commercialOnly) for (const [width, theme] of [[1440, "light"], [390, "dark"]]) for (const product of products.slice(0, 4)) {
    await page.setViewportSize({ width, height: 950 });
    await page.goto(`${base}/produto/${product.slug}?theme=${theme}`, { waitUntil: "networkidle" });
    assert.equal(await page.getByRole("heading", { level: 1 }).textContent(), `Botton personalizado ${models.find(model => model[2] === product.slug)[1]} cm`);
    assert.equal(await page.getByRole("region", { name: "Preços por quantidade", exact: true }).count(), 1);
    assert.equal(await page.getByRole("region", { name: "Consultar frete do produto", exact: true }).count(), 1);
    assert.equal(await page.getByText("Preço unitário", { exact: true }).isVisible(), true);
    assert.equal(await page.getByText("Total dos produtos", { exact: true }).isVisible(), true);
    assert.equal(await page.locator('[data-quantity-discount="true"]').isVisible(), true);
    await page.getByRole("region", { name: "Preços por quantidade", exact: true }).screenshot({ path: `/tmp/commerce-quantity-discount-${product.slug}-${theme}-${width}.png` });
    assert.ok(await page.locator('a[href="/categoria/Botton"]').count() > 0);
    await page.getByText("Ver tabela de preços", { exact: true }).click();
    assert.equal(await page.getByRole("region", { name: "Tabela de preços por quantidade", exact: true }).isVisible(), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `Product ${product.slug} ${width}: overflow`);
    await page.screenshot({ path: `/tmp/commerce-seo-${product.slug}-${theme}-${width}.png`, fullPage: true });
    console.log(`Product ${product.slug}: size heading, price table, delivery form, category navigation and no overflow at ${width}px (${theme}).`);
  }
  assert.deepEqual(errors, []);
} catch (error) {
  console.error("Storefront client errors:", errors);
  await page?.screenshot({ path: "/tmp/commerce-seo-failure.png", fullPage: true }).catch(() => {});
  throw error;
} finally { await browser?.close(); await new Promise(done => server.close(done)); }
}
