# Métricas da Loja e Google Analytics 4

## Escopo e Checklist

- [x] Configuração GA4 independente por tenant, desativada por padrão, ID validado e acesso administrativo. Salvar as métricas não publica a loja nem altera o catálogo/pagamentos.
- [x] Consentimento opcional por loja, recusa e revisão da escolha; nenhum script/ping Google antes de aceitar. Prévia privada e pedidos de teste não enviam eventos. Sinais DNT/GPC são respeitados.
- [x] Eventos de catálogo, produto, carrinho, identificação, frete, checkout, orçamento e compra confirmada, sem dados de cadastro, artes ou termos de pesquisa. Apenas categorias de aquisição fechadas são aceitas da URL, nunca parâmetros livres.
- [x] Deduplicação de eventos de negócio no navegador, `transaction_id` estável e valores em BRL provenientes dos cálculos do servidor. Falhas no Google não interrompem compra/orçamento.
- [x] Dashboard operacional por tenant: recebimentos, pedidos pendentes, orçamentos salvos, rascunhos com/sem login e carrinhos sem conclusão, com filtros e definições explícitas. Gráfico diário interativo, produtos em pedidos pagos e layout responsivo.
- [x] Migração incremental, isolamento de tenant e CSRF. Cinco testes executados em PostgreSQL 16 vazio/descartável local: migration, reaplicação, auditoria, produção/teste, datas de atividade, totais, séries e exclusão de carrinho com orçamento salvo.
- [x] TDD e regressão global: 1.173 testes aprovados; 87 integrações condicionais ignoradas nessa execução (os cinco testes SQL novos foram executados separadamente). Lint sem avisos, tipos e `git diff --check` aprovados.
- [x] Navegador em 1440/390/320 px: painel/configuração, recusa/aceitação, inclusão no carrinho, checkout e compra confirmada, sem repetição ao recarregar. Chamadas Google interceptadas; nenhum dado enviado a serviços externos. Capturas inspecionadas, sem overflow.
- [x] Build de produção aprovado com uma CPU e heap de 1 GB (`npm run build:local`); rota administrativa incluída. PostgreSQL e servidores de teste descartáveis encerrados.

## Fontes Diferentes

O painel interno consulta pedidos, sessões e orçamentos do banco. Não é uma cópia dos relatórios GA4. A aba **Interesse na loja** mostra contadores próprios agregados por dia e produto, independentes do consentimento do Google. **Alcance da loja** acrescenta visitas e navegadores estimados mediante consentimento próprio; canais de aquisição e funis completos continuam no GA4. As fontes podem divergir por oposição, bloqueadores e interrupções. Não calcular uma taxa de conversão misturando visitas de uma amostra consentida com todos os pedidos do banco.

Orçamentos completos exigem identificação por e-mail. Rascunhos com produtos na jornada de orçamento, sem login, não são documentos emitidos. Carrinhos sem alterações por um prazo configurável são candidatos a abandono, não vendas perdidas confirmadas. Nenhum contato ou remarketing é disparado automaticamente.

## Visitas e Dispositivos

O primeiro aviso é uma faixa compacta **Cookies do seu jeito**, adaptada ao tema claro/escuro e ao celular, com **Aceitar opcionais**, **Só os essenciais**, **Personalizar** e link para a política da loja. Aceitar habilita em uma ação somente as medições configuradas pelo tenant. Só os essenciais desativa também os contadores internos; fechar o aviso inicial sem resposta tem o mesmo efeito e salva a recusa para não repetir a pergunta em cada página. A confirmação é breve, com check animado e respeito a movimento reduzido; não atrasa a aplicação da preferência.

**Personalizar** e **Privacidade e cookies**, no rodapé, abrem as escolhas individuais. Mudanças nesse painel só valem ao salvar; fechá-lo após uma decisão anterior preserva a escolha salva. Google e visitas não vêm pré-selecionados sem consentimento prévio. Sinais DNT/GPC prevalecem sobre qualquer tentativa de aceite. Não há nova migration, dependência ou mudança na coleta do servidor nesta simplificação.

