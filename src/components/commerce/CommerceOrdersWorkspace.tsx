"use client";
import React, { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, BellDot, CalendarDays, CheckCircle2, Clock3, Eye, Layers3, PackageCheck, Paintbrush, Phone, RefreshCw, ShoppingBag, SlidersHorizontal, Truck, X } from "lucide-react";
import { orderProductionState, type OrderFilter, type OrderWorkspace, type OrderWorkspaceItem } from "@/domain/commerce/order-workflow";
import { DeleteCommerceOrderButton } from "./DeleteCommerceOrderButton";
import { CommerceOrderApprovalContact } from "./CommerceOrderApprovalContact";
import { storeMoney } from "./store-http";
import s from "./orders-workspace.module.css";

const filters: [OrderFilter, string][] = [["all", "Todos"], ["unread", "Não vistos"], ["payment", "Pagamento pendente"], ["preparation", "Preparar artes"], ["approval", "Aguardando aprovação"], ["ready", "Prontos para produção"], ["production", "Em produção"], ["shipped", "Enviados"], ["completed", "Concluídos"], ["test", "Testes"], ["cancelled", "Encerrados pelo cliente"]];

export function CommerceOrdersWorkspace({ data, filter, canDelete = false }: { data: OrderWorkspace; filter: OrderFilter; canDelete?: boolean }) {
  const router = useRouter();
  const [notice, setNotice] = useState("");
  const [contactOrder, setContactOrder] = useState<OrderWorkspaceItem | null>(null);
  const [refreshing, startRefresh] = useTransition();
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
      <nav aria-label="Filtrar pedidos" className={s.filters}>{filters.map(([value, label]) => {
        const count = value === "all" ? data.summary.total : data.summary[value];
        const attention = count > 0 && ["unread", "preparation", "ready"].includes(value);
        const overdue = value === "approval" && data.summary.approvalOverdue > 0;
        const tone = overdue ? "amber" : attention ? value === "preparation" ? "cyan" : "mint" : "neutral";
        return <Link key={value} href={href(value)} aria-label={`${label}: ${count} ${count === 1 ? "pedido" : "pedidos"}`} aria-current={filter === value ? "page" : undefined}
          title={overdue ? `${count} pedidos · ${data.summary.approvalOverdue} aguardando há mais de 2 dias. Confira os contatos dos clientes.` : `${label}: ${count} ${count === 1 ? "pedido" : "pedidos"}`}
          data-attention={overdue ? "overdue" : attention ? "action" : undefined} data-tone={tone} className={s.filter}>
          <span>{label}</span><span aria-hidden="true" data-filter-count className={s.filterCount} data-empty={count === 0 || undefined}>{count > 99 ? "99+" : count}</span>
        </Link>;
      })}</nav>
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

function Summary({ href, icon, count, label, tone, overdue = 0 }: { href: string; icon: React.ReactNode; count: number; label: string; tone: string; overdue?: number }) {
  return <Link href={href} className={s.summaryItem} data-tone={tone}><span className={s.summaryIcon}>{icon}</span><span className={s.summaryCopy}><strong>{count}</strong><span>{label}</span>{overdue ? <small>{overdue} há mais de 2 dias</small> : null}</span><ArrowRight size={15} className={s.summaryArrow}/></Link>;
}
