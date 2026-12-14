import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { build, stop } from "esbuild";
import postcss from "postcss";
import tailwind from "tailwindcss";

const root = process.cwd();
const model = JSON.parse(
  await readFile("public/mockups/chaveiro-uma-face-v1/modelo.json", "utf8"),
);
const products = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Chaveiro de uma face",
    personalized: true,
    geometry: {
      shape: "circle",
      widthMm: 35,
      heightMm: 35,
      cornerStyle: "sharp",
      cornerRadiusMm: 0,
      rotationDegrees: 0,
      allowPrintRotation: true,
    },
    margins: { bleedMm: 3, safeMarginMm: 2 },
    artworkOptions: { mockup: model },
  },
];
const bundle = await build({
  stdin: {
    loader: "tsx",
    resolveDir: root,
    contents: `
import React,{useState}from'react';import{createRoot}from'react-dom/client';
import{StudioPersonalizer}from'./src/components/commerce/StudioPersonalizer';import{useStoreTheme}from'./src/components/commerce/use-store-theme';import{LibraryDialog}from'./src/components/commerce/LibraryUI';
import store from'./src/components/commerce/store.module.css';import studio from'./src/components/commerce/studio.module.css';
const products=${JSON.stringify(products)};
function App(){const query=new URLSearchParams(location.search),style=query.get('style')||'studio';const{theme,toggle}=useStoreTheme('theme-fixture',query.get('initial')||'light');const[gallery,setGallery]=useState(false);return <main data-theme={theme} className={store.store+' '+(style==='studio'?studio.theme:'')} style={{'--accent':theme==='dark'?'#79d8d0':'#166551','--accent-ink':theme==='dark'?'#081311':'#ffffff'}}><header className="fixture-header"><h1>Ground Shop</h1><button onClick={toggle} aria-label="Alternar tema">{theme==='dark'?'Tema claro':'Tema escuro'}</button><button onClick={()=>setGallery(true)}>Artes prontas</button></header><section className={studio.demo}><StudioPersonalizer products={products} base="/loja/theme-fixture" slug="theme-fixture"/></section>{gallery?<LibraryDialog title="Artes prontas" onClose={()=>setGallery(false)}><p>Minha coleção</p></LibraryDialog>:null}</main>};createRoot(document.getElementById('root')).render(<App/>);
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
      name: "fixture-next",
      setup(builder) {
        builder.onResolve(
          { filter: /^next\/(dynamic|navigation)$/ },
          (args) => ({ path: args.path, namespace: "fixture" }),
        );
        builder.onLoad({ filter: /.*/, namespace: "fixture" }, (args) => ({
          loader: "js",
          resolveDir: root,
          contents: args.path.endsWith("dynamic")
            ? "import React from'react';export default loader=>{const Component=React.lazy(()=>loader().then(value=>({default:value})));return props=>React.createElement(React.Suspense,{fallback:null},React.createElement(Component,props));}"
            : "export const useRouter=()=>({push(){},refresh(){}});",
        }));
      },
    },
  ],
});
stop();
const utility = await postcss([
  tailwind({
    content: [
      "./src/components/commerce/StudioPersonalizer.tsx",
      "./src/components/commerce/StudioImageControls.tsx",
      "./src/components/commerce/StoreProductMockup.tsx",
      "./src/components/commerce/LibraryUI.tsx",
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
const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, "http://localhost").pathname;
    if (files.has(path)) {
      res.setHeader(
        "content-type",
        path.endsWith(".js") ? "text/javascript" : "text/css",
      );
      return res.end(files.get(path));
    }
    if (path === "/utilities.css") {
      res.setHeader("content-type", "text/css");
      return res.end(utility.css);
    }
    if (
      /^\/(mockups|studio\/fonts)\/[a-zA-Z\d_./-]+$/.test(path) &&
      !path.includes("..")
    ) {
      res.setHeader(
        "content-type",
        path.endsWith("woff2") ? "font/woff2" : "image/png",
      );
      return res.end(await readFile(resolve(root, `public${path}`)));
    }
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end(
      '<!doctype html><html lang="pt-BR"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/utilities.css"><link rel="stylesheet" href="/app.css"><style>body{font-family:Arial,sans-serif;margin:0}.fixture-header{display:flex;flex-wrap:wrap;align-items:center;gap:16px;padding:20px}.fixture-header h1{margin-right:auto;font-size:22px;font-weight:650}.fixture-header button{border:1px solid var(--line);border-radius:6px;padding:10px;color:var(--ink);background:var(--surface)}</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>',
    );
  } catch (error) {
    console.error(error);
    res.statusCode = 500;
    res.end("Fixture unavailable");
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
const hashPixels = (canvas) => {
  const data = canvas
    .getContext("2d")
    .getImageData(0, 0, canvas.width, canvas.height).data;
  let hash = 2166136261,
    opaque = 0;
  for (let i = 0; i < data.length; i++) {
    hash = Math.imul(hash ^ data[i], 16777619) >>> 0;
    if (i % 4 === 3 && data[i] > 100) opaque++;
  }
  return { hash, opaque };
};
try {
  browser = await chromium.launch({
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--renderer-process-limit=1",
      "--js-flags=--max-old-space-size=96",
    ],
  });
  for (const style of ["studio", "classic"])
    for (const width of [1440, 390, 320]) {
      const context = await browser.newContext({
        viewport: { width, height: 960 },
        colorScheme: "dark",
      });
      page = await context.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.route("**/*", (route) =>
        new URL(route.request().url()).origin === base
          ? route.continue()
          : route.abort(),
      );
      await page.goto(`${base}/?style=${style}&initial=light`);
      const main = page.locator("main"),
        message = page.getByLabel("Sua mensagem");
      await message.fill("Meu mundo");
      await page.waitForFunction(
        () =>
          document.querySelectorAll("canvas").length === 2 &&
          [...document.querySelectorAll("canvas")].every((c) => c.width > 0),
      );
      await page
        .getByRole("button", { name: "Usar esta arte no produto" })
        .waitFor();
      await page.waitForFunction(
        () =>
          !document.querySelector('[class*="demoControlsArea"] > button')
            .disabled,
      );
      await page.waitForFunction(() =>
        [...document.querySelectorAll("canvas")].every((canvas) => {
          const bytes = canvas
            .getContext("2d")
            .getImageData(0, 0, canvas.width, canvas.height).data;
          let opaque = 0;
          for (let index = 3; index < bytes.length; index += 4)
            if (bytes[index] > 100) opaque++;
          return opaque > 1000;
        }),
      );
      // Text rendering is debounced, so require stable painted pixels before comparing themes.
      await page.waitForFunction(
        () => {
          const canvas = document.querySelector("canvas"),
            bytes = canvas
              .getContext("2d")
              .getImageData(0, 0, canvas.width, canvas.height).data;
          let hash = 2166136261;
          for (const byte of bytes)
            hash = Math.imul(hash ^ byte, 16777619) >>> 0;
          if (
            !window.studioPixelSample ||
            window.studioPixelSample.hash !== hash
          )
            window.studioPixelSample = { hash, since: performance.now() };
          return performance.now() - window.studioPixelSample.since > 600;
        },
        undefined,
        { polling: 100 },
      );
      const pixels = await page.locator("canvas").first().evaluate(hashPixels);
      assert.ok(pixels.opaque > 1000);
      for (const theme of ["light", "dark"]) {
        if (theme === "dark")
          await page.getByRole("button", { name: "Alternar tema" }).click();
        await page.waitForFunction(
          (theme) => document.querySelector("main").dataset.theme === theme,
          theme,
        );
        await page.waitForFunction(() => {
          const canvas = document.querySelector("canvas");
          return (
            canvas?.width === 640 &&
            !canvas.parentElement.querySelector(".animate-spin")
          );
        });
        assert.equal(
          await message.evaluate((node) => getComputedStyle(node).colorScheme),
          theme,
        );
        const background = await message.evaluate(
          (node) => getComputedStyle(node).backgroundColor,
        );
        assert.equal(
          background,
          theme === "light"
            ? "rgb(255, 255, 255)"
            : style === "studio"
              ? "rgb(27, 33, 30)"
              : "rgb(21, 27, 35)",
        );
        assert.equal(
          (await page.locator("canvas").first().evaluate(hashPixels)).hash,
          pixels.hash,
          "Changing the UI theme cannot change artwork pixels.",
        );
        await message.scrollIntoViewIfNeeded();
        await page.screenshot({
          path: `/tmp/store-studio-theme-${style}-${theme}-${width}.png`,
          fullPage: true,
        });
        await page
          .getByRole("button", {
            name: "Ampliar frente do produto",
            exact: true,
          })
          .click();
        const dialog = page.getByRole("dialog");
        await dialog.waitFor();
        assert.equal(await dialog.getAttribute("data-theme"), theme);
        assert.equal(
          await dialog.evaluate((node) => getComputedStyle(node).colorScheme),
          theme,
        );
        assert.equal(
          await dialog.evaluate(
            (node) => getComputedStyle(node).backgroundColor,
          ),
          await main
            .evaluate((node) =>
              getComputedStyle(node).getPropertyValue("--page").trim(),
            )
            .then((hex) => {
              const parts = hex
                .slice(1)
                .match(/../g)
                .map((part) => parseInt(part, 16));
              return `rgb(${parts.join(", ")})`;
            }),
        );
        await page.waitForFunction(
          () => document.querySelector('[role="dialog"] canvas')?.width === 640,
        );
        assert.ok(
          (await dialog.locator("canvas").evaluate(hashPixels)).opaque > 1000,
        );
        await page.screenshot({
          path: `/tmp/store-studio-expanded-${style}-${theme}-${width}.png`,
        });
        const opposite = theme === "light" ? "dark" : "light";
        await main.evaluate((node, theme) => {
          node.dataset.theme = theme;
        }, opposite);
        await page.waitForFunction(
          (theme) =>
            document.querySelector('[role="dialog"]').dataset.theme === theme,
          opposite,
        );
        assert.equal(
          await dialog.evaluate((node) => getComputedStyle(node).colorScheme),
          opposite,
        );
        await main.evaluate((node, theme) => {
          node.dataset.theme = theme;
        }, theme);
        await page.waitForFunction(
          (theme) =>
            document.querySelector('[role="dialog"]').dataset.theme === theme,
          theme,
        );
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "detached" });
        await page
          .getByRole("button", { name: "Artes prontas", exact: true })
          .click();
        const library = page.getByRole("dialog", { name: "Artes prontas" });
        assert.equal(
          await library.evaluate(
            (node) => getComputedStyle(node).backgroundColor,
          ),
          background,
        );
        assert.equal(
          await library.evaluate((node) => getComputedStyle(node).colorScheme),
          theme,
        );
        await page.getByRole("button", { name: "Fechar janela" }).click();
        assert.equal(
          await page.evaluate(
            () => document.documentElement.scrollWidth > innerWidth + 1,
          ),
          false,
        );
      }
      await page.reload();
      await page.waitForFunction(
        () => document.querySelector("main").dataset.theme === "dark",
      );
      await page.waitForFunction(
        () => document.querySelector("textarea")?.value === "Meu mundo",
      );
      assert.equal(await message.inputValue(), "Meu mundo");
      assert.deepEqual(errors, []);
      console.log(
        `Store ${style} ${width}px: light/dark preference, live modal theme, unchanged artwork pixels, themed library, reload persistence and no overflow.`,
      );
      await context.close();
    }
} catch (error) {
  await page
    ?.screenshot({
      path: "/tmp/store-studio-theme-failure.png",
      fullPage: true,
    })
    .catch(() => {});
  throw error;
} finally {
  await browser?.close();
  await new Promise((done) => server.close(done));
}
