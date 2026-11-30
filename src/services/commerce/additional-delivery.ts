import { z } from "zod";
import { getPool } from "@/lib/db/client";
import { commerceTransaction, type CommerceOrder } from "@/repositories/commerce";
import { getAdditionalDelivery } from "@/repositories/commerce-additional-delivery";
import { authorizedCommerceOrder } from "./order-artworks";
import { additionalDeliverySchema, assertAdditionalDeliveryAllowed } from "@/domain/commerce/additional-delivery";
import { CommerceError } from "@/domain/commerce/commerce";
import { carrierSnapshotSchema } from "@/domain/commerce/order-shipping";
import { sortShippingOptions, type StoreShippingOption } from "@/domain/commerce/shipping-options";
import { estimatePackagingWithClient } from "@/repositories/packaging";
import { commerceShippingConnection, commerceShippingRequest } from "./shipping-client";
import type { PoolClient } from "pg";
import { addressSchema } from "@/domain/commerce/schemas";
import { filterMelhorEnvioServices } from "@/domain/shipping/melhor-envio-services";
type Input = z.infer<typeof additionalDeliverySchema>;
async function unlockedShipping(client: Pick<PoolClient, "query">, order: CommerceOrder) {
  const shipment = await client.query("select id from commerce_order_shipments where tenant_id=$1 and order_id=$2", [order.tenant_id, order.id]);
  if (shipment.rowCount) throw new CommerceError("A preparação da etiqueta já começou. Não altere o contrato ou o endereço deste envio.", 409);
}
export async function additionalDeliveryState(tenantId: string, orderId: string) {
  const order = await authorizedCommerceOrder(tenantId, orderId, null), adjustment = await getAdditionalDelivery(tenantId, orderId);
  const carrier = (await getPool().query("select exists(select 1 from integration_connections where tenant_id=$1 and provider='melhor_envio' and status<>'disabled' and credentials_encrypted is not null) as available", [tenantId])).rows[0]?.available;
  let blockedReason: string | null = null;
  try { assertAdditionalDeliveryAllowed(order); await unlockedShipping(getPool(), order); } catch (error) { blockedReason = error instanceof Error ? error.message : "Pedido indisponível para incluir frete."; }
  if (adjustment) blockedReason = "O frete adicional já foi registrado. Use o fluxo de etiqueta abaixo; não crie uma segunda cobrança.";
  if (!carrier && !blockedReason) blockedReason = "Configure a integração Melhor Envio para cotar e preparar este envio.";
  const address = addressSchema.strip().safeParse(adjustment?.address ?? order.snapshot.address ?? (order.snapshot.billing ? { ...order.snapshot.billing, attention: "" } : null));
  return { adjustment, available: Boolean(carrier) && !blockedReason, blockedReason,
    address: address.success ? address.data : null };
}
export async function performAdditionalDelivery(tenantId: string, orderId: string, actorId: string, input: Input) {
  const order = await authorizedCommerceOrder(tenantId, orderId, null);
  assertAdditionalDeliveryAllowed(order);
  if (input.action === "quote") {
    await unlockedShipping(getPool(), order);
    if (await getAdditionalDelivery(tenantId, orderId)) throw new CommerceError("O frete adicional já foi registrado.", 409);
    const connection = await commerceShippingConnection(tenantId);
    const origin = (await getPool().query("select postal_code from tenants where id=$1 and status='active'", [tenantId])).rows[0]?.postal_code?.replace(/\D/g, "");
    const items = order.snapshot.lines.map(line => ({ productVariantId: order.snapshot.products.find(p => p.id === line.productId)?.variantId ?? "", quantity: line.quantity }));
    const box = await estimatePackagingWithClient(getPool(), tenantId, { items });
    if (!box || !Number.isInteger(box.boxesNeeded) || box.boxesNeeded < 1 || box.boxesNeeded > 50) throw new CommerceError("Cadastre medidas, pesos e uma embalagem compatível para o pedido.", 409);
    const count = box.boxesNeeded;
    const carrier = carrierSnapshotSchema.parse({ originPostalCode: origin, destinationPostalCode: input.address.postalCode, insuranceValueCents: order.subtotal_cents,
      volumes: Array.from({ length: count }, (_, index) => ({ width: box.box.widthCm, height: box.box.heightCm, length: box.box.lengthCm, weight: box.grossWeightPerBoxKg, insurance: (Math.floor(order.subtotal_cents / count) + (index < order.subtotal_cents % count ? 1 : 0)) / 100 })) });
    const quoted = await commerceShippingRequest<unknown>(tenantId, "/me/shipment/calculate", "POST", { from: { postal_code: origin }, to: { postal_code: input.address.postalCode }, volumes: carrier.volumes,
      options: { receipt: false, own_hand: false }, ...(connection.settings.services?.length ? { services: connection.settings.services.join(",") } : {}) });
    const response = filterMelhorEnvioServices(quoted, connection.settings.services);
    const options: StoreShippingOption[] = sortShippingOptions((Array.isArray(response) ? response : []).flatMap(row => {
      if (!row || row.error || !/^[1-9]\d*$/.test(String(row.id))) return [];
      const price = row.custom_price ?? row.price;
      if ((typeof price !== "number" && typeof price !== "string") || String(price).trim() === "") return [];
      const priceCents = Math.round(Number(price) * 100);
      if (!Number.isSafeInteger(priceCents) || priceCents < 0 || priceCents > 100000000) return [];
      const days = Number(row.custom_delivery_time ?? row.delivery_time);
      return [{ id: `melhor_envio:${row.id}`, name: `${String(row.company?.name ?? "Melhor Envio").slice(0, 100)} - ${String(row.name ?? "Entrega").slice(0, 100)}`, priceCents,
        transitDays: Number.isInteger(days) && days >= 0 && days <= 365 ? days : null, carrierSnapshot: carrier, insuranceValueCents: order.subtotal_cents }];
    }));
    if (!options.length) throw new CommerceError("Nenhum serviço disponível para esse endereço e embalagem.", 409);
    const quote = (await getPool().query("insert into commerce_order_delivery_quotes(tenant_id,order_id,address,options,adjustment_version) values($1,$2,$3,$4,0) returning id", [tenantId, orderId, JSON.stringify(input.address), JSON.stringify(options)])).rows[0];
    console.info("Commerce additional delivery quoted.", { tenantId, orderId, actorId, quoteId: quote.id, optionCount: options.length });
    return { quoteId: quote.id, options: options.map(({ id, name, priceCents, transitDays }) => ({ id, name, priceCents, transitDays })) };
  }
  return commerceTransaction(async client => {
    const locked = (await client.query<CommerceOrder>("select * from commerce_orders where tenant_id=$1 and id=$2 for update", [tenantId, orderId])).rows[0];
    if (!locked) throw new CommerceError("Pedido não encontrado.", 404);
    assertAdditionalDeliveryAllowed(locked);
    const current = await getAdditionalDelivery(tenantId, orderId, client);
    if (input.action === "confirm_received") {
      if (!current || current.version !== input.version || current.payment_status !== "pending") throw new CommerceError("A cobrança mudou ou já foi confirmada. Atualize o pedido.", 409);
      await client.query("update commerce_order_delivery_adjustments set payment_status='paid',paid_by=$3::uuid,paid_at=now(),version=version+1,updated_at=now() where tenant_id=$1 and order_id=$2", [tenantId, orderId, actorId]);
    } else {
      await unlockedShipping(client, locked);
      if (current) throw new CommerceError("Já existe um frete adicional. Nenhuma nova cobrança foi registrada.", 409);
      const quote = (await client.query("select * from commerce_order_delivery_quotes where tenant_id=$1 and order_id=$2 and id=$3 and expires_at>now() and adjustment_version=0 for update", [tenantId, orderId, input.quoteId])).rows[0];
      if (!quote) throw new CommerceError("A cotação expirou ou não pertence a este pedido. Calcule novamente.", 409);
      const option = (quote.options as StoreShippingOption[]).find(option => option.id === input.serviceId);
      if (!option) throw new CommerceError("Escolha um serviço desta cotação.", 400);
      if (input.payer === "customer" && (input.amountCents <= 0 || input.instructions.length < 10)) throw new CommerceError("Informe o valor a repassar e como o cliente deve pagá-lo.", 400);
      if (input.payer === "store" && input.amountCents !== 0) throw new CommerceError("Quando a loja assume o custo, o valor cobrado do cliente deve ser zero.", 400);
      await client.query(`insert into commerce_order_delivery_adjustments(tenant_id,order_id,address,shipping_option,payer,amount_cents,payment_status,payment_instructions,note,created_by)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::uuid)`, [tenantId, orderId, JSON.stringify(quote.address), JSON.stringify(option), input.payer, input.amountCents, input.payer === "store" ? "not_required" : "pending", input.payer === "customer" ? input.instructions : "", input.note, actorId]);
    }
    const deliveryReady = input.action === "confirm_received" || input.payer === "store";
    // Resume completed pickup flows without resetting fiscal IDs or uncertain attempts.
    const resumed = deliveryReady ? await client.query(`update commerce_olist_orders set status='pending',next_attempt_at=now(),updated_at=now()
      where tenant_id=$1 and order_id=$2 and status in ('done','waiting') and attempt_stage is null and error_code is null
        and not exists(select 1 from commerce_olist_leases where lock_key=$3 and expires_at>now())
      returning order_id`, [tenantId, orderId, `commerce-olist:${tenantId}:${orderId}`]) : null;
    await client.query("update commerce_orders set updated_at=now() where tenant_id=$1 and id=$2", [tenantId, orderId]);
    await client.query("insert into commerce_order_events(tenant_id,order_id,type,metadata) values($1,$2,$3,$4)", [tenantId, orderId, input.action === "confirm_received" ? "delivery.payment_confirmed" : "delivery.added", JSON.stringify({ actorId, note: input.note, ...(input.action === "apply" ? { payer: input.payer, amountCents: input.amountCents, serviceId: input.serviceId } : { amountCents: current!.amount_cents }) })]);
    console.info("Commerce additional delivery saved.", { tenantId, orderId, actorId, action: input.action });
    return { saved: true, olistQueued: Boolean(resumed?.rowCount) };
  });
}
