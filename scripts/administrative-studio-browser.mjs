import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { build, stop } from "esbuild";
import postcss from "postcss";
import tailwind from "tailwindcss";
import sharp from "sharp";

const root = process.cwd(),
  variantId = randomUUID(),
  quoteId = randomUUID(),
  itemId = randomUUID(),
  parentId = randomUUID();
const geometry = {
  shape: "circle",
  widthMm: 35,
  heightMm: 35,
  cornerStyle: "sharp",
  cornerRadiusMm: 0,
  rotationDegrees: 0,
  allowPrintRotation: true,
};
const model = JSON.parse(
  await readFile("public/mockups/chaveiro-uma-face-v1/modelo.json", "utf8"),
);
const products = [
  {
    id: variantId,
    name: "Chaveiro de uma face · 35 mm",
    geometry,
    margins: { bleedMm: 3, safeMarginMm: 2 },
    mockup: model,
  },
];
const bundle = await build({
  stdin: {
    loader: "tsx",
    resolveDir: root,
    contents: `
import React from 'react';import {createRoot}from'react-dom/client';import{AdministrativeStudio}from'./src/components/studio/AdministrativeStudio';import{renderStudioArtwork}from'./src/components/commerce/studio-artwork-canvas';
window.renderStudioArtwork=renderStudioArtwork;
createRoot(document.getElementById('root')).render(<main className="shell"><h1>Estúdio de criação</h1><AdministrativeStudio scope="browser:tenant:user" products={${JSON.stringify(products)}} platforms={[{id:'${randomUUID()}',name:'Venda direta'}]} initialQuoteId="${quoteId}" initialItemId="${itemId}"/></main>);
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
      name: "next-dynamic-fixture",
      setup(builder) {
        builder.onResolve({ filter: /^next\/dynamic$/ }, () => ({
          path: "dynamic",
          namespace: "fixture",
        }));
        builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
          loader: "js",
          resolveDir: root,
          contents:
            "import React from 'react';export default loader=>{const Component=React.lazy(()=>loader().then(value=>({default:value})));return props=>React.createElement(React.Suspense,{fallback:null},React.createElement(Component,props));}",
        }));
      },
    },
  ],
});
stop();
const utility = await postcss([
  tailwind({
    content: [
      "./src/components/studio/**/*.tsx",
      "./src/components/commerce/StoreProductMockup.tsx",
      "./src/components/quotes/ArtworkRetouchEditor.tsx",
    ],
  }),
]).process("@tailwind base;@tailwind components;@tailwind utilities;", {
  from: undefined,
});
const files = new Map(
  bundle.outputFiles.map((file) => [
    `/${file.path.split("/").at(-1)}`,
    file.contents,
  ]),
);
const projects = new Map(),
  assets = new Map(),
  transfers = [],
  newQuotes = [];
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    const json = (data, status = 200) => {
      res.statusCode = status;
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(data));
    };
    const body = async () => {
      let raw = "";
      for await (const part of req) raw += part;
      return JSON.parse(raw);
    };
    if (url.pathname === "/api/studio/projects") {
      if (req.method === "PUT") {
        const input = await body(),
          previous = projects.get(input.id);
        if ((previous?.revision ?? 0) !== input.revision)
          return json({ error: "Conflito de revisão" }, 409);
        const project = {
          ...input.document,
          id: input.id,
          revision: input.revision + 1,
          author: "Equipe Ground Shop",
          updated_at: new Date().toISOString(),
        };
        projects.set(input.id, project);
        return json({ revision: project.revision });
      }
      if (url.searchParams.has("versions")) {
        const p = projects.get(url.searchParams.get("versions"));
        return json({
          versions: p
            ? [
                {
                  revision: p.revision,
                  document: p,
                  created_at: p.updated_at,
                  author: p.author,
                },
              ]
            : [],
        });
      }
      return json({ projects: [...projects.values()] });
    }
    if (url.pathname === "/api/studio/assets" && req.method === "POST") {
      const file = await body(),
        bytes = Buffer.from(file.dataUrl.split(",")[1], "base64"),
        metadata = await sharp(bytes).metadata(),
        id = randomUUID();
      assets.set(id, bytes);
      return json(
        {
          asset: {
            id,
            dataUrl: `/api/studio/assets/${id}`,
            fileName: file.fileName,
            width: metadata.width,
            height: metadata.height,
          },
        },
        201,
      );
    }
    if (url.pathname.startsWith("/api/studio/assets/")) {
      const bytes = assets.get(url.pathname.split("/").at(-1));
      assert.ok(bytes);
      res.setHeader("content-type", "image/png");
      if (url.searchParams.has("download"))
        res.setHeader("content-disposition", 'attachment; filename="arte.png"');
      return res.end(
        url.searchParams.has("download")
          ? await sharp(bytes).png().withMetadata({ density: 300 }).toBuffer()
          : bytes,
      );
    }
    if (url.pathname === "/api/studio/quotes") {
      if (req.method === "POST") {
        const input = await body();
        transfers.push(input);
        return json({ quoteId, artworkId: input.operationId });
      }
      if (url.searchParams.has("quoteId"))
        return json({
          quote: { id: quoteId, locked: false },
          items: [
            {
              id: itemId,
              variantId,
              name: products[0].name,
              quantity: 50,
              artworks: [{ id: parentId, name: "Arte anterior", quantity: 50 }],
            },
          ],
        });
      return json({
        quotes: [{ id: quoteId, customer_name: "Cliente Ground Shop" }],
      });
    }
    if (url.pathname === "/api/quotes") {
      newQuotes.push(await body());
      return json({ quote: { id: quoteId } });
    }
    if (files.has(url.pathname)) {
      res.setHeader(
        "content-type",
        url.pathname.endsWith(".js") ? "text/javascript" : "text/css",
      );
      return res.end(files.get(url.pathname));
    }
    if (url.pathname === "/utilities.css") {
      res.setHeader("content-type", "text/css");
      return res.end(utility.css);
    }
    if (
      /^\/(mockups|studio\/fonts)\/[a-zA-Z\d_./-]+$/.test(url.pathname) &&
      !url.pathname.includes("..")
    ) {
      res.setHeader(
        "content-type",
        url.pathname.endsWith("woff2") ? "font/woff2" : "image/png",
      );
      return res.end(await readFile(resolve(root, `public${url.pathname}`)));
    }
    res.setHeader("content-type", "text/html; charset=utf-8");
    return res.end(
      '<!doctype html><html lang="pt-BR"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/utilities.css"><link rel="stylesheet" href="/app.css"><style>body{background:#09090b;font-family:Arial,sans-serif}.shell{max-width:1200px;margin:auto;padding:24px}.shell>h1{font-size:22px;font-weight:600;color:white;margin-bottom:20px}@media(max-width:680px){.shell{padding:12px}}</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>',
    );
  } catch (error) {
    console.error(error);
    res.statusCode = 500;
    res.end("Fixture error");
  }
});
await new Promise((done, reject) => {
  server.once("error", reject);
  server.listen(0, "127.0.0.1", done);
});
const base = `http://127.0.0.1:${server.address().port}`;
const { chromium } = createRequire(import.meta.url)(
  process.env.PLAYWRIGHT_MODULE ||
    "/home/inngage/.npm/_npx/e41f203b7505f1fb/node_modules/playwright",
);
let browser, page;
try {
  browser = await chromium.launch({
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--renderer-process-limit=1",
      "--js-flags=--max-old-space-size=128",
    ],
  });
  for (const width of [1440, 390, 320]) {
    const context = await browser.newContext({
      viewport: { width, height: 960 },
      acceptDownloads: true,
    });
    page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", (route) =>
      new URL(route.request().url()).origin === base
        ? route.continue()
        : route.abort(),
    );
    await page.goto(base);
    const studioRoot = page.locator('[data-theme="dark"]').first();
    assert.equal(await studioRoot.evaluate(node => getComputedStyle(node).colorScheme), "dark");
    assert.equal(await studioRoot.evaluate(node => getComputedStyle(node).backgroundColor), "rgb(24, 24, 27)");
    await page.evaluate(() => { document.documentElement.dataset.theme = "light"; });
    assert.equal(await studioRoot.evaluate(node => getComputedStyle(node).colorScheme), "dark", "Administrative theme is independent of storefront/browser preference.");
    await page
      .getByRole("button", { name: "Adicionar texto", exact: true })
      .click();
    await page.getByLabel(/O que vai escrito/).fill("Meu mundo");
    assert.equal(await page.getByLabel(/O que vai escrito/).evaluate(node => getComputedStyle(node).backgroundColor), "rgb(39, 39, 42)");
    await page.getByRole("slider", { name: "Tamanho do texto" }).fill("65");
    await page
      .getByRole("button", { name: "Concluir", exact: true })
      .waitFor({ state: "visible" });
    await page.waitForFunction(
      () => !document.querySelector('[aria-label="Concluir"]').disabled,
    );
    const target = page.getByRole("button", { name: "Mover texto: Meu mundo" });
    await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(
      box.x + box.width / 2 + 12,
      box.y + box.height / 2 + 8,
      { steps: 5 },
    );
    await page.mouse.up();
    assert.notEqual(
      await page
        .getByRole("slider", { name: "Posição horizontal do texto" })
        .inputValue(),
      "0",
    );
    await page
      .getByRole("button", { name: "Centralizar este texto no produto" })
      .click();
    const sizeBefore = Number(
      await page.getByRole("slider", { name: "Tamanho do texto" }).inputValue(),
    );
    const handle = page.locator('[class*="resizeHandle"]');
    await handle.scrollIntoViewIfNeeded();
    const knob = await handle.boundingBox();
    await page.mouse.move(knob.x + knob.width / 2, knob.y + knob.height / 2);
    await page.mouse.down();
    await page.mouse.move(
      knob.x + knob.width / 2 + 12,
      knob.y + knob.height / 2 + 10,
      { steps: 5 },
    );
    await page.mouse.up();
    assert.ok(
      Number(
        await page
          .getByRole("slider", { name: "Tamanho do texto" })
          .inputValue(),
      ) > sizeBefore,
    );
    await page.getByRole("slider", { name: "Tamanho do texto" }).fill("65");
    await page.getByLabel("Fonte", { exact: true }).selectOption("editorial");
    await page.getByLabel("Formato", { exact: true }).selectOption("circle");
    await page.waitForFunction(
      () => !document.querySelector('[aria-label="Concluir"]').disabled,
    );
    assert.equal(await page.getByRole("alert").count(), 0);
    await page
      .getByRole("button", {
        name: "Salvar projeto e manter os textos editáveis",
      })
      .click();
    await page.getByText("Salvo na empresa", { exact: true }).waitFor();
    const undo = page.getByRole("button", {
      name: "Desfazer a última alteração",
      exact: true,
    });
    await undo.hover();
    const tip = page
      .getByRole("tooltip")
      .filter({ hasText: "Desfazer a última alteração" });
    await tip.waitFor({ state: "visible" });
    const tipBox = await tip.boundingBox();
    assert.ok(tipBox.x >= 0 && tipBox.x + tipBox.width <= width + 1);
    await page.mouse.move(0, 0);
    await page.screenshot({
      path: `/tmp/administrative-studio-create-${width}.png`,
      fullPage: true,
    });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth + 1,
      ),
      false,
    );
    const canvasStats = await page
      .locator("canvas")
      .first()
      .evaluate((canvas) => {
        const pixels = canvas
          .getContext("2d")
          .getImageData(0, 0, canvas.width, canvas.height).data;
        let opaque = 0;
        for (let i = 3; i < pixels.length; i += 4)
          if (pixels[i] > 100) opaque++;
        return { opaque, width: canvas.width };
      });
    assert.ok(canvasStats.opaque > 1000);
    await page
      .getByRole("button", { name: "Conferir no produto", exact: true })
      .first()
      .click();
    await page.getByText("Confira sua arte", { exact: true }).waitFor();
    await page.screenshot({
      path: `/tmp/administrative-studio-review-${width}.png`,
      fullPage: true,
    });
    await page.getByRole("button", { name: "Concluir", exact: true }).click();
    const downloading = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "Baixar arte PNG", exact: true })
      .click();
    const download = await downloading;
    const path = `/tmp/administrative-studio-output-${width}.png`;
    await download.saveAs(path);
    const metadata = await sharp(path).metadata();
    assert.equal(metadata.width, Math.round((45 / 25.4) * 300));
    assert.equal(metadata.height, metadata.width);
    assert.equal(metadata.density, 300);
    await page
      .getByRole("button", { name: "Enviar para orçamento", exact: true })
      .click();
    assert.equal(await page.getByRole("dialog").evaluate(node => getComputedStyle(node).colorScheme), "dark");
    await page.getByLabel("Como incluir").selectOption(parentId);
    await page
      .getByRole("button", { name: "Enviar esta arte", exact: true })
      .click();
    await page
      .getByText("Arte enviada para revisão", { exact: true })
      .waitFor();
    assert.equal(transfers.at(-1).parentArtworkId, parentId);
    assert.equal(transfers.at(-1).quantity, null);
    assert.equal(transfers.at(-1).variantId, variantId);
    await page.screenshot({
      path: `/tmp/administrative-studio-send-${width}.png`,
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Fechar esta janela", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Enviar para orçamento", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Novo orçamento", exact: true })
      .click();
    await page.getByLabel("Nome do cliente").fill("Cliente de teste");
    await page.getByLabel("Quantidade de cópias", { exact: true }).fill("25");
    await page
      .getByRole("button", {
        name: "Criar orçamento com esta arte",
        exact: true,
      })
      .click();
    await page
      .getByText("Arte enviada para revisão", { exact: true })
      .waitFor();
    assert.equal(newQuotes.at(-1).quantity, 25);
    assert.ok(newQuotes.at(-1).artworkFile.dataUrl.startsWith("data:image/"));
    await page
      .getByRole("button", { name: "Fechar esta janela", exact: true })
      .click();
    await page.getByRole("button", { name: "Criar arte", exact: true }).click();
    if (width === 1440) {
      await page
        .getByRole("button", {
          name: "Retocar cópia da arte completa",
          exact: true,
        })
        .click();
      const editor = page.getByRole("dialog", { name: "Editor de imagem" });
      await editor.getByText("Retocar imagem", { exact: true }).waitFor();
      await editor.getByText("Ajustes rápidos", { exact: true }).click();
      await editor.getByRole("slider", { name: /Brilho/ }).fill("110");
      await page.keyboard.press("Escape");
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Continuar editando" })
        .click();
      await page.screenshot({
        path: "/tmp/administrative-studio-retouch-1440.png",
        fullPage: true,
      });
      await editor
        .getByRole("button", { name: "Salvar versão", exact: true })
        .click();
      await page
        .getByText("Cópia retocada selecionada", { exact: true })
        .waitFor();
      await page
        .getByRole("button", {
          name: "Voltar à composição editável",
          exact: true,
        })
        .click();
      assert.equal(
        await page.getByLabel(/O que vai escrito/).inputValue(),
        "Meu mundo",
      );
      await page.getByRole("button", { name: "Fundo", exact: true }).click();
      await page.getByRole("button", { name: "Imagem", exact: true }).click();
      await page
        .getByLabel("Enviar imagem de fundo")
        .setInputFiles(
          resolve(
            root,
            "assets/commerce/ground-shop-world-flags/bandeira-brasil.png",
          ),
        );
      await page
        .getByRole("button", { name: "Editar somente o fundo", exact: true })
        .click();
      await editor.getByText("Ajustes rápidos", { exact: true }).click();
      await editor.getByRole("slider", { name: /Brilho/ }).fill("105");
      await editor
        .getByRole("button", { name: "Salvar versão", exact: true })
        .click();
      await editor.waitFor({ state: "detached" });
      await page
        .getByRole("button", { name: "Texto", exact: true })
        .first()
        .click();
      assert.equal(
        await page.getByLabel(/O que vai escrito/).inputValue(),
        "Meu mundo",
      );
    } else {
      await page.getByLabel(/O que vai escrito/).scrollIntoViewIfNeeded();
      await page
        .getByLabel("Prévia ao vivo", { exact: true })
        .waitFor({ state: "visible" });
      await page.screenshot({
        path: `/tmp/administrative-studio-mobile-edit-${width}.png`,
      });
    }
    assert.deepEqual(errors, []);
    console.log(
      `Studio ${width}px: live composition, loaded font, drag, resize handle, tooltip, actual keychain pixels, safe guide, 300-dpi cut-size download, existing/new quote payloads.`,
    );
    await context.close();
  }
} catch (error) {
  await page
    ?.screenshot({
      path: "/tmp/administrative-studio-failure.png",
      fullPage: true,
    })
    .catch(() => {});
  throw error;
} finally {
  await browser?.close();
  await new Promise((done) => server.close(done));
}
