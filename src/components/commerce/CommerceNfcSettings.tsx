"use client";
import React, { useState } from "react";
import { FlaskConical, Nfc } from "lucide-react";
import { z } from "zod";
import type { NfcSettings } from "@/domain/commerce/nfc";
import { DEFAULT_NFC_POLICY, type NfcPolicy } from "@/domain/commerce/nfc-policy";

export function CommerceNfcSettings({ value, onChange, policy = DEFAULT_NFC_POLICY, entitled = true }: { value: NfcSettings; onChange: (patch: NfcSettings) => void; policy?: NfcPolicy; entitled?: boolean }) {
  const [emails, setEmails] = useState((value.nfcTestEmails ?? []).join(", "));
  const invalid = emails.split(/[\s,;]+/).filter(Boolean).some(email => !z.string().email().safeParse(email).success);
  return <section className="space-y-4 border-y border-zinc-800 py-4" aria-label="Configuração do Meu NFC">
    <label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" className="mt-1" disabled={!entitled && !value.nfcEnabled} checked={value.nfcEnabled ?? false} onChange={event => onChange({ nfcEnabled: event.target.checked })}/><span><strong className="flex items-center gap-2"><Nfc size={18}/>Habilitar Meu NFC nesta loja</strong><small className="mt-1 block text-zinc-400">{!entitled ? "Contrate o módulo acima ou solicite um teste ao superadmin. " : ""}Marque também quais produtos possuem NFC. Clientes podem preparar páginas antes de comprar; a ativação definitiva exige uma compra NFC com pagamento confirmado.</small></span></label>
    <div className="grid items-start gap-4 sm:grid-cols-[minmax(180px,1fr)_minmax(0,2fr)]">
      <label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" className="mt-1" disabled={!entitled} checked={value.nfcTestMode ?? false} onChange={event => onChange({ nfcTestMode: event.target.checked, ...(event.target.checked && !value.nfcEnabled ? { nfcEnabled: true } : {}) })}/><span><strong className="flex items-center gap-2"><FlaskConical size={17}/>Modo de teste restrito</strong><small className="mt-1 block text-zinc-400">Somente contas com e-mail autorizado acessam o editor. Ao marcar, o NFC da loja também é habilitado. Links de teste expiram em {policy.testDays} dias.</small></span></label>
      <label className="grid min-w-0 gap-2 text-sm">E-mails autorizados para teste<textarea rows={2} disabled={!value.nfcEnabled} value={emails} aria-invalid={invalid} maxLength={13000} placeholder="pessoa@empresa.com.br, equipe@empresa.com.br" className="min-w-0 w-full resize-y rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100" onChange={event => { setEmails(event.target.value); onChange({ nfcTestEmails: event.target.value.split(/[\s,;]+/).map(email => email.trim().toLowerCase()).filter(Boolean) }); }}/><small className={invalid ? "text-amber-300" : "text-zinc-400"}>{invalid ? "Confira o formato dos e-mails antes de salvar." : "Separe por vírgula, ponto e vírgula ou quebra de linha. Até 50 e-mails; a lista não fica pública."}</small></label>
    </div>
    <p className="text-xs leading-6 text-zinc-400">Limites: {policy.freeProjects} projetos sem ativação e até {policy.accountPages} páginas por conta. Uma unidade NFC paga libera uma página com {policy.hostingMonths} meses de hospedagem. Simulações e pagamentos de teste não liberam ativações. Desativar novas vendas do módulo não cancela os prazos das páginas já compradas.</p>
  </section>;
}
