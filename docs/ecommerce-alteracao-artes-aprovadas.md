# Alteração administrativa de artes aprovadas

Em **Pedidos da loja > pedido > Preparação e aprovação das artes**, administradores,
proprietários e superadmins podem usar **Alterar arte aprovada** ou **Substituir
imagem**, inclusive para uma arte aprovada pelo cliente no checkout.

- A alteração exige motivo com pelo menos 10 caracteres e confirmação explícita
  de que a aprovação anterior será invalidada.
- A substituição aceita PNG, JPEG e WebP de até 3 MB, com validação real no servidor.
- Após salvar, o editor de enquadramento abre na nova versão da face selecionada.
- O original do cliente continua disponível para download. Os caminhos das versões
  anteriores são preservados nos eventos privados do pedido, sem exclusão dos arquivos.
- Cada alteração registra usuário, nome no momento da alteração, data, motivo,
  face, revisão anterior e nova revisão. A equipe vê a última alteração e até dez
  registros recentes por face. O cliente não recebe esse histórico interno.

A reabertura revoga a aprovação e a liberação interna da face alterada, reinicia
sua revisão/publicação e cancela convites antigos ainda pendentes. As outras faces
mantêm suas aprovações, mas o conjunto aguarda a nova conferência antes da produção.
Nenhum convite novo é enviado automaticamente: conclua as revisões e use o botão
existente de solicitar aprovação, ou a autorização interna de produção.

A substituição também limpa o recorte e o arquivo preparado anteriores. Arquivo,
versão, auditoria e invalidação da aprovação são confirmados na mesma transação.
Revisões desatualizadas ou alterações simultâneas são recusadas sem sobrescrever
a versão vencedora. Arquivos enviados por uma tentativa recusada são removidos.

Perfis com permissão de edição de artes, mas sem perfil administrativo, continuam
editando somente provas sem aprovação. As permissões vêm da sessão no servidor.
Pedidos cancelados, excluídos, reembolsados ou que já iniciaram produção não podem
ser reabertos por este fluxo. Valores, descontos, pagamento e documentos fiscais
do pedido não são alterados. O PDF de produção continua exigindo todas as provas
atuais preparadas e aprovadas ou liberadas internamente.

Não exige nova migration: utiliza `commerce_artwork_proofs`, `commerce_order_events`
e `audit_logs` existentes. Acesso aos arquivos continua autenticado e sem cache.

## Verificação

- Unitários: `commerce-order-artworks`, `commerce-artwork-review`,
  `commerce-order-access`, `commerce-order-proof-geometry` e
  `commerce-production-files-route`.
- Banco: `commerce-approved-artwork-change.test.ts` em PostgreSQL local isolado,
  via `COMMERCE_TEST_DATABASE_URL` com nome `commerce_test_*`; não usar produção.
- Navegador: `scripts/commerce-artwork-review-browser.mjs`, com
  `COMMERCE_PLAYWRIGHT_PATH` apontando ao módulo Playwright disponível localmente.
