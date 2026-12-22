# Conversões e acompanhamento de envios

## Ativação

1. Aplicar `supabase/migrations/0107_commerce_shipping_tracking_poll.sql` antes de publicar o código. Ela adiciona os campos usados na consulta de envios e na listagem. Não muda pedidos, valores, quantidades ou etiquetas existentes.
2. Publicar o código mantendo o agendamento privado `commerce-order-updates` já existente, em produção. Não há novo cron nem serviço pago obrigatório.
3. Em Loja online > Métricas > Configurar métricas, conferir o ID GA4. Para conversão direta no Google Ads, informar ID `AW-...`, rótulo da ação de compra e ativar a opção correspondente, após revisar a política de privacidade.
4. No Google Ads, usar **apenas uma ação principal** para a mesma compra: a conversão direta ou a importada do GA4. Se ambas forem principais, a venda pode ser contada duas vezes. Conferir a vinculação da propriedade, a ação de compra e a marcação automática na conta Google.
5. Para notificações rápidas de frete, manter o webhook do aplicativo Melhor Envio apontando para `https://DOMINIO-DA-PLATAFORMA/api/commerce/webhooks/melhor-envio`. Ele já existia; etiquetas precisam pertencer ao mesmo aplicativo. A nova consulta periódica complementa esse mecanismo, não substitui a configuração do webhook.

## O que significa conversão

- O painel da loja mostra **Conversões de compra** como a quantidade de pedidos atualmente pagos, não encerrados nem excluídos, no banco. Estornos não entram nesse total. Pagamentos recebidos após um encerramento continuam visíveis no financeiro, mas não contam como conversão. É independente de tags e consentimento para métricas de navegação.
- **Pedidos convertidos em pagos** é `conversões de compra / pedidos criados`, no mesmo recorte. O denominador inclui pedidos encerrados, mas não excluídos, para não inflar a taxa. Não representa conversão de visitas ou atribuição de campanhas.
- O período continua sendo por **criação do pedido**, em horário de Brasília, não pela data do pagamento. O filtro permite distinguir produção e teste.
- Os números internos não comprovam envio, recebimento ou atribuição de eventos pelo Google.

## Disparo no navegador

O observador consulta pagamentos confirmados a cada 30 segundos enquanto o cliente autenticado mantém uma página da loja visível, também ao retornar à aba e após confirmação de pagamento. Não exige abrir o detalhe do pedido. A API é autenticada e limitada ao cliente e à loja; não retorna cadastro, documentos, arquivos nem nomes das artes.

São elegíveis pedidos pagos de produção, não cancelados nem excluídos, criados nos últimos sete dias ou com confirmação de pagamento registrada nos últimos sete dias. O retorno é limitado a 20 compras. Não há reenvio irrestrito do histórico nem promessa de recuperação retroativa nos relatórios Google.

O GA4 recebe `purchase` com `transaction_id`, moeda, valor líquido dos produtos e frete separado. O Ads recebe `conversion` com a mesma transação, valor líquido e moeda. Os destinos têm deduplicação independente, por loja e configuração, persistida neste navegador, limitada às últimas 200 chaves. O identificador da transação também permite a deduplicação do Google. Armazenamento indisponível mantém deduplicação em memória; não há garantia de entrega exatamente uma vez.

**Analytics e publicidade têm permissões separadas.** Uma aceitação antiga somente de Analytics não habilita Ads. Nenhuma tag é carregada antes de consentimento pertinente. Recusa, revogação, GPC/DNT, prévia privada e ambiente de pagamento de teste são respeitados. Códigos `gclid`, `gbraid` e `wbraid` só entram nas URLs medidas após permissão de anúncios, com validação de formato; não se propagam nomes de campanha arbitrários ou parâmetros de cadastro. Personalização de anúncios permanece desativada.

Se o cliente fechar a loja antes da confirmação, não retornar autenticado, recusar métricas ou bloquear a tag, **a venda poderá não aparecer no Google**. Esta implementação é baseada no navegador, não usa Measurement Protocol nem upload de conversões offline e não contorna consentimento. Enfileirar um comando `gtag` não é confirmação de recebimento pela plataforma. Validar a configuração no DebugView/Tag Assistant e nos diagnósticos da ação, sem confundir pagamentos de teste com conversões reais.

## Melhor Envio

- O status salvo aparece junto às tags na listagem, com serviço, horários e origem em tooltip acessível por foco/toque ou mouse. A listagem relê o banco a cada minuto quando visível e ao voltar à aba; não consulta a transportadora por linha.
- Webhooks autenticados continuam atualizando os volumes e as transições de postagem/entrega. O agendamento de 15 minutos faz até **duas consultas de segurança por execução**, priorizando envios pendentes mais antigos. Cada envio consultado volta à fila após 30 minutos; erros são tentados novamente após 15 minutos. Jitter do agendador e tamanho da fila podem aumentar o intervalo. Não é rastreamento instantâneo.
- A consulta usa apenas `/me/shipment/tracking`, incluindo todos os volumes do envio. Valida todos os IDs antes de persistir, preserva os marcos já confirmados e reaproveita a agregação e os eventos existentes. Só marca entrega concluída quando todos os volumes estiverem entregues.
- Apenas pedidos pagos de produção, ativos, em lojas habilitadas e com conexão Melhor Envio disponível entram na fila. Preparações sem volumes completos, operações concorrentes e envios terminados não geram novas operações de etiqueta. Falhas conservam o último estado e exibem **consulta pendente**, sem guardar mensagens potencialmente sensíveis da API.
- O agendamento não compra, gera, imprime nem cancela etiquetas, não altera a nota fiscal e não cobra o cliente. Postagem/entrega confirmadas alimentam as notificações existentes.
- A API fornece o **ciclo de vida da etiqueta**. Não promete todas as movimentações entre cidades ou estados como “saiu para entrega”; o rastreamento detalhado continua no link da transportadora.

## Referências

- [Compra e parâmetros de e-commerce no GA4](https://developers.google.com/analytics/devguides/collection/ga4/ecommerce)
- [Validação e deduplicação de compras no GA4](https://developers.google.com/analytics/devguides/collection/ga4/validate-ecommerce)
- [Configuração de conversões Google Ads](https://developers.google.com/tag-platform/devguides/conversions)
- [Status da etiqueta Melhor Envio](https://docs.melhorenvio.com.br/reference/rastreio-de-envios)
- [Webhooks Melhor Envio](https://docs.melhorenvio.com.br/docs/webhooks)