Aplicar `0098_commerce_traffic.sql` antes do deploy. Em **Loja online → Métricas e GA4 → Configurar métricas**, manter **Ativar estatísticas internas agregadas** e, após revisar a política, ativar **Medir visitas e navegadores com consentimento**. A nova opção começa desligada para todos os tenants; não reutiliza consentimentos antigos do Google. Não exige credencial Google nem nova variável de ambiente: a pseudonimização utiliza `AUTH_SECRET`, já exigida pela autenticação.

O dashboard geral e as métricas da loja exibem **Alcance da loja**, com quatro indicadores e detalhes recolhíveis:

- **Visualizações de páginas**: cada navegação ou recarregamento medido; os reenvios da mesma chamada são deduplicados por um código aleatório de evento, sem persistir identificador de navegador antes da permissão.
- **Visitas medidas**: sessão iniciada na primeira atividade permitida, renovada após pelo menos 30 minutos sem evento medido. Abas simultâneas do mesmo navegador compartilham a sessão por decisão atômica do servidor. Não há polling ou captura de movimentos do mouse.
- **Navegadores únicos**: contagem distinta em todo o período, não soma de únicos diários. Representa navegadores com autorização, não pessoas ou aparelhos físicos. Abas anônimas, limpeza do armazenamento, navegadores diferentes, troca de domínio e rotação de `AUTH_SECRET` podem aumentar a estimativa.
- **Cobertura da medição**: percentual das visualizações medidas com permissão específica para visitas. Não é taxa de conversão nem uma estimativa dos visitantes que recusaram. Os detalhes mostram evolução diária e celular/computador/tablet/desconhecido. O tipo é inferido de forma ampla no servidor, sem gravar o User-Agent completo.

O visitante pode aceitar ou recusar a medição de visitas em **Privacidade e cookies**, independentemente do Google. Somente após aceitar é criado um UUID aleatório por loja no armazenamento local, com validade fixa de até 90 dias. Não se aproveita o cookie essencial do carrinho para identificar visitas. Sem armazenamento disponível, a coleta continua agregada, sem inventar navegadores únicos. Recusa/revogação/oposição apagam o identificador local e interrompem a identificação futura; a recusa em outra aba é conferida antes do próximo envio. Não há identificação por IP, cruzamento com cliente/cadastro/pedido nem publicidade individual.

São ignorados DNT/GPC, robôs conhecidos e pré-carregamentos. A API também exclui sessões administrativas autenticadas do mesmo tenant; em domínio próprio, essa exclusão exige que o cookie administrativo esteja presente nesse domínio. Prévia privada, loja não publicada/desativada e ambiente de pagamento de teste ficam de fora. Filtros de robôs são heurísticos e métricas de navegador não são prova antifraude. A autenticação, CSRF, limite de tamanho e rate limit por tenant/endereço permanecem como controles de segurança separados.

As tabelas `commerce_traffic_*` possuem RLS e nenhum acesso direto para `anon`/`authenticated`. No servidor, o UUID do navegador vira HMAC com chave e separação por tenant; o UUID original, IP, contato e conteúdo da navegação não são gravados. Recibos de eventos não são vinculados ao navegador e ficam elegíveis à limpeza após um dia; sessões e histórico têm janela de 90 dias. O estado do navegador expira após 90 dias sem atividade, enquanto o identificador local tem validade fixa de 90 dias. Os relatórios excluem dados fora da janela mesmo antes da exclusão física.

A função privada **`commerce-traffic-cleanup`** roda diariamente às 03h20 de Brasília (com jitter de até 15 minutos), em lotes limitados e idempotentes, inclusive para lojas inativas. Conferir sua execução em **Vercel → Schedules** após o deploy. A limpeza fica fora das chamadas de coleta para reduzir o custo de cada acesso. Grande acúmulo pode demandar mais de uma execução; acompanhar os logs de retenção. A falta da migration mostra instrução no painel e mantém os contadores anteriores funcionando. Não há conversão retroativa de contadores antigos em visitas; a data inicial do histórico disponível aparece no painel.

