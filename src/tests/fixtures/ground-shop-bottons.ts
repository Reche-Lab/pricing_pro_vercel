import { publicCommerceProduct } from "@/repositories/commerce";
import { groundShopBottonSizes } from "@/domain/commerce/ground-shop-bottons";
import { discoverySource } from "./commerce-discovery";

export const groundShopBottonProducts = groundShopBottonSizes.map((size, index) => publicCommerceProduct({
  ...discoverySource,
  id: `00000000-0000-4000-8000-00000000000${index + 1}`,
  slug: size.slug,
  name: `Botton - ${size.size}`,
  description: `Descrição cadastrada do botton ${size.size}.`,
  category: "Botton",
  minQuantity: 1,
  imageUrl: "/mockups/botton-25mm-v1/base-verso.png",
  geometry: { ...discoverySource.geometry!, widthMm: size.diameterMm, heightMm: size.diameterMm },
}));
