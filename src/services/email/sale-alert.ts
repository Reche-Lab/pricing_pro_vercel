import { renderTransactionalEmail, type EmailBrand, type EmailOrderSummary, type TransactionalEmail } from "./email-layout";

export function renderSaleAlertEmail(input: {
  brand: EmailBrand; summary: EmailOrderSummary; customerName: string; locality: string;
  artwork: { summary: string; lines: string[] }; deadlines: NonNullable<TransactionalEmail["sections"]>;
  delivery: string | null; serviceName: string | null; orderUrl: string;
}) {
  const quantity = input.summary.items.reduce((sum, item) => sum + item.quantity, 0);
  const quantityLabel = `${quantity.toLocaleString("pt-BR")} ${quantity === 1 ? "unidade" : "unidades"}`;
  const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(input.summary.totalCents / 100);
  return renderTransactionalEmail({
    brand: input.brand, title: "Mais uma venda para celebrar!",
    preheader: `${money} · ${quantityLabel} · ${input.locality} · Pagamento confirmado`,
    eyebrow: `Venda confirmada · Pedido #${input.summary.code}`,
    greeting: `Boas notícias para a equipe ${input.brand.name}!`,
    paragraphs: ["Mais uma compra, mais uma demonstração de confiança na sua loja. Vamos transformar essa escolha em uma entrega especial!", "O pagamento foi confirmado. Aqui está o essencial para dar o próximo passo com tudo em mãos."],
    highlight: { label: "Valor da venda confirmada", value: money, caption: `${quantityLabel} · ${input.locality}` },
    facts: [
      { label: "Cliente", value: input.customerName }, { label: "Quantidade", value: quantityLabel },
      { label: "Localidade", value: input.locality }, { label: "Recebimento", value: input.delivery === "pickup" ? "Retirada na loja" : input.serviceName || "Entrega conforme escolhida na compra" },
      { label: "Artes", value: input.artwork.summary },
    ],
    action: { label: "Abrir venda no painel", url: input.orderUrl }, summary: input.summary,
    sections: [...input.deadlines, { title: "Artes: próximos passos", lines: input.artwork.lines }],
    notice: "Os prazos registrados na compra são estimativas. Confira pagamento, artes e disponibilidade de produção no pedido antes de prometer uma data ao cliente.",
    footerNote: "Alerta interno de venda solicitado nas configurações da loja. O botão abre a área administrativa e exige acesso autorizado. Para alterar o destinatário ou desativar os alertas, acesse Loja online > Configurações.",
  });
}
