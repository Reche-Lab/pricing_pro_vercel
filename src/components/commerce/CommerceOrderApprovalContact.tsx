"use client";
import React from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { ArrowUpRight, Clock3, Mail, MessageCircle, Phone } from "lucide-react";
import { z } from "zod";
import type { OrderWorkspaceItem } from "@/domain/commerce/order-workflow";
import { normalizeSupportPhone, supportWhatsappLink, validSupportPhone } from "@/domain/commerce/support";
import { LibraryDialog } from "./LibraryUI";

export function CommerceOrderApprovalContact({ order, onClose }: { order: OrderWorkspaceItem; onClose: () => void }) {
  const reference = order.id.slice(0, 8).toUpperCase();
  const normalizedPhone = normalizeSupportPhone(order.customer_phone ?? "");
  const phone = validSupportPhone(normalizedPhone) ? normalizedPhone : null;
  const email = z.string().email().safeParse(order.customer_email);
  const whatsapp = supportWhatsappLink(order.customer_phone ?? "", `Olá, ${order.customer_name}! As artes do pedido #${reference} aguardam sua aprovação. Podemos ajudar com a conferência?`);
  const since = order.approval_waiting_since ? new Date(order.approval_waiting_since) : null;
  const contactClass = "focus-ring inline-flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-md border border-zinc-700 px-3 py-2 text-sm transition hover:border-zinc-500 hover:bg-zinc-800";
  return createPortal(<LibraryDialog title={`Retomar aprovação · #${reference}`} onClose={onClose}>
    <div className="min-w-0 space-y-5 text-zinc-200">
      <div className="flex items-start gap-3 border-l-2 border-amber-400 bg-amber-400/5 p-3 text-sm leading-6"><Clock3 size={18} className="mt-1 shrink-0 text-amber-300"/><p>As artes aguardam aprovação há mais de 2 dias. Sugerimos ligar para o cliente e verificar se precisa de ajuda para aprovar.</p></div>
      <div className="min-w-0"><h3 className="break-words font-semibold">{order.customer_name}</h3>{since && Number.isFinite(since.getTime()) ? <p className="mt-1 text-xs leading-5 text-zinc-400">Disponíveis para aprovação desde {since.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}.</p> : null}</div>
      <dl className="space-y-3 text-sm">
        <div><dt className="text-xs text-zinc-400">Telefone de contato</dt><dd className="mt-1 break-all font-medium">{order.customer_phone || "Não informado na compra"}</dd></div>
        <div><dt className="text-xs text-zinc-400">E-mail</dt><dd className="mt-1 break-all font-medium">{order.customer_email || "Não informado na compra"}</dd></div>
      </dl>
      <div className="grid gap-2 sm:grid-cols-2">
        {phone ? <a className={`${contactClass} border-emerald-500/50 bg-emerald-400/10 text-emerald-200`} href={`tel:${phone}`}><Phone size={16} className="shrink-0"/>Ligar para o cliente</a> : null}
        {whatsapp ? <a className={contactClass} href={whatsapp} target="_blank" rel="noopener noreferrer"><MessageCircle size={16} className="shrink-0"/>Abrir WhatsApp</a> : null}
        {email.success ? <a className={contactClass} href={`mailto:${encodeURIComponent(email.data)}?subject=${encodeURIComponent(`Aprovação das artes · pedido #${reference}`)}`}><Mail size={16} className="shrink-0"/>Enviar e-mail</a> : null}
        <Link className={contactClass} href={`/commerce/orders/${order.id}`}><ArrowUpRight size={16} className="shrink-0"/>Abrir pedido</Link>
      </div>
      {!phone && !email.success ? <p className="text-xs leading-5 text-zinc-400">Abra o pedido para conferir os dados do comprador e combinar o melhor contato.</p> : null}
    </div>
  </LibraryDialog>, document.body);
}
