import { z } from "zod";
import { artworkFrameSchema } from "./framing";
import type { StudioProduct } from "./creation-studio";

export const MAX_EXTRA_PRINTS = 500;
const sourceReference = z.object({
  sourceId: z.string().min(1).max(200),
  revision: z.string().min(1).max(64),
});
export const printExtrasSchema = z.object({
  separateSheets: z.boolean().optional(),
  reserves: z.array(sourceReference.extend({ quantity: z.number().int().min(1).max(MAX_EXTRA_PRINTS) }).strict()).max(100).default([]),
  gifts: z.array(z.object({
    productId: z.string().uuid(),
    quantity: z.number().int().min(1).max(MAX_EXTRA_PRINTS),
    front: sourceReference.extend({ frame: artworkFrameSchema }).strict(),
    back: sourceReference.extend({ frame: artworkFrameSchema }).strict().optional(),
  }).strict()).max(20).default([]),
}).strict().superRefine((value, context) => {
  const count = value.reserves.reduce((sum, row) => sum + row.quantity, 0)
    + value.gifts.reduce((sum, row) => sum + row.quantity * (row.back ? 2 : 1), 0);
  if (count > MAX_EXTRA_PRINTS) context.addIssue({ code: "custom", message: `Inclua no máximo ${MAX_EXTRA_PRINTS} impressões extras por PDF, contando frente e verso.` });
  if (new Set(value.reserves.map(row => row.sourceId)).size !== value.reserves.length)
    context.addIssue({ code: "custom", message: "Defina uma única quantidade extra para cada arte selecionada." });
});
export type PrintExtras = z.infer<typeof printExtrasSchema>;
export type PrintExtraSource = {
  id: string;
  revision: string;
  label: string;
  quantity: number;
  imageUrl: string;
  preparedUrl: string;
};
export type PrintExtrasContext = { sources: PrintExtraSource[]; products: StudioProduct[] };
export const emptyPrintExtras = (): PrintExtras => ({ reserves: [], gifts: [], separateSheets: false });
export function extraPrintCount(extras: PrintExtras) {
  return extras.reserves.reduce((sum, row) => sum + row.quantity, 0)
    + extras.gifts.reduce((sum, row) => sum + row.quantity * (row.back ? 2 : 1), 0);
}
