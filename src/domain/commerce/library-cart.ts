import { z } from "zod";
import { CommerceError, type PriceProduct } from "./commerce";
import type { CartLine } from "./schemas";
import { libraryCropSchema } from "./library";

export const libraryKitSchema = z
  .object({
    requestId: z.string().uuid(),
    artworkId: z.string().uuid(),
    artworkVersion: z.string().uuid(),
    revision: z.number().int().nonnegative(),
    intent: z.enum(["purchase", "quote"]),
    items: z
      .array(
        z
          .object({
            productId: z.string().uuid(),
            quantity: z.number().int().min(1).max(50000),
            crop: libraryCropSchema.optional(),
          })
          .strict(),
      )
      .min(1)
      .max(10),
  })
  .strict()
  .refine(
    (value) =>
      new Set(value.items.map((item) => item.productId)).size ===
      value.items.length,
    "Escolha cada modelo apenas uma vez no kit.",
  );
export type LibraryKitInput = z.infer<typeof libraryKitSchema>;
export type LibraryKitResult = {
  lineIds: string[];
  quantity: number;
  models: number;
  items: Array<{
    productId: string;
    name: string;
    quantity: number;
    totalCents: number;
  }>;
  environment: "production" | "test";
  alreadyAdded?: boolean;
};
export function libraryKitFingerprint(input: LibraryKitInput) {
  return JSON.stringify({
    artworkId: input.artworkId,
    artworkVersion: input.artworkVersion,
    revision: input.revision,
    intent: input.intent,
    items: [...input.items].sort((a, b) =>
      a.productId.localeCompare(b.productId),
    ),
  });
}
export function libraryKitLine(
  product: Pick<
    PriceProduct,
    | "id"
    | "name"
    | "personalized"
    | "minQuantity"
    | "maxQuantity"
    | "artworkOptions"
  >,
  quantity: number,
  title: string,
  id: string,
  artworkId: string | null,
): CartLine {
  if (
    !product.personalized ||
    !Number.isInteger(quantity) ||
    quantity < product.minQuantity ||
    quantity > product.maxQuantity
  )
    throw new CommerceError(
      `Selecione de ${product.minQuantity} a ${product.maxQuantity} unidades de ${product.name}.`,
    );
  return {
    id,
    productId: product.id,
    quantity,
    artworkName: title.slice(0, 100),
    artworkId,
    preparation: "customer",
    ...(product.artworkOptions?.doubleSided && artworkId
      ? { backArtworkId: artworkId }
      : {}),
  };
}
export function appendLibraryKit(current: CartLine[], additions: CartLine[]) {
  const lines = current.map((line) => ({ ...line })),
    lineIds: string[] = [];
  for (const addition of additions) {
    const existing = lines.find(
      (line) =>
        line.productId === addition.productId &&
        line.artworkId === addition.artworkId &&
        addition.artworkId &&
        (line.backArtworkId || line.artworkId) ===
          (addition.backArtworkId || addition.artworkId) &&
        (line.preparation ?? "customer") === "customer" &&
        !line.productionNotes?.trim() &&
        (!line.nfc || line.nfc.mode === "home"),
    );
    if (existing) {
      existing.quantity += addition.quantity;
      lineIds.push(existing.id);
    } else {
      lines.push({ ...addition });
      lineIds.push(addition.id);
    }
  }
  return { lines, lineIds };
}
