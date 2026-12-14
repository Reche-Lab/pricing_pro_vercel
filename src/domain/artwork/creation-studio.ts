import { z } from "zod";
import type { StudioArtwork } from "@/domain/commerce/studio-artwork";
import type { PrintGeometry, PrintMargins } from "./geometry";
import type { ProductMockup } from "@/domain/commerce/artwork-options";

const color = z.string().regex(/^#[a-f\d]{6}$/i);
const font = z.enum(["modern", "editorial", "handwritten", "bold"]);
const mode = z.enum(["centered", "circle", "spiral"]);
export const studioAssetPath =
  /^\/api\/studio\/assets\/([a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12})$/i;
export const studioRecipeSchema = z.object({
  text: z.string().max(140),
  mode,
  font,
  textColor: color,
  colors: z.array(color).min(1).max(4),
  gradient: z.enum(["solid", "horizontal", "diagonal", "radial", "spiral"]),
  backgroundType: z.enum(["color", "image"]).optional(),
  showText: z.boolean().optional(),
  backgroundImage: z
    .object({
      asset: z.object({
        dataUrl: z
          .string()
          .regex(studioAssetPath)
          .transform(
            (value) =>
              `/api/studio/assets/${value.match(studioAssetPath)![1].toLowerCase()}`,
          ),
        fileName: z.string().min(1).max(180),
        width: z.number().positive().max(10000),
        height: z.number().positive().max(10000),
      }),
      scale: z.number().positive().max(3),
      offsetX: z.number().min(-1).max(1),
      offsetY: z.number().min(-1).max(1),
      fillColor: color,
    })
    .optional(),
  textLayers: z
    .array(
      z.object({
        id: z.string().uuid(),
        text: z.string().max(140),
        mode,
        font,
        color,
        scale: z.number().min(0.2).max(2),
        offsetX: z.number().min(-1).max(1),
        offsetY: z.number().min(-1).max(1),
      }),
    )
    .max(6)
    .refine(
      (layers) =>
        new Set(layers.map((layer) => layer.id.toLowerCase())).size ===
        layers.length,
      "Cada texto precisa ter um identificador próprio.",
    ),
});
export const studioDocumentSchema = z.object({
  name: z.string().trim().min(1).max(120),
  variantId: z.string().uuid(),
  recipe: studioRecipeSchema,
  retouchedAssetId: z
    .string()
    .uuid()
    .transform((value) => value.toLowerCase())
    .nullable()
    .default(null),
});
export type StudioDocument = z.infer<typeof studioDocumentSchema>;
export type StudioProject = StudioDocument & {
  id: string;
  revision: number;
  updated_at: string;
  author: string | null;
};
export type StudioProduct = {
  id: string;
  name: string;
  geometry: PrintGeometry;
  margins: PrintMargins;
  mockup?: ProductMockup | null;
  doubleSided?: boolean;
  rimColor?: "black" | "white";
};
export function initialStudioArtwork(): StudioArtwork & {
  textLayers: NonNullable<StudioArtwork["textLayers"]>;
} {
  return {
    text: "",
    mode: "centered",
    font: "modern",
    textColor: "#ffffff",
    colors: ["#176957", "#124536"],
    gradient: "diagonal",
    backgroundType: "color",
    textLayers: [],
  };
}
export function studioAssetIds(doc: StudioDocument) {
  return [
    ...new Set(
      [
        doc.recipe.backgroundImage?.asset.dataUrl.match(studioAssetPath)?.[1],
        doc.retouchedAssetId,
      ].filter((id): id is string => Boolean(id)),
    ),
  ];
}
