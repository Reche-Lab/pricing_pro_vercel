export type OrderProductionFacts = {
  cancelled_at?: string | null;
  payment_environment?: "production" | "test";
  payment_status: string;
  fulfillment_status: string;
  required_artworks: number;
  prepared_artworks: number;
  approved_artworks: number;
};
export const orderFilters = ["all", "unread", "payment", "preparation", "approval", "ready", "production", "shipped", "completed", "test", "cancelled"] as const;
export type OrderFilter = typeof orderFilters[number];
export function orderProductionState(order: OrderProductionFacts) {
  if (order.cancelled_at) return { key: "cancelled", label: order.payment_status === "paid" ? "Pagamento após encerramento · revisar" : "Compra encerrada pelo cliente", editable: false, printable: false } as const;
  if (order.payment_environment === "test") return { key: "test", label: "Pedido de teste · sem produção ou envio", editable: true, printable: false } as const;
  const paid = order.payment_status === "paid";
  const approved = order.approved_artworks >= order.required_artworks;
  const editable = order.fulfillment_status === "received" && order.payment_status !== "refunded";
  const printable = paid && approved && order.required_artworks > 0;
  const key = order.payment_status === "refunded" ? "refunded"
    : order.fulfillment_status === "completed" ? "completed"
    : order.fulfillment_status === "shipped" ? "shipped"
    : order.fulfillment_status === "production" ? "production"
    : !paid ? "payment"
    : order.prepared_artworks < order.required_artworks ? "preparation"
    : !approved ? "approval" : "ready";
  const label = { refunded: "Pagamento estornado", completed: "Concluído", shipped: "Enviado", production: "Em produção", payment: "Aguardando pagamento", preparation: "Preparar artes", approval: "Aguardando aprovação do cliente", ready: "Pronto para produção" }[key];
  return { key, label, editable, printable };
}
export function orderEventLabel(event: string) {
  if (event === "olist.invoice_synced_from_olist") return "Pedido atualizado conforme a nota no Olist";
  if (event === "invoice.store_email_requested") return "Envio da nota fiscal pelo e-mail da loja solicitado";
  if (event === "nfc.checked") return "Gravação NFC conferida fisicamente pela equipe";
  if (event.startsWith("shipping.")) return ({ "shipping.cart": "Etiqueta incluída no carrinho Melhor Envio", "shipping.purchased": "Compra da etiqueta confirmada", "shipping.label_ready": "Etiqueta pronta para impressão", "shipping.posted": "Postagem confirmada pela transportadora", "shipping.delivered": "Entrega confirmada pela transportadora", "shipping.exception": "Entrega com ocorrência", "shipping.tracking_available": "Código de rastreamento disponível", "shipping.review": "Envio precisa de conferência" } as Record<string, string>)[event] ?? "Envio atualizado";
  if (event.startsWith("olist.")) return ({ "olist.queued": "Sincronização Olist solicitada", "olist.customer": "Cliente vinculado no Olist", "olist.sales_order": "Pedido de venda Olist vinculado", "olist.production_ready": "Produção concluída para faturamento", "olist.invoice_early_requested": "Emissão antecipada da nota fiscal solicitada", "olist.invoice_create": "Nota fiscal gerada", "olist.invoice_authorize": "Autorização fiscal solicitada", "olist.invoice_status": "Situação fiscal conferida", "olist.dispatch": "Expedição vinculada no Olist", "olist.tracking": "Rastreio atualizado no Olist", "olist.error": "Integração Olist precisa de atenção" } as Record<string, string>)[event] ?? "Integração Olist atualizada";
  if (event === "order.admin_deleted") return "Pedido excluído da gestão administrativa";
  if (event === "order.buyer_closed") return "Compra encerrada pelo cliente";
  if (event === "artwork.reviewed") return "Arte revisada internamente pela equipe";
  if (event === "artwork.review_requested") return "Convite para aprovar o conjunto de artes solicitado";
  if (event === "artwork.review_link_shared") return "Link de aprovação preparado para compartilhar";
  if (event === "artwork.production_authorized") return "Produção liberada internamente sem devolutiva do cliente";
  if (event === "delivery.added") return "Entrega adicional registrada";
  if (event === "delivery.payment_confirmed") return "Recebimento do frete adicional confirmado";
  if (event === "payment.test_paid") return "Pagamento de teste aprovado";
  if (event === "payment.test_pending") return "Pagamento de teste pendente";
  if (event === "payment.test_refunded") return "Pagamento de teste estornado";
  return ({ "order.created": "Compra recebida", "payment.paid": "Pagamento confirmado", "payment.pending": "Pagamento pendente", "payment.refunded": "Pagamento estornado", "payment.checkout_created": "Checkout de pagamento disponível", confirm_manual: "Pagamento manual confirmado", production: "Produção iniciada", shipped: "Pedido enviado", completed: "Pedido concluído", "artwork.source": "Arte ajustada pela equipe", "artwork.prepare": "Enquadramento atualizado", "artwork.publish": "Prova enviada para aprovação", "artwork.approve": "Arte aprovada pelo cliente" } as Record<string, string>)[event] ?? "Pedido atualizado";
}

export type OrderWorkspaceItem = OrderProductionFacts & {
  id: string;
  customer_name: string;
  total_cents: number;
  provider: string;
  created_at: string;
  activity_at: string;
  unread: boolean;
  item_count: number;
  customer_phone?: string | null;
  customer_email?: string | null;
  approval_waiting_since?: string | null;
  approval_waiting_days?: number | null;
  approval_overdue?: boolean;
  shipping?: { status: string; serviceName: string; updatedAt: string; checkedAt: string | null; syncError: boolean } | null;
};
export type OrderWorkspace = {
  orders: OrderWorkspaceItem[];
  total: number;
  page: number;
  pageSize: number;
  summary: { total: number; unread: number; payment: number; preparation: number; approval: number; ready: number; production: number; shipped: number; completed: number; test: number; cancelled: number; approvalOverdue: number };
};
