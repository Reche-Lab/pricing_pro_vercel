import { z } from "zod";

export const artworkBackgroundColorSchema = z.string().length(7).regex(/^#[0-9a-f]{6}$/i).nullable().optional();
export const artworkFrameSchema = z.object({
  scale: z.number().finite().min(.1).max(5).default(1),
  offsetX: z.number().finite().min(-1).max(1).default(0),
  offsetY: z.number().finite().min(-1).max(1).default(0),
  rotationDegrees: z.number().finite().min(-180).max(180).default(0),
  backgroundColor: artworkBackgroundColorSchema,
});
export type ArtworkFrame = z.infer<typeof artworkFrameSchema>;

export function artworkFramePlacement(width: number, height: number, frame: ArtworkFrame) {
  const imageWidth = width * frame.scale;
  const imageHeight = height * frame.scale;
  return {
    x: (width - imageWidth) / 2 + frame.offsetX * width / 2,
    y: (height - imageHeight) / 2 + frame.offsetY * height / 2,
    width: imageWidth,
    height: imageHeight,
    rotationDegrees: frame.rotationDegrees
  };
}

/** Full source bounds: the product window is not an intermediate image crop. */
export function artworkImagePlacement(sourceWidth: number, sourceHeight: number, width: number, height: number, frame: ArtworkFrame) {
  const scale = Math.max(width / sourceWidth, height / sourceHeight) * frame.scale;
  const imageWidth = sourceWidth * scale, imageHeight = sourceHeight * scale;
  return {
    x: (width - imageWidth) / 2 + frame.offsetX * width / 2,
    y: (height - imageHeight) / 2 + frame.offsetY * height / 2,
    width: imageWidth, height: imageHeight, rotationDegrees: frame.rotationDegrees,
  };
}

export function artworkFrameExtent(sourceWidth: number, sourceHeight: number, width: number, height: number, frame: ArtworkFrame) {
  const image = artworkImagePlacement(sourceWidth, sourceHeight, width, height, frame);
  const radians = frame.rotationDegrees * Math.PI / 180, cos = Math.cos(radians), sin = Math.sin(radians);
  const corners = [[image.x, image.y], [image.x + image.width, image.y], [image.x, image.y + image.height], [image.x + image.width, image.y + image.height]].map(([x, y]) => ({
    x: width / 2 + (x - width / 2) * cos - (y - height / 2) * sin,
    y: height / 2 + (x - width / 2) * sin + (y - height / 2) * cos,
  }));
  const minX = Math.min(0, ...corners.map(point => point.x)), minY = Math.min(0, ...corners.map(point => point.y));
  return { x: minX, y: minY, width: Math.max(width, ...corners.map(point => point.x)) - minX, height: Math.max(height, ...corners.map(point => point.y)) - minY };
}

export function uncroppedRetouchSize(sourceWidth: number, sourceHeight: number, aspectRatio: number, frame: ArtworkFrame) {
  const cut = framedArtworkSize(sourceWidth, sourceHeight, aspectRatio);
  const extent = artworkFrameExtent(sourceWidth, sourceHeight, cut.width, cut.height, frame);
  // Symmetric expansion keeps the product guides centered, including shifted or rotated sources.
  const width = Math.max(cut.width / 2 - extent.x, extent.x + extent.width - cut.width / 2) * 2;
  const height = Math.max(cut.height / 2 - extent.y, extent.y + extent.height - cut.height / 2) * 2;
  const reduction = Math.min(1, Math.sqrt(30_000_000 / (width * height)), 20_000 / Math.max(width, height));
  return { width: Math.max(1, Math.ceil(width * reduction)), height: Math.max(1, Math.ceil(height * reduction)), frameWidth: cut.width * reduction, frameHeight: cut.height * reduction };
}

export function framedArtworkSize(sourceWidth: number, sourceHeight: number, aspectRatio: number) {
  const width = Math.min(sourceWidth, sourceHeight * aspectRatio);
  const height = width / aspectRatio;
  const reduction = Math.min(1, Math.sqrt(30_000_000 / (width * height)), 20_000 / Math.max(width, height));
  return { width: Math.max(1, Math.floor(width * reduction)), height: Math.max(1, Math.floor(height * reduction)) };
}

export function fitArtworkViewport(width: number, height: number, availableWidth: number, availableHeight: number) {
  if (width <= 0 || height <= 0 || availableWidth <= 0 || availableHeight <= 0) return { width: 0, height: 0 };
  const scale = Math.min(availableWidth / width, availableHeight / height);
  return { width: width * scale, height: height * scale };
}
