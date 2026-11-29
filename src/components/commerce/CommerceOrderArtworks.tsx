"use client";
import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import dynamic from "next/dynamic";
import { CheckCircle2, Eye, ImagePlus, Loader2, Mail, Paintbrush, RefreshCw, X } from "lucide-react";
import type { CommerceProofView } from "@/services/commerce/order-artworks";
import type { CommerceArtworkReview } from "@/services/commerce/order-artwork-review";
import type { ArtworkStudioAsset, ArtworkStudioStep, ArtworkFaceNavigation } from "@/components/quotes/artwork-studio-types";
import { StoreProductMockup } from "./StoreProductMockup";
import { storeRequest } from "./store-http";
import { artworkSideLabel } from "@/domain/commerce/artwork-faces";
const Studio = dynamic(() => import("../quotes/ArtworkGuidedStudio").then(m => m.ArtworkGuidedStudio), { ssr: false });

export function CommerceOrderArtworks({ endpoint, admin = false }: { endpoint: string; admin?: boolean }) {
  const [open, setOpen] = useState(admin), [proofs, setProofs] = useState<CommerceProofView[]>([]);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [message, setMessage] = useState("");
  const [editable, setEditable] = useState(false), [selected, setSelected] = useState<CommerceProofView | null>(null);
  const [selectedStep, setSelectedStep] = useState<ArtworkStudioStep>("crop");
  const [review, setReview] = useState<CommerceArtworkReview | null>(null);
  const [reviewDialog, setReviewDialog] = useState(false), [previewReady, setPreviewReady] = useState(false);
  const current = useRef<CommerceProofView | null>(null);
  const [note, setNote] = useState("Preparação da arte enviada pelo cliente.");
  const [confirm, setConfirm] = useState<CommerceProofView | null>(null);
  const [expandedProof, setExpandedProof] = useState<string | null>(null);
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!admin && (window.location.hash === "#artes-do-pedido" || new URLSearchParams(window.location.search).get("artes") === "aprovar")) setOpen(true);
  }, [admin, endpoint]);
  const confirming = Boolean(confirm || reviewDialog);
  useEffect(() => {
    if (!confirming) return;
    const previous = document.activeElement as HTMLElement | null, overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden"; dialog.current?.focus();
    return () => { document.body.style.overflow = overflow; previous?.focus(); };
  }, [confirming]);
  async function refresh() { const data = await storeRequest(endpoint); setProofs(data.proofs); setReview(data.review ?? null); setEditable(Boolean(data.editable)); if (admin) { window.dispatchEvent(new Event("commerce:orders-updated")); window.dispatchEvent(new Event("commerce:artworks-updated")); } }
  useEffect(() => {
    if (!open) return;
    let active = true; setBusy(true);
    void storeRequest(endpoint).then(data => { if (active) { setProofs(data.proofs); setReview(data.review ?? null); setEditable(Boolean(data.editable)); } }).catch(e => { if (active) setError(e.message); }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [open, endpoint]);
  const proofKey = (proof: CommerceProofView) => `${proof.lineId}:${proof.side ?? "front"}`;
  const url = (proof: CommerceProofView, asset: string) => `${endpoint}?lineId=${proof.lineId}&side=${proof.side ?? "front"}&asset=${asset}&v=${proof.revision}`;
  function productPreview(proof: CommerceProofView, source = url(proof, "prepared"), feedback?: { onRenderReady?: () => void; onRenderError?: (message: string) => void }) {
    if (!proof.product.geometry) return null;
    const peer = proofs.find(item => item.lineId === proof.lineId && item.side !== proof.side && item.prepared);
    const isBack = proof.side === "back" && Boolean(peer);
    if (proof.product.artworkOptions?.doubleSided && !peer) return admin ? <div className="space-y-2"><StoreProductMockup {...feedback} name={proof.product.name} sourceUrl={source} fixedSide={proof.side ?? "front"} doubleSided rimColor={proof.product.artworkOptions.rimColor} geometry={proof.product.geometry} margins={proof.product.margins} model={proof.product.artworkOptions.mockup}/><p className="text-xs text-amber-300">A outra face ainda está em preparação. Esta revisão vale somente para a face exibida.</p></div> : <p className="text-sm text-amber-500">A outra face ainda está em preparação. Aguarde a revisão completa para conferir o produto.</p>;
    const front = isBack ? url(peer!, "prepared") : source;
    const back = isBack ? source : peer ? url(peer, "prepared") : undefined;
    return <ProofProductPreview key={`${front}:${back ?? ""}`} proof={proof} front={front} back={back} {...feedback} />;
  }
  function asset(proof: CommerceProofView): ArtworkStudioAsset {
    return { id: proofKey(proof), name: `${proof.artworkName || proof.product.name}${proof.product.artworkOptions?.doubleSided ? ` · ${artworkSideLabel(proof.side ?? "front")}` : ""}`, fileName: "arte.webp", sourceUrl: url(proof, "source"), preparedUrl: proof.prepared ? url(proof, "prepared") : undefined, geometry: proof.product.geometry, margins: proof.product.margins, crop: proof.crop ?? { scale: 1, offsetX: 0, offsetY: 0, rotationDegrees: 0 }, approved: Boolean(proof.approvedAt) };
  }
  const editableFaces = selected?.product.artworkOptions?.doubleSided ? proofs.filter(proof => proof.lineId === selected.lineId) : [];
  function framingPreview(art: ArtworkStudioAsset, frame: ArtworkStudioAsset["crop"], navigation?: ArtworkFaceNavigation) {
    if (!selected?.product.geometry) return null;
    const peer = proofs.find(proof => proof.lineId === selected.lineId && proof.side !== selected.side);
    const isBack = selected.side === "back";
    const peerSource = peer ? url(peer, peer.prepared ? "prepared" : "source") : undefined;
    return <><div className="grid min-w-0 grid-cols-2 gap-2">{(["front", "back"] as const).map(side => <StoreProductMockup key={side} name={selected.product.name}
      sourceUrl={isBack ? peerSource ?? art.sourceUrl : art.sourceUrl} backSourceUrl={isBack ? art.sourceUrl : peerSource}
      frame={isBack ? peer?.prepared ? undefined : peer?.crop ?? undefined : frame} backFrame={isBack ? frame : peer?.prepared ? undefined : peer?.crop ?? undefined}
      doubleSided={selected.product.artworkOptions?.doubleSided} rimColor={selected.product.artworkOptions?.rimColor}
      fixedSide={side} compact expandable geometry={selected.product.geometry!} margins={selected.product.margins} model={selected.product.artworkOptions?.mockup}
      selection={navigation ? { active: navigation.activeId === side, disabled: navigation.disabled, onSelect: () => navigation.select(side) } : undefined}/>)}</div>{navigation ? <p className="mt-2 text-xs text-cyan-200">Toque na frente ou no verso para editar a arte dessa face.</p> : null}</>;
  }
  async function mutate(action: string, fields = {}) {
    const proof = current.current;
    if (!proof) throw new Error("Selecione a arte novamente.");
    const result = await storeRequest(endpoint, "POST", { action, lineId: proof.lineId, side: proof.side ?? "front", revision: proof.revision, ...(admin ? { note } : {}), ...fields });
    current.current = { ...proof, revision: result.revision };
    await refresh();
    return current.current;
  }
  const notified = review?.notification && ["pending", "sending", "sent"].includes(review.notification.status);
  async function sendReviewRequest() {
    setBusy(true); setError("");
    try {
      const result = await storeRequest(endpoint, "POST", { action: "request_review", proofs: proofs.map(proof => ({ lineId: proof.lineId, side: proof.side ?? "front", revision: proof.revision })) });
      setMessage(result.status === "sent" ? "O convite desta versão já foi enviado ao cliente." : "Convite registrado. O cliente receberá um único e-mail para conferir e aprovar todas as artes.");
      await refresh(); setReviewDialog(false);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível solicitar a aprovação."); }
    finally { setBusy(false); }
  }
  return <section id="artes-do-pedido" className="my-5 min-w-0 scroll-mt-6 border-y border-current/15 py-4">
    <button type="button" className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold" aria-expanded={open} onClick={() => setOpen(!open)}><ImagePlus size={18} />{admin ? "Preparação e aprovação das artes" : "Minhas artes e aprovação"}</button>
    {open ? <div className="mt-3 grid min-w-0 gap-4">
      {admin && review && review.total > 0 ? <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-lg border border-current/20 bg-current/5 p-3">
        <div className="min-w-0"><p className="flex items-center gap-2 text-sm font-semibold">{review.approved === review.total ? <CheckCircle2 size={17} className="text-emerald-500" /> : <Mail size={17} />} {review.approved === review.total ? "Todas as artes aprovadas pelo cliente" : "Aprovação do conjunto de artes"}</p><p className="mt-1 text-xs opacity-70">{review.reviewed} de {review.total} {review.total === 1 ? "face revisada" : "faces revisadas"} · {review.approved} {review.approved === 1 ? "aprovada pelo cliente" : "aprovadas pelo cliente"}</p>
          <p className="mt-1 text-xs opacity-70">{review.approved === review.total ? "Artes conferidas pelo cliente. As demais condições do pedido continuam sendo verificadas." : review.blockedReason ?? (review.notification?.status === "sent" ? "Convite enviado. Aguardando a conferência do cliente." : notified ? "Convite na fila de envio. Nenhum e-mail duplicado será criado." : review.notification?.status === "failed" ? "O envio falhou. Você pode tentar novamente." : review.ready ? "Tudo revisado. Envie um único convite para o cliente conferir o conjunto." : "Conclua a revisão de cada arte antes de avisar o cliente.")}</p>
        </div>
        {review.approved < review.total ? <button type="button" disabled={busy || !editable || !review.ready || Boolean(notified)} onClick={() => { setError(""); setReviewDialog(true); }} className="inline-flex min-h-10 max-w-full items-center justify-center gap-2 rounded-md bg-emerald-400 px-3 py-2 text-sm font-semibold text-emerald-950 transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-45"><Mail size={16} className="shrink-0" />{review.notification?.status === "sent" ? "Convite enviado" : notified ? "Envio solicitado" : review.notification?.status === "failed" ? "Tentar enviar novamente" : "Solicitar aprovação de todas as artes"}</button> : null}
      </div> : null}
      {admin ? editable ? <div className="space-y-2"><label className="grid gap-1 text-sm">Orientação / motivo do ajuste<input className="min-h-10 min-w-0 rounded-md border border-current/25 bg-transparent px-3" value={note} maxLength={500} onChange={e => setNote(e.target.value)} /></label><p className="text-xs leading-5 text-amber-200">Os ajustes preservam o original e exigem nova aprovação do cliente. Concluir uma revisão interna não envia e-mail: use o convite acima quando todas estiverem prontas.</p></div> : <p className="text-xs text-zinc-400">Consulta das artes. A edição depende do seu perfil e fica bloqueada após o início da produção.</p> : <p className="text-sm opacity-70">Artes enviadas à equipe ficam aguardando a revisão do conjunto. Confira o produto, frente e verso, antes de aprovar a impressão.</p>}
      <button title="Atualizar provas" aria-label="Atualizar provas" type="button" className="grid h-10 w-10 place-items-center rounded-md border border-current/25" disabled={busy} onClick={() => { setError(""); void refresh().catch(e => setError(e.message)); }}>{busy ? <Loader2 size={17} className="animate-spin" /> : <RefreshCw size={17} />}</button>
      {proofs.map(proof => <div key={proofKey(proof)} className="min-w-0 border-t border-current/15 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><strong className="text-sm">{proof.product.name} · {proof.artworkName}{proof.product.artworkOptions?.doubleSided ? ` · ${artworkSideLabel(proof.side ?? "front")}` : ""}</strong><p className="mt-1 text-xs opacity-70">{proof.quantity} un. · Versão {proof.revision} · {proof.approvedAt ? "Aprovada pelo cliente" : admin && proof.reviewedAt ? "Revisada internamente" : proof.prepared ? "Prova pronta para revisão" : "Aguardando preparação da equipe"}</p></div>{proof.approvedAt || admin && proof.reviewedAt ? <CheckCircle2 size={20} className="text-emerald-500" /> : null}</div>
        {proof.productionNotes && proof.side !== "back" ? <div className="mt-3 rounded-md border border-current/20 bg-current/5 p-3 text-sm"><strong className="block text-xs opacity-70">Instruções do cliente para a produção</strong><p className="mt-1 whitespace-pre-wrap break-words">{proof.productionNotes}</p></div> : null}
        {admin ? <div className="mt-3 flex min-w-0 flex-wrap items-center gap-4">
          <a href={url(proof, "source")} target="_blank" rel="noopener noreferrer" className="shrink-0 rounded-md border border-zinc-800 bg-zinc-900 p-2" title="Abrir a arte atual em tamanho original">
            {/* Private image requests must carry the staff session cookie. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img alt={`Arte de ${proof.artworkName || proof.product.name}`} src={url(proof, proof.prepared ? "prepared" : "source")} className="h-24 w-24 object-contain" loading="lazy" />
          </a>
          <div className="flex flex-col gap-3 text-xs text-emerald-300">
            <a target="_blank" rel="noopener noreferrer" href={url(proof, "source")}>Abrir arte atual</a>
            {proof.prepared ? <a target="_blank" rel="noopener noreferrer" href={url(proof, "prepared")}>Abrir arte enquadrada</a> : null}
            {proof.artworkId ? <a target="_blank" rel="noopener noreferrer" href={endpoint.replace(/\/artworks$/, "/files") + `?artworkId=${proof.artworkId}&lineId=${proof.lineId}&side=${proof.side ?? "front"}`}>Baixar original do cliente</a> : null}
          </div>
        </div> : null}
        {proof.prepared ? <button type="button" aria-expanded={expandedProof === proofKey(proof)} className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-md border border-current/25 px-3 text-sm" onClick={() => setExpandedProof(expandedProof === proofKey(proof) ? null : proofKey(proof))}><Eye size={16} />{expandedProof === proofKey(proof) ? "Recolher prova" : "Visualizar prova"}</button> : null}
        {expandedProof === proofKey(proof) && proof.prepared && proof.product.geometry ? <div className="mt-3">{productPreview(proof)}<a className="mt-3 inline-block text-sm underline" target="_blank" rel="noopener noreferrer" href={url(proof, "prepared")}>Abrir arte exata para impressão</a>
          {!admin && !proof.approvedAt ? <button type="button" disabled={!editable || busy} className="mt-3 flex min-h-10 items-center gap-2 rounded-md bg-emerald-500 px-4 text-sm font-semibold text-zinc-950 disabled:opacity-50" onClick={() => { setError(""); setPreviewReady(false); setConfirm(proof); }}><CheckCircle2 size={17} />Revisar e aprovar esta versão</button> : null}
        </div> : null}
        {admin && editable ? <button type="button" disabled={note.trim().length < 5 || busy} className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-md border border-current/25 px-3 text-sm disabled:opacity-50" onClick={() => { current.current = proof; setSelectedStep("crop"); setSelected(proof); }}><Paintbrush size={16} />Retocar e enquadrar</button> : null}
      </div>)}
      {!busy && !proofs.length ? <p className="text-sm opacity-70">Este pedido não possui artes personalizadas.</p> : null}
      {message ? <p role="status" className="text-sm text-emerald-500">{message}</p> : null}
      {error ? <p role="alert" className="text-sm text-rose-500">{error}</p> : null}
    </div> : null}
    {selected ? <Studio key={proofKey(selected)} initialAsset={asset(selected)} initialStep={selectedStep} proofMode onClose={() => setSelected(null)}
      faces={editableFaces.length === 2 ? { activeId: selected.side ?? "front", options: editableFaces.map(proof => ({ id: proof.side ?? "front", label: artworkSideLabel(proof.side ?? "front") })), onSelect: (side, step) => { const proof = proofs.find(item => item.lineId === selected.lineId && (item.side ?? "front") === side); if (proof) { current.current = proof; setSelectedStep(step); setSelected(proof); } } } : undefined}
      renderFramingPreview={framingPreview}
      renderProductPreview={(art, preview) => art.geometry && art.preparedUrl ? productPreview(selected, art.preparedUrl, { onRenderReady: preview.onReady, onRenderError: preview.onError }) : null}
      onRetouch={async (art, file) => { const p = await mutate("source", file); return { ...art, sourceUrl: url(p!, "source"), preparedUrl: undefined, approved: false, crop: { scale: 1, offsetX: 0, offsetY: 0, rotationDegrees: 0 } }; }}
      onPrepare={async (art, crop) => { const p = await mutate("prepare", crop); return { ...art, crop, approved: false, preparedUrl: url(p!, "prepared") }; }}
      onApprove={async () => { await mutate("publish"); setMessage("Arte revisada internamente. Nenhum e-mail foi enviado. Solicite a aprovação quando o conjunto estiver pronto."); }} /> : null}
    {confirm || reviewDialog ? createPortal(<div className="fixed inset-0 z-[140] grid place-items-center overflow-y-auto bg-black/75 p-3 sm:p-4"><div ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="approve-order-art" onKeyDown={e => {
      if (e.key === "Escape" && !busy) { e.stopPropagation(); setConfirm(null); setReviewDialog(false); }
      if (e.key === "Tab") {
        const buttons = Array.from(dialog.current?.querySelectorAll<HTMLButtonElement>("button:not([disabled])") ?? []);
        const first = buttons[0], last = buttons[buttons.length - 1];
        if (!first) { e.preventDefault(); return; }
        if (e.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    }} className="max-h-[94dvh] w-full max-w-2xl overflow-y-auto overscroll-contain rounded-lg border border-zinc-700 bg-zinc-950 p-4 text-zinc-100 outline-none sm:p-5"><div className="flex items-start justify-between gap-3"><h2 id="approve-order-art" className="font-semibold">{confirm ? "Aprovar arte para impressão" : "Solicitar aprovação das artes"}</h2><button aria-label="Fechar confirmação" disabled={busy} type="button" className="rounded-md p-1.5 hover:bg-zinc-800" onClick={() => { setConfirm(null); setReviewDialog(false); }}><X size={18}/></button></div>
      {confirm ? <><p className="my-3 text-sm leading-6">Confirma os textos, as cores e o enquadramento da versão {confirm.revision} de {confirm.artworkName || confirm.product.name}? A produção usará exatamente esta versão.</p>{productPreview(confirm, url(confirm, "prepared"), { onRenderReady: () => setPreviewReady(true), onRenderError: message => { setPreviewReady(false); setError(message); } })}</> : <div className="mt-3 space-y-3 text-sm leading-6"><p>A equipe concluiu a revisão de {review?.total} {review?.total === 1 ? "face" : "faces"}. O cliente receberá <strong>um único e-mail</strong> para conferir o conjunto, visualizar os produtos frente e verso e aprovar cada arte.</p><p className="break-words rounded-md border border-zinc-700 bg-zinc-900 p-3"><span className="block text-xs text-zinc-400">Enviar para</span>{review?.recipientEmail ?? "E-mail cadastrado na conta do cliente"}</p><p className="text-xs text-zinc-400">A revisão interna não substitui a aprovação do cliente. A produção continua bloqueada até todas as artes estarem aprovadas.</p></div>}
      {error ? <p role="alert" className="mt-3 text-sm text-rose-200">{error}</p> : null}
      <div className="sticky -bottom-4 mt-5 flex flex-wrap justify-end gap-2 border-t border-zinc-800 bg-zinc-950 py-3 sm:-bottom-5"><button type="button" disabled={busy} className="min-h-10 rounded-md border border-zinc-700 px-3" onClick={() => { setConfirm(null); setReviewDialog(false); }}>{confirm ? "Voltar à revisão" : "Agora não"}</button><button type="button" disabled={busy || Boolean(confirm && !previewReady)} className="inline-flex min-h-10 items-center gap-2 rounded-md bg-emerald-400 px-4 text-zinc-950 disabled:opacity-45" onClick={() => { if (!confirm) { void sendReviewRequest(); return; } current.current = confirm; setBusy(true); void mutate("approve").then(() => { setMessage("Arte aprovada para impressão."); setConfirm(null); }).catch(e => setError(e.message)).finally(() => setBusy(false)); }}>{busy ? <Loader2 size={16} className="animate-spin"/> : confirm ? <CheckCircle2 size={16}/> : <Mail size={16}/>} {confirm ? busy ? "Aprovando..." : "Confirmar aprovação" : busy ? "Solicitando..." : "Enviar convite ao cliente"}</button></div></div></div>, document.body) : null}
  </section>;
}

function ProofProductPreview({ proof, front, back, onRenderReady, onRenderError }: { proof: CommerceProofView; front: string; back?: string; onRenderReady?: () => void; onRenderError?: (message: string) => void }) {
  const ready = useRef(new Set<string>());
  if (!proof.product.geometry) return null;
  return <div className="min-w-0"><div className="grid min-w-0 grid-cols-2 gap-2 sm:gap-3">{(["front", "back"] as const).map(side => <StoreProductMockup key={side} compact expandable fixedSide={side} name={proof.product.name} sourceUrl={front} backSourceUrl={back}
    doubleSided={proof.product.artworkOptions?.doubleSided} rimColor={proof.product.artworkOptions?.rimColor} geometry={proof.product.geometry!} margins={proof.product.margins} model={proof.product.artworkOptions?.mockup}
    onRenderReady={() => { ready.current.add(side); if (ready.current.size === 2) onRenderReady?.(); }}
    onRenderError={message => { ready.current.delete(side); onRenderError?.(message); }} />)}</div><p className="mt-2 text-xs leading-5 opacity-70">Simulação ilustrativa. Cores, curvatura e acabamento podem variar, principalmente no fecho do verso.</p></div>;
}
