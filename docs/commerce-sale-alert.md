# Alerta interno de vendas

Em **Loja online > Configurações > Identidade e atendimento**, configure **E-mail de alerta de vendas** e salve a loja. Deixe em branco para desativar. Esse endereço é interno e não é incluído nas configurações públicas da loja.

O alerta é enfileirado quando um pedido real passa a **pago**, inclusive por confirmação manual. Pedidos de teste, cancelados, excluídos, de lojas desativadas ou empresas inativas não geram alertas elegíveis. Não há envio retroativo ao habilitar o campo.

O e-mail usa o layout transacional e o remetente já existentes. Destaca o valor total confirmado e a quantidade, e inclui produtos, cliente, cidade/UF, modalidade de recebimento, prazos registrados na compra e situação atual das artes por face. Aprovação do cliente, liberação interna, ajuste pela equipe e aprovação pendente são diferenciados. Prazos não são apresentados como garantia. O botão leva ao pedido no domínio administrativo da plataforma, com autenticação normal.

## Implantação

Aplicar **`0106_commerce_sale_alert.sql` antes de disponibilizar a configuração**. Não é necessário cadastrar outra API nem alterar agendamentos. O worker existente de notificações também processa esses alertas, após a resposta de confirmação do pagamento e nas execuções periódicas existentes.

A migration adiciona um destinatário privado ao outbox e um gatilho de enfileiramento, sem envio de rede dentro da transação e sem atualizar dados financeiros. A unicidade por empresa/pedido/evento evita enfileirar novamente por callbacks repetidos. O destinatário é capturado na venda e conferido novamente antes do envio: alteração ou remoção do endereço suprime o alerta antigo, sem redirecioná-lo para um novo destinatário.

Falhas de SMTP usam as tentativas e o backoff existentes. A venda não é desfeita quando o envio falha. Como nos demais e-mails SMTP, uma falha entre a aceitação do servidor de e-mail e o registro no banco pode causar reenvio; não há promessa de entrega exatamente uma vez nem garantia de chegada à caixa de entrada.

## Verificação

- `src/tests/unit/commerce-sale-alert.test.ts`: configuração, privacidade, conteúdo, artes, supressão e transporte simulado.
- `src/tests/integration/commerce-sale-alert-database.test.ts`: migrations reais em schema PostgreSQL isolado, transação/rollback, callbacks, separação dos e-mails do comprador e escopo por empresa.
- `scripts/commerce-sale-alert-browser.mjs`: campo administrativo real e HTML do e-mail em 1440/390/320 pixels, com API simulada e sem enviar e-mails reais. Gera `/tmp/commerce-sale-alert-email.html` para inspeção.
