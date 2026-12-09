"use client";
import React from "react";
import Link from "next/link";
import { ArrowUpRight, Building2, CheckCircle2, Save } from "lucide-react";
import type { StoreSettings } from "@/domain/commerce/schemas";
import { sellerAddress, sellerDocument, sellerIdentityEnabled, storeSellerSchema } from "@/domain/commerce/seller";

export function CommerceSellerSettings({ slug, settings, savedSettings, onChange, onSave, busy, saveError, publicUrl }: {
  slug: string; settings: StoreSettings; savedSettings?: StoreSettings; onChange: (enabled: boolean) => void;
  onSave: React.FormEventHandler<HTMLFormElement>; busy: boolean; saveError?: string; publicUrl?: string;
}) {
  const parsed = storeSellerSchema.safeParse(settings.seller);
  const seller = parsed.success ? parsed.data : null;
  const enabled = sellerIdentityEnabled(slug, settings);
  const dirty = enabled !== sellerIdentityEnabled(slug, savedSettings);
  const missing = seller ? [!seller.companyName && "nome da empresa", !sellerDocument(seller) && "CPF/CNPJ válido",
    !seller.address.street && "logradouro", !seller.address.number && "número ou S/N", !seller.address.district && "bairro",
    !seller.address.city && "cidade", !seller.address.state && "UF", !/^\d{8}$/.test(seller.address.postalCode.replace(/\D/g, "")) && "CEP",
  ].filter(Boolean) : ["dados da empresa"];
  return <form onSubmit={onSave} aria-label="Identificação pública do vendedor" className="space-y-4 border-y border-zinc-800 py-5">
    <header className="flex flex-wrap items-center justify-between gap-3"><h3 className="flex items-center gap-2 text-sm font-semibold"><Building2 size={18} aria-hidden="true"/>Identificação do vendedor</h3><Link href="/settings?section=general" className="inline-flex min-h-11 items-center gap-2 text-sm text-emerald-300 underline">Editar em Configurações → Geral<ArrowUpRight size={15} aria-hidden="true"/></Link></header>
    <p className="text-sm leading-6 text-zinc-400">Nome, documento e endereço são os mesmos de Dados do tenant e remetente. As alterações em Geral refletem na loja, sem cadastrar tudo novamente. O e-mail e o WhatsApp de atendimento continuam nas configurações da loja.</p>
    {seller ? <dl className="grid min-w-0 gap-x-6 gap-y-4 text-sm sm:grid-cols-2"><div className="min-w-0"><dt className="text-xs text-zinc-400">Empresa cadastrada</dt><dd className="mt-1 break-words">{seller.companyName || "Não informado"}</dd></div><div><dt className="text-xs text-zinc-400">CPF / CNPJ</dt><dd className="mt-1">{sellerDocument(seller) || "Não informado ou inválido"}</dd></div><div className="min-w-0 sm:col-span-2"><dt className="text-xs text-zinc-400">Remetente / expedição</dt><dd className="mt-1 break-words leading-6">{sellerAddress(seller) || "Não informado"}</dd></div></dl> : null}
    {missing.length ? <p role="status" className="border-l-2 border-amber-400 pl-3 text-xs leading-6 text-amber-100">Confira em Geral: {missing.join(", ")}. Não completamos dados por suposição.</p> : <p className="flex items-start gap-2 text-xs leading-6 text-emerald-300"><CheckCircle2 size={16} className="mt-1 shrink-0" aria-hidden="true"/>Dados preenchidos. Confira se identificam o vendedor real e correspondem ao Merchant Center; isso não é uma verificação fiscal.</p>}
    <fieldset disabled={busy} className="min-w-0 space-y-3 disabled:opacity-50"><label className="flex cursor-pointer items-start gap-3 text-sm leading-6"><input type="checkbox" className="mt-1" checked={enabled} onChange={event => onChange(event.target.checked)}/><span>Exibir documento e endereço da empresa na loja<small className="mt-1 block text-xs leading-5 text-zinc-400">Visíveis no rodapé, contato, políticas e dados dos buscadores. Confira antes de publicar, especialmente se o cadastro usa CPF ou endereço residencial. O endereço de retirada é informado separadamente.</small></span></label>
      <div className="flex flex-wrap items-center gap-3"><button type="submit" disabled={busy || !dirty} className="inline-flex min-h-11 items-center gap-2 rounded-md border border-emerald-500 bg-emerald-950 px-4 text-sm text-emerald-100 hover:bg-emerald-900 disabled:opacity-40"><Save size={16} aria-hidden="true"/>{busy ? "Salvando…" : "Salvar divulgação"}</button>{publicUrl ? <a href={`${publicUrl}/contato`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 text-sm text-emerald-300 underline">Conferir página de contato<ArrowUpRight size={15} aria-hidden="true"/></a> : null}<span role="status" className="text-xs text-zinc-400">{dirty ? "Alteração não salva" : enabled ? "Divulgação habilitada" : "Documento e endereço não divulgados"}</span></div>
    </fieldset>
    {saveError ? <p role="alert" className="text-sm text-amber-200">{saveError}</p> : null}
  </form>;
}
