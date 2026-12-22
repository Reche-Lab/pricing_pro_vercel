"use client";
import React, { useEffect, useId, useRef, useState } from "react";
import { ArrowRight, Check, CheckCircle2, Lightbulb, LifeBuoy, Loader2, MessageSquareText, Send, Smile, ThumbsUp, X } from "lucide-react";
import { feedbackContextKey, feedbackExperiences, feedbackRequestSchema, feedbackSources, feedbackTopics, type FeedbackContext, type FeedbackEntry } from "@/domain/commerce/feedback";
import { LibraryDialog } from "./LibraryUI";
import { storeRequest } from "./store-http";
import { openStoreSupport } from "./store-support-events";
import { openStoreFeedback } from "./store-feedback-events";
import styles from "./feedback.module.css";

export function feedbackPreferencesUrl(api: string, context: FeedbackContext) {
  return `${api}/feedback?${new URLSearchParams({ journey: context.journey, page: context.page, ...(context.orderId ? { orderId: context.orderId } : {}), ...(context.quoteId ? { quoteId: context.quoteId } : {}) })}`;
}
const icons = { easy: ThumbsUp, mixed: Lightbulb, difficult: LifeBuoy };
function ExperienceChoices({ selected, onSelect, name, disabled, invitation = false }: { selected?: FeedbackEntry["experience"]; onSelect: (value: FeedbackEntry["experience"]) => void; name: string; disabled?: boolean; invitation?: boolean }) {
  return <div className={styles.experiences}>{Object.entries(feedbackExperiences).map(([value, label]) => {
    const key = value as FeedbackEntry["experience"], Icon = icons[key];
    if (invitation) return <button type="button" key={key} data-experience={key} onClick={() => onSelect(key)}><Icon size={18} aria-hidden="true"/><span>{label}</span></button>;
    return <label key={value} data-selected={selected === value} data-experience={value}><input type="radio" name={name} checked={selected === value} disabled={disabled} onChange={() => onSelect(key)}/><Icon size={18} aria-hidden="true"/><span>{label}</span></label>;
  })}</div>;
}
export function StoreFeedbackPrompt({ api, context }: { api: string; context: FeedbackContext }) {
  const [visible, setVisible] = useState(false), id = useId();
  const key = feedbackContextKey(context), storageKey = `commerce-feedback-dismiss:${api}:${key}`;
  useEffect(() => {
    let active = true, answeredHere = false;
    setVisible(false);
    try { if (sessionStorage.getItem(storageKey)) return; } catch { /* Optional dismissal works in memory. */ }
    void storeRequest(feedbackPreferencesUrl(api, context)).then(data => { if (active && !answeredHere) setVisible(!data.answered); }).catch(() => {});
    const sent = (event: Event) => { const detail = (event as CustomEvent<{ api: string; context: FeedbackContext }>).detail; if (detail?.api === api && feedbackContextKey(detail.context) === key) { answeredHere = true; setVisible(false); } };
    window.addEventListener("commerce:feedback-sent", sent);
    return () => { active = false; window.removeEventListener("commerce:feedback-sent", sent); };
  // Context is represented by its stable page/journey/reference key.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, key, storageKey]);
  if (!visible) return null;
  return <section className={styles.prompt} aria-label="Avaliação da experiência"><div className={styles.promptHeading}><span><MessageSquareText size={18}/><strong>{context.journey === "quote" ? "Foi fácil montar seu orçamento?" : "Foi fácil fazer seu pedido?"}</strong></span><button type="button" className={styles.icon} title="Agora não" aria-label="Dispensar avaliação" onClick={() => { setVisible(false); try { sessionStorage.setItem(storageKey, "1"); } catch { /* Dismiss without storage. */ } }}><X size={17}/></button></div><ExperienceChoices invitation name={id} onSelect={experience => openStoreFeedback({ api, context, experience })}/></section>;
}
export function StoreFeedbackDialog({ api, context, initialExperience, onClose, onHelp }: { api: string; context: FeedbackContext; initialExperience?: FeedbackEntry["experience"]; onClose: () => void; onHelp: () => void }) {
  const id = useId();
  const [experience, setExperience] = useState(initialExperience), [source, setSource] = useState<FeedbackEntry["source"]>(null);
  const [knownSource, setKnownSource] = useState<FeedbackEntry["source"]>(null), [topics, setTopics] = useState<FeedbackEntry["topics"]>([]), [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false), [loading, setLoading] = useState(true), [sent, setSent] = useState(false), [error, setError] = useState(""), [website, setWebsite] = useState("");
  const requestId = useRef(crypto.randomUUID()), attempted = useRef(false), lock = useRef(false), alert = useRef<HTMLParagraphElement>(null);
  useEffect(() => { let active = true; void storeRequest(feedbackPreferencesUrl(api, context)).then(data => { if (active) { setKnownSource(data.source ?? null); if (data.answered) setSent(true); } }).catch(() => {}).finally(() => { if (active) setLoading(false); }); return () => { active = false; }; }, [api, context]);
  useEffect(() => { if (error) alert.current?.focus(); }, [error]);
  function editing() { if (attempted.current) { requestId.current = crypto.randomUUID(); attempted.current = false; } setError(""); }
  async function send(event: React.FormEvent) {
    event.preventDefault(); if (lock.current) return;
    const parsed = feedbackRequestSchema.safeParse({ requestId: requestId.current, experience, source: knownSource ? null : source, topics, comment, context, website });
    if (!parsed.success) { setError(experience ? parsed.error.issues[0]?.message ?? "Confira sua avaliação." : "Escolha como foi sua experiência."); return; }
    lock.current = true; attempted.current = true; setBusy(true); setError("");
    try { await storeRequest(`${api}/feedback`, "POST", parsed.data); setSent(true); window.dispatchEvent(new CustomEvent("commerce:feedback-sent", { detail: { api, context } })); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível enviar. Sua avaliação continua aqui para tentar novamente."); }
    finally { lock.current = false; setBusy(false); }
  }
  return <LibraryDialog title={sent ? "Obrigado por nos ajudar a melhorar" : "Sua experiência faz a diferença"} busy={busy} onClose={onClose} footer={!sent ? <div className={styles.formActions}><button type="button" className={styles.secondary} disabled={busy} onClick={onClose}>Agora não</button><button type="submit" form={`${id}-feedback`} className={styles.primary} disabled={busy || loading}>{busy ? <Loader2 size={17} className={styles.spin}/> : <Send size={17}/>} {busy ? "Enviando…" : "Enviar avaliação"}</button></div> : undefined}>
    {sent ? <section className={styles.success} role="status"><CheckCircle2 size={38}/><h3>Sua opinião chegou à equipe</h3><p>Obrigado por dedicar esse momento. Vamos usar seu retorno para melhorar a loja.</p><button type="button" className={styles.primary} onClick={onClose}><Check size={17}/>Continuar na loja</button><button type="button" className={styles.secondary} onClick={onHelp}><LifeBuoy size={17}/>Também preciso de ajuda</button></section> : <form id={`${id}-feedback`} onSubmit={send} className={styles.form}>
      <fieldset disabled={busy}><legend>{context.journey === "quote" ? "Foi fácil montar seu orçamento?" : context.journey === "order" ? "Foi fácil fazer seu pedido?" : "Como está sendo sua experiência na loja?"}</legend><ExperienceChoices name={`${id}-experience`} selected={experience} onSelect={value => { editing(); setExperience(value); if (value === "easy") setTopics([]); }}/></fieldset>
      {experience && experience !== "easy" ? <fieldset disabled={busy}><legend>Em qual parte podemos melhorar? <small>Opcional</small></legend><div className={styles.topics}>{Object.entries(feedbackTopics).map(([key, label]) => <label key={key}><input type="checkbox" checked={topics.includes(key as FeedbackEntry["topics"][number])} onChange={event => { editing(); setTopics(current => event.target.checked ? [...current, key as FeedbackEntry["topics"][number]] : current.filter(item => item !== key)); }}/><span>{label}</span></label>)}</div><button type="button" className={styles.help} onClick={onHelp}><LifeBuoy size={16}/>Preciso de ajuda agora<ArrowRight size={15}/></button></fieldset> : null}
      {loading ? <p className={styles.muted} role="status"><Loader2 size={15} className={styles.spin}/>Preparando sua avaliação…</p> : !knownSource ? <fieldset disabled={busy}><legend>Como você conheceu a loja? <small>Opcional</small></legend><div className={styles.sources}>{Object.entries(feedbackSources).map(([key, label]) => <label key={key} data-selected={source === key}><input type="radio" name={`${id}-source`} checked={source === key} onChange={() => { editing(); setSource(key as FeedbackEntry["source"]); }}/><span>{label}</span></label>)}</div></fieldset> : null}
      <label className={styles.comment} htmlFor={`${id}-comment`}><span>O que podemos melhorar? <small>Opcional</small></span><textarea id={`${id}-comment`} rows={3} maxLength={500} disabled={busy} placeholder="Sua sugestão ou o que fez falta para você." value={comment} onChange={event => { editing(); setComment(event.target.value); }}/><small>{comment.length}/500 · Não envie documentos, senhas ou dados de cartão.</small></label>
      <div className={styles.trap} aria-hidden="true"><label>Website<input tabIndex={-1} autoComplete="off" value={website} onChange={event => { editing(); setWebsite(event.target.value); }}/></label></div>
      <p className={styles.muted}>Avaliação privada para a equipe da loja{context.journey !== "general" ? `, vinculada a este ${context.journey === "order" ? "pedido" : "orçamento"}` : ". Se estiver identificado, fica vinculada à sua conta"}. Não é publicada nem enviada ao Google ou à IA. Para receber atendimento, use a opção de ajuda.</p>
      {error ? <p ref={alert} tabIndex={-1} role="alert" className={styles.error}>{error}</p> : null}
    </form>}
  </LibraryDialog>;
}
export function StoreFeedbackHelp({ api, context, onClose, onFeedback, onAssistant, onHelp }: { api: string; context: FeedbackContext; onClose: () => void; onFeedback: () => void; onAssistant?: () => void; onHelp?: () => void }) {
  return <LibraryDialog title="Como podemos ajudar?" onClose={onClose}><div className={styles.helpOptions}>
    <button type="button" onClick={() => { if (onHelp) { onHelp(); return; } onClose(); openStoreSupport(api, { location: context.page === "order" ? "order" : context.page === "quote" ? "quote" : context.page === "product" ? "product" : context.page === "cart" ? "cart" : context.page === "checkout" ? "checkout" : "other", ...(context.orderId ? { orderId: context.orderId } : {}) }); }}><LifeBuoy size={23}/><span><strong>Preciso de ajuda agora</strong><small>Falar com a equipe sobre minha compra.</small></span><ArrowRight size={18}/></button>
    {onAssistant ? <button type="button" onClick={onAssistant}><MessageSquareText size={23}/><span><strong>Consultar o assistente virtual</strong><small>Tirar dúvidas com a ajuda da IA.</small></span><ArrowRight size={18}/></button> : null}
    <button type="button" onClick={onFeedback}><Smile size={23}/><span><strong>Quero sugerir uma melhoria</strong><small>Contar como foi minha experiência na loja.</small></span><ArrowRight size={18}/></button>
  </div></LibraryDialog>;
}
