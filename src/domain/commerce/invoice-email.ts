export type CommerceInvoiceEmailContext = {
  storeName: string; senderEmail: string | null; recipientEmail: string;
  invoiceNumber: string | null; invoiceSeries: string | null; olistEmailRequestedAt: string | null;
  canSend: boolean; disabledReason: string | null; reviewToken: string;
  notification: { status: "pending" | "sending" | "sent" | "failed" | "skipped"; sentAt: string | null } | null;
};
