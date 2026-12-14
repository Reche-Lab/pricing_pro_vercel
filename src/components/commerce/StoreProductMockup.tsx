"use client";
import React, { useCallback, useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { Eye, Info, Loader2, RotateCw, ZoomIn, X } from "lucide-react";
import { calculatePrintGuideDimensions, createShapePath, type PrintGeometry, type PrintMargins } from "@/domain/artwork/geometry";
import { defaultMockup, mockupSourcePoint, type ProductMockup } from "@/domain/commerce/artwork-options";
import type { ArtworkFrame } from "@/domain/artwork/framing";
import { drawArtworkFrame } from "@/components/quotes/artwork-frame-canvas";
import { crossfadeMockupCanvas, type MockupTransition } from "./mockup-crossfade";

function mockupAppearance(element: HTMLElement | null) {
  const computed = element ? getComputedStyle(element) : null;
  const definedTheme = element?.closest<HTMLElement>("[data-theme]")?.dataset.theme;
  const theme = definedTheme === "light" || definedTheme === "dark" ? definedTheme : computed?.colorScheme === "light" ? "light" : "dark";
  const fallback = theme === "dark" ? { page: "#09090b", surface: "#18181b", soft: "#101214", ink: "#f4f4f5", muted: "#b0b5ba", line: "#3f3f46", accent: "#6ee7b7", "accent-ink": "#052e23", highlight: "#67e8f9" } : { page: "#f0f4f6", surface: "#ffffff", soft: "#e7eef1", ink: "#203038", muted: "#52656e", line: "#cedbe0", accent: "#166551", "accent-ink": "#ffffff", highlight: "#952e5a" };
  const variables = Object.fromEntries(Object.entries(fallback).map(([name, value]) => [`--${name}`, computed?.getPropertyValue(`--${name}`).trim() || value]));
  return { theme, style: { ...variables, backgroundColor: "var(--page)", color: "var(--ink)", colorScheme: theme } as CSSProperties };
}

function loadImage(url: string): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const img = new Image(); img.crossOrigin = "anonymous";
    img.onload = () => resolve(img); img.onerror = () => reject(new Error("Não foi possível carregar uma camada do modelo. Confira as imagens e as permissões de leitura.")); img.src = url;
  });
}

