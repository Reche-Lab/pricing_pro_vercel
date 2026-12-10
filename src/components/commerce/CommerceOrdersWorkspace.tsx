"use client";
import React, { useState } from "react";
import { DeleteCommerceOrderButton } from "./DeleteCommerceOrderButton";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, BellDot, CheckCircle2, Clock3, Eye, PackageCheck, Paintbrush, Phone, RefreshCw, ShoppingBag } from "lucide-react";
import { orderProductionState, type OrderFilter, type OrderWorkspace, type OrderWorkspaceItem } from "@/domain/commerce/order-workflow";
import { storeMoney } from "./store-http";
import { CommerceOrderApprovalContact } from "./CommerceOrderApprovalContact";

const filters: [OrderFilter, string][] = [["all", "Todos"], ["unread", "Não vistos"], ["payment", "Pagamento pendente"], ["preparation", "Preparar artes"], ["approval", "Aguardando aprovação"], ["ready", "Prontos para produção"], ["production", "Em produção"], ["shipped", "Enviados"], ["completed", "Concluídos"], ["test", "Testes"], ["cancelled", "Encerrados pelo cliente"]];
export function CommerceOrdersWorkspace({ data, filter, canDelete = false }: { data: OrderWorkspace; filter: OrderFilter; canDelete?: boolean }) {
  const router = useRouter();
  const [notice, setNotice] = useState("");
  const [contactOrder, setContactOrder] = useState<OrderWorkspaceItem | null>(null);
  const href = (next: OrderFilter, page = 1) => `/commerce/orders?filter=${next}&page=${page}`;
  return <div className="min-w-0 space-y-5">
    {notice ? <p role="status" className="text-sm text-emerald-300">{notice}</p> : null}
    <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-zinc-400">{data.summary.total} compras · {data.summary.unread} com atualizações não vistas</p><button type="button" className="focus-ring inline-flex min-h-10 items-center gap-2 rounded-md border border-zinc-700 px-3 text-sm hover:bg-zinc-900" onClick={() => { router.refresh(); window.dispatchEvent(new Event("commerce:orders-updated")); }}><RefreshCw size={15} />Atualizar</button></div>
    <div className="grid gap-3 border-y border-zinc-800 py-4 sm:grid-cols-3"><Summary href={href("preparation")} icon={<Paintbrush size={17} />} count={data.summary.preparation} label="Preparar artes" /><Summary href={href("approval")} icon={<Clock3 size={17} />} count={data.summary.approval} label="Aguardando aprovação" overdue={data.summary.approvalOverdue} /><Summary href={href("ready")} icon={<PackageCheck size={17} />} count={data.summary.ready} label="Prontos para produção" /></div>
    <nav aria-label="Filtrar pedidos" className="flex flex-wrap gap-2">{filters.map(([value, label]) => {
      const count = value === "all" ? data.summary.total : data.summary[value];
      const attention = count > 0 && ["unread", "preparation", "ready"].includes(value);
      const overdue = value === "approval" && data.summary.approvalOverdue > 0;
      const tone = overdue ? "border-amber-400/50 bg-amber-400/10 text-amber-200 hover:bg-amber-400/15" : attention ? value === "preparation" ? "border-cyan-400/35 bg-cyan-400/10 text-cyan-200 hover:bg-cyan-400/15" : "border-emerald-400/35 bg-emerald-400/10 text-emerald-200 hover:bg-emerald-400/15" : "border-zinc-800 text-zinc-400 hover:border-zinc-600 hover:text-zinc-100";
      return <Link key={value} href={href(value)} aria-label={`${label}: ${count} ${count === 1 ? "pedido" : "pedidos"}`} aria-current={filter === value ? "page" : undefined} title={overdue ? `${data.summary.approvalOverdue} aguardando há mais de 2 dias. Confira os contatos dos clientes.` : undefined} data-attention={overdue ? "overdue" : attention ? "action" : undefined} className={`focus-ring inline-flex min-h-11 max-w-full items-center gap-2 rounded-md border px-3 py-2 text-xs transition ${tone} ${filter === value ? "ring-1 ring-inset ring-emerald-300/70" : ""}`}>
        {value === "unread" && attention ? <BellDot size={14} className="shrink-0" aria-hidden="true"/> : overdue ? <Clock3 size={14} className="shrink-0" aria-hidden="true"/> : null}<span>{label}</span><span aria-hidden="true" className={`grid h-6 min-w-6 shrink-0 place-items-center rounded px-1.5 font-semibold tabular-nums ${attention || overdue ? "bg-white/10" : "bg-zinc-800/70 text-zinc-400"}`}>{count}</span>{overdue ? <span className="sr-only">{data.summary.approvalOverdue} há mais de 2 dias</span> : null}
      </Link>;
    })}</nav>
    <div className="divide-y divide-zinc-800">{data.orders.map(order => {
      const state = orderProductionState(order);
      const overdue = state.key === "approval" && order.approval_overdue;
      return <article key={order.id} className={`flex min-w-0 flex-wrap items-center justify-between gap-4 py-5 ${overdue ? "border-l-2 border-l-amber-400 bg-amber-400/5 pl-3 pr-3" : ""}`}>
        <div className="min-w-0 flex-1 basis-56"><div className="flex flex-wrap items-center gap-2"><Link href={`/commerce/orders/${order.id}`} className="font-semibold hover:text-emerald-300">#{order.id.slice(0, 8).toUpperCase()}</Link>{order.unread ? <span className="rounded bg-emerald-400/10 px-2 py-1 text-[10px] font-semibold text-emerald-300">Não visto</span> : null}<span className={`text-xs ${state.key === "ready" ? "text-emerald-300" : "text-zinc-400"}`}>{state.label}</span></div><p className="mt-2 break-words text-sm">{order.customer_name}</p><p className="mt-1 text-xs text-zinc-500">{new Date(order.created_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })} · {order.item_count} {order.item_count === 1 ? "item" : "itens"} · {order.approved_artworks}/{order.required_artworks} artes aprovadas</p></div>
        <div className="flex flex-wrap items-center gap-3">{overdue ? <button type="button" onClick={() => setContactOrder(order)} title="Ver telefone e e-mail para retomar a aprovação" aria-label={`Contatar cliente do pedido #${order.id.slice(0,8).toUpperCase()}`} className="focus-ring inline-flex min-h-11 items-center gap-2 rounded-md border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-left text-xs text-amber-200 transition hover:bg-amber-400/20"><Phone size={16} className="shrink-0"/><span><strong className="block font-semibold">Aprovação há mais de 2 dias</strong><span className="text-amber-100/70">Sugerimos ligar para o cliente</span></span></button> : null}<strong className="text-sm tabular-nums">{storeMoney(order.total_cents)}</strong><Link href={`/commerce/orders/${order.id}`} className="focus-ring inline-flex min-h-10 items-center gap-2 rounded-md border border-zinc-700 px-3 text-sm transition hover:border-emerald-600 hover:bg-emerald-950/30"><Eye size={16} />Abrir pedido{state.printable ? <CheckCircle2 size={15} className="text-emerald-400" /> : null}</Link>{canDelete ? <DeleteCommerceOrderButton orderId={order.id} customerName={order.customer_name} totalCents={order.total_cents} compact onDeleted={() => setNotice(`Pedido #${order.id.slice(0,8).toUpperCase()} excluído da gestão.`)}/> : null}</div>
      </article>;
    })}</div>
    {!data.orders.length ? <div className="grid justify-items-center gap-3 py-12 text-center text-zinc-400"><ShoppingBag size={28} /><p>{filter === "all" ? "Nenhuma compra recebida ainda." : "Nenhum pedido neste filtro."}</p>{filter !== "all" ? <Link className="text-sm text-emerald-300 underline" href={href("all")}>Ver todos os pedidos</Link> : null}</div> : null}
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800 pt-4 text-sm text-zinc-400"><span>{data.total} resultados · Página {data.page} de {Math.max(1, Math.ceil(data.total / data.pageSize))}</span><div className="flex gap-2">{data.page > 1 ? <Link aria-label="Página anterior" className="focus-ring grid h-10 w-10 place-items-center rounded-md border border-zinc-700" href={href(filter, data.page - 1)}><ArrowLeft size={16} /></Link> : null}{data.page * data.pageSize < data.total ? <Link aria-label="Próxima página" className="focus-ring grid h-10 w-10 place-items-center rounded-md border border-zinc-700" href={href(filter, data.page + 1)}><ArrowRight size={16} /></Link> : null}</div></div>
    {contactOrder ? <CommerceOrderApprovalContact key={contactOrder.id} order={contactOrder} onClose={() => setContactOrder(null)}/> : null}
  </div>;
}
function Summary({ href, icon, count, label, overdue = 0 }: { href: string; icon: React.ReactNode; count: number; label: string; overdue?: number }) {
  return <Link href={href} className={`focus-ring flex min-w-0 items-center gap-3 rounded-md px-3 py-2 transition hover:bg-zinc-900 ${overdue ? "bg-amber-400/5" : ""}`}><span className={overdue ? "text-amber-300" : "text-emerald-400"}>{icon}</span><span className="text-2xl font-semibold tabular-nums">{count}</span><span className="text-xs text-zinc-400">{label}{overdue ? <span className="mt-1 block font-medium text-amber-200">{overdue} há mais de 2 dias</span> : null}</span></Link>;
}
