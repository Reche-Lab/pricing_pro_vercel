import { getPool } from "@/lib/db/client";
import { publicOrderInvoice } from "@/domain/commerce/invoice-sync";
import type { CommerceOlistJob } from "@/domain/commerce/olist";

export async function buyerInvoicesForOrders(tenantId: string, customerId: string, orderIds: string[]) {
  if (!orderIds.length) return new Map<string, ReturnType<typeof publicOrderInvoice>>();
  const rows = (await getPool().query<Pick<CommerceOlistJob, "invoice_status" | "invoice_number" | "invoice_series" | "invoice_key" | "invoice_link"> & { order_id: string }>(`select j.order_id,j.invoice_status,j.invoice_number,j.invoice_series,j.invoice_key,j.invoice_link
    from commerce_olist_orders j join commerce_orders o on o.tenant_id=j.tenant_id and o.id=j.order_id
    where j.tenant_id=$1 and o.customer_id=$2 and o.deleted_at is null and o.payment_environment='production' and j.invoice_id is not null and j.order_id=any($3::uuid[])`, [tenantId, customerId, orderIds])).rows;
  return new Map(rows.map(item => [item.order_id, publicOrderInvoice(item)]));
}
