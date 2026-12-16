# Consulta Gratuita de CNPJ no Checkout

O checkout de compra e de orçamento consulta somente endpoints públicos, sem
chaves, assinatura ou fallback pago:

- CNPJ.ws: `https://publica.cnpj.ws/cnpj/{cnpj}`. Razão social, UF, situação e
  inscrições estaduais ativas, quando disponíveis.
- BrasilAPI: `https://brasilapi.com.br/api/cnpj/v1/{cnpj}`. Reserva para razão
  social e UF; não oferece inscrição estadual neste endpoint.

Fontes: [API pública CNPJ.ws](https://docs.cnpj.ws/referencia-de-api/api-publica/consultando-cnpj),
[cobertura de IE](https://docs.cnpj.ws/modelos-de-dados/inscricoes-estaduais),
[termos CNPJ.ws](https://www.cnpj.ws/termos-de-uso),
[BrasilAPI](https://brasilapi.com.br/).

## Limites e Privacidade

A rota POST `/api/store/[slug]/company-lookup` exige mesma origem, sessão da
loja e cliente autenticado. Valida o dígito verificador antes de consultar.
CPF não é transmitido aos provedores. Apenas CNPJ é enviado; o retorno público
é reduzido a dados da empresa, sem sócios, telefones ou contatos pessoais.

O CNPJ.ws gratuito permite três chamadas por minuto. Uma reserva atômica global
no PostgreSQL (`public_request_limits`, já existente) permite uma chamada a cada
21 segundos entre todas as instâncias. Sem vaga, consulta a BrasilAPI. A rota
também limita cada sessão/IP a seis consultas por minuto.

Há timeout de quatro segundos por provedor, limite de 512 KiB para o retorno e
cache de memória limitado a 500 resultados mínimos, por até 24 horas. Falhas
são retidas por um minuto para evitar repetição. O cache pode desaparecer no
reinício de uma instância; a proteção de cota permanece no banco. Não há varredura
de bases nem consultas em lote.

## Dados Fiscais

Uma única IE ativa correspondente à UF de faturamento é sugerida. Cadastros
ambíguos, inscrições inativas e ausência de informação exigem preenchimento
manual. Ausência de IE nunca significa isenção. Dados públicos podem estar
defasados; o cliente deve conferir o preenchimento.

Novas compras e orçamentos com CNPJ exigem `billing.stateRegistration` ou
declaração explícita `ISENTO`, também na validação do servidor. CPF não exige
IE. Rascunhos antigos continuam legíveis, mas precisam completar o campo antes
de uma nova submissão. Pedidos históricos não são alterados retroativamente.

A declaração fica no rascunho, orçamento e snapshot do pedido e é enviada em
`inscricaoEstadual` ao criar um contato Olist. Antes de gerar ou autorizar uma
nota de uma compra com declaração de IE, a integração confere o contato e,
quando existente, o cliente da nota. Ausência, divergência ou UF incompatível
interrompe a etapa com mensagem específica para revisão no Olist. Cadastros
existentes não são sobrescritos e notas não são recriadas automaticamente.

Não há nova migração ou configuração de credenciais. Implantar o código é
necessário para habilitar a funcionalidade em produção.

## Correção em Pedidos Administrativos

Em Pedidos > detalhe do pedido > Olist, o botão **Consultar e corrigir dados
fiscais** abre a comparação do faturamento, cadastro ERP e cliente da nota.
Disponível para pedidos CNPJ pagos, sem nota autorizada, com integração em
conferência ou aguardando. Exige permissão `commerce:orders:manage`.

A consulta gratuita usa o mesmo serviço e a mesma cota global do checkout, mas
somente começa ao clicar em Consultar CNPJ e IE. As sugestões são aplicadas
apenas após a escolha do operador. CNPJ e UF não são editáveis nesse fluxo.

Salvar exige motivo e consentimento explícito para alterar o pedido e o cadastro
compartilhado no ERP. Somente razão social e IE são substituídas; e-mails,
documento, endereço, produtos, totais e entrega permanecem preservados. O
histórico registra operador, data, motivo e valores anteriores/novos cifrados.
O pedido fica bloqueado enquanto o resultado no Olist não for confirmado.

A API v3 não documenta edição geral de notas. Uma nota existente nunca é
cancelada, recriada ou editada por esta ação. Se estiver rejeitada, corrija os
dados dessa mesma nota no Olist e consulte novamente. A retomada exige outra
confirmação explícita e a nota pendente, com razão social, IE, UF, CNPJ e total
conferidos. Uma autorização de resultado incerto não é liberada apenas porque
a nota aparece pendente; é necessária evidência de rejeição anterior.

O serviço compartilha os bloqueios duráveis de pedido e CNPJ com o worker e a
correção de e-mails. Notas autorizadas, canceladas, denegadas ou em processamento
ficam somente para consulta. Não é necessário executar migration adicional.

## Atualizar Conforme a Nota no Olist

O botão **Atualizar conforme a nota no Olist** fica nos detalhes Olist do pedido,
inclusive quando a nota já foi autorizada ou a automação está desativada. Exige
permissão de gerenciar pedidos e uma nota já vinculada, em ambiente de produção.

A ação primeiro compara a situação local com a situação atual no Olist. Busca
somente a mesma nota vinculada, valida identificador, cliente, CPF/CNPJ e total,
e traz situação, número, série, chave e link. As consultas externas são apenas
GET; não há envio de alterações ao Olist, emissão, cancelamento, recriação,
compra de etiqueta, envio de e-mail ou retomada automática da integração.

Confirmar exige motivo e consentimento. A razão social e a IE do faturamento
só são importadas se o operador marcar uma segunda opção, inicialmente
desmarcada. A importação exige dados válidos de CNPJ, IE não vazia e UF igual à
do pedido. Nenhum valor, item, endereço, dado de entrega ou pagamento é trocado.
O cadastro compartilhado do cliente no ERP não é alterado.

O servidor relê a nota ao confirmar e recusa a atualização se a nota ou o pedido
mudaram desde a comparação. Bloqueios duráveis são compartilhados com o worker;
marcadores de autorização incerta são preservados enquanto a nota estiver
pendente. A comprovação de rejeição anterior fica vinculada à mesma nota e ao
mesmo número/data de tentativa, permitindo a conferência para uma retomada
separada sem considerar uma tentativa posterior como já resolvida.
Notas autorizadas podem reconciliar uma tentativa de autorização já
concluída, sem repetir a operação. Pendências de expedição são preservadas.

O histórico registra origem Olist, responsável, data e motivo, com valores
anteriores/novos cifrados. A área do comprador passa a mostrar a situação fiscal
registrada e, para notas autorizadas, chave e link seguro do documento. Essa
leitura é restrita à empresa, conta do comprador e pedidos autorizados.

Não há nova migration. A verificação visual pode ser executada com
`scripts/commerce-invoice-sync-browser.mjs`, que usa APIs simuladas e não altera
pedidos ou notas reais.

## Verificação Local

`scripts/commerce-company-browser.mjs` monta o checkout real com respostas de
teste. Verifica preenchimento automático, indisponibilidade, IE obrigatória,
ISENTO e payload final em 1440, 390 e 320 px, nos temas claro e escuro. Não faz
consultas externas, não salva pedidos e não emite notas fiscais.
