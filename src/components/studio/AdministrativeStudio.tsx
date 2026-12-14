"use client";
/* eslint-disable @next/next/no-img-element */
import dynamic from "next/dynamic";
import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import {
  AlignCenter,
  ArrowLeft,
  ArrowRight,
  Check,
  Download,
  FolderOpen,
  History,
  ImageIcon,
  Maximize2,
  Minimize2,
  Move,
  Paintbrush,
  Plus,
  Redo2,
  Save,
  Send,
  SlidersHorizontal,
  Trash2,
  Type,
  Undo2,
} from "lucide-react";
import {
  createPrintGuideLayout,
  geometryLabel,
} from "@/domain/artwork/geometry";
import {
  studioDocumentSchema,
  type StudioDocument,
  type StudioProduct,
  type StudioProject,
} from "@/domain/artwork/creation-studio";
import type {
  StudioArtwork,
  StudioTextLayer,
} from "@/domain/commerce/studio-artwork";
import {
  studioRasterSize,
  type StudioBackgroundAsset,
  type StudioBackgroundImage,
} from "@/domain/commerce/studio-background";
import { renderStudioArtwork } from "@/components/commerce/studio-artwork-canvas";
import { StudioImageControls } from "@/components/commerce/StudioImageControls";
import { StoreProductMockup } from "@/components/commerce/StoreProductMockup";
import { readStudioBackground } from "@/components/commerce/studio-image";
import type { RetouchedArtworkFile } from "@/components/quotes/ArtworkRetouchEditor";
import { StudioDialog, StudioImageDialog, StudioTool } from "./StudioControls";
import { StudioQuoteDialog } from "./StudioQuoteDialog";
import { studioRequest, useStudioProject } from "./useStudioProject";
import styles from "./studio.module.css";

const RetouchEditor = dynamic(
  () =>
    import("@/components/quotes/ArtworkRetouchEditor").then(
      (m) => m.ArtworkRetouchEditor,
    ),
  { ssr: false },
);
type Asset = StudioBackgroundAsset & { id: string };
type Preview = Awaited<ReturnType<typeof renderStudioArtwork>> & {
  key: string;
};
const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