Validação desta etapa: testes direcionados de navegador/consentimento, API, dashboard e agendamento; sete testes de PostgreSQL 16 em banco descartável, incluindo concorrência, isolamento e retenção; sequência completa de migrations aplicada em banco vazio; checagem de tipos direcionada e lint. Chromium local em 1440/390/320 px, com APIs simuladas e conexões externas bloqueadas, sem transbordamento horizontal. Nenhum teste altera produção ou dispara compra/e-mail real. Não foi executado build completo para manter o uso de memória limitado.

## Ativação

1. Aplicar **`supabase/migrations/0081_commerce_analytics.sql` antes do deploy**. Não há variável de ambiente, dependência npm de produção ou credencial Google nova.
2. No GA4, criar/escolher uma propriedade e um fluxo Web para o domínio público da loja. Copiar o **ID de medição `G-…`**, não o Stream ID numérico. Cada tenant deve usar seu próprio fluxo/propriedade.
3. No fluxo, desligar a medição otimizada automática: a aplicação controla os eventos explicitamente. Ativar a redação de e-mails/parâmetros sensíveis. Revisar a política de privacidade e a base de tratamento com o responsável da empresa.
4. Na plataforma: **Loja online → Métricas e GA4 → Configurar métricas**. Para Google Analytics, informar o ID de medição; o ID numérico da propriedade é opcional, apenas para o atalho ao relatório. Confirmar a revisão de privacidade/coleta automática e ativar. As estatísticas internas possuem uma ativação separada, sem exigir ID Google.
5. Para validar, ligar temporariamente o modo DebugView, visitar a loja publicada em ambiente de produção e aceitar as métricas opcionais. Não testar compras reais apenas para gerar eventos: navegar, visualizar produto/carrinho e iniciar checkout já valida a instrumentação. Usar uma propriedade de homologação quando necessário. O modo de pagamento de teste e a prévia privada ficam excluídos.
6. Criar dimensões personalizadas de evento para `customer_state` e `journey`, se desejado. No GA4, montar explorações distintas de compra e orçamento. Marcar `quote_created` como evento principal apenas se fizer sentido como lead; não confundir com a conversão `purchase`.
7. Desligar DebugView depois de validar. Reavaliar filtros de tráfego interno/desenvolvimento na propriedade. Não instalar GA4/GTM novamente sobre esta instrumentação.

## Contrato de Eventos

| Etapa | Evento | Critério |
|---|---|---|
| Página/catálogo/produto | `page_view`, `view_item_list`, `select_item`, `view_item` | Navegação/seleção; listas refletem os produtos apresentados |
| Pesquisa | `catalog_search` | Quantidade de resultados, sem o texto digitado |
| Carrinho | `add_to_cart`, `remove_from_cart`, `view_cart` | Alteração aceita e recuperada do servidor; envia a diferença, não todo o carrinho como nova inclusão |
| Identificação | `login` | Código de e-mail validado; sem e-mail/nome ou ID do comprador |
| Orçamento | `quote_start`, `quote_review`, `quote_created` | Início consentido, revisão válida e criação aceita no servidor são etapas diferentes |
| Documento/retomada | `quote_pdf_download`, `quote_restored` | Clique para solicitar PDF (não prova de download concluído) e recuperação aceita |
| Artes | `artwork_uploaded`, `artwork_approved` | Operações confirmadas, sem arquivo, imagem, nome da arte ou descrição |
| Entrega | `shipping_quote`, `add_shipping_info` | Cotação retornada/entrega informada; sem CEP, endereço ou destinatário |
| Compra | `begin_checkout`, `add_payment_info`, `order_created` | Início, meio selecionado aceito e criação do pedido; não significam pagamento |
| Pagamento | `purchase` | Pedido de produção retornado pelo servidor com `payment_status=paid`; ID estável da transação, frete separado do valor dos produtos |

