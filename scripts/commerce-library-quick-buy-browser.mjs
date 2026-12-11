// Lightweight isolated UI verification; no Next server, real cart or payment calls.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { resolve, extname } from "node:path";
import { build, stop } from "esbuild";
import postcss from "postcss";
import tailwind from "tailwindcss";
import sharp from "sharp";
const root = process.cwd();
const geometry = {
  shape: "circle",
  widthMm: 35,
  heightMm: 35,
  cornerStyle: "sharp",
  cornerRadiusMm: 0,
  rotationDegrees: 0,
  allowPrintRotation: true,
};
const products = [
  "Botton personalizado 3,5 cm",
  "Chaveiro dupla face 3,5 cm com aro preto",
  "Espelho personalizado 5,5 cm",
].map((name, i) => ({
  id: `00000000-0000-4000-8000-00000000000${i + 1}`,
  name,
  slug: `modelo-${i}`,
  imageUrl: "/mockups/botton-25mm-v1/base-verso.png",
  category: "Personalizados",
  description: "",
  personalized: true,
  minQuantity: 10,
  maxQuantity: 1000,
  maxArtworks: 10,
  geometry,
  margins: { bleedMm: 2, safeMarginMm: 2 },
  artworkOptions: {
    doubleSided: i === 1,
    allowTeamPreparation: true,
    discountFixedCents: 0,
    maxDiscountPercent: 0,
  },
  offer: {
    originalUnitCents: 500,
    minimumUnitCents: 300,
    maxDiscountPercent: 40,
    discountQuantity: 100,
  },
}));
const art = {
  id: "00000000-0000-4000-8000-000000000010",
  version: "00000000-0000-4000-8000-000000000011",
  title: "CIPA · Segurança no trabalho",
  description: "Uma campanha de prevenção para sua equipe.",
  width: 480,
  height: 480,
  product_ids: products.map((p) => p.id),
};
const bundle = await build({
  stdin: {
    loader: "tsx",
    resolveDir: root,
    contents: `
  import React,{useState}from'react';import{createRoot}from'react-dom/client';
  import{StoreLibraryQuickBuy}from'./src/components/commerce/StoreLibraryQuickBuy';
  const query=new URLSearchParams(location.search);document.documentElement.dataset.theme=query.get('theme')||'light';
  function App(){const[open,setOpen]=useState(true);return open?<StoreLibraryQuickBuy artwork={${JSON.stringify(art)}} products={${JSON.stringify(products)}} slug="kit-test" base="" storeName="Ground Shop" preview={false} onClose={()=>setOpen(false)}/>:<button onClick={()=>setOpen(true)}>Abrir arte</button>}
  createRoot(document.getElementById('root')).render(<App/>);
`,
  },
  bundle: true,
  write: false,
  outfile: "app.js",
  format: "iife",
  jsx: "automatic",
  loader: { ".module.css": "local-css" },
  alias: { "@": resolve(root, "src") },
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [
    {
      name: "fixture-next-link",
      setup(builder) {
        builder.onResolve({ filter: /^next\/link$/ }, () => ({
          path: "next/link",
          namespace: "fixture",
        }));
        builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
          loader: "js",
          resolveDir: root,
          contents:
            "import React from'react';export default({children,prefetch,...props})=>React.createElement('a',props,children);",
        }));
      },
    },
  ],
});
stop();
const utility = await postcss([
  tailwind({
    content: [
      "./src/components/commerce/StoreLibraryQuickBuy.tsx",
      "./src/components/commerce/StoreProductMockup.tsx",
    ],
  }),
]).process("@tailwind base;@tailwind components;@tailwind utilities;", {
  from: undefined,
});
const assets = new Map(
  bundle.outputFiles.map((file) => [
    `/${file.path.split("/").at(-1)}`,
    file.contents,
  ]),
);
const image = await sharp(
  resolve(
    root,
    "assets/commerce/ground-shop-health-safety/cipa-seguranca-flat-sangria.png",
  ),
)
  .resize(480, 480)
  .webp()
  .toBuffer();
