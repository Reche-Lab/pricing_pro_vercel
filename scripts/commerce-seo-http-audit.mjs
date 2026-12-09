import { writeFile } from "node:fs/promises";

const output = process.argv[process.argv.indexOf("--output") + 1];
const localIndex = process.argv.indexOf("--local");
const local = localIndex >= 0 ? new URL(process.argv[localIndex + 1]) : null;
if (local && (local.protocol !== "http:" || local.hostname !== "127.0.0.1" || local.username || local.password || !/^\/loja\/ground-shop\/?$/.test(local.pathname) || local.search || local.hash)) throw new Error("Use --local http://127.0.0.1:porta/loja/ground-shop, sem credenciais ou parâmetros.");
if (!process.argv.includes("--live") && !local) throw new Error("Use --live ou --local http://127.0.0.1:porta/loja/ground-shop para consultar somente páginas públicas por GET.");
const allowedHosts = new Set(["groundshop.com.br", "www.groundshop.com.br"]);
const routes = [
  ["/produtos/botton-25-mm-personalizado", "/produto/botton-2-5-cm"],
  ["/produtos/botton-35mm-personalizado", "/produto/botton-3-5-cm"],
  ["/produtos/botton-45mm-personalizado", "/produto/botton-4-5-cm"],
  ["/produtos/botton-55-mm-personalizado", "/produto/botton-5-5-cm"],
  ["/produtos/botton-medio-35mm-personalizado", "/produto/botton-3-5-cm"],
  ["/produtos/abridorcomima", "/produto/abridor-de-garrafa-com-ima-redondo-5-5cm"],
  ["/abridores-de-garrafas/abridor-de-garrafas-personalizados-com-ima", "/produto/abridor-de-garrafa-com-ima-redondo-5-5cm"],
  ["/produtos/espelhopersonalizado", "/produto/espelho-5-5cm-personalizado"],
  ["/produtos/ima-55-cm-personalizado-com-sua-arte-imagem-logo", "/produto/ima-5-5cm-redondo"],
  ["/produtos/chaveiropersonalizado", "/produto/chaveiro-dupla-face-3-5cm-aro-branco"],
  ["/produtos/chaveiros-personalizados-dupla-face-tamanho-35mm", "/produto/chaveiro-dupla-face-3-5cm-aro-preto"],
  ["/imas/imas-personalizados", "/categoria/Im%C3%A3"],
  ["/chaveiros/chaveiros-personalizados", "/categoria/Chaveiro"],
];
const redirectsOnly = process.argv.includes("--redirects-only");
const report = { checkedAt: new Date().toISOString(), environment: local ? "local-namespaced-read-only-public-catalog" : "production-read-only", redirects: [], pages: [], robots: null, sitemap: null };
const canonicalBase = local ? local.href.replace(/\/$/, "") : "https://groundshop.com.br";
const sourceBases = local ? [canonicalBase] : [...allowedHosts].map(host => `https://${host}`);

async function read(url) {
  const valid = local ? url.origin === local.origin && url.pathname.startsWith("/loja/ground-shop/") : url.protocol === "https:" && allowedHosts.has(url.hostname) && !url.port;
  if (!valid || url.username || url.password) throw new Error("Destino fora dos hosts e caminhos públicos autorizados.");
  return fetch(url, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(local ? 90000 : 25000) });
}

for (const [source, target] of routes) for (const base of sourceBases) for (const slash of ["", "/"]) {
  let url = new URL(`${base}${source}${slash}`);
  const chain = [], visited = new Set();
  try {
    for (let hop = 0; hop < 8; hop++) {
      if (visited.has(url.href)) throw new Error("Loop de redirecionamento.");
      visited.add(url.href);
      const response = await read(url), location = response.headers.get("location");
      chain.push({ url: url.href, status: response.status, ...(location ? { location } : {}) });
      await response.arrayBuffer();
      if (![301, 302, 303, 307, 308].includes(response.status) || !location) break;
      url = new URL(location, url);
    }
    const final = chain.at(-1);
    report.redirects.push({ source: chain[0].url, target: `${canonicalBase}${target}`, hops: chain.filter(step => step.location).length, status: final.status, reachedTarget: final.status === 200 && final.url === `${canonicalBase}${target}`, permanentRedirects: chain.length > 1 && chain.slice(0, -1).every(step => [301, 308].includes(step.status)), chain });
  } catch (error) { report.redirects.push({ source: `${base}${source}${slash}`, error: error.message, chain }); }
}

if (!redirectsOnly) {
  const { JSDOM } = await import("jsdom");
  for (const path of new Set(["/categoria/Botton", ...routes.map(([, target]) => target)])) {
    const response = await read(new URL(`${canonicalBase}${path}`));
    const dom = new JSDOM(await response.text()), document = dom.window.document;
    const structured = [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap(script => {
      try { const data = JSON.parse(script.textContent); return data["@graph"] ?? [data]; } catch { return []; }
    });
    const product = structured.find(item => item["@type"] === "Product");
    report.pages.push({ path, status: response.status, title: document.title, description: document.querySelector('meta[name="description"]')?.content,
      canonical: document.querySelector('link[rel="canonical"]')?.href,
      robots: [...document.querySelectorAll('meta[name="robots"],meta[name="googlebot"]')].map(meta => meta.content),
      h1: [...document.querySelectorAll("h1")].map(heading => heading.textContent), schemaTypes: structured.map(item => item["@type"]),
      ...(product ? { offer: product.offers } : {}), hasCategoryGuide: Boolean(document.querySelector("[data-bottons-guide]")) });
    dom.window.close();
  }
  for (const path of ["robots.txt", "sitemap.xml"]) {
    const response = await read(new URL(`${canonicalBase}/${path}`));
    report[path === "robots.txt" ? "robots" : "sitemap"] = { status: response.status, body: await response.text() };
  }
}
if (process.argv.includes("--output")) {
  if (!output || output.startsWith("--")) throw new Error("Informe o caminho do relatório JSON após --output.");
  await writeFile(output, JSON.stringify(report, null, 2));
}
const failures = report.redirects.filter(result => !result.reachedTarget || !result.permanentRedirects).length;
console.log(JSON.stringify({ checkedAt: report.checkedAt, environment: report.environment, redirectFailures: failures,
  redirects: report.redirects.map(({ chain, ...result }) => ({ ...result, statuses: chain.map(step => step.status) })),
  pages: report.pages, robotsStatus: report.robots?.status, sitemapStatus: report.sitemap?.status }, null, 2));
if (failures) process.exitCode = 1;
