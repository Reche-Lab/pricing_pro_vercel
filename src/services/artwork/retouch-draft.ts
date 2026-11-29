import { z } from "zod";
import { artworkBackgroundColorSchema } from "@/domain/artwork/framing";

const point = z.object({ x: z.number().finite().min(0).max(20_000), y: z.number().finite().min(0).max(20_000) });
const selection = z.object({ x: z.number().finite().min(0).max(20_000), y: z.number().finite().min(0).max(20_000), width: z.number().finite().min(0).max(20_000), height: z.number().finite().min(0).max(20_000) }).nullable().optional();
const stroke = z.object({
  kind: z.literal("stroke"), tool: z.enum(["brush", "eraser"]), color: z.string().regex(/^#[0-9a-f]{6}$/i),
  width: z.number().finite().min(1).max(1_000), points: z.array(point).min(1).max(20_000), selection
});
const fill = z.object({
  kind: z.literal("fill"), point, color: z.string().regex(/^#[0-9a-f]{6}$/i),
  tolerance: z.number().int().min(0).max(255), selection
});
const shape = z.object({
  kind: z.literal("shape"), shapeType: z.enum(["circle", "square", "rectangle", "triangle"]),
  bounds: z.object({ x: z.number().finite().min(-20_000).max(20_000), y: z.number().finite().min(-20_000).max(20_000), width: z.number().finite().min(0).max(20_000), height: z.number().finite().min(0).max(20_000) }),
  color: z.string().regex(/^#[0-9a-f]{6}$/i), width: z.number().finite().min(1).max(20_000),
  groupId: z.string().uuid().nullable().optional(), selection
});
const outsideFill = z.object({
  kind: z.literal("outside_fill"), color: z.string().regex(/^#[0-9a-f]{6}$/i),
  innerBounds: z.object({
    x: z.number().finite().min(-20_000).max(20_000), y: z.number().finite().min(-20_000).max(20_000),
    width: z.number().finite().min(0).max(20_000), height: z.number().finite().min(0).max(20_000)
  })
});

const stage = z.object({
  operations: z.array(z.discriminatedUnion("kind", [stroke, fill, shape, outsideFill])).max(300),
  adjustments: z.object({
    brightness: z.number().int().min(50).max(150), contrast: z.number().int().min(50).max(150),
    saturation: z.number().int().min(0).max(200), sharpness: z.number().int().min(0).max(100)
  }),
  composition: z.object({
    foregroundScalePercent: z.number().int().min(25).max(250),
    backgroundEnabled: z.boolean(),
    backgroundExpansionMm: z.number().finite().min(0).max(50),
    backgroundScalePercent: z.number().int().min(50).max(250),
    backgroundBlurPx: z.number().int().min(0).max(80),
    backgroundMode: z.enum(["copy", "extend"]).optional(),
    backgroundColor: artworkBackgroundColorSchema,
    offsetX: z.number().finite().min(-1).max(1).optional(),
    offsetY: z.number().finite().min(-1).max(1).optional()
  }).optional()
});

export const retouchDraftSchema = stage.extend({
  version: z.union([z.literal(1), z.literal(2)]),
  sourceCrop: z.object({
    scale: z.number().finite().min(0.1).max(5),
    offsetX: z.number().finite().min(-1).max(1),
    offsetY: z.number().finite().min(-1).max(1),
    rotationDegrees: z.number().finite().min(-180).max(180),
    backgroundColor: artworkBackgroundColorSchema
  }).optional(),
  stages: z.array(stage.extend({ cut: z.boolean() })).max(32).optional()
}).refine((draft) => (draft.stages ?? []).reduce((sum, entry) => sum + entry.operations.length, draft.operations.length) <= 1500,
  "Rascunho muito complexo. Salve uma versão para continuar.");

export const retouchDraftBodySchema = z.object({ draft: retouchDraftSchema });
