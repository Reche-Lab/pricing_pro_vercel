"use client";
import React, { useEffect, useId, useRef, useState } from "react";
import { ArrowLeft, CheckCircle2, Copy, Loader2, Mail, MessageCircle, Send, ShieldCheck } from "lucide-react";
import type { StoreSettings } from "@/domain/commerce/schemas";
import { supportRequestSchema, supportTopics, supportWhatsappLink } from "@/domain/commerce/support";
import { formatCheckoutPhone } from "@/domain/commerce/checkout";
import { LibraryDialog } from "./LibraryUI";
import { storeRequest } from "./store-http";
import type { StoreSupportContext } from "./store-support-events";
import styles from "./support.module.css";

export function StoreSupportForm({ api, settings, context, onClose, onBack }: { api: string; settings: StoreSettings; context: StoreSupportContext; onClose: () => void; onBack?: () => void }) {
  const id = useId();
  const [value, setValue] = useState({ name: "", preferred: "whatsapp" as "whatsapp" | "email", whatsapp: "", email: "", topic: "checkout" as keyof typeof supportTopics, message: "", consent: false, website: "" });
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [reference, setReference] = useState(""), [copied, setCopied] = useState(false);
  const requestId = useRef(crypto.randomUUID()), attempted = useRef(false), lock = useRef(false), errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    let active = true;
    void storeRequest(`${api}/support`).then(data => { if (active && !attempted.current && data.contact) setValue(current => ({ ...current, name: current.name || data.contact.name || "", email: current.email || data.contact.email || "", whatsapp: current.whatsapp || formatCheckoutPhone(data.contact.whatsapp || "") })); }).catch(() => {});
    return () => { active = false; };
  }, [api]);
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);
  function update(patch: Partial<typeof value>) {
    if (attempted.current) { requestId.current = crypto.randomUUID(); attempted.current = false; }
    setValue(current => ({ ...current, ...patch })); setError("");
  }
  async function send(event: React.FormEvent) {
    event.preventDefault(); if (lock.current) return;
    const parsed = supportRequestSchema.safeParse({ ...value, requestId: requestId.current, ...context });
    if (!parsed.success) { setError(parsed.error.issues[0]?.message || "Confira os campos informados."); return; }
    lock.current = true; setBusy(true); setError(""); attempted.current = true;
    try { const result = await storeRequest(`${api}/support`, "POST", parsed.data); setReference(result.reference); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível registrar sua mensagem. Tente novamente."); }
    finally { lock.current = false; setBusy(false); }
  }
  const whatsapp = supportWhatsappLink(settings.contactPhone, `Olá! Preciso de ajuda na ${settings.name}.${reference ? ` Minha solicitação é ${reference}.` : ""}`);
  return <LibraryDialog title={reference ? "Sua mensagem chegou à loja" : "Preciso de ajuda com minha compra"} busy={busy} onClose={onClose}>
    {reference ? <section className={styles.success} role="status"><span className={styles.successIcon}><CheckCircle2 size={30}/></span><h3>Vamos ajudar você a continuar</h3><p>Recebemos sua solicitação. A equipe da {settings.name} retornará pelo {value.preferred === "whatsapp" ? "WhatsApp" : "e-mail"} informado.</p><div className={styles.protocol}><small>Seu protocolo</small><strong>{reference}</strong><button title="Copiar protocolo" aria-label="Copiar protocolo" type="button" onClick={() => void navigator.clipboard.writeText(reference).then(() => setCopied(true), () => setError("Não foi possível copiar. Seu protocolo continua visível acima."))}><Copy size={17}/></button></div>{copied ? <small>Protocolo copiado.</small> : null}<p className={styles.muted}>O atendimento não é imediato. Seu carrinho e os dados da compra continuam preservados.</p>{whatsapp ? <a className={styles.primary} href={whatsapp} target="_blank" rel="noopener noreferrer"><MessageCircle size={17}/>Continuar pelo WhatsApp</a> : null}<button className={styles.secondary} type="button" onClick={onClose}>Voltar à loja</button></section> : <form className={styles.form} onSubmit={send}>
      <p>Conte o que aconteceu e como prefere receber nosso retorno. Não é preciso entrar na conta.</p>
      <fieldset disabled={busy} className={styles.fields}>
        <label htmlFor={`${id}-name`}>Seu nome<input id={`${id}-name`} autoComplete="name" maxLength={120} value={value.name} onChange={event => update({ name: event.target.value })} required/></label>
        <fieldset className={styles.preference}><legend>Como prefere receber o retorno?</legend><label><input type="radio" name={`${id}-preferred`} checked={value.preferred === "whatsapp"} onChange={() => update({ preferred: "whatsapp" })}/><MessageCircle size={16}/>WhatsApp</label><label><input type="radio" name={`${id}-preferred`} checked={value.preferred === "email"} onChange={() => update({ preferred: "email" })}/><Mail size={16}/>E-mail</label></fieldset>
        <div className={styles.contactGrid}><label htmlFor={`${id}-phone`}>WhatsApp {value.preferred === "whatsapp" ? "*" : "(opcional)"}<input id={`${id}-phone`} type="tel" autoComplete="tel" maxLength={30} placeholder="(11) 99999-0000" value={value.whatsapp} required={value.preferred === "whatsapp"} onChange={event => { const phone = event.target.value; update({ whatsapp: phone.trim().startsWith("+") && !phone.startsWith("+55") ? phone : formatCheckoutPhone(phone) }); }}/><small>Brasil +55 por padrão; outro país, use +DDI.</small></label><label htmlFor={`${id}-email`}>E-mail {value.preferred === "email" ? "*" : "(opcional)"}<input id={`${id}-email`} type="email" autoComplete="email" maxLength={254} value={value.email} required={value.preferred === "email"} onChange={event => update({ email: event.target.value })}/></label></div>
        <label htmlFor={`${id}-topic`}>Em qual parte precisa de ajuda?<select id={`${id}-topic`} value={value.topic} onChange={event => update({ topic: event.target.value as typeof value.topic })}>{Object.entries(supportTopics).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label htmlFor={`${id}-message`}>O que aconteceu?<textarea id={`${id}-message`} rows={4} minLength={10} maxLength={2000} placeholder="Por exemplo: escolhi o frete, mas não consegui continuar para o pagamento." value={value.message} required onChange={event => update({ message: event.target.value })}/><small>{value.message.length}/2000 · Não envie senha, código de acesso, CPF ou dados de cartão.</small></label>
        <div className={styles.trap} aria-hidden="true"><label htmlFor={`${id}-website`}>Website<input id={`${id}-website`} tabIndex={-1} autoComplete="off" value={value.website} onChange={event => update({ website: event.target.value })}/></label></div>
        <label className={styles.consent}><input type="checkbox" checked={value.consent} required onChange={event => update({ consent: event.target.checked })}/><span>Autorizo a {settings.name} a retornar pelo contato informado para tratar desta solicitação.</span></label>
      </fieldset>
      <p className={styles.privacy}><ShieldCheck size={15}/>Seus contatos ficam com a equipe da loja. Este formulário não é enviado à inteligência artificial.</p>
      {error ? <p ref={errorRef} tabIndex={-1} role="alert" className={styles.error}>{error}</p> : null}
      <div className={styles.actions}><button type="submit" className={styles.primary} disabled={busy}>{busy ? <Loader2 size={17} className={styles.spin}/> : <Send size={17}/>} {busy ? "Registrando sua mensagem…" : "Enviar solicitação à loja"}</button></div>
      {error && whatsapp ? <a className={styles.secondary} href={whatsapp} target="_blank" rel="noopener noreferrer"><MessageCircle size={16}/>Falar diretamente pelo WhatsApp</a> : null}
      {onBack ? <button type="button" disabled={busy} className={styles.back} onClick={onBack}><ArrowLeft size={15}/>Voltar ao assistente</button> : null}
    </form>}
    {reference && error ? <p ref={errorRef} tabIndex={-1} role="alert" className={styles.error}>{error}</p> : null}
  </LibraryDialog>;
}
