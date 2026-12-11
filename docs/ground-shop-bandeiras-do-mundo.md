# Bandeiras do Mundo

Campanha da Ground Shop em `/campanhas/bandeiras-do-mundo`, com onze artes:
Japão, Reino Unido, Alemanha, França, Itália, Espanha, Portugal, Canadá,
Estados Unidos, Argentina e Brasil.

## Conteúdo e organização

- Categoria principal: **Bandeiras e países**.
- Subcategorias: **Ásia**, **Europa**, **América do Norte** e **América do Sul**.
- Cada arte tem título, descrição e palavras-chave próprios, com referências
  naturais a produtos personalizados, viagens, intercâmbios e eventos culturais.
- A campanha esclarece que as imagens são estampas para os produtos do catálogo,
  não bandeiras de tecido ou itens oficiais de governos, seleções ou eventos.
- O Reino Unido não é anunciado como Inglaterra. As descrições acompanham a
  composição enviada, inclusive o fundo azul-marinho da arte dos Estados Unidos.

O conteúdo está em `src/content/ground-shop-world-flags.json`. Os PNGs originais
foram preservados em `assets/commerce/ground-shop-world-flags`, fora de `public/`.
São normalizados pelo serviço existente para WebP sem perda, com miniaturas leves.
A capa utiliza a arte do Brasil. Não se cria nova funcionalidade ou migration.

## Conferir e importar

Validação local, sem banco ou Storage:

```sh
NODE_OPTIONS=--max-old-space-size=192 node scripts/import-ground-shop-campaigns.mjs --collection=bandeiras-do-mundo --check
```

Plano somente de leitura do tenant esperado, sem alterações:

```sh
NODE_OPTIONS=--max-old-space-size=192 node --env-file=.env --env-file=.env.local scripts/import-ground-shop-campaigns.mjs --collection=bandeiras-do-mundo
```

Importação das imagens fornecidas pela administração para uso na loja:

```sh
NODE_OPTIONS=--max-old-space-size=192 node --env-file=.env --env-file=.env.local scripts/import-ground-shop-campaigns.mjs --collection=bandeiras-do-mundo --apply --rights-confirmed --publish
```

Sem `--publish`, os novos registros ficam em rascunho. O destino deve ser o tenant
Ground Shop de ID `462734f0-548c-4ea4-bc57-03ccff0f936e`. Artes existentes e
configurações de campanhas anteriores são preservadas. Repetir a importação não
duplica as artes. Originais são privados; as capas usam a mídia pública existente.

As artes atendem aos modelos circulares personalizados conhecidos e ativos da
loja. O comprador ainda confere o enquadramento e escolhe a preparação no carrinho.
Não há aprovação ou desconto automático pela importação.

A página utiliza os títulos, descrições, links canônicos e sitemap do módulo de
campanhas existente. Palavras-chave ajudam a busca interna; não representam uma
promessa de indexação ou posição no Google. Todos os textos continuam editáveis
em **Loja online > Campanhas e artes** após a importação.
