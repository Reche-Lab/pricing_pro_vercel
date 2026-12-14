import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { withTenantContext } from "@/lib/db/client";
import {
  studioAssetIds,
  studioDocumentSchema,
  type StudioDocument,
  type StudioProject,
  type StudioProduct,
} from "@/domain/artwork/creation-studio";
import {
  resolvePrintGeometry,
  resolvePrintMargins,
} from "@/domain/artwork/geometry";
import { listProductsAdmin } from "./products";
import { commerceArtworkOptionsSchema } from "@/domain/commerce/artwork-options";
import {
  downloadArtworkObject,
  encodeDataUrl,
} from "@/services/storage/artwork-storage";

export class StudioError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export type StudioAsset = {
  id: string;
  file_name: string;
  mime_type: string;
  file_size: number;
  width: number;
  height: number;
  storage_path: string | null;
  data_url: string | null;
};
export async function studioProducts(
  userId: string,
  tenantId: string,
): Promise<StudioProduct[]> {
  const rows = await listProductsAdmin(userId, tenantId);
  const models = await withTenantContext(
    userId,
    tenantId,
    async (client) =>
      (
        await client.query<{
          variant_id: string;
          options: unknown;
        }>(
          `select variant_id, snapshot->'artworkOptions' as options from commerce_products where tenant_id=$1`,
          [tenantId],
        )
      ).rows,
  );
  return rows.flatMap((row) => {
    const geometry = resolvePrintGeometry(row);
    const parsedOptions = commerceArtworkOptionsSchema.safeParse(
      models.find((m) => m.variant_id === row.variant_id)?.options,
    );
    const options = parsedOptions.success ? parsedOptions.data : null;
    return geometry && row.product_active && row.variant_active
      ? [
          {
            id: row.variant_id,
            name: `${row.product_name} · ${row.variant_name}`,
            geometry,
            margins: resolvePrintMargins(row),
            mockup: options?.mockup,
            doubleSided: options?.doubleSided,
            rimColor: options?.rimColor,
          },
        ]
      : [];
  });
}
export async function listStudioProjects(userId: string, tenantId: string) {
  return withTenantContext(
    userId,
    tenantId,
    async (client) =>
      (
        await client.query<StudioProject>(
          `select p.id,p.name,p.variant_id as "variantId",p.recipe,p.retouched_asset_id as "retouchedAssetId",p.revision,p.updated_at,u.name as author from studio_projects p left join app_users u on u.id=p.updated_by where p.tenant_id=$1 order by p.updated_at desc limit 100`,
          [tenantId],
        )
      ).rows,
  );
}
async function validateDocument(
  client: PoolClient,
  tenantId: string,
  raw: StudioDocument,
) {
  const document = studioDocumentSchema.parse(raw);
  const variant = await client.query(
    `select v.id from product_variants v join products p on p.id=v.product_id and p.tenant_id=v.tenant_id where v.tenant_id=$1 and v.id=$2 and v.active and p.active`,
    [tenantId, document.variantId],
  );
  if (!variant.rowCount)
    throw new StudioError(
      "O produto não está disponível. Escolha outro produto.",
    );
  const ids = studioAssetIds(document);
  const assets = await client.query<StudioAsset>(
    `select * from studio_assets where tenant_id=$1 and id=any($2::uuid[])`,
    [tenantId, ids],
  );
  if (assets.rowCount !== ids.length)
    throw new StudioError(
      "Uma imagem do projeto não está disponível nesta empresa.",
    );
  const background = document.recipe.backgroundImage;
  if (background) {
    const asset = assets.rows.find((a) =>
      background.asset.dataUrl.endsWith(a.id),
    )!;
    background.asset = {
      dataUrl: `/api/studio/assets/${asset.id}`,
      fileName: asset.file_name,
      width: asset.width,
      height: asset.height,
    };
  }
  return document;
}
export async function saveStudioProject(
  userId: string,
  tenantId: string,
  id: string,
  revision: number,
  raw: StudioDocument,
) {
  return withTenantContext(userId, tenantId, async (client) => {
    // Serialize creation and optimistic revisions, including concurrent first saves.
    await client.query(`select pg_advisory_xact_lock(hashtextextended($1,0))`, [
      `studio:${tenantId}`,
    ]);
    const document = await validateDocument(client, tenantId, raw);
    const current = await client.query<{ revision: number }>(
      `select revision from studio_projects where tenant_id=$1 and id=$2 for update`,
      [tenantId, id],
    );
    if ((current.rows[0]?.revision ?? 0) !== revision)
      throw new StudioError(
        "Este projeto foi alterado em outra aba. Abra a versão salva ou salve sua edição como um novo projeto.",
        409,
      );
    if (!revision) {
      const count = await client.query<{ count: string }>(
        `select count(*) from studio_projects where tenant_id=$1`,
        [tenantId],
      );
      if (Number(count.rows[0].count) >= 100)
        throw new StudioError("O limite de 100 projetos foi atingido.");
      await client.query(
        `insert into studio_projects(id,tenant_id,name,variant_id,recipe,retouched_asset_id,created_by,updated_by) values($1,$2,$3,$4,$5,$6,$7,$7)`,
        [
          id,
          tenantId,
          document.name,
          document.variantId,
          document.recipe,
          document.retouchedAssetId,
          userId,
        ],
      );
    } else
      await client.query(
        `update studio_projects set name=$3,variant_id=$4,recipe=$5,retouched_asset_id=$6,updated_by=$7,revision=revision+1,updated_at=now() where tenant_id=$1 and id=$2`,
        [
          tenantId,
          id,
          document.name,
          document.variantId,
          document.recipe,
          document.retouchedAssetId,
          userId,
        ],
      );
    await client.query(
      `insert into studio_project_versions(tenant_id,project_id,revision,document,created_by) values($1,$2,$3,$4,$5)`,
      [tenantId, id, revision + 1, document, userId],
    );
    await client.query(
      `delete from studio_project_versions where tenant_id=$1 and project_id=$2 and revision <= $3`,
      [tenantId, id, revision - 9],
    );
    await client.query(
      `insert into audit_logs(tenant_id,actor_user_id,action,entity_type,entity_id,metadata) values($1,$2,'studio.project.save','studio_project',$3,$4)`,
      [tenantId, userId, id, { revision: revision + 1 }],
    );
    return { id, revision: revision + 1, document };
  });
}
export async function studioVersions(
  userId: string,
  tenantId: string,
  projectId: string,
) {
  return withTenantContext(
    userId,
    tenantId,
    async (client) =>
      (
        await client.query(
          `select v.revision,v.document,v.created_at,u.name as author from studio_project_versions v left join app_users u on u.id=v.created_by where v.tenant_id=$1 and v.project_id=$2 order by v.revision desc limit 10`,
          [tenantId, projectId],
        )
      ).rows,
  );
}
export async function insertStudioAsset(
  userId: string,
  tenantId: string,
  asset: Omit<StudioAsset, "id">,
  id = randomUUID(),
) {
  return withTenantContext(userId, tenantId, async (client) => {
    await client.query(`select pg_advisory_xact_lock(hashtextextended($1,0))`, [
      `studio:${tenantId}`,
    ]);
    const quota = await client.query<{ bytes: string }>(
      `select coalesce(sum(file_size),0) as bytes from studio_assets where tenant_id=$1`,
      [tenantId],
    );
    if (Number(quota.rows[0].bytes) + asset.file_size > 300 * 1024 * 1024)
      throw new StudioError(
        "O espaço de imagens do estúdio está cheio. Solicite a revisão do armazenamento.",
      );
    await client.query(
      `insert into studio_assets(id,tenant_id,created_by,file_name,mime_type,file_size,width,height,storage_path,data_url) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        id,
        tenantId,
        userId,
        asset.file_name,
        asset.mime_type,
        asset.file_size,
        asset.width,
        asset.height,
        asset.storage_path,
        asset.data_url,
      ],
    );
    return {
      id,
      dataUrl: `/api/studio/assets/${id}`,
      fileName: asset.file_name,
      width: asset.width,
      height: asset.height,
    };
  });
}
export async function getStudioAsset(
  userId: string,
  tenantId: string,
  id: string,
) {
  const asset = await withTenantContext(
    userId,
    tenantId,
    async (client) =>
      (
        await client.query<StudioAsset>(
          `select * from studio_assets where tenant_id=$1 and id=$2`,
          [tenantId, id],
        )
      ).rows[0],
  );
  if (!asset) throw new StudioError("Imagem não encontrada.", 404);
  if (!asset.data_url && asset.storage_path) {
    const file = await downloadArtworkObject(asset.storage_path);
    if (!file)
      throw new StudioError(
        "O armazenamento de imagens não está disponível.",
        503,
      );
    asset.data_url = encodeDataUrl(file.contentType, file.bytes);
  }
  return asset;
}
