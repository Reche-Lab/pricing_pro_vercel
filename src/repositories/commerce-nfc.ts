import { createHash, randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { getPool } from "@/lib/db/client";
import { CommerceError } from "@/domain/commerce/commerce";
import { commerceStoreUrl } from "@/domain/commerce/domains";
import { NFC_CODE, NFC_FREE_PROJECTS, NFC_TEST_DAYS, newNfcDocument, nfcChoiceSchema, nfcCustomerAllowed, nfcDocumentSchema, nfcHttpsUrl, publishedNfcDocument, type NfcDocument, type NfcProject, type nfcProjectMutation } from "@/domain/commerce/nfc";
import { commerceTransaction, type BuyerSession, type CommerceProduct, type CommerceStore } from "./commerce";
import type { CartLine } from "@/domain/commerce/schemas";
import type { z } from "zod";

type Row = { id: string; customer_id: string; code: string; public_url: string; version: number; draft: NfcDocument; published: NfcDocument | null; draft_hash: string; published_hash: string | null; published_at: Date | null; updated_at: Date; activation_order_id: string | null; test_expires_at: Date | null; license_valid: boolean };
const digest = (value: NfcDocument) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const validLicense = `exists(select 1 from commerce_orders nfc_order where nfc_order.tenant_id=commerce_nfc_projects.tenant_id and nfc_order.id=commerce_nfc_projects.activation_order_id
    and nfc_order.customer_id=commerce_nfc_projects.customer_id and nfc_order.payment_status='paid' and nfc_order.cancelled_at is null
    and coalesce(nfc_order.payment_environment,'production')<>'test')`;
const projection = `id,customer_id,code,public_url,version,draft,published,draft_hash,published_hash,published_at,updated_at,activation_order_id,test_expires_at,${validLicense} as license_valid`;
function view(row: Row, store: CommerceStore): NfcProject {
  const status = row.license_valid ? "active" : row.activation_order_id ? "suspended" : store.settings.nfcTestMode && row.test_expires_at ? row.test_expires_at.getTime() > Date.now() ? "test" : "test_expired" : "pending_purchase";
  return { id: row.id, code: row.code, url: row.public_url, version: row.version, draft: row.draft, published: row.published, hasChanges: row.draft_hash !== row.published_hash, publishedAt: row.published_at?.toISOString() ?? null, updatedAt: row.updated_at.toISOString(), activation: { status, testExpiresAt: row.test_expires_at?.toISOString() ?? null } };
}
export function assertNfcEnabled(store: CommerceStore) { if (!store.settings.nfcEnabled) throw new CommerceError("Meu NFC não está disponível nesta loja.", 404); }
async function owner(store: CommerceStore, session: BuyerSession, client: Pick<PoolClient, "query"> = getPool()) {
  assertNfcEnabled(store);
  if (!session.customer_id || session.tenant_id !== store.tenant_id) throw new CommerceError("Entre na sua conta para acessar suas páginas NFC.", 401);
  if (store.settings.nfcTestMode) {
    const customer = (await client.query<{ email: string }>("select email from commerce_customers where tenant_id=$1 and id=$2", [store.tenant_id, session.customer_id])).rows[0];
    if (!nfcCustomerAllowed(store.settings, customer?.email)) throw new CommerceError("Meu NFC está em teste restrito. Este e-mail não foi autorizado pela loja.", 403);
  }
  return session.customer_id;
}
export async function assertNfcCustomer(store: CommerceStore, session: BuyerSession) { await owner(store, session); }

// The database keeps allocation atomic and private, including when requested by a public scan.
async function claimPurchase(client: PoolClient, store: CommerceStore, row: Row, matchingOnly: boolean) {
  if (row.license_valid) return row;
  await client.query("select commerce_claim_nfc_page($1,$2,$3,$4)", [store.tenant_id, row.code, row.customer_id, matchingOnly]);
  return (await client.query<Row>(`select ${projection} from commerce_nfc_projects where tenant_id=$1 and id=$2`, [store.tenant_id, row.id])).rows[0];
}
async function claimSelectedPurchase(store: CommerceStore, row: Row) {
  if (row.license_valid || !row.published) return row;
  return commerceTransaction(async client => {
    const locked = (await client.query<Row>(`select ${projection} from commerce_nfc_projects where tenant_id=$1 and id=$2 for update`, [store.tenant_id, row.id])).rows[0];
    return locked?.published ? claimPurchase(client, store, locked, true) : locked ?? row;
  });
}
export async function listNfcProjects(store: CommerceStore, session: BuyerSession) {
  const customer = await owner(store, session);
  const rows = (await getPool().query<Row>(`select ${projection} from commerce_nfc_projects where tenant_id=$1 and customer_id=$2 order by updated_at desc limit 20`, [store.tenant_id, customer])).rows;
  const projects = []; for (const row of rows) projects.push(view(await claimSelectedPurchase(store, row), store));
  return projects;
}
export async function createNfcProject(store: CommerceStore, session: BuyerSession, template: NfcDocument["template"]) {
  const customer = await owner(store, session), draft = newNfcDocument(template);
  return commerceTransaction(async client => {
    const locked = (await client.query<{ settings: CommerceStore["settings"] }>("select settings from commerce_stores where tenant_id=$1 and enabled and status='published' for update", [store.tenant_id])).rows[0];
    if (!locked?.settings.nfcEnabled) throw new CommerceError("Meu NFC não está disponível nesta loja.", 404);
    await owner({ ...store, settings: locked.settings }, session, client);
    const count = (await client.query<{ own: number; total: number; free: number }>("select count(*) filter(where customer_id=$2)::int as own,count(*)::int as total,count(*) filter(where customer_id=$2 and activation_order_id is null)::int as free from commerce_nfc_projects where tenant_id=$1", [store.tenant_id, customer])).rows[0];
    if (count.own >= 20 || count.total >= 5000) throw new CommerceError("O limite de páginas foi atingido. Fale com a loja.", 409);
    if (count.free >= NFC_FREE_PROJECTS) throw new CommerceError("Você pode manter até três projetos sem ativação. Use uma compra NFC paga para ativar uma página antes de criar outra.", 409);
    for (let attempt = 0; attempt < 3; attempt++) {
      const code = randomBytes(12).toString("base64url"), url = `${commerceStoreUrl(store.slug)}/n/${code}`;
      if (!nfcHttpsUrl.safeParse(url).success) throw new CommerceError("Configure um endereço HTTPS público para publicar páginas NFC.", 503);
      const result = await client.query<Row>(`insert into commerce_nfc_projects(tenant_id,customer_id,code,public_url,draft,draft_hash) values($1,$2,$3,$4,$5,$6) on conflict(code) do nothing returning ${projection}`, [store.tenant_id, customer, code, url, JSON.stringify(draft), digest(draft)]);
      if (result.rows[0]) return view(result.rows[0], store);
    }
    throw new CommerceError("Não foi possível reservar o endereço. Tente novamente.", 503);
  });
}
async function lockProject(client: PoolClient, store: CommerceStore, session: BuyerSession, id: string, version: number) {
  const customer = await owner(store, session, client);
  const row = (await client.query<Row>(`select ${projection} from commerce_nfc_projects where tenant_id=$1 and customer_id=$2 and id=$3 for update`, [store.tenant_id, customer, id])).rows[0];
  if (!row) throw new CommerceError("Página não encontrada nesta conta.", 404);
  if (row.version !== version) throw new CommerceError("Esta página foi alterada em outra aba. Atualize antes de salvar.", 409);
  return row;
}
async function pruneImages(client: PoolClient, tenant: string, row: Row) {
  await client.query("delete from commerce_nfc_images where tenant_id=$1 and project_id=$2 and id<>all($3::uuid[])", [tenant, row.id, [row.draft.imageId, row.published?.imageId].filter(Boolean)]);
}
export async function mutateNfcProject(store: CommerceStore, session: BuyerSession, id: string, input: z.infer<typeof nfcProjectMutation>) {
  return commerceTransaction(async client => {
    const row = await lockProject(client, store, session, id, input.version);
    if (input.action === "save") {
      if (input.draft.imageId && !(await client.query("select id from commerce_nfc_images where tenant_id=$1 and project_id=$2 and id=$3", [store.tenant_id, id, input.draft.imageId])).rowCount) throw new CommerceError("A imagem não pertence a esta página.", 403);
      row.draft = nfcDocumentSchema.parse(input.draft); row.draft_hash = digest(row.draft);
    } else if (input.action === "publish") { row.published = publishedNfcDocument(row.draft); row.published_hash = row.draft_hash; }
    else { row.published = null; row.published_hash = null; }
    let updated = (await client.query<Row>(`update commerce_nfc_projects set draft=$4,published=$5,draft_hash=$6,published_hash=$7,version=version+1,published_at=case when $8::text='unpublish' then null when $8::text='publish' then now() else published_at end,
      test_expires_at=case when $8::text='publish' and $9::boolean then coalesce(test_expires_at,now()+make_interval(days=>$10::int)) else test_expires_at end,
      updated_at=now() where tenant_id=$1 and customer_id=$2 and id=$3 returning ${projection}`, [store.tenant_id, session.customer_id, id, JSON.stringify(row.draft), row.published ? JSON.stringify(row.published) : null, row.draft_hash, row.published_hash, input.action, Boolean(store.settings.nfcTestMode), NFC_TEST_DAYS])).rows[0];
    if (input.action === "publish" && !store.settings.nfcTestMode) updated = await claimPurchase(client, store, updated, false);
    await pruneImages(client, store.tenant_id, updated);
    console.info("Commerce NFC project updated.", { tenantId: store.tenant_id, projectId: id, action: input.action, version: updated.version });
    return view(updated, store);
  });
}
export async function saveNfcImage(store: CommerceStore, session: BuyerSession, id: string, version: number, bytes: Buffer) {
  if (bytes.length > 262144) throw new CommerceError("A imagem ficou muito grande. Escolha uma imagem mais simples.");
  return commerceTransaction(async client => {
    const row = await lockProject(client, store, session, id, version);
    const image = (await client.query<{ id: string }>("insert into commerce_nfc_images(tenant_id,project_id,bytes) values($1,$2,$3) returning id", [store.tenant_id, id, bytes])).rows[0];
    row.draft.imageId = image.id;
    const updated = (await client.query<Row>(`update commerce_nfc_projects set draft=$4,draft_hash=$5,version=version+1,updated_at=now() where tenant_id=$1 and customer_id=$2 and id=$3 returning ${projection}`, [store.tenant_id, session.customer_id, id, JSON.stringify(row.draft), digest(row.draft)])).rows[0];
    await pruneImages(client, store.tenant_id, updated); return view(updated, store);
  });
}
export async function publicNfcProject(store: CommerceStore, code: string) {
  assertNfcEnabled(store); if (!NFC_CODE.test(code) || store.status !== "published") return null;
  await getPool().query("select commerce_claim_nfc_page($1,$2,null,true)", [store.tenant_id, code]);
  const row = (await getPool().query<{ code: string; public_url: string; published: NfcDocument; test_expires_at: Date | null }>(`
    select commerce_nfc_projects.code,public_url,published,case when ${validLicense} then null else test_expires_at end as test_expires_at
    from commerce_nfc_projects join commerce_stores s on s.tenant_id=commerce_nfc_projects.tenant_id
    where commerce_nfc_projects.tenant_id=$1 and code=$2 and published is not null
      and s.enabled and s.status='published' and s.settings->>'nfcEnabled'='true'
      and (${validLicense} or activation_order_id is null and s.settings->>'nfcTestMode'='true' and test_expires_at>now()
        and exists(select 1 from commerce_customers c where c.tenant_id=commerce_nfc_projects.tenant_id and c.id=commerce_nfc_projects.customer_id
          and exists(select 1 from jsonb_array_elements_text(coalesce(s.settings->'nfcTestEmails','[]'::jsonb)) allowed(email) where lower(allowed.email)=lower(c.email::text))))`, [store.tenant_id, code])).rows[0];
  return row ? { code: row.code, url: row.public_url, document: publishedNfcDocument(row.published), ...(row.test_expires_at ? { testExpiresAt: row.test_expires_at.toISOString() } : {}) } : null;
}
export async function readNfcImage(store: CommerceStore, selector: { code: string } | { id: string; session: BuyerSession }) {
  assertNfcEnabled(store);
  if ("code" in selector) {
    if (!await publicNfcProject(store, selector.code)) return null;
    return (await getPool().query<{ bytes: Buffer }>("select i.bytes from commerce_nfc_images i join commerce_nfc_projects p on p.tenant_id=i.tenant_id and p.id=i.project_id where p.tenant_id=$1 and p.code=$2 and p.published->>'imageId'=i.id::text", [store.tenant_id, selector.code])).rows[0]?.bytes ?? null;
  }
  const customer = await owner(store, selector.session);
  return (await getPool().query<{ bytes: Buffer }>("select i.bytes from commerce_nfc_images i join commerce_nfc_projects p on p.tenant_id=i.tenant_id and p.id=i.project_id where p.tenant_id=$1 and p.customer_id=$2 and i.id=$3", [store.tenant_id, customer, selector.id])).rows[0]?.bytes ?? null;
}
export async function validateNfcCart(client: PoolClient, store: CommerceStore, session: BuyerSession, lines: CartLine[], products: CommerceProduct[]) {
  for (const line of lines) {
    const product = products.find(product => product.id === line.productId);
    if (!product?.nfcEnabled) { if (line.nfc) throw new CommerceError("Este produto não possui NFC."); continue; }
    if (!store.settings.nfcEnabled) throw new CommerceError("A configuração NFC deste produto está indisponível. Fale com a loja.", 409);
    if (store.settings.nfcTestMode) await owner(store, session, client);
    const parsed = nfcChoiceSchema.safeParse(line.nfc ?? { mode: "home" });
    if (!parsed.success) throw new CommerceError("Confira a opção NFC e informe um link HTTPS válido.");
    line.nfc = parsed.data;
    if (line.nfc.mode === "team" && line.nfc.source === "page") {
      if (!session.customer_id) throw new CommerceError("Entre na sua conta para selecionar uma página NFC.", 401);
      const page = (await client.query<{ public_url: string }>("select public_url from commerce_nfc_projects where tenant_id=$1 and customer_id=$2 and id=$3 and published is not null for share", [store.tenant_id, session.customer_id, line.nfc.projectId])).rows[0];
      if (!page) throw new CommerceError("Selecione uma página publicada da sua conta nesta loja.", 409);
      if (line.nfc.url && line.nfc.url !== page.public_url) throw new CommerceError("O endereço da página mudou. Selecione-a novamente.", 409);
      line.nfc = { ...line.nfc, url: page.public_url };
    }
  }
}