Parâmetros públicos: itens com ID/nome do catálogo, quantidade, preço, moeda BRL e valores calculados; `customer_state=guest|identified|unknown`, `journey=quote|purchase`, meio `pix|card|wallet|manual` e entrega `delivery|pickup`, conforme a etapa. Inclusões/remoções parciais usam o preço médio atual dos grupos do produto na respectiva versão do carrinho; o valor de `purchase` é sempre o total efetivamente salvo menos frete, não uma reconstrução pelo catálogo atual.

## Privacidade e Cobertura

- Implementação de consentimento básico: antes da aceitação, não se carrega o Google tag, não se envia ping e não se acumula uma fila histórica de navegação. A escolha dura até 180 dias. Recusar não afeta carrinho, acesso ou orçamento.
- A preferência e os controles são separados por loja. Cookies GA usam prefixo e caminho próprios; anúncios, personalização e Google Signals ficam desativados. O usuário pode rever a escolha em **Privacidade e cookies**, no rodapé. Revogar bloqueia novos eventos e remove apenas os cookies de métricas desta loja.
- Localizações são reconstruídas: sem query livre, hash ou ID de pedido/orçamento. Produtos usam somente o slug público. Referrer contém apenas a origem. `utm_source` aceita `google|bing|facebook|instagram|whatsapp|newsletter` e `utm_medium` aceita categorias fechadas de mídia. `utm_campaign`, `gclid`, outros identificadores e termos livres não são enviados; atribuição detalhada de campanhas fica limitada nesta entrega.
- Não se enviam CPF/CNPJ, telefone, e-mail, nome do comprador, destinatário, CEP, endereço, conteúdos de formulários, arquivos ou nomes das artes. Não há `user_id`, coleta aprimorada de dados fornecidos pelo usuário nem remarketing automático.
- O ID `G-…` é público por definição, não uma senha. O painel usa sessão administrativa, escopo do tenant no servidor e proteção de origem nas alterações; não há endpoint público para consultar dados comerciais de outro tenant.
- O evento `purchase` usa estado confirmado no servidor, mas a entrega ao GA4 depende de visita/atualização da tela do pedido com consentimento. Se o comprador não voltar, bloquear scripts ou recusar, o GA4 pode não receber a conversão. Os valores do painel interno continuam independentes disso. Deduplicação local por sessão e `transaction_id` não são uma garantia de entrega exatamente uma vez entre todos os dispositivos.

## Definições do Painel

### Dashboard geral

O dashboard principal inclui a seção **Loja online** apenas quando `COMMERCE_ENABLED=true`, o cadastro da loja do tenant está habilitado e o perfil autenticado é owner, admin ou superadmin. Os demais perfis mantêm a visão operacional, sem carregar o descritor ou o endpoint de métricas comerciais. O superadmin continua no tenant atual; isso não transforma o dashboard em um relatório global.

- A operação do precificador e os números do e-commerce são apresentados em áreas distintas. Os filtros de 7/30/90 dias e de ambiente pertencem somente à loja; não alteram o resumo mensal do precificador ou o ranking operacional de 90 dias.
- A seção reutiliza o mesmo relatório de **Métricas e GA4**, incluindo recebidos/pendentes, pedidos, ticket médio, orçamentos salvos, carrinhos, rascunhos com/sem login, possível abandono, produtos vendidos e todas as estatísticas internas de interesse. O detalhe de carrinhos e produtos fica recolhido inicialmente no dashboard; os totais principais continuam visíveis.
- **Vendas e orçamentos** e **Interesse na loja** separam as leituras. Os gráficos permitem selecionar indicador e dia. Não se calcula uma conversão usando contadores de acessos como se fossem pessoas únicas.
- O relatório é carregado em um componente separado, apenas para uma loja habilitada e autorizada. Há atualização manual e uma atualização agrupada ao retornar à janela ou receber `commerce:orders-updated`, sem polling periódico. Não há chamadas a Google ou novas credenciais.
- Ao mudar de tenant, o componente da loja é remontado pela sua identificação pública, descartando o estado do relatório anterior. O servidor usa a sessão e o tenant autenticados; não aceita um tenant escolhido pela URL para consultar os relatórios.
- Lojas pausadas/em preparação mostram essa condição e preservam o histórico, sem um atalho que sugira uma loja já publicada. Falhas de consulta exibem erro e nova tentativa, sem substituir dados indisponíveis por zeros e sem impedir o restante do dashboard.
- Os atalhos de pedidos e configurações levam a `/commerce/orders` e `/commerce?tab=analytics`. Não há migration nova para essa integração; as migrations anteriores de métricas, incluindo 0094 para os contadores agregados, continuam necessárias.