export async function drawProductMockup(canvas: HTMLCanvasElement, sourceUrl: string, geometry: PrintGeometry, margins: PrintMargins, model: ProductMockup, side: "front" | "back", frame?: ArtworkFrame, highResolution = false, thumbnailSize?: number) {
  const face = model.doubleSided ? geometry.shape === "circle" ? { ...model.front, x: 0.19, y: 0.36, width: 0.62, height: 0.62 } : { ...model.front, x: 0.03, y: 0.03, width: 0.94, height: 0.94 } : model[side];
  const loaded = await loadImage(sourceUrl);
  const base = model.doubleSided ? null : await loadImage(face.baseUrl), mask = model.doubleSided ? null : await loadImage(face.maskUrl), overlay = model.doubleSided || geometry.shape === "circle" && side === "front" ? null : await loadImage(face.overlayUrl);
  if (!loaded) throw new Error("Enquadre a arte para visualizar o produto.");
  const artworkVisible = !(side === "back" && model.hideBackArtwork && !model.doubleSided);
  let source: HTMLImageElement | HTMLCanvasElement = loaded;
  if (frame && artworkVisible) {
    const framed = document.createElement("canvas");
    const dimensions = calculatePrintGuideDimensions({ safeWidthMm: geometry.widthMm, safeHeightMm: geometry.heightMm, sangriaIncrementMm: margins.safeMarginMm, cutIncrementMm: margins.bleedMm });
    framed.width = 640; framed.height = Math.max(1, Math.round(640 * dimensions.cutHeightMm / dimensions.cutWidthMm));
    const framedContext = framed.getContext("2d")!; framedContext.fillStyle = "white"; framedContext.fillRect(0, 0, framed.width, framed.height);
    drawArtworkFrame(framedContext, loaded, loaded.width, loaded.height, framed.width, framed.height, frame); source = framed;
  }
  const aspect = base ? base.width / base.height : geometry.widthMm / geometry.heightMm;
  const resolution = thumbnailSize ? Math.max(80, Math.min(256, Math.round(thumbnailSize))) : highResolution || model.showFrontBase ? 640 : frame ? 256 : 640;
  canvas.width = Math.round(resolution * Math.min(1, aspect)); canvas.height = Math.round(resolution / Math.max(1, aspect));
  const context = canvas.getContext("2d")!; context.clearRect(0, 0, canvas.width, canvas.height);
  // Plain buttons omit the front photo's bright rim; keychains retain their hardware.
  if (base && (side === "back" || geometry.shape !== "circle" || model.showFrontBase)) context.drawImage(base, 0, 0, canvas.width, canvas.height);
  const layer = document.createElement("canvas"); layer.width = canvas.width; layer.height = canvas.height;
  const ctx = layer.getContext("2d")!;
  const width = Math.round(canvas.width * face.width), height = Math.round(canvas.height * face.height);
  const x = canvas.width * face.x, y = canvas.height * face.y;
  const dimensions = calculatePrintGuideDimensions({ safeWidthMm: geometry.widthMm, safeHeightMm: geometry.heightMm, sangriaIncrementMm: margins.safeMarginMm, cutIncrementMm: margins.bleedMm });
  const visible = dimensions.sangriaWidthMm / dimensions.cutWidthMm;
  if (model.doubleSided) {
    // Both sides are full, upright printed faces joined by the same outer rim.
    context.save();
    if (geometry.shape === "circle") {
    const unit = Math.min(canvas.width, canvas.height);
    context.strokeStyle = "#73767a"; context.lineWidth = unit * 0.013;
    context.beginPath(); context.ellipse(unit * 0.32, unit * 0.16, unit * 0.13, unit * 0.13, -0.3, 0, Math.PI * 2); context.stroke();
    context.strokeStyle = "#c1c3c5"; context.lineWidth = unit * 0.004;
    context.stroke();
    for (let i = 0; i < 4; i++) {
      context.beginPath(); context.ellipse(unit * (0.40 + i * 0.032), unit * (0.255 + i * 0.032), unit * 0.017, unit * 0.033, -0.65, 0, Math.PI * 2);
      context.strokeStyle = "#65676a"; context.lineWidth = unit * 0.009; context.stroke();
      context.strokeStyle = "#c4c5c7"; context.lineWidth = unit * 0.003; context.stroke();
    }
    context.beginPath(); context.ellipse(x + width / 2, y + height / 2, width / 2, height / 2, 0, 0, Math.PI * 2);
    context.fillStyle = model.rimColor === "white" ? "#ffffff" : "#141414"; context.fill();
    context.strokeStyle = model.rimColor === "white" ? "#b4b4b4" : "#505050"; context.lineWidth = Math.max(1, width * 0.004); context.stroke();
    } else {
      context.translate(x, y);
      const outline = new Path2D(createShapePath({ shape: geometry.shape, width, height, cornerRadius: geometry.cornerRadiusMm / geometry.widthMm * width, rotationDegrees: geometry.rotationDegrees }));
      context.fillStyle = model.rimColor === "white" ? "#ffffff" : "#141414"; context.fill(outline);
      context.strokeStyle = "#777777"; context.lineWidth = 1; context.stroke(outline);
    }
    context.restore();
  }
  if (geometry.shape === "circle" && artworkVisible) {
    const sample = document.createElement("canvas"); sample.width = 1024; sample.height = 1024;
    const sampleCtx = sample.getContext("2d")!; sampleCtx.drawImage(source, 0, 0, 1024, 1024);
    const pixels = sampleCtx.getImageData(0, 0, 1024, 1024).data;
    const image = ctx.createImageData(width, height);
    for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
      const rim = model.doubleSided ? 0.94 : 1;
      const point = mockupSourcePoint(((i + 0.5) / width * 2 - 1) / rim, ((j + 0.5) / height * 2 - 1) / rim, side, visible, model);
      if (!point) continue;
      const sx = Math.max(0, Math.min(1023, point.x * 1023)), sy = Math.max(0, Math.min(1023, point.y * 1023));
      const ix = Math.floor(sx), iy = Math.floor(sy), fx = sx - ix, fy = sy - iy;
      for (let c = 0; c < 4; c++) {
        const at = (xx: number, yy: number) => pixels[(Math.min(1023, yy) * 1024 + Math.min(1023, xx)) * 4 + c];
        image.data[(j * width + i) * 4 + c] = (at(ix, iy) * (1 - fx) + at(ix + 1, iy) * fx) * (1 - fy) + (at(ix, iy + 1) * (1 - fx) + at(ix + 1, iy + 1) * fx) * fy;
      }
    }
    const warped = document.createElement("canvas"); warped.width = width; warped.height = height; warped.getContext("2d")!.putImageData(image, 0, 0);
    ctx.drawImage(warped, x, y);
  } else if (artworkVisible) {
    const inset = model.doubleSided ? 0.03 : 0;
    const faceWidth = width * (1 - inset * 2), faceHeight = height * (1 - inset * 2);
    ctx.save(); ctx.translate(x + width * inset, y + height * inset);
    ctx.clip(new Path2D(createShapePath({ shape: geometry.shape, width: faceWidth, height: faceHeight, cornerRadius: geometry.cornerRadiusMm / geometry.widthMm * faceWidth, rotationDegrees: geometry.rotationDegrees })));
    const cropX = source.width * margins.bleedMm / dimensions.cutWidthMm;
    const cropY = source.height * margins.bleedMm / dimensions.cutHeightMm;
    if ((side === "front" || mask || model.doubleSided) && !(side === "back" && model.hideBackArtwork && !model.doubleSided)) {
      if (side === "back" && !model.doubleSided) { ctx.translate(width, 0); ctx.scale(-1, 1); }
      ctx.drawImage(source, cropX, cropY, source.width - cropX * 2, source.height - cropY * 2, 0, 0, faceWidth, faceHeight);
    }
    ctx.restore();
  }
  if (mask) {
    ctx.globalCompositeOperation = "destination-in"; ctx.drawImage(mask, 0, 0, canvas.width, canvas.height); ctx.globalCompositeOperation = "source-over";
  }
  context.drawImage(layer, 0, 0);
  if (overlay) {
    context.save();
    if (geometry.shape === "circle" && side === "back") {
      context.beginPath();
      context.ellipse(x + width / 2, y + height / 2, width * model.backOpeningRatio / 2, height * model.backOpeningRatio / 2, 0, 0, Math.PI * 2);
      context.clip();
    }
    context.drawImage(overlay, 0, 0, canvas.width, canvas.height); context.restore();
  }
}

