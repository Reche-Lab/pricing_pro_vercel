# Extras exclusivos da impressão

Disponíveis em **Produção e impressão** dos pedidos da loja e em **Produção de artes** dos orçamentos, dentro de **Reservas e brindes na impressão**.

- Cópias de segurança repetem exatamente a arte preparada, sem mudar sua distribuição aprovada.
- Brindes usam a **arte final preparada de cada face do produto**, incluindo os ajustes já aplicados, e produtos ativos da mesma empresa, com geometria e margens cadastradas. Prévia, mockup, editor e PDF utilizam a mesma versão final, sem retornar ao arquivo original. O enquadramento do brinde parte dessa imagem final, sem reaplicar o enquadramento anterior.
- Produtos de duas faces exigem frente e verso, com imagem e enquadramento independentes. O ajuste utiliza o editor existente, sem salvar alterações na arte aprovada.
- Por padrão, compra, reservas e brindes compartilham o mesmo cálculo de encaixe, aproveitando o espaço das folhas com as margens de corte configuradas. Novas páginas são abertas conforme a capacidade do layout. O rodapé identifica as quantidades de reservas e brindes presentes em cada folha.
- A opção **Imprimir reservas e brindes em folhas separadas**, desmarcada por padrão, gera grupos distintos para compra, reservas e brindes, sem páginas vazias para grupos ausentes. A escolha vale para a prévia e o download e acompanha os extras nos registros de impressão existentes.
- Até 500 impressões extras por PDF, contando cada face; até 20 linhas de brindes. O servidor valida quantidades, referências, revisão da arte, produto e encaixe na página.
- A geração continua exigindo autenticação, empresa correta e as liberações originais de pagamento/aprovação.

Os extras são configurações da página para o próximo PDF, não novos itens comerciais. Não alteram quantidades compradas, preços, cobrança, estoque, peso do frete ou dados enviados ao Olist. Ao sair/recarregar a página, selecione-os novamente.

No orçamento, os extras e enquadramentos ficam no snapshot do lote já existente. No pedido da loja, o download com extras registra ator e configuração em `audit_logs`. A prévia não registra produção nem altera pedidos.

Não há migration nova, API externa ou cadastro adicional.

## Verificação

Testes direcionados: `print-extras`, `production-print-extras-ui`, `quote-print-extras-route`, `commerce-production-files-route`, `commerce-production-pdf` e `artwork-production` em `src/tests/unit`.

O script `scripts/production-print-extras-browser.mjs` monta os componentes reais com APIs simuladas e verifica pedidos/orçamentos, enquadramento, mockup em canvas e telas de 1440, 390 e 320 pixels. Não acessa pedidos reais.
