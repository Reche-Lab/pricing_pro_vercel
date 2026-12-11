import { build, stop } from "esbuild";
import { mkdtemp, writeFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { createRequire } from "node:module";

const args = new Set(process.argv.slice(2));
const allowed = new Set(["--check", "--apply", "--publish", "--rights-confirmed", "--collection=bandeiras-do-mundo", "--collection=saude-seguranca"]);
if (args.has("--collection=bandeiras-do-mundo") && args.has("--collection=saude-seguranca")) throw new Error("Escolha apenas uma coleção por importação.");
if ([...args].some(arg => !allowed.has(arg)) || args.has("--check") && args.has("--apply") || args.has("--publish") && !args.has("--apply")) throw new Error("Use --check, ou --apply --rights-confirmed [--publish]. Sem --apply, somente consultas são feitas.");
if (args.has("--apply") && !args.has("--rights-confirmed")) throw new Error("Confirme a autorização de uso comercial com --rights-confirmed.");
const root = process.cwd(), folder = await mkdtemp(resolve(tmpdir(), "ground-shop-campaign-import-"));
let db;
try {
  const compiled = await build({ entryPoints: [resolve(root, "src/services/commerce/ground-shop-campaign-import.ts")], absWorkingDir: root, bundle: true, platform: "node", format: "cjs", packages: "external", write: false, alias: { "@": resolve(root, "src") } });
  stop();
  // The generated module is temporary; production secrets are never embedded.
  const path = resolve(folder, "import.cjs"); await writeFile(path, compiled.outputFiles[0].contents);
  await symlink(resolve(root, "node_modules"), resolve(folder, "node_modules"), "dir");
  const importer = createRequire(import.meta.url)(path);
  const flags = args.has("--collection=bandeiras-do-mundo");
  const collection = flags ? importer.groundShopWorldFlagsCollection : importer.groundShopHealthSafetyCollection;
  const assets = await importer.prepareGroundShopCampaigns(resolve(root, flags ? "assets/commerce/ground-shop-world-flags" : "assets/commerce/ground-shop-health-safety"), collection);
  if (args.has("--check")) console.log(JSON.stringify(importer.groundShopCampaignSummary(assets, collection), null, 2));
  else {
    const result = await importer.importGroundShopCampaigns(assets, { expectedTenantId: "462734f0-548c-4ea4-bc57-03ccff0f936e", apply: args.has("--apply"), publish: args.has("--publish"), rightsConfirmed: args.has("--rights-confirmed") }, collection);
    console.log(JSON.stringify(result, null, 2));
    db = globalThis.__pricingPool;
  }
} finally {
  await (db ?? globalThis.__pricingPool)?.end();
  stop(); await rm(folder, { recursive: true, force: true });
}
