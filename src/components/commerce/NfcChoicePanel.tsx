"use client";
import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, ExternalLink, Nfc } from "lucide-react";
import { nfcChoiceSchema, nfcHttpsUrl, nfcLineLabel, nfcProjectIsLive, type NfcChoice, type NfcProject } from "@/domain/commerce/nfc";
import { storeRequest } from "./store-http";
import s from "./nfc.module.css";
export function NfcChoicePanel({ value, api, base, disabled, onChange, onPendingChange }: { value?: NfcChoice; api: string; base: string; disabled?: boolean; onChange: (choice: NfcChoice) => void | Promise<unknown>; onPendingChange?: (pending: boolean) => void }) {
  const [mode, setMode] = useState(value?.mode ?? "home"), [source, setSource] = useState<"external" | "page">(value?.mode === "team" ? value.source : "external");
  const [url, setUrl] = useState(value?.mode === "team" ? value.url ?? "" : ""), [projectId, setProjectId] = useState(value?.mode === "team" && value.source === "page" ? value.projectId : "");
  const [projects, setProjects] = useState<NfcProject[]>([]), [confirmed, setConfirmed] = useState(value?.mode === "team"), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const selected = projects.find(project => project.id === projectId);
  const candidate = mode === "home" ? { mode: "home" } : source === "external" ? { mode, source, url: url.trim() } : { mode, source, projectId, url: selected?.url ?? url };
  const parsedCandidate = nfcChoiceSchema.safeParse(candidate), parsedValue = nfcChoiceSchema.safeParse(value ?? { mode: "home" });
  const pending = !parsedCandidate.success || !parsedValue.success || JSON.stringify(parsedCandidate.data) !== JSON.stringify(parsedValue.data);
  const callback = useRef(onPendingChange); callback.current = onPendingChange;
  useEffect(() => { callback.current?.(pending); return () => callback.current?.(false); }, [pending]);
  async function load() { try { const result = await storeRequest<{ projects: NfcProject[] }>(`${api}/nfc`); setProjects(result.projects.filter(project => project.published)); setError(""); } catch (e) { setError(e instanceof Error ? e.message : "Entre na conta para selecionar uma página."); } }
  useEffect(() => { if (mode === "team" && source === "page") void load(); }, [api, mode, source]); // eslint-disable-line react-hooks/exhaustive-deps
  async function apply() {
    const parsed = nfcChoiceSchema.safeParse(candidate);
    if (!parsed.success) { setError(parsed.error.issues[0].message); return; }
    setBusy(true); setError("");
    try { await onChange(parsed.data); setConfirmed(parsed.data.mode === "team"); }
    catch (e) { setError(e instanceof Error ? e.message : "Não foi possível salvar esta escolha."); }
    finally { setBusy(false); }
  }
  return <section className={`${s.area} ${s.choice}`} aria-label="Configuração NFC do item"><h3 className="flex items-center gap-2"><Nfc size={18}/>Como deseja receber seu NFC?</h3><p className={s.muted}>Todas as unidades deste grupo usam a mesma escolha. Para links diferentes, adicione o produto novamente ou configure cada grupo no carrinho.</p><fieldset disabled={disabled || busy} className={s.form}>
    <label className={s.radio}><input type="radio" checked={mode === "home"} onChange={() => { setMode("home"); setUrl(""); setProjectId(""); setConfirmed(false); }}/><span>Quero gravar em casa<small>Tag sem conteúdo e regravável. Compre sem link; use o guia quando receber.</small></span></label>
    <label className={s.radio}><input type="radio" checked={mode === "team"} onChange={() => { setMode("team"); setConfirmed(false); }}/><span>Quero receber já gravado<small>A equipe gravará o endereço que você conferir abaixo.</small></span></label>
    {mode === "team" ? <><label>Destino do NFC<select aria-label="Destino do NFC" value={source} onChange={event => { setSource(event.target.value as typeof source); setUrl(""); setProjectId(""); setConfirmed(false); }}><option value="external">Usar um link que já tenho</option><option value="page">Uma página publicada da minha conta</option></select></label>{source === "external" ? <label>Link HTTPS para gravar<input type="url" value={url} maxLength={1000} placeholder="https://..." onChange={event => { setUrl(event.target.value); setConfirmed(false); }}/></label> : <><label>Página publicada<select aria-label="Página publicada" value={projectId} onChange={event => { const page = projects.find(page => page.id === event.target.value); setProjectId(page?.id ?? ""); setUrl(page?.url ?? ""); setConfirmed(false); }}><option value="">Selecione uma página</option>{projects.map(project => <option key={project.id} value={project.id}>{project.published?.title}</option>)}</select></label><div className={s.actions}><Link className={s.button} href={`${base}/nfc/meus`}>Entrar ou criar minha página</Link><button className={s.button} type="button" onClick={() => void load()}>Atualizar páginas</button></div></>}
      {nfcHttpsUrl.safeParse(candidate.url).success ? <><p className={s.url}>{candidate.url}</p><a className={s.button} href={source === "page" && selected && !nfcProjectIsLive(selected) ? `${base}/nfc/meus?projeto=${selected.id}` : candidate.url} target="_blank" rel="noopener noreferrer">{source === "page" && selected && !nfcProjectIsLive(selected) ? "Conferir prévia privada" : "Abrir para conferir"}<ExternalLink size={16}/></a></> : null}
      {source === "page" && selected && !nfcProjectIsLive(selected) ? <p className={s.notice}>Página preparada para sua compra. O endereço público será ativado quando o pagamento do produto NFC for confirmado. Confira o conteúdo em Minhas páginas NFC.</p> : null}
      <label className={s.radio}><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)}/><span>Conferi o endereço completo. Quero esse link em todas as unidades deste grupo.</span></label>
    </> : null}
    {pending ? <><p className={s.notice} role="status">Escolha ainda não aplicada. Confirme abaixo antes de continuar.</p><button type="button" className={`${s.button} ${s.primary}`} disabled={disabled || busy || !nfcChoiceSchema.safeParse(candidate).success || mode === "team" && (!confirmed || source === "page" && !selected)} onClick={() => void apply()}><Check size={17}/>{busy ? "Salvando…" : "Aplicar opção NFC"}</button></> : <p className={s.muted}>Opção salva: {nfcLineLabel(value)}</p>}
    {error ? <p className={s.error} role="alert">{error}</p> : null}
  </fieldset></section>;
}
