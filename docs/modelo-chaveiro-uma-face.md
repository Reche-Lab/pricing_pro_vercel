# Modelo do chaveiro de uma face

Modelo ilustrativo baseado na fotografia **Chaveiro uma face frente e verso.png**
fornecida pela Ground Shop. Frente com uma arte circular, argola e corrente;
verso metálico com lingueta, sem uma segunda impressão.

## Aplicar

Após o deploy, em **Loja online > Catálogo**, abra o produto de uma face e a seção
**Preparação da arte, benefício e modelo do produto**. Selecione **Chaveiro de uma
face**, clique em **Aplicar modelo Chaveiro de uma face** e salve a loja e o catálogo.
Mantenha **Duas faces personalizadas** desmarcado. O modelo também pode ser usado
por outros tenants com o mesmo tipo de produto.

O preset preserva as ferragens da frente e exibe somente a fotografia do verso,
sem projetar a arte sobre a placa metálica. As mesmas regras valem na loja, nos
editores que usam a simulação e na imagem de produto acabado do PDF de orçamento.
Os quatro presets anteriores mantêm seu comportamento.

O diâmetro, a segurança, a sangria, o corte, os preços e os descontos não são
alterados. As camadas visuais do produto nunca integram o PDF de produção.
Uma unidade deste produto continua exigindo somente uma imagem para impressão.
Pedidos e aprovações anteriores não são reescritos.

## Arquivos

- Bases, máscaras, configuração e kit: `public/mockups/chaveiro-uma-face-v1/`.
- Fontes geradas: `assets/mockup-sources/chaveiro-uma-face-v1/`.
- Ferramenta: `image_gen` integrada, com transparência real. Prompts e referência
  estão em `origem.json`, nos dois diretórios.
- Montagem técnica: `node scripts/build-single-face-keychain-masks.mjs`.

As fotografias geradas são copiadas sem modificação. O script produz apenas as
máscaras geométricas e as camadas transparentes, e empacota o download.
Confira acabamento, escala e posição com uma peça física antes de usar como
referência comercial. A visualização permanece meramente ilustrativa.