export function AdministrativeStudio({
  products,
  platforms,
  scope,
  initialVariantId,
  initialQuoteId,
  initialItemId,
}: {
  products: StudioProduct[];
  platforms: { id: string; name: string }[];
  scope: string;
  initialVariantId?: string;
  initialQuoteId?: string;
  initialItemId?: string;
}) {
  const studio = useStudioProject(
    scope,
    products.find((p) => p.id === initialVariantId)?.id ??
      products[0]?.id ??
      "",
  );
  const doc = studio.document,
    recipe = doc.recipe;
  const product = products.find((p) => p.id === doc.variantId);
  const root = useRef<HTMLDivElement>(null),
    surface = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(0),
    [tab, setTab] = useState<"text" | "background">("text"),
    [selected, setSelected] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null),
    [previewError, setPreviewError] = useState("");
  const [busy, setBusy] = useState(""),
    [message, setMessage] = useState(""),
    [full, setFull] = useState(false);
  const [imageReading, setImageReading] = useState(false);
  const [projectsOpen, setProjectsOpen] = useState(false),
    [versions, setVersions] = useState<Array<{
      revision: number;
      document: StudioDocument;
      created_at: string;
      author: string | null;
    }> | null>(null);
  const [sendOpen, setSendOpen] = useState(false),
    [guidesVisible, setGuidesVisible] = useState(true);
  const [retouch, setRetouch] = useState<{
    kind: "background" | "final";
    url: string;
  } | null>(null);
  const [dragPreview, setDragPreview] = useState<StudioTextLayer | null>(null);
  const drag = useRef<{
    x: number;
    y: number;
    layer: StudioTextLayer;
    resize: boolean;
    width: number;
    height: number;
    next: StudioTextLayer;
  } | null>(null);
  const outputCache = useRef<{ key: string; asset: Asset } | null>(null);
  const recipeKey = JSON.stringify(recipe);
  const displayedRecipe = useMemo(
    () =>
      dragPreview
        ? {
            ...recipe,
            textLayers: recipe.textLayers.map((layer) =>
              layer.id === dragPreview.id ? dragPreview : layer,
            ),
          }
        : recipe,
    [recipe, dragPreview],
  );
  const renderKey = JSON.stringify({ recipe: displayedRecipe, product });
  const layer =
    recipe.textLayers.find((layer) => layer.id === selected) ??
    recipe.textLayers.at(-1);
  const locked = Boolean(
    busy || imageReading || !studio.ready || studio.recovery,
  );
  const currentPreview = preview?.key === renderKey;
  const previewPending = !doc.retouchedAssetId && !currentPreview;
  const sourceUrl = doc.retouchedAssetId
    ? `/api/studio/assets/${doc.retouchedAssetId}`
    : (preview?.dataUrl ?? "");
  const textProblem =
    !doc.retouchedAssetId &&
    Boolean(preview?.truncated || preview?.outsideSafeArea);
  const [stageVisible, setStageVisible] = useState(true);
  useEffect(() => {
    if (!surface.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => setStageVisible(entry.isIntersecting),
      { threshold: 0.2 },
    );
    observer.observe(surface.current);
    return () => observer.disconnect();
  }, [step]);
  useEffect(() => {
    if (!product) return;
    let active = true;
    setPreviewError("");
    const timer = window.setTimeout(() => {
      void renderStudioArtwork(
        displayedRecipe,
        product.geometry,
        product.margins,
      )
        .then((result) => {
          if (active) setPreview({ ...result, key: renderKey });
        })
        .catch((error) => {
          if (active) setPreviewError(error.message);
        });
    }, 110);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [displayedRecipe, product, renderKey]);
  useEffect(() => {
    const change = () => setFull(document.fullscreenElement === root.current);
    document.addEventListener("fullscreenchange", change);
    return () => document.removeEventListener("fullscreenchange", change);
  }, []);
  function changeRecipe(patch: Partial<StudioArtwork>) {
    studio.change({
      ...doc,
      recipe: { ...recipe, ...patch },
      retouchedAssetId: null,
    });
    setMessage("");
  }
  function changeLayer(patch: Partial<StudioTextLayer>) {
    if (layer)
      changeRecipe({
        textLayers: recipe.textLayers.map((entry) =>
          entry.id === layer.id ? { ...entry, ...patch } : entry,
        ),
      });
  }
  function addText() {
    const id = crypto.randomUUID();
    const next: StudioTextLayer = {
      id,
      text: "Seu texto",
      mode: "centered",
      font: "modern",
      color: "#ffffff",
      scale: 0.65,
      offsetX: 0,
      offsetY: recipe.textLayers.length ? 0.3 : 0,
    };
    changeRecipe({ textLayers: [...recipe.textLayers, next] });
    setSelected(id);
    setTab("text");
  }
  async function run(label: string, action: () => Promise<void>) {
    if (busy) return;
    setBusy(label);
    setMessage("");
    try {
      await action();
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Não foi possível concluir.",
      );
    } finally {
      setBusy("");
    }
  }
  async function upload(
    dataUrl: string,
    fileName: string,
    mimeType: string,
    fileSize: number,
  ) {
    return (
      await studioRequest<{ asset: Asset }>("/api/studio/assets", {
        dataUrl,
        fileName,
        mimeType,
        fileSize,
      })
    ).asset;
  }
  async function changeImage(image?: StudioBackgroundImage) {
    if (!image || !image.asset.dataUrl.startsWith("data:")) {
      changeRecipe({
        backgroundImage: image,
        backgroundType: image ? "image" : "color",
      });
      return;
    }
    await run("Enviando imagem…", async () => {
      const blob = await (await fetch(image.asset.dataUrl)).blob();
      const asset = await upload(
        image.asset.dataUrl,
        image.asset.fileName,
        blob.type,
        blob.size,
      );
      changeRecipe({
        backgroundType: "image",
        backgroundImage: { ...image, asset },
      });
    });
  }
  async function output(): Promise<Asset> {
    if (!product) throw new Error("Selecione um produto antes de concluir.");
    await studio.save();
    if (doc.retouchedAssetId)
      return {
        id: doc.retouchedAssetId,
        dataUrl: `/api/studio/assets/${doc.retouchedAssetId}`,
        fileName: `${doc.name}.webp`,
        ...studioRasterSize(product.geometry, product.margins, "purchase"),
      };
    const key = JSON.stringify({ recipe: recipeKey, product });
    if (outputCache.current?.key === key) return outputCache.current.asset;
    const final = await renderStudioArtwork(
      recipe,
      product.geometry,
      product.margins,
      { purpose: "purchase" },
    );
    if (final.truncated || final.outsideSafeArea)
      throw new Error(
        "Há texto fora da área segura ou que não cabe. Reduza o tamanho ou centralize antes de concluir.",
      );
    const asset = await upload(
      final.dataUrl,
      `${doc.name}.${final.mimeType === "image/png" ? "png" : "webp"}`,
      final.mimeType,
      final.fileSize,
    );
    outputCache.current = { key, asset };
    return asset;
  }
  async function download() {
    const asset = await output();
    const response = await fetch(`${asset.dataUrl}?download=1`, {
      cache: "no-store",
    });
    if (!response.ok) throw new Error("Não foi possível baixar a arte.");
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = `${doc.name.replace(/[^\p{L}\p{N}_-]/gu, "-") || "arte"}.png`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage(
      "Arte PNG baixada em 300 dpi, nas medidas de corte do produto, sem o modelo de simulação.",
    );
  }
  async function startRetouch(kind: "background" | "final") {
    if (document.fullscreenElement) await document.exitFullscreen();
    if (kind === "background") {
      if (recipe.backgroundImage)
        setRetouch({ kind, url: recipe.backgroundImage.asset.dataUrl });
      return;
    }
    const asset = await output();
    setRetouch({ kind, url: asset.dataUrl });
  }
  async function saveRetouch(file: RetouchedArtworkFile) {
    if (!retouch || !product) return;
    if (retouch.kind === "background") {
      const asset = await upload(
        file.dataUrl,
        file.fileName,
        file.mimeType,
        file.fileSize,
      );
      changeRecipe({
        backgroundType: "image",
        backgroundImage: { ...recipe.backgroundImage!, asset },
      });
    } else {
      const asset = await readStudioBackground(
        new File([await (await fetch(file.dataUrl)).blob()], file.fileName, {
          type: file.mimeType,
        }),
      );
      const final = await renderStudioArtwork(
        {
          ...recipe,
          showText: false,
          textLayers: [],
          backgroundType: "image",
          backgroundImage: {
            asset,
            scale: 1,
            offsetX: 0,
            offsetY: 0,
            fillColor: "#ffffff",
          },
        },
        product.geometry,
        product.margins,
        { purpose: "purchase" },
      );
      const saved = await upload(
        final.dataUrl,
        "arte-retocada.webp",
        final.mimeType,
        final.fileSize,
      );
      studio.change({ ...doc, retouchedAssetId: saved.id });
    }
    setRetouch(null);
    setMessage(
      "Cópia retocada salva. A composição original continua disponível.",
    );
  }
  function beginDrag(
    event: PointerEvent<HTMLElement>,
    entry: StudioTextLayer,
    resize = false,
  ) {
    if (locked || doc.retouchedAssetId || step !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    setSelected(entry.id);
    const rect = surface.current!.getBoundingClientRect();
    drag.current = {
      x: event.clientX,
      y: event.clientY,
      layer: entry,
      resize,
      width: rect.width,
      height: rect.height,
      next: entry,
    };
  }
  function moveDrag(event: PointerEvent<HTMLElement>) {
    const start = drag.current;
    if (!start) return;
    const dx = ((event.clientX - start.x) / start.width) * 2,
      dy = ((event.clientY - start.y) / start.height) * 2;
    start.next = start.resize
      ? {
          ...start.layer,
          scale: clamp(start.layer.scale + (dx + dy) / 2, 0.2, 2),
        }
      : {
          ...start.layer,
          offsetX: clamp(start.layer.offsetX + dx, -1, 1),
          offsetY: clamp(start.layer.offsetY + dy, -1, 1),
        };
    setDragPreview(start.next);
  }
  function endDrag(cancel = false) {
    const start = drag.current;
    drag.current = null;
    setDragPreview(null);
    if (
      start &&
      !cancel &&
      JSON.stringify(start.next) !== JSON.stringify(start.layer)
    )
      changeRecipe({
        textLayers: recipe.textLayers.map((layer) =>
          layer.id === start.layer.id ? start.next : layer,
        ),
      });
  }
  async function openProject(project?: StudioProject) {
    if (studio.dirty) await studio.save();
    studio.open(project);
    setProjectsOpen(false);
    setStep(0);
    setSelected("");
    setMessage("");
  }
  async function loadVersions() {
    const data = await studioRequest<{
      versions: NonNullable<typeof versions>;
    }>(`/api/studio/projects?versions=${studio.projectId}`);
    setVersions(data.versions);
  }
  const previewSize = product
    ? studioRasterSize(product.geometry, product.margins, "preview")
    : { width: 640, height: 640 };
  const guide = product
    ? createPrintGuideLayout({
        geometry: product.geometry,
        margins: product.margins,
        viewportWidth: previewSize.width,
        viewportHeight: previewSize.height,
        paddingRatio: 0,
      })
    : null;
  if (!products.length)
    return (
      <section className={styles.empty}>
        <ImageIcon size={30} />
        <h2>Cadastre um produto para começar</h2>
        <p>O produto precisa ter medidas de impressão configuradas.</p>
        <a href="/products">Abrir produtos</a>
      </section>
    );
  return (
    <div ref={root} className={styles.studio} data-theme="dark">
      <div className={styles.topbar}>
        <div className={styles.projectName}>
          <label htmlFor="studio-name">Nome da arte</label>
          <input
            id="studio-name"
            maxLength={120}
            disabled={locked}
            value={doc.name}
            onChange={(e) => studio.change({ ...doc, name: e.target.value })}
          />
          <span role="status" className={styles.saveStatus}>
            <span data-saved={studio.status === "Salvo na empresa"} />
            {studio.status}
          </span>
        </div>
        <div className={styles.toolbar}>
          <StudioTool
            icon={Undo2}
            label="Desfazer a última alteração"
            disabled={locked || !studio.canUndo}
            onClick={studio.undo}
          />
          <StudioTool
            icon={Redo2}
            label="Refazer a alteração desfeita"
            disabled={locked || !studio.canRedo}
            onClick={studio.redo}
          />
          <StudioTool
            icon={Save}
            label="Salvar projeto e manter os textos editáveis"
            disabled={locked}
            onClick={() => void run("Salvando projeto…", studio.save)}
          />
          <StudioTool
            icon={History}
            label="Abrir as últimas 10 versões salvas"
            disabled={locked}
            onClick={() => void run("Carregando versões…", loadVersions)}
          />
          <StudioTool
            icon={full ? Minimize2 : Maximize2}
            label={
              full ? "Sair da tela cheia" : "Ampliar o estúdio em tela cheia"
            }
            onClick={() =>
              void run("Ampliando…", async () => {
                if (document.fullscreenElement) await document.exitFullscreen();
                else await root.current?.requestFullscreen();
              })
            }
          />
          <button
            type="button"
            disabled={locked}
            onClick={() => setProjectsOpen(true)}
          >
            <FolderOpen size={17} />
            <span>Projetos</span>
          </button>
        </div>
      </div>
      {studio.recovery ? (
        <div className={styles.recovery}>
          <p>Encontramos uma edição não concluída neste navegador.</p>
          <button
            type="button"
            onClick={() => studio.open(undefined, studio.recovery!)}
          >
            Recuperar como novo projeto
          </button>
          <button type="button" onClick={studio.dismissRecovery}>
            Descartar recuperação
          </button>
        </div>
      ) : null}
      {studio.error ? (
        <div role="alert" className={styles.warning}>
          <p>{studio.error}</p>
          <button
            type="button"
            onClick={() => void run("Salvando…", studio.save)}
          >
            Tentar salvar
          </button>
          <button type="button" onClick={() => studio.open(undefined, doc)}>
            Salvar como novo projeto
          </button>
        </div>
      ) : null}
      <nav aria-label="Etapas de criação" className={styles.steps}>
        {["Criar arte", "Conferir no produto", "Concluir"].map(
          (label, index) => (
            <button
              key={label}
              type="button"
              aria-label={label}
              aria-current={step === index ? "step" : undefined}
              disabled={
                locked ||
                (index > 0 &&
                  (previewPending ||
                    !sourceUrl ||
                    textProblem ||
                    Boolean(previewError)))
              }
              onClick={() => setStep(index)}
            >
              <span>{step > index ? <Check size={14} /> : index + 1}</span>
              {label}
            </button>
          ),
        )}
      </nav>
      <div className={styles.workspace}>
        <aside className={styles.controls}>
          {step === 0 && !stageVisible && sourceUrl ? (
            <div className={styles.mobilePreview} aria-label="Prévia ao vivo">
              <img
                src={sourceUrl}
                alt={`Prévia de ${doc.name}`}
                draggable={false}
              />
              <div>
                <strong>{doc.name}</strong>
                <span>{product?.name}</span>
                <button
                  type="button"
                  onClick={() =>
                    surface.current?.scrollIntoView({
                      behavior: "smooth",
                      block: "center",
                    })
                  }
                >
                  <Maximize2 size={15} /> Ver arte
                </button>
              </div>
            </div>
          ) : null}
          <fieldset disabled={locked} className={styles.fields}>
            <label>
              Produto
              <select
                aria-label="Produto"
                value={doc.variantId}
                onChange={(e) =>
                  studio.change({
                    ...doc,
                    variantId: e.target.value,
                    retouchedAssetId: null,
                  })
                }
              >
                {!product ? (
                  <option value="">Escolha um produto disponível</option>
                ) : null}
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          </fieldset>
          {product ? (
            <p className={styles.measure}>{geometryLabel(product.geometry)}</p>
          ) : null}
          {step === 0 ? (
            <>
              {doc.retouchedAssetId ? (
                <div className={styles.notice}>
                  <strong>Cópia retocada selecionada</strong>
                  <p>A composição com textos continua salva.</p>
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() =>
                      studio.change({ ...doc, retouchedAssetId: null })
                    }
                  >
                    <ArrowLeft size={16} /> Voltar à composição editável
                  </button>
                </div>
              ) : (
                <>
                  <div
                    className={styles.segments}
                    aria-label="Elementos da arte"
                  >
                    <button
                      type="button"
                      aria-pressed={tab === "text"}
                      onClick={() => setTab("text")}
                    >
                      <Type size={17} /> Texto
                    </button>
                    <button
                      type="button"
                      aria-pressed={tab === "background"}
                      onClick={() => setTab("background")}
                    >
                      <ImageIcon size={17} /> Fundo
                    </button>
                  </div>
                  <fieldset disabled={locked} className={styles.fields}>
                    {tab === "text" ? (
                      <>
                        <div className={styles.sectionTitle}>
                          <h2>Textos da arte</h2>
                          <button
                            type="button"
                            disabled={recipe.textLayers.length >= 6}
                            onClick={addText}
                          >
                            <Plus size={16} /> Texto
                          </button>
                        </div>
                        <div className={styles.layerList}>
                          {recipe.textLayers.map((entry, index) => (
                            <button
                              type="button"
                              key={entry.id}
                              aria-pressed={entry.id === layer?.id}
                              onClick={() => setSelected(entry.id)}
                            >
                              <Type size={15} />
                              <span>{entry.text || `Texto ${index + 1}`}</span>
                            </button>
                          ))}
                        </div>
                        {layer ? (
                          <>
                            <label>
                              O que vai escrito
                              <textarea
                                rows={3}
                                maxLength={140}
                                value={layer.text}
                                onChange={(e) =>
                                  changeLayer({ text: e.target.value })
                                }
                              />
                              <span className={styles.muted}>
                                {layer.text.length}/140
                              </span>
                            </label>
                            <div className={styles.twoFields}>
                              <label>
                                Fonte
                                <select
                                  aria-label="Fonte"
                                  value={layer.font}
                                  onChange={(e) =>
                                    changeLayer({
                                      font: e.target
                                        .value as StudioTextLayer["font"],
                                    })
                                  }
                                >
                                  <option value="modern">Moderna</option>
                                  <option value="bold">Marcante</option>
                                  <option value="editorial">Clássica</option>
                                  <option value="handwritten">
                                    Manuscrita
                                  </option>
                                </select>
                              </label>
                              <label>
                                Formato
                                <select
                                  aria-label="Formato"
                                  value={layer.mode}
                                  onChange={(e) =>
                                    changeLayer({
                                      mode: e.target
                                        .value as StudioTextLayer["mode"],
                                    })
                                  }
                                >
                                  <option value="centered">Em linhas</option>
                                  <option value="circle">Circular</option>
                                  <option value="spiral">Espiral</option>
                                </select>
                              </label>
                            </div>
                            <div className={styles.sectionTitle}>
                              <label className={styles.swatch}>
                                Cor do texto
                                <input
                                  aria-label="Cor do texto"
                                  type="color"
                                  value={layer.color}
                                  onChange={(e) =>
                                    changeLayer({ color: e.target.value })
                                  }
                                />
                              </label>
                              <StudioTool
                                icon={Trash2}
                                label="Remover somente este texto; é possível desfazer"
                                onClick={() =>
                                  changeRecipe({
                                    textLayers: recipe.textLayers.filter(
                                      (entry) => entry.id !== layer.id,
                                    ),
                                  })
                                }
                              />
                            </div>
                            <label>
                              Tamanho do texto{" "}
                              <output>{Math.round(layer.scale * 100)}%</output>
                              <input
                                aria-label="Tamanho do texto"
                                type="range"
                                min={20}
                                max={200}
                                step={1}
                                value={Math.round(layer.scale * 100)}
                                onChange={(e) =>
                                  changeLayer({
                                    scale: Number(e.target.value) / 100,
                                  })
                                }
                              />
                            </label>
                            <div className={styles.sectionTitle}>
                              <span>Posição do texto</span>
                              <StudioTool
                                icon={AlignCenter}
                                label="Centralizar este texto no produto"
                                onClick={() =>
                                  changeLayer({ offsetX: 0, offsetY: 0 })
                                }
                              />
                            </div>
                            <div className={styles.twoFields}>
                              <label>
                                Horizontal
                                <input
                                  aria-label="Posição horizontal do texto"
                                  type="range"
                                  min={-100}
                                  max={100}
                                  value={Math.round(layer.offsetX * 100)}
                                  onChange={(e) =>
                                    changeLayer({
                                      offsetX: Number(e.target.value) / 100,
                                    })
                                  }
                                />
                              </label>
                              <label>
                                Vertical
                                <input
                                  aria-label="Posição vertical do texto"
                                  type="range"
                                  min={-100}
                                  max={100}
                                  value={Math.round(layer.offsetY * 100)}
                                  onChange={(e) =>
                                    changeLayer({
                                      offsetY: Number(e.target.value) / 100,
                                    })
                                  }
                                />
                              </label>
                            </div>
                          </>
                        ) : (
                          <div className={styles.emptyText}>
                            <Type size={25} />
                            <p>Nenhum texto adicionado</p>
                            <button
                              type="button"
                              className={styles.primary}
                              onClick={addText}
                            >
                              <Plus size={16} /> Adicionar texto
                            </button>
                          </div>
                        )}
                      </>
                    ) : (
                      <>
                        <h2>Fundo da arte</h2>
                        <div className={styles.segments}>
                          <button
                            type="button"
                            aria-pressed={recipe.backgroundType !== "image"}
                            onClick={() =>
                              changeRecipe({ backgroundType: "color" })
                            }
                          >
                            Cores
                          </button>
                          <button
                            type="button"
                            aria-pressed={recipe.backgroundType === "image"}
                            onClick={() =>
                              changeRecipe({ backgroundType: "image" })
                            }
                          >
                            Imagem
                          </button>
                        </div>
                        {recipe.backgroundType === "image" && product ? (
                          <StudioImageControls
                            image={recipe.backgroundImage}
                            geometry={product.geometry}
                            margins={product.margins}
                            onChange={(image) => {
                              void changeImage(image);
                            }}
                            onBusyChange={setImageReading}
                          />
                        ) : (
                          <>
                            <div className={styles.palette}>
                              {recipe.colors.map((color, index) => (
                                <label key={index} className={styles.swatch}>
                                  Cor {index + 1}
                                  <input
                                    aria-label={`Cor ${index + 1} do fundo`}
                                    type="color"
                                    value={color}
                                    onChange={(e) =>
                                      changeRecipe({
                                        colors: recipe.colors.map(
                                          (value, at) =>
                                            at === index
                                              ? e.target.value
                                              : value,
                                        ),
                                      })
                                    }
                                  />
                                </label>
                              ))}
                            </div>
                            <div className={styles.toolbar}>
                              <button
                                type="button"
                                disabled={recipe.colors.length >= 4}
                                onClick={() =>
                                  changeRecipe({
                                    colors: [...recipe.colors, "#ffffff"],
                                  })
                                }
                              >
                                <Plus size={16} /> Cor
                              </button>
                              <StudioTool
                                icon={Trash2}
                                label="Remover a última cor do fundo"
                                disabled={recipe.colors.length <= 1}
                                onClick={() =>
                                  changeRecipe({
                                    colors: recipe.colors.slice(0, -1),
                                  })
                                }
                              />
                            </div>
                            <label>
                              Combinação de cores
                              <select
                                aria-label="Combinação de cores"
                                value={recipe.gradient}
                                onChange={(e) =>
                                  changeRecipe({
                                    gradient: e.target
                                      .value as StudioArtwork["gradient"],
                                  })
                                }
                              >
                                <option value="solid">Cor única</option>
                                <option value="horizontal">Horizontal</option>
                                <option value="diagonal">Diagonal</option>
                                <option value="radial">
                                  Do centro para fora
                                </option>
                                <option value="spiral">Espiral</option>
                              </select>
                            </label>
                          </>
                        )}
                      </>
                    )}
                  </fieldset>
                </>
              )}
            </>
          ) : step === 1 ? (
            <div className={styles.review}>
              <h2>Confira sua arte</h2>
              <p>{doc.name}</p>
              <span>
                {recipe.textLayers.length} texto(s) ·{" "}
                {recipe.backgroundType === "image"
                  ? "Fundo com imagem"
                  : "Fundo em cores"}
              </span>
              <p className={styles.muted}>
                Simulação ilustrativa. A arte ainda passará pela revisão de
                produção.
              </p>
              <button type="button" onClick={() => setStep(0)}>
                <ArrowLeft size={16} /> Ajustar arte
              </button>
            </div>
          ) : (
            <div className={styles.finish}>
              <h2>Arte pronta para o próximo passo</h2>
              <button
                type="button"
                className={styles.primary}
                disabled={locked || !sourceUrl || textProblem}
                onClick={() => void run("Preparando download…", download)}
              >
                <Download size={18} /> Baixar arte PNG
              </button>
              <button
                type="button"
                disabled={locked || !sourceUrl || textProblem}
                onClick={() => setSendOpen(true)}
              >
                <Send size={18} /> Enviar para orçamento
              </button>
              <p className={styles.muted}>
                300 dpi · medidas do produto · sem o modelo da simulação
              </p>
              <button
                type="button"
                disabled={locked}
                onClick={() => void run("Salvando…", studio.save)}
              >
                <Save size={17} /> Salvar projeto editável
              </button>
            </div>
          )}
          {step === 0 ? (
            <div className={styles.editorActions}>
              <h2>Edição de imagem</h2>
              <button
                type="button"
                disabled={
                  locked ||
                  !recipe.backgroundImage ||
                  Boolean(doc.retouchedAssetId)
                }
                onClick={() =>
                  void run("Abrindo editor…", () => startRetouch("background"))
                }
              >
                <SlidersHorizontal size={17} /> Editar somente o fundo
              </button>
              <button
                type="button"
                disabled={locked || !sourceUrl || textProblem}
                onClick={() =>
                  void run("Preparando cópia…", () => startRetouch("final"))
                }
              >
                <Paintbrush size={17} /> Retocar cópia da arte completa
              </button>
            </div>
          ) : null}
        </aside>
        <section className={styles.previewArea} aria-label="Prévia da criação">
          <div className={styles.previewHeader}>
            <h2>
              {step === 1 ? "Como fica no produto" : "Sua arte"}
              {previewPending ? (
                <small className={styles.muted}> · atualizando</small>
              ) : null}
            </h2>
            <StudioTool
              icon={Move}
              label="Arraste um texto na arte para posicioná-lo. Use o ponto no canto para mudar o tamanho. Os controles de posição também funcionam sem arrastar."
            />
            <StudioTool
              icon={SlidersHorizontal}
              label="Mostrar ou ocultar a linha da área segura para textos"
              active={guidesVisible}
              onClick={() => setGuidesVisible((value) => !value)}
            />
          </div>
          {step === 1 && sourceUrl && product ? (
            <div className={styles.largeMockup}>
              <StoreProductMockup
                key={product.id}
                sourceUrl={sourceUrl}
                geometry={product.geometry}
                margins={product.margins}
                model={product.mockup ?? undefined}
                doubleSided={product.doubleSided}
                rimColor={product.rimColor}
                name={product.name}
              />
            </div>
          ) : (
            <div className={styles.artStage}>
              <div
                ref={surface}
                className={styles.artSurface}
                style={{
                  aspectRatio: product
                    ? `${studioRasterSize(product.geometry, product.margins, "preview").width}/${studioRasterSize(product.geometry, product.margins, "preview").height}`
                    : "1",
                }}
              >
                {sourceUrl ? (
                  <img
                    alt={`Arte ${doc.name}`}
                    src={sourceUrl}
                    draggable={false}
                  />
                ) : (
                  <span role="status">
                    {previewError ||
                      (studio.ready ? "Atualizando arte…" : "Abrindo estúdio…")}
                  </span>
                )}
                {guidesVisible && guide && !doc.retouchedAssetId ? (
                  <svg
                    aria-hidden="true"
                    viewBox={`0 0 ${previewSize.width} ${previewSize.height}`}
                  >
                    <path
                      d={guide.safe.path}
                      fill="none"
                      stroke="white"
                      strokeWidth={3}
                      strokeDasharray="7 6"
                    />
                    <path
                      d={guide.safe.path}
                      fill="none"
                      stroke="#176957"
                      strokeWidth={1.2}
                      strokeDasharray="7 6"
                    />
                  </svg>
                ) : null}
                {step === 0 && !doc.retouchedAssetId && preview
                  ? (preview.layerBounds ?? []).map((bounds) => {
                      const entry = displayedRecipe.textLayers.find(
                        (layer) => layer.id === bounds.id,
                      );
                      if (!entry) return null;
                      return (
                        <div
                          role="button"
                          tabIndex={locked ? -1 : 0}
                          key={bounds.id}
                          aria-label={`Mover texto: ${entry.text || "vazio"}`}
                          className={styles.textTarget}
                          data-selected={entry.id === layer?.id}
                          style={{
                            left: `${bounds.x * 100}%`,
                            top: `${bounds.y * 100}%`,
                            width: `${bounds.width * 100}%`,
                            height: `${bounds.height * 100}%`,
                          }}
                          onPointerDown={(e) => beginDrag(e, entry)}
                          onPointerMove={moveDrag}
                          onPointerUp={() => endDrag()}
                          onPointerCancel={() => endDrag(true)}
                          onKeyDown={(event) => {
                            if (locked) return;
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              setSelected(entry.id);
                            }
                            const direction = (
                              {
                                ArrowLeft: [-1, 0],
                                ArrowRight: [1, 0],
                                ArrowUp: [0, -1],
                                ArrowDown: [0, 1],
                              } as Record<string, number[]>
                            )[event.key];
                            if (direction) {
                              event.preventDefault();
                              setSelected(entry.id);
                              changeRecipe({
                                textLayers: recipe.textLayers.map((layer) =>
                                  layer.id === entry.id
                                    ? {
                                        ...layer,
                                        offsetX: clamp(
                                          layer.offsetX + direction[0] * 0.01,
                                          -1,
                                          1,
                                        ),
                                        offsetY: clamp(
                                          layer.offsetY + direction[1] * 0.01,
                                          -1,
                                          1,
                                        ),
                                      }
                                    : layer,
                                ),
                              });
                            }
                          }}
                        >
                          {entry.id === layer?.id ? (
                            <span
                              aria-hidden="true"
                              className={styles.resizeHandle}
                              onPointerDown={(e) => beginDrag(e, entry, true)}
                              onPointerMove={moveDrag}
                              onPointerUp={(e) => {
                                e.stopPropagation();
                                endDrag();
                              }}
                              onPointerCancel={() => endDrag(true)}
                            />
                          ) : null}
                        </div>
                      );
                    })
                  : null}
              </div>
            </div>
          )}
          {textProblem || previewError ? (
            <p role="alert" className={styles.warning}>
              {previewError ||
                (preview?.truncated
                  ? "Um texto não cabe. Reduza o conteúdo ou escolha outro formato."
                  : "Há texto fora da área segura. Reduza o tamanho ou centralize para evitar cortes.")}
            </p>
          ) : null}
          {step !== 1 && sourceUrl && product ? (
            <div className={styles.productStrip}>
              <div>
                <h3>Como fica no produto</h3>
                <span className={styles.muted}>Simulação ilustrativa</span>
              </div>
              <div className={styles.smallMockup}>
                <StoreProductMockup
                  key={product.id}
                  sourceUrl={sourceUrl}
                  geometry={product.geometry}
                  margins={product.margins}
                  model={product.mockup ?? undefined}
                  doubleSided={product.doubleSided}
                  rimColor={product.rimColor}
                  name={product.name}
                  fixedSide="front"
                  compact
                  expandable
                />
              </div>
            </div>
          ) : null}
          <footer className={styles.previewFooter}>
            <span>
              {doc.retouchedAssetId
                ? "Cópia retocada · composição original preservada"
                : "Composição editável"}
            </span>
            <div>
              {step > 0 ? (
                <button
                  type="button"
                  disabled={locked}
                  onClick={() => setStep(step - 1)}
                >
                  <ArrowLeft size={16} /> Voltar
                </button>
              ) : null}
              {step < 2 ? (
                <button
                  type="button"
                  className={styles.primary}
                  disabled={
                    locked || !sourceUrl || textProblem || Boolean(previewError)
                  }
                  onClick={() => setStep(step + 1)}
                >
                  {step === 0 ? "Conferir no produto" : "Concluir arte"}
                  <ArrowRight size={17} />
                </button>
              ) : null}
            </div>
          </footer>
        </section>
      </div>
      {busy || message ? (
        <p role="status" className={styles.feedback}>
          {busy || message}
        </p>
      ) : null}
      {projectsOpen ? (
        <StudioDialog
          title="Seus projetos"
          onClose={() => setProjectsOpen(false)}
          busy={Boolean(busy)}
        >
          <div className={styles.dialogBody}>
            <button
              type="button"
              className={styles.primary}
              disabled={Boolean(busy)}
              onClick={() => void run("Abrindo projeto…", () => openProject())}
            >
              <Plus size={17} /> Nova arte
            </button>
            {studio.projects.length ? (
              <div className={styles.projects}>
                {studio.projects.map((project) => (
                  <button
                    key={project.id}
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() =>
                      void run("Abrindo projeto…", () => openProject(project))
                    }
                  >
                    <span>
                      <strong>{project.name}</strong>
                      <small>
                        {products.find((p) => p.id === project.variantId)
                          ?.name || "Produto indisponível"}
                      </small>
                      <small>
                        {project.author || "Equipe"} ·{" "}
                        {new Date(project.updated_at).toLocaleString("pt-BR")}
                      </small>
                    </span>
                    <ArrowRight size={18} />
                  </button>
                ))}
              </div>
            ) : (
              <p>Nenhum projeto salvo ainda.</p>
            )}
          </div>
        </StudioDialog>
      ) : null}
      {versions ? (
        <StudioDialog title="Versões salvas" onClose={() => setVersions(null)}>
          <div className={styles.dialogBody}>
            {versions.length ? (
              <div className={styles.projects}>
                {versions.map((version) => (
                  <button
                    key={version.revision}
                    type="button"
                    onClick={() => {
                      studio.change(
                        studioDocumentSchema.parse(version.document),
                      );
                      setVersions(null);
                      setStep(0);
                    }}
                  >
                    <span>
                      <strong>
                        Versão {version.revision} · {version.document.name}
                      </strong>
                      <small>
                        {version.author || "Equipe"} ·{" "}
                        {new Date(version.created_at).toLocaleString("pt-BR")}
                      </small>
                    </span>
                    <History size={18} />
                  </button>
                ))}
              </div>
            ) : (
              <p>Salve o projeto para começar o histórico.</p>
            )}
          </div>
        </StudioDialog>
      ) : null}
      {sendOpen && product ? (
        <StudioQuoteDialog
          product={product}
          name={doc.name}
          platforms={platforms}
          initialQuoteId={initialQuoteId}
          initialItemId={initialItemId}
          output={output}
          onClose={() => setSendOpen(false)}
        />
      ) : null}
      {retouch && product ? (
        <StudioImageDialog>
          <RetouchEditor
            artworkName={doc.name}
            fileName={`${doc.name}.webp`}
            imageUrl={retouch.url}
            geometry={retouch.kind === "final" ? product.geometry : undefined}
            bleedMm={product.margins.bleedMm}
            safeMarginMm={product.margins.safeMarginMm}
            onSave={saveRetouch}
            onClose={() => setRetouch(null)}
          />
        </StudioImageDialog>
      ) : null}
    </div>
  );
}
