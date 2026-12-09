import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { ArrowLeft, ChevronDown, History, Images, Package, ReceiptText, UserRound } from "lucide-react";
import { getPool } from "@/lib/db/client";
import { requireCommerceOrderAccess } from "@/services/commerce/order-access";
import { authorizedCommerceOrder } from "@/services/commerce/order-artworks";
import { getOrderWorkspaceItem } from "@/repositories/commerce-orders";
import { CommerceError } from "@/domain/commerce/commerce";
import { orderEventLabel } from "@/domain/commerce/order-workflow";
import { AppShell } from "@/components/layout/AppShell";
import { storeMoney } from "@/components/commerce/store-http";
import { CommerceOrderArtworks } from "@/components/commerce/CommerceOrderArtworks";
import { CommerceOrderSeen } from "@/components/commerce/CommerceOrderAlerts";
import { StoreOrderContactDetails } from "@/components/commerce/StoreOrderContactDetails";
import { DeleteCommerceOrderButton } from "@/components/commerce/DeleteCommerceOrderButton";
import { getCommerceOlistSettings, getCommerceOlistJob } from "@/repositories/commerce-olist";
import { commerceOlistShippingBlock } from "@/domain/commerce/olist";
import { CommerceOrderWorkflow } from "@/components/commerce/CommerceOrderWorkflow";
import { CommerceAdditionalDelivery } from "@/components/commerce/CommerceAdditionalDelivery";
import { getAdditionalDelivery } from "@/repositories/commerce-additional-delivery";
import { effectiveDeliveryOrder } from "@/domain/commerce/additional-delivery";
import { NfcOrderPanel } from "@/components/commerce/NfcOrderPanel";
import { nfcOrderFingerprint } from "@/services/commerce/nfc-order";
import s from "@/components/commerce/order-progress.module.css";
import { commerceInvoiceEmailContext } from "@/services/commerce/invoice-email";
export const dynamic = "force-dynamic";
export default async function OrderPage({ params }: { params: Promise<{ orderId: string }> }) {
  const { session, profile, access } = await requireCommerceOrderAccess().catch(error => {
    if (error instanceof CommerceError && error.status === 401) redirect("/login");
    if (error instanceof CommerceError && [403, 404].includes(error.status)) redirect("/dashboard");
    throw error;
  });
  const { orderId } = await params;
  if (!z.string().uuid().safeParse(orderId).success) notFound();
  const fact = await getOrderWorkspaceItem(session.tenantId, session.userId, orderId);
  if (!fact) notFound();
  const originalOrder = await authorizedCommerceOrder(session.tenantId, orderId, null);
  const additionalDelivery = await getAdditionalDelivery(session.tenantId, orderId);
  const order = effectiveDeliveryOrder(originalOrder, additionalDelivery);
  const olistConfigured = (await getPool().query("select exists(select 1 from integration_connections where tenant_id=$1 and provider='olist' and status<>'disabled' and credentials_encrypted is not null) as configured", [session.tenantId])).rows[0]?.configured;
  const settings = await getCommerceOlistSettings(session.tenantId);
  const job = await getCommerceOlistJob(session.tenantId, orderId);
  const initialInvoiceEmail = access.manage && order.payment_status === "paid" && order.payment_environment === "production" && !order.cancelled_at && [6, 7].includes(job?.invoice_status ?? 0)
    ? await commerceInvoiceEmailContext(session.tenantId, orderId).catch(() => { console.warn("Commerce invoice email context deferred.", { tenantId: session.tenantId, orderId }); return null; }) : null;
  const shippingBlockedReason = olistConfigured ? commerceOlistShippingBlock(settings, job, order.snapshot.delivery === "pickup") : null;
  const initialOlist = { configured: Boolean(olistConfigured), enabled: settings.enabled, autoInvoice: settings.autoInvoice, autoDispatch: settings.autoDispatch, job };
  const events = (await getPool().query("select type,metadata,created_at::text from commerce_order_events where tenant_id=$1 and order_id=$2 order by created_at desc limit 100", [session.tenantId, orderId])).rows;
  const nfcLines = order.snapshot.lines.flatMap(line => line.nfc ? [{ id: line.id, quantity: line.quantity, name: order.snapshot.items.find(item => item.id === line.id)?.name ?? "Produto NFC", nfc: line.nfc }] : []);
  const nfcChecked = Boolean((await getPool().query("select 1 from commerce_order_events where tenant_id=$1 and order_id=$2 and type='nfc.checked' and metadata->>'fingerprint'=$3 limit 1", [session.tenantId, orderId, nfcOrderFingerprint(order.snapshot.lines)])).rowCount);
  return <AppShell title={`Pedido #${order.id.slice(0, 8).toUpperCase()}`} subtitle={`Compra recebida em ${new Date(order.created_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}`} tenantName={profile.tenant_name} tenantLogoUrl={profile.tenant_logo_url} isSuperAdmin={profile.is_super_admin}>
    <CommerceOrderSeen orderId={order.id} seenThrough={fact.activity_at} />
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3"><Link href="/commerce/orders" className={s.back}><ArrowLeft size={16}/>Voltar aos pedidos da loja</Link>{access.configure ? <DeleteCommerceOrderButton orderId={order.id} customerName={order.snapshot.customer.name} totalCents={order.total_cents} redirectTo="/commerce/orders"/> : null}</div>
    <CommerceOrderWorkflow key={order.id} order={fact} canManage={access.manage} initialOlist={initialOlist} initialInvoiceEmail={initialInvoiceEmail} pickup={order.snapshot.delivery === "pickup"} melhorEnvio={Boolean(order.snapshot.shippingOption?.id.startsWith("melhor_envio:"))} deliveryDate={additionalDelivery ? null : order.snapshot.production?.deliveryDate} shippingBlockedReason={shippingBlockedReason}
      deliveryAdjustment={originalOrder.shipping_cents === 0 && !originalOrder.snapshot.shippingOption?.id.startsWith("melhor_envio:") && originalOrder.payment_status === "paid" && !originalOrder.cancelled_at ? <CommerceAdditionalDelivery orderId={order.id} canManage={access.manage}/> : null}
      history={<details className={s.history}><summary className={s.disclosure}><span className={s.sectionIcon}><History size={19}/></span><span className={s.disclosureText}><strong>Histórico do pedido</strong><small>{events.length ? `${events.length} registros mais recentes` : "Nenhuma atualização registrada"}</small></span><ChevronDown className={s.chevron} size={17}/></summary><ol className={s.timeline}>{events.map((event, index) => <li key={index}><strong>{orderEventLabel(event.type)}</strong><time dateTime={new Date(event.created_at).toISOString()}>{new Date(event.created_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}</time>{event.metadata?.note ? <p>{String(event.metadata.note)}</p> : null}</li>)}</ol></details>}
      summary={<>
        <h2 className={s.summaryHeading}><ReceiptText size={18}/>Resumo da compra</h2>
        <dl className={s.priceLines}><div><dt>Produtos</dt><dd>{storeMoney(order.subtotal_cents)}</dd></div><div><dt>Frete</dt><dd>{storeMoney(order.shipping_cents)}</dd></div></dl>
        {(order.snapshot.artworkDiscountCents ?? 0) > 0 ? <p className="text-xs leading-5 text-emerald-300">Benefício por arte pronta já incluído: −{storeMoney(order.snapshot.artworkDiscountCents!)}</p> : null}
        <p className={s.priceTotal}><span>Total da compra</span><strong>{storeMoney(order.total_cents)}</strong></p>
        {additionalDelivery ? <div className="space-y-2 border-t border-zinc-800 pt-3 text-sm"><strong>Entrega adicional</strong><p>{additionalDelivery.payer === "store" ? "Frete assumido pela loja" : `${storeMoney(additionalDelivery.amount_cents)} · ${additionalDelivery.payment_status === "paid" ? "recebido separadamente" : "saldo a receber"}`}</p><p className="text-xs text-zinc-500">O total acima corresponde à compra original.</p></div> : null}
        <details className={s.customerDetails}><summary><UserRound size={16}/>Cliente, faturamento e entrega<ChevronDown className={s.chevron} size={15}/></summary><div className={s.customerContent}><p>{order.snapshot.customer.name}</p><p className="text-xs text-zinc-400">{order.snapshot.customer.email}</p><StoreOrderContactDetails className={s.contactDetails} billing={order.snapshot.billing} address={order.snapshot.address} same={order.snapshot.deliveryAddressSameAsBilling} shippingOption={order.snapshot.shippingOption} /></div></details>
      </>}>
      <section className="min-w-0 space-y-5">
        <section className={s.itemsSection} aria-label="Itens da compra"><header className={s.sectionHeading}><span className={s.sectionIcon}><Package size={19}/></span><div><h2>Itens da compra</h2><small>Produtos, quantidades e personalização</small></div><span className={s.statusBadge} data-neutral="true">{order.snapshot.items.length} {order.snapshot.items.length === 1 ? "item" : "itens"}</span></header><div className={s.itemList}>{order.snapshot.items.map((item, index) => <article key={item.id} className={s.item}><span className={s.itemIndex}>{String(index + 1).padStart(2, "0")}</span><div className={s.itemBody}><h3>{item.name}</h3><p>{item.quantity} un. × {storeMoney(item.unitCents)}</p>{item.artworkName ? <span className={s.itemArt}><Images size={13}/>{item.artworkName}</span> : null}</div><strong>{storeMoney(item.totalCents)}</strong></article>)}</div></section>
        <NfcOrderPanel lines={nfcLines} admin orderId={order.id} canCheck={access.manage && order.payment_status === "paid" && order.payment_environment !== "test" && !order.cancelled_at && order.fulfillment_status === "production"} checked={nfcChecked}/>
        <CommerceOrderArtworks endpoint={`/api/commerce/admin/orders/${order.id}/artworks`} admin />
      </section>
    </CommerceOrderWorkflow>
  </AppShell>;
}
