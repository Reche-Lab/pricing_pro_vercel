"use client";
import React, { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Check, Copy, Download, Eye, ImagePlus, Loader2, Plus, Save, Send, Trash2, X } from "lucide-react";
import { newNfcDocument, nfcActivationLabel, nfcDocumentSchema, nfcProjectIsLive, type NfcDocument, type NfcProject } from "@/domain/commerce/nfc";
import { storeRequest } from "./store-http";
import { NfcPageView } from "./NfcPageView";
import s from "./nfc.module.css";
import { DEFAULT_NFC_POLICY, nfcPolicySchema, nfcTerms, type NfcPolicy } from "@/domain/commerce/nfc-policy";

export function NfcManager({ api, demo = false, onSignIn, initialPolicy = DEFAULT_NFC_POLICY }: { api: string; demo?: boolean; onSignIn?: () => void; initialPolicy?: NfcPolicy }) {
  const endpoint = `${api}/nfc`;
  const [projects, setProjects] = useState<NfcProject[] | null>(null), [selected, setSelected] = useState<NfcProject | null>(null), [draft, setDraft] = useState<NfcDocument | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [message, setMessage] = useState(""), [mode, setMode] = useState("edit");
  const [testMode, setTestMode] = useState(false), [demoImages, setDemoImages] = useState<Record<string, string>>({});
  const [policy, setPolicy] = useState(initialPolicy);
  const [savedPreview, setSavedPreview] = useState<{ draft: NfcDocument; image?: string } | null>(null);
  const previewKey = `commerce-nfc-preview:${api}`;
  const [intent, setIntent] = useState<"publish" | "unpublish" | "delete" | NfcProject | null>(null);
  const dialog = useRef<HTMLDialogElement>(null), trigger = useRef<HTMLElement | null>(null);
  const dirty = Boolean(draft && selected && JSON.stringify(draft) !== JSON.stringify(selected.draft));
  const valid = draft ? nfcDocumentSchema.safeParse(draft) : null;
  const live = selected ? nfcProjectIsLive(selected) : false;
  function apply(project: NfcProject) { setSelected(project); setDraft(structuredClone(project.draft)); setProjects(rows => [project, ...(rows ?? []).filter(row => row.id !== project.id)]); }
  async function load() { setError(""); try { const result = await storeRequest<{ projects: NfcProject[] }>(endpoint); setProjects(result.projects); const latest = result.projects.find(project => project.id === selected?.id); if (latest && latest.version !== selected?.version) { if (dirty) setIntent(latest); else apply(latest); } } catch (e) { setError(e instanceof Error ? e.message : "Não foi possível abrir suas páginas."); } }
  useEffect(() => {
    if (demo) { setProjects([]); return; }
    try {
      const raw = sessionStorage.getItem(previewKey);
      if (raw) { const cached = JSON.parse(raw), parsed = nfcDocumentSchema.safeParse(cached.draft); if (parsed.success) setSavedPreview({ draft: { ...parsed.data, imageId: null }, ...(typeof cached.image === "string" && cached.image.length <= 4200000 && /^data:image\/(png|jpeg|webp);base64,/.test(cached.image) ? { image: cached.image } : {}) }); }
    } catch { /* A local preview is optional; account access must still work. */ }
    let active = true;
    void storeRequest<{ projects: NfcProject[]; testMode?: boolean; policy?: unknown }>(endpoint).then(result => {
      if (!active) return; setProjects(result.projects); setTestMode(Boolean(result.testMode));
      const parsedPolicy = nfcPolicySchema.safeParse(result.policy ?? {}); if (parsedPolicy.success) setPolicy(parsedPolicy.data);
      const requested = result.projects.find(project => project.id === new URLSearchParams(window.location.search).get("projeto"));
      if (requested) { setSelected(requested); setDraft(structuredClone(requested.draft)); setMode("preview"); }
    }).catch(e => { if (active) setError(e instanceof Error ? e.message : "Não foi possível abrir suas páginas."); });
    return () => { active = false; };
  }, [endpoint, demo, previewKey]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn); return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  useEffect(() => {
    if (!intent) return;
    trigger.current = document.activeElement as HTMLElement;
    dialog.current?.showModal?.();
    const previous = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; trigger.current?.focus(); };
  }, [intent]);
  async function work(fn: () => Promise<void>) { if (busy) return; setBusy(true); setError(""); setMessage(""); try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : "Não foi possível salvar. Tente novamente."); } finally { setBusy(false); } }
  async function saveDraft() {
    if (!selected || !draft) throw new Error("Selecione uma página.");
    const parsed = nfcDocumentSchema.safeParse(draft);
    if (!parsed.success) throw new Error(parsed.error.issues[0].message);
    if (!dirty) return selected;
    if (demo) { const project = { ...selected, draft: parsed.data, version: selected.version + 1 }; apply(project); return project; }
    const { project } = await storeRequest<{ project: NfcProject }>(`${endpoint}/${selected.id}`, "PUT", { action: "save", version: selected.version, draft: parsed.data });
    apply(project); return project;
  }
  function update(patch: Partial<NfcDocument>) { setDraft(current => current ? { ...current, ...patch } : current); setMessage(""); }
  function signIn() {
    if (draft) {
      const parsed = nfcDocumentSchema.safeParse(draft);
      if (!parsed.success) { setError("Confira os campos da prévia antes de levá-la para sua conta."); return; }
      try { sessionStorage.setItem(previewKey, JSON.stringify({ draft: { ...parsed.data, imageId: null }, image: draft.imageId ? demoImages[draft.imageId] : undefined })); }
      catch { setError("O navegador não conseguiu guardar a prévia. Entre na conta para criar e salvar seu projeto."); }
    }
    onSignIn?.();
  }
  async function importPreview() {
    if (!savedPreview) return;
    const created = await storeRequest<{ project: NfcProject }>(endpoint, "POST", { template: savedPreview.draft.template }); apply(created.project);
    const saved = await storeRequest<{ project: NfcProject }>(`${endpoint}/${created.project.id}`, "PUT", { action: "save", version: created.project.version, draft: savedPreview.draft }); apply(saved.project);
    setSavedPreview(null); try { sessionStorage.removeItem(previewKey); } catch { /* Already persisted in the account. */ }
    if (savedPreview.image) {
      const mimeType = savedPreview.image.slice(5, savedPreview.image.indexOf(";")), fileSize = atob(savedPreview.image.split(",")[1]).length;
      try { const result = await storeRequest<{ project: NfcProject }>(`${endpoint}/${saved.project.id}/image`, "POST", { version: saved.project.version, fileName: `previa.${mimeType.split("/")[1]}`, mimeType, fileSize, dataUrl: savedPreview.image }); apply(result.project); }
      catch { setError("Os textos da prévia foram salvos. Envie a imagem novamente pelo campo Foto ou capa."); }
    }
    setMessage("Prévia guardada na sua conta como projeto privado.");
  }
  async function image(file: File | undefined) {
    if (!file || !selected) return;
    await work(async () => {
      if (file.size > 3145728 || !["image/png", "image/jpeg", "image/webp"].includes(file.type)) throw new Error("Envie PNG, JPEG ou WebP de até 3 MB.");
      const saved = await saveDraft();
      const dataUrl = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error("Não foi possível ler a imagem.")); reader.readAsDataURL(file); });
      if (demo) {
        const id = crypto.randomUUID(); setDemoImages(current => { const images = { ...current }; if (saved.draft.imageId) delete images[saved.draft.imageId]; images[id] = dataUrl; return images; });
        apply({ ...saved, draft: { ...saved.draft, imageId: id } }); setMessage("Imagem adicionada à prévia neste dispositivo. Entre na conta para guardar seu projeto."); return;
      }
      const { project } = await storeRequest<{ project: NfcProject }>(`${endpoint}/${saved.id}/image`, "POST", { version: saved.version, fileName: file.name, mimeType: file.type, fileSize: file.size, dataUrl });
      apply(project); setMessage("Imagem salva no rascunho. Publique para atualizar a página pública.");
    });
  }
  function reorder(index: number, delta: number) {
    if (!draft) return; const links = [...draft.links]; [links[index], links[index + delta]] = [links[index + delta], links[index]]; update({ links });
  }
  function publicationMessage(project: NfcProject) {
    if (project.activation?.status === "test") return `Teste publicado por até ${policy.testDays} dias. O link e o QR ainda não são definitivos.`;
    if (nfcProjectIsLive(project)) return "Página publicada. Seu link e QR Code estão prontos.";
    return "Página preparada e privada. O link e o QR definitivos serão liberados após o pagamento de uma compra NFC.";
  }
  return <div className={s.area}><header className={s.heading}><h1>{demo ? "Experimente criar seu NFC" : "Minhas páginas NFC"}</h1><p>{demo ? "Explore os modelos e a prévia sem entrar na conta. Nada é publicado ou enviado ao servidor nesta demonstração." : "Prepare sua página antes de comprar. O link e o QR definitivos são liberados com uma compra NFC paga e continuam iguais nas próximas atualizações."}</p></header>
    {demo ? <p className={s.notice}>Prévia local, sem gravação na sua conta. <button type="button" className={s.button} onClick={signIn}>Entrar para salvar meu projeto</button></p> : <p className={s.notice}>{testMode ? `Acesso autorizado de teste: as publicações duram ${policy.testDays} dias e não liberam uma ativação definitiva.` : `Uma unidade NFC com pagamento confirmado libera uma página com ${policy.hostingMonths} meses de hospedagem. Sem compra, mantenha até ${policy.freeProjects} projetos privados para experimentar.`}</p>}
    <details className={s.notice}><summary className="cursor-pointer">Validade, renovação e projetos sem compra</summary><p className="mt-3 text-sm leading-6">{nfcTerms(policy)}</p></details>
    {!demo && savedPreview ? <section className={`${s.notice} mt-4`}><p>Há uma prévia criada neste dispositivo. Deseja guardá-la nesta conta?</p><div className={s.actions}><button type="button" className={`${s.button} ${s.primary}`} disabled={busy} onClick={() => void work(importPreview)}><Save size={16}/>Guardar prévia na minha conta</button><button type="button" className={s.button} onClick={() => { setSavedPreview(null); try { sessionStorage.removeItem(previewKey); } catch { /* Optional local storage. */ } }}>Descartar prévia local</button></div></section> : null}
    {error ? <p className={s.error} role="alert">{error} <button type="button" className={s.button} disabled={busy} onClick={() => void load()}>Atualizar lista</button></p> : null}
    {message ? <p className={s.status} role="status">{message}</p> : null}
    {!projects && !error ? <p className={s.muted} role="status">Abrindo suas páginas…</p> : null}
    <div className={s.actions} aria-label="Criar página NFC">{([{ key: "card", name: "Cartão de visita" }, { key: "links", name: "Página de links" }, { key: "message", name: "Mensagem ou convite" }] as const).map(template => <button type="button" key={template.key} className={s.button} disabled={busy || dirty || demo && (projects?.length ?? 0) >= 3} onClick={() => void work(async () => { if (demo) { apply({ id: crypto.randomUUID(), code: "", url: "", version: 1, draft: newNfcDocument(template.key), published: null, hasChanges: true, publishedAt: null, updatedAt: new Date().toISOString() }); } else { const { project } = await storeRequest<{ project: NfcProject }>(endpoint, "POST", { template: template.key }); apply(project); } setMode("edit"); })}><Plus size={16}/>{template.name}</button>)}</div>
    {projects?.length === 0 ? <p className={s.notice}>Seu primeiro projeto começa acima. Você só torna os dados públicos depois de conferir a prévia e confirmar a publicação.</p> : null}
    <div className={s.projects}>{projects?.map(project => <article key={project.id} className={s.project} data-active={project.id === selected?.id}><div><strong>{project.draft.title}</strong><small>{project.archivedAt ? `Arquivado · recuperação até ${new Date(project.purgeAfter!).toLocaleDateString("pt-BR")}` : project.activation ? nfcActivationLabel(project.activation) : project.published ? "Publicado" : "Rascunho privado"}{project.hasChanges && project.published ? " · alterações no rascunho" : ""}</small>{project.activation?.hostingExpiresAt ? <small>Hospedagem até {new Date(project.activation.hostingExpiresAt).toLocaleDateString("pt-BR")}</small> : project.inactiveDeadline ? <small>Sem compra · previsto para arquivar a partir de {new Date(project.inactiveDeadline).toLocaleDateString("pt-BR")}, após avisos.</small> : null}</div><div className={s.actions}><button className={s.button} type="button" disabled={busy} onClick={() => { if (dirty && project.id !== selected?.id) setIntent(project); else if (project.id !== selected?.id) { apply(project); setMode("edit"); } }}>{project.archivedAt ? "Ver projeto" : "Editar"}</button>{!demo && project.activation?.status !== "active" && !project.activation?.hostingExpiresAt ? <button type="button" className={s.button} disabled={busy || dirty} onClick={() => void work(async () => { const result = await storeRequest<{ project: NfcProject }>(`${endpoint}/${project.id}`, "PUT", { action: project.archivedAt ? "restore" : "keep", version: project.version }); apply(result.project); setMessage("Projeto mantido na conta. O prazo de inatividade foi reiniciado."); })}>{project.archivedAt ? "Restaurar" : "Manter meu projeto"}</button> : null}</div></article>)}</div>
    {selected && !demo ? <div className={s.actions}><a className={s.button} href={`${endpoint}/${selected.id}/export`} download><Download size={16}/>Exportar conteúdo</a>{!selected.activation?.hostingExpiresAt ? <button className={s.button} type="button" disabled={busy} onClick={() => setIntent("delete")}><Trash2 size={16}/>Excluir agora</button> : null}<small className={s.muted}>ID para atendimento: {selected.id}</small></div> : null}
    {selected && draft && !selected.archivedAt ? <>
      <div className={s.actions}><span className={s.status} role="status">{dirty ? "Alterações ainda não salvas" : selected.activation && !live ? "Prévia privada · ativação pendente" : selected.published ? selected.hasChanges ? "Rascunho salvo · falta publicar" : "Página publicada e atualizada" : "Rascunho salvo · privado"}</span><button className={s.button} type="button" disabled={busy || !dirty} onClick={() => { if (demo) signIn(); else void work(async () => { await saveDraft(); setMessage("Rascunho salvo. O conteúdo público não foi alterado."); }); }}><Save size={16}/>Salvar rascunho</button><button className={`${s.button} ${s.primary}`} type="button" disabled={busy || !valid?.success} onClick={() => { if (demo) signIn(); else void work(async () => { await saveDraft(); setIntent("publish"); }); }}><Send size={16}/>{demo ? "Entrar para continuar" : testMode ? "Publicar teste" : selected.activation && !live ? "Preparar / ativar com minha compra" : selected.published ? "Publicar alterações" : "Publicar página"}</button></div>
      {!demo && !live ? <section className={s.notice}><p>Seu endereço está reservado, mas ainda não está público. Prepare a página e selecione-a ao comprar um produto NFC, ou use uma ativação disponível de uma compra já paga.</p><a className={`${s.button} mt-3`} href={`${endpoint}/${selected.id}/qr?preview=1`} download><Download size={16}/>QR da prévia privada</a><small className="mt-2 block">Esse QR exige login na mesma conta e não deve ser gravado no produto. O QR definitivo abrirá sua página pública após a ativação.</small></section> : null}
      {live ? <section aria-label="Compartilhar página publicada">{selected.activation?.status === "test" ? <p className={s.notice}>Teste temporário até {new Date(selected.activation.testExpiresAt!).toLocaleString("pt-BR")}. Use apenas para validação; ainda não é um link definitivo.</p> : null}<p className={s.url}>{selected.url}</p><div className={s.actions}><button className={s.button} type="button" onClick={async () => { try { await navigator.clipboard.writeText(selected.url); setMessage("Link copiado."); } catch { setMessage(`Copie o endereço: ${selected.url}`); } }}><Copy size={16}/>Copiar link</button><a className={s.button} href={selected.url} target="_blank" rel="noopener noreferrer"><Eye size={16}/>Abrir página</a><a className={s.button} href={`${endpoint}/${selected.id}/qr`} download><Download size={16}/>Baixar QR Code</a><button className={s.button} type="button" disabled={busy} onClick={() => setIntent("unpublish")}>Despublicar</button></div></section> : null}
      <div className={s.segment} role="group" aria-label="Editor ou prévia"><button className={s.button} type="button" aria-pressed={mode === "edit"} onClick={() => setMode("edit")}>Editar</button><button className={s.button} type="button" aria-pressed={mode === "preview"} onClick={() => setMode("preview")}>Prévia</button></div>
      <div className={s.workspace} data-view={mode}>
        <form className={`${s.form} ${s.editor}`} onSubmit={event => { event.preventDefault(); if (demo) signIn(); else void work(async () => { await saveDraft(); setMessage("Rascunho salvo."); }); }}>
          <fieldset disabled={busy} className={s.form}><legend className="sr-only">Editar página NFC</legend>
            <label>Título ou nome<input value={draft.title} maxLength={100} required onChange={event => update({ title: event.target.value })}/></label>
            <label>Apresentação curta<textarea value={draft.description} maxLength={500} rows={3} onChange={event => update({ description: event.target.value })}/></label>
            {draft.template === "card" ? <><div className={s.two}><label>Função<input value={draft.role} maxLength={100} onChange={event => update({ role: event.target.value })}/></label><label>Empresa<input value={draft.company} maxLength={100} onChange={event => update({ company: event.target.value })}/></label></div><div className={s.two}><label>E-mail público<input type="email" value={draft.email} maxLength={254} onChange={event => update({ email: event.target.value })}/></label><label>WhatsApp público<input value={draft.phone} maxLength={20} placeholder="+5511999999999" onChange={event => update({ phone: event.target.value })}/></label></div></> : null}
            {draft.template === "message" ? <label>Mensagem ou convite<textarea value={draft.message} maxLength={4000} rows={7} onChange={event => update({ message: event.target.value })}/></label> : null}
            <label>Cor da página<select value={draft.accent} onChange={event => update({ accent: event.target.value as NfcDocument["accent"] })}><option value="cyan">Azul-petróleo</option><option value="green">Verde</option><option value="rose">Rosa</option><option value="ink">Grafite</option></select></label>
            <label><span className="flex items-center gap-2"><ImagePlus size={17}/>Foto ou capa opcional · até 3 MB</span><input type="file" accept="image/png,image/jpeg,image/webp" onChange={event => { void image(event.target.files?.[0]); event.target.value = ""; }}/></label>
            {draft.imageId ? <button className={s.button} type="button" onClick={() => update({ imageId: null })}><Trash2 size={16}/>Remover imagem do rascunho</button> : null}
            <section><h2>{draft.template === "message" ? "Botão de ação opcional" : "Seus botões"}</h2>{draft.links.map((link, index) => <div className={s.linkRow} key={link.id}><label>Nome do botão {index + 1}<input value={link.label} maxLength={60} onChange={event => update({ links: draft.links.map(row => row.id === link.id ? { ...row, label: event.target.value } : row) })}/></label><label>Endereço HTTPS do botão {index + 1}<input type="url" placeholder="https://..." value={link.url} maxLength={1000} onChange={event => update({ links: draft.links.map(row => row.id === link.id ? { ...row, url: event.target.value } : row) })}/></label><div className={s.actions}><button className={s.icon} title="Mover para cima" aria-label={`Mover botão ${index + 1} para cima`} type="button" disabled={index === 0} onClick={() => reorder(index, -1)}><ArrowUp size={17}/></button><button className={s.icon} title="Mover para baixo" aria-label={`Mover botão ${index + 1} para baixo`} type="button" disabled={index === draft.links.length - 1} onClick={() => reorder(index, 1)}><ArrowDown size={17}/></button><button className={s.icon} title="Remover botão" aria-label={`Remover botão ${index + 1}`} type="button" onClick={() => update({ links: draft.links.filter(row => row.id !== link.id) })}><Trash2 size={17}/></button></div></div>)}<button className={s.button} type="button" disabled={draft.links.length >= (draft.template === "message" ? 1 : 12)} onClick={() => update({ links: [...draft.links, { id: crypto.randomUUID(), label: "", url: "" }] })}><Plus size={16}/>Adicionar botão</button></section>
            {!valid?.success ? <p className={s.error}>{valid?.error.issues[0].message}</p> : null}
          </fieldset>
        </form>
        <aside className={s.previewPane}><h2>Quem abrir verá assim</h2><p className={`${s.muted} mb-3`}>Os campos preenchidos deste modelo ficarão visíveis quando sua página estiver ativa. Revise dados de contato e imagens.</p><NfcPageView document={draft} imageUrl={draft.imageId ? demo ? demoImages[draft.imageId] : `${endpoint}/images/${draft.imageId}` : undefined} preview/></aside>
      </div>
    </> : null}
    {intent ? <dialog ref={dialog} className={s.dialog} aria-labelledby="nfc-confirm-title" onCancel={event => { if (busy) event.preventDefault(); else setIntent(null); }}><header className={s.actions}><h2 id="nfc-confirm-title">{intent === "publish" ? "Publicar esta página?" : intent === "unpublish" ? "Retirar a página do ar?" : intent === "delete" ? "Excluir este projeto sem compra?" : "Trocar de página?"}</h2><button className={s.icon} type="button" aria-label="Fechar confirmação" disabled={busy} onClick={() => setIntent(null)}><X size={18}/></button></header><p className={s.muted}>{intent === "publish" ? `Nome, imagem, mensagem, botões e contatos preenchidos poderão ser vistos por qualquer pessoa com o link quando a página estiver ativa. No modo normal, usaremos uma ativação disponível de uma compra NFC paga; sem compra, a página fica preparada e privada. No teste, o acesso público dura até ${policy.testDays} dias. O endereço será mantido.` : intent === "delete" ? "Os textos e as imagens serão excluídos definitivamente. O endereço ficará reservado e não será atribuído a outra pessoa. Projetos vinculados a pedidos não podem ser excluídos por aqui." : intent === "unpublish" ? "Quem abrir o link não verá mais sua página. Você poderá republicar no mesmo endereço." : "As alterações que ainda não foram salvas serão descartadas."}</p>{error ? <p role="alert" className={s.error}>{error}</p> : null}<div className={s.actions}><button className={s.button} type="button" disabled={busy} onClick={() => setIntent(null)}>Voltar</button><button className={`${s.button} ${s.primary}`} type="button" disabled={busy} onClick={() => void work(async () => { if (typeof intent === "object") apply(intent); else if (selected) { const { project } = await storeRequest<{ project: NfcProject }>(`${endpoint}/${selected.id}`, "PUT", { action: intent, version: selected.version, ...(["publish", "delete"].includes(intent) ? { confirmed: true } : {}) }); if (intent === "delete") { setProjects(rows => rows?.filter(row => row.id !== selected.id) ?? []); setSelected(null); setDraft(null); setMessage("Conteúdo excluído. O endereço não será reutilizado."); } else { apply(project); setMessage(intent === "publish" ? publicationMessage(project) : "Página despublicada. O endereço foi preservado."); } } setIntent(null); })}>{busy ? <Loader2 size={16}/> : <Check size={16}/>}Confirmar</button></div></dialog> : null}
  </div>;
}
