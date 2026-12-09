import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { CommerceError } from "@/domain/commerce/commerce";
import { commerceOlistSettingsSchema, type CommerceOlistJob } from "@/domain/commerce/olist";
import { effectiveDeliveryOrder } from "@/domain/commerce/additional-delivery";
import { commerceTransaction, type CommerceOrder } from "@/repositories/commerce";
import { getAdditionalDelivery } from "@/repositories/commerce-additional-delivery";
import { estimatePackagingWithClient } from "@/repositories/packaging";
import { acquireCommerceOlistLease } from "./olist-lease";

export async function requestCommerceOlistEarlyInvoice(tenantId: string, orderId: string, actorId: string, note: string) {
  const reason = note.trim();
  if (reason.length < 5 || reason.length > 500) throw new CommerceError("Informe o motivo da emissão antecipada (5 a 500 caracteres).");
  const result = await commerceTransaction(async client => {
    // The worker uses this lease too: never change fiscal intent mid-operation.
    const lock = `commerce-olist:${tenantId}:${orderId}`, token = randomUUID();
    if (!await acquireCommerceOlistLease(client, lock, token)) throw new CommerceError("O Olist está processando este pedido. Aguarde e consulte novamente antes de antecipar a nota.", 409);
    const requested = await recordEarlyInvoice(client, tenantId, orderId, actorId, reason);
    await client.query("delete from commerce_olist_leases where lock_key=$1 and token=$2", [lock, token]);
    return { requested };
  });
  if (result.requested) console.info("Commerce Olist early invoice requested.", { tenantId, orderId, actorId, productionCompleted: false });
  return result;
}

async function recordEarlyInvoice(client: PoolClient, tenantId: string, orderId: string, actorId: string, reason: string) {
  const original = (await client.query<CommerceOrder>("select * from commerce_orders where tenant_id=$1 and id=$2 and deleted_at is null for update", [tenantId, orderId])).rows[0];
  if (!original) throw new CommerceError("Pedido não encontrado.", 404);
  if (original.cancelled_at || original.payment_status !== "paid" || original.payment_environment !== "production")
    throw new CommerceError("A emissão exige um pedido ativo e pagamento de produção confirmado.", 409);
  const settings = commerceOlistSettingsSchema.parse((await client.query("select settings from commerce_olist_settings where tenant_id=$1 for share", [tenantId])).rows[0]?.settings ?? {});
  if (!settings.enabled || !settings.autoInvoice) throw new CommerceError("Habilite a emissão fiscal em Loja online > Olist antes de antecipar a NF-e.", 409);
  const job = (await client.query<CommerceOlistJob>("select * from commerce_olist_orders where tenant_id=$1 and order_id=$2 for update", [tenantId, orderId])).rows[0];
  if (job?.status === "stopped") throw new CommerceError("A integração deste pedido foi interrompida. Confira a situação antes de emitir a nota.", 409);
  if (job?.early_invoice_requested_at || job?.invoice_id || job?.production_completed_at) return false;
  const order = effectiveDeliveryOrder(original, await getAdditionalDelivery(tenantId, orderId, client));
  let packaging = job?.package_snapshot ?? null;
  if (order.snapshot.delivery !== "pickup" && !packaging) {
    const items = order.snapshot.items.map(item => {
      const product = order.snapshot.products.find(product => product.id === item.productId);
      if (!product) throw new CommerceError("Confira os produtos deste pedido antes de emitir a nota.", 409);
      return { productVariantId: product.variantId, quantity: item.quantity };
    });
    try { packaging = await estimatePackagingWithClient(client, tenantId, { items }); }
    catch (error) {
      if (error instanceof Error && /Product|dimensions|weight|packag/i.test(error.message)) throw new CommerceError("Confira peso e dimensões dos produtos e cadastre uma caixa compatível em Embalagens antes de faturar.", 409);
      throw error;
    }
    if (!packaging) throw new CommerceError("Cadastre peso, dimensões e uma caixa compatível antes de faturar o envio.", 409);
  }
  await client.query(`insert into commerce_olist_orders(tenant_id,order_id,early_invoice_requested_at,early_invoice_requested_by,early_invoice_note,package_snapshot)
    values($1,$2,now(),$3::uuid,$4,$5::jsonb)
    on conflict(tenant_id,order_id) do update set early_invoice_requested_at=excluded.early_invoice_requested_at,
      early_invoice_requested_by=excluded.early_invoice_requested_by,early_invoice_note=excluded.early_invoice_note,
      package_snapshot=coalesce(commerce_olist_orders.package_snapshot,excluded.package_snapshot),
      status=case when commerce_olist_orders.status in ('blocked','review','stopped','processing') then commerce_olist_orders.status else 'pending' end,
      next_attempt_at=now(),updated_at=now()`, [tenantId, orderId, actorId, reason, JSON.stringify(packaging)]);
  await client.query("insert into commerce_order_events(tenant_id,order_id,type,metadata) values($1,$2,'olist.invoice_early_requested',$3::jsonb)", [tenantId, orderId, JSON.stringify({ actor: actorId, note: reason, productionCompleted: false })]);
  return true;
}
