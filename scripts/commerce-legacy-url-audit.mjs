import { readFile } from "node:fs/promises";
import { parseFile } from "@fast-csv/parse";
import { SaxesParser } from "saxes";
import { build, stop } from "esbuild";

const summaryOnly = process.argv.includes("--summary");
const files = process.argv.slice(2).filter(arg => arg !== "--summary"), sitemapIndex = files.indexOf("--sitemap");
if (sitemapIndex < 0 || !files[sitemapIndex + 1]) throw new Error("Informe --sitemap arquivo.xml e os CSVs exportados do Search Console.");
const [, sitemapFile] = files.splice(sitemapIndex, 2);
if (!files.length) throw new Error("Informe pelo menos um CSV exportado do Search Console.");

// This audit is offline: no database, credentials, network requests or production changes.
const bundle = await build({ entryPoints: ["src/domain/commerce/legacy-urls.ts"], bundle: true, write: false, platform: "node", format: "esm" });
stop();
const { storeLegacyDestination, storeLegacyRedirectUrl } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString("base64")}`);
const normalize = path => path.replace(/\/$/, "") || "/";
const currentPaths = new Set(), xml = new SaxesParser();
let location = null;
xml.on("opentag", tag => { if (tag.name === "loc") location = ""; });
xml.on("text", value => { if (location !== null) location += value; });
xml.on("closetag", tag => {
  if (tag.name !== "loc") return;
  const url = new URL(location);
  if (url.origin !== "https://groundshop.com.br") throw new Error("Use o sitemap do domínio público Ground Shop.");
  currentPaths.add(normalize(url.pathname)); location = null;
});
xml.write(await readFile(sitemapFile, "utf8")).close();
if (!currentPaths.size) throw new Error("Sitemap vazio ou sem URLs válidas.");

const reports = [];
for (const file of files) {
  const summary = { redirects: 0, current: 0, assets: 0, review: 0, unavailableTarget: 0, otherHost: 0 };
  const decisions = new Map();
  const rows = parseFile(file, { headers: true, ignoreEmpty: true });
  let total = 0;
  for await (const row of rows) {
    total++;
    const url = new URL(row.URL), source = normalize(url.pathname);
    if (!["groundshop.com.br", "www.groundshop.com.br"].includes(url.hostname)) { summary.otherHost++; continue; }
    const destination = storeLegacyDestination("ground-shop", source.slice(1).split("/"));
    const target = destination ? storeLegacyRedirectUrl("", destination) : null;
    const status = target ? currentPaths.has(target) ? "redirects" : "unavailableTarget"
      : currentPaths.has(source) ? "current"
      : source.startsWith("/_next/") || ["/favicon.ico", "/site.webmanifest"].includes(source) ? "assets" : "review";
    summary[status]++;
    const decision = decisions.get(source) ?? { source, status, target, rows: 0 };
    decision.rows++; decisions.set(source, decision);
  }
  reports.push({ file, total, summary, ...(!summaryOnly ? { paths: [...decisions.values()] } : {}) });
}
console.log(JSON.stringify(reports, null, 2));