### Critérios dos relatórios

- Períodos de 7, 30 ou 90 dias civis, em `America/Sao_Paulo`. Pedidos/orçamentos são selecionados pela data de criação. O recebido representa pedidos desse período que estão pagos agora, não um extrato por data de liquidação. Pedidos excluídos/estornados não entram como recebidos.
- Produção é o padrão. Testes são separados. Orçamentos antigos sem ambiente identificável ficam em `unknown` e aparecem em **Todos, inclusive históricos**, sem serem inventados como vendas de produção.
- Carrinhos são sessões com produtos e última alteração no período; não representam pessoas únicas e podem incluir sessões expiradas. Rascunhos de orçamento são um subconjunto desses carrinhos, segundo o modo da última edição de itens pela loja; não somar as duas populações.
- Possível abandono usa o prazo configurado (padrão 24 h), intenção de compra e ausência de pedido na mesma revisão ou orçamento salvo com os mesmos itens. Não inclui rascunhos classificados como orçamento. Não estima receita perdida e não dispara recuperação comercial.
- A migration não inventa datas de atividade para carrinhos antigos: entram após uma alteração real. Triggers registram alterações de carrinho em todos os caminhos SQL; leituras/no-op não renovam atividade. A configuração de métricas tem auditoria independente.
- Consultas agregadas com índices por tenant/período, sem retornar dados pessoais de compradores ao painel. Dias são pré-agregados antes de preencher a série, evitando uma varredura de pedidos por dia do gráfico.

## Próximas Etapas Opcionais

### Interesse na loja

Aplicar as migrations na ordem, incluindo `0093_commerce_engagement.sql` e **`0094_commerce_engagement_aggregates.sql`**, antes do deploy. A 0094 converte os registros antigos em totais diários e remove a tabela de eventos com identificadores de visita/evento e horários individuais. A reaplicação não duplica o histórico. Nenhuma credencial Google é necessária para os contadores internos. Na área **Loja online → Métricas e GA4 → Interesse na loja** ficam disponíveis:

- Acessos ao estúdio, tipos de ajustes manuais e artes efetivamente usadas no produto. A demonstração automática não conta como edição.
- Páginas e produtos mais vistos. Ver um card no catálogo não conta como abrir a página do produto. Estes contadores não estimam visitantes únicos; a medição adicional, consentida, fica separada em **Alcance da loja**.
- Simulações de preço por alteração válida de quantidade ou número de artes, após estabilizar por 600 ms e haver preço calculado. A primeira exibição automática do preço não conta como simulação. Quantidades mais consultadas aparecem no detalhamento.
- Solicitações de frete e resultados com opções, sem opções ou falhas, separados entre produto, checkout e orçamento. A quantidade de transportadoras retornadas não é quantidade de cálculos. Uma solicitação interrompida pode ficar sem resultado.
- Evolução diária com os mesmos filtros de período do painel. A coleta só ocorre em produção; selecionar Teste não gera atividade fictícia.

A configuração `internalEnabled` ativa somente os contadores próprios, independentemente de `enabled` (Google Analytics), do ID Google e da escolha de consentimento do GA4. É necessário revisar a política/finalidade antes de ativar (`privacyReviewed`). A migration preserva a ativação de lojas que já tinham métricas habilitadas e revisão confirmada, respeita um `internalEnabled` previamente definido e deixa as demais desativadas. A finalidade, necessidade, proporcionalidade, expectativas do visitante e salvaguardas devem ser avaliadas e documentadas pelo responsável da loja; o checkbox e a implementação não substituem essa avaliação jurídica. Consulte a seção abaixo.

