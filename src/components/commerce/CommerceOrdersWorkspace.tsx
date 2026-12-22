"use client";
import React, { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, BellDot, CalendarDays, CheckCircle2, Clock3, Eye, Layers3, PackageCheck, Paintbrush, Phone, RefreshCw, ShoppingBag, SlidersHorizontal, Truck, X } from "lucide-react";
import { orderProductionState, type OrderFilter, type OrderWorkspace, type OrderWorkspaceItem } from "@/domain/commerce/order-workflow";
import { DeleteCommerceOrderButton } from "./DeleteCommerceOrderButton";
import { CommerceOrderApprovalContact } from "./CommerceOrderApprovalContact";
import { storeMoney } from "./store-http";
import s from "./orders-workspace.module.css";
import { COMMERCE_ORDER_SUMMARY_EVENT, orderSummaryKey } from "./order-workspace-events";
import { shippingStatusLabel } from "@/domain/commerce/order-shipping";

const filters: [OrderFilter, string][] = [["all", "Todos"], ["unread", "Não vistos"], ["payment", "Pagamento pendente"], ["preparation", "Preparar artes"], ["approval", "Aguardando aprovação"], ["ready", "Prontos para produção"], ["production", "Em produção"], ["shipped", "Enviados"], ["completed", "Concluídos"], ["test", "Testes"], ["cancelled", "Encerrados pelo cliente"]];

