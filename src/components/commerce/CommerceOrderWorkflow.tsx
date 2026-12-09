"use client";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, CalendarDays, Check, ChevronDown, CircleAlert, Copy, ExternalLink, History, Images, LayoutList, Link2, Loader2, Printer, ShoppingBag, Truck, WalletCards } from "lucide-react";
import { orderProgress, type OrderOlistProgress } from "@/domain/commerce/order-progress";
import type { OrderWorkspaceItem } from "@/domain/commerce/order-workflow";
import { safeShippingUrl } from "@/domain/commerce/order-shipping";
import { formatDeliveryDate } from "@/domain/shipping/production-lead-time";
import { OLIST_CONNECTED_EVENT } from "@/lib/olist/browser-request";
import { CommerceOrderProduction } from "./CommerceOrderProduction";
import { CommerceOrderOlist } from "./CommerceOrderOlist";
import { CommerceOrderShipping, type CommerceOrderShippingState } from "./CommerceOrderShipping";
import { storeMoney } from "./store-http";
import { CommerceInvoiceEmailAction } from "./CommerceInvoiceEmailAction";
import type { CommerceInvoiceEmailContext } from "@/domain/commerce/invoice-email";
import s from "./order-progress.module.css";

export function CommerceOrderWorkflow({ order, canManage, initialOlist, initialInvoiceEmail, pickup, melhorEnvio, deliveryDate, shippingBlockedReason, children, summary, history, deliveryAdjustment }: {
  order: OrderWorkspaceItem; canManage: boolean; initialOlist: OrderOlistProgress;
  initialInvoiceEmail?: CommerceInvoiceEmailContext | null;
  pickup: boolean; melhorEnvio: boolean; deliveryDate?: string | null; shippingBlockedReason: string | null;
  children: React.ReactNode; summary: React.ReactNode; history?: React.ReactNode; deliveryAdjustment?: React.ReactNode;
}) {
  const router = useRouter();
  const [olist, setOlist] = useState(initialOlist), [shipping, setShipping] = useState<CommerceOrderShippingState | null>(null);
  const [actionTarget, setActionTarget] = useState<HTMLDivElement | null>(null), [copied, setCopied] = useState("");
  const [fiscalTarget, setFiscalTarget] = useState<HTMLDivElement | null>(null);
  const [shippingReadError, setShippingReadError] = useState("");
  const [reconnectedAttempt, setReconnectedAttempt] = useState<string | null>(null);
  const lastCarrierStatus = useRef<string | null>(null);
  const lastShippingPrerequisites = useRef<string | null>(null);
  useEffect(() => { setOlist(initialOlist); }, [initialOlist]);
  const updateOlist = useCallback((state: OrderOlistProgress) => setOlist(state), []);
  const updateShipping = useCallback((state: CommerceOrderShippingState) => setShipping(state), []);
  useEffect(() => {
    const connected = () => { if (olist.job?.error_code === "olist_oauth_invalid") setReconnectedAttempt(olist.job.debug_id ?? order.id); };
    window.addEventListener(OLIST_CONNECTED_EVENT, connected);
    return () => window.removeEventListener(OLIST_CONNECTED_EVENT, connected);
  }, [olist.job?.error_code, olist.job?.debug_id, order.id]);
  const carrierStatus = shipping?.shipping?.status;
  useEffect(() => {
    if (carrierStatus && carrierStatus !== lastCarrierStatus.current && ["posted", "delivered"].includes(carrierStatus)) router.refresh();
    lastCarrierStatus.current = carrierStatus ?? null;
  }, [carrierStatus, router]);
  const connectionRestored = olist.job?.error_code === "olist_oauth_invalid" && reconnectedAttempt === (olist.job.debug_id ?? order.id);
  const presentationOlist = connectionRestored && olist.job ? { ...olist, job: { ...olist.job, error_code: null } } : olist;
  const derived = orderProgress({ order, olist: presentationOlist, shipping, pickup, melhorEnvio });
  const progress = derived.stage === "shipping" && shippingReadError ? { ...derived, title: "Não foi possível consultar o envio", description: shippingReadError, owner: "shipping" as const }
    : connectionRestored && derived.owner === "olist" ? { ...derived, title: "Conexão restabelecida", description: "Confira e retome a integração a partir da etapa pendente. Nenhuma operação foi reenviada automaticamente." } : derived;
  const job = olist.job;
  useEffect(() => {
    const prerequisites = JSON.stringify([job?.production_completed_at, job?.invoice_status, job?.expedition_id]);
    if (lastShippingPrerequisites.current !== null && lastShippingPrerequisites.current !== prerequisites)
      window.dispatchEvent(new Event("commerce:orders-updated"));
    lastShippingPrerequisites.current = prerequisites;
  }, [job?.production_completed_at, job?.invoice_status, job?.expedition_id]);
  const invoiceLink = progress.authorized ? safeShippingUrl(job?.invoice_link) : null;
  const labelLink = safeShippingUrl(shipping?.shipping?.label_url);
  const trackingLink = safeShippingUrl(shipping?.shipping?.tracking_url || job?.tracking_url);
  const trackingCode = shipping?.shipping?.tracking_code || job?.tracking_code;
  const automatic = !progress.owner && ["production", "fiscal", "shipping"].includes(progress.stage) && order.payment_status === "paid" && !order.cancelled_at && order.payment_environment !== "test";
  const resolved = progress.steps.filter(step => step.done).length;
  const hasShipping = melhorEnvio && !pickup;
  const destinations: Record<string, string> = { payment: "pedido-resumo", artworks: "pedido-artes", production: "pedido-producao", fiscal: "pedido-integracoes", shipping: hasShipping || deliveryAdjustment ? "pedido-envio" : "pedido-producao", completed: history ? "pedido-historico" : "pedido-visao-geral" };
  const sections = [
    { id: "pedido-visao-geral", label: "Visão geral", icon: LayoutList },
    { id: "pedido-artes", label: "Itens e artes", icon: Images },
    { id: "pedido-producao", label: "Produção", icon: Printer },
    ...(olist.configured ? [{ id: "pedido-integracoes", label: "Olist e fiscal", icon: Link2 }] : []),
    ...(hasShipping || deliveryAdjustment ? [{ id: "pedido-envio", label: "Envio", icon: Truck }] : []),
    ...(history ? [{ id: "pedido-historico", label: "Histórico", icon: History }] : []),
  ];
  function revealSection(id: string) {
    if (!["pedido-integracoes", "pedido-envio", "pedido-historico"].includes(id)) return;
    const details = document.getElementById(id)?.querySelector("details");
    if (details) details.open = true;
  }
  return <div className={s.workspace}>
    <section id="pedido-visao-geral" className={s.overview} aria-label="Andamento e próxima ação do pedido">
      <div className={s.identity}><div className={s.customerIdentity}><span className={s.orderIcon}><ShoppingBag size={22}/></span><div><span className={s.eyebrow}>Gestão do pedido</span><h2>{order.customer_name}</h2><p>{order.item_count} {order.item_count === 1 ? "item" : "itens"} · {storeMoney(order.total_cents)}</p></div></div><div className={s.facts}><span data-paid={order.payment_status === "paid"}>{order.payment_status === "paid" ? <Check size={15}/> : <CircleAlert size={15}/>}{order.payment_status === "paid" ? "Pagamento do cliente confirmado" : order.payment_status === "refunded" ? "Pagamento estornado" : "Pagamento não confirmado"}</span>{deliveryDate ? <small><CalendarDays size={14}/>{pickup ? "Retirada" : "Entrega"} estimada: <strong>{formatDeliveryDate(deliveryDate)}</strong></small> : null}</div></div>
      <div className={s.progressMeta}><span>{resolved} de {progress.steps.length} etapas resolvidas</span><span>{order.payment_environment === "test" ? "Ambiente de teste" : pickup ? "Retirada no local" : "Entrega ao cliente"}</span></div>
      <div className={s.progressTrack} role="progressbar" aria-label="Progresso do pedido" aria-valuemin={0} aria-valuemax={progress.steps.length} aria-valuenow={resolved}><span style={{ width: `${resolved / progress.steps.length * 100}%` }}/></div>
      <ol className={s.steps} aria-label="Etapas do pedido">{progress.steps.map((step, index) => <li key={step.key} data-done={step.done} aria-current={step.key === progress.stage && !step.done ? "step" : undefined}><a href={`#${destinations[step.key]}`} onClick={() => revealSection(destinations[step.key])} title={`Ver ${step.label.toLowerCase()}: ${step.done ? step.optional ? "não se aplica" : "concluída" : step.key === progress.stage ? "etapa atual" : "aguardando"}`}><span>{step.done ? <Check size={15} aria-hidden="true"/> : index + 1}</span><div><strong>{step.label}</strong><small>{step.done ? step.optional ? "Não se aplica" : "Concluída" : step.key === progress.stage ? "Etapa atual" : "Aguardando"}</small></div></a></li>)}</ol>
      <div className={s.next} data-attention={Boolean(olist.job?.last_error || shippingReadError) || undefined}>
        <div><span className={s.eyebrow}>{automatic ? "Processamento automático" : progress.owner ? "Próximo passo" : "Situação do pedido"}</span><h3>{progress.title}</h3><p>{progress.description}</p>{olist.job?.last_error ? <a href="#pedido-integracoes" className={s.issue}><CircleAlert size={15}/>Conferir pendência da integração</a> : null}</div>
        <div className={s.nextAction} ref={setActionTarget}>{progress.owner === "artworks" ? <a className={s.primary} href="#pedido-artes">Conferir artes<ArrowRight size={16}/></a> : automatic ? <span role="status" className={s.processing}><Loader2 size={16}/>Aguardando confirmação</span> : null}{!canManage && progress.owner && progress.owner !== "artworks" ? <span className={s.readOnly}>Somente leitura. A equipe responsável pode continuar.</span> : null}</div>
      </div>
      <div ref={setFiscalTarget}/>
      {invoiceLink || labelLink || trackingLink || trackingCode || (progress.authorized && canManage) ? <nav className={s.documents} aria-label="Documentos e rastreamento do pedido">
        {invoiceLink ? <a href={invoiceLink} target="_blank" rel="noopener noreferrer"><ExternalLink size={16}/>Nota fiscal</a> : null}
        {progress.authorized && canManage && order.payment_status === "paid" && !order.cancelled_at && order.payment_environment === "production" ? <CommerceInvoiceEmailAction key={order.id} orderId={order.id} initialContext={initialInvoiceEmail}/> : null}
        {labelLink && canManage ? <a href={labelLink} target="_blank" rel="noopener noreferrer"><Printer size={16}/>Imprimir etiqueta</a> : null}
        {trackingLink ? <a href={trackingLink} target="_blank" rel="noopener noreferrer"><ExternalLink size={16}/>Acompanhar entrega</a> : null}
        {trackingCode ? <button type="button" title="Copiar código de rastreamento" onClick={async () => { try { await navigator.clipboard.writeText(trackingCode); setCopied("Código copiado."); } catch { setCopied(`Copie o código: ${trackingCode}`); } }}><Copy size={15}/>{trackingCode}</button> : null}
        {copied ? <span role="status">{copied}</span> : null}
      </nav> : null}
    </section>
    <nav className={s.sectionNav} aria-label="Áreas do pedido">{sections.map(section => <a key={section.id} href={`#${section.id}`} onClick={() => revealSection(section.id)}><section.icon size={15}/>{section.label}</a>)}</nav>
    <div className={s.layout}><div className={s.content}>
      <div id="pedido-artes" className={s.anchor}>{children}</div>
      <div id="pedido-producao" className={s.anchor}><CommerceOrderProduction order={order} canManage={canManage} shippingBlockedReason={shippingBlockedReason} guided pickup={pickup} actionTarget={progress.owner === "production" ? actionTarget : null}/></div>
      {olist.configured ? <div id="pedido-integracoes" className={s.anchor}><CommerceOrderOlist orderId={order.id} canManage={canManage} paid={order.payment_status === "paid" && !order.cancelled_at} production={order.fulfillment_status === "production"} test={order.payment_environment !== "production"} pickup={pickup} fiscalTarget={fiscalTarget} onStateChange={updateOlist} guided={{ target: progress.owner === "olist" ? actionTarget : null, action: progress.olistAction }}/></div> : null}
      {hasShipping || deliveryAdjustment ? <div id="pedido-envio" className={s.anchor}>{hasShipping ? <details className={s.shipping} open={progress.owner === "shipping" || Boolean(shipping?.shipping?.last_error)}><summary className={s.disclosure}><span className={s.sectionIcon}><Truck size={19}/></span><span className={s.disclosureText}><strong>Preparação do envio · Melhor Envio</strong><small>{shipping?.contracted?.name ?? "Serviço contratado, etiqueta e rastreamento"}</small></span><ChevronDown className={s.chevron} size={17}/></summary><CommerceOrderShipping orderId={order.id} canManage={canManage} guided actionTarget={progress.owner === "shipping" ? actionTarget : null} onStateChange={updateShipping} onReadError={setShippingReadError}/></details> : null}{deliveryAdjustment}</div> : null}
      {history ? <div id="pedido-historico" className={s.anchor}>{history}</div> : null}
    </div><aside id="pedido-resumo" aria-label="Resumo financeiro e dados do cliente" className={s.summary}><span className={s.summaryEyebrow}><WalletCards size={15}/>Dados da compra</span>{summary}</aside></div>
  </div>;
}