No rodapé, **Privacidade e cookies** abre o painel de escolhas individuais, com controles separados para estatísticas internas, visitas e análise de navegação. As alterações valem ao salvar; **Só os essenciais**, no aviso compacto, desativa todas as medições opcionais de uma vez. A oposição fica disponível mesmo sem GA4 configurado e é salva por loja, sem gerar ID de visitante. DNT/GPC são respeitados; a prévia privada e o pagamento em teste ficam de fora. Não há aviso automático em uma loja que usa apenas contadores internos. O contexto mantém destinos independentes: `measure()` incrementa os contadores; `track()`/`once()` enviam ao Google somente com consentimento. Aceitar o Google não repete a contagem interna da página/produto.

O endpoint `/api/store/[slug]/analytics` mantém origem autorizada, sessão essencial já existente, validação estrita, limite de tamanho e de frequência. Não aceita tenant, conta, sessão, identidade livre ou campos de contato no payload. Desde a 0098, aceita um `eventId` UUID temporário para deduplicação e, somente para a medição adicional permitida, `traffic: { consent: true, browserId: UUID }`. O tenant e o dispositivo vêm do servidor; produtos são conferidos dentro dele. A sessão essencial é usada somente para autorizar a chamada, sem armazenar seu ID ou vincular os contadores a ela. Controles de segurança/antifraude e logs de infraestrutura continuam separados dessas estatísticas.

`commerce_engagement_daily` guarda somente contadores por tenant, dia de Brasília, evento permitido, produto e dimensões fechadas (quantidade/número de artes/tipo de interação/resultado). Incrementos são atômicos, sem perda em chamadas concorrentes. Não guarda sequência de navegação, horário individual, ID de visita/evento, cookies analíticos próprios, fingerprint, IP ou User-Agent nessa tabela; nem texto, imagem, nome da arte, contato, CEP, endereço ou URL. O identificador local legado é removido. A nova medição consentida e os recibos temporários ficam em tabelas separadas, descritas acima. Há uma única repetição quando o servidor responde 401 por uma corrida com o cookie essencial; falhas de rede/5xx não são repetidas. Não há promessa de entrega exatamente uma vez. Agregados de interesse com mais de 120 dias são removidos em lotes de até 200 com nova atividade do mesmo tenant; essa retenção histórica é distinta da rotina programada de tráfego.

Com consentimento Google, os eventos `studio_open`, `studio_interaction`, `studio_artwork_used`, `price_simulation`, `shipping_quote_requested` e `shipping_quote_failed` também seguem para o GA4, além de `view_item` e `shipping_quote`. Parâmetros fechados: `event_source`, `interaction`, `quantity`, `artwork_count` e `result`. Não é preciso configurar esses eventos na conta Google para ver o painel interno; dimensões personalizadas no GA4 são opcionais. O histórico consentido anterior é preservado apenas como totais, sem inventar acessos que não foram coletados. A ausência da migration mantém os indicadores operacionais disponíveis e mostra uma instrução específica na nova aba. Durante a troca de versão, abas com o código antigo devem ser recarregadas; a compra não depende da coleta.

### Avaliação de finalidade e salvaguardas

