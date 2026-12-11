import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import healthSafetyCollection from "@/content/ground-shop-health-safety.json";
import worldFlagsCollection from "@/content/ground-shop-world-flags.json";
import { getPool } from "@/lib/db/client";
import { commerceProducts } from "@/repositories/commerce";
import { lockLibrary } from "@/repositories/commerce-library";
import { libraryCommandSchema, librarySearch } from "@/domain/commerce/library";
import { normalizePublicArtworkUpload } from "@/services/artwork/public-upload";
import { artworkStorageConfigured, uploadArtworkObject, deleteArtworkObject, encodeDataUrl } from "@/services/storage/artwork-storage";
import { uploadCommerceImage } from "./media";

const productSlugs = new Set(["botton-2-5-cm", "botton-3-5-cm", "botton-4-5-cm", "botton-5-5-cm", "abridor-de-garrafa-com-ima-redondo-5-5cm", "chaveiro-dupla-face-3-5cm-aro-branco", "chaveiro-dupla-face-3-5cm-aro-preto", "chaveiro-uma-face-3-5cm", "espelho-5-5cm-personalizado", "ima-5-5cm-redondo"]);
const provenance = "Arte fornecida pela administração da Ground Shop para inclusão nesta coleção; autorização de uso comercial declarada no comando de importação.";
type CampaignCollection = Omit<typeof healthSafetyCollection, "artworks"> & {
  artworks: Array<{ key: string; file: string; title: string; description: string; tags: string[]; category: string; campaigns: string[]; reviewRequired: boolean; reviewNote?: string }>;
};