export function CommerceOrdersWorkspace({ data, filter, canDelete = false }: { data: OrderWorkspace; filter: OrderFilter; canDelete?: boolean }) {
  const router = useRouter();
  const [notice, setNotice] = useState("");
  const [contactOrder, setContactOrder] = useState<OrderWorkspaceItem | null>(null);
  const [refreshing, startRefresh] = useTransition();
  const summaryKey = orderSummaryKey(data.summary);
  const displayedSummary = useRef(summaryKey), lastSummaryEvent = useRef(summaryKey);
  useEffect(() => { displayedSummary.current = summaryKey; }, [summaryKey]);
  useEffect(() => {
    const refresh = () => { if (!document.hidden) startRefresh(() => router.refresh()); };
    const timer = setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => { clearInterval(timer); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, [router]);
  useEffect(() => {
    function summaryUpdated(event: Event) {
      const key = orderSummaryKey((event as CustomEvent<unknown>).detail);
      if (!key || key === lastSummaryEvent.current) return;
      lastSummaryEvent.current = key;
      if (key !== displayedSummary.current) startRefresh(() => router.refresh());
    }
    window.addEventListener(COMMERCE_ORDER_SUMMARY_EVENT, summaryUpdated);
    return () => window.removeEventListener(COMMERCE_ORDER_SUMMARY_EVENT, summaryUpdated);
  }, [router]);
  const href = (next: OrderFilter, page = 1) => `/commerce/orders?filter=${next}&page=${page}`;
  const currentLabel = filter === "all" ? "Todos os pedidos" : filters.find(([value]) => value === filter)?.[1];
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));

  return <div className={s.workspace}>
    {notice ? <p role="status" className={s.notice}>{notice}</p> : null}
    <div className={s.toolbar}>
      <div className={s.overview}><span className={s.overviewIcon}><ShoppingBag size={20}/></span><div><strong>{data.summary.total} {data.summary.total === 1 ? "compra recebida" : "compras recebidas"}</strong><span><BellDot size={13}/>{data.summary.unread} com atualizações não vistas</span></div></div>
      <button type="button" className={s.secondary} disabled={refreshing} aria-busy={refreshing} onClick={() => startRefresh(() => { router.refresh(); window.dispatchEvent(new Event("commerce:orders-updated")); })}><RefreshCw size={15} className={refreshing ? s.refreshing : undefined}/>{refreshing ? "Atualizando…" : "Atualizar"}</button>
    </div>
    <div className={s.summary}>
      <Summary href={href("preparation")} icon={<Paintbrush size={20}/>} count={data.summary.preparation} label="Preparar artes" tone="cyan"/>
      <Summary href={href("approval")} icon={<Clock3 size={20}/>} count={data.summary.approval} label="Aguardando aprovação" tone="amber" overdue={data.summary.approvalOverdue}/>
      <Summary href={href("ready")} icon={<PackageCheck size={20}/>} count={data.summary.ready} label="Prontos para produção" tone="mint"/>
    </div>
    <section className={s.filterSection} aria-label="Etapas dos pedidos">
      <div className={s.filterHeading}><SlidersHorizontal size={14}/><span>Filtrar por etapa</span></div>
      <nav aria-label="Filtrar pedidos" className={s.filters}>{filters.map(([value, label]) => <OrderFilterLink key={value} value={value} label={label} count={value === "all" ? data.summary.total : data.summary[value]} overdueCount={value === "approval" ? data.summary.approvalOverdue : 0} href={href(value)} active={filter === value}/>)}</nav>
    </section>
    <div className={s.listHeading}><div><h2>{currentLabel}</h2><span>{data.total} {data.total === 1 ? "pedido" : "pedidos"}</span></div>{filter !== "all" ? <Link href={href("all")} className={s.clearFilter} title="Ver todos os pedidos" aria-label="Limpar filtro"><X size={14}/></Link> : null}</div>
    <div className={s.orderList}>{data.orders.map(order => {
      const state = orderProductionState(order);
      const overdue = state.key === "approval" && order.approval_overdue;
      const tone = overdue || state.key === "payment" ? "amber" : state.key === "preparation" ? "cyan" : state.key === "ready" ? "mint" : "neutral";
      const reference = order.id.slice(0, 8).toUpperCase();
      const progress = order.required_artworks > 0 ? Math.max(0, Math.min(100, order.approved_artworks / order.required_artworks * 100)) : 0;
      const StatusIcon = state.key === "ready" || state.key === "completed" ? CheckCircle2 : state.key === "preparation" ? Paintbrush : state.key === "approval" || state.key === "payment" ? Clock3 : state.key === "production" ? PackageCheck : state.key === "shipped" ? Truck : ShoppingBag;
      return <article key={order.id} aria-labelledby={`order-${order.id}`} className={s.orderCard} data-tone={tone} data-unread={order.unread || undefined} data-overdue={overdue || undefined}>
        <div className={s.cardHeader}>
          <div className={s.customer}><span className={s.orderIcon}><StatusIcon size={21}/></span><div className={s.customerText}>
            <div className={s.reference}><Link href={`/commerce/orders/${order.id}`}>Pedido #{reference}</Link>{order.unread ? <span className={s.unread}><span/>Não visto</span> : null}</div>
            <h3 id={`order-${order.id}`}>{order.customer_name}</h3>
          </div></div>
          <div className={s.amount}><span>Total da compra</span><strong>{storeMoney(order.total_cents)}</strong></div>
        </div>
        <div className={s.cardDetails}>
          <span className={s.status}><StatusIcon size={14}/>{state.label}</span>
          {order.shipping ? <span className={s.shippingStatus} data-status={order.shipping.syncError ? "exception" : order.shipping.status} tabIndex={0}>
            <Truck size={14}/><span>Melhor Envio · {shippingStatusLabel(order.shipping.status)}{order.shipping.syncError ? " · consulta pendente" : ""}</span>
            <span role="tooltip" className={s.shippingTooltip}>{order.shipping.serviceName}. Última atualização: {new Date(order.shipping.updatedAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}.{order.shipping.checkedAt ? ` Consulta automática: ${new Date(order.shipping.checkedAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}.` : " Aguardando consulta automática."}{order.shipping.syncError ? " Consulta indisponível. Exibindo a última situação salva; uma nova tentativa será feita automaticamente." : " Situação informada pelo Melhor Envio, não o histórico detalhado da transportadora."}</span>
          </span> : null}
          <span className={s.detail}><CalendarDays size={14}/><time dateTime={order.created_at}>{new Date(order.created_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}</time></span>
          <span className={s.detail}><Layers3 size={14}/>{order.item_count} {order.item_count === 1 ? "item" : "itens"}</span>
          {order.required_artworks > 0 ? <div className={s.artworkProgress}><span>{order.approved_artworks}/{order.required_artworks} artes aprovadas</span><div role="progressbar" aria-label={`Artes aprovadas do pedido #${reference}`} aria-valuemin={0} aria-valuemax={order.required_artworks} aria-valuenow={Math.min(order.approved_artworks, order.required_artworks)} className={s.progressTrack}><span style={{ width: `${progress}%` }}/></div></div> : null}
        </div>
        <div className={s.cardFooter}>
          {overdue ? <button type="button" onClick={() => setContactOrder(order)} title="Ver telefone e e-mail para retomar a aprovação" aria-label={`Contatar cliente do pedido #${reference}`} className={s.contact}><Phone size={17}/><span><strong>Aprovação há mais de 2 dias</strong><small>Sugerimos ligar para o cliente</small></span><ArrowRight size={15}/></button> : null}
          <div className={s.actions}><Link href={`/commerce/orders/${order.id}`} className={s.openOrder}><Eye size={16}/><span>Abrir pedido</span><ArrowRight size={15} aria-hidden="true"/></Link>{canDelete ? <DeleteCommerceOrderButton orderId={order.id} customerName={order.customer_name} totalCents={order.total_cents} compact onDeleted={() => setNotice(`Pedido #${reference} excluído da gestão.`)}/> : null}</div>
        </div>
      </article>;
    })}</div>
    {!data.orders.length ? <div className={s.empty}><span><ShoppingBag size={26}/></span><h3>{filter === "all" ? "Nenhuma compra recebida ainda." : "Nenhum pedido neste filtro."}</h3>{filter !== "all" ? <Link className={s.secondary} href={href("all")}>Ver todos os pedidos<ArrowRight size={15}/></Link> : null}</div> : null}
    <div className={s.pagination}><span>{data.total} resultados · Página {data.page} de {pages}</span><div>{data.page > 1 ? <Link aria-label="Página anterior" title="Página anterior" className={s.pageButton} href={href(filter, data.page - 1)}><ArrowLeft size={16}/></Link> : null}{data.page * data.pageSize < data.total ? <Link aria-label="Próxima página" title="Próxima página" className={s.pageButton} href={href(filter, data.page + 1)}><ArrowRight size={16}/></Link> : null}</div></div>
    {contactOrder ? <CommerceOrderApprovalContact key={contactOrder.id} order={contactOrder} onClose={() => setContactOrder(null)}/> : null}
  </div>;
}

function OrderFilterLink({ value, label, count, overdueCount, href, active }: { value: OrderFilter; label: string; count: number; overdueCount: number; href: string; active: boolean }) {
  const attention = count > 0 && ["unread", "preparation", "ready"].includes(value);
  const overdue = count > 0 && overdueCount > 0;
  const priorityCount = attention ? count : overdue ? overdueCount : 0;
  const previousCount = useRef(priorityCount), sequence = useRef(1);
  const [pulse, setPulse] = useState(priorityCount > 0 ? 1 : 0);
  useEffect(() => {
    if (priorityCount > previousCount.current) setPulse(++sequence.current);
    else if (!priorityCount) setPulse(0);
    previousCount.current = priorityCount;
  }, [priorityCount]);
  const animate = priorityCount > 0 && pulse > 0;
  const tone = overdue ? "amber" : attention ? value === "preparation" ? "cyan" : "mint" : "neutral";
  return <Link href={href} aria-label={`${label}: ${count} ${count === 1 ? "pedido" : "pedidos"}`} aria-current={active ? "page" : undefined}
    title={overdue ? `${count} pedidos · ${overdueCount} aguardando há mais de 2 dias. Confira os contatos dos clientes.` : `${label}: ${count} ${count === 1 ? "pedido" : "pedidos"}`}
    data-attention={overdue ? "overdue" : attention ? "action" : undefined} data-tone={tone} className={s.filter}>
    {animate ? <span key={`ring-${pulse}`} aria-hidden="true" data-attention-ring className={s.attentionRing}/> : null}
    <span>{label}</span><span key={`count-${pulse}`} aria-hidden="true" data-filter-count data-pulse={animate ? pulse : undefined} className={`${s.filterCount}${animate ? ` ${s.attentionCount}` : ""}`} data-empty={count === 0 || undefined}
      onAnimationEnd={event => { if (event.target === event.currentTarget) setPulse(current => current === pulse ? 0 : current); }}>{count > 99 ? "99+" : count}</span>
  </Link>;
}

function Summary({ href, icon, count, label, tone, overdue = 0 }: { href: string; icon: React.ReactNode; count: number; label: string; tone: string; overdue?: number }) {
  return <Link href={href} className={s.summaryItem} data-tone={tone}><span className={s.summaryIcon}>{icon}</span><span className={s.summaryCopy}><strong>{count}</strong><span>{label}</span>{overdue ? <small>{overdue} há mais de 2 dias</small> : null}</span><ArrowRight size={15} className={s.summaryArrow}/></Link>;
}
