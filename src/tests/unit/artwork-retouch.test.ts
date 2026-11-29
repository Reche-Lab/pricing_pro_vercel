import { describe, expect, it } from "vitest";
import { assignRetouchShapeGroup, calculateCenteredLayerBounds, calculateRetouchShapeGroupBounds, createRetouchedArtworkFileName, createRetouchShape, findContiguousColorRegion, moveRetouchLayers, moveRetouchShape, moveRetouchShapeGroup, normalizeSelection, resizeRetouchShape, resizeRetouchShapeGroup, sampledRgbToHex, ungroupRetouchShapes } from "@/domain/artwork/retouch";
import { retouchDraftSchema } from "@/services/artwork/retouch-draft";
import { createRetouchWorkspace } from "@/components/quotes/ArtworkRetouchEditor";

describe("artwork retouch", () => {
  it("uses the physical cut aspect ratio for the retouch workspace", () => {
    const circular = createRetouchWorkspace(1200, 800, 1);
    expect(circular.width).toBe(circular.height);
    expect(circular.offsetX).toBeGreaterThan(0);
    expect(circular.offsetY).toBeGreaterThan(0);

    const rectangular = createRetouchWorkspace(800, 1200, 59 / 39);
    expect(rectangular.width / rectangular.height).toBeCloseTo(59 / 39, 2);
  });

  it("creates a safe and traceable file name without replacing the original extension", () => {
    expect(createRetouchedArtworkFileName("Arte São João.final.PNG", 123456))
      .toBe("Arte-Sao-Joao-final-retoque-123456.webp");
  });

  it("converts a sampled canvas color to a bounded hexadecimal color", () => {
    expect(sampledRgbToHex(12, 128, 255)).toBe("#0c80ff");
    expect(sampledRgbToHex(-10, 260, 15.7)).toBe("#00ff10");
  });

  it("finds only a connected color region within the configured tolerance", () => {
    const pixels = new Uint8ClampedArray([
      10, 10, 10, 255, 12, 12, 12, 255, 240, 240, 240, 255,
      11, 11, 11, 255, 200, 200, 200, 255, 241, 241, 241, 255
    ]);
    expect([...findContiguousColorRegion({ pixels, width: 3, height: 2, startX: 0, startY: 0, tolerance: 3 })])
      .toEqual([1, 1, 0, 1, 0, 0]);
  });

  it("limits fills to a normalized rectangular selection", () => {
    const pixels = new Uint8ClampedArray(3 * 2 * 4).fill(20);
    expect([...findContiguousColorRegion({
      pixels, width: 3, height: 2, startX: 1, startY: 0, tolerance: 0,
      selection: { x: 2, y: 2, width: -2, height: -2 }
    })]).toEqual([1, 1, 0, 1, 1, 0]);
    expect(normalizeSelection({ x: 10, y: 8, width: -4, height: -3 })).toEqual({ x: 6, y: 5, width: 4, height: 3 });
  });

  it("validates persisted non-destructive drafts and rejects unsafe values", () => {
    const draft = {
      version: 1,
      operations: [{ kind: "fill", point: { x: 10, y: 20 }, color: "#102030", tolerance: 18 }],
      adjustments: { brightness: 100, contrast: 100, saturation: 100, sharpness: 0 }
    };
    expect(retouchDraftSchema.safeParse(draft).success).toBe(true);
    expect(retouchDraftSchema.safeParse({ ...draft, version: 2 }).success).toBe(true);
    expect(retouchDraftSchema.safeParse({ ...draft, version: 3 }).success).toBe(false);
    expect(retouchDraftSchema.safeParse({ ...draft, adjustments: { ...draft.adjustments, sharpness: 999 } }).success).toBe(false);
    const sourceCrop = { scale: 0.8, offsetX: 0.3, offsetY: -0.2, rotationDegrees: 25 };
    expect(retouchDraftSchema.parse({ ...draft, sourceCrop }).sourceCrop).toEqual(sourceCrop);
    expect(retouchDraftSchema.safeParse({ ...draft, sourceCrop: { ...sourceCrop, scale: Infinity } }).success).toBe(false);
  });

  it("creates proportional hollow circles and squares in every drag direction", () => {
    expect(createRetouchShape({ shapeType: "circle", start: { x: 100, y: 80 }, end: { x: 40, y: 30 }, color: "#ffffff", width: 12 }).bounds)
      .toEqual({ x: 40, y: 20, width: 60, height: 60 });
    expect(createRetouchShape({ shapeType: "square", start: { x: 10, y: 10 }, end: { x: 40, y: 70 }, color: "#ffffff", width: 8 }).bounds)
      .toEqual({ x: 10, y: 10, width: 60, height: 60 });
  });

  it("validates hollow geometric shapes in persisted drafts", () => {
    const shape = createRetouchShape({ shapeType: "triangle", start: { x: 10, y: 20 }, end: { x: 110, y: 90 }, color: "#abcdef", width: 16 });
    const draft = { version: 1, operations: [shape], adjustments: { brightness: 100, contrast: 100, saturation: 100, sharpness: 0 } };
    expect(retouchDraftSchema.safeParse(draft).success).toBe(true);
  });

  it("moves and resizes an editable shape without rasterizing it", () => {
    const shape = createRetouchShape({ shapeType: "rectangle", start: { x: 10, y: 20 }, end: { x: 110, y: 80 }, color: "#ffffff", width: 10 });
    expect(moveRetouchShape(shape, 15, -5).bounds).toEqual({ x: 25, y: 15, width: 100, height: 60 });
    expect(resizeRetouchShape(shape, "se", { x: 160, y: 120 }).bounds).toEqual({ x: 10, y: 20, width: 150, height: 100 });
  });

  it("preserves proportions while resizing circles", () => {
    const circle = createRetouchShape({ shapeType: "circle", start: { x: 20, y: 20 }, end: { x: 80, y: 80 }, color: "#ffffff", width: 6 });
    expect(resizeRetouchShape(circle, "se", { x: 120, y: 70 }).bounds).toEqual({ x: 20, y: 20, width: 100, height: 100 });
  });

  it("centers and expands a duplicated background independently from the main artwork", () => {
    expect(calculateCenteredLayerBounds({ canvasWidth: 1400, canvasHeight: 1000, sourceWidth: 1000, sourceHeight: 600, scalePercent: 110, expansionPx: 30 }))
      .toEqual({ x: 120, y: 140, width: 1160, height: 720 });
    expect(calculateCenteredLayerBounds({ canvasWidth: 1400, canvasHeight: 1000, sourceWidth: 1000, sourceHeight: 600, scalePercent: 80 }))
      .toEqual({ x: 300, y: 260, width: 800, height: 480 });
  });

  it.each([50, 100, 250])("moves the artwork independently of its scale (%s%%)", (scalePercent) => {
    const size = { canvasWidth: 1200, canvasHeight: 800, sourceWidth: 800, sourceHeight: 600, scalePercent };
    const centered = calculateCenteredLayerBounds(size);
    expect(calculateCenteredLayerBounds({ ...size, offsetX: 0.4, offsetY: -0.5 })).toEqual({
      ...centered, x: centered.x + 240, y: centered.y - 200
    });
    const background = calculateCenteredLayerBounds({ ...size, expansionPx: 30, offsetX: 0.4, offsetY: -0.5 });
    expect(background.x + background.width / 2).toBe(840);
    expect(background.y + background.height / 2).toBe(200);
  });

  it("persists displacement in compositions and incorporated stages, keeping legacy drafts valid", () => {
    const stage = {
      operations: [], adjustments: { brightness: 100, contrast: 100, saturation: 100, sharpness: 0 },
      composition: { foregroundScalePercent: 100, backgroundEnabled: false, backgroundExpansionMm: 4, backgroundScalePercent: 100, backgroundBlurPx: 0, offsetX: 0.3, offsetY: -0.5 }
    };
    const draft = { version: 1, ...stage, stages: [{ ...stage, cut: false }] };
    const parsed = retouchDraftSchema.parse(draft);
    expect(parsed.composition).toMatchObject({ offsetX: 0.3, offsetY: -0.5 });
    expect(parsed.stages?.[0].composition).toMatchObject({ offsetX: 0.3, offsetY: -0.5 });
    for (const offset of [NaN, Infinity, -1.1, 1.1]) {
      expect(retouchDraftSchema.safeParse({ ...draft, composition: { ...stage.composition, offsetX: offset } }).success).toBe(false);
      expect(retouchDraftSchema.safeParse({ ...draft, composition: { ...stage.composition, offsetY: offset } }).success).toBe(false);
    }
  });

  it("accepts persisted image composition and rejects unsafe scales", () => {
    const draft = {
      version: 1,
      operations: [],
      adjustments: { brightness: 100, contrast: 100, saturation: 100, sharpness: 0 },
      composition: { foregroundScalePercent: 90, backgroundEnabled: true, backgroundExpansionMm: 4, backgroundScalePercent: 115, backgroundBlurPx: 8 }
    };
    expect(retouchDraftSchema.safeParse(draft).success).toBe(true);
    expect(retouchDraftSchema.safeParse({ ...draft, composition: { ...draft.composition, foregroundScalePercent: 500 } }).success).toBe(false);
  });

  it("groups, moves and proportionally scales multiple editable shapes", () => {
    const first = createRetouchShape({ shapeType: "circle", start: { x: 10, y: 10 }, end: { x: 50, y: 50 }, color: "#ffffff", width: 4 });
    const second = createRetouchShape({ shapeType: "rectangle", start: { x: 70, y: 20 }, end: { x: 110, y: 50 }, color: "#ff0000", width: 6 });
    const grouped = assignRetouchShapeGroup([first, second], [0, 1], "123e4567-e89b-42d3-a456-426614174000");

    expect(calculateRetouchShapeGroupBounds(grouped, [0, 1])).toEqual({ x: 10, y: 10, width: 100, height: 40 });
    expect(calculateRetouchShapeGroupBounds(moveRetouchShapeGroup(grouped, [0, 1], 5, 10), [0, 1]))
      .toEqual({ x: 15, y: 20, width: 100, height: 40 });
    const scaled = resizeRetouchShapeGroup(grouped, [0, 1], "se", { x: 210, y: 90 });
    expect(calculateRetouchShapeGroupBounds(scaled, [0, 1])).toEqual({ x: 10, y: 10, width: 200, height: 80 });
    expect(scaled[0].kind === "shape" ? scaled[0].width : 0).toBe(8);
    expect(ungroupRetouchShapes(grouped, "123e4567-e89b-42d3-a456-426614174000").every((operation) => operation.kind !== "shape" || !operation.groupId)).toBe(true);
  });

  it("moves one or several selected layers without changing their internal order", () => {
    const entries = ["a", "b", "c", "d"].map((color, index) => createRetouchShape({
      shapeType: "circle", start: { x: index * 10, y: 0 }, end: { x: index * 10 + 5, y: 5 },
      color: `#${color.charCodeAt(0).toString(16).padStart(2, "0")}0000`, width: 2
    }));
    expect(moveRetouchLayers(entries, [1, 2], "front").map((entry) => entry.kind === "shape" ? entry.bounds.x : -1))
      .toEqual([0, 30, 10, 20]);
    expect(moveRetouchLayers(entries, [1], "forward").map((entry) => entry.kind === "shape" ? entry.bounds.x : -1))
      .toEqual([0, 20, 10, 30]);
    expect(moveRetouchLayers(entries, [2], "backward").map((entry) => entry.kind === "shape" ? entry.bounds.x : -1))
      .toEqual([0, 20, 10, 30]);
  });

  it("persists grouped shapes, full-width outlines and outside background fills", () => {
    const draft = {
      version: 1,
      operations: [
        { kind: "shape", shapeType: "circle", bounds: { x: 10, y: 10, width: 400, height: 400 }, color: "#ffffff", width: 400, groupId: "123e4567-e89b-42d3-a456-426614174000" },
        { kind: "outside_fill", color: "#102030", innerBounds: { x: 50, y: 50, width: 300, height: 300 } }
      ],
      adjustments: { brightness: 100, contrast: 100, saturation: 100, sharpness: 0 }
    };
    expect(retouchDraftSchema.safeParse(draft).success).toBe(true);
  });
});
