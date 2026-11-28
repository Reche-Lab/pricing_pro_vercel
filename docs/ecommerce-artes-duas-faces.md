# Artes De Frente E Verso

## Ativação

Execute `supabase/migrations/0087_commerce_double_sided_artworks.sql` antes de publicar o código. A migration mantém as provas antigas como frente; não muda produtos nem pedidos já realizados.

Na configuração de um produto em **Loja online**, abra **Preparação da arte, benefício e modelo do produto**, marque **Duas faces personalizadas: frente e verso** e escolha o aro preto ou branco. Salve a loja e o catálogo. A opção começa desativada para produtos existentes.

## Compra E Orçamento

- Cada grupo continua tendo uma quantidade comercial e um preço por produto. Duas faces não duplicam o preço, a quantidade de produtos, o peso ou o frete.
- O cliente pode enviar e enquadrar uma arte para a frente. Sem outra imagem, o verso repete essa arte e seu enquadramento; um aviso explica a repetição.
- **Quero uma imagem diferente no verso** libera envio, seleção, retoque, enquadramento e aprovação da segunda imagem. Não há espelhamento da arte do verso.
- O benefício por preparação só se aplica quando todas as imagens usadas pelo grupo estiverem aprovadas. A repetição da mesma imagem não duplica o benefício.
- **Instruções para a produção** aceita até 1.000 caracteres por grupo. O campo é salvo ao sair dele e acompanha os itens do carrinho, orçamento e pedido. O conteúdo é exibido como texto, não HTML.
- A prévia mostra as duas faces com o aro escolhido. É uma simulação ilustrativa: as medidas de segurança, sangria e corte do produto continuam determinando o arquivo de impressão.

## Produção

O pedido congela a opção do produto e cria uma prova para cada face. A equipe visualiza frente, verso e instruções do cliente. Ajustar uma face invalida somente a aprovação daquela prova; a produção continua bloqueada até ambas estarem prontas e aprovadas. Uma imagem repetida gera duas provas inicialmente iguais.

As folhas A4 incluem uma impressão de frente e uma de verso por unidade: **3 chaveiros = 3 frentes + 3 versos = 6 imagens**, inclusive quando ambas usam o mesmo arquivo. São mantidas as margens da impressora e a distância mínima entre artes.

As APIs de prova aceitam `side: "front" | "back"`, usando frente quando omitido. URLs privadas de prova usam o mesmo parâmetro. IDs de imagens são conferidos por tenant, sessão e produto; selecionar uma imagem de outra sessão é recusado. Reabrir um pedido pendente recupera as duas imagens sem permitir editar o arquivo congelado do pedido anterior.

## Verificação Local

Os testes cobrem cálculo sem duplicar o preço, aprovação de ambas as faces, isolamento por sessão/tenant, edição independente, repetição e geração do PDF com seis impressões. O teste visual `scripts/commerce-double-sided-browser.mjs` usa os componentes reais com dados locais, sem autenticação ou serviços externos, e confere desktop e mobile.
