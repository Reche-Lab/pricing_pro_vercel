import { getPool } from "@/lib/db/client";
import { CommerceError } from "@/domain/commerce/commerce";
import { olistInvoiceFiscal } from "@/domain/shipping/fiscal";
import { commerceOlistRequest } from "./olist-client";
import { getCommerceOlistJob } from "@/repositories/commerce-olist";

export async function syncCommerceShippingInvoiceKey(tenantId: string, orderId: string) {
  const job = await getCommerceOlistJob(tenantId, orderId);
  if (!job?.invoice_id || !/^[1-9]\d{0,14}$/.test(job.invoice_id)) throw new CommerceError("Este pedido ainda não possui uma NF-e vinculada ao Olist.", 409);
  const { data, key } = olistInvoiceFiscal(await commerceOlistRequest(tenantId, `/notas/${job.invoice_id}`));
  if (data.id != null && String(data.id) !== job.invoice_id) throw new CommerceError("O Olist retornou uma nota diferente da vinculada ao pedido. Confira a integração.", 409);
  if (![6, 7].includes(Number(data.situacao))) throw new CommerceError("Aguarde a autorização da NF-e no Olist para recuperar a chave do envio.", 409);
  if (!key) throw new CommerceError("O Olist ainda não retornou a chave completa da NF-e com 44 dígitos. Atualize os dados fiscais ou confira a nota no Olist.", 409);
  // Bind the cache to the current invoice; a concurrent replacement cannot inherit its key.
  const saved = await getPool().query("update commerce_olist_orders set invoice_key=$4,updated_at=now() where tenant_id=$1 and order_id=$2 and invoice_id=$3 returning invoice_id", [tenantId, orderId, job.invoice_id, key]);
  if (!saved.rowCount) throw new CommerceError("A nota vinculada ao pedido mudou. Consulte os dados fiscais novamente.", 409);
  return key;
}
