import sharp from "sharp";
import { artworkCoverage } from "@/domain/artwork/coverage";
import { calculatePrintGuideDimensions, createShapeSvg, type PrintGeometry } from "@/domain/artwork/geometry";
import { artworkImagePlacement } from "@/domain/artwork/framing";

export type ArtworkProductionProfile = {
  pageWidthMm: number;
  pageHeightMm: number;
  marginMm: number;
  sideMarginMm: number;
  bottomMarginMm: number;
  bleedMm: number;
  safeMarginMm: number;
  gapMm: number;
  dpi: number;
  layoutMode: "auto" | "grid" | "hex";
  drawCutLines: boolean;
};

export const DEFAULT_ARTWORK_PROFILE: ArtworkProductionProfile = {
  pageWidthMm: 210,
  pageHeightMm: 297,
  marginMm: 7,
  sideMarginMm: 4,
  bottomMarginMm: 15,
  bleedMm: 2,
  safeMarginMm: 2,
  gapMm: 3,
  dpi: 300,
  layoutMode: "auto",
  drawCutLines: true
};

export function resolveDrawCutLines(defaultValue: boolean, override: string | null | undefined) {
  if (override === "1" || override === "true") return true;
  if (override === "0" || override === "false") return false;
  return defaultValue;
}

export type PreparedArtwork = {
  coverage: { uncoveredPercent: number; warning: boolean };
  dataUrl: string;
  widthPx: number;
  heightPx: number;
  originalWidthPx: number;
  originalHeightPx: number;
  qualityStatus: "warning" | "ready";
  notes: string;
};

export function mmToPixels(mm: number, dpi: number) {
  return Math.max(1, Math.round((mm / 25.4) * dpi));
}

export function mmToPoints(mm: number) {
  return (mm / 25.4) * 72;
}

export async function prepareCircularArtwork(input: {
  dataUrl: string;
  diameterMm: number;
  bleedMm: number;
  safeMarginMm?: number;
  dpi: number;
  scale?: number;
  offsetX?: number;
  offsetY?: number;
  rotationDegrees?: number;
  backgroundColor?: string | null;
}): Promise<PreparedArtwork> {
  return prepareArtwork({
    ...input,
    geometry: { shape: "circle", widthMm: input.diameterMm, heightMm: input.diameterMm, cornerStyle: "sharp", cornerRadiusMm: 0, rotationDegrees: 0, allowPrintRotation: true }
  });
}