export async function prepareGroundShopCampaigns(directory: string, collection: CampaignCollection = healthSafetyCollection) {
  sharp.concurrency(1);
  const assets = [];
  for (const art of collection.artworks) {
    const bytes = await readFile(resolve(directory, art.file));
    const normalized = await normalizePublicArtworkUpload({ dataUrl: encodeDataUrl("image/png", bytes), declaredMimeType: "image/png", declaredSize: bytes.length, originalFileName: art.file });
    if (normalized.bytes.length > 3145728) throw new Error(`A arte ${art.file} excede o limite preparado de 3 MB.`);
    const thumbnail = await sharp(normalized.bytes).resize(480, 480, { fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
    const metadata = await sharp(normalized.bytes).metadata();
    assets.push({ ...art, bytes: normalized.bytes, thumbnail, width: metadata.width!, height: metadata.height!, fileName: `${art.key}.webp`, hash: createHash("sha256").update(normalized.bytes).digest("hex"), originalHash: createHash("sha256").update(bytes).digest("hex") });
  }
  return assets;
}

type Assets = Awaited<ReturnType<typeof prepareGroundShopCampaigns>>;
export function groundShopCampaignSummary(assets: Assets, collection: CampaignCollection = healthSafetyCollection) {
  return { collection: collection.id, categories: collection.categories.map(c => ({ ...c })), campaigns: collection.campaigns.map(c => ({ slug: c.slug, name: c.name })), artworks: assets.map(({ bytes, thumbnail, ...art }) => ({ ...art, bytes: bytes.length, thumbnailBytes: thumbnail.length })) };
}

export async function importGroundShopCampaigns(assets: Assets, input: { expectedTenantId: string; apply: boolean; publish: boolean; rightsConfirmed: boolean }, collection: CampaignCollection = healthSafetyCollection) {
  if (input.apply && !input.rightsConfirmed) throw new Error("Confirme a autorização de uso comercial com --rights-confirmed antes de importar.");
  if (assets.length !== collection.artworks.length || assets.some((art, index) => art.key !== collection.artworks[index].key)) throw new Error("Coleção incompleta ou fora da ordem esperada.");
  const client = await getPool().connect();
  let locked = false, transaction = false, committed = false, commitAttempted = false;
  const privatePaths: string[] = [], publicPaths: string[] = [];
  try {
    const tenant = (await client.query("select t.id,t.slug,t.status,s.art_library_enabled from tenants t join commerce_stores s on s.tenant_id=t.id where t.slug='ground-shop'")).rows[0];
    if (!tenant || tenant.id !== input.expectedTenantId || tenant.status !== "active") throw new Error("O tenant Ground Shop não corresponde ao destino esperado. Nenhum dado foi alterado.");
    const products = (await commerceProducts(tenant.id, client)).filter(p => p.personalized && p.geometry?.shape === "circle" && productSlugs.has(p.slug ?? ""));
    if (!products.length) throw new Error("Nenhum produto circular personalizado conhecido está disponível para esta coleção.");
    if (input.apply) {
      if (!artworkStorageConfigured()) throw new Error("Configure SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY antes de importar.");
      locked = (await client.query("select pg_try_advisory_lock(hashtext('ground-shop-content-import'),hashtext($1)) as locked", [tenant.id])).rows[0].locked;
      if (!locked) throw new Error("Já existe uma importação desta loja em andamento.");
    }
    const existing = (await client.query<{ id: string; content_hash: string; file_name: string }>("select id,content_hash,file_name from commerce_library_artworks where tenant_id=$1", [tenant.id])).rows;
    const pending = assets.filter(art => !existing.some(row => row.content_hash === art.hash || row.file_name === art.fileName || row.file_name === art.file.replace(/\.png$/, ".webp")));
    const summary = { tenantId: tenant.id, collection: collection.id, productSlugs: products.map(p => p.slug), newArtworks: pending.map(a => a.key), preservedArtworks: assets.filter(a => !pending.includes(a)).map(a => a.key), publishRequested: input.publish, reviewRequired: assets.filter(a => a.reviewRequired).map(a => a.key) };
    if (!input.apply || !pending.length) return { ...summary, applied: false };
    if (Number((await client.query("select count(*)::int as count from commerce_library_artworks where tenant_id=$1", [tenant.id])).rows[0].count) + pending.length > 5000) throw new Error("Limite de 5.000 artes por loja excedido.");

    const uploads = [];
    for (const art of pending) {
      const id = randomUUID();
      const paths = [];
      for (const [name, bytes] of [["source", art.bytes], ["thumb", art.thumbnail]] as const) {
        const path = `${tenant.id}/commerce/library/${id}/${name}.webp`;
        // Remember intents too: the storage may accept an upload before a timeout.
        privatePaths.push(path);
        const stored = await uploadArtworkObject({ path, bytes, contentType: "image/webp" });
        if (!stored) throw new Error("O armazenamento de artes não está disponível.");
        paths.push(stored);
      }
      let coverUrl = "";
      if (!art.reviewRequired && collection.campaigns.some(c => c.cover === art.key)) {
        const cover = await uploadCommerceImage(tenant.id, { purpose: "cover", fileName: `${art.key}.webp`, mimeType: "image/webp", fileSize: art.thumbnail.length, dataUrl: encodeDataUrl("image/webp", art.thumbnail) });
        coverUrl = cover.url;
        publicPaths.push(cover.url);
      }
      uploads.push({ art, id, paths, coverUrl });
    }
    await client.query("begin"); transaction = true;
    await lockLibrary(client, tenant.id);
    const limits = (await client.query(`select
      (select count(*) from commerce_library_artworks where tenant_id=$1) as artworks,
      (select count(*) from commerce_art_categories where tenant_id=$1) as categories,
      (select count(*) from commerce_art_campaigns where tenant_id=$1) as campaigns`, [tenant.id])).rows[0];
    const knownCategories = (await client.query<{ slug: string }>("select slug from commerce_art_categories where tenant_id=$1", [tenant.id])).rows;
    const knownCampaigns = (await client.query<{ slug: string }>("select slug from commerce_art_campaigns where tenant_id=$1", [tenant.id])).rows;
    if (Number(limits.artworks) + pending.length > 5000 || Number(limits.categories) + collection.categories.filter(c => !knownCategories.some(existing => existing.slug === c.slug)).length > 200 || Number(limits.campaigns) + collection.campaigns.filter(c => !knownCampaigns.some(existing => existing.slug === c.slug)).length > 200)
      throw new Error("A coleção excede o limite de artes, categorias ou campanhas desta loja.");
    const categories = new Map<string, string>();
    for (const category of collection.categories) {
      const parentId = category.parent ? categories.get(category.parent) : null;
      if (category.parent && !parentId) throw new Error("A categoria principal não foi encontrada.");
      await client.query("insert into commerce_art_categories(tenant_id,name,slug,parent_id) values($1,$2,$3,$4) on conflict(tenant_id,slug) do nothing", [tenant.id, category.name, category.slug, parentId]);
      const saved = (await client.query("select id,parent_id,active from commerce_art_categories where tenant_id=$1 and slug=$2", [tenant.id, category.slug])).rows[0];
      if (!saved.active || saved.parent_id !== parentId) throw new Error(`Revise a categoria existente ${category.name}; sua configuração foi preservada.`);
      categories.set(category.slug, saved.id);
    }
    const campaigns = new Map<string, { id: string; created: boolean }>();
    for (const campaign of collection.campaigns) {
      const cover = uploads.find(u => u.art.key === campaign.cover)?.coverUrl ?? "";
      const inserted = await client.query("insert into commerce_art_campaigns(tenant_id,name,slug,description,cover_url) values($1,$2,$3,$4,$5) on conflict(tenant_id,slug) do nothing returning id", [tenant.id, campaign.name, campaign.slug, campaign.description, cover]);
      const id = inserted.rows[0]?.id ?? (await client.query("select id from commerce_art_campaigns where tenant_id=$1 and slug=$2", [tenant.id, campaign.slug])).rows[0].id;
      campaigns.set(campaign.slug, { id, created: Boolean(inserted.rowCount) });
    }
    const imported: Array<{ id: string; key: string; status: string }> = [];
    for (const { art, id, paths } of uploads) {
      const duplicate = await client.query("select id from commerce_library_artworks where tenant_id=$1 and (content_hash=$2 or file_name=$3)", [tenant.id, art.hash, art.fileName]);
      if (duplicate.rowCount) throw new Error("O acervo mudou durante a importação. Atualize e tente novamente; as artes existentes serão preservadas.");
      const status = input.publish && !art.reviewRequired ? "published" : "draft";
      const campaignIds = art.campaigns.map(slug => campaigns.get(slug)!.id);
      const licenseNote = [provenance, "reviewNote" in art ? art.reviewNote : ""].filter(Boolean).join(" ");
      libraryCommandSchema.parse({ action: "artwork.save", id, revision: 1, title: art.title, description: art.description, tags: art.tags, categoryId: categories.get(art.category), campaignIds, productIds: products.map(p => p.id), status, editable: true, licenseNote });
      await client.query(`insert into commerce_library_artworks(id,tenant_id,category_id,title,description,tags,search_text,status,storage_path,thumbnail_path,file_name,width,height,content_hash,license_note)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`, [id, tenant.id, categories.get(art.category), art.title, art.description, art.tags, librarySearch([art.title, art.description, ...art.tags].join(" ")), status, paths[0], paths[1], art.fileName, art.width, art.height, art.hash, licenseNote]);
      await client.query("insert into commerce_library_products(tenant_id,artwork_id,product_id) select $1,$2,unnest($3::uuid[])", [tenant.id, id, products.map(p => p.id)]);
      await client.query("insert into commerce_library_campaign_artworks(tenant_id,artwork_id,campaign_id) select $1,$2,unnest($3::uuid[])", [tenant.id, id, campaignIds]);
      imported.push({ id, key: art.key, status });
    }
    if (input.publish) {
      for (const campaign of collection.campaigns) {
        const saved = campaigns.get(campaign.slug)!;
        if (saved.created && imported.some(a => a.status === "published" && collection.artworks.find(source => source.key === a.key)!.campaigns.includes(campaign.slug)))
          await client.query("update commerce_art_campaigns set status='published',revision=revision+1 where tenant_id=$1 and id=$2 and cover_url<>''", [tenant.id, saved.id]);
      }
      await client.query("update commerce_stores set art_library_enabled=true,revision=revision+1,updated_at=now() where tenant_id=$1", [tenant.id]);
    }
    await client.query("insert into audit_logs(tenant_id,action,entity_type,entity_id,metadata) values($1,'commerce.library.collection.import','commerce_store',$1,$2)", [tenant.id, JSON.stringify({ ...summary, imported, rightsConfirmed: true, source: "local_admin_import" })]);
    commitAttempted = true;
    await client.query("commit"); transaction = false; committed = true;
    return { ...summary, applied: true, imported };
  } finally {
    if (transaction) await client.query("rollback").catch(() => {});
    if (!committed && !commitAttempted) {
      for (const path of privatePaths) await deleteArtworkObject(path);
      // Public covers are intentionally not deleted here: an uncertain commit
      // must never remove a cover that the database may already reference.
      if (publicPaths.length) console.warn("Campaign import left cover previews for administrative review.", { count: publicPaths.length });
    }
    if (commitAttempted && !committed) console.warn("Campaign import commit needs reconciliation. Files were preserved; run the read-only plan before retrying.", { collection: collection.id });
    if (locked) await client.query("select pg_advisory_unlock(hashtext('ground-shop-content-import'),hashtext($1))", [input.expectedTenantId]).catch(() => {});
    client.release();
  }
}

export { healthSafetyCollection as groundShopHealthSafetyCollection, worldFlagsCollection as groundShopWorldFlagsCollection };