export function StoreProductMockup({ sourceUrl, backSourceUrl, doubleSided = false, rimColor = "black", backFrame, geometry, margins, model, name, frame, fixedSide, compact = false, expandable = false, onRenderSettled, onRenderReady, onRenderError, transitionMs = 0, selection }: { sourceUrl: string; backSourceUrl?: string; doubleSided?: boolean; rimColor?: "black" | "white"; backFrame?: ArtworkFrame; geometry: PrintGeometry; margins: PrintMargins; model?: ProductMockup; name: string; frame?: ArtworkFrame; fixedSide?: "front" | "back"; compact?: boolean; expandable?: boolean; onRenderSettled?: (sourceUrl: string) => void; onRenderReady?: (sourceUrl: string) => void; onRenderError?: (message: string) => void; transitionMs?: number; selection?: { active: boolean; disabled: boolean; onSelect: () => void } }) {
  const disclaimerId = useId();
  const [side, setSide] = useState<"front" | "back">("front");
  const [expanded, setExpanded] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const root = useRef<HTMLElement>(null);
  const zoomButton = useRef<HTMLButtonElement>(null);
  const themeHost = useRef<HTMLElement | null>(null);
  const [appearance, setAppearance] = useState<ReturnType<typeof mockupAppearance> | null>(null);
  function toggleExpanded() {
    if (expanded) { setExpanded(false); return; }
    themeHost.current = root.current?.closest<HTMLElement>("[data-theme]") ?? null;
    setAppearance(mockupAppearance(root.current)); setExpanded(true);
  }
  useEffect(() => {
    const host = themeHost.current;
    if (!expanded || !host) return;
    // The expanded preview lives outside the storefront DOM, so retain its live theme and palette.
    const observer = new MutationObserver(() => setAppearance(mockupAppearance(host)));
    observer.observe(host, { attributes: true, attributeFilter: ["data-theme", "style", "class"] });
    return () => observer.disconnect();
  }, [expanded]);
  const settled = useRef(onRenderSettled);
  settled.current = onRenderSettled;
  const feedback = useRef({ onRenderReady, onRenderError });
  feedback.current = { onRenderReady, onRenderError };
  const duration = useRef(transitionMs), transition = useRef<MockupTransition | null>(null), painted = useRef(false);
  duration.current = transitionMs;
  // Closing the portal recreates the inline trigger, so focus must use its current node.
  const restoreFocus = useCallback((previous: HTMLElement | null) => { (zoomButton.current ?? previous)?.focus(); }, []);
  const zoomLabel = expanded ? "Fechar ampliação" : compact ? `Ampliar ${fixedSide === "back" ? "verso" : "frente"} do produto` : "Ampliar produto";
  useEffect(() => {
    let active = true, completed = false; setBusy(true); setError("");
    const output = document.createElement("canvas");
    const finish = (failure?: string) => {
      if (active && !completed) {
        completed = true; setBusy(false); settled.current?.(sourceUrl);
        if (failure) feedback.current.onRenderError?.(failure);
        else feedback.current.onRenderReady?.(sourceUrl);
      }
    };
    const selectedSide = fixedSide ?? side;
    const selectedSource = doubleSided && selectedSide === "back" ? backSourceUrl || sourceUrl : sourceUrl;
    const selectedFrame = doubleSided && selectedSide === "back" ? backSourceUrl ? backFrame : frame : frame;
    const selectedModel = doubleSided ? { ...defaultMockup(), doubleSided: true, rimColor } : model ?? defaultMockup();
    const timer = window.setTimeout(() => { void drawProductMockup(output, selectedSource, geometry, margins, selectedModel, selectedSide, selectedFrame, expanded).then(() => {
      if (!active || !canvas.current) return;
      transition.current = crossfadeMockupCanvas(canvas.current, output, painted.current ? duration.current : 0, finish);
      painted.current = true;
    }).catch(e => { if (active) { const message = e instanceof Error ? e.message : "Não foi possível carregar o produto."; setError(message); finish(message); } }); }, frame ? 90 : 0);
    return () => { active = false; window.clearTimeout(timer); transition.current?.cancel(); transition.current = null; };
  }, [sourceUrl, backSourceUrl, doubleSided, rimColor, backFrame, geometry, margins, model, side, expanded, frame, fixedSide]);
  useEffect(() => { if (transitionMs <= 0) transition.current?.finish(); }, [transitionMs]);
  useEffect(() => {
    if (!expanded) return;
    const previous = document.activeElement as HTMLElement | null, overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden"; root.current?.focus();
    return () => { document.body.style.overflow = overflow; restoreFocus(previous); };
  }, [expanded, restoreFocus]);
  const content = <section ref={root} data-product-mockup data-theme={expanded ? appearance?.theme : undefined} style={expanded ? appearance?.style : undefined} tabIndex={expanded ? -1 : undefined} role={expanded ? "dialog" : undefined} aria-modal={expanded || undefined}
    onKeyDown={e => {
      if (!expanded) return;
      if (e.key === "Escape") { e.stopPropagation(); setExpanded(false); }
      if (e.key === "Tab") {
        const buttons = Array.from(root.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);
        const first = buttons[0], last = buttons[buttons.length - 1];
        if (e.shiftKey && (document.activeElement === first || document.activeElement === root.current)) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
      }
    }} className={expanded ? "fixed inset-0 z-[150] flex flex-col overflow-auto p-4 outline-none sm:p-8" : `min-w-0 rounded-lg border p-3 transition-colors ${selection?.active ? "border-cyan-400 bg-cyan-400/5" : "border-current/15"}`} aria-label={`Prévia do produto ${name}`}>
    <div className="flex flex-wrap items-center justify-between gap-2"><strong className="inline-flex items-center gap-2 text-sm">{compact ? fixedSide === "back" ? "Verso" : "Frente" : <><Eye size={16} />{model ? "Produto acabado" : "Prévia geométrica"}</>}</strong>
      {!compact || expandable ? <div className="flex items-center gap-2">{fixedSide ? !compact ? <span className="text-xs font-semibold">{fixedSide === "front" ? "Frente" : "Verso"}</span> : null : <div className="inline-flex rounded-md border border-current/25 p-1" role="group" aria-label="Face do produto">{(["front", "back"] as const).map(value => <button type="button" key={value} aria-pressed={side === value} onClick={() => setSide(value)} title={value === "front" ? "Visualizar frente" : "Visualizar verso e faixa dobrada"} className={`min-h-9 rounded px-3 text-xs ${side === value ? "bg-emerald-500 text-zinc-950" : "hover:bg-current/10"}`}>{value === "front" ? "Frente" : "Verso"}</button>)}</div>}<button ref={zoomButton} type="button" title={zoomLabel} aria-label={zoomLabel} onClick={toggleExpanded} className="grid h-10 w-10 place-items-center rounded-md border border-current/25">{expanded ? <X size={18} /> : <ZoomIn size={18} />}</button></div> : null}</div>
    <div className="relative mx-auto mt-3 grid w-full max-w-xl min-w-0 place-items-center overflow-hidden rounded-lg bg-zinc-500/10" style={{ aspectRatio: "1" }}>
      <canvas ref={canvas} aria-describedby={compact && !expanded ? undefined : disclaimerId} aria-label={`${name}: ${(fixedSide ?? side) === "front" ? "frente" : "verso"} ${!doubleSided && model?.hideBackArtwork && (fixedSide ?? side) === "back" ? "metálico sem personalização" : "com a arte enquadrada"}`} className={`max-h-full max-w-full object-contain${model?.showFrontBase ? " h-full w-full" : ""}`} />
      {selection && !expanded ? <button type="button" aria-label={`Editar arte ${fixedSide === "back" ? "do verso" : "da frente"}`} aria-pressed={selection.active} title={selection.active ? "Esta face está em edição" : `Trocar para a arte ${fixedSide === "back" ? "do verso" : "da frente"}`} disabled={selection.disabled} onClick={selection.onSelect} className="absolute inset-0 rounded-lg transition hover:bg-cyan-400/5 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-cyan-300 disabled:cursor-wait"/> : null}
      {busy && (!painted.current || transitionMs <= 0) ? <Loader2 className="absolute animate-spin" size={22} /> : null}
      {error ? <p role="alert" className="absolute inset-x-3 rounded-md bg-zinc-950 p-3 text-sm text-rose-200">{error}<button title="Alternar face" type="button" onClick={() => setSide(side === "front" ? "back" : "front")}><RotateCw size={16} /></button></p> : null}
    </div>
    {selection && !expanded ? <p className={`mt-2 text-center text-xs ${selection.active ? "font-semibold text-cyan-200" : "text-zinc-400"}`}>{selection.active ? "Em edição" : "Toque para editar esta face"}</p> : null}
    {!compact || expanded ? <><p id={disclaimerId} className="mt-3 flex items-start gap-2 text-xs leading-5"><Info size={15} aria-hidden="true" className="mt-0.5 shrink-0" /><span><strong className="font-semibold">Imagem meramente ilustrativa.</strong> Cores, acabamento e curvatura podem variar no produto final, principalmente na parte traseira e no modelo do fecho.</span></p>
    <p className="mt-2 text-xs leading-5 opacity-70">{doubleSided ? `Duas faces personalizadas, com aro ${rimColor === "white" ? "branco" : "preto"}. O modelo não altera o arquivo de impressão.` : <>{!model ? "Visualização esquemática, sem foto do acabamento. " : ""}{model?.hideBackArtwork && (fixedSide ?? side) === "back" ? "Verso metálico sem personalização. A sua arte aparece somente na frente." : geometry.shape !== "circle" ? "Este formato usa uma projeção plana por máscara, sem simular a dobra física." : (fixedSide ?? side) === "back" ? "A faixa externa da arte dobra para o verso; o acabamento deve cobrir a região central." : "Textos e detalhes importantes devem permanecer na área de segurança."}</>}</p></> : null}
  </section>;
  return expanded ? createPortal(content, document.fullscreenElement ?? document.body) : content;
}