export async function prepareArtwork(input: {
  dataUrl: string;
  geometry: PrintGeometry;
  bleedMm: number;
  safeMarginMm?: number;
  dpi: number;
  scale?: number;
  offsetX?: number;
  offsetY?: number;
  rotationDegrees?: number;
  backgroundColor?: string | null;
}): Promise<PreparedArtwork> {
  const source = decodeImageDataUrl(input.dataUrl);
  const orientedSource = await sharp(source, { failOn: "error" }).rotate().png().toBuffer();
  const image = sharp(orientedSource, { failOn: "error" });
  const metadata = await image.metadata();
  if (!metadata.width || !metadata.height) throw new Error("Não foi possível identificar as dimensões da arte.");

  const safeMarginMm = Math.max(0, input.safeMarginMm ?? 0);
  const dimensions = calculatePrintGuideDimensions({
    safeWidthMm: input.geometry.widthMm,
    safeHeightMm: input.geometry.heightMm,
    sangriaIncrementMm: safeMarginMm,
    cutIncrementMm: input.bleedMm
  });
  const outputWidthMm = dimensions.cutWidthMm;
  const outputHeightMm = dimensions.cutHeightMm;
  const outputWidthPx = mmToPixels(outputWidthMm, input.dpi);
  const outputHeightPx = mmToPixels(outputHeightMm, input.dpi);
  const requiredFinishedPx = Math.max(mmToPixels(input.geometry.widthMm, input.dpi), mmToPixels(input.geometry.heightMm, input.dpi));
  const availableFinishedPx = Math.min(metadata.width, metadata.height);
  const qualityStatus = availableFinishedPx + 1 >= requiredFinishedPx ? "ready" : "warning";
  const scale = clamp(input.scale ?? 1, 0.1, 5);
  const offsetX = clamp(input.offsetX ?? 0, -1, 1);
  const offsetY = clamp(input.offsetY ?? 0, -1, 1);
  const rotationDegrees = clamp(input.rotationDegrees ?? 0, -180, 180);
  const placement = artworkImagePlacement(metadata.width, metadata.height, outputWidthPx, outputHeightPx, { scale, offsetX, offsetY, rotationDegrees });
  const scaledWidthPx = Math.max(1, Math.ceil(placement.width));
  const scaledHeightPx = Math.max(1, Math.ceil(placement.height));
  const angle = rotationDegrees * Math.PI / 180;
  const rotatedWidth = Math.ceil(Math.abs(scaledWidthPx * Math.cos(angle)) + Math.abs(scaledHeightPx * Math.sin(angle)));
  const rotatedHeight = Math.ceil(Math.abs(scaledWidthPx * Math.sin(angle)) + Math.abs(scaledHeightPx * Math.cos(angle)));
  if (rotatedWidth * rotatedHeight > 30_000_000 || Math.max(rotatedWidth, rotatedHeight) > 20_000)
    throw new Error("A imagem ampliada excede o limite seguro. Reduza o zoom ou as dimensões do arquivo original.");

  const pxPerMm = input.dpi / 25.4;
  const shapeMask = Buffer.from(createShapeSvg({
    shape: input.geometry.shape,
    width: outputWidthPx,
    height: outputHeightPx,
    cornerRadius: (input.geometry.cornerRadiusMm + safeMarginMm + input.bleedMm) * pxPerMm,
    rotationDegrees: input.geometry.rotationDegrees,
    fill: "white"
  }));
  let transformed = await image
    .resize(scaledWidthPx, scaledHeightPx, { fit: "fill" })
    .png({ compressionLevel: 9 })
    .toBuffer();
  let transformedWidth = scaledWidthPx, transformedHeight = scaledHeightPx;
  let translatedX = offsetX, translatedY = offsetY;
  // Rotate the complete rectangle before clipping to the output window; its
  // off-window pixels may become visible after rotation or displacement.
  if (rotationDegrees !== 0) {
    const rotated = await sharp(transformed).rotate(rotationDegrees, { background: { r: 255, g: 255, b: 255, alpha: 0 } }).png().toBuffer({ resolveWithObject: true });
    transformed = rotated.data; transformedWidth = rotated.info.width; transformedHeight = rotated.info.height;
    const radians = rotationDegrees * Math.PI / 180;
    translatedX = (offsetX * outputWidthPx * Math.cos(radians) - offsetY * outputHeightPx * Math.sin(radians)) / outputWidthPx;
    translatedY = (offsetX * outputWidthPx * Math.sin(radians) + offsetY * outputHeightPx * Math.cos(radians)) / outputHeightPx;
  }
  const framed = await placeArtworkOnCanvas(transformed, outputWidthPx, outputHeightPx, transformedWidth, transformedHeight, translatedX, translatedY, true);
  const inspectionWidth = Math.min(256, outputWidthPx), inspectionHeight = Math.max(1, Math.round(inspectionWidth * outputHeightPx / outputWidthPx));
  const alpha = await sharp(framed).resize(inspectionWidth, inspectionHeight).ensureAlpha().raw().toBuffer();
  const maskPixels = await sharp(shapeMask).resize(inspectionWidth, inspectionHeight).ensureAlpha().raw().toBuffer();
  const backgroundColor = input.backgroundColor ?? null;
  if (backgroundColor !== null && (backgroundColor.length !== 7 || !/^#[0-9a-f]{6}$/i.test(backgroundColor))) throw new Error("Cor de fundo inválida.");
  const coverage = backgroundColor ? { warning: false, uncoveredPercent: 0 } : artworkCoverage(alpha, maskPixels);
  const output = await sharp(framed)
    .flatten({ background: backgroundColor ?? "#ffffff" })
    .ensureAlpha()
    .composite([{ input: shapeMask, blend: "dest-in" }])
    .png({ compressionLevel: 9 })
    .toBuffer();

  const whiteMarginNote = backgroundColor ? ` Áreas transparentes completadas com a cor ${backgroundColor}.` : scale < 1
    ? ` Zoom reduzido para ${scale.toFixed(2)}x com preenchimento branco.`
    : Math.abs(offsetX) > 0.001 || Math.abs(offsetY) > 0.001
      ? " A imagem foi deslocada de forma independente dentro da área de corte."
      : "";
  const notes = qualityStatus === "ready"
    ? `Arte preparada em ${input.dpi} DPI: segurança + ${safeMarginMm} mm por lado até a sangria + ${input.bleedMm} mm por lado até o corte.${whiteMarginNote}`
    : `A imagem original tem ${metadata.width} x ${metadata.height} px e pode perder nitidez em ${input.dpi} DPI.${whiteMarginNote}`;

  return {
    dataUrl: `data:image/png;base64,${output.toString("base64")}`,
    widthPx: outputWidthPx,
    heightPx: outputHeightPx,
    originalWidthPx: metadata.width,
    originalHeightPx: metadata.height,
    qualityStatus,
    coverage,
    notes
  };
}

async function placeArtworkOnCanvas(
  image: Buffer,
  outputWidthPx: number,
  outputHeightPx: number,
  scaledWidthPx: number,
  scaledHeightPx: number,
  offsetX: number,
  offsetY: number,
  transparent = false
) {
  const desiredLeft = Math.round((outputWidthPx - scaledWidthPx) / 2 + offsetX * outputWidthPx / 2);
  const desiredTop = Math.round((outputHeightPx - scaledHeightPx) / 2 + offsetY * outputHeightPx / 2);
  const sourceLeft = Math.max(0, -desiredLeft);
  const sourceTop = Math.max(0, -desiredTop);
  const destinationLeft = Math.max(0, desiredLeft);
  const destinationTop = Math.max(0, desiredTop);
  const visibleWidth = Math.min(scaledWidthPx - sourceLeft, outputWidthPx - destinationLeft);
  const visibleHeight = Math.min(scaledHeightPx - sourceTop, outputHeightPx - destinationTop);
  const canvas = sharp({ create: { width: outputWidthPx, height: outputHeightPx, channels: 4, background: transparent ? { r: 255, g: 255, b: 255, alpha: 0 } : "#ffffff" } });
  if (visibleWidth <= 0 || visibleHeight <= 0) return canvas.png({ compressionLevel: 9 }).toBuffer();
  const visibleImage = await sharp(image)
    .extract({ left: sourceLeft, top: sourceTop, width: visibleWidth, height: visibleHeight })
    .png({ compressionLevel: 9 })
    .toBuffer();
  return canvas
    .composite([{ input: visibleImage, left: destinationLeft, top: destinationTop }])
    .png({ compressionLevel: 9 })
    .toBuffer();
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
}

export function decodeImageDataUrl(dataUrl: string): Buffer {
  const match = /^data:image\/[a-zA-Z0-9.+-]+;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) throw new Error("Arquivo de arte inválido.");
  return Buffer.from(match[1], "base64");
}
