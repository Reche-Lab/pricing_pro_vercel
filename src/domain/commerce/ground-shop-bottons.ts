export const groundShopBottonSizes = [
  { slug: "botton-2-5-cm", size: "2,5 cm", diameterMm: 25, label: "Pequeno e discreto",
    description: "Uma opção compacta para símbolos, iniciais e desenhos simples. Para equipes e pequenos brindes, prefira uma arte com poucos detalhes e confira a leitura no tamanho final." },
  { slug: "botton-3-5-cm", size: "3,5 cm", diameterMm: 35, label: "Equilíbrio entre arte e presença",
    description: "Um tamanho intermediário para marcas, nomes e mensagens curtas em eventos, campanhas e encontros de equipes. Compare o espaço disponível para a sua arte antes de escolher." },
  { slug: "botton-4-5-cm", size: "4,5 cm", diameterMm: 45, label: "Mais espaço para sua mensagem",
    description: "Uma alternativa para combinar imagem e texto sem concentrar tudo em uma área pequena. Pode acompanhar ações corporativas, congressos e lembranças com uma mensagem de destaque." },
  { slug: "botton-5-5-cm", size: "5,5 cm", diameterMm: 55, label: "Uma arte com mais destaque",
    description: "O formato de 5,5 cm oferece mais área para ilustrações e mensagens. Considere-o para campanhas de conscientização e eventos em que a arte precisa chamar atenção." },
] as const;

export function groundShopBotton(slug: string | undefined, product: { slug?: string; personalized: boolean }) {
  return slug === "ground-shop" && product.personalized ? groundShopBottonSizes.find(size => size.slug === product.slug) : undefined;
}