O responsável de cada tenant deve manter uma avaliação de legítimo interesse adequada ao seu contexto, preferencialmente revisada pelo responsável de privacidade/jurídico. Não basta chamar a medição de "interna" ou remover cookies para dispensar obrigações. O [guia da ANPD sobre cookies](https://www.gov.br/anpd/pt-br/centrais-de-conteudo/materiais-educativos-e-publicacoes/guia-orientativo-cookies-e-protecao-de-dados-pessoais.pdf) admite essa base em determinados contextos de medição agregada, sem perfis ou cruzamento com outros rastreadores; o [guia de legítimo interesse](https://www.gov.br/anpd/pt-br/assuntos/noticias/anpd-lanca-guia-orientativo-sobre-legitimo-interesse) orienta o teste de balanceamento.

- Finalidade específica: medir interesse em produtos, facilidade de uso do estúdio, experimentação de quantidades e disponibilidade das consultas de frete. Não usar os contadores para publicidade individual ou remarketing.
- Necessidade/minimização: contadores diários e dimensões fechadas atendem à finalidade sem reconhecer pessoas. A perda deliberada de visitas únicas e de jornadas individuais faz parte dessa escolha.
- Salvaguardas: separação por tenant, acesso administrativo, ausência de cadastro/arte/contato nos contadores, agregação no momento da gravação, oposição simples, DNT/GPC, revisão de retenção e ausência de compartilhamento dos contadores com o Google.
- Transparência: revisar a política da empresa e as preferências públicas; a política padrão da Ground Shop foi atualizada, mas textos customizados/outros tenants continuam sob responsabilidade de seus operadores.

### Relatórios Google

Esta entrega não configura a conta Google nem importa relatórios da GA4 Data API. Para exibir usuários, origens e funis Google no painel da plataforma, adicionar autorização de leitura por tenant e tratar limites/latência separadamente. Para enviar compras por webhook sem depender de retorno do navegador, projetar Measurement Protocol com consentimento verificável, identificação GA apropriada, segredo protegido no servidor e uma fila transacional/idempotente. Não enviar conversões financeiras sem consentimento nem acrescentar uma segunda fonte que duplique `purchase`.

## Carrinho e compras pendentes

Aplicar `0082_commerce_pending_cart.sql` antes de publicar a atualização do carrinho. Não há novas variáveis de ambiente.

- Criar um pedido não esvazia mais o carrinho. A confirmação de pagamento limpa somente o carrinho da mesma sessão, comprador, revisão e conteúdo; um pagamento atrasado não apaga itens novos.
- O carrinho pendente exibe os preços e o frete congelados no pedido. Para alterar os itens é necessário confirmar o encerramento da compra anterior; os valores e o frete são conferidos novamente no novo checkout.
- Carrinho e pedido oferecem editar itens, limpar carrinho e salvar como orçamento. A conversão salva o documento na conta com produtos, artes, descontos, frete e contatos, encerrando o pedido e limpando o carrinho na mesma transação.
- O encerramento não exclui o histórico nem efetua reembolsos. Compras encerradas ficam no filtro administrativo correspondente, fora dos pedidos ativos e dos totais pendentes. Valores efetivamente recebidos após um encerramento continuam nos indicadores financeiros e exigem revisão; não liberam o Olist ou produção automaticamente.
- Antes de liberar alterações, o servidor verifica pagamentos. Pix do Checkout Transparente pode ser cancelado quando o provedor permite, com conferência posterior por GET. Links do Checkout Pro são expirados e é feita uma consulta de pagamentos já iniciados. Cobranças em processamento, resultados incertos, falhas de consulta ou cancelamentos não confirmados bloqueiam a alteração e preservam o carrinho.
- Para pedidos anteriores a esta atualização, os itens continuam no snapshot do pedido: o comprador pode recuperá-los por **Meus pedidos → pedido pendente → Editar itens**.
- O evento GA4 histórico `order_created` permanece como tentativa de compra, nunca como pagamento. A conversão bem-sucedida para orçamento envia `quote_created` quando houver consentimento; `purchase` continua dependendo de pagamento confirmado.

## Referências

- [Comércio eletrônico no GA4](https://developers.google.com/analytics/devguides/collection/ga4/ecommerce)
- [Referência dos eventos recomendados](https://developers.google.com/analytics/devguides/collection/ga4/reference/events)
- [Configuração de consentimento](https://developers.google.com/tag-platform/security/guides/consent)
- [Configurar um fluxo Web](https://support.google.com/analytics/answer/9304153)
- [Redação de dados no GA4](https://support.google.com/analytics/answer/13544947)
