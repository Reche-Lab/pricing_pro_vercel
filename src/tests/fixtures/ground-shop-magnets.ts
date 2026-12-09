import { publicCommerceProduct } from "@/repositories/commerce";
import { discoverySource } from "./commerce-discovery";

export const groundShopMagnetProduct = publicCommerceProduct({
  ...discoverySource,
  id: "00000000-0000-4000-8000-000000000010",
  slug: "ima-5-5cm-redondo", name: "Imã 5,5cm - Redondo", category: "Imã",
  description: "Descrição do ímã cadastrada no painel.", minQuantity: 1,
  imageUrl: "/mockups/ima-redondo-v1/base-verso.png",
  geometry: { ...discoverySource.geometry!, widthMm: 55, heightMm: 55 },
});
