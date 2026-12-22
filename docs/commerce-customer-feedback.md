# Voz do cliente

## Ativação

Aplicar `supabase/migrations/0108_commerce_customer_feedback.sql` antes de publicar o código. Ela cria as avaliações e o histórico de tratamento, com RLS e sem acesso direto para os papéis públicos. Não altera pagamentos, preços, quantidades, artes, pedidos ou orçamentos.

Não exige nova API, cadastro externo, serviço pago ou agendamento. Comentários e notas usam a proteção de segredos já configurada na plataforma. A migration não foi aplicada em produção durante o desenvolvimento.

## Experiência na loja

- No detalhe de um pedido pago de produção: convite não bloqueante com três escolhas de facilidade.
- No detalhe de um orçamento de produção salvo: o mesmo convite, sem impedir o acesso ao PDF.
- Durante a navegação: o botão existente passa a oferecer **Ajuda e sugestões**. O rodapé também tem esse acesso. Não há outro botão flutuante.
- A ajuda humana e o assistente virtual continuam separados da pesquisa. Abrir atendimento não cria uma avaliação. Não há promessa de atendimento instantâneo.

Só a avaliação de facilidade é obrigatória. Dificuldades por etapa, comentário de até 500 caracteres e origem são opcionais. A origem possui opções fixas: busca no Google, anúncio, Instagram/Facebook, indicação, já conhecia, outro e não lembro. Não se lê UTM ou identificadores publicitários para preencher essa resposta.

A origem já informada não é perguntada novamente quando reconhecida na conta ou na sessão existente. Uma sessão anônima expirada ou outro navegador sem conta pode ser considerado outro visitante; não se cria identificador adicional para rastrear pessoas. Por pedido/orçamento só há uma avaliação, inclusive com acesso por outra sessão da mesma conta. O convite pode ser dispensado para a sessão do navegador, sem gravar uma resposta.

A pesquisa não abre sozinha nem interrompe o pagamento. Depois da escolha inicial, a janela permite completar as opções e enviar; o botão de envio permanece visível ao rolar campos opcionais. Há variantes claras e escuras, navegação por teclado, mensagem de confirmação e recuperação de falhas sem apagar o texto. Repetir a mesma tentativa não duplica uma resposta já gravada.

## Administração

Acesso exclusivo a administradores, pela aba **Voz do cliente** da configuração da loja ou por `/commerce/feedback`, também disponível no menu lateral.

O painel mostra total de avaliações, percentual que considerou fácil, retornos com algo a melhorar, dificuldades por etapa e origens declaradas. Uma resposta pode indicar mais de uma dificuldade. As origens contam a primeira declaração por conta ou sessão registrada no período, não pessoas únicas ou atribuição de campanhas do Google.

Os indicadores usam o período selecionado de 7, 30, 90 ou 180 dias. Os filtros de situação, experiência, etapa e momento refinam a lista paginada de 20 registros; os indicadores continuam mostrando o período completo.

Cada registro traz comentário, página de origem por categoria, momento, eventual pedido/orçamento e identificação da conta, quando houver. O pedido tem acesso direto à central administrativa; o orçamento é identificado pelo código do documento salvo da loja, sem expor a conta do comprador por link público.

É possível atribuir um administrador ativo da equipe como responsável, registrar notas e alterar a situação para **Novo**, **Em análise** ou **Resolvido**. O histórico registra autor, responsável, situação e horário. Conflitos de edição exigem atualização explícita, mantendo a observação que estava sendo escrita. Notas internas não são enviadas ao cliente.

## Privacidade e Proteções

- Respostas são privadas para a equipe administrativa, não avaliações públicas de produtos ou avaliações Google.
- Não são enviadas ao Google, Ads, IA ou outros serviços externos. Não há coleta adicional de contato, arquivos, documentos, cartão ou URL livre.
- Comentários e notas internas são criptografados com a infraestrutura existente. Não devem conter senhas ou dados financeiros. A política de privacidade da Ground Shop foi atualizada com essa finalidade.
- Usam-se apenas conta/sessão já existentes, códigos dos documentos e categoria da página. Uma resposta feita enquanto identificado pode ficar vinculada à conta.
- As APIs obtêm loja, sessão, conta e administrador exclusivamente da autenticação no servidor. Vínculos com documentos exigem a conta proprietária e registros elegíveis de produção.
- Sessões expiradas ou alteradas, pedidos pendentes, estornados, encerrados, excluídos e documentos de teste não podem gerar pesquisas pós-venda válidas. O modo de pagamento de teste bloqueia também a gravação geral.
- Origem, dificuldade e contexto têm esquemas estritos. Há proteção de mesma origem nas escritas, limite de corpo, honeypot, limitação pública de frequência e até dez avaliações por sessão em 24 horas.
- Registros permanecem sujeitos à política de conservação e aos procedimentos de exclusão da loja. Não se adicionou rotina automática de expurgo ou publicação de respostas.

## Verificação

Os testes de integração usam exclusivamente um banco local cujo nome começa com `commerce_test_feedback_`, uma estrutura isolada e chave de teste. Nunca devem ser direcionados à base de produção.

```bash
COMMERCE_FEEDBACK_TEST_DATABASE_URL=postgresql://USUARIO@127.0.0.1:PORTA/commerce_test_feedback_EXCLUSIVO \
NODE_OPTIONS=--max-old-space-size=192 node node_modules/vitest/vitest.mjs run \
src/tests/integration/commerce-feedback-database.test.ts --maxWorkers=1 --minWorkers=1 --no-file-parallelism
```

`scripts/commerce-feedback-browser.mjs` valida os componentes reais com APIs locais simuladas, bloqueando conexões externas. Ele cobre desktop e celular, temas claro/escuro, nova tentativa, origem lembrada, ajuda humana e histórico administrativo.
