"use client";
import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, ChevronLeft, ChevronRight, Clock3, ExternalLink, Filter, Lightbulb, Loader2, MessageSquareText, RefreshCw, Save, Smile, UserRound } from "lucide-react";
import { feedbackExperiences, feedbackPages, feedbackSources, feedbackStatuses, feedbackTopics, type FeedbackEntry, type FeedbackEvent, type FeedbackQuery, type FeedbackWorkspace } from "@/domain/commerce/feedback";
import { LibraryDialog } from "./LibraryUI";
import { storeRequest } from "./store-http";
import s from "./commerce-feedback.module.css";

const initialQuery: FeedbackQuery = { days: "30", status: "all", experience: "all", topic: "all", journey: "all", page: 1 };
const date = (value: string) => new Date(value).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
const journey = { general: "Durante a navegação", order: "Após a compra", quote: "Após o orçamento" };
type Detail = { entry: FeedbackEntry; events: FeedbackEvent[] };
export function CommerceFeedback() {
  const [query, setQuery] = useState(initialQuery), [data, setData] = useState<FeedbackWorkspace | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState(""), [revision, reload] = useState(0);
  const [detail, setDetail] = useState<Detail | null>(null), [detailLoading, setDetailLoading] = useState(false), [detailError, setDetailError] = useState(""), [saving, setSaving] = useState(false), [saved, setSaved] = useState(false);
  const [status, setStatus] = useState<FeedbackEntry["status"]>("new"), [assignee, setAssignee] = useState(""), [note, setNote] = useState("");
  const detailSequence = useRef(0), saveLock = useRef(false);
  const queryKey = new URLSearchParams(Object.entries(query).map(([key, value]) => [key, String(value)])).toString();
  useEffect(() => {
    let active = true; setLoading(true); setError("");
    void storeRequest(`/api/commerce/admin/feedback?${queryKey}`).then(result => { if (active) setData(result); }).catch(cause => { if (active) { setData(null); setError(cause instanceof Error ? cause.message : "Não foi possível consultar as avaliações."); } }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [queryKey, revision]);
  useEffect(() => () => { detailSequence.current++; }, []);
  function filter(patch: Partial<FeedbackQuery>) { setQuery(current => ({ ...current, ...patch, page: 1 })); }
  async function open(entry: FeedbackEntry, preserveDraft = false) {
    const seq = ++detailSequence.current;
    setDetail({ entry, events: [] }); setDetailLoading(true); setDetailError(""); setSaved(false);
    if (!preserveDraft) { setStatus(entry.status); setAssignee(entry.assigneeId ?? ""); setNote(""); }
    try {
      const next = await storeRequest(`/api/commerce/admin/feedback?id=${entry.id}`) as Detail;
      if (seq !== detailSequence.current) return;
      setDetail(next);
      if (!preserveDraft) { setStatus(next.entry.status); setAssignee(next.entry.assigneeId ?? ""); }
    } catch (cause) { if (seq === detailSequence.current) setDetailError(cause instanceof Error ? cause.message : "Não foi possível abrir o histórico."); }
    finally { if (seq === detailSequence.current) setDetailLoading(false); }
  }
  function close() { if (saveLock.current) return; detailSequence.current++; setDetail(null); }
  async function save(event: React.FormEvent) {
    event.preventDefault(); if (!detail || saveLock.current || detailLoading) return;
    saveLock.current = true; setSaving(true); setDetailError(""); setSaved(false);
    try {
      const next = await storeRequest("/api/commerce/admin/feedback", "POST", { id: detail.entry.id, version: detail.entry.version, status, assigneeId: assignee || null, note }) as Detail;
      setDetail(next); setStatus(next.entry.status); setAssignee(next.entry.assigneeId ?? ""); setNote(""); setSaved(true); reload(value => value + 1);
    } catch (cause) { setDetailError(cause instanceof Error ? cause.message : "Não foi possível salvar. Sua observação continua aqui."); }
    finally { saveLock.current = false; setSaving(false); }
  }
  const summary = data?.summary;
  return <section className={s.workspace} aria-label="Voz do cliente">
    <header className={s.header}><div><h2><MessageSquareText size={22}/>Voz do cliente</h2><p>Experiências, sugestões e oportunidades para melhorar a loja.</p></div><button type="button" className={s.button} disabled={loading} onClick={() => reload(value => value + 1)}><RefreshCw size={16} className={loading ? s.spin : undefined}/>Atualizar</button></header>
    <div className={s.period} role="group" aria-label="Período das avaliações">{(["7", "30", "90", "180"] as const).map(days => <button type="button" key={days} aria-pressed={query.days === days} onClick={() => filter({ days })}>{days} dias</button>)}</div>
    {error ? <p className={s.error} role="alert">{error}</p> : null}
    {summary ? <>
      <div className={s.metrics}>{[
        ["Avaliações recebidas", String(summary.total), "Participação voluntária dos clientes"],
        ["Experiência fácil", summary.total ? `${Math.round(summary.easy / summary.total * 100)}%` : "Sem respostas", `${summary.easy} de ${summary.total} avaliações`],
        ["Algo a melhorar", String(summary.mixed + summary.difficult), `${summary.difficult} relataram dificuldade`],
        ["Novas para analisar", String(summary.new), `${summary.in_progress} em análise · ${summary.resolved} resolvidas`],
      ].map(([label, value, help]) => <article className={s.metric} key={label}><h3>{label}</h3><strong>{value}</strong><small>{help}</small></article>)}</div>
      <div className={s.insights}><section><h3><Lightbulb size={17}/>Onde podemos melhorar</h3>{data!.topics.length ? <div className={s.bars}>{data!.topics.map(topic => <div key={topic.topic}><span>{feedbackTopics[topic.topic]}</span><strong>{topic.count}</strong><span className={s.bar}><span style={{ width: `${topic.count / Math.max(1, ...data!.topics.map(item => item.count)) * 100}%` }}/></span></div>)}</div> : <p className={s.muted}>Nenhuma etapa de dificuldade marcada neste período.</p>}<p className={s.caption}>Uma avaliação pode marcar mais de uma etapa.</p></section>
        <section><h3><UserRound size={17}/>Como conheceram a loja</h3>{data!.sources.length ? <div className={s.bars}>{data!.sources.map(source => <div key={source.source}><span>{feedbackSources[source.source]}</span><strong>{source.count}</strong><span className={s.bar} data-source><span style={{ width: `${source.count / Math.max(1, ...data!.sources.map(item => item.count)) * 100}%` }}/></span></div>)}</div> : <p className={s.muted}>Nenhuma nova resposta de origem neste período.</p>}<p className={s.caption}>Primeira origem declarada por conta ou sessão, registrada no período. Não representa atribuição de anúncios nem contagem de pessoas.</p></section></div>
    </> : null}
    <form className={s.filters} aria-label="Filtrar avaliações" onSubmit={event => event.preventDefault()}><span><Filter size={16}/>Avaliações</span>
      <label>Situação<select value={query.status} onChange={event => filter({ status: event.target.value as FeedbackQuery["status"] })}><option value="all">Todas</option>{Object.entries(feedbackStatuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label>Experiência<select value={query.experience} onChange={event => filter({ experience: event.target.value as FeedbackQuery["experience"] })}><option value="all">Todas</option>{Object.entries(feedbackExperiences).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label>Etapa<select value={query.topic} onChange={event => filter({ topic: event.target.value as FeedbackQuery["topic"] })}><option value="all">Todas</option>{Object.entries(feedbackTopics).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label>Momento<select value={query.journey} onChange={event => filter({ journey: event.target.value as FeedbackQuery["journey"] })}><option value="all">Todos</option>{Object.entries(journey).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
    </form>
    {loading ? <p className={s.loading} role="status"><Loader2 size={18} className={s.spin}/>Consultando avaliações…</p> : data ? <>
      <p className={s.results}>{data.total} {data.total === 1 ? "avaliação encontrada" : "avaliações encontradas"}</p>
      <div className={s.entries}>{data.entries.map(item => <article className={s.entry} key={item.id}>
        <header><span className={s.experience} data-experience={item.experience}><Smile size={16}/>{feedbackExperiences[item.experience]}</span><span className={s.status} data-status={item.status}>{feedbackStatuses[item.status]}</span><time dateTime={item.createdAt}>{date(item.createdAt)}</time></header>
        <div className={s.context}><span>{journey[item.context.journey]}</span><span>{feedbackPages[item.context.page]}</span>{item.source ? <span>Origem: {feedbackSources[item.source]}</span> : null}</div>
        {item.topics.length ? <div className={s.tags}>{item.topics.map(topic => <span key={topic}>{feedbackTopics[topic]}</span>)}</div> : null}
        {item.comment ? <p className={s.comment}>{item.comment}</p> : <p className={s.muted}>Sem comentário escrito.</p>}
        <footer><span><UserRound size={14}/>{item.customerName || "Visitante sem identificação"}{item.assigneeName ? ` · Responsável: ${item.assigneeName}` : ""}</span><button type="button" className={s.button} onClick={() => void open(item)}>Analisar<ArrowRight size={15}/></button></footer>
      </article>)}</div>
      {!data.entries.length ? <div className={s.empty}><MessageSquareText size={30}/><h3>Nenhuma avaliação neste recorte</h3><p>As respostas dos clientes aparecerão aqui.</p></div> : null}
      <nav className={s.pagination} aria-label="Páginas das avaliações"><span>Página {data.page} de {Math.max(1, Math.ceil(data.total / data.pageSize))}</span><div><button type="button" className={s.button} aria-label="Página anterior" title="Página anterior" disabled={data.page <= 1} onClick={() => setQuery(current => ({ ...current, page: current.page - 1 }))}><ChevronLeft size={17}/></button><button type="button" className={s.button} aria-label="Próxima página" title="Próxima página" disabled={data.page * data.pageSize >= data.total} onClick={() => setQuery(current => ({ ...current, page: current.page + 1 }))}><ChevronRight size={17}/></button></div></nav>
    </> : null}
    {detail ? <LibraryDialog title="Analisar avaliação" busy={saving} onClose={close}><div className={s.detail}>
      <span className={s.experience} data-experience={detail.entry.experience}>{feedbackExperiences[detail.entry.experience]}</span><p className={s.muted}>{journey[detail.entry.context.journey]} · {feedbackPages[detail.entry.context.page]} · {date(detail.entry.createdAt)}</p>
      {detail.entry.comment ? <p className={s.detailComment}>{detail.entry.comment}</p> : null}
      {detail.entry.topics.length ? <div className={s.tags}>{detail.entry.topics.map(topic => <span key={topic}>{feedbackTopics[topic]}</span>)}</div> : null}
      {detail.entry.source ? <p className={s.muted}>Origem declarada: {feedbackSources[detail.entry.source]}</p> : null}
      {detail.entry.context.orderId ? <Link className={s.link} href={`/commerce/orders/${detail.entry.context.orderId}`}><ExternalLink size={15}/>Abrir pedido {detail.entry.context.orderId.slice(0, 8).toUpperCase()}</Link> : null}
      {detail.entry.context.quoteId ? <p className={s.muted}>Orçamento da loja #{detail.entry.context.quoteId.slice(0, 8).toUpperCase()}</p> : null}
      <form onSubmit={save} className={s.treatment}><div><label>Situação da avaliação<select aria-label="Situação da avaliação" disabled={saving || detailLoading} value={status} onChange={event => { setStatus(event.target.value as FeedbackEntry["status"]); setSaved(false); }}>{Object.entries(feedbackStatuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label><label>Responsável<select aria-label="Responsável" disabled={saving || detailLoading} value={assignee} onChange={event => { setAssignee(event.target.value); setSaved(false); }}><option value="">Sem responsável</option>{data?.members.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label></div><label>Observação interna<textarea rows={3} maxLength={1500} disabled={saving} value={note} placeholder="O que foi identificado e qual melhoria será feita?" onChange={event => { setNote(event.target.value); setSaved(false); }}/></label>
        {detailError ? <div role="alert" className={s.error}><p>{detailError}</p><button type="button" className={s.button} disabled={saving || detailLoading} onClick={() => void open(detail.entry, true)}><RefreshCw size={15}/>Atualizar sem apagar minha observação</button></div> : null}
        {saved ? <p className={s.success} role="status"><Check size={16}/>Tratamento registrado no histórico.</p> : null}
        <div className={s.detailActions}><button type="button" className={s.button} disabled={saving} onClick={close}><ArrowLeft size={15}/>Voltar</button><button className={`${s.button} ${s.primary}`} disabled={saving || detailLoading}>{saving ? <Loader2 size={16} className={s.spin}/> : <Save size={16}/>}Salvar tratamento</button></div>
      </form>
      <section className={s.history}><h3><Clock3 size={16}/>Histórico da equipe</h3>{detailLoading ? <p role="status">Carregando histórico…</p> : detail.events.map(event => <article key={event.id}><header><strong>{event.actor || "Avaliação recebida"}</strong><time dateTime={event.createdAt}>{date(event.createdAt)}</time></header><p>{feedbackStatuses[event.status]}{event.assignee ? ` · ${event.assignee}` : ""}</p>{event.note ? <p>{event.note}</p> : null}</article>)}</section>
    </div></LibraryDialog> : null}
  </section>;
}
