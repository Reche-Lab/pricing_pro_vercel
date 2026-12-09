export function groundShopMagnetCategory(slug: string | undefined, category?: string) {
  if (slug !== "ground-shop" || !category) return false;
  const key = category.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
  return ["ima", "imas", "ima de geladeira", "imas de geladeira"].includes(key);
}

export function groundShopMagnet(slug: string | undefined, product: { slug?: string; personalized: boolean }) {
  if (slug !== "ground-shop" || !product.personalized || product.slug !== "ima-5-5cm-redondo") return undefined;
  return {
    size: "5,5 cm", diameterMm: 55,
    heading: "Ímã de geladeira personalizado redondo 5,5 cm",
    description: "Ímã de geladeira personalizado de 5,5 cm (55 mm), em formato redondo para fotos, ilustrações e marcas. Uma opção para lembranças, campanhas e brindes de empresas, com a sua própria arte.",
  };
}