let submissions = [];
const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, "http://localhost").pathname;
    if (path.includes("/thumbnail/")) {
      res.setHeader("content-type", "image/webp");
      res.end(image);
      return;
    }
    if (path.startsWith("/api/")) {
      res.setHeader("content-type", "application/json");
      let body = "";
      for await (const part of req) body += part;
      const input = body ? JSON.parse(body) : {};
      if (path.endsWith("/price")) {
        const items = input.lines.map((line) => ({
          ...line,
          unitCents: line.quantity >= 100 ? 300 : 400,
          totalCents: line.quantity * (line.quantity >= 100 ? 300 : 400),
        }));
        res.end(
          JSON.stringify({
            items,
            totalCents: items.reduce((sum, line) => sum + line.totalCents, 0),
          }),
        );
      } else if (path.endsWith("/library/cart")) {
        submissions.push(input);
        await new Promise((done) => setTimeout(done, 200));
        res.end(
          JSON.stringify({
            environment: "test",
            models: input.items.length,
            quantity: input.items.reduce((sum, line) => sum + line.quantity, 0),
            items: input.items.map((line) => ({
              ...line,
              name: products.find((p) => p.id === line.productId).name,
              totalCents: 400 * line.quantity,
            })),
            lineIds: [],
          }),
        );
      } else res.end(JSON.stringify({ revision: 3, lines: [] }));
      return;
    }
    if (assets.has(path)) {
      res.setHeader(
        "content-type",
        path.endsWith(".css") ? "text/css" : "application/javascript",
      );
      res.end(assets.get(path));
      return;
    }
    if (path.startsWith("/mockups/")) {
      res.setHeader(
        "content-type",
        extname(path) === ".png" ? "image/png" : "application/json",
      );
      res.end(await readFile(resolve(root, `public${path}`)));
      return;
    }
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end(`<!doctype html><html lang="pt-BR"><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>${utility.css}
      :root{--surface:#fff;--page:#f1f5f3;--soft:#edf6f1;--ink:#182c25;--muted:#576a61;--line:#d3e1d8;--highlight:#047857;font-family:Arial,sans-serif;letter-spacing:0;background:var(--page);color:var(--ink)}
      :root[data-theme=dark]{--surface:#181c1b;--page:#0b0e0c;--soft:#25322d;--ink:#eff9f3;--muted:#a5b5ac;--line:#3b4941;--highlight:#6ee7b7}
    </style><link rel="stylesheet" href="/app.css"></head><body><div id="root"></div><script src="/app.js"></script></body></html>`);
  } catch {
    res.statusCode = 500;
    res.end("Fixture error");
  }
});
let browser, page;
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const base = `http://127.0.0.1:${server.address().port}`;
const require = createRequire(import.meta.url);
const { chromium } = require(
  process.env.PLAYWRIGHT_MODULE ||
    "/home/inngage/.npm/_npx/e41f203b7505f1fb/node_modules/playwright",
);
try {
  browser = await chromium.launch({
    headless: true,
    args: ["--renderer-process-limit=1", "--js-flags=--max-old-space-size=96"],
  });
  page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  for (const width of [1280, 390, 320])
    for (const theme of ["light", "dark"]) {
      const initialSubmissions = submissions.length;
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${base}/?theme=${theme}`);
      const dialog = page.getByRole("dialog");
      await dialog.waitFor();
      await page
        .getByRole("combobox", { name: /Modelo/ })
        .selectOption(products[0].id);
      await page.getByRole("textbox", { name: /Quantidade/ }).fill("50");
      const flight = page.locator("[data-kit-flight]");
      await flight.waitFor({ state: "visible" });
      const travel = await flight.evaluate((element) => {
        const animation = element.getAnimations()[0];
        animation.pause();
        animation.currentTime = 0;
        const start = element.getBoundingClientRect();
        animation.currentTime = 720;
        const end = element.getBoundingClientRect(),
          target = document
            .querySelector("[data-kit-submit]")
            .getBoundingClientRect();
        return {
          moved: Math.hypot(end.x - start.x, end.y - start.y),
          distance: Math.hypot(
            end.x + end.width / 2 - target.x - target.width / 2,
            end.y + end.height / 2 - target.y - target.height / 2,
          ),
        };
      });
      assert.ok(travel.moved > 20);
      assert.ok(
        travel.distance < 2,
        `Flight must land on the cart button: ${travel.distance}px`,
      );
      assert.equal(
        submissions.length,
        initialSubmissions,
        "Selecting quantity must never submit the cart",
      );
      await page
        .getByRole("button", { name: "Adicionar outro produto com esta arte" })
        .click();
      await page
        .getByRole("combobox", { name: /Modelo/ })
        .nth(1)
        .selectOption(products[1].id);
      await page
        .getByRole("textbox", { name: /Quantidade/ })
        .nth(1)
        .fill("20");
      const add = page.getByRole("button", {
        name: "Adicionar ao carrinho",
        exact: true,
      });
      await page.waitForFunction(() =>
        [...document.querySelectorAll("button")].some(
          (button) =>
            button.textContent.includes("Adicionar ao carrinho") &&
            !button.disabled,
        ),
      );
      await page.waitForFunction(
        () =>
          [...document.querySelectorAll("canvas")].length === 2 &&
          [...document.querySelectorAll("canvas")].every(
            (canvas) =>
              canvas.width > 0 &&
              canvas
                .getContext("2d")
                .getImageData(0, 0, canvas.width, canvas.height)
                .data.some((value, i) => i % 4 === 3 && value > 0),
          ),
      );
      const slider = page.getByRole("slider", { name: "Tamanho da imagem" });
      const before = await page
        .locator("canvas")
        .first()
        .evaluate((canvas) => canvas.toDataURL());
      await page
        .getByRole("button", { name: "Aumentar imagem", exact: true })
        .click();
      const chosenScale = Number(await slider.inputValue());
      await page.waitForFunction(
        (before) => document.querySelector("canvas").toDataURL() !== before,
        before,
      );
      const preview = page.locator('[aria-label^="Prévia de"]');
      const layout = await preview.evaluate((element) => {
        const mockups = element.querySelector("canvas").getBoundingClientRect();
        const controls = element
          .querySelector("fieldset")
          .getBoundingClientRect();
        const text = [...element.querySelectorAll("small")]
          .find((item) => item.textContent.includes("Simulação ilustrativa"))
          .getBoundingClientRect();
        const guidance = element.querySelector("p").getBoundingClientRect();
        return controls.y >= mockups.bottom && guidance.y >= text.bottom;
      });
      assert.ok(
        layout,
        "Frame controls and cart guidance must follow the simulation",
      );
      assert.equal(
        await dialog.evaluate(
          (element) => element.scrollWidth > element.clientWidth + 1,
        ),
        false,
        `Dialog overflow ${width} ${theme}`,
      );
      await page.waitForTimeout(900);
      await slider.scrollIntoViewIfNeeded();
      const bounds = await add.boundingBox();
      assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width + 1);
      assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= 900);
      await page.screenshot({
        path: `/tmp/commerce-library-kit-${theme}-${width}.png`,
        fullPage: true,
      });
      const count = submissions.length;
      await add.click();
      await page
        .getByRole("region", { name: "Produtos adicionados" })
        .waitFor();
      assert.equal(submissions.length, count + 1);
      assert.deepEqual(
        submissions.at(-1).items.map((item) => item.quantity),
        [50, 20],
      );
      assert.equal(submissions.at(-1).items[1].crop.scale, chosenScale);
      assert.ok(
        submissions
          .at(-1)
          .items.every(
            (item) => item.crop.offsetX === 0 && item.crop.offsetY === 0,
          ),
      );
      assert.equal(
        await page
          .getByRole("link", { name: "Ir para o carrinho" })
          .getAttribute("href"),
        "/carrinho",
      );
      assert.equal(
        await dialog.evaluate(
          (element) => element.scrollWidth > element.clientWidth + 1,
        ),
        false,
      );
      console.log(
        `Quick kit verified: ${width}px ${theme}, two models, one submission, nonblank front/back, no overflow.`,
      );
    }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`${base}/?theme=dark`);
  await page
    .getByRole("combobox", { name: "Modelo" })
    .selectOption(products[0].id);
  await page.getByRole("textbox", { name: "Quantidade" }).fill("70");
  await page.getByRole("status").filter({ hasText: "70 unidades" }).waitFor();
  assert.equal(await page.locator("[data-kit-flight]").count(), 0);
  assert.equal(
    await page
      .getByRole("button", { name: "Adicionar ao carrinho", exact: true })
      .isEnabled(),
    true,
  );
  console.log(
    "Reduced motion verified: live selection feedback without flying elements.",
  );
  assert.deepEqual(errors, []);
} catch (error) {
  console.error(await page?.locator("dialog").ariaSnapshot());
  await page
    ?.screenshot({
      path: "/tmp/commerce-library-kit-failure.png",
      fullPage: true,
    })
    .catch(() => {});
  throw error;
} finally {
  await browser?.close();
  await new Promise((done) => server.close(done));
}
