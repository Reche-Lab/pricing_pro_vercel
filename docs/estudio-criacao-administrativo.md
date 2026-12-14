# Estudio de criacao administrativo

Acesso pelo menu **Estudio de criacao** (`/studio`) ou pelo botao **Criar arte no
estudio** em cada item da preparacao de artes de um orcamento.

## Preparacao

Aplicar `supabase/migrations/0105_administrative_creation_studio.sql` no banco da
instalacao antes de disponibilizar a pagina. A migration cria apenas as tabelas
privadas de projetos, versoes e arquivos, com RLS, indices e referencias por empresa.
Nao altera produtos, pedidos ou artes existentes. Nao foi aplicada em producao.

O acesso exige sessao e `quotes:write`; escritas respeitam a assinatura. Nao exige
que a loja online esteja habilitada: os produtos vem do cadastro do precificador.
Produtos precisam estar ativos e possuir medidas de impressao. Quando houver um
mockup configurado na loja, ele e reutilizado; caso contrario, a previa e geometrica.

## Fluxo

O administrativo usa tema escuro, incluindo campos, menus, avisos, tooltips,
historico e janelas de envio. O estudio da loja segue a preferencia de tema ja
definida na vitrine (claro, escuro ou sistema), inclusive na previa ampliada e
na galeria. A troca de tema altera somente a interface: nao modifica as cores
da arte, as amostras de cor ou os arquivos exportados. Esta adaptacao visual
nao exige migration adicional.

1. Criar: produto, fundo por imagem ou ate quatro cores e ate seis textos
   independentes. Fontes, texto em linhas/circulo/espiral, tamanho, cor, posicao,
   arraste, alca de tamanho, centralizacao, desfazer/refazer e tela cheia.
2. Conferir: simulacao do produto, inclusive frente e verso conforme seu modelo.
3. Concluir: download PNG em 300 dpi nas medidas de corte, ou envio para um
   orcamento novo/existente. O arquivo nao inclui hardware, guias ou mockup.

Textos fora da area segura ou que nao cabem impedem a conclusao da composicao.
O editor de imagem oferece duas entradas distintas: editar somente o fundo,
mantendo os textos, ou retocar uma copia achatada de toda a arte. A composicao
continua preservada, inclusive quando a copia retocada esta selecionada.
Os ajustes internos ainda nao salvos do editor de retoque exigem salvar ou
descartar ao fechar; eles nao sao o projeto editavel de textos.

O projeto e salvo automaticamente apos uma pausa, com autor da ultima edicao,
revisao otimista e dez versoes recuperaveis. Uma edicao pendente tem recuperacao
local separada por empresa e usuario; recuperar cria um novo projeto e nao
sobrescreve outro dispositivo. A recuperacao local depende do armazenamento do
navegador. Historicos de desfazer/refazer pertencem a sessao atual.

Arquivos enviados sao validados e normalizados no servidor, com tamanho maximo
de 3 MB. O Storage privado e preferido; sem configuracao de Storage, mantem-se
uma copia no banco. As receitas guardam somente referencias autenticadas a esses
arquivos, nunca URLs externas. Limites iniciais: 100 projetos e 300 MB por empresa;
revisar armazenamento com a administracao ao atingir esses limites. Arquivos de
exportacao/rascunhos abandonados nao possuem exclusao automatica neste release.

## Orcamentos

O destino existente precisa conter a mesma variante. E possivel adicionar outra
arte ou criar uma nova versao de uma arte ativa. Novas versoes herdam a quantidade
da arte anterior; precos e quantidades do item nao mudam. A nova arte fica pendente
de aprovacao. As travas existentes de aceite e nota fiscal continuam valendo.

O envio ao item usa um identificador de operacao para evitar duplicidade em uma
repeticao da mesma tentativa. Para novo orcamento, cliente, canal e quantidade
sao obrigatorios e o precificador calcula os valores. Como a API legada de criar
orcamento nao e idempotente, falhas ambiguas interrompem novas tentativas e
orientam conferir a lista antes de repetir. Nao ha aprovacao ou envio ao cliente
automaticos. O PDF A4 segue no fluxo existente de producao, apos a aprovacao.

## Verificacao

- Unitarios: `administrative-studio`, `administrative-studio-api` e regressao dos
  testes do estudio da loja, fundos, composicao e artes dos orcamentos.
  `studio-theme-colors` verifica contraste nos dois temas;
  `store-product-mockup-disclaimer` verifica a heranca de tema na ampliacao.
- Banco: `administrative-studio-database.test.ts`, com `STUDIO_TEST_DATABASE_URL`
  apontando exclusivamente para PostgreSQL local descartavel `studio_test_*`.
- Navegador: `scripts/administrative-studio-browser.mjs`, com APIs simuladas e
  renderizadores reais. Capturas em `/tmp/administrative-studio-*.png`.
- Temas da loja: `scripts/studio-theme-browser.mjs` verifica claro/escuro nos
  estilos classico e estudio, ampliacao, galeria, preferencia persistida e cores
  da arte preservadas em desktop e celular.
