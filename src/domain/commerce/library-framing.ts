import {
  calculatePrintGuideDimensions,
  type PrintGeometry,
  type PrintMargins,
} from "@/domain/artwork/geometry";
import { libraryCropSchema, type LibraryCrop } from "./library";

/** Center original bounds within the visible face, not the larger cutting area. */
export function suggestLibraryFrame(
  width: number,
  height: number,
  geometry: PrintGeometry,
  margins: PrintMargins,
): LibraryCrop {
  const dimensions = calculatePrintGuideDimensions({
    safeWidthMm: geometry.widthMm,
    safeHeightMm: geometry.heightMm,
    sangriaIncrementMm: margins.safeMarginMm,
    cutIncrementMm: margins.bleedMm,
  });
  const validSize =
    width > 0 &&
    height > 0 &&
    Number.isFinite(width) &&
    Number.isFinite(height);
  const cover = validSize
    ? Math.max(dimensions.cutWidthMm / width, dimensions.cutHeightMm / height)
    : 1;
  const fit = validSize
    ? Math.min(
        dimensions.sangriaWidthMm / width,
        dimensions.sangriaHeightMm / height,
      )
    : 1;
  return {
    scale: Math.max(
      0.1,
      Math.min(5, Math.round((fit / cover) * 10000) / 10000),
    ),
    offsetX: 0,
    offsetY: 0,
    rotationDegrees: 0,
    backgroundColor: null,
  };
}

export function sameLibraryFrame(
  left: unknown,
  right: LibraryCrop | undefined,
) {
  if (!right) return true;
  const parsed = libraryCropSchema.safeParse(
    left && typeof left === "object"
      ? Object.fromEntries(
          Object.entries(left).filter(([key]) => key !== "geometryHash"),
        )
      : left,
  );
  return (
    parsed.success &&
    (
      [
        "scale",
        "offsetX",
        "offsetY",
        "rotationDegrees",
        "backgroundColor",
      ] as const
    ).every((key) => (parsed.data[key] ?? null) === (right[key] ?? null))
  );
}
