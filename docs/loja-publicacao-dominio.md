# Publicação, Frete, Pagamentos e Domínio da Loja

## Ampliação: Domínio, DNS e E-mail Por Tenant

- [x] Solicitação por hostname, prova TXT exclusiva e isolamento entre tenants.
- [x] Registros esperados configurados pelo superadmin; consulta DNS sob demanda com resultados e cópia.
- [x] Etapas separadas para Vercel, propriedade, apontamento, HTTPS e vínculo no deploy.
- [x] SMTP por loja com senha criptografada, teste para o administrador e ativação explícita.
- [x] Código de acesso do comprador enviado pela empresa quando ativado, sem fallback silencioso em caso de erro.
- [x] Proteção de origem, permissões, limites de uso, bloqueio de destinos SMTP privados e auditoria sem segredos.
- [x] Testes unitários, integração local, build e conferência visual mobile/desktop.

O cadastro de DNS não altera registros no provedor e não modifica o projeto Vercel. A ativação de host continua exigindo a configuração do operador em `COMMERCE_CUSTOM_DOMAINS` e redeploy. O SMTP próprio é exclusivo das mensagens de acesso dos compradores da loja; convites e recuperação de senha dos usuários administrativos continuam no SMTP da plataforma.

### Ativação da ampliação

1. Aplique **`0077_commerce_domains_email.sql`** antes do deploy, depois das migrations anteriores. Não há nova variável de ambiente obrigatória. A senha SMTP usa a `APP_ENCRYPTION_KEY` existente, que não deve ser trocada sem migrar os segredos já criptografados.
2. Em **Loja online → Domínio e DNS**, solicite o hostname e, se desejado, a versão www. Os hosts são reservados separadamente por tenant. A solicitação não muda o roteamento atual nem a loja anterior.
3. Em **Superadmin → Domínios das lojas e DNS**, expanda a solicitação, cadastre os registros exatos de Settings → Domains da Vercel e registre as confirmações manuais de inclusão no projeto e HTTPS. Não são testes automáticos de certificado/disponibilidade.
4. O tenant copia os registros e a prova TXT `_pricing-pro.<hostname>` para o provedor DNS. Clique **Verificar DNS agora**. Endereços A/AAAA extras que não correspondem à configuração esperada impedem aprovação. TXT de propriedade da plataforma não substitui TXT eventualmente exigido pela Vercel. O TTL exibido é o esperado, não uma medição de propagação global.
5. O superadmin autoriza após uma consulta válida dos últimos dez minutos. A etapa final continua sendo mesclar os hosts em `COMMERCE_CUSTOM_DOMAINS` e fazer redeploy. Não apague os hosts de outros tenants; a primeira entrada de cada tenant define o domínio principal. Alterar os registros no painel invalida a aprovação e a consulta, mas não remove hosts do deploy. Para desativar um host já em uso, remova o vínculo no ambiente e publique novamente.
6. Em **Loja online → E-mail da empresa**, informe host SMTP público, porta 587/STARTTLS ou 465/TLS, usuário, senha de aplicativo/SMTP e remetente autorizado. O nome do remetente pode ser **Ground Shop** e o endereço deve ser uma conta/alias autorizado pelo provedor da empresa, não um endereço inventado.
7. Salve, envie o teste para seu próprio e-mail administrativo, confira recebimento/spam, marque a confirmação e ative. A aceitação pelo SMTP não garante entrega em todas as caixas. Configure SPF/DKIM/DMARC conforme o provedor de e-mail, preservando MX/TXT ao alterar o site. [Opções TLS do Nodemailer](https://nodemailer.com/smtp).
8. Campos de senha vazios preservam o segredo existente. Alterar uma configuração desativa o SMTP próprio até um novo teste/ativação; nesse intervalo é usado o SMTP da plataforma, se houver. Com SMTP próprio ativo, uma falha não provoca fallback silencioso. A operação de login informa indisponibilidade e não mantém um código válido cujo envio foi recusado.

As APIs novas exigem admin/owner do tenant ou superadmin, verificação de origem em mutações e rate limiting. O envio de teste só usa o e-mail administrativo obtido da sessão; o corpo não aceita destinatário arbitrário. O transporte resolve e fixa um IP público, rejeita redes locais/especiais, exige TLS com validação de certificado e limita tempos de conexão. A senha nunca é retornada no GET nem escrita na auditoria. As tabelas têm RLS e negam leitura SQL aos papéis públicos `anon`/`authenticated`.

Validação concluída: 842 testes unitários, 24 testes de integração em PostgreSQL local novo (incluindo cinco regressões de persistência/isolamento de domínio e SMTP), lint e build de produção com checagem de tipos aprovados. Testes focados adicionais confirmaram a atualização imediata do aviso de prontidão após ativar/desativar o remetente. `scripts/commerce-domains-email-browser.mjs` verificou solicitação raiz/www, permissões de owner/superadmin, cadastro dos registros, bloqueios de aprovação, distinção entre autorização e deploy, senha criptografada, preservação do segredo em campos vazios, teste e ativação explícita em 1440/390/320 px, sem overflow ou inputs esticados. No navegador, somente as consultas DNS e a entrega SMTP foram simuladas; os demais handlers, permissões e gravações usaram o servidor e o banco reais locais. Nenhum DNS, domínio Vercel, e-mail, cobrança ou dado de produção foi alterado.

## O Que Bloqueava a Publicação

A mensagem antiga agrupava três verificações: ao menos um produto marcado para
publicação, condições de compra preenchidas e entrega/retirada habilitada.
Cadastrar os produtos internos ou as credenciais Mercado Pago não satisfazia as
outras verificações. A cotação Melhor Envio estava limitada à prévia administrativa.

Agora a loja apresenta **Preparação para publicar**, com atalhos para cada pendência.
O servidor retorna os itens efetivamente ausentes. Uma forma de pagamento salva
também é necessária para publicar uma loja habilitada.

## Implantação

1. Aplique as migrations pendentes até **`0077_commerce_domains_email.sql`** no Supabase do deploy antes de publicar o código.
   A `0069_commerce_launch_settings.sql` introduziu as configurações de Checkout Pro e frete; a `0077` acrescenta domínio/DNS e SMTP por tenant, sem alterar DNS ou enviar e-mails automaticamente.
2. Publique o código e mantenha `COMMERCE_ENABLED=true` no ambiente Vercel.
3. Mantenha `APP_URL=https://liaflow-calcula.vercel.app` enquanto esse for o domínio
   do painel. Não o substitua pelo domínio comercial da Ground Shop.
4. Confira SMTP (login do comprador por código), Storage privado/público já usados
   pela loja e o funcionamento dos uploads. O painel sinaliza SMTP/HTTPS ausentes,
   mas não realiza uma entrega de e-mail nem uma compra como teste automático.
5. Salve primeiro como **Rascunho** se ainda precisar configurar pagamentos.

## Configuração Por Tenant

### Catálogo e Condições

Em **Loja online → Loja e catálogo** selecione o canal, confira os preços copiados,
ative **Publicar este produto** nos produtos desejados e revise as condições de
compra/produção/entrega/privacidade. As páginas institucionais não substituem esse
campo de condições do checkout. Os textos devem ser revisados pela operação.

### Entrega e Retirada

Podem coexistir:

- **Retirada gratuita**: exige endereço/horário.
- **Entrega com preço fixo**: a tarifa vale para qualquer CEP; use somente se a
  operação atender toda a área de venda nessas condições. Não há cerca geográfica.
- **Melhor Envio no checkout**: utiliza a conexão do tenant em Configurações,
  CEP do remetente, dimensões/pesos dos produtos e a seleção inteligente de caixa.

Para Melhor Envio, configure produção, serviços, conexão válida, CEP de origem e
ao menos uma embalagem ativa. Produtos publicados precisam ter largura,
comprimento, altura e peso positivos. Sandbox permanece restrito à prévia.
Falhas da transportadora não inventam um frete gratuito; opções fixa/retirada
continuam disponíveis se habilitadas.

O produto oferece estimativa. No checkout, **Calcular frete do carrinho** consulta
todos os itens e permite selecionar um serviço, como PAC/SEDEX, conforme retornado
pelo provedor. Seguro usa o valor dos produtos calculado no servidor e é distribuído
entre volumes, sem multiplicar o valor declarado pela quantidade de caixas.

A cotação do checkout é privada, válida por 15 minutos e vinculada a tenant,
sessão, revisão/conteúdo/valor do carrinho, revisão da loja e CEP. O servidor não
aceita o preço enviado pelo comprador. O serviço selecionado e o preço são
preservados no pedido; mudar carrinho/CEP ou expirar exige nova cotação.
Cotar e confirmar um pedido não compram frete nem emitem etiqueta automaticamente.

Endpoints novos:

- `POST /api/store/{slug}/checkout-delivery`: sessão opaca do comprador, body
  `{ "postalCode": "01001000", "revision": 2 }`. Retorna opções com `quoteId`
  para transportadoras; informe esse ID como `shippingQuoteId` no checkout.
- `POST /api/commerce/{slug}/preview/checkout-delivery`: prévia administrativa do
  próprio tenant, acrescentando `lines` ao body. Não grava cotações nem pedidos.

### Mercado Pago

Em **Pagamentos**, configure o Access Token do vendedor e a chave de assinatura dos
Webhooks; habilite Checkout Pro. As credenciais são do tenant, não da assinatura.
Escolha Pix, crédito, débito, boleto e o máximo de parcelas (1–12). As restrições
são enviadas em `payment_methods` de novas preferências; preferências já criadas
mantêm sua configuração original.

A disponibilidade final depende da conta, país, bandeira e elegibilidade do
Mercado Pago. Marcar débito não garante todos os cartões/bancos. Juros, taxas e
parcelamento sem juros são definidos na conta do vendedor; não são prometidos
pelo limite de parcelas da plataforma. Saldo da carteira não é removido por esses
controles. [Documentação oficial das preferências](https://www.mercadopago.com.br/developers/pt/docs/checkout-pro-preferences/additional-settings/payment-methods).

Copie a URL exibida na aba Pagamentos para a configuração de Webhooks de pagamento
da aplicação Mercado Pago do vendedor:

`https://liaflow-calcula.vercel.app/api/store/ground-shop/payment-webhook`

O retorno do navegador não comprova pagamento; a reconciliação existente confere
assinatura, recebedor, pedido, moeda e valor consultando a API. Nenhuma compra real
ou alteração na conta Mercado Pago foi executada pela implementação.

## URL Inicial e Domínio Próprio Ground Shop

Sem domínio autorizado, a URL é:

`https://liaflow-calcula.vercel.app/loja/ground-shop`

Em **Domínio e DNS**, registre `groundshop.com.br` como domínio desejado.
Esse campo não altera DNS, cria certificado ou autoriza o domínio sozinho.

Antes de retirar o site atual do ar:

1. Homologue catálogo, frete com embalagens reais, acesso por e-mail, artes,
   checkout e confirmação por webhook na URL da plataforma.
2. No mesmo projeto Vercel do Pricing Pro, adicione `groundshop.com.br` e
   `www.groundshop.com.br` em **Settings → Domains**.
3. Configure no provedor DNS os registros **exatos** exibidos pelo Vercel para
   este projeto. Em geral, domínio raiz usa A e www usa CNAME; não copie IPs antigos
   sem conferir. Preserve MX, SPF, DKIM e outros TXT usados pelo e-mail.
   [Guia oficial Vercel](https://vercel.com/docs/domains/set-up-custom-domain).
4. Configure no ambiente de produção Vercel e faça redeploy:

```dotenv
COMMERCE_CUSTOM_DOMAINS='{"groundshop.com.br":"ground-shop","www.groundshop.com.br":"ground-shop"}'
```

No formulário de variáveis do Vercel, o nome é `COMMERCE_CUSTOM_DOMAINS` e o valor
é somente o JSON, sem o nome da variável nem as aspas simples externas do `.env`.

5. A primeira entrada do tenant é a URL principal. O www e as páginas públicas
   `/loja/ground-shop/...` na plataforma redirecionam para ela, mantendo o caminho
   e a query. A loja passa a atender `/`, `/catalogo`, `/produto/{id}`,
   `/carrinho`, `/conta`, `/checkout`, `/pedidos` e as páginas institucionais.
6. Confira HTTPS, domínio principal no Vercel, carrinho e retorno de pagamento.
   O webhook continua no domínio do painel. Cookies de compra são host-only;
   carrinhos criados antes da troca de domínio não migram entre os hosts.
   Redirecione somente o `www` comercial para o domínio comercial principal;
   **não redirecione `liaflow-calcula.vercel.app` inteiro para a loja**.
7. Envie `https://groundshop.com.br/sitemap.xml` ao Search Console. Canonical,
   Open Graph, dados estruturados, sitemap e robots passam a usar o domínio da loja.

O registro de hosts é operado pela administração da plataforma, com associação
explícita host → tenant. Não há autoatendimento para reivindicar domínio alheio,
gerenciamento de DNS ou provisionamento automático via API Vercel nesta versão.
No domínio comercial, APIs de outros tenants e o painel administrativo não são
expostos; mutações exigem mesma origem e o slug correto. A prévia continua privada
na URL do painel. Não habilite o mapeamento antes de validar propriedade e DNS.

## Migração SEO da Nuvemshop Ground Shop

O mapa auditado em `src/domain/commerce/legacy-urls.ts` trata somente o tenant
`ground-shop`, na rota pública da loja. As URLs antigas conhecidas recebem
redirecionamento permanente **308** para produtos, categorias, campanhas e páginas
institucionais equivalentes. Não há migration, nova variável ou alteração de DNS.
O host principal/www continua sendo definido por `COMMERCE_CUSTOM_DOMAINS`.
O painel e os demais tenants não herdam esse mapa.

Exemplos:

| Caminho antigo | Destino atual |
|---|---|
| `/produtos/botton-35mm-personalizado/` | `/produto/botton-3-5-cm` |
| `/bottons-personalizados/` | `/categoria/Botton` |
| `/produtos/` | `/catalogo` |
| `/termosdeuso/` | `/termos-de-uso` |
| `/outubro-rosa-e-novembro-azul/outubro-rosa/` | `/campanhas/outubro-rosa` |

O destino é conferido no catálogo público do próprio tenant a cada requisição.
Produto inativo/retirado ou categoria sem produtos não recebe redirect. Campanhas
precisam estar publicadas, disponíveis na biblioteca pública e dentro da vigência;
a biblioteca também precisa estar habilitada e a loja publicada. A categoria antiga
de Outubro Rosa/Novembro Azul aponta para o índice de campanhas somente enquanto
esse índice tiver campanhas públicas. Não se criam produtos, artes ou compras para
atender a uma URL antiga.

Parâmetros de variantes e quantidades da Nuvemshop, seleções antigas de arte,
contatos e parâmetros de ação/retorno são descartados. Somente UTM e identificadores
de campanhas publicitárias conhecidos são preservados, com tamanho limitado e sem
caracteres de controle. O comprador seleciona novamente quantidade, arte e condições;
um pacote antigo não congela seu preço na loja atual. URLs atuais com seleção de
arte e a jornada normal de compra não são alteradas por esse tratamento.

### Cobertura das exportações de 4 de dezembro de 2026

Comparação offline com o sitemap público consultado durante a implementação:

| Exportação | Entradas | Com redirect no mapa | URL atual | Arquivos técnicos | Revisão/sem equivalente |
|---|---:|---:|---:|---:|---:|
| 404 (`Tabela.csv`) | 140 | 96 | 1 | 0 | 43 |
| Soft 404 (`Tabela(1).csv`) | 9 | 0 | 0 | 0 | 9 |
| Rastreada, não indexada (`Tabela(2).csv`) | 206 | 138 | 1 | 24 | 43 |
| Cópia sem canônica (`Tabela(3).csv`) | 3 | 2 | 0 | 0 | 1 |
| Google escolheu outra canônica (`Tabela(4).csv`) | 15 | 13 | 0 | 0 | 2 |

São contagens de linhas dos arquivos, não de pessoas nem necessariamente de URLs
distintas entre exportações. Os 249 redirects candidatos tinham destinos presentes
no sitemap consultado; a rota continua verificando sua disponibilidade real.
O `/blog/` já resolvia para o blog atual. O artigo
`/blog/historia-bottons-pequenos-objetos-grandes-mensagens` estava acessível com HTML,
canônica própria, indexação permitida e dados estruturados de artigo. Sua inclusão
nos resultados depende do Google, não de um redirect ou de criar outra cópia.

Continuam deliberadamente sem redirect automático:

- Ímãs de 3,5 cm: o catálogo consultado só publicava o ímã de 5,5 cm. Não substituir tamanho.
- Chaveiros genéricos/dupla face antigos: há versões com aro preto, branco e uma face; os IDs antigos de variante não comprovam a equivalência.
- Produtos sem tamanho/modelo inequívoco, como `/produtos/abridorcomima` e `/produtos/imascomfoto`.
- Artes e temas antigos não publicados atualmente: CIPA, brigada, bandeiras, religiosos, Congresso 2025, autismo, casamento e outros. Recuperar a campanha/arte antes de definir um equivalente.
- O artigo antigo de aniversário de 15 anos: recuperar seu texto ou definir substituto editorial realmente equivalente, sem encaminhar para outro artigo apenas por tratar de bottons.
- Rotas técnicas da plataforma anterior, como `/stats/record_visit`, `/stats/web_vitals`, `/fb-capi` e `/cdn-cgi/l/email-protection`.

Esses endereços mantêm 404. Os nove exemplos antes classificados como soft 404 já
retornavam 404 verdadeiro na consulta pública realizada; não se inventa uma página
válida para eliminá-los do relatório. CSS, favicon e manifesto não precisam ser
indexados como páginas, mas seus acessos necessários à renderização não são bloqueados.
O sitemap segue emitindo apenas URLs atuais, sem aliases, variantes antigas ou privadas.

### Auditoria e publicação

`scripts/commerce-legacy-url-audit.mjs` compara CSVs com uma cópia local do sitemap.
É uma leitura offline: não consulta banco, não usa credenciais nem modifica produção.
Usa o parser CSV para respeitar campos entre aspas, vírgulas e quebras de linha dos
arquivos do Search Console. Sem `--summary`, também lista a decisão por caminho.

```bash
node scripts/commerce-legacy-url-audit.mjs --summary --sitemap /tmp/groundshop-sitemap.xml "/caminho/Tabela.csv"
```

1. Faça deploy do código. Não é preciso mudar os cadastros ou as canônicas atuais.
2. Confira uma URL antiga de cada família e seu destino final. Aliases legados conhecidos agora são resolvidos diretamente para o host principal pela aplicação, após conferir o catálogo. A barra final e uma regra externa de www na Vercel ainda podem acrescentar saltos. O destino não deve apontar novamente para outro alias antigo.
3. No Search Console, confira o sitemap atual e inspecione os destinos de produtos/categorias e o artigo atual citado acima. Solicite indexação das páginas importantes, não das URLs antigas de redirect ou dos arquivos CSS.
4. Use **Validar correção** somente para problemas efetivamente corrigidos. URLs antigas redirecionadas deixam de ser 404 e podem aparecer como **Página com redirecionamento**, o que é esperado; isso não garante indexação imediata do destino.
5. Não espere zerar a lista: os endereços sem equivalente continuam 404 legítimos. Reavalie os pendentes quando recuperar artes/produtos e acrescente somente relações confirmadas ao mapa. Se renomear/remover o slug de um destino, revise seu mapeamento; não há aproximação automática por nome ou SKU.

Referências: [migração de URLs](https://developers.google.com/search/docs/crawling-indexing/site-move-with-url-changes),
[tratamento de 404 e soft 404](https://developers.google.com/search/docs/crawling-indexing/troubleshoot-crawling-errors)
e [redirecionamentos permanentes](https://developers.google.com/search/docs/crawling-indexing/301-redirects).

## Revisão Orgânica dos Bottons: 4 de Dezembro de 2026

### Avaliação e escopo implementado

A revisão confirmou que a categoria já tinha H1, canonical, permissão de indexação,
sitemap e HTML inicial. Não foi necessário reconstruir a loja ou alterar as URLs.
O problema concreto da migração era a ausência do alias de 4,5 cm sem hífen entre
o número e `mm`. Ele foi acrescentado ao mapa confirmado, sem redirect genérico
para a home e preservando a conferência de disponibilidade do catálogo.

Somente a Ground Shop recebe os novos textos dos quatro modelos conhecidos:

- Categoria `/categoria/Botton`: title **Bottons personalizados com sua arte | Ground Shop**,
  H1 **Bottons personalizados**, introdução e guia abaixo da grade, sem deslocar os produtos.
- Comparação de 2,5/3,5/4,5/5,5 cm com imagens do catálogo publicado, orientação de
  uso, links aos modelos e quantidade mínima calculada dos produtos disponíveis.
- Explicações sobre arte, descontos por quantidade/arte, orçamento em PDF e frete
  por CEP, respeitando as opções de preparação, entrega e retirada da loja.
- H1, title e descrições próprios para os quatro tamanhos; links HTML da home,
  menu, rodapé, produtos e artigos relevantes para a categoria. Os artigos
  relacionados só são oferecidos quando efetivamente disponíveis no blog.
- Breadcrumb dos quatro produtos inclui a categoria. `Product`/`Offer`, moeda,
  disponibilidade e preços reais continuam calculados pelas regras existentes:
  o preço condicionado à quantidade não se torna o preço de uma unidade.

Não foram inventados materiais, avaliações, fotos de pedidos, entrega nacional
garantida ou prazos. As imagens são as já cadastradas, sem alegar que um mockup é
uma fotografia real. Não se alteram nomes salvos, slugs, SKUs, preços, carrinho,
checkout, enquadramento, aprovação ou PDF. Nenhuma migration, variável, DNS,
configuração externa ou publicação foi executada nesta revisão.

### Auditoria HTTP antes da publicação

Consulta pública por GET em **04/12/2026 às 15h48 (Brasília)**, antes das alterações
locais. `G` significa `https://groundshop.com.br`; `W`, `https://www.groundshop.com.br`.
Cada linha mostra os códigos até o último retorno, inclusive o HTTP final.

| URL legada testada em produção | Códigos | Saltos | Destino final observado |
|---|---|---:|---|
| G`/produtos/botton-25-mm-personalizado` | 308 → 200 | 1 | G`/produto/botton-2-5-cm` |
| G`/produtos/botton-25-mm-personalizado/` | 308 → 308 → 200 | 2 | G`/produto/botton-2-5-cm` |
| W`/produtos/botton-25-mm-personalizado` | 307 → 308 → 200 | 2 | G`/produto/botton-2-5-cm` |
| W`/produtos/botton-25-mm-personalizado/` | 307 → 308 → 308 → 200 | 3 | G`/produto/botton-2-5-cm` |
| G`/produtos/botton-35mm-personalizado` | 308 → 200 | 1 | G`/produto/botton-3-5-cm` |
| G`/produtos/botton-35mm-personalizado/` | 308 → 308 → 200 | 2 | G`/produto/botton-3-5-cm` |
| W`/produtos/botton-35mm-personalizado` | 307 → 308 → 200 | 2 | G`/produto/botton-3-5-cm` |
| W`/produtos/botton-35mm-personalizado/` | 307 → 308 → 308 → 200 | 3 | G`/produto/botton-3-5-cm` |
| G`/produtos/botton-45mm-personalizado` | 404 | 0 | G`/produtos/botton-45mm-personalizado` |
| G`/produtos/botton-45mm-personalizado/` | 308 → 404 | 1 | G`/produtos/botton-45mm-personalizado` |
| W`/produtos/botton-45mm-personalizado` | 307 → 404 | 1 | G`/produtos/botton-45mm-personalizado` |
| W`/produtos/botton-45mm-personalizado/` | 307 → 308 → 404 | 2 | G`/produtos/botton-45mm-personalizado` |
| G`/produtos/botton-55-mm-personalizado` | 308 → 200 | 1 | G`/produto/botton-5-5-cm` |
| G`/produtos/botton-55-mm-personalizado/` | 308 → 308 → 200 | 2 | G`/produto/botton-5-5-cm` |
| W`/produtos/botton-55-mm-personalizado` | 307 → 308 → 200 | 2 | G`/produto/botton-5-5-cm` |
| W`/produtos/botton-55-mm-personalizado/` | 307 → 308 → 308 → 200 | 3 | G`/produto/botton-5-5-cm` |

### Validação HTTP do código local

Consulta GET ao Next em desenvolvimento em **04/12/2026 às 16h15 (Brasília)**,
usando apenas leitura de catálogo/blog públicos, sem carrinho, autenticação,
pagamentos ou gravações. Prefixo `L`: `http://127.0.0.1:3012/loja/ground-shop`.
O mapeamento de domínios foi desabilitado somente no processo local; não no `.env`.

| URL local testada | Códigos | Saltos | Destino final |
|---|---|---:|---|
| L`/produtos/botton-25-mm-personalizado` | 308 → 200 | 1 | L`/produto/botton-2-5-cm` |
| L`/produtos/botton-25-mm-personalizado/` | 308 → 308 → 200 | 2 | L`/produto/botton-2-5-cm` |
| L`/produtos/botton-35mm-personalizado` | 308 → 200 | 1 | L`/produto/botton-3-5-cm` |
| L`/produtos/botton-35mm-personalizado/` | 308 → 308 → 200 | 2 | L`/produto/botton-3-5-cm` |
| L`/produtos/botton-45mm-personalizado` | 308 → 200 | 1 | L`/produto/botton-4-5-cm` |
| L`/produtos/botton-45mm-personalizado/` | 308 → 308 → 200 | 2 | L`/produto/botton-4-5-cm` |
| L`/produtos/botton-55-mm-personalizado` | 308 → 200 | 1 | L`/produto/botton-5-5-cm` |
| L`/produtos/botton-55-mm-personalizado/` | 308 → 308 → 200 | 2 | L`/produto/botton-5-5-cm` |

Nenhum loop nos oito casos. A normalização padrão de barra final do Next foi
preservada para não alterar toda a plataforma apenas para economizar um salto.
Testes de rota/middleware cobrem também host principal, www e URL da plataforma,
incluindo o destino absoluto final, descarte de parâmetros legados e produtos
indisponíveis. Isso não substitui a verificação do domínio real após o deploy.

Categoria e quatro produtos locais retornaram 200, um único H1, metadados e dados
estruturados presentes **no HTML inicial**, canonical próprio e `index, follow`.
`robots.txt` e sitemap retornaram 200. O sitemap continha 36 URLs atuais, incluindo
categoria e quatro modelos, sem os aliases antigos. O canonical local usa o
prefixo local; o domínio público correto é coberto nos testes de metadados.

O script reproduz a consulta sem credenciais, executando apenas GET público:

```bash
node scripts/commerce-seo-http-audit.mjs --live --output /tmp/groundshop-seo-production.json
node scripts/commerce-seo-http-audit.mjs --local http://127.0.0.1:3012/loja/ground-shop --output /tmp/groundshop-seo-local.json
```

### Dependência externa: www na Vercel

O primeiro **307** de www foi observado em produção e ocorre antes da aplicação.
O código do projeto usa **308**. Em **Vercel → Settings → Domains**, há duas opções:

1. Alterar o redirect externo de www de 307 para **308 permanente**. Mantém um
   salto adicional antes da resolução da URL antiga, mas deixa de ser temporário.
2. Para reduzir a cadeia, conectar também www diretamente ao ambiente Production
   deste mesmo projeto, sem redirect externo. Com ambos os hosts no mapeamento
   autorizado, a aplicação normaliza URLs atuais e envia aliases antigos
   diretamente ao destino canônico depois de conferir o catálogo.

Preserve a ordem de `COMMERCE_CUSTOM_DOMAINS` com o domínio sem www primeiro para
Ground Shop. Não altere o domínio do painel, outros tenants, `APP_URL`, DNS ou
registros de e-mail por causa desta revisão. Nenhuma dessas configurações foi
mudada automaticamente. O status real deve ser conferido novamente após o deploy.

### Arquivos e testes

Conteúdo editorial: `src/domain/commerce/ground-shop-bottons.ts`,
`src/domain/commerce/store-content.ts`, `GroundShopBottonsGuide.tsx` e
`ground-shop-bottons.module.css`. Integração visual: `Storefront.tsx`, `StoreHome.tsx`,
`StoreCategoryNavigation.tsx`, `StoreFooter.tsx`, `blog/StoreBlog.tsx` em
`src/components/commerce/`, além das páginas pública e preview que renderizam o blog.
Metadados: `src/services/commerce/product-seo.ts` e `store-seo.ts`.
Roteamento: `src/domain/commerce/domains.ts`, `legacy-urls.ts` e a página pública
`src/app/loja/[slug]/[[...path]]/page.tsx`.

Os testes focados incluem `ground-shop-bottons-guide`, `commerce-product-routes`,
`commerce-product-urls`, `commerce-domain-middleware`, `commerce-legacy-urls`,
`commerce-store-content`, menu/rodapé e a fixture dos quatro bottons. Os scripts
`commerce-seo-browser.mjs` e `commerce-seo-http-audit.mjs` permitem repetir a
conferência visual/HTML/HTTP.

Validação final local: **190 testes distintos em 21 arquivos**, executados em dois
lotes com um worker e limite de heap; TypeScript focado sem diagnósticos, ESLint
dos arquivos alterados sem erros/avisos e `git diff --check` aprovado. As regressões
cobrem também carrinho, checkout, frete, preços por quantidade, artes, blog,
institucionais e PDF de orçamento. Não houve teste de compra real.

Playwright verificou **20 cenários**: home/categoria em 1440/390/320 px nos dois
temas e quatro produtos em 1440 px claro/390 px escuro. Imagens carregadas,
conteúdo público preservado mesmo quando a API simulada do carrinho falha,
grade antes do guia, links e formulários presentes e ausência de overflow
horizontal. Capturas desktop/mobile também foram inspecionadas visualmente.
Esses testes de navegador usam catálogo/API simulados; a auditoria HTTP local
descrita acima usa o catálogo público real somente para leitura.

Não foi executado build completo nesta rodada para evitar o consumo elevado de
memória já observado nesta máquina. Integrações externas, regras do painel Vercel,
indexação e rastreamento pós-deploy continuam dependendo da homologação indicada.

### Checklist do Search Console após publicar

1. Repetir a auditoria HTTP em produção e conferir a leitura de
   `https://groundshop.com.br/sitemap.xml`, sem URLs legadas ou redirecionadas.
2. Inspecionar `/categoria/Botton` e os quatro `/produto/botton-X-Y-cm` listados
   acima; executar o teste ao vivo e conferir conteúdo e dados estruturados.
3. Comparar canonical declarado e canonical selecionado pelo Google. Solicitar
   indexação dos destinos atuais importantes, não dos aliases redirecionados.
4. Acompanhar impressões, cliques e posição média de “botton personalizado”,
   “bottons personalizados” e buscas por tamanho, com filtro das páginas atuais.

HTML válido, 308 e sitemap não comprovam indexação nem garantem posição. Esses
resultados só podem ser confirmados no Search Console após novo rastreamento.

## Devoluções e Frete nas Listagens do Google

Implementação de 5 de dezembro de 2026. Os avisos de `hasMerchantReturnPolicy` e
`shippingDetails` são recomendações de enriquecimento, não justificativa para
inventar uma política, um frete grátis ou um prazo válido para todo o catálogo.

### Configuração da Política Por Tenant

Em **Loja online → Busca e catálogo → Devoluções e confiança na compra**:

1. Marque **Divulgar a política desta loja**. A opção inicia desativada, inclusive
   para lojas já existentes: nenhuma condição comercial é aprovada automaticamente.
2. Escolha o nível de informação. **Página da política, sem resumir as condições**
   publica o endereço do texto, sem presumir dias ou custos. É a opção indicada
   quando produtos personalizados ou situações diferentes exigem análise própria.
3. Para **Página, prazo e condições gerais**, informe os dias corridos após o
   recebimento, método de devolução e custo. O formulário atende Brasil, não aceita
   prazo inferior a 7 dias e só inclui valor de envio quando a loja declara uma
   cobrança fixa positiva. A validação não substitui a revisão da política real
   nem torna lícita uma cobrança: direitos legais e garantias devem ser preservados.
4. Preencha o texto público, confira a prévia e confirme a revisão. Alterar texto,
   modo, prazo ou custos desmarca a confirmação. Não inclua informações internas.
5. Clique **Salvar loja e política**. Usa o salvamento existente da loja, incluindo
   as edições atuais de catálogo/configurações, e as mesmas permissões de
   owner/admin/superadmin e proteção de origem. Erros aparecem junto ao botão.
   O indicador distingue alterações não salvas, política salva e não divulgada.
6. Com a loja publicada, confira **Ver política publicada**. O texto e as condições
   estruturadas são exibidos em `/condicoes#trocas-e-devolucoes`; o rodapé ganha
   um link direto. A prévia administrativa usa as condições salvas do próprio tenant.

A configuração fica no JSON de `commerce_stores.settings`, sem migration ou nova
variável. O salvamento é auditado pelo fluxo existente `commerce.store.save`.
Não muda as políticas de outros tenants, preços, frete ou produtos. Novos pedidos
continuam guardando o texto integral das condições vigentes na compra; textos já
registrados em pedidos não são reescritos por uma alteração posterior.

### Dados Estruturados

A política ativa é incluída sob `Organization.hasMerchantReturnPolicy` na home e
nas páginas institucionais. Nas páginas de produto, `Offer.hasMerchantReturnPolicy`
referencia o mesmo `@id`, definido na organização vendedora no próprio documento.
O modo página utiliza `merchantReturnLink`, alternativa suportada pelo Google no
nível da organização; o modo detalhado inclui país, janela de devolução, métodos
e custos explícitos. Os valores exibidos ao cliente e a marcação usam a mesma
configuração validada, sem padrão implícito de devolução proibida/gratuita.

Configurações ausentes, desativadas ou inválidas não produzem essa marcação.
O endereço respeita o domínio canônico autorizado do tenant; sem domínio próprio,
utiliza `/loja/{slug}`. O texto é escapado tanto no HTML quanto no JSON-LD.
Nenhuma avaliação, preço promocional ou disponibilidade adicional é inventada.

### Frete Variável no Merchant Center

Em **Entrega no Google Merchant Center**, expanda as orientações e use **Copiar
orientações de frete**. A referência utiliza a última configuração **salva**, não
uma alteração ainda em edição, e informa transportadora, tarifa fixa/local quando
existir, retirada, capacidade, mínimo de produção e datas sem produção.

Na conta Google do lojista, configure os destinos realmente atendidos, serviços,
tabelas/custos aplicáveis e produção separada do transporte. Compare com CEPs e
quantidades reais no checkout. O mínimo de produção não cobre automaticamente
pedidos grandes: com mínimo de 3 dias e 100 unidades/dia, 300 unidades exigem
3 dias úteis e 301 exigem 4. Esses valores vêm das regras salvas da loja.

O botão **Abrir Merchant Center** é um atalho, não uma conexão automática. Nenhuma
credencial Google é solicitada, nenhuma conta externa é alterada e não se publica
`shippingDetails` fictício. Retirada gratuita não é anunciada como frete grátis
para o Brasil. O aviso de `shippingDetails` pode continuar no Search Console,
inclusive quando houver regras cadastradas externamente; conferir cada relatório
após o processamento, sem prometer que o aviso desaparecerá.

### Validação e Ativação

Após revisar e salvar uma política em uma loja publicada, testar uma página de
produto e a página de condições no [Teste de resultados avançados](https://search.google.com/test/rich-results).
Inspecionar a URL no Search Console e aguardar novo rastreamento. Só solicitar
validação dos pontos efetivamente corrigidos. O modo página pode não fornecer
todos os detalhes opcionais; a exibição de recursos adicionais depende do Google.

As verificações locais cobrem schema estrito, revisão obrigatória, persistência
pela rota administrativa, isolamento por tenant, rejeição de origem/permissão,
HTML inicial, escaping, coerência entre página e marcação, regressão de preço,
campos numéricos vazios e orientação de frete sem valores inventados. O script
`scripts/commerce-merchant-policy-browser.mjs` verifica ativação, formulário,
prévia, salvamento simulado, nova revisão, desativação e página pública em
1440/390/320 px. Não realiza chamadas ao Google ou mutações em produção.

Resultado desta rodada: **128 testes em 15 arquivos aprovados**, executados em
lotes pequenos; TypeScript focado sem diagnósticos, ESLint sem erros/avisos e
`git diff --check` aprovado. Capturas desktop e mobile inspecionadas, sem overflow
horizontal. O servidor de desenvolvimento foi iniciado com limite de memória e
`GET /commerce` confirmou o redirecionamento esperado para autenticação (307).
Não foi executado build completo ou deploy, nem teste de integração contra o
banco de produção. Não há nova migration para aplicar.

Referências oficiais: [política de devolução](https://developers.google.com/search/docs/appearance/structured-data/return-policy)
e [listagens de comerciante](https://developers.google.com/search/docs/appearance/structured-data/merchant-listing).

## Homologação Pendente

- Compra real controlada/teste conforme as regras Mercado Pago, incluindo Pix,
  crédito/parcelas e débito elegível; conferir atualização pelo webhook.
- Frete com CEPs e quantidades reais, múltiplos produtos, pesos e caixas físicas.
- Login por e-mail, armazenamento, artes aprovadas e produção.
- Conferência comercial/jurídica das condições antes da divulgação.
- Alteração de DNS e verificação HTTPS do domínio desejado, a cargo do operador.
- Revisão comercial dos produtos/artes antigos sem equivalente no mapa de migração
  acima, e acompanhamento dos destinos no Search Console após o deploy.
